// Search-first dictionary (owner, 13 Dec 2026): one search over ALL words,
// approved and still waiting, in Shugni (Latin and Cyrillic), Russian, English
// and Tajik. Missing accents and phone-keyboard spellings still find the word
// ("salomolek" → Salōmolek, "zhow" → žow, "dhil" → δil).
//
// Every result says how much we trust it:
//   confirmed  — an expert said "right", or speakers settled the spelling
//   dictionary — a published dictionary has it (Karamshoev, Zarubin, pamiri.online)
//   community  — the community voted it in
//   unchecked  — still waiting for votes ("Is this right?")
//
// Words nobody has checked yet are shown only to signed-in people, so a guest
// never sees an unchecked (possibly wrong or rude) word. Search only reads words. A search that finds nothing is written to its own
// table (search_misses) so the moderator can see which words people miss.
import type { Express, Request, Response, NextFunction } from "express";
import { storage } from "./storage";
import { foldText } from "@shared/text";
import { dictForm, dictFormLoose, hitsMap, summarize, type SourceHit, type SourceName } from "./sources";
import { versionHints } from "./versions";
import { emojiResolver } from "./emoji";
import { makeRateLimiter, clientIp } from "./security";
import type { Word } from "@shared/schema";

type Mw = (req: Request, res: Response, next: NextFunction) => unknown;

export type Trust = "confirmed" | "dictionary" | "community" | "unchecked";
export const TRUST_ORDER: Trust[] = ["confirmed", "dictionary", "community", "unchecked"];
const SOURCES: SourceName[] = ["karamshoev", "zarubin", "editors"];

export interface SearchResult {
  id: number;
  latinPamiri: string;
  cyrillicPamiri: string;
  russian: string;
  english: string;
  tajik: string;
  category: string;
  emoji: string;
  verified: boolean;
  trust: Trust;
  /** Dictionaries that have this word with this meaning */
  sources: SourceName[];
  /** Other spellings people use */
  also: string[];
  /** Where the query matched, and the text it matched when that isn't the main spelling */
  matchedIn: "shugni" | "russian" | "english" | "tajik";
  matchedText?: string;
  score: number;
}

// ─── Matching ───────────────────────────────────────────────────────────────

/** The query as typed, and as Latin-keyboard spelling (kh → x, sh → š, dh → δ…), both folded */
export function queryForms(q: string): string[] {
  const forms = [foldText(q)];
  const loose = foldText(dictFormLoose(q));
  if (loose && loose !== forms[0]) forms.push(loose);
  return forms.filter(Boolean);
}

/** How well a folded query matches one text: 100 same, 70 starts it, 50 starts a word in it,
 *  20 inside it (Shugni only: "мать" should not find "понимать"), 0 not at all */
export function matchScore(query: string, text: string | null | undefined, inside = true): number {
  return matchField(query, prepField(text), inside);
}

/** A text folded and cut into pieces once, so each search only compares strings */
export interface Field { pieces: string[]; words: string[][] }

export function prepField(text: string | null | undefined): Field {
  const t = foldText(text);
  if (!t) return { pieces: [], words: [] };
  const pieces = [t, ...t.split(/\s*[,;/()]\s*|\s+[-–—]\s+/).map((p) => p.trim()).filter(Boolean)];
  return { pieces, words: pieces.map((p) => p.split(/[\s-]+/)) };
}

export function matchField(query: string, f: Field, inside = true): number {
  if (!query) return 0;
  let best = 0;
  for (let i = 0; i < f.pieces.length; i++) {
    const p = f.pieces[i];
    if (p === query) return 100;
    if (p.startsWith(query)) best = Math.max(best, 70);
    else if (f.words[i].some((w) => w.startsWith(query))) best = Math.max(best, 50);
    else if (inside && query.length >= 3 && p.includes(query)) best = Math.max(best, 20);
  }
  return best;
}

interface Entry {
  word: Word;
  trust: Trust;
  sources: SourceName[];
  also: string[];
  dictionarySpelling: string | null;
  f: { latin: Field; cyr: Field; also: Field[]; dict: Field | null; ru: Field; en: Field; tj: Field };
}

