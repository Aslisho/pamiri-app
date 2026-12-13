// The community words page ("Слова"): a feed of words people scroll, vote on,
// comment on and correct, plus a short "about you" profile (where you are from,
// whether Shugni is your native language) used to guide people through the app.
// Asked for by the owner on 8 Dec 2026.
//
// Raw SQL with ? placeholders works on both SQLite and PostgreSQL (storage.sqlAll).

import type { Express, Request, Response, NextFunction } from "express";
import { randomUUID } from "crypto";
import { existsSync } from "fs";
import { dirname, join } from "path";
import { storage } from "./storage";
import { makeRateLimiter, sendError } from "./security";
import { versionHints } from "./versions";
import { hitsMap, summaryFrom, type SourceSummary } from "./sources";

type Mw = (req: Request, res: Response, next: NextFunction) => unknown;

export const SPEAKER_LEVELS = ["native", "understand", "learner"] as const;
export type SpeakerLevel = (typeof SPEAKER_LEVELS)[number];

const num = (v: unknown) => Number(v ?? 0) || 0;

/**
 * Before the first start with the new word system: keep a full copy of the
 * SQLite database next to it (/data/deve-before-word-system-<date>.db).
 */
async function backupBeforeWordSystem() {
  const dbPath = process.env.DATABASE_PATH;
  if (!dbPath || process.env.DATABASE_URL) return; // PostgreSQL: nothing to copy here
  try {
    const done = await storage.sqlAll("SELECT value FROM app_settings WHERE key = 'word_system_backup_v1'");
    if (done[0]) return;
    const file = join(dirname(dbPath), `deve-before-word-system-${new Date().toISOString().slice(0, 10)}.db`);
    if (!existsSync(file)) await storage.sqlRun(`VACUUM INTO '${file.replace(/'/g, "")}'`);
    await storage.sqlRun("INSERT INTO app_settings (key, value) VALUES ('word_system_backup_v1', ?)", [file]);
    console.log(`[community] copy of the database before the new word system saved as ${file}`);
  } catch (e: any) {
    console.error("[community] backup before the word system failed:", e?.message || e);
  }
}

