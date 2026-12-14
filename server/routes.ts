import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import bcrypt from "bcryptjs";
import { clampPage, leaderboardPage, rankedCount, rankOf, LEADERBOARD_PAGE } from "./leaderboard";
import { foldText } from "@shared/text";
import { storage } from "./storage";
import { sendStreakReminder, sendPasswordResetEmail } from "./email";
import { randomBytes } from "crypto";
import { initMonitor, report, listEvents, countNewEvents, setEventStatus } from "./monitor";
import { backupsSupported, makeBackup, backupFileName, startBackupLoop } from "./backup";
import { startTelegramBot } from "./telegramBot";
import { migrateDurability, saveGame, loadGame, dropGame, recoverInterruptedCorrections, GAME_TTL, type ActiveGame } from "./durability";
import { migrateVersions, registerVersionRoutes, mainIsDictionary, proposeCorrection, recordAppliedCorrection } from "./versions";
import { fillMissingTajik } from "./tajikFill";
import { startAutoTajik, requestTajikFill } from "./autoTajik";
import {
  migrateLearning, touchStreak, recordReview, pickLessonWords, learningStatus, updateLearningSettings,
  requiredVotes, canVote, reachedCategories, settleWord, settleSuggestion, claimSuggestion, CONSENSUS, DAILY_GOALS,
  REVIEW_INTERVAL_DAYS, getVapid, isAllowedPushEndpoint, pushToUser, reminderMessage, runReminders,
  startReminderLoop, awardXp, settleVoters, checkerStats, CHECKER_BADGES, CHECKER_MIN_ACCURACY, CHECKER_MIN_DECIDED,
} from "./learning";
import {
  safeUser, publicUser, makeRateLimiter, makeFailureCounter, clientIp, sendError, signIn, moderatorUsernames,
} from "./security";
import { endUserSessions } from "./sessions";
import { deleteAccount } from "./accountDeletion";
import { emojiResolver, withEmoji, registerEmojiRoutes } from "./emoji";
import { migrateMyWords, registerMyWordsRoutes, recordWordDecision, recordCorrectionDecision, saveVoteReason } from "./myWords";
import { isRejectReason } from "@shared/reasons";
import { migrateExperts, registerExpertRoutes } from "./experts";
import { migrateSources, registerSourceRoutes, startSourceLookups, dictForm } from "./sources";
import { migrateWordSystem, registerWordSystemRoutes, startFormSettling, suggestionKind, markVariant, applyVariant, DOWN_REASONS } from "./wordSystem";
import { migrateCommunity, registerCommunityRoutes, saveSuggestionExtras, suggestionExtras, applySuggestionTajik } from "./community";
import {
  insertWordSchema, insertVoteSchema, insertNewsSchema,
  insertSuggestionSchema, insertSuggestionVoteSchema,
  registerUserSchema, loginSchema,
  CATEGORY_UNLOCKS, getLevelFromXp, getXpForNextLevel,
  type QuizQuestion, type Word, type User,
} from "@shared/schema";


// ─── Session type augmentation ───────────────────────────────────────────────
declare module "express-session" {
  interface SessionData {
    userId: string;
    role: string;
  }
}

// ─── Auth middleware ─────────────────────────────────────────────────────────
function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session?.userId) {
    return res.status(401).json({ error: "Требуется авторизация" });
  }
  next();
}

async function requireModerator(req: Request, res: Response, next: NextFunction) {
  // Check the role in the database on every request, so a demoted or deleted
  // moderator loses access at once instead of keeping it in an old session.
  if (!req.session?.userId) {
    return res.status(403).json({ error: "Доступ запрещён" });
  }
  const user = await storage.getUser(req.session.userId);
  if (!user || user.role !== "moderator") {
    return res.status(403).json({ error: "Доступ запрещён" });
  }
  next();
}

/** Only the user themself (or a moderator) may read this user's private data */
async function requireSelfOrModerator(req: Request, res: Response, next: NextFunction) {
  const me = req.session?.userId;
  if (!me) return res.status(401).json({ error: "Требуется авторизация" });
  if (me === req.params.userId) return next();
  const user = await storage.getUser(me);
  if (user?.role === "moderator") return next();
  return res.status(403).json({ error: "Доступ запрещён" });
}

// ─── Rate limiters ───────────────────────────────────────────────────────────
const isRateLimited = makeRateLimiter(30, 60_000);              // votes per user per minute
const isLoginRateLimited = makeRateLimiter(10, 60_000);         // login attempts per IP per minute
const isRegisterRateLimited = makeRateLimiter(30, 60 * 60_000); // new accounts per IP per hour (mobile networks put many people behind one IP)
const isResetRateLimited = makeRateLimiter(10, 15 * 60_000);    // forgot/reset attempts per IP
const isWordSubmitLimited = makeRateLimiter(30, 60 * 60_000);   // new words per user per hour
const isSuggestLimited = makeRateLimiter(30, 60 * 60_000);      // suggestions per user per hour
const isFeedbackLimited = makeRateLimiter(5, 10 * 60_000);      // problem reports / ideas per IP per 10 minutes
const isClientErrorLimited = makeRateLimiter(20, 10 * 60_000);  // crash reports from one phone per 10 minutes
// Wrong passwords for one account, from any number of addresses: stops slow
// password guessing spread over many IPs
const loginFailures = makeFailureCounter(20, 15 * 60_000);
// Wrong reset codes from everyone together: the 8-character code can't be guessed
const resetFailures = makeFailureCounter(200, 60 * 60_000);

const WORD_APPROVED_XP = 50;
const SUGGESTION_APPROVED_XP = 10;

const normalizeAnswer = (s: string) =>
  (s || "").trim().normalize("NFC").toLowerCase();

type Meaning = { russian: string; tajik: string; english: string };
type LessonQuestionOut = QuizQuestion & {
  isNew?: boolean; isReview?: boolean; category?: string; direction?: string;
  emoji?: string; shugni?: string; meaning?: Meaning;
  warmup?: { options: Meaning[]; answerIndex: number };
};

// ─── Games tracked on the server ─────────────────────────────────────────────
// The server remembers each user's current quiz or match game and grades the
// answers itself, so XP can no longer be claimed by sending a made-up score.
const activeGames = new Map<string, ActiveGame>();
setInterval(() => {
  const now = Date.now();
  activeGames.forEach((g, userId) => { if (now - g.startedAt > GAME_TTL) activeGames.delete(userId); });
}, 10 * 60 * 1000).unref?.();
/** The lesson in progress, from memory or, after a restart, from the database */
async function currentGame(userId: string): Promise<ActiveGame | undefined> {
  const inMemory = activeGames.get(userId);
  if (inMemory) return inMemory;
  const saved = await loadGame(userId);
  if (saved) activeGames.set(userId, saved);
  return saved ?? undefined;
}
async function startGame(userId: string, game: ActiveGame) {
  activeGames.set(userId, game);
  await saveGame(userId, game);
}

// In-memory password reset tokens (15-minute expiry, cleared on use)
const resetTokenMap = new Map<string, { userId: string; expiresAt: number }>();

// ─── Rewards on approval ─────────────────────────────────────────────────────
// XP for a contributed word is given when the word is approved, not when it is
// sent, so sending many unchecked words no longer earns anything.
/** Apply a correction to its word once, and reward its author */
async function applySuggestion(id: number, { byModerator = false } = {}) {
  if (!(await claimSuggestion(id))) return;
  try {
    await applyClaimedSuggestion(id, byModerator);
  } catch (e) {
    // Never leave it half done: put it back so it can be decided again
    await storage.sqlRun("UPDATE word_suggestions SET status = 'pending' WHERE id = ? AND status = 'applying'", [id]);
    throw e;
  }
}