/** Dictionaries whose entry matches this spelling and meaning */
export function matchedSources(word: Pick<Word, "latinPamiri" | "russian" | "source">, hits: SourceHit[] | undefined): SourceName[] {
  const out = new Set<SourceName>();
  if (hits) {
    for (const s of SOURCES) {
      const own = hits.filter((h) => h.source === s);
      if (own.length && summarize(word.latinPamiri, word.russian, own).status === s) out.add(s);
    }
  }
  if (word.source === "zarubin") out.add("zarubin");
  return SOURCES.filter((s) => out.has(s));
}

export function trustOf(e: { verified: boolean; expertUp: boolean; settled: boolean; sources: SourceName[] }): Trust {
  if (!e.verified) return "unchecked";
  if (e.expertUp || e.settled) return "confirmed";
  if (e.sources.length) return "dictionary";
  return "community";
}

// ─── The word list, kept in memory until something changes ──────────────────
// Building it reads every word, so it is kept and rebuilt only when this small
// fingerprint changes (a word added, accepted, corrected or turned down, a
// vote, a spelling, a dictionary check, an expert) or after a minute at most.
// A vote or an expert's decision still shows in search at once.

const MAX_AGE_MS = 60_000;
let cache: { key: string; at: number; entries: Entry[] } | null = null;
let building: Promise<Entry[]> | null = null;

async function fingerprint(): Promise<string> {
  const r = (await storage.sqlAll(`SELECT
    (SELECT COUNT(*) FROM words) AS a, (SELECT COALESCE(MAX(id), 0) FROM words) AS b,
    (SELECT COALESCE(SUM(verified), 0) FROM words) AS c, (SELECT COUNT(*) FROM words WHERE source = 'rejected') AS d,
    (SELECT COALESCE(MAX(edited_at), '') FROM words) AS e, (SELECT COUNT(*) FROM word_versions) AS f,
    (SELECT COUNT(*) FROM word_versions WHERE status = 'also') AS g, (SELECT COUNT(*) FROM word_votes) AS h,
    (SELECT COUNT(*) FROM word_votes WHERE vote_type = 'up') AS i, (SELECT COUNT(*) FROM word_experts) AS j,
    (SELECT COUNT(*) FROM form_state WHERE settled_id IS NOT NULL) AS k, (SELECT COUNT(*) FROM source_checks) AS l`))[0] ?? {};
  return Object.values(r).map(String).join("|");
}

async function loadEntries(): Promise<Entry[]> {
  const key = await fingerprint();
  if (cache && cache.key === key && Date.now() - cache.at < MAX_AGE_MS) return cache.entries;
  // Many searches at the same moment share one rebuild
  if (!building) {
    building = buildEntries()
      .then((entries) => { cache = { key, at: Date.now(), entries }; return entries; })
      .finally(() => { building = null; });
  }
  return building;
}

/** Every word people can see (rejected ones left out), with its trust level */
async function buildEntries(): Promise<Entry[]> {
  const [verified, waiting, hits, hints, expertRows, settledRows] = await Promise.all([
    storage.getAllVerifiedWords(),
    storage.getUnverifiedWords(),
    hitsMap(),
    versionHints(),
    storage.sqlAll(
      `SELECT v.word_id, v.vote_type, COUNT(*) AS c FROM word_votes v
       JOIN word_experts e ON e.user_id = v.user_id
       WHERE (v.reason IS NULL OR v.reason <> 'spelling') GROUP BY v.word_id, v.vote_type`),
    storage.sqlAll("SELECT word_id FROM form_state WHERE settled_id IS NOT NULL"),
  ]);
  const expert = new Map<number, number>();
  for (const r of expertRows) {
    const id = Number(r.word_id);
    expert.set(id, (expert.get(id) ?? 0) + (r.vote_type === "up" ? 1 : -1) * Number(r.c));
  }
  const settled = new Set<number>(settledRows.map((r: any) => Number(r.word_id)));
  const entries: Entry[] = [...verified, ...waiting].map((word) => {
    const sources = matchedSources(word, hits.get(dictForm(word.latinPamiri)));
    const hint = hints.get(word.id);
    const also = Array.from(new Set((hint?.also ?? []).filter((a) => a && a !== word.latinPamiri)));
    return {
      word,
      sources,
      also,
      dictionarySpelling: hint?.dictionary ?? null,
      f: {
        latin: prepField(word.latinPamiri), cyr: prepField(word.cyrillicPamiri), also: also.map(prepField),
        dict: hint?.dictionary ? prepField(hint.dictionary) : null,
        ru: prepField(word.russian), en: prepField(word.english), tj: prepField(word.tajik),
      },
      trust: trustOf({ verified: word.verified, expertUp: (expert.get(word.id) ?? 0) > 0, settled: settled.has(word.id), sources }),
    };
  });
  return entries;
}

