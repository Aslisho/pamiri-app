// Word versions: nothing a word ever was gets lost (owner decision, 8 Dec 2026).
//
// Every word keeps all its versions in word_versions, each with where it came
// from: "dictionary" (the starting list, from Zarubin and other sources),
// "community" (a word or correction people added and voted for) or
// "moderator". The words table holds the version shown in lessons (status
// "main"). Other statuses:
//   also      — also correct ("также говорят"), shown on the word card
//   old       — an earlier main version, kept for history and undo
//   proposed  — the community voted for it, but it contradicts the dictionary,
//               so it waits in the moderator's "Спорные" list
//   declined  — the moderator kept the dictionary form instead
//
// A community correction to a dictionary word never replaces it by itself:
// it becomes "proposed" and the moderator decides (show the speakers' form,
// keep the dictionary form, or both are right). Corrections to words people
// added apply directly. Native speakers' votes count double (see learning.ts).

import type { Express, Request, Response, NextFunction } from "express";
import { randomUUID } from "crypto";
import { storage, readSeedFile, seedKeyOf } from "./storage";
import { sendError } from "./security";
import { recordCorrectionDecision } from "./myWords";

type Mw = (req: Request, res: Response, next: NextFunction) => unknown;
export type Origin = "dictionary" | "community" | "moderator";
export type VersionStatus = "main" | "also" | "old" | "proposed" | "declined";

const num = (v: unknown) => Number(v ?? 0) || 0;
const nowIso = () => new Date().toISOString();

export interface WordVersion {
  id: string;
  wordId: number;
  latinPamiri: string;
  cyrillicPamiri: string;
  english: string;
  russian: string;
  tajik: string;
  origin: Origin;
  source: string;
  status: VersionStatus;
  suggestionId: number | null;
  createdBy: string | null;
  createdAt: string;
  decidedAt: string | null;
}

function rowToVersion(r: any): WordVersion {
  return {
    id: r.id, wordId: num(r.word_id), latinPamiri: r.latin_pamiri, cyrillicPamiri: r.cyrillic_pamiri || "",
    english: r.english, russian: r.russian, tajik: r.tajik || "", origin: r.origin, source: r.source || "",
    status: r.status, suggestionId: r.suggestion_id == null ? null : num(r.suggestion_id),
    createdBy: r.created_by ?? null, createdAt: r.created_at, decidedAt: r.decided_at ?? null,
  };
}

const SOURCE_LABEL: Record<string, string> = {
  zarubin: "Начальный список (Зарубин)",
  manual: "Начальный список",
  community: "Добавлено участником",
};