export async function migrateCommunity() {
  await backupBeforeWordSystem();
  const tryRun = async (sql: string) => {
    try { await storage.sqlRun(sql); } catch { /* already there */ }
  };
  await tryRun("ALTER TABLE users ADD COLUMN hometown TEXT");
  await tryRun("ALTER TABLE users ADD COLUMN speaker_level TEXT");
  await tryRun("ALTER TABLE users ADD COLUMN about_answered_at TEXT");
  // A correction can now change the Tajik meaning and carry a source or note
  await tryRun("ALTER TABLE word_suggestions ADD COLUMN tajik TEXT");
  await tryRun("ALTER TABLE word_suggestions ADD COLUMN note TEXT NOT NULL DEFAULT ''");
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS word_comments (
    id TEXT PRIMARY KEY,
    word_id INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  await tryRun("CREATE INDEX IF NOT EXISTS idx_word_comments_word ON word_comments(word_id, created_at)");
}

// ─── About you ──────────────────────────────────────────────────────────────

export async function getAbout(userId: string) {
  const rows = await storage.sqlAll(
    "SELECT hometown, speaker_level, about_answered_at FROM users WHERE id = ?", [userId]);
  const r = rows[0] || {};
  return {
    hometown: (r.hometown as string | null) ?? "",
    speakerLevel: (r.speaker_level as SpeakerLevel | null) ?? null,
    answered: !!r.about_answered_at,
  };
}

// ─── Feed ───────────────────────────────────────────────────────────────────

export type FeedTab = "new" | "discuss" | "all" | "mine";

export interface FeedItem {
  id: number;
  latinPamiri: string;
  cyrillicPamiri: string;
  english: string;
  russian: string;
  tajik: string;
  category: string;
  verified: boolean;
  source: string;
  createdAt: string;
  editedAt: string | null;
  up: number;
  down: number;
  myVote: "up" | "down" | null;
  comments: number;
  corrections: number;
  author: { name: string; native: boolean } | null;
  mine: boolean;
  ownWord: boolean;
  /** The dictionary form, when the shown form is the speakers' one */
  dictionaryForm: string | null;
  /** Also correct ("также говорят") */
  alsoForms: string[];
  /** A correction the community agreed on waits for the moderator */
  awaitingModerator: boolean;
  hasHistory: boolean;
  activityAt: string;
  /** What the dictionaries say (Karamshoev, Zarubin, pamiri.online) */
  dictCheck: SourceSummary;
  /** The spelling people agreed on («принято») */
  settled: boolean;
}

const FEED_PAGE = 20;

async function loadFeed(userId: string, tab: FeedTab, offset: number, q: string) {
  const words = await storage.sqlAll(
    "SELECT id, latin_pamiri, cyrillic_pamiri, english, russian, tajik, category, verified, source, added_by_user_id, created_at, edited_at FROM words WHERE source <> 'rejected'");
  const votes = await storage.sqlAll(
    "SELECT word_id, vote_type, COUNT(*) AS c, MAX(created_at) AS last FROM word_votes GROUP BY word_id, vote_type");
  const myVotes = await storage.sqlAll("SELECT word_id, vote_type FROM word_votes WHERE user_id = ?", [userId]);
  const comments = await storage.sqlAll(
    "SELECT word_id, COUNT(*) AS c, MAX(created_at) AS last FROM word_comments GROUP BY word_id");
  const corrections = await storage.sqlAll(
    "SELECT word_id, COUNT(*) AS c, MAX(created_at) AS last FROM word_suggestions WHERE status = 'pending' GROUP BY word_id");
  const myCorrections = await storage.sqlAll("SELECT DISTINCT word_id FROM word_suggestions WHERE user_id = ?", [userId]);
  const authors = await storage.sqlAll(
    "SELECT id, display_name, speaker_level FROM users WHERE id IN (SELECT DISTINCT added_by_user_id FROM words WHERE added_by_user_id IS NOT NULL)");

  const up = new Map<number, number>(), down = new Map<number, number>(), last = new Map<number, string>();
  const bump = (id: number, at?: string) => { if (at && (!last.has(id) || at > last.get(id)!)) last.set(id, at); };
  for (const v of votes) {
    const id = num(v.word_id);
    (v.vote_type === "up" ? up : down).set(id, num(v.c));
    bump(id, v.last);
  }
  const commentCount = new Map<number, number>();
  for (const c of comments) { commentCount.set(num(c.word_id), num(c.c)); bump(num(c.word_id), c.last); }
  const correctionCount = new Map<number, number>();
  for (const c of corrections) { correctionCount.set(num(c.word_id), num(c.c)); bump(num(c.word_id), c.last); }
  const mine = new Map<number, "up" | "down">(myVotes.map((v: any) => [num(v.word_id), v.vote_type]));
  const correctedByMe = new Set<number>(myCorrections.map((r: any) => num(r.word_id)));
  const hints = await versionHints();
  const sourceHits = await hitsMap();
  const settledWords = new Set<number>((await storage.sqlAll("SELECT word_id FROM form_state WHERE settled_id IS NOT NULL")).map((r: any) => num(r.word_id)));
  const authorById = new Map<string, { name: string; native: boolean }>(
    authors.map((a: any) => [a.id, { name: a.display_name, native: a.speaker_level === "native" }]));

  let items: FeedItem[] = words.map((w: any) => {
    const id = num(w.id);
    bump(id, w.created_at);
    bump(id, w.edited_at || undefined);
    return {
      id,
      latinPamiri: w.latin_pamiri,
      cyrillicPamiri: w.cyrillic_pamiri || "",
      english: w.english,
      russian: w.russian,
      tajik: w.tajik || "",
      category: w.category,
      verified: !!num(w.verified),
      source: w.source,
      createdAt: w.created_at,
      editedAt: w.edited_at || null,
      up: up.get(id) ?? 0,
      down: down.get(id) ?? 0,
      myVote: mine.get(id) ?? null,
      comments: commentCount.get(id) ?? 0,
      corrections: correctionCount.get(id) ?? 0,
      author: w.added_by_user_id ? authorById.get(w.added_by_user_id) ?? null : null,
      mine: w.added_by_user_id === userId || correctedByMe.has(id),
      ownWord: w.added_by_user_id === userId,
      dictionaryForm: hints.get(id)?.dictionary ?? null,
      alsoForms: hints.get(id)?.also ?? [],
      awaitingModerator: (hints.get(id)?.proposed ?? 0) > 0,
      hasHistory: (hints.get(id)?.versions ?? 0) > 1,
      activityAt: last.get(id) || w.created_at,
      dictCheck: summaryFrom(sourceHits, w.latin_pamiri, w.russian),
      settled: settledWords.has(id),
    };
  });

  const query = q.trim().toLowerCase();
  if (query) {
    items = items.filter((w) =>
      [w.latinPamiri, w.cyrillicPamiri, w.english, w.russian, w.tajik].some((s) => s.toLowerCase().includes(query)));
  }

  const byActivity = (a: FeedItem, b: FeedItem) => b.activityAt.localeCompare(a.activityAt);
  if (tab === "new") {
    // Waiting for the community: oldest first would bury new words, newest first
    items = items.filter((w) => !w.verified && w.source === "community").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } else if (tab === "discuss") {
    // Words people doubt: open corrections, comments, or many "wrong" votes
    const heat = (w: FeedItem) => w.corrections * 3 + w.comments * 2 + w.down * 2;
    items = items
      .filter((w) => w.corrections > 0 || w.comments > 0 || w.awaitingModerator || !!w.dictionaryForm || (w.down >= 2 && w.down >= w.up / 2))
      .sort((a, b) => heat(b) - heat(a) || byActivity(a, b));
  } else if (tab === "mine") {
    items = items.filter((w) => w.mine).sort(byActivity);
  } else {
    items = items.sort(byActivity);
  }

  return { items: items.slice(offset, offset + FEED_PAGE), total: items.length, nextOffset: offset + FEED_PAGE < items.length ? offset + FEED_PAGE : null };
}

// ─── Routes ─────────────────────────────────────────────────────────────────

const isCommentLimited = makeRateLimiter(30, 60 * 60_000); // comments per user per hour

export function registerCommunityRoutes(app: Express, { requireAuth, requireModerator }: { requireAuth: Mw; requireModerator: Mw }) {
  app.get("/api/me/about", requireAuth, async (req, res) => {
    return res.json(await getAbout(req.session.userId!));
  });

  // Save the answers, or just mark the questions as seen (skip)
  app.put("/api/me/about", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const hometown = typeof req.body?.hometown === "string" ? req.body.hometown.trim().slice(0, 80) : "";
      const level = req.body?.speakerLevel;
      const speakerLevel = SPEAKER_LEVELS.includes(level) ? level : null;
      await storage.sqlRun(
        "UPDATE users SET hometown = ?, speaker_level = ?, about_answered_at = ? WHERE id = ?",
        [hometown || null, speakerLevel, new Date().toISOString(), userId]);
      return res.json(await getAbout(userId));
    } catch (e) {
      return sendError(res, e);
    }
  });

  // Summary for the moderator: who the community is
  app.get("/api/admin/about-summary", requireModerator, async (_req, res) => {
    const levels = await storage.sqlAll(
      "SELECT COALESCE(speaker_level, 'none') AS level, COUNT(*) AS c FROM users GROUP BY COALESCE(speaker_level, 'none')");
    const places = await storage.sqlAll(
      "SELECT hometown, COUNT(*) AS c FROM users WHERE hometown IS NOT NULL AND hometown <> '' GROUP BY hometown ORDER BY COUNT(*) DESC");
    return res.json({
      levels: Object.fromEntries(levels.map((l: any) => [l.level, num(l.c)])),
      places: places.slice(0, 30).map((p: any) => ({ place: p.hometown, count: num(p.c) })),
    });
  });

  app.get("/api/feed", requireAuth, async (req, res) => {
    try {
      const tab = (["new", "discuss", "all", "mine"].includes(String(req.query.tab)) ? req.query.tab : "new") as FeedTab;
      const offset = Math.max(0, Math.min(10_000, Number(req.query.offset) || 0));
      const q = String(req.query.q || "").slice(0, 60);
      return res.json(await loadFeed(req.session.userId!, tab, offset, q));
    } catch (e) {
      return sendError(res, e);
    }
  });

  app.get("/api/words/:id/comments", requireAuth, async (req, res) => {
    const rows = await storage.sqlAll(
      `SELECT c.id, c.body, c.created_at, c.user_id, u.display_name, u.speaker_level, u.role
       FROM word_comments c LEFT JOIN users u ON u.id = c.user_id
       WHERE c.word_id = ? ORDER BY c.created_at ASC`, [Number(req.params.id)]);
    const me = req.session.userId!;
    return res.json(rows.map((r: any) => ({
      id: r.id,
      body: r.body,
      createdAt: r.created_at,
      author: r.display_name || "—",
      native: r.speaker_level === "native",
      moderator: r.role === "moderator",
      mine: r.user_id === me,
    })));
  });

  app.post("/api/words/:id/comments", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const wordId = Number(req.params.id);
      const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";
      if (!body) return res.status(400).json({ error: "Напишите комментарий" });
      if (body.length > 500) return res.status(400).json({ error: "Комментарий слишком длинный (до 500 знаков)" });
      if (isCommentLimited(userId)) return res.status(429).json({ error: "Слишком много комментариев за час. Попробуйте позже." });
      const word = await storage.getWordById(wordId);
      if (!word) return res.status(404).json({ error: "Слово не найдено" });
      const id = randomUUID();
      await storage.sqlRun(
        "INSERT INTO word_comments (id, word_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)",
        [id, wordId, userId, body, new Date().toISOString()]);
      return res.json({ id });
    } catch (e) {
      return sendError(res, e);
    }
  });

  // The author or a moderator can remove a comment
  app.delete("/api/comments/:id", requireAuth, async (req, res) => {
    const userId = req.session.userId!;
    const rows = await storage.sqlAll("SELECT user_id FROM word_comments WHERE id = ?", [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: "Комментарий не найден" });
    const user = await storage.getUser(userId);
    if (rows[0].user_id !== userId && user?.role !== "moderator") {
      return res.status(403).json({ error: "Можно удалить только свой комментарий" });
    }
    await storage.sqlRun("DELETE FROM word_comments WHERE id = ?", [req.params.id]);
    return res.json({ success: true });
  });
}