type Match = { score: number; matchedIn: SearchResult["matchedIn"]; matchedText?: string };

function scoreEntry(e: Entry, forms: string[]): Match | null {
  const found: { best: Match | null } = { best: null };
  // raw: how well it matched (0 = not at all); adjust: small nudges between equally good matches
  const consider = (raw: number, adjust: number, matchedIn: Match["matchedIn"], matchedText?: string) => {
    const score = raw + adjust;
    if (raw > 0 && (!found.best || score > found.best.score)) found.best = { score, matchedIn, matchedText };
  };
  forms.forEach((q, i) => {
    const typo = i === 0 ? 0 : 5; // keyboard spelling: a little behind what was typed
    const shugni = 5;             // a Shugni match first, then meanings
    consider(matchField(q, e.f.latin), shugni - typo, "shugni");
    consider(matchField(q, e.f.cyr), shugni - typo, "shugni", e.word.cyrillicPamiri);
    e.also.forEach((a, j) => consider(matchField(q, e.f.also[j]), shugni - 2 - typo, "shugni", a));
    if (e.f.dict) consider(matchField(q, e.f.dict), shugni - 2 - typo, "shugni", e.dictionarySpelling!);
    consider(matchField(q, e.f.ru, false), -typo, "russian");
    consider(matchField(q, e.f.en, false), -typo, "english");
    consider(matchField(q, e.f.tj, false), -typo, "tajik");
  });
  const best = found.best;
  if (best && best.matchedText === e.word.latinPamiri) best.matchedText = undefined;
  return best;
}

function rank(a: { trust: Trust; score: number; latinPamiri: string }, b: { trust: Trust; score: number; latinPamiri: string }) {
  return TRUST_ORDER.indexOf(a.trust) - TRUST_ORDER.indexOf(b.trust)
    || b.score - a.score
    || a.latinPamiri.length - b.latinPamiri.length
    || a.latinPamiri.localeCompare(b.latinPamiri);
}

export async function searchWords(q: string, opts: { category?: string; limit?: number; includeWaiting?: boolean } = {}): Promise<{ results: SearchResult[]; total: number }> {
  const limit = Math.max(1, Math.min(100, opts.limit ?? 40));
  const entries = await loadEntries();
  const forms = queryForms(q.slice(0, 60));
  const emojiOf = await emojiResolver();
  const out: SearchResult[] = [];
  for (const e of entries) {
    if (opts.category && e.word.category !== opts.category) continue;
    // Words nobody has checked yet are shown to signed-in people only
    if (!e.word.verified && opts.includeWaiting === false) continue;
    let m: Match | null;
    if (forms.length) {
      m = scoreEntry(e, forms);
      if (!m) continue;
    } else {
      // No query: browsing a topic shows only words already in the dictionary
      if (!opts.category || !e.word.verified) continue;
      m = { score: 0, matchedIn: "shugni" };
    }
    const w = e.word;
    out.push({
      id: w.id, latinPamiri: w.latinPamiri, cyrillicPamiri: w.cyrillicPamiri, russian: w.russian,
      english: w.english, tajik: w.tajik, category: w.category, emoji: emojiOf(w), verified: w.verified,
      trust: e.trust, sources: e.sources, also: e.also, ...m,
    });
  }
  out.sort(forms.length ? rank : (a, b) => a.latinPamiri.localeCompare(b.latinPamiri));
  return { results: out.slice(0, limit), total: out.length };
}

/** One word for its own page: main spelling, other spellings, sources */
export async function wordPage(id: number, includeWaiting = true) {
  const e = (await loadEntries()).find((x) => x.word.id === id);
  if (!e || (!e.word.verified && !includeWaiting)) return null;
  const emojiOf = await emojiResolver();
  return {
    // Who added the word stays private
    word: { ...e.word, addedByUserId: null, emoji: emojiOf(e.word) },
    trust: e.trust,
    sources: e.sources,
    also: e.also,
    dictionarySpelling: e.dictionarySpelling,
  };
}

