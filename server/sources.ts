// Source check (word system plan, 9 Dec 2026): every word shows whether the
// published dictionaries have it — Karamshoev's Shughni-Russian dictionary,
// Zarubin 1960 and the pamiri.online editors — and a match counts as evidence
// when the community decides a word (see learning.ts settleWord).
//
// Lookups use the public search on pamiri.online (HSE), one word at a time,
// slowly, and are kept in source_checks so each spelling is looked up once.
// source_checks.json (next to seed_words.json) holds the checks already made for the words
// in the app on 9 Dec 2026. We keep only the matched headword and a short
// meaning, never whole entries.

import type { Express } from "express";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { storage } from "./storage";

export type SourceName = "karamshoev" | "zarubin" | "editors";
export interface SourceHit { source: SourceName; head: string; senses: string }
export type MatchKind = "exact" | "vowels" | "spelling";
export type SourceStatus = SourceName | "other_meaning" | "not_found" | "pending" | "skipped";
export interface SourceSummary {
  status: SourceStatus;
  match?: MatchKind;
  head?: string;
  senses?: string;
  points: number;
}

/** Evidence points a dictionary match is worth (owner may change these) */
export const SOURCE_POINTS: Record<SourceName, number> = { karamshoev: 6, zarubin: 4, editors: 4 };

const CARON = "̌";

/** The app's letters as the dictionaries write them (ẋ = x̌, ʓ = ʒ, ϑ = θ, j = ǰ) */
export function dictForm(s: string): string {
  return s.toLowerCase().normalize("NFC")
    .replace(/ẋ/g, "x" + CARON).replace(/[ʓӡ]/g, "ʒ").replace(/ϑ/g, "θ").replace(/ç/g, "č")
    .replace(/j(?!̌)/g, "j" + CARON)
    .normalize("NFC") // ǰ: one letter, as the check file stores it
    .trim();
}

/** Same as dictForm, plus common Latin-keyboard spellings (kh, sh, ch, th…) and -ō verbs as -ow */
export function dictFormLoose(s: string): string {
  return dictForm(s.toLowerCase()
    .replace(/kh/g, "x").replace(/sh/g, "š").replace(/ch/g, "č").replace(/zh/g, "ž")
    .replace(/th/g, "θ").replace(/dh/g, "δ").replace(/gh/g, "ɣ").replace(/[ōo]$/, "ow"));
}

/** Letters only, without vowel marks (the caron stays: š and s are different letters) */
function fold(s: string): string {
  return dictForm(s).normalize("NFD").replace(/[̀-ͯ]/g, (m) => (m === CARON ? m : "")).normalize("NFC");
}

/** Phrases and words typed in Cyrillic are not looked up */
export function checkable(latin: string): boolean {
  const s = latin.trim();
  return !!s && !/\s/.test(s) && !/[а-яё]/i.test(s) && s.length <= 40;
}

const stems = (s: string) => new Set((s.toLowerCase().replace(/ё/g, "е").match(/[а-я]{3,}/g) || []).map((w) => w.slice(0, 4)));

/** Does the dictionary's meaning share a word with ours? (no Russian meaning given: assume yes) */
function sameMeaning(russian: string, senses: string): boolean {
  const ours = stems(russian);
  if (!ours.size) return true;
  const theirs = stems(senses);
  return Array.from(ours).some((w) => theirs.has(w));
}

export function summarize(latin: string, russian: string, hits: SourceHit[] | null): SourceSummary {
  if (!checkable(latin)) return { status: "skipped", points: 0 };
  if (hits === null) return { status: "pending", points: 0 };
  if (!hits.length) return { status: "not_found", points: 0 };
  const kind = (head: string): MatchKind => dictForm(head) === dictForm(latin) ? "exact" : fold(head) === fold(latin) ? "vowels" : "spelling";
  for (const source of ["karamshoev", "zarubin", "editors"] as SourceName[]) {
    const hit = hits.find((h) => h.source === source && sameMeaning(russian, h.senses));
    if (hit) return { status: source, match: kind(hit.head), head: hit.head, senses: hit.senses, points: SOURCE_POINTS[source] };
  }
  return { status: "other_meaning", head: hits[0].head, senses: hits[0].senses, points: 0 };
}

// ─── Storage ────────────────────────────────────────────────────────────────