/** Extra fields of a correction that the storage layer doesn't know about */
export async function saveSuggestionExtras(id: number, tajik: string | undefined, note: string) {
  await storage.sqlRun("UPDATE word_suggestions SET tajik = ?, note = ? WHERE id = ?", [tajik ?? null, note, id]);
}

export async function suggestionExtras(ids: number[]): Promise<Map<number, { tajik: string | null; note: string; author: string; native: boolean }>> {
  if (ids.length === 0) return new Map();
  const rows = await storage.sqlAll(
    `SELECT s.id, s.tajik, s.note, u.display_name, u.speaker_level FROM word_suggestions s
     LEFT JOIN users u ON u.id = s.user_id WHERE s.id IN (${ids.map(() => "?").join(",")})`, ids);
  return new Map(rows.map((r: any) => [num(r.id), {
    tajik: r.tajik ?? null, note: r.note || "", author: r.display_name || "—", native: r.speaker_level === "native",
  }]));
}

/** After a correction is accepted, apply its Tajik meaning too (if it changed one) */
export async function applySuggestionTajik(suggestionId: number, wordId: number) {
  const rows = await storage.sqlAll("SELECT tajik FROM word_suggestions WHERE id = ?", [suggestionId]);
  const tajik = rows[0]?.tajik;
  if (typeof tajik === "string") {
    await storage.sqlRun("UPDATE words SET tajik = ? WHERE id = ?", [tajik, wordId]);
  }
}