/** The same word all day, a different one each day (only words in the dictionary) */
export async function wordOfDay(date = new Date()) {
  const list = (await loadEntries()).filter((e) => e.word.verified).sort((a, b) => a.word.id - b.word.id);
  if (!list.length) return null;
  const day = date.toISOString().slice(0, 10);
  let h = 0;
  for (const ch of day) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return wordPage(list[h % list.length].word.id);
}

// ─── Missed searches (for the moderator) ────────────────────────────────────

export async function migrateSearch() {
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS search_misses (
    query_key TEXT PRIMARY KEY,
    query TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 1,
    first_at TEXT NOT NULL,
    last_at TEXT NOT NULL,
    dismissed INTEGER NOT NULL DEFAULT 0
  )`);
}

const MISS_ROWS = 2000;

export async function logMiss(q: string): Promise<boolean> {
  const query = q.trim().replace(/\s+/g, " ").slice(0, 60);
  const key = foldText(query);
  if (key.length < 2) return false;
  if ((await searchWords(query, { limit: 1 })).total > 0) return false;
  // Keep the list small: at most MISS_ROWS different searches, older ones make room
  const rows = Number((await storage.sqlAll("SELECT COUNT(*) AS c FROM search_misses"))[0]?.c ?? 0);
  if (rows >= MISS_ROWS) {
    const known = (await storage.sqlAll("SELECT 1 AS x FROM search_misses WHERE query_key = ?", [key])).length > 0;
    if (!known) {
      await storage.sqlRun(`DELETE FROM search_misses WHERE query_key IN
        (SELECT query_key FROM search_misses ORDER BY dismissed DESC, count ASC, last_at ASC LIMIT 100)`);
    }
  }
  const now = new Date().toISOString();
  await storage.sqlRun(
    `INSERT INTO search_misses (query_key, query, count, first_at, last_at, dismissed) VALUES (?, ?, 1, ?, ?, 0)
     ON CONFLICT (query_key) DO UPDATE SET count = search_misses.count + 1, last_at = excluded.last_at, query = excluded.query, dismissed = 0`,
    [key, query, now, now]);
  return true;
}

const searchLimiter = makeRateLimiter(120, 60_000);
const signedIn = (req: Request) => !!(req.session as any)?.userId;
const missLimiter = makeRateLimiter(30, 10 * 60_000);

export function registerSearchRoutes(app: Express, { requireModerator }: { requireModerator: Mw }) {
  // Open to everyone, like the dictionary
  app.get("/api/search", async (req, res) => {
    if (searchLimiter(clientIp(req))) return res.status(429).json({ error: "Слишком много запросов, подождите минуту" });
    const q = String(req.query.q ?? "").slice(0, 60);
    const category = req.query.category ? String(req.query.category) : undefined;
    const limit = Number(req.query.limit) || undefined;
    if (!q.trim() && !category) return res.json({ q, results: [], total: 0 });
    const { results, total } = await searchWords(q, { category, limit, includeWaiting: signedIn(req) });
    return res.json({ q, results, total });
  });

  app.post("/api/search/miss", async (req, res) => {
    if (missLimiter(clientIp(req))) return res.json({ logged: false });
    const q = typeof req.body?.q === "string" ? req.body.q : "";
    return res.json({ logged: await logMiss(q) });
  });

  app.get("/api/dictionary/word-of-day", async (_req, res) => {
    return res.json(await wordOfDay());
  });

  app.get("/api/dictionary/word/:id", async (req, res) => {
    const id = Number(req.params.id);
    const page = Number.isInteger(id) ? await wordPage(id, signedIn(req)) : null;
    if (!page) return res.status(404).json({ error: "Слово не найдено" });
    return res.json(page);
  });

  app.get("/api/mod/search-misses", requireModerator, async (_req, res) => {
    const rows = await storage.sqlAll(
      "SELECT query_key, query, count, first_at, last_at FROM search_misses WHERE dismissed = 0 ORDER BY count DESC, last_at DESC LIMIT 50");
    return res.json(rows.map((r: any) => ({ key: r.query_key, query: r.query, count: Number(r.count), firstAt: r.first_at, lastAt: r.last_at })));
  });

  app.post("/api/mod/search-misses/dismiss", requireModerator, async (req, res) => {
    const key = typeof req.body?.key === "string" ? req.body.key : "";
    await storage.sqlRun("UPDATE search_misses SET dismissed = 1 WHERE query_key = ?", [key]);
    return res.json({ ok: true });
  });
}