export async function migrateSources() {
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS source_checks (
    form_key TEXT PRIMARY KEY,
    hits TEXT NOT NULL,
    checked_at TEXT NOT NULL
  )`);
  // Checks made ahead of time (the rest are looked up in the background on Fly)
  const file = join(process.cwd(), "source_checks.json");
  if (!existsSync(file)) return;
  try {
    const data: Record<string, SourceHit[]> = JSON.parse(readFileSync(file, "utf8"));
    const have = new Set((await storage.sqlAll("SELECT form_key FROM source_checks")).map((r: any) => r.form_key));
    const now = new Date().toISOString();
    let added = 0;
    for (const [raw, hits] of Object.entries(data)) {
      const key = raw.normalize("NFC");
      if (have.has(key)) continue;
      await storage.sqlRun("INSERT INTO source_checks (form_key, hits, checked_at) VALUES (?, ?, ?) ON CONFLICT (form_key) DO NOTHING",
        [key, JSON.stringify(hits), now]);
      added++;
    }
    if (added) console.log(`[sources] loaded ${added} dictionary checks`);
  } catch (e: any) {
    console.error("[sources] could not load source_checks.json:", e?.message || e);
  }
}

export async function hitsFor(latin: string): Promise<SourceHit[] | null> {
  const row = (await storage.sqlAll("SELECT hits FROM source_checks WHERE form_key = ?", [dictForm(latin)]))[0];
  if (!row) return null;
  try { return JSON.parse(row.hits); } catch { return []; }
}

/** All checks at once, for lists (feed, review) */
export async function hitsMap(): Promise<Map<string, SourceHit[]>> {
  const rows = await storage.sqlAll("SELECT form_key, hits FROM source_checks");
  const m = new Map<string, SourceHit[]>();
  for (const r of rows) { try { m.set(r.form_key, JSON.parse(r.hits)); } catch { /* skip */ } }
  return m;
}

export function summaryFrom(map: Map<string, SourceHit[]>, latin: string, russian: string): SourceSummary {
  const hits = map.get(dictForm(latin));
  return summarize(latin, russian, hits === undefined ? null : hits);
}

export async function sourceSummary(latin: string, russian: string): Promise<SourceSummary> {
  return summarize(latin, russian, await hitsFor(latin));
}

// ─── Looking words up on pamiri.online ──────────────────────────────────────

const decode = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();

/** Read the search results (HTML snippets) into headword, source and a short meaning */
export function parseResults(results: { html: string }[]): SourceHit[] {
  return results.slice(0, 6).map(({ html }) => {
    const head = decode((html.match(/<h5>\s*<span[^>]*>\s*<em>([\s\S]*?)<\/em>/) || html.match(/<h5[^>]*>([\s\S]*?)<\/h5>/) || ["", ""])[1]);
    const source: SourceName = /Karamshoev/.test(html) ? "karamshoev" : /Zarubin/.test(html) ? "zarubin" : "editors";
    const senses: string[] = [];
    for (const li of Array.from(html.matchAll(/<li[^>]*id="sense_[^"]*"[^>]*>([\s\S]*?)<\/li>/g))) {
      const words = Array.from(li[1].matchAll(/<span highlightable>([\s\S]*?)<\/span>/g)).map((m) => decode(m[1])).filter(Boolean);
      if (words.length) senses.push(words.join(", "));
      if (senses.length >= 3) break;
    }
    return { source, head, senses: senses.join("; ").slice(0, 100) };
  }).filter((h) => h.head);
}

async function searchPamiriOnline(query: string): Promise<SourceHit[]> {
  const fd = new FormData();
  fd.append("domains", "forms");
  fd.append("languages", "shgh");
  for (const s of ["2", "5", "1"]) fd.append("sources", s); // Karamshoev, Zarubin, site editors
  fd.append("query_text", query);
  for (const f of ["whole_word", "ignore_diacritics", "ignore_case"]) fd.append(f, "on");
  fd.append("page", "0");
  const r = await fetch("https://pamiri.online/dict/search/dict/search/results/", {
    method: "POST", body: fd, signal: AbortSignal.timeout(10_000), headers: { "User-Agent": "Deve dictionary check" },
  });
  if (!r.ok) throw new Error(`pamiri.online answered ${r.status}`);
  const j: any = await r.json();
  return parseResults(Array.isArray(j?.results) ? j.results : []);
}

export async function lookUp(latin: string): Promise<SourceHit[]> {
  const a = dictForm(latin);
  let hits = await searchPamiriOnline(a);
  const b = dictFormLoose(latin);
  if (!hits.length && b !== a) hits = await searchPamiriOnline(b);
  await storage.sqlRun(
    "INSERT INTO source_checks (form_key, hits, checked_at) VALUES (?, ?, ?) ON CONFLICT (form_key) DO UPDATE SET hits = excluded.hits, checked_at = excluded.checked_at",
    [a, JSON.stringify(hits), new Date().toISOString()]);
  return hits;
}

/** Spellings in the app that were never checked: words, waiting corrections, other forms */
async function uncheckedForms(): Promise<string[]> {
  const rows = await storage.sqlAll(
    `SELECT latin_pamiri AS l FROM words
     UNION SELECT latin_pamiri AS l FROM word_suggestions WHERE status = 'pending'
     UNION SELECT latin_pamiri AS l FROM word_versions WHERE status IN ('main', 'also', 'proposed')`);
  const have = new Set((await storage.sqlAll("SELECT form_key FROM source_checks")).map((r: any) => r.form_key));
  const out: string[] = [];
  for (const r of rows) {
    const l = String(r.l || "");
    if (checkable(l) && !have.has(dictForm(l)) && !out.some((o) => dictForm(o) === dictForm(l))) out.push(l);
  }
  return out;
}

let timer: NodeJS.Timeout | null = null;

/**
 * Check new spellings in the background, one every few seconds. On by default on
 * Fly (the real and test sites); SOURCE_LOOKUP=0 turns it off, =1 turns it on elsewhere.
 */
export function startSourceLookups(onChecked?: (latin: string) => Promise<void>) {
  const flag = process.env.SOURCE_LOOKUP;
  const on = flag === "1" || (flag !== "0" && !!process.env.FLY_APP_NAME);
  if (!on || timer) return;
  let failures = 0;
  const tick = async () => {
    try {
      const next = (await uncheckedForms())[0];
      if (next) {
        await lookUp(next);
        failures = 0;
        if (onChecked) await onChecked(next);
      }
    } catch (e: any) {
      failures++;
      if (failures === 1 || failures % 50 === 0) console.error("[sources] lookup failed:", e?.message || e);
    }
    timer = setTimeout(tick, failures ? Math.min(600_000, 5_000 * 2 ** Math.min(failures, 7)) : 4_000);
  };
  timer = setTimeout(tick, 15_000);
}

export function registerSourceRoutes(app: Express) {
  app.get("/api/words/:id/sources", async (req, res) => {
    const w = await storage.getWordById(Number(req.params.id));
    if (!w) return res.status(404).json({ error: "Word not found" });
    const hits = await hitsFor(w.latinPamiri);
    return res.json({ summary: summarize(w.latinPamiri, w.russian, hits), hits: hits ?? [] });
  });
}
