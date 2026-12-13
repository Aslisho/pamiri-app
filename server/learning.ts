// Learning engine (spaced repetition, daily goal, streaks with freezes),
// community consensus for new words and corrections, and daily reminders.
//
// Everything here goes through storage.sqlAll / storage.sqlRun so it works the
// same on SQLite and PostgreSQL.
import { createSign, generateKeyPairSync, createPublicKey, type KeyObject, createPrivateKey } from "crypto";
import { storage } from "./storage";
import { recordWordDecision, recordCorrectionDecision } from "./myWords";
import { expertVerdict, voteWeightSql, knowsSql, isTrusted, TRUSTED } from "./experts";
import { sourceSummary } from "./sources";
import { CATEGORY_UNLOCKS, type Word } from "@shared/schema";

const num = (v: unknown) => Number(v ?? 0) || 0;

// ─── Schema additions ───────────────────────────────────────────────────────

export async function migrateLearning() {
  const tryRun = async (sql: string) => {
    try { await storage.sqlRun(sql); } catch { /* already there */ }
  };
  await tryRun("ALTER TABLE users ADD COLUMN daily_goal INTEGER NOT NULL DEFAULT 20");
  await tryRun("ALTER TABLE users ADD COLUMN streak_freezes INTEGER NOT NULL DEFAULT 0");
  await tryRun("ALTER TABLE users ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Asia/Dushanbe'");
  await tryRun("ALTER TABLE users ADD COLUMN reminder_hour INTEGER NOT NULL DEFAULT 19");
  await tryRun("ALTER TABLE users ADD COLUMN reminders_enabled INTEGER NOT NULL DEFAULT 0");
  await tryRun("ALTER TABLE users ADD COLUMN last_reminded_date TEXT");
  await tryRun("ALTER TABLE user_progress ADD COLUMN next_review_at TEXT");
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`);
  // What happened to each person's votes, so being right can be rewarded once
  // and shown back to them ("Сообщество согласилось с вами"). 8 Dec 2026.
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS vote_outcomes (
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    item_id INTEGER NOT NULL,
    label TEXT NOT NULL,
    matched INTEGER NOT NULL,
    xp INTEGER NOT NULL DEFAULT 0,
    settled_at TEXT NOT NULL,
    seen INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, kind, item_id)
  )`);
  await tryRun("CREATE INDEX IF NOT EXISTS idx_vote_outcomes_unseen ON vote_outcomes(user_id, seen)");
  await tryRun("CREATE INDEX IF NOT EXISTS idx_progress_due ON user_progress(user_id, next_review_at)");
  await tryRun("CREATE INDEX IF NOT EXISTS idx_xp_logs_user_time ON xp_logs(user_id, created_at)");
  // Words reviewed before spaced repetition existed are due now
  await storage.sqlRun("UPDATE user_progress SET next_review_at = last_reviewed_at WHERE next_review_at IS NULL AND last_reviewed_at IS NOT NULL");
}

// ─── Time zones ─────────────────────────────────────────────────────────────

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length > 64) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

/** YYYY-MM-DD of `at` in the given time zone */
export function localDate(tz: string, at = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export function localHour(tz: string, at = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(at));
}

/** UTC instant at which the local day containing `at` started */
export function startOfLocalDay(tz: string, at = new Date()): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(at).map((p) => [p.type, p.value]),
  );
  const sinceMidnight = (Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second)) * 1000;
  return new Date(Math.floor(at.getTime() / 1000) * 1000 - sinceMidnight);
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}

// ─── XP ─────────────────────────────────────────────────────────────────────

/** Every XP change goes through here so the XP log always adds up to the total */
export async function awardXp(userId: string, xp: number, actionType: string, details: string) {
  if (!xp) return;
  await storage.updateUserXp(userId, xp);
  await storage.createXpLog({ userId, actionType, xpEarned: xp, details });
}

// ─── Streaks (local days, with streak freezes) ──────────────────────────────

export const MAX_STREAK_FREEZES = 2;

interface LearnerRow {
  id: string; timezone: string; current_streak: number; longest_streak: number;
  last_active_date: string | null; streak_freezes: number; daily_goal: number;
  reminder_hour: number; reminders_enabled: number; last_reminded_date: string | null;
  total_xp: number; display_name: string;
}

