// The word system (owner's plan, 9 Dec 2026: "Deve word system: how it works
// now and the plan"). Shugni has no official spelling, so the dictionary is a
// blend of the best sources and what people choose:
//
//  - Question 1, "is it real?": people who know and the dictionaries decide
//    (learning.ts settleWord + sources.ts). A 👎 says why; "пишется иначе"
//    is not a no, it proposes a spelling.
//  - One word, many spellings: a word is a meaning with several forms
//    (word_versions: main + also). A spelling of a meaning that is already in
//    the dictionary joins it as another form ("variant" correction).
//  - Question 2, "как вы пишете?": speakers pick the spelling they use. The
//    dictionaries give a head start. The most picked form is shown first; it
//    becomes settled («принято») after a clear lead for SETTLE.days.
//  - Region labels: a form picked mostly by people from one place shows it.

import type { Express, Request, Response, NextFunction } from "express";
import { storage } from "./storage";
import { sendError } from "./security";
import { awardXp } from "./learning";
import { isExpert, isTrusted } from "./experts";
import { ensureOriginal, insertVersion, showVersion, versionsOf, type WordVersion } from "./versions";
import { hitsFor, summarize, type SourceName } from "./sources";
import { foldText } from "@shared/text";

type Mw = (req: Request, res: Response, next: NextFunction) => unknown;
const num = (v: unknown) => Number(v ?? 0) || 0;
const nowIso = () => new Date().toISOString();

/** When a spelling counts as agreed (owner may change these) */
export const SETTLE = { share: 0.6, minPickers: 15, days: 14, challengeShare: 2 / 3 };
/** Head start, in picks, for a form the dictionaries have */
export const HEAD_START: Record<SourceName | "starting_list", number> = { karamshoev: 5, zarubin: 3, editors: 3, starting_list: 3 };
/** A small thank-you for choosing a spelling (there is no right or wrong here) */
export const PICK_XP = 2;
/** Region label: at least this many picks, and this share from one place */
export const REGION = { minPicks: 5, share: 0.7 };

/** Why someone said 👎 on a waiting word. Only "spelling" does not count against it. */
export const DOWN_REASONS = ["not_shugni", "meaning", "spelling", "other"] as const;
export type DownReason = (typeof DOWN_REASONS)[number];

export async function migrateWordSystem() {
  const tryRun = async (sql: string) => { try { await storage.sqlRun(sql); } catch { /* already there */ } };
  await tryRun("ALTER TABLE word_votes ADD COLUMN reason TEXT");
  await tryRun("ALTER TABLE word_votes ADD COLUMN fix TEXT");
  await tryRun("ALTER TABLE suggestion_votes ADD COLUMN reason TEXT");
  await tryRun("ALTER TABLE word_suggestions ADD COLUMN kind TEXT NOT NULL DEFAULT 'fix'");
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS form_picks (
    word_id INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    version_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (word_id, user_id)
  )`);
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS form_state (
    word_id INTEGER PRIMARY KEY,
    leader_id TEXT,
    leader_since TEXT,
    settled_id TEXT,
    settled_at TEXT
  )`);
}

// ─── Another spelling of a word ─────────────────────────────────────────────

export async function suggestionKind(id: number): Promise<"fix" | "variant"> {
  const r = (await storage.sqlAll("SELECT kind FROM word_suggestions WHERE id = ?", [id]))[0];
  return r?.kind === "variant" ? "variant" : "fix";
}

export async function markVariant(id: number) {
  await storage.sqlRun("UPDATE word_suggestions SET kind = 'variant' WHERE id = ?", [id]);
}

/**
 * An accepted "another spelling": it joins the word as an "also" form. The
 * shown form stays; which one comes first is then up to Question 2.
 * Returns the author, for the reward.
 */
