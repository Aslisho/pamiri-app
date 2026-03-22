import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import bcrypt from "bcryptjs";
import { storage } from "./storage";
import { sendStreakReminder } from "./email";
import { randomBytes } from "crypto";
import { sendPasswordResetEmail } from "./email";
import {
  insertWordSchema, insertVoteSchema, insertNewsSchema,
  insertSuggestionSchema, insertSuggestionVoteSchema,
  registerUserSchema, loginSchema,
  CATEGORY_UNLOCKS, getLevelFromXp, getXpForNextLevel,
  type QuizQuestion, type Word, type User,
} from "@shared/schema";

/** Strip password hash before sending user to client */
function safeUser(u: User): Omit<User, "password"> {
  const { password: _pw, ...rest } = u;
  return rest;
}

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

function requireModerator(req: Request, res: Response, next: NextFunction) {
  if (!req.session?.userId || req.session.role !== "moderator") {
    return res.status(403).json({ error: "Доступ запрещён" });
  }
  next();
}

// ─── Rate limiters ───────────────────────────────────────────────────────────
const voteRateMap = new Map<string, number[]>();
const VOTE_RATE_LIMIT = 30;
const VOTE_RATE_WINDOW = 60_000;

function isRateLimited(userId: string): boolean {
  const now = Date.now();
  const timestamps = (voteRateMap.get(userId) || []).filter(t => now - t < VOTE_RATE_WINDOW);
  if (timestamps.length >= VOTE_RATE_LIMIT) return true;
  timestamps.push(now);
  voteRateMap.set(userId, timestamps);
  // Clean up entries older than window to prevent unbounded map growth
  if (timestamps.length === 1) {
    setTimeout(() => {
      const cur = voteRateMap.get(userId);
      if (cur && cur.every(t => Date.now() - t >= VOTE_RATE_WINDOW)) voteRateMap.delete(userId);
    }, VOTE_RATE_WINDOW);
  }
  return false;
}

// Login rate limiter: 10 attempts per IP per minute
const loginRateMap = new Map<string, number[]>();
const LOGIN_RATE_LIMIT = 10;
const LOGIN_RATE_WINDOW = 60_000;

function isLoginRateLimited(ip: string): boolean {
  const now = Date.now();
  const timestamps = (loginRateMap.get(ip) || []).filter(t => now - t < LOGIN_RATE_WINDOW);
  if (timestamps.length >= LOGIN_RATE_LIMIT) return true;
  timestamps.push(now);
  loginRateMap.set(ip, timestamps);
  if (timestamps.length === 1) {
    setTimeout(() => {
      const cur = loginRateMap.get(ip);
      if (cur && cur.every(t => Date.now() - t >= LOGIN_RATE_WINDOW)) loginRateMap.delete(ip);
    }, LOGIN_RATE_WINDOW);
  }
  return false;
}

const AUTO_APPROVE_THRESHOLD = 5;

// In-memory password reset tokens (15-minute expiry, cleared on use)
const resetTokenMap = new Map<string, { userId: string; expiresAt: number }>();