async function getLearner(userId: string): Promise<LearnerRow | undefined> {
  const rows = await storage.sqlAll(
    `SELECT id, timezone, current_streak, longest_streak, last_active_date, streak_freezes, daily_goal,
            reminder_hour, reminders_enabled, last_reminded_date, total_xp, display_name
     FROM users WHERE id = ?`, [userId]);
  if (!rows[0]) return undefined;
  const r = rows[0];
  return {
    ...r,
    timezone: isValidTimeZone(r.timezone) ? r.timezone : "Asia/Dushanbe",
    current_streak: num(r.current_streak), longest_streak: num(r.longest_streak),
    streak_freezes: num(r.streak_freezes), daily_goal: num(r.daily_goal) || 20,
    reminder_hour: num(r.reminder_hour), reminders_enabled: num(r.reminders_enabled), total_xp: num(r.total_xp),
  };
}

/** Count today as a day of practice. Missed days are covered by streak freezes if the learner has enough. */
export async function touchStreak(userId: string, now = new Date()) {
  const u = await getLearner(userId);
  if (!u) return;
  const today = localDate(u.timezone, now);
  if (u.last_active_date === today) return;

  let streak = 1;
  let freezes = u.streak_freezes;
  if (u.last_active_date) {
    const gap = daysBetween(u.last_active_date, today);
    if (gap <= 0) return; // time zone moved backwards; keep today's state
    const missed = gap - 1;
    if (missed === 0) streak = u.current_streak + 1;
    else if (missed <= freezes) { freezes -= missed; streak = u.current_streak + 1; }
  }
  // Every 7 days in a row earns a streak freeze (up to 2 saved)
  if (streak % 7 === 0 && freezes < MAX_STREAK_FREEZES) freezes++;

  await storage.sqlRun(
    `UPDATE users SET current_streak = ?, longest_streak = ?, last_active_date = ?, streak_freezes = ?
     WHERE id = ? AND (last_active_date IS NULL OR last_active_date <> ?)`,
    [streak, Math.max(streak, u.longest_streak), today, freezes, userId, today],
  );
}

/** The streak as it stands now: 0 if it is already broken and freezes can't save it */
export function effectiveStreak(
  u: Pick<LearnerRow, "last_active_date" | "timezone" | "current_streak" | "streak_freezes">,
  now = new Date(),
): number {
  if (!u.last_active_date) return 0;
  const gap = daysBetween(u.last_active_date, localDate(u.timezone, now));
  if (gap <= 1) return u.current_streak;
  return gap - 1 <= u.streak_freezes ? u.current_streak : 0;
}

// ─── Spaced repetition ──────────────────────────────────────────────────────

/** Days until the next review, by mastery level (0–5) after a correct answer */
export const REVIEW_INTERVAL_DAYS = [0, 1, 3, 7, 14, 30];
const RETRY_AFTER_MS = 10 * 60 * 1000;