export async function applyVariant(suggestionId: number): Promise<string | null> {
  const s = (await storage.sqlAll(
    "SELECT s.*, u.display_name FROM word_suggestions s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = ?", [suggestionId]))[0];
  if (!s) return null;
  const wordId = num(s.word_id);
  await ensureOriginal(wordId);
  const same = (await versionsOf(wordId)).find((v) => foldText(v.latinPamiri) === foldText(s.latin_pamiri));
  if (same) {
    if (same.status !== "main" && same.status !== "also") {
      await storage.sqlRun("UPDATE word_versions SET status = 'also', decided_at = ? WHERE id = ?", [nowIso(), same.id]);
    }
  } else {
    const w = (await storage.sqlAll("SELECT * FROM words WHERE id = ?", [wordId]))[0];
    await insertVersion({
      wordId, latinPamiri: s.latin_pamiri, cyrillicPamiri: s.cyrillic_pamiri || "",
      english: w?.english ?? s.english, russian: w?.russian ?? s.russian, tajik: w?.tajik || "",
      origin: "community", source: `${s.display_name || "Участник"}: другое написание${s.note ? ` (${s.note})` : ""}`,
      status: "also", suggestionId, createdBy: s.user_id,
    });
  }
  return s.user_id;
}

// ─── Question 2: "Как вы пишете?" ───────────────────────────────────────────

export interface FormChoice {
  id: string;
  latinPamiri: string;
  cyrillicPamiri: string;
  picks: number;
  headStart: number;
  headStartFrom: string | null;
  share: number;
  main: boolean;
  settled: boolean;
  region: string | null;
  mine: boolean;
}

export interface FormPoll {
  forms: FormChoice[];
  pickers: number;
  settled: { id: string; at: string } | null;
  leaderSince: string | null;
  canPick: boolean;
  rule: typeof SETTLE;
}

const HEAD_LABEL: Record<string, string> = {
  karamshoev: "у Карамшоева", zarubin: "у Зарубина", editors: "на pamiri.online", starting_list: "в начальном списке",
};

async function headStartOf(v: WordVersion, russian: string): Promise<{ n: number; from: string | null }> {
  const sum = summarize(v.latinPamiri, russian, await hitsFor(v.latinPamiri));
  if (sum.status === "karamshoev" || sum.status === "zarubin" || sum.status === "editors") {
    return { n: HEAD_START[sum.status], from: HEAD_LABEL[sum.status] };
  }
  if (v.origin === "dictionary") return { n: HEAD_START.starting_list, from: HEAD_LABEL.starting_list };
  return { n: 0, from: null };
}

/** Speakers choose spellings: native speakers, people who understand, trusted checkers and experts */
export async function canPickForms(userId: string | undefined): Promise<boolean> {
  if (!userId) return false;
  const u = (await storage.sqlAll("SELECT speaker_level, role FROM users WHERE id = ?", [userId]))[0];
  if (!u) return false;
  if (u.speaker_level === "native" || u.speaker_level === "understand" || u.role === "moderator") return true;
  return (await isExpert(userId)) || (await isTrusted(userId));
}

export async function formPoll(wordId: number, userId?: string): Promise<FormPoll> {
  const word = (await storage.sqlAll("SELECT russian FROM words WHERE id = ?", [wordId]))[0];
  const versions = (await versionsOf(wordId)).filter((v) => v.status === "main" || v.status === "also");
  const picks = await storage.sqlAll(
    `SELECT p.version_id, p.user_id, u.hometown FROM form_picks p LEFT JOIN users u ON u.id = p.user_id WHERE p.word_id = ?`, [wordId]);
  const state = (await storage.sqlAll("SELECT * FROM form_state WHERE word_id = ?", [wordId]))[0];
  const forms: FormChoice[] = [];
  for (const v of versions) {
    const mine = picks.filter((p: any) => p.version_id === v.id);
    const head = await headStartOf(v, word?.russian || v.russian);
    // Region: most of this form's pickers come from one place
    let region: string | null = null;
    if (mine.length >= REGION.minPicks) {
      const places = new Map<string, number>();
      for (const p of mine) if (p.hometown) places.set(p.hometown, (places.get(p.hometown) ?? 0) + 1);
      const top = Array.from(places.entries()).sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] / mine.length >= REGION.share) region = top[0];
    }
    forms.push({
      id: v.id, latinPamiri: v.latinPamiri, cyrillicPamiri: v.cyrillicPamiri, picks: mine.length,
      headStart: head.n, headStartFrom: head.from, share: 0, main: v.status === "main",
      settled: state?.settled_id === v.id, region, mine: !!userId && mine.some((p: any) => p.user_id === userId),
    });
  }
  const total = forms.reduce((n, f) => n + f.picks + f.headStart, 0);
  for (const f of forms) f.share = total ? (f.picks + f.headStart) / total : 0;
  forms.sort((a, b) => (b.picks + b.headStart) - (a.picks + a.headStart) || Number(b.main) - Number(a.main));
  return {
    forms,
    pickers: picks.length,
    settled: state?.settled_id ? { id: state.settled_id, at: state.settled_at } : null,
    leaderSince: state?.leader_since ?? null,
    canPick: await canPickForms(userId),
    rule: SETTLE,
  };
}

