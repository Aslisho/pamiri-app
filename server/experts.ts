// Trusted experts (owner decision, 9 Dec 2026): native speakers the moderator
// picks. An expert's vote on a new word or a correction decides it at once,
// so correct but rare words are no longer stuck or voted down by people who
// simply don't know them. Everyone else still votes as before.
//
// Raw SQL with ? placeholders works on both SQLite and PostgreSQL (storage.sqlAll).

import type { Express, Request, Response, NextFunction } from "express";
import { storage } from "./storage";
import { sendError } from "./security";

type Mw = (req: Request, res: Response, next: NextFunction) => unknown;

export async function migrateExperts() {
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS word_experts (
    user_id TEXT PRIMARY KEY,
    added_by TEXT NOT NULL,
    added_at TEXT NOT NULL
  )`);
}

export async function isExpert(userId: string | undefined): Promise<boolean> {
  if (!userId) return false;
  const rows = await storage.sqlAll("SELECT 1 AS x FROM word_experts WHERE user_id = ?", [userId]);
  return rows.length > 0;
}

/**
 * What the experts who voted on this item say: "up" or "down" when they agree
 * (or most of them do), null when no expert voted or they are split evenly.
 */
export async function expertVerdict(
  table: "word_votes" | "suggestion_votes", idCol: "word_id" | "suggestion_id", id: number,
): Promise<"up" | "down" | null> {
  const rows = await storage.sqlAll(
    `SELECT v.vote_type, COUNT(*) AS c FROM ${table} v
     JOIN word_experts e ON e.user_id = v.user_id
     WHERE v.${idCol} = ? GROUP BY v.vote_type`, [id]);
  const up = Number(rows.find((r: any) => r.vote_type === "up")?.c ?? 0);
  const down = Number(rows.find((r: any) => r.vote_type === "down")?.c ?? 0);
  if (up === down) return null;
  return up > down ? "up" : "down";
}

const num = (v: unknown) => Number(v ?? 0) || 0;

export function registerExpertRoutes(app: Express, { requireAuth, requireModerator }: { requireAuth: Mw; requireModerator: Mw }) {
  // Is the signed-in user an expert? (the words page says "your vote decides")
  app.get("/api/me/expert", requireAuth, async (req, res) => {
    return res.json({ expert: await isExpert(req.session.userId!) });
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
      const shape = (r: any) => ({ id: r.id, username: r.username, displayName: r.display_name || r.username, hometown: r.hometown || "" });
      return res.json({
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
    await storage.sqlRun(
      "INSERT INTO word_experts (user_id, added_by, added_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO NOTHING",
      [rows[0].id, req.session.userId!, new Date().toISOString()]);
    return res.json({ success: true, userId: rows[0].id });
  });

  app.delete("/api/admin/experts/:userId", requireModerator, async (req, res) => {
    await storage.sqlRun("DELETE FROM word_experts WHERE user_id = ?", [req.params.userId]);
    return res.json({ success: true });
  });
}