export async function recordReview(userId: string, wordId: number, correct: boolean, now = new Date()) {
  const rows = await storage.sqlAll("SELECT id, mastery_level FROM user_progress WHERE user_id = ? AND word_id = ?", [userId, wordId]);
  const before = rows[0] ? num(rows[0].mastery_level) : 0;
  const mastery = correct ? Math.min(5, before + 1) : Math.max(0, before - 1);
  const next = new Date(now.getTime() + (correct ? REVIEW_INTERVAL_DAYS[mastery] * 86400000 : RETRY_AFTER_MS)).toISOString();
  const at = now.toISOString();
  if (rows[0]) {
    await storage.sqlRun(
      `UPDATE user_progress SET correct_count = correct_count + ?, incorrect_count = incorrect_count + ?,
         mastery_level = ?, last_reviewed_at = ?, next_review_at = ? WHERE id = ?`,
      [correct ? 1 : 0, correct ? 0 : 1, mastery, at, next, rows[0].id]);
  } else {
    try {
      await storage.sqlRun(
        `INSERT INTO user_progress (user_id, word_id, correct_count, incorrect_count, mastery_level, last_reviewed_at, next_review_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [userId, wordId, correct ? 1 : 0, correct ? 0 : 1, mastery, at, next]);
    } catch {
      // Another request inserted it at the same moment: update instead
      return recordReview(userId, wordId, correct, now);
    }
  }
  return { wordId, masteryLevel: mastery, nextReviewAt: next };
}

export interface LessonPick { word: Word; isNew: boolean; isReview: boolean }

const CATEGORY_ORDER = Object.keys(CATEGORY_UNLOCKS);

/**
 * Pick words for the next lesson, like a Duolingo session:
 * words due for review first, then new words following the path of topics
 * (Greetings → Numbers → …), then practice of the weakest words.
 * The path moves on as soon as a topic's words have been introduced.
 */
/** How long a newly accepted community word gets priority in lessons */
export const FRESH_COMMUNITY_DAYS = 30;

export async function pickLessonWords(userId: string, pool: Word[], size = 10, now = new Date()): Promise<LessonPick[]> {
  const progress = await storage.sqlAll(
    "SELECT word_id, mastery_level, next_review_at FROM user_progress WHERE user_id = ?", [userId]);
  const seen = new Map<number, { mastery: number; due: string | null }>(
    progress.map((p: any) => [num(p.word_id), { mastery: num(p.mastery_level), due: p.next_review_at }]));
  const nowIso = now.toISOString();
  const shuffle = <T,>(a: T[]) => a.map((x) => [Math.random(), x] as const).sort((x, y) => x[0] - y[0]).map((x) => x[1]);

  const due = pool
    .filter((w) => { const s = seen.get(w.id); return s && (!s.due || s.due <= nowIso); })
    .sort((a, b) => (seen.get(a.id)!.due || "").localeCompare(seen.get(b.id)!.due || ""));

  // Unseen words in path order: topic by topic, shuffled inside a topic
  const unseen = pool.filter((w) => !seen.has(w.id));
  const pathNew: Word[] = [];
  // Words the community accepted recently come first in their topic, so every
  // learner meets them in the next lesson that reaches that topic (owner, 8 Dec 2026)
  const recentSince = new Date(now.getTime() - FRESH_COMMUNITY_DAYS * 86400000).toISOString();
  const fresh = (w: Word) => w.source === "community" && (w.createdAt || "") >= recentSince;
  for (const cat of CATEGORY_ORDER) {
    const inTopic = unseen.filter((w) => w.category === cat);
    pathNew.push(...shuffle(inTopic.filter(fresh)), ...shuffle(inTopic.filter((w) => !fresh(w))));
  }
  pathNew.push(...shuffle(unseen.filter((w) => !CATEGORY_ORDER.includes(w.category))));

  // Many reviews waiting → fewer new words
  const newCount = due.length >= 8 ? 2 : due.length >= 5 ? 3 : 5;
  const picks: LessonPick[] = [];
  const taken = new Set<number>();
  const add = (w: Word, isNew: boolean, isReview: boolean) => { taken.add(w.id); picks.push({ word: w, isNew, isReview }); };

  for (const w of due.slice(0, size - Math.min(newCount, pathNew.length))) add(w, false, true);
  for (const w of pathNew.slice(0, newCount)) add(w, true, false);

  // Practice: weakest words already seen
  const practice = shuffle(pool.filter((w) => !taken.has(w.id) && seen.has(w.id)))
    .sort((a, b) => seen.get(a.id)!.mastery - seen.get(b.id)!.mastery);
  for (const w of practice) { if (picks.length >= size) break; add(w, false, false); }

  // A new learner has little to practise: introduce a few more new words (up to 8)
  for (const w of pathNew) {
    if (picks.length >= Math.min(size, 8)) break;
    if (!taken.has(w.id)) add(w, true, false);
  }

  // New words come first, so they are introduced before the reviews
  return [...picks.filter((p) => p.isNew), ...shuffle(picks.filter((p) => !p.isNew))];
}

/** Topics the learner has reached on the path (any word in them already introduced) */
export async function reachedCategories(userId: string): Promise<Set<string>> {
  const rows = await storage.sqlAll(
    "SELECT DISTINCT w.category AS category FROM user_progress p JOIN words w ON w.id = p.word_id WHERE p.user_id = ?", [userId]);
  return new Set(rows.map((r: any) => r.category));
}

// ─── Learner status (home screen) ───────────────────────────────────────────

export const DAILY_GOALS = [10, 20, 30, 50];

export async function xpToday(userId: string, tz: string, now = new Date()): Promise<number> {
  const rows = await storage.sqlAll(
    "SELECT COALESCE(SUM(xp_earned), 0) AS xp FROM xp_logs WHERE user_id = ? AND created_at >= ?",
    [userId, startOfLocalDay(tz, now).toISOString()]);
  return num(rows[0]?.xp);
}

export async function learningStatus(userId: string, now = new Date()) {
  const u = await getLearner(userId);
  if (!u) return undefined;
  const today = await xpToday(userId, u.timezone, now);
  const dueRows = await storage.sqlAll(
    `SELECT COUNT(*) AS c FROM user_progress p JOIN words w ON w.id = p.word_id
     WHERE p.user_id = ? AND w.verified = 1 AND (p.next_review_at IS NULL OR p.next_review_at <= ?)`,
    [userId, now.toISOString()]);
  const subs = await storage.sqlAll("SELECT COUNT(*) AS c FROM push_subscriptions WHERE user_id = ?", [userId]);
  const studiedToday = u.last_active_date === localDate(u.timezone, now);
  return {
    dailyGoal: u.daily_goal,
    xpToday: today,
    goalReached: today >= u.daily_goal,
    streak: effectiveStreak(u, now),
    longestStreak: u.longest_streak,
    studiedToday,
    streakFreezes: u.streak_freezes,
    maxStreakFreezes: MAX_STREAK_FREEZES,
    dueReviews: num(dueRows[0]?.c),
    timezone: u.timezone,
    remindersEnabled: !!u.reminders_enabled,
    reminderHour: u.reminder_hour,
    pushDevices: num(subs[0]?.c),
  };
}

export async function updateLearningSettings(userId: string, body: any): Promise<string | null> {
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (body.dailyGoal !== undefined) {
    if (!DAILY_GOALS.includes(Number(body.dailyGoal))) return "Дневная цель: 10, 20, 30 или 50 XP";
    sets.push("daily_goal = ?"); vals.push(Number(body.dailyGoal));
  }
  if (body.timezone !== undefined) {
    if (!isValidTimeZone(body.timezone)) return "Неизвестный часовой пояс";
    sets.push("timezone = ?"); vals.push(body.timezone);
  }
  if (body.reminderHour !== undefined) {
    const h = Number(body.reminderHour);
    if (!Number.isInteger(h) || h < 0 || h > 23) return "Время напоминания: от 0 до 23 часов";
    sets.push("reminder_hour = ?"); vals.push(h);
  }
  if (body.remindersEnabled !== undefined) {
    sets.push("reminders_enabled = ?"); vals.push(body.remindersEnabled ? 1 : 0);
  }
  if (sets.length === 0) return "Нечего сохранять";
  await storage.sqlRun(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`, [...vals, userId]);
  return null;
}

// ─── Community consensus ────────────────────────────────────────────────────

export const CONSENSUS = {
  /** Share of the community active in the last 30 days whose votes are needed */
  quorumShare: 0.15,
  minVotes: 3,
  /** Was 30: with ~370 active people no word could reach it, so nothing was
   *  decided after 6 Dec. Lowered to 10 by the owner on 9 Dec 2026. */
  maxVotes: 10,
  /** Accept when at least this share of votes is "yes" */
  approveShare: 0.75,
  /** Turn down when less than this share is "yes" */
  rejectShare: 0.4,
  activeDays: 30,
  /** XP for a vote that matches the final decision; the vote itself earns nothing (8 Dec 2026) */
  reviewerAgreementXp: 8,
  /** A native speaker's vote counts this many times (owner decision, 8 Dec 2026) */
  nativeWeight: 2,
};

/** Votes needed for a decision, growing with the number of active learners */
export async function requiredVotes(now = new Date()): Promise<{ required: number; activeLearners: number }> {
  const since = new Date(now.getTime() - CONSENSUS.activeDays * 86400000).toISOString().slice(0, 10);
  const rows = await storage.sqlAll(
    "SELECT COUNT(*) AS c FROM users WHERE last_active_date IS NOT NULL AND last_active_date >= ?", [since]);
  const active = num(rows[0]?.c);
  const required = Math.min(CONSENSUS.maxVotes, Math.max(CONSENSUS.minVotes, Math.ceil(active * CONSENSUS.quorumShare)));
  return { required, activeLearners: active };
}

/** Only people who have finished at least one lesson may vote (stops throwaway accounts) */
export async function canVote(userId: string): Promise<boolean> {
  const rows = await storage.sqlAll(
    "SELECT COUNT(*) AS c FROM xp_logs WHERE user_id = ? AND action_type = 'quiz_complete'", [userId]);
  if (num(rows[0]?.c) > 0) return true;
  const u = await storage.getUser(userId);
  return u?.role === "moderator";
}

export type Decision = "approved" | "rejected" | "pending";

export function decide(up: number, down: number, required: number): Decision {
  const total = up + down;
  if (total < required) return "pending";
  if (up / total >= CONSENSUS.approveShare) return "approved";
  if (up / total < CONSENSUS.rejectShare) return "rejected";
  return "pending";
}

// ─── Checking rewards ───────────────────────────────────────────────────────
// Votes earn XP only when they match the final decision, so voting at random
// never pays and "Не знаю" is always the safe choice.

/** Checker badges: votes that matched the decision, while staying accurate */
export const CHECKER_BADGES = [
  { type: "checker_10", matched: 10 },
  { type: "checker_50", matched: 50 },
  { type: "checker_150", matched: 150 },
] as const;
export const CHECKER_MIN_ACCURACY = 0.7;
/** Accuracy is shown once this many votes are decided */
export const CHECKER_MIN_DECIDED = 5;

export async function checkerStats(userId: string) {
  const rows = await storage.sqlAll(
    "SELECT COUNT(*) AS decided, SUM(matched) AS matched FROM vote_outcomes WHERE user_id = ?", [userId]);
  const decided = num(rows[0]?.decided), matched = num(rows[0]?.matched);
  return { decided, matched, accuracy: decided ? matched / decided : 0 };
}

async function grantCheckerBadges(userId: string) {
  const { matched, accuracy } = await checkerStats(userId);
  if (accuracy < CHECKER_MIN_ACCURACY) return;
  for (const b of CHECKER_BADGES) {
    if (matched >= b.matched && !(await storage.hasBadge(userId, b.type))) {
      await storage.createBadge({ userId, badgeType: b.type });
    }
  }
}

/** Level-up: the first time someone becomes a trusted checker they get a badge and XP */
export const TRUSTED_LEVEL_UP_XP = 50;
async function crownTrustedChecker(userId: string) {
  if (await storage.hasBadge(userId, "trusted_checker")) return;
  if (!(await isTrusted(userId))) return;
  await storage.createBadge({ userId, badgeType: "trusted_checker" });
  await awardXp(userId, TRUSTED_LEVEL_UP_XP, "level_up", `🎉 Новый уровень: Знаток языка — ваш голос теперь ×${TRUSTED.weight}`);
}

/**
 * A word or correction was decided: remember for every voter whether they
 * were right, and give XP to those who were. Safe to call twice.
 */
export async function settleVoters(
  table: "word_votes" | "suggestion_votes", idCol: string, id: number,
  side: "up" | "down", kind: "word" | "correction", label: string,
) {
  // "Пишется иначе" was neither a yes nor a no: it proposed a spelling, which is
  // decided on its own. It is never counted as a miss (it would hurt accuracy and trust).
  const voters = await storage.sqlAll(
    `SELECT user_id, vote_type FROM ${table} WHERE ${idCol} = ? AND (reason IS NULL OR reason <> 'spelling')`, [id]);
  const now = new Date().toISOString();
  for (const v of voters) {
    const matched = v.vote_type === side;
    const xp = matched ? CONSENSUS.reviewerAgreementXp : 0;
    const added = await storage.sqlRun(
      `INSERT INTO vote_outcomes (user_id, kind, item_id, label, matched, xp, settled_at, seen)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0) ON CONFLICT (user_id, kind, item_id) DO NOTHING`,
      [v.user_id, kind, id, label, matched ? 1 : 0, xp, now]);
    if (added !== 1) continue;
    if (matched) {
      await awardXp(v.user_id, xp, "review_agreement",
        side === "up" ? `Сообщество согласилось с вами: ${label}` : `Сообщество согласилось убрать: ${label}`);
    }
    await grantCheckerBadges(v.user_id);
    await crownTrustedChecker(v.user_id);
  }
}

/**
 * The crowd alone can't decide: at least one native speaker or trusted checker
 * must have voted the winning way (owner, 9 Dec 2026: excited newcomers vote on
 * words they don't know). Experts still decide on their own.
 */
export function needsKnower(d: Decision, knowers: { up: number; down: number }): Decision {
  if (d === "approved" && knowers.up === 0) return "pending";
  if (d === "rejected" && knowers.down === 0) return "pending";
  return d;
}

/**
 * Dictionary points are evidence, not a voter: a word or correction is accepted
 * only when at least one person also said yes.
 */
export function needsPerson(d: Decision, peopleUp: number): Decision {
  return d === "approved" && peopleUp === 0 ? "pending" : d;
}

export type SettleOptions = {
  /** Only accept, never turn down (used when re-checking the waiting list at start-up) */
  approveOnly?: boolean;
};

/** A trusted expert's vote decides at once; otherwise the community's votes do */
async function withExperts(
  community: Decision, table: "word_votes" | "suggestion_votes", idCol: "word_id" | "suggestion_id", id: number,
  opts: SettleOptions,
): Promise<Decision> {
  const expert = await expertVerdict(table, idCol, id);
  const decision: Decision = expert === "up" ? "approved" : expert === "down" ? "rejected" : community;
  return opts.approveOnly && decision === "rejected" ? "pending" : decision;
}

/**
 * Check a pending community word after a vote. Applies the decision exactly once,
 * even when many votes arrive at the same moment.
 */
export async function settleWord(wordId: number, onApproved: (w: Word) => Promise<void>, opts: SettleOptions = {}): Promise<Decision> {
  const word = await storage.getWordById(wordId);
  if (!word || word.verified) return word?.verified ? "approved" : "pending";
  if (word.source === "rejected") return "rejected";
  const votes = await storage.sqlAll(
    `SELECT v.vote_type, SUM(${voteWeightSql(CONSENSUS.nativeWeight)}) AS c,
            SUM(CASE WHEN ${knowsSql()} THEN 1 ELSE 0 END) AS k
     FROM word_votes v LEFT JOIN users u ON u.id = v.user_id
     WHERE v.word_id = ? AND (v.reason IS NULL OR v.reason <> 'spelling') GROUP BY v.vote_type`, [wordId]);
  // A dictionary match is evidence too: it adds points and counts as someone who knows
  const source = await sourceSummary(word.latinPamiri, word.russian);
  const up = num(votes.find((v: any) => v.vote_type === "up")?.c) + source.points;
  const down = num(votes.find((v: any) => v.vote_type === "down")?.c);
  const knowers = { up: num(votes.find((v: any) => v.vote_type === "up")?.k) + (source.points > 0 ? 1 : 0), down: num(votes.find((v: any) => v.vote_type === "down")?.k) };
  const { required } = await requiredVotes();
  const peopleUp = num(votes.find((v: any) => v.vote_type === "up")?.c);
  const decision = await withExperts(needsPerson(needsKnower(decide(up, down, required), knowers), peopleUp), "word_votes", "word_id", wordId, opts);
  if (decision === "approved") {
    const claimed = await storage.sqlRun("UPDATE words SET verified = 1 WHERE id = ? AND verified = 0", [wordId]);
    if (claimed === 1) {
      await onApproved({ ...word, verified: true });
      await settleVoters("word_votes", "word_id", wordId, "up", "word", word.latinPamiri);
      await recordWordDecision(wordId, "approved", "community");
    }
  } else if (decision === "rejected") {
    // Reward first, then remove the word and its votes
    // Kept as "not confirmed" (owner plan, 9 Dec 2026): hidden from lessons and
    // the waiting list, but not deleted, so it can come back with new evidence
    const stillThere = await storage.sqlRun("UPDATE words SET source = 'rejected' WHERE id = ? AND verified = 0 AND source <> 'rejected'", [wordId]);
    if (stillThere === 1) {
      await settleVoters("word_votes", "word_id", wordId, "down", "word", word.latinPamiri);
      // Keep the word and what voters said, so its author can see why
      await recordWordDecision(wordId, "rejected", "community");
      await closeCorrectionsOf(wordId);
    }
  }
  return decision;
}

export async function settleSuggestion(suggestionId: number, onApproved: () => Promise<void>, opts: SettleOptions = {}): Promise<Decision> {
  const s = await storage.getSuggestionById(suggestionId);
  if (!s || s.status !== "pending") return "pending";
  const votes = await storage.sqlAll(
    `SELECT v.vote_type, SUM(${voteWeightSql(CONSENSUS.nativeWeight)}) AS c,
            SUM(CASE WHEN ${knowsSql()} THEN 1 ELSE 0 END) AS k
     FROM suggestion_votes v LEFT JOIN users u ON u.id = v.user_id
     WHERE v.suggestion_id = ? AND (v.reason IS NULL OR v.reason <> 'spelling') GROUP BY v.vote_type`, [suggestionId]);
  // A dictionary match is evidence too: it adds points and counts as someone who knows
  const source = await sourceSummary(s.latinPamiri, s.russian);
  const up = num(votes.find((v: any) => v.vote_type === "up")?.c) + source.points;
  const down = num(votes.find((v: any) => v.vote_type === "down")?.c);
  const knowers = { up: num(votes.find((v: any) => v.vote_type === "up")?.k) + (source.points > 0 ? 1 : 0), down: num(votes.find((v: any) => v.vote_type === "down")?.k) };
  const { required } = await requiredVotes();
  const peopleUp = num(votes.find((v: any) => v.vote_type === "up")?.c);
  const decision = await withExperts(needsPerson(needsKnower(decide(up, down, required), knowers), peopleUp), "suggestion_votes", "suggestion_id", suggestionId, opts);
  if (decision === "approved") {
    await onApproved();
    await settleVoters("suggestion_votes", "suggestion_id", suggestionId, "up", "correction", s.latinPamiri);
  } else if (decision === "rejected") {
    const claimed = await storage.sqlRun("UPDATE word_suggestions SET status = 'rejected' WHERE id = ? AND status = 'pending'", [suggestionId]);
    if (claimed === 1) {
      await settleVoters("suggestion_votes", "suggestion_id", suggestionId, "down", "correction", s.latinPamiri);
      await recordCorrectionDecision(suggestionId, "rejected", "community");
    }
  }
  return decision;
}

/** A word that was turned down: its open corrections can't be decided any more */
export async function closeCorrectionsOf(wordId: number) {
  await storage.sqlRun("UPDATE word_suggestions SET status = 'rejected' WHERE word_id = ? AND status = 'pending'", [wordId]);
}

/** Mark a suggestion as taken; returns false if someone else already applied it */
export async function claimSuggestion(id: number): Promise<boolean> {
  return (await storage.sqlRun("UPDATE word_suggestions SET status = 'applying' WHERE id = ? AND status = 'pending'", [id])) === 1;
}

// ─── Web Push (daily reminders) ─────────────────────────────────────────────
// Pushes carry no payload, so no message encryption is needed: the service
// worker fetches the reminder text from /api/push/message when it wakes up.

let vapid: { publicKey: string; privateKey: KeyObject } | null = null;

const b64url = (buf: Buffer) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function getVapid() {
  if (vapid) return vapid;
  const rows = await storage.sqlAll("SELECT value FROM app_settings WHERE key = 'vapid_private_pem'");
  let pem: string = rows[0]?.value;
  if (!pem) {
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    try {
      await storage.sqlRun("INSERT INTO app_settings (key, value) VALUES ('vapid_private_pem', ?)", [pem]);
    } catch {
      pem = (await storage.sqlAll("SELECT value FROM app_settings WHERE key = 'vapid_private_pem'"))[0].value;
    }
  }
  const privateKey = createPrivateKey(pem);
  const jwk = createPublicKey(privateKey).export({ format: "jwk" }) as { x: string; y: string };
  const raw = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  vapid = { publicKey: b64url(raw), privateKey };
  return vapid;
}

const PUSH_HOSTS = [/\.googleapis\.com$/, /\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/, /^push\.services\.mozilla\.com$/];

export function isAllowedPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return false;
  let url: URL;
  try { url = new URL(endpoint); } catch { return false; }
  // Tests use a local fake push service
  if (process.env.PUSH_ALLOW_ANY_ENDPOINT === "1") return url.protocol === "http:" || url.protocol === "https:";
  return url.protocol === "https:" && PUSH_HOSTS.some((re) => re.test(url.hostname));
}

async function vapidHeader(endpoint: string): Promise<string> {
  const { publicKey, privateKey } = await getVapid();
  const header = b64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64url(Buffer.from(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: process.env.VAPID_SUBJECT || "mailto:admin@deve.app",
  })));
  const signer = createSign("SHA256");
  signer.update(`${header}.${claims}`);
  const sig = signer.sign({ key: privateKey, dsaEncoding: "ieee-p1363" });
  return `vapid t=${header}.${claims}.${b64url(sig)}, k=${publicKey}`;
}

