// Nothing people do should be lost when the server restarts (a new release,
// a crash, or Fly moving the machine). Checked 8 Dec 2026.
//
//  - Lessons in progress: the server grades each lesson, so it has to remember
//    the right answers until the lesson is finished. They used to live only in
//    memory, so every release cut off the lessons people were doing ("Игра не
//    найдена"), and the lesson's XP and streak were lost. Now each lesson is
//    also saved in the database (active_games) and read back after a restart.
//
//  - Corrections being applied: when a vote decides a correction, it is first
//    marked "applying" (so it is applied only once) and then applied. If the
//    server stopped in between, it stayed "applying" for ever: never applied,
//    never shown to the moderator again. On every start, such corrections are
//    put back to "pending" and decided again from their votes. Likewise a
//    moderator's Спорные decision is finished if the server stopped half way.

import { storage } from "./storage";

export type ActiveGame = {
  mode: "quiz" | "match";
  answers: Map<number, string | null>; // wordId -> normalized correct answer (null for match)
  results: Map<number, boolean>;       // wordId -> answered correctly
  attempted: Set<number>;              // words already answered once
  startedAt: number;
};

export const GAME_TTL = 2 * 60 * 60 * 1000;

export async function migrateDurability() {
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS active_games (
    user_id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  // Lessons nobody finished within two hours are not coming back
  const cutoff = new Date(Date.now() - GAME_TTL).toISOString();
  await storage.sqlRun("DELETE FROM active_games WHERE updated_at < ?", [cutoff]);
}

function encode(g: ActiveGame): string {
  return JSON.stringify({
    mode: g.mode,
    answers: Array.from(g.answers.entries()),
    results: Array.from(g.results.entries()),
    attempted: Array.from(g.attempted),
    startedAt: g.startedAt,
  });
}

function decode(raw: string): ActiveGame | null {
  try {
    const d = JSON.parse(raw);
    return {
      mode: d.mode === "match" ? "match" : "quiz",
      answers: new Map(d.answers),
      results: new Map(d.results),
      attempted: new Set(d.attempted),
      startedAt: Number(d.startedAt) || 0,
    };
  } catch {
    return null;
  }
}

/** Save a lesson so it survives a restart. Never throws: the lesson still works from memory. */
export async function saveGame(userId: string, game: ActiveGame) {
  try {
    await storage.sqlRun(
      `INSERT INTO active_games (user_id, data, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      [userId, encode(game), new Date().toISOString()]);
  } catch (e: any) {
    console.error("[lessons] could not save a lesson:", e?.message || e);
  }
}

/** A lesson saved before the server restarted, if it is still fresh */
export async function loadGame(userId: string): Promise<ActiveGame | null> {
  try {
    const row = (await storage.sqlAll("SELECT data FROM active_games WHERE user_id = ?", [userId]))[0];
    const game = row ? decode(row.data) : null;
    if (!game || Date.now() - game.startedAt > GAME_TTL) return null;
    return game;
  } catch {
    return null;
  }
}

/** Remove a finished lesson. Returns false if it was already gone (finished twice at once). */
export async function dropGame(userId: string): Promise<boolean> {
  try {
    return (await storage.sqlRun("DELETE FROM active_games WHERE user_id = ?", [userId])) > 0;
  } catch {
    return true; // the database is not answering: let the lesson finish from memory
  }
}

/**
 * Corrections left "applying" by a server that stopped half way: put them back
 * to "pending" and decide them again from their votes. Returns how many.
 */
export async function recoverInterruptedCorrections(resettle: (suggestionId: number) => Promise<unknown>): Promise<number> {
  // A dispute the moderator decided, where the server stopped before marking it decided
  const halfDecided = await storage.sqlAll(
    `SELECT s.id, v.status FROM word_suggestions s JOIN word_versions v ON v.suggestion_id = s.id
     WHERE s.status = 'disputed' AND v.status <> 'proposed'`);
  for (const d of halfDecided) {
    await storage.sqlRun("UPDATE word_suggestions SET status = ? WHERE id = ? AND status = 'disputed'",
      [d.status === "declined" ? "rejected" : "approved", Number(d.id)]);
    console.log(`[recover] disputed correction ${d.id} was decided (${d.status}); marked as decided`);
  }

  const stuck = await storage.sqlAll("SELECT id FROM word_suggestions WHERE status = 'applying'");
  for (const s of stuck) {
    const id = Number(s.id);
    try {
      await storage.sqlRun("UPDATE word_suggestions SET status = 'pending' WHERE id = ? AND status = 'applying'", [id]);
      await resettle(id);
      const now = (await storage.sqlAll("SELECT status FROM word_suggestions WHERE id = ?", [id]))[0]?.status;
      console.log(`[recover] correction ${id} was interrupted while being applied; now ${now}`);
    } catch (e: any) {
      console.error(`[recover] correction ${id} could not be re-applied:`, e?.message || e);
    }
  }
  return stuck.length;
}