async function applyClaimedSuggestion(id: number, byModerator: boolean) {
  const suggestion = await storage.getSuggestionById(id);
  // Another spelling of the word: it joins the word, nothing is replaced
  if (suggestion && (await suggestionKind(id)) === "variant") {
    const author = await applyVariant(id);
    await storage.sqlRun("UPDATE word_suggestions SET status = 'approved' WHERE id = ?", [id]);
    const w = await storage.getWordById(suggestion.wordId);
    if (author) await awardXp(author, SUGGESTION_APPROVED_XP, "word_suggestion", `Другое написание принято: ${suggestion.latinPamiri} (${w?.latinPamiri ?? ""})`);
    return;
  }
  // A community vote never replaces a dictionary form by itself: it waits in
  // the moderator's "Спорные" list, and the dictionary form is kept either way
  if (!byModerator && suggestion && (await mainIsDictionary(suggestion.wordId))) {
    await proposeCorrection(id);
    return;
  }
  let word = await storage.approveSuggestion(id);
  if (suggestion && word) {
    await applySuggestionTajik(id, suggestion.wordId);
    await recordAppliedCorrection(id, byModerator ? "moderator" : "community");
    await recordCorrectionDecision(id, "approved", byModerator ? "moderator" : "community");
    word = (await storage.getWordById(suggestion.wordId)) ?? word;
    await awardXp(suggestion.userId, SUGGESTION_APPROVED_XP, "word_suggestion", `Correction approved for: ${word.latinPamiri}`);
  }
}

/** Accept every waiting word and correction that already meets the current bar */
async function settleWaitingList() {
  try {
    let words = 0, corrections = 0;
    const waiting = await storage.sqlAll("SELECT id FROM words WHERE verified = 0 AND source = 'community'");
    for (const r of waiting) {
      if ((await settleWord(Number(r.id), rewardApprovedWord, { approveOnly: true })) === "approved") words++;
    }
    const pending = await storage.sqlAll("SELECT id FROM word_suggestions WHERE status = 'pending'");
    for (const r of pending) {
      const id = Number(r.id);
      if ((await settleSuggestion(id, () => applySuggestion(id), { approveOnly: true })) === "approved") corrections++;
    }
    if (words || corrections) console.log(`[consensus] accepted ${words} waiting words and ${corrections} corrections that already had enough votes`);
  } catch (e: any) {
    console.error("[consensus] re-checking the waiting list failed:", e?.message || e);
  }
}

/** XP a voter really got for this decided word or correction */
async function outcomeXp(userId: string, kind: "word" | "correction", id: number): Promise<number> {
  const row = (await storage.sqlAll("SELECT xp FROM vote_outcomes WHERE user_id = ? AND kind = ? AND item_id = ?", [userId, kind, id]))[0];
  return Number(row?.xp ?? 0) || 0;
}

async function rewardApprovedWord(word: Word) {
  if (!word.addedByUserId || word.source !== "community") return;
  const authorId = word.addedByUserId;
  await storage.updateUserXp(authorId, WORD_APPROVED_XP);
  await storage.createXpLog({
    userId: authorId,
    actionType: "word_contribution",
    xpEarned: WORD_APPROVED_XP,
    details: `Word approved: ${word.latinPamiri}`,
  });
  const approvedByAuthor = (await storage.getAllVerifiedWords()).filter(w => w.addedByUserId === authorId);
  if (approvedByAuthor.length >= 10 && !(await storage.hasBadge(authorId, "word_warrior"))) {
    await storage.createBadge({ userId: authorId, badgeType: "word_warrior" });
  }
}

