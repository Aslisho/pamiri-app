// "Мои слова": every person sees what happened to each word and correction
// they sent: waiting, added to the dictionary, or not added, and if not, why
// (the reason a moderator picked, or what voters said: their reasons, the
// spellings they proposed and their comments). Asked for by the owner and in
// user feedback on 9 Dec 2026.
//
// A word the community or a moderator turns down is deleted from the words
// table, so the decision is kept here with a copy of the word and of what
// people said about it. Raw SQL with ? placeholders works on SQLite and
// PostgreSQL (storage.sqlAll / sqlRun).

import type { Express, Request, Response, NextFunction } from "express";
import { randomUUID } from "crypto";
import { storage } from "./storage";
import { sendError } from "./security";
import { isRejectReason, type AnyReason } from "@shared/reasons";

type Mw = (req: Request, res: Response, next: NextFunction) => unknown;
const num = (v: unknown) => Number(v ?? 0) || 0;
const nowIso = () => new Date().toISOString();

export type Outcome = "approved" | "rejected" | "also" | "kept_dictionary";
export type DecidedBy = "community" | "moderator";

export async function migrateMyWords() {
  const tryRun = async (sql: string) => {
    try { await storage.sqlRun(sql); } catch { /* already there */ }
  };
  // Why a voter said "неверно", and how they would spell it
  await tryRun("ALTER TABLE word_votes ADD COLUMN reason TEXT");
  await tryRun("ALTER TABLE word_votes ADD COLUMN fix TEXT");
  await tryRun("ALTER TABLE suggestion_votes ADD COLUMN reason TEXT");
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS word_decisions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    item_id INTEGER NOT NULL,
    word_id INTEGER NOT NULL,
    latin_pamiri TEXT NOT NULL DEFAULT '',
    cyrillic_pamiri TEXT NOT NULL DEFAULT '',
    russian TEXT NOT NULL DEFAULT '',
    english TEXT NOT NULL DEFAULT '',
    tajik TEXT NOT NULL DEFAULT '',
    word_latin TEXT NOT NULL DEFAULT '',
    outcome TEXT NOT NULL,
    decided_by TEXT NOT NULL,
    reason TEXT,
    note TEXT NOT NULL DEFAULT '',
    feedback TEXT NOT NULL DEFAULT '{}',
    up INTEGER NOT NULL DEFAULT 0,
    down INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT '',
    decided_at TEXT NOT NULL,
    seen INTEGER NOT NULL DEFAULT 0,
    UNIQUE(kind, item_id)
  )`);
  await tryRun("CREATE INDEX IF NOT EXISTS idx_word_decisions_user ON word_decisions(user_id, decided_at)");
}

// ─── What voters said ───────────────────────────────────────────────────────

export interface Feedback {
  reasons: { reason: AnyReason; count: number }[];
  fixes: { text: string; russian: string; count: number }[];
  comments: { author: string; body: string; moderator: boolean }[];
}

/** Save why someone voted "неверно" (cleared when they change to "верно") */
export async function saveVoteReason(kind: "word" | "correction", itemId: number, userId: string, voteType: string, reason: unknown, fix: unknown) {
  const why = voteType === "down" && isRejectReason(reason) ? reason : null;
  if (kind === "word") {
    const spelling = voteType === "down" && typeof fix === "string" ? fix.trim().slice(0, 120) : "";
    await storage.sqlRun("UPDATE word_votes SET reason = ?, fix = ? WHERE word_id = ? AND user_id = ?",
      [why, spelling || null, itemId, userId]);
  } else {
    // "spelling" on a correction would stop the vote counting (see settleSuggestion): not offered there
    await storage.sqlRun("UPDATE suggestion_votes SET reason = ? WHERE suggestion_id = ? AND user_id = ?", [why === "spelling" ? "other" : why, itemId, userId]);
  }
}

async function feedbackFor(kind: "word" | "correction", itemId: number, wordId: number): Promise<Feedback> {
  const reasonRows = kind === "word"
    ? await storage.sqlAll("SELECT reason, COUNT(*) AS c FROM word_votes WHERE word_id = ? AND vote_type = 'down' AND reason IS NOT NULL GROUP BY reason", [itemId])
    : await storage.sqlAll("SELECT reason, COUNT(*) AS c FROM suggestion_votes WHERE suggestion_id = ? AND vote_type = 'down' AND reason IS NOT NULL GROUP BY reason", [itemId]);
  const reasons = reasonRows
    .filter((r: any) => isRejectReason(r.reason))
    .map((r: any) => ({ reason: r.reason as AnyReason, count: num(r.c) }))
    .sort((a, b) => b.count - a.count);

  const fixes: Feedback["fixes"] = [];
  const comments: Feedback["comments"] = [];
  if (kind === "word") {
    const add = (text: string, russian: string) => {
      const t = text.trim();
      if (!t) return;
      const same = fixes.find((f) => f.text.toLowerCase() === t.toLowerCase());
      if (same) same.count += 1;
      else fixes.push({ text: t, russian: russian.trim(), count: 1 });
    };
    const voteFixes = await storage.sqlAll("SELECT user_id, fix FROM word_votes WHERE word_id = ? AND vote_type = 'down' AND fix IS NOT NULL AND fix <> ''", [itemId]);
    for (const v of voteFixes) add(v.fix, "");
    // A "пишется иначе" vote also files the spelling as a correction: count it once
    const fromVotes = new Set(voteFixes.map((v: any) => `${v.user_id}|${String(v.fix).trim().toLowerCase()}`));
    // Corrections other people proposed for the word while it was waiting
    const word = (await storage.sqlAll("SELECT latin_pamiri, russian FROM words WHERE id = ?", [wordId]))[0];
    const sugg = await storage.sqlAll(
      "SELECT user_id, latin_pamiri, russian FROM word_suggestions WHERE word_id = ? AND status IN ('pending', 'applying', 'disputed')", [wordId]);
    for (const s of sugg) {
      if (fromVotes.has(`${s.user_id}|${String(s.latin_pamiri).trim().toLowerCase()}`)) continue;
      const ru = word && String(s.russian).trim() !== String(word.russian).trim() ? String(s.russian) : "";
      const sameSpelling = word && String(s.latin_pamiri).trim() === String(word.latin_pamiri).trim();
      if (!sameSpelling || ru) add(s.latin_pamiri, ru);
    }
    const rows = await storage.sqlAll(
      `SELECT c.body, u.display_name, u.role FROM word_comments c LEFT JOIN users u ON u.id = c.user_id
       WHERE c.word_id = ? ORDER BY c.created_at DESC`, [wordId]);
    for (const r of rows.slice(0, 5).reverse()) {
      comments.push({ author: r.display_name || "—", body: String(r.body).slice(0, 300), moderator: r.role === "moderator" });
    }
  }
  fixes.sort((a, b) => b.count - a.count);
  return { reasons, fixes: fixes.slice(0, 5), comments };
}

const parseFeedback = (s: unknown): Feedback => {
  try {
    const f = JSON.parse(String(s || "{}"));
    return { reasons: f.reasons || [], fixes: f.fixes || [], comments: f.comments || [] };
  } catch {
    return { reasons: [], fixes: [], comments: [] };
  }
};

// ─── Recording decisions ────────────────────────────────────────────────────

async function insertDecision(d: {
  userId: string; kind: "word" | "correction"; itemId: number; wordId: number;
  latin: string; cyrillic: string; russian: string; english: string; tajik: string; wordLatin: string;
  outcome: Outcome; by: DecidedBy; reason: AnyReason | null; note: string; feedback: Feedback;
  up: number; down: number; createdAt: string;
}) {
  await storage.sqlRun(
    `INSERT INTO word_decisions (id, user_id, kind, item_id, word_id, latin_pamiri, cyrillic_pamiri, russian, english, tajik, word_latin,
       outcome, decided_by, reason, note, feedback, up, down, created_at, decided_at, seen)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
     ON CONFLICT (kind, item_id) DO NOTHING`,
    [randomUUID(), d.userId, d.kind, d.itemId, d.wordId, d.latin, d.cyrillic, d.russian, d.english, d.tajik, d.wordLatin,
      d.outcome, d.by, d.reason, d.note.slice(0, 300), JSON.stringify(d.feedback), d.up, d.down, d.createdAt, nowIso()]);
}

const topReason = (f: Feedback): AnyReason | null => f.reasons[0]?.reason ?? null;

/**
 * A community word was accepted or turned down. Call it before the word is
 * deleted: it keeps a copy of the word and of what voters said. A rejection
 * also closes the corrections people proposed to that word.
 */
export async function recordWordDecision(wordId: number, outcome: "approved" | "rejected", by: DecidedBy, reason: AnyReason | null = null, note = "") {
  try {
    const w = (await storage.sqlAll("SELECT * FROM words WHERE id = ?", [wordId]))[0];
    if (!w || !w.added_by_user_id) return;
    const votes = await storage.sqlAll("SELECT vote_type, COUNT(*) AS c FROM word_votes WHERE word_id = ? GROUP BY vote_type", [wordId]);
    const up = num(votes.find((v: any) => v.vote_type === "up")?.c);
    const down = num(votes.find((v: any) => v.vote_type === "down")?.c);
    const feedback = outcome === "rejected" ? await feedbackFor("word", wordId, wordId) : { reasons: [], fixes: [], comments: [] };
    await insertDecision({
      userId: w.added_by_user_id, kind: "word", itemId: wordId, wordId,
      latin: w.latin_pamiri, cyrillic: w.cyrillic_pamiri || "", russian: w.russian, english: w.english, tajik: w.tajik || "", wordLatin: w.latin_pamiri,
      outcome, by, reason: reason ?? (outcome === "rejected" ? topReason(feedback) : null), note, feedback, up, down, createdAt: w.created_at || "",
    });
    if (outcome === "rejected") {
      const open = await storage.sqlAll("SELECT id FROM word_suggestions WHERE word_id = ? AND status IN ('pending', 'applying', 'disputed')", [wordId]);
      for (const s of open) await recordCorrectionDecision(num(s.id), "rejected", by, "word_removed");
    }
  } catch (e: any) {
    // Never let the record block the decision itself
    console.error("[my-words] could not record a word decision:", e?.message || e);
  }
}

/** A correction was accepted, turned down, or decided in Спорные */
export async function recordCorrectionDecision(suggestionId: number, outcome: Outcome, by: DecidedBy, reason: AnyReason | null = null, note = "") {
  try {
    const s = (await storage.sqlAll(
      "SELECT s.*, w.latin_pamiri AS word_latin FROM word_suggestions s LEFT JOIN words w ON w.id = s.word_id WHERE s.id = ?", [suggestionId]))[0];
    if (!s) return;
    const votes = await storage.sqlAll("SELECT vote_type, COUNT(*) AS c FROM suggestion_votes WHERE suggestion_id = ? GROUP BY vote_type", [suggestionId]);
    const up = num(votes.find((v: any) => v.vote_type === "up")?.c);
    const down = num(votes.find((v: any) => v.vote_type === "down")?.c);
    const feedback = outcome === "rejected" ? await feedbackFor("correction", suggestionId, num(s.word_id)) : { reasons: [], fixes: [], comments: [] };
    await insertDecision({
      userId: s.user_id, kind: "correction", itemId: suggestionId, wordId: num(s.word_id),
      latin: s.latin_pamiri, cyrillic: s.cyrillic_pamiri || "", russian: s.russian, english: s.english, tajik: s.tajik || "", wordLatin: s.word_latin || "",
      outcome, by, reason: reason ?? (outcome === "rejected" ? topReason(feedback) : null), note, feedback, up, down, createdAt: s.created_at || "",
    });
  } catch (e: any) {
    console.error("[my-words] could not record a correction decision:", e?.message || e);
  }
}

// ─── The "Мои" list ─────────────────────────────────────────────────────────

export type MyStatus = "pending" | "awaiting_moderator" | "approved" | "also" | "rejected" | "kept_dictionary";

export interface MyItem {
  key: string;
  kind: "word" | "correction";
  id: number;
  wordId: number;
  latinPamiri: string;
  cyrillicPamiri: string;
  russian: string;
  english: string;
  tajik: string;
  category: string;
  /** For a correction: the word it corrects, as it is shown now */
  wordLatin: string;
  status: MyStatus;
  decidedBy: DecidedBy | null;
  reason: AnyReason | null;
  note: string;
  feedback: Feedback;
  up: number;
  down: number;
  createdAt: string;
  decidedAt: string | null;
  isNew: boolean;
}

export async function loadMyWords(userId: string) {
  const decisions = await storage.sqlAll("SELECT * FROM word_decisions WHERE user_id = ?", [userId]);
  const decided = new Map<string, any>(decisions.map((d: any) => [`${d.kind}-${num(d.item_id)}`, d]));
  const items: MyItem[] = [];
  const seenKeys = new Set<string>();

  const fromDecision = (d: any, extra: Partial<MyItem> = {}): MyItem => ({
    key: `${d.kind}-${num(d.item_id)}`, kind: d.kind, id: num(d.item_id), wordId: num(d.word_id),
    latinPamiri: d.latin_pamiri, cyrillicPamiri: d.cyrillic_pamiri || "", russian: d.russian, english: d.english, tajik: d.tajik || "",
    category: "", wordLatin: d.word_latin || "",
    status: d.outcome as MyStatus, decidedBy: d.decided_by, reason: d.reason || null, note: d.note || "",
    feedback: parseFeedback(d.feedback), up: num(d.up), down: num(d.down),
    createdAt: d.created_at || d.decided_at, decidedAt: d.decided_at, isNew: !num(d.seen),
    ...extra,
  });

  // Words I added that still exist (waiting or in the dictionary)
  const words = await storage.sqlAll(
    "SELECT * FROM words WHERE added_by_user_id = ? AND source IN ('community', 'rejected')", [userId]);
  const wordVotes = words.length
    ? await storage.sqlAll(
      `SELECT word_id, vote_type, COUNT(*) AS c FROM word_votes WHERE word_id IN (${words.map(() => "?").join(",")}) GROUP BY word_id, vote_type`,
      words.map((w: any) => num(w.id)))
    : [];
  const tally = (rows: any[], idCol: string, id: number) => ({
    up: num(rows.find((v: any) => num(v[idCol]) === id && v.vote_type === "up")?.c),
    down: num(rows.find((v: any) => num(v[idCol]) === id && v.vote_type === "down")?.c),
  });
  for (const w of words) {
    const id = num(w.id);
    const key = `word-${id}`;
    seenKeys.add(key);
    const d = decided.get(key);
    const live = { latinPamiri: w.latin_pamiri, cyrillicPamiri: w.cyrillic_pamiri || "", russian: w.russian, english: w.english, tajik: w.tajik || "", category: w.category, wordLatin: w.latin_pamiri };
    if (w.source === "rejected") {
      const oldFeedback = d ? null : await feedbackFor("word", id, id);
      // Turned down (kept as "not confirmed" since 9 Dec). Older ones have no
      // record here, but their votes are still there to show what people said.
      items.push(d ? fromDecision(d, live) : {
        key, kind: "word", id, wordId: id, ...live, status: "rejected", decidedBy: null, reason: topReason(oldFeedback!), note: "",
        feedback: oldFeedback!, ...tally(wordVotes, "word_id", id),
        createdAt: w.created_at, decidedAt: null, isNew: false,
      });
    } else if (num(w.verified)) {
      items.push(d ? fromDecision(d, live) : {
        key, kind: "word", id, wordId: id, ...live, status: "approved", decidedBy: null, reason: null, note: "",
        feedback: { reasons: [], fixes: [], comments: [] }, ...tally(wordVotes, "word_id", id),
        createdAt: w.created_at, decidedAt: null, isNew: false,
      });
    } else {
      items.push({
        key, kind: "word", id, wordId: id, ...live, status: "pending", decidedBy: null, reason: null, note: "",
        // What people say so far, so the author can see a problem early
        feedback: await feedbackFor("word", id, id), ...tally(wordVotes, "word_id", id),
        createdAt: w.created_at, decidedAt: null, isNew: false,
      });
    }
  }

  // Corrections I proposed
  const sugg = await storage.sqlAll(
    `SELECT s.*, w.latin_pamiri AS word_latin, w.category AS category FROM word_suggestions s
     LEFT JOIN words w ON w.id = s.word_id WHERE s.user_id = ?`, [userId]);
  const suggVotes = sugg.length
    ? await storage.sqlAll(
      `SELECT suggestion_id, vote_type, COUNT(*) AS c FROM suggestion_votes WHERE suggestion_id IN (${sugg.map(() => "?").join(",")}) GROUP BY suggestion_id, vote_type`,
      sugg.map((s: any) => num(s.id)))
    : [];
  for (const s of sugg) {
    const id = num(s.id);
    const key = `correction-${id}`;
    seenKeys.add(key);
    const d = decided.get(key);
    const live = {
      latinPamiri: s.latin_pamiri, cyrillicPamiri: s.cyrillic_pamiri || "", russian: s.russian, english: s.english,
      tajik: s.tajik || "", category: s.category || "", wordLatin: s.word_latin || "",
    };
    if (d) { items.push(fromDecision(d, live)); continue; }
    const status: MyStatus = s.status === "approved" ? "approved"
      : s.status === "rejected" ? "rejected"
      : s.status === "disputed" ? "awaiting_moderator" : "pending";
    items.push({
      key, kind: "correction", id, wordId: num(s.word_id), ...live, status, decidedBy: null, reason: null, note: "",
      feedback: status === "pending" || status === "rejected" ? await feedbackFor("correction", id, num(s.word_id)) : { reasons: [], fixes: [], comments: [] },
      ...tally(suggVotes, "suggestion_id", id), createdAt: s.created_at, decidedAt: null, isNew: false,
    });
  }

  // Decided items whose word is gone (turned down)
  for (const d of decisions) {
    const key = `${d.kind}-${num(d.item_id)}`;
    if (!seenKeys.has(key)) items.push(fromDecision(d));
  }

  const order: Record<MyStatus, number> = { pending: 1, awaiting_moderator: 1, rejected: 0, kept_dictionary: 0, approved: 2, also: 2 };
  items.sort((a, b) =>
    Number(b.isNew) - Number(a.isNew)
    || (b.decidedAt || b.createdAt || "").localeCompare(a.decidedAt || a.createdAt || "")
    || order[a.status] - order[b.status]);
  const count = (...st: MyStatus[]) => items.filter((i) => st.includes(i.status)).length;
  return {
    items,
    summary: {
      pending: count("pending", "awaiting_moderator"),
      approved: count("approved", "also"),
      rejected: count("rejected", "kept_dictionary"),
      unseen: items.filter((i) => i.isNew).length,
      unseenApproved: items.filter((i) => i.isNew && (i.status === "approved" || i.status === "also")).length,
      unseenRejected: items.filter((i) => i.isNew && (i.status === "rejected" || i.status === "kept_dictionary")).length,
    },
  };
}

export function registerMyWordsRoutes(app: Express, { requireAuth, required }: { requireAuth: Mw; required: () => Promise<number> }) {
  app.get("/api/me/words", requireAuth, async (req, res) => {
    try {
      const data = await loadMyWords(req.session.userId!);
      return res.json({ ...data, required: await required() });
    } catch (e) {
      return sendError(res, e);
    }
  });

  // Just the counts, for the badge on the "Мои" tab and the Profile row
  app.get("/api/me/words/summary", requireAuth, async (req, res) => {
    try {
      return res.json((await loadMyWords(req.session.userId!)).summary);
    } catch (e) {
      return sendError(res, e);
    }
  });

  app.post("/api/me/words/seen", requireAuth, async (req, res) => {
    await storage.sqlRun("UPDATE word_decisions SET seen = 1 WHERE user_id = ? AND seen = 0", [req.session.userId!]);
    return res.json({ success: true });
  });
}