/** Wake every device of a user. Returns how many devices got it. */
export async function pushToUser(userId: string): Promise<number> {
  const subs = await storage.sqlAll("SELECT endpoint FROM push_subscriptions WHERE user_id = ?", [userId]);
  let delivered = 0;
  for (const { endpoint } of subs) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { TTL: "43200", Urgency: "normal", Authorization: await vapidHeader(endpoint), "Content-Length": "0" },
        signal: AbortSignal.timeout(10000),
      });
      if (res.status === 404 || res.status === 410) {
        await storage.sqlRun("DELETE FROM push_subscriptions WHERE endpoint = ?", [endpoint]);
      } else if (res.ok) delivered++;
      else console.warn(`[push] ${res.status} from ${new URL(endpoint).hostname}`);
    } catch (err: any) {
      console.warn("[push] failed:", err?.message);
    }
  }
  return delivered;
}

export async function reminderMessage(userId: string) {
  const status = await learningStatus(userId);
  if (!status) return { title: "Deve", body: "Время для урока шугнанского!" };
  if (status.streak > 0 && !status.studiedToday) {
    return { title: `🔥 Серия ${status.streak} дн.`, body: "Пройдите урок сегодня, чтобы сохранить серию." };
  }
  if (status.dueReviews > 0) {
    return { title: "Пора повторить", body: `${status.dueReviews} слов ждут повторения — это займёт 3 минуты.` };
  }
  return { title: "Deve", body: `Дневная цель: ${status.xpToday}/${status.dailyGoal} XP. Один урок — и готово!` };
}