// ─── Routes ──────────────────────────────────────────────────────────────────
export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  // PostgreSQL creates its tables asynchronously; wait for them before startup tasks
  const maybeReady = (storage as unknown as { ready?: () => Promise<void> }).ready;
  if (typeof maybeReady === "function") await maybeReady.call(storage);

  await migrateLearning();
  await migrateCommunity();
  await migrateVersions();
  await migrateMyWords();
  await fillMissingTajik();
  startAutoTajik();
  await migrateDurability();
  await migrateExperts();
  await migrateSources();
  await migrateWordSystem();
  // A correction the server was applying when it stopped: decide it again
  await recoverInterruptedCorrections((id) => settleSuggestion(id, () => applySuggestion(id)));
  // The vote bar was lowered (30 -> 10, 9 Dec 2026): accept what already has
  // enough votes. Only acceptances here; a word is turned down only after a new vote.
  await settleWaitingList();
  registerVersionRoutes(app, {
    requireAuth, requireModerator,
    onDisputeWon: (userId, latin) => awardXp(userId, SUGGESTION_APPROVED_XP, "word_suggestion", `Correction approved for: ${latin}`).then(() => {}),
  });
  registerCommunityRoutes(app, { requireAuth, requireModerator });
  registerMyWordsRoutes(app, { requireAuth, required: async () => (await requiredVotes()).required });
  registerEmojiRoutes(app, { requireModerator });
  registerExpertRoutes(app, { requireAuth, requireModerator });
  registerSourceRoutes(app);
  registerWordSystemRoutes(app, { requireAuth });
  // A word found in the dictionaries has more evidence: decide it again
  startSourceLookups(async (latin) => {
    const key = dictForm(latin);
    const waiting = await storage.sqlAll("SELECT id, latin_pamiri FROM words WHERE verified = 0 AND source = 'community'");
    for (const w of waiting) if (dictForm(w.latin_pamiri) === key) await settleWord(Number(w.id), rewardApprovedWord, { approveOnly: true });
  });
  startFormSettling();
  await initMonitor(storage);
  // Owner commands in Telegram (/status, /today, /errors…): only with TELEGRAM_BOT_TOKEN set
  startTelegramBot();
  if (process.env.DISABLE_REMINDER_LOOP !== "1") startReminderLoop();
  startBackupLoop(storage);

  // Give moderator rights to the usernames listed in MODERATOR_USERNAMES
  for (const name of Array.from(moderatorUsernames())) {
    await storage.setUserRoleByUsername(name, "moderator").catch((err: any) =>
      console.error("Could not set moderator role:", err?.message),
    );
  }

  // One-time password reset for an account, set from the hosting dashboard:
  // ADMIN_RESET_USERNAME + ADMIN_RESET_PASSWORD (remove both after logging in).
  const resetName = process.env.ADMIN_RESET_USERNAME?.trim();
  const resetPass = process.env.ADMIN_RESET_PASSWORD;
  if (resetName && resetPass) {
    try {
      if (resetPass.length < 6) throw new Error("ADMIN_RESET_PASSWORD must be at least 6 characters");
      const target = await storage.getUserByUsername(resetName);
      if (!target) throw new Error(`user "${resetName}" not found`);
      await storage.setPasswordHash(target.id, await bcrypt.hash(resetPass, 10));
      console.warn(`[admin-reset] Password for "${target.username}" was reset. Remove ADMIN_RESET_USERNAME and ADMIN_RESET_PASSWORD now.`);
    } catch (err: any) {
      console.error("[admin-reset] failed:", err?.message);
    }
  }

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Auth - Register
  app.post("/api/auth/register", async (req, res) => {
    if (isRegisterRateLimited(clientIp(req))) {
      return res.status(429).json({ error: "Слишком много регистраций. Попробуйте позже." });
    }
    try {
      const parsed = registerUserSchema.parse(req.body);
      const email = parsed.email && parsed.email.trim() !== "" ? parsed.email.trim().toLowerCase() : null;

      // Check email uniqueness if provided
      if (email) {
        const emailTaken = await storage.getUserByEmail(email);
        if (emailTaken) {
          return res.status(409).json({ error: "Этот email уже используется" });
        }
      }

      const existing = await storage.getUserByUsername(parsed.username.trim());

      if (existing) {
        // Taken — including old accounts without a password. Letting anyone
        // "claim" those by registering the same name allowed account takeover.
        return res.status(409).json({ error: "Имя пользователя уже занято" });
      }

      const passwordHash = await bcrypt.hash(parsed.password, 10);

      const user = await storage.createUser(
        {
          username: parsed.username.trim(),
          displayName: parsed.displayName.trim(),
          email,
          preferredLanguage: parsed.preferredLanguage || "ru",
          preferredScript: parsed.preferredScript || "latin",
        },
        passwordHash
      );

      await signIn(req, user);
      return res.json(safeUser(user));
    } catch (e: any) {
      return sendError(res, e);
    }
  });

  // Auth - Login (accepts username or email)
  app.post("/api/auth/login", async (req, res) => {
    if (isLoginRateLimited(clientIp(req))) {
      return res.status(429).json({ error: "Too many login attempts. Please try again in a minute." });
    }
    try {
      const parsed = loginSchema.parse(req.body);
      const identifier = parsed.usernameOrEmail.trim();
      const accountKey = identifier.toLowerCase();
      if (loginFailures.blocked(accountKey)) {
        return res.status(429).json({ error: "Слишком много неверных попыток для этого аккаунта. Попробуйте через 15 минут." });
      }

      // Try username first, then email
      const isEmail = identifier.includes("@");
      let user = isEmail
        ? await storage.getUserByEmail(identifier.toLowerCase())
        : await storage.getUserByUsername(identifier);

      // Fallback: if looks like username but not found, also try as email
      if (!user && !isEmail) {
        user = await storage.getUserByEmail(identifier.toLowerCase());
      }

      if (!user) {
        loginFailures.fail(accountKey);
        return res.status(401).json({ error: "Неверные данные для входа" });
      }

      const storedHash = await storage.getPasswordHash(user.id);
      if (!storedHash) {
        loginFailures.fail(accountKey);
        return res.status(401).json({ error: "Неверные данные для входа" });
      }

      const valid = await bcrypt.compare(parsed.password, storedHash);
      if (!valid) {
        loginFailures.fail(accountKey);
        return res.status(401).json({ error: "Неверные данные для входа" });
      }
      loginFailures.clear(accountKey);

      await signIn(req, user);
      return res.json(safeUser(user));
    } catch (e: any) {
      if (e.name === "ZodError") {
        return res.status(400).json({ error: "Введите имя пользователя / email и пароль" });
      }
      return sendError(res, e);
    }
  });

  // Restore session on page reload
  app.get("/api/auth/me", async (req, res) => {
    if (!req.session?.userId) {
      return res.status(401).json({ error: "Not logged in" });
    }
    const user = await storage.getUser(req.session.userId);
    if (!user) {
      req.session.destroy(() => {});
      return res.status(401).json({ error: "User not found" });
    }
    return res.json(safeUser(user));
  });

  // Logout
  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy(() => {
      res.clearCookie("connect.sid");
      return res.json({ success: true });
    });
  });

  // Change password (authenticated user knows their current password)
  app.post("/api/auth/change-password", requireAuth, async (req, res) => {
    try {
      const { currentPassword, newPassword } = req.body;
      if (typeof currentPassword !== "string" || typeof newPassword !== "string" || newPassword.length < 6) {
        return res.status(400).json({ error: "Новый пароль должен содержать минимум 6 символов" });
      }
      if (newPassword.length > 128 || currentPassword.length > 128) {
        return res.status(400).json({ error: "Пароль слишком длинный" });
      }
      const userId = req.session.userId!;
      const storedHash = await storage.getPasswordHash(userId);
      if (!storedHash) {
        return res.status(400).json({ error: "Аккаунт не защищён паролем" });
      }
      const valid = await bcrypt.compare(currentPassword, storedHash);
      if (!valid) {
        return res.status(401).json({ error: "Неверный текущий пароль" });
      }
      const newHash = await bcrypt.hash(newPassword, 10);
      await storage.setPasswordHash(userId, newHash);
      // Sign out every other device that used the old password
      await endUserSessions(userId, req.sessionID);
      return res.json({ success: true });
    } catch (e: any) {
      return sendError(res, e);
    }
  });

  // Delete my account (the person confirms with their password).
  // Their words stay in the dictionary without their name; everything else is erased.
  app.post("/api/auth/delete-account", requireAuth, async (req, res) => {
    try {
      const { password } = req.body ?? {};
      if (typeof password !== "string" || !password || password.length > 128) {
        return res.status(400).json({ error: "Введите пароль, чтобы подтвердить удаление" });
      }
      const userId = req.session.userId!;
      const key = `delete:${userId}`;
      if (loginFailures.blocked(key)) {
        return res.status(429).json({ error: "Слишком много неверных попыток. Попробуйте через 15 минут." });
      }
      const storedHash = await storage.getPasswordHash(userId);
      if (!storedHash || !(await bcrypt.compare(password, storedHash))) {
        loginFailures.fail(key);
        return res.status(401).json({ error: "Неверный пароль" });
      }
      await deleteAccount(userId);
      req.session.destroy(() => {
        res.clearCookie("connect.sid");
        return res.json({ success: true });
      });
    } catch (e: any) {
      return sendError(res, e);
    }
  });

  // Forgot password — sends reset token to user's email
  app.post("/api/auth/forgot-password", async (req, res) => {
    if (isResetRateLimited(clientIp(req))) {
      return res.status(429).json({ error: "Слишком много попыток. Попробуйте позже." });
    }
    try {
      const { email } = req.body;
      if (typeof email !== "string" || !email.includes("@")) {
        return res.status(400).json({ error: "Введите корректный email" });
      }
      const user = await storage.getUserByEmail(email.trim().toLowerCase());

      // Always return success to avoid user enumeration
      if (!user) {
        return res.json({ sent: true });
      }

      if (!user.email) {
        return res.status(400).json({ error: "К этому аккаунту не привязан email" });
      }

      const token = randomBytes(4).toString("hex").toUpperCase();
      const appUrl = process.env.APP_URL || `http://localhost:${process.env.PORT || 5000}`;
      const emailSent = await sendPasswordResetEmail(user.email, token, appUrl);

      if (!emailSent) {
        // SMTP not configured
        if (process.env.NODE_ENV === "production") {
          // In production: refuse — no secure channel to deliver the token
          return res.status(503).json({ error: "Сервис email не настроен. Обратитесь к администратору." });
        }
        // In development: allow for testing (token already logged to console by sendPasswordResetEmail)
      }

      // Only store the token after the email is confirmed sent (or in dev)
      // Only the newest code works: drop older codes for this account
      resetTokenMap.forEach((v, k) => { if (v.userId === user.id) resetTokenMap.delete(k); });
      const expiresAt = Date.now() + 15 * 60 * 1000;
      resetTokenMap.set(token, { userId: user.id, expiresAt });
      setTimeout(() => resetTokenMap.delete(token), 15 * 60 * 1000);

      return res.json({ sent: true });
    } catch (e: any) {
      return sendError(res, e);
    }
  });

  // Reset password using the token from forgot-password
  app.post("/api/auth/reset-password", async (req, res) => {
    if (isResetRateLimited(clientIp(req))) {
      return res.status(429).json({ error: "Слишком много попыток. Попробуйте позже." });
    }
    try {
      const { token, newPassword } = req.body;
      if (typeof token !== "string" || typeof newPassword !== "string" || newPassword.length < 6) {
        return res.status(400).json({ error: "Новый пароль должен содержать минимум 6 символов" });
      }
      if (newPassword.length > 128 || token.length > 64) {
        return res.status(400).json({ error: "Пароль слишком длинный" });
      }
      if (resetFailures.blocked("all")) {
        return res.status(429).json({ error: "Слишком много попыток. Попробуйте позже." });
      }
      const entry = resetTokenMap.get(token.toUpperCase());
      if (!entry || Date.now() > entry.expiresAt) {
        resetFailures.fail("all");
        return res.status(400).json({ error: "Неверный или истёкший код сброса" });
      }
      resetTokenMap.delete(token.toUpperCase());
      const newHash = await bcrypt.hash(newPassword, 10);
      await storage.setPasswordHash(entry.userId, newHash);
      // Whoever was signed in with the old password is signed out
      await endUserSessions(entry.userId);
      return res.json({ success: true });
    } catch (e: any) {
      return sendError(res, e);
    }
  });

  // ===== PUBLIC STATS ENDPOINT =====

  app.get("/api/stats", async (_req, res) => {
    const words = await storage.getAllVerifiedWords();
    const users = await storage.getAllUsers();
    return res.json({ wordCount: words.length, userCount: users.length });
  });

  // ===== USER ENDPOINTS =====

  app.get("/api/users/:id", async (req, res) => {
    const user = await storage.getUser(req.params.id);
    if (!user) return res.status(404).json({ error: "User not found" });
    return res.json(publicUser(user));
  });

  app.get("/api/users/:id/stats", async (req, res) => {
    const user = await storage.getUser(req.params.id);
    if (!user) return res.status(404).json({ error: "User not found" });
    const badges = await storage.getBadgesForUser(user.id);
    const progress = await storage.getUserProgress(user.id);
    const wordsLearned = progress.filter(p => p.masteryLevel >= 1).length;
    const allWords = await storage.getAllVerifiedWords();
    const communityWords = allWords.filter(w => w.addedByUserId === user.id);
    const ranked = await rankOf(user.id);

    return res.json({
      ...publicUser(user),
      badges,
      wordsLearned,
      wordsContributed: communityWords.length,
      globalRank: ranked?.rank ?? null,
    });
  });

  // Update preferences (authenticated)
  app.put("/api/users/preferences", requireAuth, async (req, res) => {
    const { preferredLanguage, preferredScript } = req.body;
    if (!["ru", "sgh", "tj", "en"].includes(preferredLanguage) || !["latin", "cyrillic"].includes(preferredScript)) {
      return res.status(400).json({ error: "Некорректные настройки" });
    }
    const user = await storage.updateUserPreferences(
      req.session.userId!,
      preferredLanguage,
      preferredScript,
    );
    if (!user) return res.status(404).json({ error: "User not found" });
    return res.json(safeUser(user));
  });

  // Pages through every learner: ?limit=50&offset=0 (limit at most 100)
  app.get("/api/leaderboard", async (req, res) => {
    const { limit, offset } = clampPage(req.query.limit, req.query.offset);
    return res.json(await leaderboardPage(limit, offset));
  });

  // How many learners are ranked, and the signed-in learner's own place
  app.get("/api/leaderboard/summary", async (req, res) => {
    const total = await rankedCount();
    const me = req.session?.userId ? await rankOf(req.session.userId) : null;
    return res.json({ total, me, pageSize: LEADERBOARD_PAGE });
  });

  // ===== WORDS =====

  // Check if a word already exists (by latin spelling)
  app.get("/api/words/check-duplicate", async (req, res) => {
    const raw = (req.query.latin as string) || "";
    const latin = normalizeAnswer(raw);
    if (!latin) return res.json({ exists: false, similar: false, word: null });
    const words = [...(await storage.getAllVerifiedWords()), ...(await storage.getUnverifiedWords())];
    const exact = words.find(w => normalizeAnswer(w.latinPamiri) === latin);
    // Same letters without accents: "salomolek" vs "Salōmolek" — worth a look, not a block
    const folded = foldText(raw);
    const similar = exact ? undefined : words.find(w => foldText(w.latinPamiri) === folded);
    const match = exact || similar;
    return res.json({ exists: !!exact, similar: !exact && !!similar, word: match || null });
  });

  app.get("/api/words", async (req, res) => {
    const category = req.query.category as string | undefined;
    if (category) {
      const words = await storage.getWordsByCategory(category);
      return res.json(await withEmoji(words));
    }
    const words = await storage.getAllVerifiedWords();
    return res.json(await withEmoji(words));
  });

  app.get("/api/words/unlocked/:userId", async (req, res) => {
    const reached = await reachedCategories(req.params.userId);
    const words = await storage.getUnlockedWordsForUser(req.params.userId);
    const ids = new Set(words.map((w) => w.id));
    const extra = reached.size
      ? (await storage.getAllVerifiedWords()).filter((w) => reached.has(w.category) && !ids.has(w.id))
      : [];
    return res.json(await withEmoji([...words, ...extra]));
  });

  app.get("/api/words/categories/:userId", async (req, res) => {
    // A topic opens by level, or as soon as the lesson path reaches it
    const reached = await reachedCategories(req.params.userId);
    const cats = await storage.getCategoriesWithUnlockInfo(req.params.userId);
    return res.json(cats.map((c) => (reached.has(c.category) ? { ...c, unlocked: true } : c)));
  });

  // Submit a word (authenticated — userId from session)
  app.post("/api/words", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      if (isWordSubmitLimited(userId)) {
        return res.status(429).json({ error: "Слишком много слов за час. Попробуйте позже." });
      }
      const parsed = insertWordSchema.parse({
        ...req.body,
        source: "community",
        addedByUserId: userId,
      });

      // Reject duplicates on the server too (the client check can be skipped)
      // Same spelling is fine for a different meaning (the add page says so);
      // same spelling with the same Russian or English meaning is a duplicate.
      const latin = normalizeAnswer(parsed.latinPamiri);
      const sameMeaning = (w: { russian: string; english: string }) =>
        foldText(w.russian) === foldText(parsed.russian) || foldText(w.english) === foldText(parsed.english);
      const existing = [...(await storage.getAllVerifiedWords()), ...(await storage.getUnverifiedWords())]
        .find(w => normalizeAnswer(w.latinPamiri) === latin && sameMeaning(w));
      if (existing) {
        return res.status(409).json({ error: "Такое слово уже есть в словаре или на проверке" });
      }

      const word = await storage.createWord(parsed);
      if (!String((parsed as any).tajik || "").trim()) requestTajikFill();
      await touchStreak(userId);
      // XP is awarded when the word is approved (see rewardApprovedWord)
      return res.json(word);
    } catch (e: any) {
      return sendError(res, e, 400);
    }
  });

  app.get("/api/words/pending", requireModerator, async (_req, res) => {
    const words = await storage.getUnverifiedWords();
    return res.json(words);
  });

  // Community review queue (authenticated — userId from session)
  app.get("/api/words/pending-review", requireAuth, async (req, res) => {
    const userId = req.session.userId!;
    const includeVoted = req.query.includeVoted === "true";
    const words = await storage.getPendingCommunityWords(userId, includeVoted);
    return res.json(words);
  });

  // Mod-only: approve/reject words
  app.post("/api/words/:id/approve", requireModerator, async (req, res) => {
    const before = await storage.getWordById(Number(req.params.id));
    if (!before) return res.status(404).json({ error: "Word not found" });
    if (before.verified) return res.json(before);
    const word = await storage.approveWord(before.id);
    if (word) {
      await rewardApprovedWord(word);
      await settleVoters("word_votes", "word_id", word.id, "up", "word", word.latinPamiri);
      await recordWordDecision(word.id, "approved", "moderator");
    }
    return res.json(word);
  });

  app.post("/api/words/:id/reject", requireModerator, async (req, res) => {
    const doomed = await storage.getWordById(Number(req.params.id));
    // Before the word and its votes go: those who voted "неверно" were right
    if (doomed && !doomed.verified) {
      await settleVoters("word_votes", "word_id", doomed.id, "down", "word", doomed.latinPamiri);
      // The author sees the reason in "Мои" (picked by the moderator, or what voters said)
      const reason = isRejectReason(req.body?.reason) ? req.body.reason : null;
      const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 300) : "";
      await recordWordDecision(doomed.id, "rejected", "moderator", reason, note);
    }
    const deleted = await storage.rejectWord(Number(req.params.id));
    if (!deleted) return res.status(404).json({ error: "Word not found" });
    return res.json({ success: true });
  });

  // Vote on a word (authenticated — userId from session)
  app.post("/api/words/:id/vote", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const parsed = insertVoteSchema.parse({
        wordId: Number(req.params.id),
        userId,
        voteType: req.body.voteType,
      });

      if (isRateLimited(userId)) {
        return res.status(429).json({ error: "Too many votes. Please slow down." });
      }

      const wordBefore = await storage.getWordById(parsed.wordId);
      if (!wordBefore) return res.status(404).json({ error: "Word not found" });
      if (wordBefore.source === "rejected") return res.status(409).json({ error: "Голосование по этому слову закончено" });
      if (wordBefore.addedByUserId === userId) {
        return res.status(400).json({ error: "Нельзя голосовать за своё слово" });
      }
      if (!(await canVote(userId))) {
        return res.status(403).json({ error: "Пройдите хотя бы один урок, чтобы голосовать за слова" });
      }
      const isUnverifiedReview = wordBefore && !wordBefore.verified;

      const existingVotes = isUnverifiedReview
        ? await storage.getVotesForWord(parsed.wordId)
        : [];
      const isFirstVote = !existingVotes.some(v => v.userId === userId);

      const vote = await storage.createVote(parsed);
      // 👎 says why. "Пишется иначе" is not a no: it proposes the spelling instead
      const reason = parsed.voteType === "down" && (DOWN_REASONS as readonly string[]).includes(req.body?.reason) ? String(req.body.reason) : null;
      const fix = reason === "spelling" && typeof req.body?.fix === "string" ? req.body.fix.trim().slice(0, 60) : "";
      await storage.sqlRun("UPDATE word_votes SET reason = ?, fix = ? WHERE word_id = ? AND user_id = ?",
        [reason, fix || null, parsed.wordId, userId]);
      let proposedSpelling: number | null = null;
      if (fix && foldText(fix) !== foldText(wordBefore.latinPamiri) && !isSuggestLimited(userId)) {
        const sug = await storage.createSuggestion({
          wordId: parsed.wordId, userId, latinPamiri: fix, cyrillicPamiri: "",
          english: wordBefore.english, russian: wordBefore.russian,
        });
        await saveSuggestionExtras(sug.id, undefined, "Пишется иначе (из голосования)");
        proposedSpelling = sug.id;
      }

      // The vote itself earns nothing: XP comes when the community decides the
      // way you voted (settleVoters), so random votes never pay. It still
      // counts for the daily streak.
      let xpEarned = 0;
      if (isUnverifiedReview && isFirstVote) await touchStreak(userId);

      const decision = isUnverifiedReview ? await settleWord(parsed.wordId, rewardApprovedWord) : "approved";
      // Your vote decided it: show the reward for being right straight away
      // (only what was really given: a vote a moment after the decision earns nothing)
      if (isUnverifiedReview && decision !== "pending") xpEarned = await outcomeXp(userId, "word", parsed.wordId);
      const word = await storage.getWordById(parsed.wordId);
      const { required } = await requiredVotes();
      return res.json({
        vote, word: word ?? null, xpEarned, decision, required, reason, proposedSpelling,
        autoApproved: isUnverifiedReview && decision === "approved",
        autoRejected: isUnverifiedReview && decision === "rejected",
      });
    } catch (e: any) {
      return sendError(res, e, 400);
    }
  });

  // ===== WORD SUGGESTIONS =====

  app.get("/api/words/:id/suggestions", async (req, res) => {
    // Your own votes only: other people's votes stay private
    const userId = req.session?.userId;
    const raw = await storage.getSuggestionsForWord(Number(req.params.id));
    // Tajik meaning, note/source and who proposed it (name and native-speaker mark only)
    const extras = await suggestionExtras(raw.map(s => s.id));
    const suggestions = raw.map(s => {
      const x = extras.get(s.id);
      return { ...s, tajik: x?.tajik ?? undefined, note: x?.note ?? "", author: x?.author ?? "", native: !!x?.native };
    });
    if (!userId) return res.json(suggestions);

    const enriched = await Promise.all(suggestions.map(async (s) => {
      const votes = await storage.getSuggestionVotesForSuggestion(s.id);
      const userVote = votes.find(v => v.userId === userId);
      const up = votes.filter(v => v.voteType === "up").length;
      return { ...s, upVotes: up, downVotes: votes.length - up, mine: s.userId === userId, userVoteType: userVote?.voteType || null };
    }));
    return res.json(enriched);
  });

  // Submit suggestion (authenticated)
  app.post("/api/words/:id/suggest", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const parsed = insertSuggestionSchema.parse({
        wordId: Number(req.params.id),
        userId,
        latinPamiri: req.body.latinPamiri,
        cyrillicPamiri: req.body.cyrillicPamiri || "",
        english: req.body.english,
        russian: req.body.russian,
      });

      if (isSuggestLimited(userId)) {
        return res.status(429).json({ error: "Слишком много исправлений за час. Попробуйте позже." });
      }

      const word = await storage.getWordById(parsed.wordId);
      if (!word) return res.status(404).json({ error: "Word not found" });
      if (word.source === "rejected") return res.status(409).json({ error: "Это слово не приняли, исправить его нельзя" });

      const suggestion = await storage.createSuggestion(parsed);
      const tajik = typeof req.body.tajik === "string" ? req.body.tajik.trim().slice(0, 200) : undefined;
      const note = typeof req.body.note === "string" ? req.body.note.trim().slice(0, 300) : "";
      await saveSuggestionExtras(suggestion.id, tajik !== undefined && tajik !== (word.tajik || "") ? tajik : undefined, note);
      if (req.body.kind === "variant") await markVariant(suggestion.id);
      await touchStreak(userId);

      // XP is awarded when a moderator approves the correction
      return res.json({ suggestion, xpEarned: 0 });
    } catch (e: any) {
      return sendError(res, e, 400);
    }
  });

  // Vote on suggestion (authenticated)
  app.post("/api/suggestions/:id/vote", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const parsed = insertSuggestionVoteSchema.parse({
        suggestionId: Number(req.params.id),
        userId,
        voteType: req.body.voteType,
      });

      const suggestion = await storage.getSuggestionById(parsed.suggestionId);
      if (!suggestion) return res.status(404).json({ error: "Suggestion not found" });
      if (suggestion.userId === userId) {
        return res.status(400).json({ error: "Нельзя голосовать за своё исправление" });
      }

      const ofWord = await storage.getWordById(suggestion.wordId);
      if (suggestion.status !== "pending" || !ofWord || ofWord.source === "rejected") {
        return res.status(409).json({ error: "Голосование по этому исправлению уже закончено" });
      }
      if (!(await canVote(userId))) {
        return res.status(403).json({ error: "Пройдите хотя бы один урок, чтобы голосовать" });
      }

      const vote = await storage.createSuggestionVote(parsed);
      await saveVoteReason("correction", parsed.suggestionId, userId, parsed.voteType, req.body.reason, undefined);
      const decision = await settleSuggestion(parsed.suggestionId, () => applySuggestion(parsed.suggestionId));
      const updated = await storage.getSuggestionById(parsed.suggestionId);
      // Only what was really given (a vote that arrives a moment after the decision earns nothing)
      const xpEarned = decision === "pending" ? 0 : await outcomeXp(userId, "correction", parsed.suggestionId);
      return res.json({ vote, suggestion: updated, decision, xpEarned });
    } catch (e: any) {
      return sendError(res, e, 400);
    }
  });

  // Mod-only: manage suggestions
  app.post("/api/suggestions/:id/approve", requireModerator, async (req, res) => {
    const suggestion = await storage.getSuggestionById(Number(req.params.id));
    if (!suggestion) return res.status(404).json({ error: "Suggestion not found" });
    await applySuggestion(suggestion.id, { byModerator: true });
    await settleVoters("suggestion_votes", "suggestion_id", suggestion.id, "up", "correction", suggestion.latinPamiri);
    const word = await storage.getWordById(suggestion.wordId);
    if (!word) return res.status(404).json({ error: "Word not found" });
    return res.json(word);
  });

  app.post("/api/suggestions/:id/reject", requireModerator, async (req, res) => {
    const before = await storage.getSuggestionById(Number(req.params.id));
    const rejected = await storage.rejectSuggestion(Number(req.params.id));
    if (!rejected) return res.status(404).json({ error: "Suggestion not found" });
    if (before?.status === "pending") await settleVoters("suggestion_votes", "suggestion_id", before.id, "down", "correction", before.latinPamiri);
    if (before) {
      const reason = isRejectReason(req.body?.reason) ? req.body.reason : null;
      const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 300) : "";
      await recordCorrectionDecision(before.id, "rejected", "moderator", reason, note);
    }
    return res.json({ success: true });
  });

  app.get("/api/admin/suggestions", requireModerator, async (_req, res) => {
    const suggestions = await storage.getAllPendingSuggestions();
    return res.json(suggestions);
  });

  // ===== PROGRESS =====

  app.get("/api/progress/:userId", requireSelfOrModerator, async (req, res) => {
    const prog = await storage.getUserProgress(String(req.params.userId));
    return res.json(prog);
  });

  // Record answer (authenticated)
  app.post("/api/progress", requireAuth, async (req, res) => {
    const userId = req.session.userId!;
    const { wordId, correct, answer, matchedWordId } = req.body;
    const id = Number(wordId);
    if (!Number.isInteger(id) || correct === undefined) {
      return res.status(400).json({ error: "Missing fields" });
    }

    const game = await currentGame(userId);
    if (!game || !game.answers.has(id)) {
      return res.status(400).json({ error: "Это слово не из текущего урока. Начните урок заново." });
    }
    // Graded on the server; only the first answer to each word counts
    let isCorrect: boolean;
    if (game.mode === "quiz") {
      isCorrect = typeof answer === "string" && normalizeAnswer(answer) === game.answers.get(id);
    } else {
      isCorrect = Number(matchedWordId) === id;
    }
    const firstTry = !game.attempted.has(id);
    game.attempted.add(id);
    if (game.mode === "quiz") {
      if (firstTry) game.results.set(id, isCorrect);
    } else if (isCorrect) {
      game.results.set(id, true);
    }
    await saveGame(userId, game);
    const review = firstTry ? await recordReview(userId, id, isCorrect) : null;
    return res.json({ wordId: id, correct: isCorrect, review });
  });

  // ===== QUIZ =====


  app.get("/api/quiz/:userId", async (req, res) => {
    const user = await storage.getUser(req.params.userId);
    if (!user) return res.status(404).json({ error: "User not found" });

    const category = req.query.category as string | undefined;
    let pool: Word[];
    if (category) {
      const reached = await reachedCategories(user.id);
      pool = (await storage.getWordsByCategory(category)).filter(w => {
        const unlock = CATEGORY_UNLOCKS[w.category];
        return (unlock && user.level >= unlock.level) || reached.has(w.category);
      });
    } else {
      pool = await storage.getAllVerifiedWords();
    }

    const seenKeys = new Set<string>();
    const seenPamiri = new Set<string>();
    pool = pool.filter((w) => {
      const key = normalizeAnswer(w.latinPamiri) + "|" + normalizeAnswer(w.english);
      const pamiriKey = normalizeAnswer(w.latinPamiri);
      if (seenKeys.has(key) || seenPamiri.has(pamiriKey)) return false;
      seenKeys.add(key);
      seenPamiri.add(pamiriKey);
      return true;
    });

    if (pool.length < 4) {
      return res.status(400).json({ error: "Not enough words to generate a quiz" });
    }

    const script = user.preferredScript;

    // No topic chosen: a path lesson with spaced repetition (reviews + new words)
    let picks: { word: Word; isNew: boolean; isReview: boolean }[];
    if (category) {
      picks = [...pool].sort(() => Math.random() - 0.5).slice(0, Math.min(10, pool.length))
        .map((word) => ({ word, isNew: false, isReview: false }));
    } else {
      // The path is not limited by level: it moves on topic by topic as words are learned
      picks = await pickLessonWords(user.id, pool, 10);
    }
    const flags = new Map(picks.map((p) => [p.word.id, p]));
    const quizWords = picks.map((p) => p.word);

    const emojiOf = await emojiResolver();
    const shugniOf = (w: Word) => (script === "cyrillic" && w.cyrillicPamiri ? w.cyrillicPamiri : w.latinPamiri);
    const meaningOf = (w: Word) => ({ russian: w.russian, tajik: w.tajik, english: w.english });
    const shuffle = <T,>(a: T[]) => [...a].sort(() => Math.random() - 0.5);
    const withPicture = pool.filter((w) => emojiOf(w));

    const questions: LessonQuestionOut[] = quizWords.map((word) => {
      const isNew = flags.get(word.id)?.isNew ?? false;
      const emoji = emojiOf(word);
      const wordKey = normalizeAnswer(word.latinPamiri) + "|" + normalizeAnswer(word.english);
      const others = shuffle(pool.filter((w) => normalizeAnswer(w.latinPamiri) + "|" + normalizeAnswer(w.english) !== wordKey));
      // Other words' pictures, each different from this word's
      const otherEmojis = Array.from(new Set(shuffle(withPicture).map((w) => emojiOf(w)).filter((e) => e && e !== emoji))).slice(0, 3);
      const canEmoji = !!emoji && otherEmojis.length >= 3;

      // A new word is first met on a card in the lesson, then asked as
      // "which picture is this word?". Words already met get any kind.
      let direction: string;
      if (isNew) direction = canEmoji ? "pamiri_to_emoji" : "pamiri_to_meaning";
      else {
        const kinds = canEmoji
          ? ["pamiri_to_meaning", "meaning_to_pamiri", "emoji_to_pamiri", "pamiri_to_emoji"]
          : ["pamiri_to_meaning", "meaning_to_pamiri"];
        direction = kinds[Math.floor(Math.random() * kinds.length)];
      }

      const uniq = (correct: string, wrong: string[]) => {
        const seen = new Set<string>([normalizeAnswer(correct)]);
        return wrong.filter((o) => { const k = normalizeAnswer(o); if (!o || seen.has(k)) return false; seen.add(k); return true; }).slice(0, 3);
      };

      let prompt: string, correctAnswer: string, wrong: string[];
      if (direction === "pamiri_to_meaning") {
        prompt = shugniOf(word);
        correctAnswer = `${word.russian} / ${word.english}`;
        wrong = uniq(correctAnswer, others.map((w) => `${w.russian} / ${w.english}`));
      } else if (direction === "meaning_to_pamiri") {
        prompt = `${word.russian} / ${word.english}`;
        correctAnswer = shugniOf(word);
        wrong = uniq(correctAnswer, others.map(shugniOf));
      } else if (direction === "emoji_to_pamiri") {
        prompt = emoji;
        correctAnswer = shugniOf(word);
        wrong = uniq(correctAnswer, others.filter((w) => emojiOf(w) !== emoji).map(shugniOf));
      } else {
        prompt = shugniOf(word);
        correctAnswer = emoji;
        wrong = otherEmojis;
      }

      const q: LessonQuestionOut = {
        wordId: word.id,
        isNew,
        isReview: flags.get(word.id)?.isReview ?? false,
        category: word.category,
        questionType: "multiple_choice" as const,
        direction,
        prompt,
        correctAnswer,
        options: shuffle([correctAnswer, ...wrong]),
        emoji,
        shugni: shugniOf(word),
        meaning: meaningOf(word),
      };
      // Warm-up for a new word with a picture: the picture with meanings in
      // the learner's own language (practice only, not graded)
      if (isNew && emoji) {
        const pics = shuffle(withPicture.filter((w) => w.id !== word.id && emojiOf(w) !== emoji && normalizeAnswer(w.russian) !== normalizeAnswer(word.russian)));
        const seenRu = new Set<string>([normalizeAnswer(word.russian)]);
        const wrongMeanings = pics.filter((w) => { const k = normalizeAnswer(w.russian); if (seenRu.has(k)) return false; seenRu.add(k); return true; })
          .slice(0, 3).map(meaningOf);
        if (wrongMeanings.length >= 2) {
          const options = shuffle([meaningOf(word), ...wrongMeanings]);
          q.warmup = { options, answerIndex: options.findIndex((m) => m.russian === word.russian) };
        }
      }
      return q;
    });

    // Remember the correct answers so the server can grade this quiz
    if (req.session?.userId === user.id) {
      await startGame(user.id, {
        mode: "quiz",
        answers: new Map(questions.map(q => [q.wordId, normalizeAnswer(q.correctAnswer)])),
        results: new Map(),
        attempted: new Set(),
        startedAt: Date.now(),
      });
    }

    return res.json(questions);
  });

  // Start a match game: the client sends the words it will show
  app.post("/api/game/start", requireAuth, async (req, res) => {
    const userId = req.session.userId!;
    const ids: number[] = Array.isArray(req.body?.wordIds)
      ? req.body.wordIds.map(Number).filter((n: number) => Number.isInteger(n)).slice(0, 12)
      : [];
    if (ids.length === 0) return res.status(400).json({ error: "No words" });
    const verified = new Set((await storage.getAllVerifiedWords()).map(w => w.id));
    const valid = Array.from(new Set(ids.filter(id => verified.has(id))));
    if (valid.length === 0) return res.status(400).json({ error: "No words" });
    await startGame(userId, {
      mode: "match",
      answers: new Map(valid.map(id => [id, null])),
      results: new Map(),
      attempted: new Set(),
      startedAt: Date.now(),
    });
    return res.json({ ok: true, count: valid.length });
  });

  // Quiz complete (authenticated — userId from session, score validated)
  app.post("/api/quiz/complete", requireAuth, async (req, res) => {
    const userId = req.session.userId!;
    const { categoryId } = req.body;

    const user = await storage.getUser(userId);
    if (!user) return res.status(404).json({ error: "User not found" });

    // The score comes from the answers the server graded, not from the client
    const game = await currentGame(userId);
    activeGames.delete(userId);
    // Only one "complete" per lesson gets the XP, even if sent twice at once
    if (game && !(await dropGame(userId))) {
      return res.status(400).json({ error: "Игра не найдена. Начните заново." });
    }
    if (!game) {
      return res.status(400).json({ error: "Игра не найдена. Начните заново." });
    }
    const maxQuestions = Math.max(1, Math.min(game.answers.size, 12));
    const validatedScore = Math.min(
      maxQuestions,
      Array.from(game.results.values()).filter(Boolean).length,
    );

    const oldLevel = user.level;
    let xpEarned = validatedScore * 2;
    if (validatedScore === maxQuestions && maxQuestions > 0) xpEarned += 10;

    await storage.updateUserXp(userId, xpEarned);
    await touchStreak(userId);

    await storage.createXpLog({
      userId,
      actionType: "quiz_complete",
      xpEarned,
      details: `Quiz: ${validatedScore}/${maxQuestions}${categoryId ? ` in ${categoryId}` : ""}`,
    });

    const updatedUser = await storage.getUser(userId);
    const newLevel = updatedUser!.level;
    const newBadges: string[] = [];

    const progress = await storage.getUserProgress(userId);
    if (progress.length > 0 && !(await storage.hasBadge(userId, "first_word"))) {
      await storage.createBadge({ userId, badgeType: "first_word" });
      newBadges.push("first_word");
    }

    if (validatedScore === maxQuestions) {
      const xpLog = await storage.getXpLogForUser(userId);
      const perfectCount = xpLog.filter(l =>
        l.actionType === "quiz_complete" && l.details.includes(`${maxQuestions}/${maxQuestions}`)
      ).length;
      if (perfectCount >= 5 && !(await storage.hasBadge(userId, "perfectionist"))) {
        await storage.createBadge({ userId, badgeType: "perfectionist" });
        newBadges.push("perfectionist");
      }
    }

    if (updatedUser!.currentStreak >= 7 && !(await storage.hasBadge(userId, "streak_master"))) {
      await storage.createBadge({ userId, badgeType: "streak_master" });
      newBadges.push("streak_master");
    }

    const masteredCount = progress.filter(p => p.masteryLevel >= 3).length;
    if (masteredCount >= 100 && !(await storage.hasBadge(userId, "scholar"))) {
      await storage.createBadge({ userId, badgeType: "scholar" });
      newBadges.push("scholar");
    }

    const newUnlocks: string[] = [];
    if (newLevel > oldLevel) {
      for (const [cat, info] of Object.entries(CATEGORY_UNLOCKS)) {
        if (info.level > oldLevel && info.level <= newLevel) {
          newUnlocks.push(cat);
        }
      }
    }

    return res.json({
      xpEarned,
      score: validatedScore,
      total: maxQuestions,
      newLevel,
      newBadges,
      newUnlocks,
      user: updatedUser ? safeUser(updatedUser) : null,
    });
  });

  // Checking results: how your votes on new words and corrections turned out
  app.get("/api/me/checking", requireAuth, async (req, res) => {
    const userId = req.session.userId!;
    const stats = await checkerStats(userId);
    const unseen = await storage.sqlAll(
      "SELECT kind, item_id, label, matched, xp FROM vote_outcomes WHERE user_id = ? AND seen = 0 ORDER BY settled_at DESC", [userId]);
    const next = CHECKER_BADGES.find(b => stats.matched < b.matched) ?? null;
    return res.json({
      decided: stats.decided,
      matched: stats.matched,
      accuracy: stats.decided >= CHECKER_MIN_DECIDED ? Math.round(stats.accuracy * 100) : null,
      minDecided: CHECKER_MIN_DECIDED,
      minAccuracy: Math.round(CHECKER_MIN_ACCURACY * 100),
      nextBadge: next ? { type: next.type, matched: next.matched } : null,
      unseen: {
        count: unseen.length,
        matched: unseen.filter((u: any) => Number(u.matched) === 1).length,
        xp: unseen.reduce((a: number, u: any) => a + (Number(u.xp) || 0), 0),
        items: unseen.slice(0, 10).map((u: any) => ({
          kind: u.kind, id: Number(u.item_id), label: u.label, matched: Number(u.matched) === 1, xp: Number(u.xp) || 0,
        })),
      },
    });
  });

  app.post("/api/me/checking/seen", requireAuth, async (req, res) => {
    await storage.sqlRun("UPDATE vote_outcomes SET seen = 1 WHERE user_id = ? AND seen = 0", [req.session.userId!]);
    return res.json({ ok: true });
  });

  // Badges
  app.get("/api/badges/:userId", async (req, res) => {
    const badges = await storage.getBadgesForUser(req.params.userId);
    return res.json(badges);
  });

  // XP Log
  app.get("/api/xp-log/:userId", requireSelfOrModerator, async (req, res) => {
    const logs = await storage.getXpLogForUser(String(req.params.userId));
    return res.json(logs);
  });

  // ===== ADMIN / MOD ENDPOINTS (all require moderator role) =====

  app.get("/api/admin/users", requireModerator, async (_req, res) => {
    const users = await storage.getAllUsers();
    return res.json(users.map(safeUser));
  });

  app.delete("/api/admin/users/:id", requireModerator, async (req, res) => {
    try {
      const deleted = await deleteAccount(String(req.params.id));
      if (!deleted) return res.status(404).json({ error: "User not found" });
      return res.json({ success: true });
    } catch (e: any) {
      return sendError(res, e);
    }
  });

  app.get("/api/admin/words", requireModerator, async (_req, res) => {
    // Turned-down words are kept for the record ("Мои", reasons) but are not dictionary words
    const words = (await storage.getAllWords()).filter((w) => w.source !== "rejected");
    return res.json(words);
  });

  app.delete("/api/admin/words/:id", requireModerator, async (req, res) => {
    const gone = await storage.getWordById(Number(req.params.id));
    if (gone && !gone.verified && gone.source === "community") await recordWordDecision(gone.id, "rejected", "moderator");
    const deleted = await storage.deleteWord(Number(req.params.id));
    if (!deleted) return res.status(404).json({ error: "Word not found" });
    return res.json({ success: true });
  });

  // News
  app.get("/api/news", async (_req, res) => {
    const news = await storage.getAllNews();
    return res.json(news);
  });

  app.post("/api/news", requireModerator, async (req, res) => {
    try {
      const parsed = insertNewsSchema.parse({ ...req.body, authorId: req.session.userId });
      const newsItem = await storage.createNews(parsed);
      return res.json(newsItem);
    } catch (e: any) {
      return sendError(res, e, 400);
    }
  });

  app.delete("/api/news/:id", requireModerator, async (req, res) => {
    const deleted = await storage.deleteNews(Number(req.params.id));
    if (!deleted) return res.status(404).json({ error: "News not found" });
    return res.json({ success: true });
  });

  // Streak reminders — can be triggered by a cron job or external scheduler
  // ===== LEARNING (daily goal, streak, reminders) =====

  app.get("/api/learning", requireAuth, async (req, res) => {
    const status = await learningStatus(req.session.userId!);
    if (!status) return res.status(404).json({ error: "User not found" });
    return res.json({ ...status, dailyGoalOptions: DAILY_GOALS, reviewIntervalsDays: REVIEW_INTERVAL_DAYS.slice(1) });
  });

  app.put("/api/learning", requireAuth, async (req, res) => {
    const error = await updateLearningSettings(req.session.userId!, req.body ?? {});
    if (error) return res.status(400).json({ error });
    return res.json(await learningStatus(req.session.userId!));
  });

  // How many votes a community word needs right now
  app.get("/api/community/rules", async (_req, res) => {
    const { required, activeLearners } = await requiredVotes();
    return res.json({
      requiredVotes: required,
      activeLearners,
      approvePercent: Math.round(CONSENSUS.approveShare * 100),
      rejectPercent: Math.round(CONSENSUS.rejectShare * 100),
      quorumPercent: Math.round(CONSENSUS.quorumShare * 100),
      minVotes: CONSENSUS.minVotes,
      maxVotes: CONSENSUS.maxVotes,
      reviewerAgreementXp: CONSENSUS.reviewerAgreementXp,
    });
  });

  // ----- Push notifications -----
  app.get("/api/push/key", async (_req, res) => {
    return res.json({ publicKey: (await getVapid()).publicKey });
  });

  app.post("/api/push/subscribe", requireAuth, async (req, res) => {
    const endpoint = req.body?.subscription?.endpoint ?? req.body?.endpoint;
    if (!isAllowedPushEndpoint(endpoint)) return res.status(400).json({ error: "Неподдерживаемый адрес уведомлений" });
    const userId = req.session.userId!;
    const existing = await storage.sqlAll("SELECT COUNT(*) AS c FROM push_subscriptions WHERE user_id = ?", [userId]);
    if (Number(existing[0]?.c) >= 10) {
      await storage.sqlRun(
        "DELETE FROM push_subscriptions WHERE endpoint IN (SELECT endpoint FROM push_subscriptions WHERE user_id = ? ORDER BY created_at ASC LIMIT 1)",
        [userId]);
    }
    await storage.sqlRun("DELETE FROM push_subscriptions WHERE endpoint = ?", [endpoint]);
    await storage.sqlRun("INSERT INTO push_subscriptions (endpoint, user_id, created_at) VALUES (?, ?, ?)",
      [endpoint, userId, new Date().toISOString()]);
    await updateLearningSettings(userId, { remindersEnabled: true });
    return res.json({ ok: true });
  });

  app.delete("/api/push/subscribe", requireAuth, async (req, res) => {
    const endpoint = req.body?.endpoint;
    if (typeof endpoint === "string") {
      await storage.sqlRun("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?", [endpoint, req.session.userId!]);
    }
    return res.json({ ok: true });
  });

  // The service worker asks for the text when a reminder arrives
  app.get("/api/push/message", async (req, res) => {
    if (!req.session?.userId) return res.json({ title: "Deve", body: "Время для урока шугнанского!" });
    return res.json(await reminderMessage(req.session.userId));
  });

  app.post("/api/push/test", requireAuth, async (req, res) => {
    const delivered = await pushToUser(req.session.userId!);
    if (delivered === 0) return res.status(404).json({ error: "Нет устройств для уведомлений" });
    return res.json({ delivered });
  });

  app.post("/api/admin/run-reminders", requireModerator, async (_req, res) => {
    return res.json(await runReminders());
  });

  // POST /api/admin/streak-reminders (moderator only)
  app.post("/api/admin/streak-reminders", requireModerator, async (_req, res) => {
    const users = await storage.getAllUsers();
    const today = new Date().toISOString().slice(0, 10);
    const sent: string[] = [];
    const skipped: string[] = [];

    for (const user of users) {
      if (!user.email) { skipped.push(user.username); continue; }
      if (user.currentStreak === 0) { skipped.push(user.username); continue; }
      // Only remind users who haven't been active today
      const lastActive = user.lastActiveDate?.slice(0, 10);
      if (lastActive === today) { skipped.push(user.username); continue; }

      try {
        await sendStreakReminder({
          displayName: user.displayName,
          email: user.email,
          streak: user.currentStreak,
        });
        sent.push(user.username);
      } catch (err: any) {
        console.error(`[streak-reminder] Failed to send to user ${user.username}: ${err.message}`);
        skipped.push(user.username);
      }
    }

    return res.json({ sent, skipped, total: users.length });
  });

  // ===== SUPPORT: feedback, crash reports, moderator inbox =====

  // A user reports a problem or sends an idea (signed in or not)
  app.post("/api/feedback", (req, res) => {
    if (isFeedbackLimited(clientIp(req))) {
      return res.status(429).json({ error: "Слишком много сообщений. Попробуйте через несколько минут." });
    }
    const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    const type = req.body?.type === "idea" ? "idea" : req.body?.type === "word" ? "word" : "problem";
    const contact = typeof req.body?.contact === "string" ? req.body.contact.trim().slice(0, 200) : "";
    if (message.length < 3) return res.status(400).json({ error: "Напишите хотя бы пару слов" });
    if (message.length > 2000) return res.status(400).json({ error: "Сообщение слишком длинное" });
    const page = typeof req.body?.page === "string" ? req.body.page : null;
    const ua = String(req.headers["user-agent"] || "").slice(0, 300);
    report({
      kind: "feedback",
      message: `[${type}] ${message}`,
      details: [contact && `Contact: ${contact}`, `Device: ${ua}`].filter(Boolean).join("\n"),
      userId: req.session?.userId ?? null,
      page,
    });
    return res.json({ ok: true });
  });

  // The app on a user's phone hit an error (sent by the error screen and window handlers)
  app.post("/api/client-error", (req, res) => {
    if (isClientErrorLimited(clientIp(req))) return res.status(204).end();
    const message = typeof req.body?.message === "string" ? req.body.message : "";
    if (!message) return res.status(204).end();
    const stack = typeof req.body?.stack === "string" ? req.body.stack : "";
    const ua = String(req.headers["user-agent"] || "").slice(0, 300);
    report({
      kind: "client_error",
      message,
      details: `${stack}\n\nDevice: ${ua}`.trim(),
      userId: req.session?.userId ?? null,
      page: typeof req.body?.page === "string" ? req.body.page : null,
    });
    return res.status(204).end();
  });

  // Moderator: download a fresh copy of the whole database (SQLite only)
  app.get("/api/admin/backup", requireModerator, async (_req, res) => {
    if (!backupsSupported()) return res.status(404).json({ error: "Backups are made by the database provider" });
    try {
      const { gz } = await makeBackup(storage);
      res.setHeader("Content-Type", "application/gzip");
      res.setHeader("Content-Disposition", `attachment; filename="${backupFileName()}"`);
      res.setHeader("Cache-Control", "no-store");
      return res.send(gz);
    } catch (e) {
      return sendError(res, e);
    }
  });

  // Moderator inbox: errors and feedback, newest first
  app.get("/api/admin/events", requireModerator, async (req, res) => {
    try {
      const kind = typeof req.query.kind === "string" ? req.query.kind : undefined;
      const status = typeof req.query.status === "string" ? req.query.status : undefined;
      return res.json(await listEvents(kind, status, Number(req.query.limit) || 100));
    } catch (e) {
      return sendError(res, e);
    }
  });

  app.get("/api/admin/events/counts", requireModerator, async (_req, res) => {
    try {
      return res.json(await countNewEvents());
    } catch (e) {
      return sendError(res, e);
    }
  });

  app.post("/api/admin/events/:id/status", requireModerator, async (req, res) => {
    try {
      const status = req.body?.status === "new" ? "new" : "done";
      const ok = await setEventStatus(String(req.params.id), status);
      return ok ? res.json({ ok: true }) : res.status(404).json({ error: "Not found" });
    } catch (e) {
      return sendError(res, e);
    }
  });

  return httpServer;
}
