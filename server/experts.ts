// Trusted experts (owner decision, 9 Dec 2026): native speakers the moderator
// picks. An expert's vote on a new word or a correction decides it at once,
// so correct but rare words are no longer stuck or voted down by people who
// simply don't know them. Everyone else still votes as before.
//
// The owner can't pick and watch experts alone, so it also runs by itself:
// - Trusted checkers: people whose votes keep matching the final decision get
//   a vote worth TRUSTED.weight, with no one having to choose them.
// - Anyone can apply ("Стать экспертом"); the application reaches the owner's
//   Telegram and the moderator's Эксперты card, where accepting is one tap.
//
// Raw SQL with ? placeholders works on both SQLite and PostgreSQL (storage.sqlAll).

import type { Express, Request, Response, NextFunction } from "express";
import { storage } from "./storage";
import { sendError, makeRateLimiter } from "./security";
import { report } from "./monitor";

type Mw = (req: Request, res: Response, next: NextFunction) => unknown;

/** Who counts as a trusted checker: decided votes needed and share that matched */
export const TRUSTED = {
  weight: 5,
  native: { decided: 10, matchedPercent: 80 },
  other: { decided: 25, matchedPercent: 90 },
};

/** SQL that is true when the user row `u` is a trusted checker (works on SQLite and PostgreSQL) */
export function trustedSql(u = "u"): string {
  const decided = `(SELECT COUNT(*) FROM vote_outcomes o WHERE o.user_id = ${u}.id)`;
  const matched = `(SELECT COUNT(*) FROM vote_outcomes o WHERE o.user_id = ${u}.id AND o.matched = 1)`;
  const isNative = `${u}.speaker_level = 'native'`;
  return `(${decided} >= CASE WHEN ${isNative} THEN ${TRUSTED.native.decided} ELSE ${TRUSTED.other.decided} END
    AND ${matched} * 100 >= ${decided} * CASE WHEN ${isNative} THEN ${TRUSTED.native.matchedPercent} ELSE ${TRUSTED.other.matchedPercent} END)`;
}

/**
 * Excited newcomers sometimes vote on words they don't know (owner, 9 Dec 2026).
 * Their votes still count, just less: people learning from zero, and people
 * whose votes often went against the final decision, weigh LIGHT.weight.
 */
export const LIGHT = { weight: 0.5, decided: 5, matchedPercent: 50 };

/** SQL that is true when the user row `u` has often voted against the final decision */
function oftenWrongSql(u: string): string {
  const decided = `(SELECT COUNT(*) FROM vote_outcomes o WHERE o.user_id = ${u}.id)`;
  const matched = `(SELECT COUNT(*) FROM vote_outcomes o WHERE o.user_id = ${u}.id AND o.matched = 1)`;
  return `(${decided} >= ${LIGHT.decided} AND ${matched} * 100 < ${decided} * ${LIGHT.matchedPercent})`;
}

/** How much one vote weighs: trusted checker 5, native speaker 2, learner or often wrong 0.5, anyone else 1 */
export function voteWeightSql(nativeWeight: number, u = "u"): string {
  return `CASE WHEN ${u}.id IS NULL THEN 1
    WHEN ${trustedSql(u)} THEN ${TRUSTED.weight}
    WHEN ${u}.speaker_level = 'native' THEN ${nativeWeight}
    WHEN ${u}.speaker_level = 'learner' OR ${oftenWrongSql(u)} THEN ${LIGHT.weight}
    ELSE 1 END`;
}

/** SQL that is true when the vote comes from someone who knows the language: a native speaker or trusted checker */
export function knowsSql(u = "u"): string {
  return `(${u}.speaker_level = 'native' OR ${trustedSql(u)})`;
}

export async function isTrusted(userId: string): Promise<boolean> {
  const rows = await storage.sqlAll(`SELECT 1 AS x FROM users u WHERE u.id = ? AND ${trustedSql("u")}`, [userId]);
  return rows.length > 0;
}

