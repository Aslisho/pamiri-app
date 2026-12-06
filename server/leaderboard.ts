/**
 * Leaderboard: pages through every learner (not only the top 20) and finds
 * any learner's own place. Moderators are not ranked.
 */
import { storage } from "./storage";
import { effectiveStreak, isValidTimeZone } from "./learning";

const num = (v: unknown) => Number(v ?? 0) || 0;

export const LEADERBOARD_PAGE = 50;
const MAX_PAGE = 100;

export interface LeaderboardEntry {
  id: string;
  username: string;
  displayName: string;
  role: string;
  totalXp: number;
  level: number;
  currentStreak: number;
  longestStreak: number;
  rank: number;
}

function toEntry(r: any, rank: number): LeaderboardEntry {
  return {
    id: r.id,
    username: r.username,
    displayName: r.display_name,
    role: r.role,
    totalXp: num(r.total_xp),
    level: num(r.level),
    // The stored streak only changes when someone studies, so a learner who
    // stopped weeks ago would still show it. Show the streak as it stands today.
    currentStreak: effectiveStreak({
      current_streak: num(r.current_streak),
      streak_freezes: num(r.streak_freezes),
      last_active_date: r.last_active_date ?? null,
      timezone: isValidTimeZone(r.timezone) ? r.timezone : "Asia/Dushanbe",
    }),
    longestStreak: num(r.longest_streak),
    rank,
  };
}

const COLUMNS = "id, username, display_name, role, total_xp, level, current_streak, longest_streak, last_active_date, streak_freezes, timezone";
// Same XP: whoever joined first stays ahead, so pages never shuffle or repeat people
const ORDER = "ORDER BY total_xp DESC, created_at ASC, id ASC";

export function clampPage(limit: unknown, offset: unknown) {
  const l = Math.floor(Number(limit));
  const o = Math.floor(Number(offset));
  return {
    limit: Number.isFinite(l) && l > 0 ? Math.min(l, MAX_PAGE) : LEADERBOARD_PAGE,
    offset: Number.isFinite(o) && o > 0 ? o : 0,
  };
}

export async function leaderboardPage(limit: number, offset: number): Promise<LeaderboardEntry[]> {
  const rows = await storage.sqlAll(
    `SELECT ${COLUMNS} FROM users WHERE role != 'moderator' ${ORDER} LIMIT ? OFFSET ?`,
    [limit, offset],
  );
  return rows.map((r, i) => toEntry(r, offset + i + 1));
}

export async function rankedCount(): Promise<number> {
  const rows = await storage.sqlAll("SELECT COUNT(*) AS c FROM users WHERE role != 'moderator'");
  return num(rows[0]?.c);
}

/** A learner's place (1 = first), or null for a moderator or an unknown id */
export async function rankOf(userId: string): Promise<LeaderboardEntry | null> {
  const rows = await storage.sqlAll(`SELECT ${COLUMNS}, created_at FROM users WHERE id = ?`, [userId]);
  const u = rows[0];
  if (!u || u.role === "moderator") return null;
  const ahead = await storage.sqlAll(
    `SELECT COUNT(*) AS c FROM users WHERE role != 'moderator' AND (
       total_xp > ? OR (total_xp = ? AND (created_at < ? OR (created_at = ? AND id < ?))))`,
    [u.total_xp, u.total_xp, u.created_at, u.created_at, u.id],
  );
  return toEntry(u, num(ahead[0]?.c) + 1);
}