/**
 * Show this form first; the form shown until now stays as "также говорят".
 * Forms are spellings of one meaning: only the spelling changes, the meaning
 * stays as it is now (a meaning fixed after the form was added is kept).
 */
async function showFirst(versionId: string) {
  const row = (await storage.sqlAll("SELECT * FROM word_versions WHERE id = ?", [versionId]))[0];
  if (!row || row.status === "main") return;
  const w = (await storage.sqlAll("SELECT english, russian, tajik FROM words WHERE id = ?", [row.word_id]))[0];
  const meaning = w ? { english: w.english, russian: w.russian, tajik: w.tajik || "" } : { english: row.english, russian: row.russian, tajik: row.tajik || "" };
  await storage.sqlRun("UPDATE word_versions SET english = ?, russian = ?, tajik = ? WHERE id = ?",
    [meaning.english, meaning.russian, meaning.tajik, versionId]);
  await showVersion({
    id: row.id, wordId: num(row.word_id), latinPamiri: row.latin_pamiri, cyrillicPamiri: row.cyrillic_pamiri || "",
    ...meaning, origin: row.origin, source: row.source,
    status: row.status, suggestionId: row.suggestion_id ?? null, createdBy: row.created_by ?? null, createdAt: row.created_at, decidedAt: row.decided_at ?? null,
  });
  await storage.sqlRun("UPDATE word_versions SET status = 'also', decided_at = ? WHERE word_id = ? AND status = 'main'", [nowIso(), row.word_id]);
  await storage.sqlRun("UPDATE word_versions SET status = 'main', decided_at = ? WHERE id = ?", [nowIso(), versionId]);
}

/** Move the shown form and the settled mark to follow the picks */
export async function recomputeForms(wordId: number, now = new Date()) {
  const poll = await formPoll(wordId);
  if (poll.forms.length < 2) return poll;
  const leader = poll.forms[0];
  let state = (await storage.sqlAll("SELECT * FROM form_state WHERE word_id = ?", [wordId]))[0];
  if (!state) {
    await storage.sqlRun("INSERT INTO form_state (word_id, leader_id, leader_since) VALUES (?, ?, ?) ON CONFLICT (word_id) DO NOTHING",
      [wordId, leader.id, now.toISOString()]);
    state = { leader_id: leader.id, leader_since: now.toISOString(), settled_id: null };
  } else if (state.leader_id !== leader.id) {
    await storage.sqlRun("UPDATE form_state SET leader_id = ?, leader_since = ? WHERE word_id = ?", [leader.id, now.toISOString(), wordId]);
    state = { ...state, leader_id: leader.id, leader_since: now.toISOString() };
  }
  const heldDays = (now.getTime() - new Date(state.leader_since).getTime()) / 86_400_000;
  const enough = poll.pickers >= SETTLE.minPickers && heldDays >= SETTLE.days;
  if (!state.settled_id) {
    // Not settled yet: the leading form is shown first
    if (!leader.main) await showFirst(leader.id);
    if (enough && leader.share >= SETTLE.share) {
      await storage.sqlRun("UPDATE form_state SET settled_id = ?, settled_at = ? WHERE word_id = ?", [leader.id, now.toISOString(), wordId]);
    }
  } else if (state.settled_id !== leader.id && enough && leader.share >= SETTLE.challengeShare) {
    // A settled form changes only with a strong, lasting lead
    await showFirst(leader.id);
    await storage.sqlRun("UPDATE form_state SET settled_id = ?, settled_at = ? WHERE word_id = ?", [leader.id, now.toISOString(), wordId]);
  } else {
    const settled = poll.forms.find((f) => f.id === state.settled_id);
    if (settled && !settled.main) await showFirst(settled.id);
  }
  return formPoll(wordId);
}

