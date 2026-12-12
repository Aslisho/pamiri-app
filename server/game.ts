// "Угадай слово": a daily Shugni word to guess in six tries, Wordle style.
// Everyone gets the same word on the same day (Dushanbe time), so results
// can be compared and shared. Letter tiles replace a keyboard, because
// Shugni letters (ā, ɣ̌, δ, ϑ, x̌ …) are hard to type on a phone.
import type { Express } from "express";
import type { Word } from "@shared/schema";
import { storage } from "./storage";
import { withEmoji } from "./emoji";

export const MAX_TRIES = 6;
export const MIN_LETTERS = 3;
export const MAX_LETTERS = 6;
/** How many letter tiles the game shows (word letters + other letters) */
export const TILE_COUNT = 14;

const DAY_MS = 86_400_000;
const DUSHANBE_OFFSET_MS = 5 * 3_600_000; // UTC+5, no daylight saving
/** Day number 1 is 12 December 2026, the day the game was added */
const FIRST_DAY = Math.floor((Date.UTC(2026, 11, 12) + DUSHANBE_OFFSET_MS) / DAY_MS);

/** Days since 1970 in Dushanbe time */
export function dushanbeDay(now = Date.now()): number {
  return Math.floor((now + DUSHANBE_OFFSET_MS) / DAY_MS);
}

export function gameNumber(day: number): number {
  return day - FIRST_DAY + 1;
}

/** When the given Dushanbe day starts, in milliseconds since 1970 */
export function dayStart(day: number): number {
  return day * DAY_MS - DUSHANBE_OFFSET_MS;
}

/**
 * Split a word into letters. A letter with a combining mark (x̌, ɣ̌) is one
 * letter, so it fills one tile.
 */
// Built from strings: regex literals with the u flag need a newer TypeScript target
const MARK = new RegExp("\\p{M}", "u");
const LETTER = new RegExp("^\\p{L}\\p{M}*$", "u");

export function splitLetters(text: string): string[] {
  const s = text.normalize("NFC").toLowerCase();
  const out: string[] = [];
  for (const ch of Array.from(s)) {
    if (MARK.test(ch) && out.length) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/** A word fits the game when it is one word of plain letters, 3 to 6 long */
export function playable(latin: string): boolean {
  const t = latin.trim();
  if (!t || /[\s\-;,.!?()'’"/]/.test(t)) return false;
  const letters = splitLetters(t);
  if (letters.length < MIN_LETTERS || letters.length > MAX_LETTERS) return false;
  return letters.every((l) => LETTER.test(l));
}

/** FNV-1a: small, fast and the same on every server */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * The word for a day: the playable word whose hash with the day is lowest.
 * Adding a new word changes the answer only if the new word wins, so the
 * answer stays the same through the day. Words added on the day itself wait
 * until tomorrow.
 */
export function pickDaily<T extends Pick<Word, "id" | "latinPamiri" | "createdAt">>(words: T[], day: number): T | undefined {
  const start = dayStart(day);
  const fit = words.filter((w) => playable(w.latinPamiri));
  const older = fit.filter((w) => {
    const t = Date.parse(w.createdAt);
    return Number.isNaN(t) || t < start;
  });
  const pool = older.length ? older : fit;
  let best: T | undefined;
  let bestHash = Infinity;
  for (const w of pool) {
    const h = hash(`deve-day-${day}-${w.id}`);
    if (h < bestHash || (h === bestHash && best && w.id < best.id)) {
      best = w;
      bestHash = h;
    }
  }
  return best;
}

/** Shuffle with a seed, so everyone sees the same tiles for the same word */
function seededShuffle<T>(items: T[], seed: number): T[] {
  const a = [...items];
  let s = seed || 1;
  for (let i = a.length - 1; i > 0; i--) {
    s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) >>> 0;
    s = (s + 0x9e3779b9) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Letter tiles for a word: every letter of the word once, plus the most
 * common other letters of the dictionary until there are TILE_COUNT tiles.
 */
export function lettersFor(answer: string, allWords: string[], seed: number): string[] {
  const own = Array.from(new Set(splitLetters(answer)));
  const counts = new Map<string, number>();
  for (const w of allWords) {
    if (!playable(w)) continue;
    for (const l of splitLetters(w)) counts.set(l, (counts.get(l) || 0) + 1);
  }
  const common = Array.from(counts.entries())
    .filter(([l]) => !own.includes(l))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([l]) => l);
  // Mix the most common letters a little, so the extra tiles change daily
  const extra = seededShuffle(common.slice(0, 22), seed).slice(0, Math.max(0, TILE_COUNT - own.length));
  return seededShuffle([...own, ...extra], seed + 7);
}

export type Mark = "correct" | "present" | "absent";

/** Wordle marks: right place, in the word elsewhere, or not in the word */
export function scoreGuess(guess: string[], answer: string[]): Mark[] {
  const marks: Mark[] = guess.map(() => "absent");
  const left = new Map<string, number>();
  answer.forEach((l, i) => {
    if (guess[i] === l) marks[i] = "correct";
    else left.set(l, (left.get(l) || 0) + 1);
  });
  guess.forEach((l, i) => {
    if (marks[i] === "correct") return;
    const n = left.get(l) || 0;
    if (n > 0) {
      marks[i] = "present";
      left.set(l, n - 1);
    }
  });
  return marks;
}

interface Puzzle {
  number: number;
  day: number;
  mode: "daily" | "practice";
  wordId: number;
  answer: string;
  letters: string[];
  tiles: string[];
  russian: string;
  tajik: string;
  english: string;
  category: string;
  emoji: string;
  maxTries: number;
}

async function puzzleFor(word: Word, all: Word[], day: number, mode: Puzzle["mode"]): Promise<Puzzle> {
  const [withPic] = await withEmoji([word]);
  const answer = word.latinPamiri.trim().normalize("NFC").toLowerCase();
  return {
    number: gameNumber(day),
    day,
    mode,
    wordId: word.id,
    answer,
    letters: splitLetters(answer),
    tiles: lettersFor(answer, all.map((w) => w.latinPamiri), hash(`tiles-${day}-${word.id}`)),
    russian: word.russian,
    tajik: word.tajik,
    english: word.english,
    category: word.category,
    emoji: withPic?.emoji || "",
    maxTries: MAX_TRIES,
  };
}

export function registerGameRoutes(app: Express) {
  // Today's word. Open to everyone, signed in or not, so a shared result
  // brings new people straight into the game.
  app.get("/api/game/daily", async (_req, res) => {
    const day = dushanbeDay();
    const all = await storage.getAllVerifiedWords();
    const word = pickDaily(all, day);
    if (!word) return res.status(404).json({ error: "Пока нет слов для игры" });
    res.json(await puzzleFor(word, all, day, "daily"));
  });

  // One more word for practice after today's game
  app.get("/api/game/practice", async (req, res) => {
    const day = dushanbeDay();
    const all = await storage.getAllVerifiedWords();
    const fit = all.filter((w) => playable(w.latinPamiri));
    if (!fit.length) return res.status(404).json({ error: "Пока нет слов для игры" });
    const skip = Number(req.query.skip);
    const pool = fit.length > 1 && Number.isFinite(skip) ? fit.filter((w) => w.id !== skip) : fit;
    const word = pool[Math.floor(Math.random() * pool.length)];
    res.json(await puzzleFor(word, all, day, "practice"));
  });
}