// ─── Routes ──────────────────────────────────────────────────────────────────
export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Auth - Register
  app.post("/api/auth/register", async (req, res) => {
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
        // Allow legacy users (no password) to claim their account
        const existingHash = await storage.getPasswordHash(existing.id);
        if (existingHash) {
          return res.status(409).json({ error: "Имя пользователя уже занято" });
        }
        const passwordHash = await bcrypt.hash(parsed.password, 10);
        await storage.setPasswordHash(existing.id, passwordHash);
        if (email) await storage.setUserEmail(existing.id, email);
        req.session.userId = existing.id;
        req.session.role = existing.role;
        return res.json(safeUser(existing));
      }

      const passwordHash = await bcrypt.hash(parsed.password, 10);

      const user = await storage.createUser(
        {
          username: parsed.username.trim(),
          displayName: parsed.displayName.trim(),
          email,
          preferredLanguage: parsed.preferredLanguage || "ru",
          preferredScript: parsed.preferredScript || "latin",
          email: parsed.email?.trim() || undefined,
        },
        passwordHash
      );

      req.session.userId = user.id;
      req.session.role = user.role;
      return res.json(safeUser(user));
    } catch (e: any) {
      if (e.name === "ZodError") {
        return res.status(400).json({ error: e.errors[0]?.message || "Ошибка валидации" });
      }
      return res.status(500).json({ error: e.message });
    }
  });

  // Auth - Login (accepts username or email)
  app.post("/api/auth/login", async (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    if (isLoginRateLimited(ip)) {
      return res.status(429).json({ error: "Too many login attempts. Please try again in a minute." });
    }
    try {
      const parsed = loginSchema.parse(req.body);
      const identifier = parsed.usernameOrEmail.trim();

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
        return res.status(401).json({ error: "Неверные данные для входа" });
      }

      const storedHash = await storage.getPasswordHash(user.id);
      if (!storedHash) {
        return res.status(401).json({ error: "Неверные данные для входа" });
      }

      const valid = await bcrypt.compare(parsed.password, storedHash);
      if (!valid) {
        return res.status(401).json({ error: "Неверные данные для входа" });
      }

      req.session.userId = user.id;
      req.session.role = user.role;
      return res.json(safeUser(user));
    } catch (e: any) {
      if (e.name === "ZodError") {
        return res.status(400).json({ error: "Введите имя пользователя / email и пароль" });
      }
      return res.status(500).json({ error: e.message });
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
      if (!currentPassword || !newPassword || newPassword.length < 6) {
        return res.status(400).json({ error: "Новый пароль должен содержать минимум 6 символов" });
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
      return res.json({ success: true });
    } catch (e: any) {
      return res.status(500).json({ error: e.message });
    }
  });

  // Forgot password — sends reset token to user's email
  app.post("/api/auth/forgot-password", async (req, res) => {
    try {
      const { email } = req.body;
      if (!email || !email.includes("@")) {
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
      const expiresAt = Date.now() + 15 * 60 * 1000;
      resetTokenMap.set(token, { userId: user.id, expiresAt });
      setTimeout(() => resetTokenMap.delete(token), 15 * 60 * 1000);

      return res.json({ sent: true });
    } catch (e: any) {
      return res.status(500).json({ error: e.message });
    }
  });

  // Reset password using the token from forgot-password
  app.post("/api/auth/reset-password", async (req, res) => {
    try {
      const { token, newPassword } = req.body;
      if (!token || !newPassword || newPassword.length < 6) {
        return res.status(400).json({ error: "Новый пароль должен содержать минимум 6 символов" });
      }
      const entry = resetTokenMap.get(token.toUpperCase());
      if (!entry || Date.now() > entry.expiresAt) {
        return res.status(400).json({ error: "Неверный или истёкший код сброса" });
      }
      const newHash = await bcrypt.hash(newPassword, 10);
      await storage.setPasswordHash(entry.userId, newHash);
      resetTokenMap.delete(token.toUpperCase());
      return res.json({ success: true });
    } catch (e: any) {
      return res.status(500).json({ error: e.message });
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
    return res.json(user);
  });

  app.get("/api/users/:id/stats", async (req, res) => {
    const user = await storage.getUser(req.params.id);
    if (!user) return res.status(404).json({ error: "User not found" });
    const badges = await storage.getBadgesForUser(user.id);
    const progress = await storage.getUserProgress(user.id);
    const wordsLearned = progress.filter(p => p.masteryLevel >= 1).length;
    const allWords = await storage.getAllVerifiedWords();
    const communityWords = allWords.filter(w => w.addedByUserId === user.id);
    const leaderboard = await storage.getLeaderboard();
    const rank = leaderboard.findIndex(u => u.id === user.id) + 1;

    return res.json({
      ...user,
      badges,
      wordsLearned,
      wordsContributed: communityWords.length,
      globalRank: rank || leaderboard.length + 1,
    });
  });

  // Update preferences (authenticated)
  app.put("/api/users/preferences", requireAuth, async (req, res) => {
    const { preferredLanguage, preferredScript } = req.body;
    const user = await storage.updateUserPreferences(
      req.session.userId!,
      preferredLanguage,
      preferredScript,
    );
    if (!user) return res.status(404).json({ error: "User not found" });
    return res.json(user);
  });

  app.get("/api/leaderboard", async (_req, res) => {
    const users = await storage.getLeaderboard();
    return res.json(users);
  });

  // ===== WORDS =====

  // Check if a word already exists (by latin spelling)
  app.get("/api/words/check-duplicate", async (req, res) => {
    const latin = ((req.query.latin as string) || "").trim().toLowerCase();
    if (!latin) return res.json({ exists: false, word: null });
    const allWords = await storage.getAllVerifiedWords();
    const unverified = await storage.getUnverifiedWords();
    const match = [...allWords, ...unverified].find(
      w => w.latinPamiri.toLowerCase() === latin
    );
    return res.json({ exists: !!match, word: match || null });
  });

  app.get("/api/words", async (req, res) => {
    const category = req.query.category as string | undefined;
    if (category) {
      const words = await storage.getWordsByCategory(category);
      return res.json(words);
    }
    const words = await storage.getAllVerifiedWords();
    return res.json(words);
  });

  app.get("/api/words/unlocked/:userId", async (req, res) => {
    const words = await storage.getUnlockedWordsForUser(req.params.userId);
    return res.json(words);
  });

  app.get("/api/words/categories/:userId", async (req, res) => {
    const cats = await storage.getCategoriesWithUnlockInfo(req.params.userId);
    return res.json(cats);
  });

  // Submit a word (authenticated — userId from session)
  app.post("/api/words", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const parsed = insertWordSchema.parse({
        ...req.body,
        source: "community",
        addedByUserId: userId,
      });
      const word = await storage.createWord(parsed);

      // Award 50 XP for contributing
      await storage.updateUserXp(userId, 50);
      await storage.createXpLog({
        userId,
        actionType: "word_contribution",
        xpEarned: 50,
        details: `Contributed word: ${parsed.latinPamiri}`,
      });
      await storage.updateUserStreak(userId);
      // Check word warrior badge
      const allWords = await storage.getAllVerifiedWords();
      const unverified = await storage.getUnverifiedWords();
      const userWords = [...allWords, ...unverified].filter(w => w.addedByUserId === userId);
      if (userWords.length >= 10 && !(await storage.hasBadge(userId, "word_warrior"))) {
        await storage.createBadge({ userId, badgeType: "word_warrior" });
      }

      return res.json(word);
    } catch (e: any) {
      return res.status(400).json({ error: e.message });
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
    const word = await storage.approveWord(Number(req.params.id));
    if (!word) return res.status(404).json({ error: "Word not found" });
    return res.json(word);
  });

  app.post("/api/words/:id/reject", requireModerator, async (req, res) => {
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
      const isUnverifiedReview = wordBefore && !wordBefore.verified;

      const existingVotes = isUnverifiedReview
        ? await storage.getVotesForWord(parsed.wordId)
        : [];
      const isFirstVote = !existingVotes.some(v => v.userId === userId);

      const vote = await storage.createVote(parsed);

      let xpEarned = 0;
      if (isUnverifiedReview && isFirstVote) {
        xpEarned = 5;
        await storage.updateUserXp(userId, xpEarned);
        await storage.updateUserStreak(userId);
        await storage.createXpLog({
          userId,
          actionType: "word_review",
          xpEarned,
          details: `Reviewed community word: ${wordBefore!.latinPamiri}`,
        });
      }

      const word = await storage.getWordById(parsed.wordId);

      let autoApproved = false;
      if (word && !word.verified && word.upvotesCount >= AUTO_APPROVE_THRESHOLD) {
        await storage.approveWord(word.id);
        autoApproved = true;
      }

      return res.json({ vote, word: autoApproved ? { ...word, verified: true } : word, xpEarned, autoApproved });
    } catch (e: any) {
      return res.status(400).json({ error: e.message });
    }
  });

  // ===== WORD SUGGESTIONS =====

  app.get("/api/words/:id/suggestions", async (req, res) => {
    const userId = req.query.userId as string | undefined;
    const suggestions = await storage.getSuggestionsForWord(Number(req.params.id));
    if (!userId) return res.json(suggestions);

    const enriched = await Promise.all(suggestions.map(async (s) => {
      const votes = await storage.getSuggestionVotesForSuggestion(s.id);
      const userVote = votes.find(v => v.userId === userId);
      return { ...s, userVoteType: userVote?.voteType || null };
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

      const word = await storage.getWordById(parsed.wordId);
      if (!word) return res.status(404).json({ error: "Word not found" });

      const suggestion = await storage.createSuggestion(parsed);

      await storage.updateUserXp(userId, 5);
      await storage.updateUserStreak(userId);
      await storage.createXpLog({
        userId,
        actionType: "word_suggestion",
        xpEarned: 5,
        details: `Suggested correction for: ${word.latinPamiri}`,
      });

      return res.json({ suggestion, xpEarned: 5 });
    } catch (e: any) {
      return res.status(400).json({ error: e.message });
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

      const vote = await storage.createSuggestionVote(parsed);
      const updated = await storage.getSuggestionById(parsed.suggestionId);
      return res.json({ vote, suggestion: updated });
    } catch (e: any) {
      return res.status(400).json({ error: e.message });
    }
  });

  // Mod-only: manage suggestions
  app.post("/api/suggestions/:id/approve", requireModerator, async (req, res) => {
    const word = await storage.approveSuggestion(Number(req.params.id));
    if (!word) return res.status(404).json({ error: "Suggestion not found" });
    return res.json(word);
  });

  app.post("/api/suggestions/:id/reject", requireModerator, async (req, res) => {
    const rejected = await storage.rejectSuggestion(Number(req.params.id));
    if (!rejected) return res.status(404).json({ error: "Suggestion not found" });
    return res.json({ success: true });
  });

  app.get("/api/admin/suggestions", requireModerator, async (_req, res) => {
    const suggestions = await storage.getAllPendingSuggestions();
    return res.json(suggestions);
  });

  // ===== PROGRESS =====

  app.get("/api/progress/:userId", async (req, res) => {
    const prog = await storage.getUserProgress(req.params.userId);
    return res.json(prog);
  });

  // Record answer (authenticated)
  app.post("/api/progress", requireAuth, async (req, res) => {
    const userId = req.session.userId!;
    const { wordId, correct } = req.body;
    if (wordId === undefined || correct === undefined) {
      return res.status(400).json({ error: "Missing fields" });
    }
    const prog = await storage.recordAnswer(userId, Number(wordId), Boolean(correct));
    return res.json(prog);
  });

  // ===== QUIZ =====

  const normalizeAnswer = (s: string) =>
    (s || "").trim().normalize("NFC").toLowerCase();

  app.get("/api/quiz/:userId", async (req, res) => {
    const user = await storage.getUser(req.params.userId);
    if (!user) return res.status(404).json({ error: "User not found" });

    const category = req.query.category as string | undefined;
    let pool: Word[];
    if (category) {
      pool = (await storage.getWordsByCategory(category)).filter(w => {
        const unlock = CATEGORY_UNLOCKS[w.category];
        return unlock && user.level >= unlock.level;
      });
    } else {
      pool = await storage.getUnlockedWordsForUser(user.id);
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

    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    const quizWords = shuffled.slice(0, Math.min(10, pool.length));

    const questions: QuizQuestion[] = quizWords.map((word) => {
      const direction = Math.random() > 0.5 ? "pamiri_to_meaning" : "meaning_to_pamiri";

      const wordKey = normalizeAnswer(word.latinPamiri) + "|" + normalizeAnswer(word.english);
      const otherWords = pool
        .filter(w => {
          const k = normalizeAnswer(w.latinPamiri) + "|" + normalizeAnswer(w.english);
          return k !== wordKey;
        })
        .sort(() => Math.random() - 0.5)
        .slice(0, 3);

      if (direction === "pamiri_to_meaning") {
        const pamiriText = script === "cyrillic" && word.cyrillicPamiri ? word.cyrillicPamiri : word.latinPamiri;
        const correctAnswer = `${word.russian} / ${word.english}`;
        const wrongOptions = otherWords
          .map(w => `${w.russian} / ${w.english}`)
          .filter(o => normalizeAnswer(o) !== normalizeAnswer(correctAnswer));
        const seen = new Set<string>([normalizeAnswer(correctAnswer)]);
        const uniqueWrong = wrongOptions.filter(o => {
          const k = normalizeAnswer(o); if (seen.has(k)) return false; seen.add(k); return true;
        });
        const options = [correctAnswer, ...uniqueWrong].sort(() => Math.random() - 0.5);

        return {
          wordId: word.id,
          questionType: "multiple_choice" as const,
          prompt: pamiriText,
          correctAnswer,
          options,
        };
      } else {
        const meaningText = `${word.russian} / ${word.english}`;
        const correctAnswer = script === "cyrillic" && word.cyrillicPamiri ? word.cyrillicPamiri : word.latinPamiri;
        const wrongOptions = otherWords
          .map(w => script === "cyrillic" && w.cyrillicPamiri ? w.cyrillicPamiri : w.latinPamiri)
          .filter(o => normalizeAnswer(o) !== normalizeAnswer(correctAnswer));
        const seen2 = new Set<string>([normalizeAnswer(correctAnswer)]);
        const uniqueWrong2 = wrongOptions.filter(o => {
          const k = normalizeAnswer(o); if (seen2.has(k)) return false; seen2.add(k); return true;
        });
        const options = [correctAnswer, ...uniqueWrong2].sort(() => Math.random() - 0.5);

        return {
          wordId: word.id,
          questionType: "multiple_choice" as const,
          prompt: meaningText,
          correctAnswer,
          options,
        };
      }
    });

    return res.json(questions);
  });

  // Quiz complete (authenticated — userId from session, score validated)
  app.post("/api/quiz/complete", requireAuth, async (req, res) => {
    const userId = req.session.userId!;
    const { score, totalQuestions, categoryId } = req.body;

    const user = await storage.getUser(userId);
    if (!user) return res.status(404).json({ error: "User not found" });

    // Validate score: clamp to valid range
    const maxQuestions = Math.min(Math.max(Number(totalQuestions) || 0, 1), 10);
    const validatedScore = Math.max(0, Math.min(Number(score) || 0, maxQuestions));

    const oldLevel = user.level;
    let xpEarned = validatedScore * 2;
    if (validatedScore === maxQuestions && maxQuestions > 0) xpEarned += 10;

    await storage.updateUserXp(userId, xpEarned);
    await storage.updateUserStreak(userId);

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
      newLevel,
      newBadges,
      newUnlocks,
      user: updatedUser,
    });
  });

  // Badges
  app.get("/api/badges/:userId", async (req, res) => {
    const badges = await storage.getBadgesForUser(req.params.userId);
    return res.json(badges);
  });

  // XP Log
  app.get("/api/xp-log/:userId", async (req, res) => {
    const logs = await storage.getXpLogForUser(req.params.userId);
    return res.json(logs);
  });

  // ===== ADMIN / MOD ENDPOINTS (all require moderator role) =====

  app.get("/api/admin/users", requireModerator, async (_req, res) => {
    const users = await storage.getAllUsers();
    return res.json(users);
  });

  app.delete("/api/admin/users/:id", requireModerator, async (req, res) => {
    const deleted = await storage.deleteUser(String(req.params.id));
    if (!deleted) return res.status(404).json({ error: "User not found" });
    return res.json({ success: true });
  });

  app.get("/api/admin/words", requireModerator, async (_req, res) => {
    const words = await storage.getAllWords();
    return res.json(words);
  });

  app.delete("/api/admin/words/:id", requireModerator, async (req, res) => {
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
      const parsed = insertNewsSchema.parse(req.body);
      const newsItem = await storage.createNews(parsed);
      return res.json(newsItem);
    } catch (e: any) {
      return res.status(400).json({ error: e.message });
    }
  });

  app.delete("/api/news/:id", requireModerator, async (req, res) => {
    const deleted = await storage.deleteNews(Number(req.params.id));
    if (!deleted) return res.status(404).json({ error: "News not found" });
    return res.json({ success: true });
  });

  // Streak reminders — can be triggered by a cron job or external scheduler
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
        console.error(`[streak-reminder] Failed to send to ${user.email}: ${err.message}`);
        skipped.push(user.username);
      }
    }

    return res.json({ sent, skipped, total: users.length });
  });

  return httpServer;
}