const isApplyLimited = makeRateLimiter(3, 60 * 60_000);

/** Once there are enough experts, they accept new ones themselves (owner plan, 9 Dec 2026) */
export const VOUCH = { minExperts: 3, needed: 2 };

async function expertCount(): Promise<number> {
  return Number((await storage.sqlAll("SELECT COUNT(*) AS c FROM word_experts"))[0]?.c ?? 0);
}

async function makeExpert(userId: string, addedBy: string) {
  await storage.sqlRun(
    "INSERT INTO word_experts (user_id, added_by, added_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO NOTHING",
    [userId, addedBy, new Date().toISOString()]);
  await storage.sqlRun("UPDATE expert_applications SET status = 'accepted' WHERE user_id = ?", [userId]);
  if (!(await storage.hasBadge(userId, "expert"))) await storage.createBadge({ userId, badgeType: "expert" });
}

export async function migrateExperts() {
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS word_experts (
    user_id TEXT PRIMARY KEY,
    added_by TEXT NOT NULL,
    added_at TEXT NOT NULL
  )`);
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS expert_vouches (
    applicant_id TEXT NOT NULL,
    expert_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (applicant_id, expert_id)
  )`);
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS expert_applications (
    user_id TEXT PRIMARY KEY,
    note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL
  )`);
}

export async function isExpert(userId: string | undefined): Promise<boolean> {
  if (!userId) return false;
  const rows = await storage.sqlAll("SELECT 1 AS x FROM word_experts WHERE user_id = ?", [userId]);
  return rows.length > 0;
}

/**
 * What the experts who voted on this item say: "up" or "down" when they agree.
 * An expert's "пишется иначе" is not a no: it proposes a spelling instead.
 * (or most of them do), null when no expert voted or they are split evenly.
 */
export async function expertVerdict(
  table: "word_votes" | "suggestion_votes", idCol: "word_id" | "suggestion_id", id: number,
): Promise<"up" | "down" | null> {
  const rows = await storage.sqlAll(
    `SELECT v.vote_type, COUNT(*) AS c FROM ${table} v
     JOIN word_experts e ON e.user_id = v.user_id
     WHERE v.${idCol} = ? AND (v.reason IS NULL OR v.reason <> 'spelling') GROUP BY v.vote_type`, [id]);
  const up = Number(rows.find((r: any) => r.vote_type === "up")?.c ?? 0);
  const down = Number(rows.find((r: any) => r.vote_type === "down")?.c ?? 0);
  if (up === down) return null;
  return up > down ? "up" : "down";
}

const num = (v: unknown) => Number(v ?? 0) || 0;

export function registerExpertRoutes(app: Express, { requireAuth, requireModerator }: { requireAuth: Mw; requireModerator: Mw }) {
  // Is the signed-in user an expert? (the words page says "your vote decides")
  app.get("/api/me/expert", requireAuth, async (req, res) => {
    const userId = req.session.userId!;
    const app_ = await storage.sqlAll("SELECT status FROM expert_applications WHERE user_id = ?", [userId]);
    const me = (await storage.sqlAll(
      `SELECT u.speaker_level,
              (SELECT COUNT(*) FROM vote_outcomes o WHERE o.user_id = u.id) AS decided,
              (SELECT COUNT(*) FROM vote_outcomes o WHERE o.user_id = u.id AND o.matched = 1) AS matched
       FROM users u WHERE u.id = ?`, [userId]))[0] || {};
    const rule = me.speaker_level === "native" ? TRUSTED.native : TRUSTED.other;
    return res.json({
      expert: await isExpert(userId),
      trusted: await isTrusted(userId),
      trustedWeight: TRUSTED.weight,
      application: (app_[0]?.status as string | undefined) ?? null,
      // Progress towards "Знаток языка" (trusted checker)
      progress: { decided: num(me.decided), matched: num(me.matched), needDecided: rule.decided, needPercent: rule.matchedPercent },
    });
  });

  // "Стать экспертом": tell the owner (Telegram + Эксперты card)
  app.post("/api/me/expert/apply", requireAuth, async (req, res) => {
    const userId = req.session.userId!;
    if (isApplyLimited(userId)) return res.status(429).json({ error: "Попробуйте позже" });
    const note = String(req.body?.note ?? "").trim().slice(0, 500);
    if (note.length < 3) return res.status(400).json({ error: "Напишите пару слов о себе" });
    if (await isExpert(userId)) return res.json({ ok: true, application: "accepted" });
    await storage.sqlRun("DELETE FROM expert_applications WHERE user_id = ?", [userId]);
    await storage.sqlRun("INSERT INTO expert_applications (user_id, note, status, created_at) VALUES (?, ?, 'new', ?)",
      [userId, note, new Date().toISOString()]);
    const u = (await storage.sqlAll("SELECT username, speaker_level, hometown FROM users WHERE id = ?", [userId]))[0] || {};
    report({
      kind: "feedback",
      message: `[expert] ${u.username} хочет стать экспертом: ${note}`,
      details: [`Носитель: ${u.speaker_level === "native" ? "да" : u.speaker_level || "не ответил"}`, u.hometown && `Откуда: ${u.hometown}`,
        "Принять: Панель модератора → Юзеры → Эксперты"].filter(Boolean).join("\n"),
      userId,
      page: "#/words",
    });
    return res.json({ ok: true, application: "new" });
  });

  // Experts, and native speakers who could become one (best checkers first)
  app.get("/api/admin/experts", requireModerator, async (_req, res) => {
    try {
      const experts = await storage.sqlAll(
        `SELECT u.id, u.username, u.display_name, u.speaker_level, u.hometown, e.added_at
         FROM word_experts e JOIN users u ON u.id = e.user_id ORDER BY e.added_at`);
      const candidates = await storage.sqlAll(
        `SELECT u.id, u.username, u.display_name, u.hometown,
                (SELECT COUNT(*) FROM vote_outcomes o WHERE o.user_id = u.id) AS decided,
                (SELECT COUNT(*) FROM vote_outcomes o WHERE o.user_id = u.id AND o.matched = 1) AS matched,
                (SELECT COUNT(*) FROM word_votes v WHERE v.user_id = u.id) AS votes
         FROM users u
         WHERE u.speaker_level = 'native' AND u.id NOT IN (SELECT user_id FROM word_experts)`);
      const applications = await storage.sqlAll(
        `SELECT u.id, u.username, u.display_name, u.hometown, u.speaker_level, a.note, a.created_at,
                (SELECT COUNT(*) FROM vote_outcomes o WHERE o.user_id = u.id) AS decided,
                (SELECT COUNT(*) FROM vote_outcomes o WHERE o.user_id = u.id AND o.matched = 1) AS matched,
                (SELECT COUNT(*) FROM word_votes v WHERE v.user_id = u.id) AS votes
         FROM expert_applications a JOIN users u ON u.id = a.user_id
         WHERE a.status = 'new' AND u.id NOT IN (SELECT user_id FROM word_experts) ORDER BY a.created_at`);
      const trusted = await storage.sqlAll(
        `SELECT u.id, u.username, u.display_name, u.hometown FROM users u WHERE ${trustedSql("u")}`);
      const shape = (r: any) => ({ id: r.id, username: r.username, displayName: r.display_name || r.username, hometown: r.hometown || "" });
      const stats = (r: any) => ({ votes: num(r.votes), decided: num(r.decided), matched: num(r.matched) });
      return res.json({
        applications: applications.map((r: any) => ({ ...shape(r), ...stats(r), note: r.note, native: r.speaker_level === "native" })),
        trusted: trusted.map(shape),
        trustedRule: TRUSTED,
        experts: experts.map((r: any) => ({ ...shape(r), addedAt: r.added_at })),
        candidates: candidates
          .map((r: any) => ({ ...shape(r), votes: num(r.votes), decided: num(r.decided), matched: num(r.matched) }))
          .sort((a, b) => b.matched - a.matched || b.votes - a.votes)
          .slice(0, 30),
      });
    } catch (e: any) {
      return sendError(res, e, 500);
    }
  });

  app.post("/api/admin/experts", requireModerator, async (req, res) => {
    const username = String(req.body?.username ?? "").trim().replace(/^@/, "");
    if (!username) return res.status(400).json({ error: "Укажите имя пользователя" });
    const rows = await storage.sqlAll("SELECT id FROM users WHERE LOWER(username) = LOWER(?)", [username]);
    if (!rows[0]) return res.status(404).json({ error: "Нет такого пользователя" });
    await makeExpert(rows[0].id, req.session.userId!);
    return res.json({ success: true, userId: rows[0].id });
  });

  // Experts see applications and vouch for people they trust; enough vouches make a new expert
  app.get("/api/experts/applications", requireAuth, async (req, res) => {
    const me = req.session.userId!;
    if (!(await isExpert(me))) return res.status(403).json({ error: "Только для экспертов" });
    const enabled = (await expertCount()) >= VOUCH.minExperts;
    if (!enabled) return res.json({ enabled, needed: VOUCH.needed, minExperts: VOUCH.minExperts, applications: [] });
    const rows = await storage.sqlAll(
      `SELECT u.id, u.username, u.hometown, u.speaker_level, a.note, a.created_at,
              (SELECT COUNT(*) FROM expert_vouches v WHERE v.applicant_id = u.id) AS vouches,
              (SELECT COUNT(*) FROM expert_vouches v WHERE v.applicant_id = u.id AND v.expert_id = ?) AS mine
       FROM expert_applications a JOIN users u ON u.id = a.user_id
       WHERE a.status = 'new' AND u.id <> ? AND u.id NOT IN (SELECT user_id FROM word_experts) ORDER BY a.created_at`, [me, me]);
    return res.json({
      enabled, needed: VOUCH.needed, minExperts: VOUCH.minExperts,
      applications: rows.map((r: any) => ({
        id: r.id, username: r.username, hometown: r.hometown || "", native: r.speaker_level === "native",
        note: r.note, vouches: num(r.vouches), mine: num(r.mine) > 0,
      })),
    });
  });

  app.post("/api/experts/applications/:userId/vouch", requireAuth, async (req, res) => {
    const me = req.session.userId!;
    const applicant = String(req.params.userId);
    if (!(await isExpert(me))) return res.status(403).json({ error: "Только для экспертов" });
    if (applicant === me) return res.status(400).json({ error: "За себя поручиться нельзя 🙂" });
    if ((await expertCount()) < VOUCH.minExperts) return res.status(409).json({ error: "Пока экспертов принимает модератор" });
    const app_ = (await storage.sqlAll("SELECT status FROM expert_applications WHERE user_id = ?", [applicant]))[0];
    if (!app_ || app_.status !== "new") return res.status(404).json({ error: "Заявки нет" });
    await storage.sqlRun(
      "INSERT INTO expert_vouches (applicant_id, expert_id, created_at) VALUES (?, ?, ?) ON CONFLICT (applicant_id, expert_id) DO NOTHING",
      [applicant, me, new Date().toISOString()]);
    const vouches = num((await storage.sqlAll("SELECT COUNT(*) AS c FROM expert_vouches WHERE applicant_id = ?", [applicant]))[0]?.c);
    const accepted = vouches >= VOUCH.needed;
    if (accepted) await makeExpert(applicant, "vouched");
    return res.json({ vouches, accepted });
  });

  app.post("/api/admin/experts/applications/:userId/decline", requireModerator, async (req, res) => {
    await storage.sqlRun("UPDATE expert_applications SET status = 'declined' WHERE user_id = ?", [req.params.userId]);
    return res.json({ success: true });
  });

  app.delete("/api/admin/experts/:userId", requireModerator, async (req, res) => {
    await storage.sqlRun("DELETE FROM word_experts WHERE user_id = ?", [req.params.userId]);
    return res.json({ success: true });
  });
}