export async function insertVersion(v: Omit<WordVersion, "id" | "createdAt" | "decidedAt"> & { createdAt?: string }): Promise<string> {
  const id = randomUUID();
  await storage.sqlRun(
    `INSERT INTO word_versions (id, word_id, latin_pamiri, cyrillic_pamiri, english, russian, tajik, origin, source, status, suggestion_id, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, v.wordId, v.latinPamiri, v.cyrillicPamiri || "", v.english, v.russian, v.tajik || "", v.origin, v.source,
      v.status, v.suggestionId, v.createdBy, v.createdAt || nowIso()]);
  return id;
}

export async function versionsOf(wordId: number): Promise<WordVersion[]> {
  const rows = await storage.sqlAll("SELECT * FROM word_versions WHERE word_id = ? ORDER BY created_at ASC", [wordId]);
  return rows.map(rowToVersion);
}

/** Save the word as it is now as its first version, if it has none yet */
export async function ensureOriginal(wordId: number): Promise<WordVersion | null> {
  const existing = await storage.sqlAll("SELECT * FROM word_versions WHERE word_id = ? AND status = 'main'", [wordId]);
  if (existing[0]) return rowToVersion(existing[0]);
  const w = (await storage.sqlAll("SELECT * FROM words WHERE id = ?", [wordId]))[0];
  if (!w) return null;
  const origin: Origin = w.source === "community" ? "community" : "dictionary";
  await insertVersion({
    wordId, latinPamiri: w.latin_pamiri, cyrillicPamiri: w.cyrillic_pamiri, english: w.english, russian: w.russian,
    tajik: w.tajik, origin, source: SOURCE_LABEL[w.source] || w.source, status: "main", suggestionId: null,
    createdBy: w.added_by_user_id ?? null, createdAt: w.created_at,
  });
  return rowToVersion((await storage.sqlAll("SELECT * FROM word_versions WHERE word_id = ? AND status = 'main'", [wordId]))[0]);
}

/** Is the shown form of this word from the dictionary (so a correction needs the moderator)? */
export async function mainIsDictionary(wordId: number): Promise<boolean> {
  const main = await ensureOriginal(wordId);
  return main?.origin === "dictionary";
}

async function suggestionRow(id: number) {
  return (await storage.sqlAll(
    `SELECT s.*, u.display_name FROM word_suggestions s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = ?`, [id]))[0];
}

/** Copy the words table's current form into the main version (after a correction was applied) */
export async function recordAppliedCorrection(suggestionId: number, origin: Origin) {
  const s = await suggestionRow(suggestionId);
  if (!s) return;
  await ensureOriginal(num(s.word_id));
  const w = (await storage.sqlAll("SELECT * FROM words WHERE id = ?", [s.word_id]))[0];
  if (!w) return;
  await storage.sqlRun("UPDATE word_versions SET status = 'old', decided_at = ? WHERE word_id = ? AND status = 'main'", [nowIso(), s.word_id]);
  const existing = await storage.sqlAll("SELECT id FROM word_versions WHERE suggestion_id = ?", [suggestionId]);
  const fields = [w.latin_pamiri, w.cyrillic_pamiri || "", w.english, w.russian, w.tajik || ""];
  if (existing[0]) {
    await storage.sqlRun(
      "UPDATE word_versions SET latin_pamiri = ?, cyrillic_pamiri = ?, english = ?, russian = ?, tajik = ?, status = 'main', decided_at = ? WHERE id = ?",
      [...fields, nowIso(), existing[0].id]);
  } else {
    await insertVersion({
      wordId: num(s.word_id), latinPamiri: fields[0], cyrillicPamiri: fields[1], english: fields[2], russian: fields[3], tajik: fields[4],
      origin, source: s.note ? `${s.display_name || "Участник"}: ${s.note}` : (s.display_name || "Участник"),
      status: "main", suggestionId, createdBy: s.user_id,
    });
  }
}

/** The community agreed on a correction to a dictionary word: park it for the moderator */
export async function proposeCorrection(suggestionId: number) {
  const s = await suggestionRow(suggestionId);
  if (!s) return;
  const w = (await storage.sqlAll("SELECT * FROM words WHERE id = ?", [s.word_id]))[0];
  if (!w) return;
  await ensureOriginal(num(s.word_id));
  await storage.sqlRun("UPDATE word_suggestions SET status = 'disputed' WHERE id = ?", [suggestionId]);
  if ((await storage.sqlAll("SELECT id FROM word_versions WHERE suggestion_id = ?", [suggestionId]))[0]) return;
  await insertVersion({
    wordId: num(s.word_id), latinPamiri: s.latin_pamiri, cyrillicPamiri: s.cyrillic_pamiri || "",
    english: s.english, russian: s.russian, tajik: typeof s.tajik === "string" ? s.tajik : (w.tajik || ""),
    origin: "community", source: s.note ? `${s.display_name || "Участник"}: ${s.note}` : (s.display_name || "Участник"),
    status: "proposed", suggestionId, createdBy: s.user_id,
  });
}

/** Put a version's text into the words table (the form lessons use) */
export async function showVersion(v: WordVersion) {
  await storage.sqlRun(
    "UPDATE words SET latin_pamiri = ?, cyrillic_pamiri = ?, english = ?, russian = ?, tajik = ?, edited_at = ? WHERE id = ?",
    [v.latinPamiri, v.cyrillicPamiri, v.english, v.russian, v.tajik, nowIso(), v.wordId]);
}

/** Make any version the main one (moderator; also used to undo) */
export async function makeMain(versionId: string): Promise<WordVersion | null> {
  const row = (await storage.sqlAll("SELECT * FROM word_versions WHERE id = ?", [versionId]))[0];
  if (!row) return null;
  const v = rowToVersion(row);
  // The word lessons show comes first, so a stop half way never leaves the
  // word without its new form; then the history catches up.
  await showVersion(v);
  // Choosing between spellings people use ("также говорят"): the one shown until now
  // stays one of them. Otherwise (undo, a corrected form) it becomes an old version.
  const demoteTo = v.status === "also" ? "also" : "old";
  await storage.sqlRun("UPDATE word_versions SET status = 'main', decided_at = ? WHERE id = ?", [nowIso(), v.id]);
  await storage.sqlRun("UPDATE word_versions SET status = ?, decided_at = ? WHERE word_id = ? AND status = 'main' AND id <> ?", [demoteTo, nowIso(), v.wordId, v.id]);
  if (v.status === "also") {
    // The moderator's choice counts as settled: the spelling poll changes it only with a strong, lasting lead
    const now = nowIso();
    try {
      await storage.sqlRun(
        `INSERT INTO form_state (word_id, leader_id, leader_since, settled_id, settled_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (word_id) DO UPDATE SET settled_id = excluded.settled_id, settled_at = excluded.settled_at`,
        [v.wordId, v.id, now, v.id, now]);
    } catch { /* spelling poll not set up yet */ }
  }
  return { ...v, status: "main" };
}

export type Resolution = "community" | "dictionary" | "both";

/** The moderator's decision on a disputed correction. Returns the suggestion's author, for the reward. */
export async function resolveDispute(suggestionId: number, how: Resolution): Promise<string | null> {
  // The version is changed first and only then the correction is marked as
  // decided, so a stop half way never hides an undecided correction from the
  // moderator: it either stays in Спорные or is fully applied.
  const row = (await storage.sqlAll("SELECT * FROM word_versions WHERE suggestion_id = ? AND status = 'proposed'", [suggestionId]))[0];
  const s = await suggestionRow(suggestionId);
  if (!row || !s || s.status !== "disputed") return null;
  if (how === "community") await makeMain(row.id);
  else await storage.sqlRun("UPDATE word_versions SET status = ?, decided_at = ? WHERE id = ? AND status = 'proposed'",
    [how === "both" ? "also" : "declined", nowIso(), row.id]);
  const claimed = await storage.sqlRun(
    "UPDATE word_suggestions SET status = ? WHERE id = ? AND status = 'disputed'",
    [how === "dictionary" ? "rejected" : "approved", suggestionId]);
  if (claimed !== 1) return null;
  await recordCorrectionDecision(suggestionId,
    how === "community" ? "approved" : how === "both" ? "also" : "kept_dictionary", "moderator",
    how === "dictionary" ? "dictionary_kept" : null);
  return how === "dictionary" ? null : s.user_id;
}

/** For the feed: what the dictionary says (if it differs from the shown form) and what else people say */
export async function versionHints(): Promise<Map<number, { dictionary: string | null; also: string[]; proposed: number; versions: number }>> {
  const rows = await storage.sqlAll("SELECT word_id, latin_pamiri, origin, status FROM word_versions");
  const byWord = new Map<number, any[]>();
  for (const r of rows) {
    const id = num(r.word_id);
    if (!byWord.has(id)) byWord.set(id, []);
    byWord.get(id)!.push(r);
  }
  const out = new Map<number, { dictionary: string | null; also: string[]; proposed: number; versions: number }>();
  byWord.forEach((list, id) => {
    const main = list.find((r) => r.status === "main");
    const dict = list.find((r) => r.origin === "dictionary");
    out.set(id, {
      dictionary: dict && main && main.origin !== "dictionary" && dict.latin_pamiri !== main.latin_pamiri ? dict.latin_pamiri : null,
      also: list.filter((r) => r.status === "also").map((r) => r.latin_pamiri),
      proposed: list.filter((r) => r.status === "proposed").length,
      versions: list.length,
    });
  });
  return out;
}

// ─── Setup ──────────────────────────────────────────────────────────────────

const BACKFILL_FLAG = "word_versions_backfill_v1";

export async function migrateVersions() {
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS word_versions (
    id TEXT PRIMARY KEY,
    word_id INTEGER NOT NULL,
    latin_pamiri TEXT NOT NULL,
    cyrillic_pamiri TEXT NOT NULL DEFAULT '',
    english TEXT NOT NULL,
    russian TEXT NOT NULL,
    tajik TEXT NOT NULL DEFAULT '',
    origin TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    suggestion_id INTEGER,
    created_by TEXT,
    created_at TEXT NOT NULL,
    decided_at TEXT
  )`);
  try { await storage.sqlRun("CREATE INDEX IF NOT EXISTS idx_word_versions_word ON word_versions(word_id)"); } catch { /* exists */ }

  // Once: words people already corrected get their starting-list form back as a "dictionary" version
  const done = await storage.sqlAll("SELECT value FROM app_settings WHERE key = ?", [BACKFILL_FLAG]);
  if (done[0]) return;
  let restored = 0;
  try {
    const seed = new Map<string, any>(readSeedFile().data.map((e: any) => [seedKeyOf(e), e]));
    const edited = await storage.sqlAll(
      "SELECT * FROM words WHERE edited_at IS NOT NULL AND source IN ('zarubin', 'manual') AND seed_key IS NOT NULL");
    for (const w of edited) {
      if ((await storage.sqlAll("SELECT id FROM word_versions WHERE word_id = ?", [w.id]))[0]) continue;
      const e = seed.get(w.seed_key);
      if (!e) continue;
      const same = e.latin_pamiri === w.latin_pamiri && e.russian === w.russian && e.english === w.english && (e.tajik || "") === (w.tajik || "");
      await insertVersion({
        wordId: num(w.id), latinPamiri: e.latin_pamiri, cyrillicPamiri: e.cyrillic_pamiri || "", english: e.english,
        russian: e.russian, tajik: e.tajik || "", origin: "dictionary", source: SOURCE_LABEL[e.source || "zarubin"] || "Начальный список",
        status: same ? "main" : "old", suggestionId: null, createdBy: null, createdAt: w.created_at,
      });
      if (!same) {
        const s = (await storage.sqlAll(
          "SELECT s.id, s.user_id, s.note, u.display_name FROM word_suggestions s LEFT JOIN users u ON u.id = s.user_id WHERE s.word_id = ? AND s.status = 'approved' ORDER BY s.created_at DESC",
          [w.id]))[0];
        await insertVersion({
          wordId: num(w.id), latinPamiri: w.latin_pamiri, cyrillicPamiri: w.cyrillic_pamiri || "", english: w.english,
          russian: w.russian, tajik: w.tajik || "", origin: "community",
          source: s ? (s.display_name || "Участник") + (s.note ? `: ${s.note}` : "") : "Исправление сообщества",
          status: "main", suggestionId: s ? num(s.id) : null, createdBy: s?.user_id ?? null, createdAt: w.edited_at,
        });
      }
      restored++;
    }
  } catch (e: any) {
    console.error("[versions] backfill failed:", e?.message || e);
    return; // try again on the next start
  }
  await storage.sqlRun("INSERT INTO app_settings (key, value) VALUES (?, ?)", [BACKFILL_FLAG, nowIso()]);
  if (restored) console.log(`[versions] saved the starting-list form of ${restored} corrected words`);
}

// ─── Routes ─────────────────────────────────────────────────────────────────

export function registerVersionRoutes(
  app: Express,
  { requireAuth, requireModerator, onDisputeWon }: { requireAuth: Mw; requireModerator: Mw; onDisputeWon: (userId: string, wordLatin: string) => Promise<void> },
) {
  // Everyone signed in can see a word's history
  app.get("/api/words/:id/versions", requireAuth, async (req, res) => {
    const wordId = Number(req.params.id);
    const rows = await storage.sqlAll(
      `SELECT v.*, u.display_name, u.speaker_level FROM word_versions v LEFT JOIN users u ON u.id = v.created_by
       WHERE v.word_id = ? ORDER BY v.created_at ASC`, [wordId]);
    return res.json(rows.map((r: any) => ({
      ...rowToVersion(r), createdBy: undefined,
      author: r.display_name || null, native: r.speaker_level === "native",
    })));
  });

  // Moderator: corrections the community wants but the dictionary disagrees with
  app.get("/api/admin/disputed", requireModerator, async (_req, res) => {
    const rows = await storage.sqlAll(
      `SELECT v.*, w.latin_pamiri AS w_latin, w.cyrillic_pamiri AS w_cyrillic, w.english AS w_english, w.russian AS w_russian, w.tajik AS w_tajik,
              s.upvotes_count AS s_score, s.note AS s_note, u.display_name, u.speaker_level
       FROM word_versions v
       JOIN words w ON w.id = v.word_id
       LEFT JOIN word_suggestions s ON s.id = v.suggestion_id
       LEFT JOIN users u ON u.id = v.created_by
       WHERE v.status = 'proposed' ORDER BY v.created_at ASC`);
    const out = [];
    for (const r of rows) {
      const votes = r.suggestion_id == null ? [] : await storage.sqlAll(
        `SELECT sv.vote_type, u.speaker_level FROM suggestion_votes sv LEFT JOIN users u ON u.id = sv.user_id WHERE sv.suggestion_id = ?`,
        [r.suggestion_id]);
      const tally = (type: string, native: boolean) => votes.filter((v: any) => v.vote_type === type && (v.speaker_level === "native") === native).length;
      const dict = (await storage.sqlAll(
        "SELECT source FROM word_versions WHERE word_id = ? AND status = 'main'", [r.word_id]))[0];
      out.push({
        suggestionId: num(r.suggestion_id),
        versionId: r.id,
        wordId: num(r.word_id),
        current: { latinPamiri: r.w_latin, cyrillicPamiri: r.w_cyrillic || "", english: r.w_english, russian: r.w_russian, tajik: r.w_tajik || "", source: dict?.source || "Словарь" },
        proposed: { latinPamiri: r.latin_pamiri, cyrillicPamiri: r.cyrillic_pamiri || "", english: r.english, russian: r.russian, tajik: r.tajik || "" },
        note: r.s_note || "",
        author: r.display_name || "Участник",
        authorNative: r.speaker_level === "native",
        votes: {
          nativeUp: tally("up", true), nativeDown: tally("down", true),
          otherUp: tally("up", false), otherDown: tally("down", false),
        },
        createdAt: r.created_at,
      });
    }
    return res.json(out);
  });

  app.post("/api/admin/disputed/:sid/resolve", requireModerator, async (req, res) => {
    try {
      const how = req.body?.how as Resolution;
      if (!["community", "dictionary", "both"].includes(how)) return res.status(400).json({ error: "Неизвестное решение" });
      const sid = Number(req.params.sid);
      const authorId = await resolveDispute(sid, how);
      const word = (await storage.sqlAll("SELECT w.id, w.latin_pamiri FROM words w JOIN word_suggestions s ON s.word_id = w.id WHERE s.id = ?", [sid]))[0];
      if (authorId && word) await onDisputeWon(authorId, word.latin_pamiri);
      return res.json({ success: true, wordId: word ? num(word.id) : null });
    } catch (e) {
      return sendError(res, e);
    }
  });

  // Moderator: show any version as the main one (undo included)
  app.post("/api/admin/versions/:id/main", requireModerator, async (req, res) => {
    const v = await makeMain(String(req.params.id));
    if (!v) return res.status(404).json({ error: "Версия не найдена" });
    return res.json(v);
  });
}