/**
 * Send today's reminders: once a day, at or after the learner's chosen hour,
 * only to people who haven't reached their daily goal yet.
 */
export async function runReminders(now = new Date()) {
  const users = await storage.sqlAll(
    `SELECT DISTINCT u.id FROM users u JOIN push_subscriptions s ON s.user_id = u.id WHERE u.reminders_enabled = 1`);
  let sent = 0;
  const reminded: string[] = [];
  for (const { id } of users) {
    const u = await getLearner(id);
    if (!u) continue;
    const today = localDate(u.timezone, now);
    const hour = localHour(u.timezone, now);
    if (u.last_reminded_date === today || hour < u.reminder_hour || hour >= 23) continue;
    if ((await xpToday(id, u.timezone, now)) >= u.daily_goal) continue;
    const claimed = await storage.sqlRun(
      "UPDATE users SET last_reminded_date = ? WHERE id = ? AND (last_reminded_date IS NULL OR last_reminded_date <> ?)",
      [today, id, today]);
    if (claimed !== 1) continue;
    if ((await pushToUser(id)) > 0) { sent++; reminded.push(id); }
  }
  return { sent, reminded };
}

export function startReminderLoop() {
  const tick = () => runReminders().catch((err) => console.error("[reminders]", err?.message));
  setTimeout(tick, 30_000);
  return setInterval(tick, 10 * 60 * 1000);
}