let settleTimer: NodeJS.Timeout | null = null;
/** Settling depends on time passing, so look at every word with picks a few times a day */
export function startFormSettling() {
  if (settleTimer || process.env.DISABLE_REMINDER_LOOP === "1") return;
  const run = async () => {
    try {
      const rows = await storage.sqlAll("SELECT DISTINCT word_id FROM form_picks");
      for (const r of rows) await recomputeForms(num(r.word_id));
    } catch (e: any) {
      console.error("[forms] settling failed:", e?.message || e);
    }
  };
  settleTimer = setInterval(run, 6 * 3_600_000);
  setTimeout(run, 60_000);
}

// ─── Meaning match when adding a word ───────────────────────────────────────

const stems = (s: string) => new Set((foldText(s).match(/[a-zа-я]{3,}/g) || []).map((w) => w.slice(0, 5)));
const STOP = new Set(["the", "a", "to", "of", "and", "или", "для", "что", "как"]);

/** Dictionary words with the same meaning: maybe the new word is another spelling of one of them */
export async function sameMeaningWords(russian: string, english: string) {
  const ru = Array.from(stems(russian)).filter((w) => !STOP.has(w));
  const en = Array.from(stems(english)).filter((w) => !STOP.has(w));
  if (!ru.length && !en.length) return [];
  const words = await storage.sqlAll("SELECT id, latin_pamiri, cyrillic_pamiri, russian, english FROM words WHERE verified = 1");
  const score = (w: any) => {
    const wr = stems(w.russian), we = stems(w.english);
    const r = ru.filter((x) => wr.has(x)).length / Math.max(1, Math.max(ru.length, wr.size));
    const e = en.filter((x) => we.has(x)).length / Math.max(1, Math.max(en.length, we.size));
    return Math.max(r, e);
  };
  return words
    .map((w: any) => ({ w, s: score(w) }))
    .filter((x) => x.s >= 0.5)
    .sort((a, b) => b.s - a.s)
    .slice(0, 4)
    .map(({ w }) => ({ id: num(w.id), latinPamiri: w.latin_pamiri, cyrillicPamiri: w.cyrillic_pamiri || "", russian: w.russian, english: w.english }));
}

// ─── Routes ─────────────────────────────────────────────────────────────────

export function registerWordSystemRoutes(app: Express, { requireAuth }: { requireAuth: Mw }) {
  app.get("/api/words/meaning-match", async (req, res) => {
    const ru = String(req.query.ru ?? "").slice(0, 200);
    const en = String(req.query.en ?? "").slice(0, 200);
    return res.json(await sameMeaningWords(ru, en));
  });

  app.get("/api/words/:id/forms", async (req, res) => {
    try {
      return res.json(await formPoll(Number(req.params.id), req.session?.userId));
    } catch (e) {
      return sendError(res, e);
    }
  });

  app.post("/api/words/:id/forms/pick", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const wordId = Number(req.params.id);
      const versionId = String(req.body?.versionId ?? "");
      if (!(await canPickForms(userId))) {
        return res.status(403).json({ error: "Выбирать написание могут носители и те, кто понимает шугнанский. Отметьте это в профиле 🙂" });
      }
      const v = (await storage.sqlAll(
        "SELECT id FROM word_versions WHERE id = ? AND word_id = ? AND status IN ('main', 'also')", [versionId, wordId]))[0];
      if (!v) return res.status(404).json({ error: "Такого написания нет" });
      const before = (await storage.sqlAll("SELECT version_id FROM form_picks WHERE word_id = ? AND user_id = ?", [wordId, userId]))[0];
      await storage.sqlRun(
        `INSERT INTO form_picks (word_id, user_id, version_id, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (word_id, user_id) DO UPDATE SET version_id = excluded.version_id, created_at = excluded.created_at`,
        [wordId, userId, versionId, nowIso()]);
      let xpEarned = 0;
      if (!before) {
        const w = await storage.getWordById(wordId);
        await awardXp(userId, PICK_XP, "form_pick", `Ваш выбор написания: ${w?.latinPamiri ?? ""}`);
        xpEarned = PICK_XP;
      }
      await recomputeForms(wordId);
      return res.json({ ...(await formPoll(wordId, userId)), canPick: true, xpEarned });
    } catch (e) {
      return sendError(res, e);
    }
  });
}
