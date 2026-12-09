// Словарный патруль (Word patrol), owner's pick on 9 Dec 2026: a quick game
// of 10 cards that gets waiting words checked without rewarding guesses.
//
// Each card shows a Shugni word with a meaning; the player answers "верно",
// "неверно" or "не знаю". Some cards are "known" words that the dictionary
// already confirmed (shown with their real meaning, or with the meaning of
// another dictionary word, so "неверно" is the right answer). They score at
// once. The other cards are community words that are still waiting.
//
// Answers on waiting words are kept until the round ends. They become real
// votes only when the player recognised the known words well enough
// (PASS rule below), so lucky guesses never decide a word. The XP for those
// votes still comes later, from settleVoters, when the word is decided.
//
// Nothing here invents Shugni text: every word and meaning on a card comes
// from the words table. Raw SQL with ? placeholders works on SQLite and PostgreSQL.

import type { Express, Request, Response, NextFunction } from "express";
import { randomBytes } from "crypto";
import { storage } from "./storage";
import { sendError, makeRateLimiter, safeUser } from "./security";
import { emojiResolver } from "./emoji";
import { awardXp, canVote, settleWord, touchStreak, type Decision } from "./learning";
import { CATEGORY_UNLOCKS, type Word } from "@shared/schema";

type Mw = (req: Request, res: Response, next: NextFunction) => unknown;

export const PATROL = {
  size: 10,
  /** Known (dictionary-confirmed) cards per round, by how well the player knows Shugni */
  known: { native: 3, understand: 4, other: 4, learner: 6 } as Record<string, number>,
  /** Share of known cards shown with another word's meaning ("неверно" is right) */
  decoyShare: 0.5,
  /** Votes count when at least this many known cards were answered… */
  passAnswered: 2,
  /** …and at least this share of them was right */
  passShare: 2 / 3,
  /** XP for each known card recognised, and for a round with every known card right */
  knownXp: 1,
  perfectXp: 5,
  /** Barsik's climb (owner's pick, 9 Dec 2026): a 2D runner. Each step shows a
   *  meaning and 3 stones with Shugni words; mystery stones are waiting words. */
  climb: {
    steps: 12,
    /** Полёт Барсика (flight) has longer runs: more gates to fly through */
    flightSteps: 15,
    options: 3,
    mystery: { native: 5, understand: 4, other: 3, learner: 2 } as Record<string, number>,
  },
  /** Unfinished rounds are forgotten after this long */
  roundTtlMs: 2 * 60 * 60 * 1000,
};

/** Dictionary words that serve as known cards: confirmed starting words, not community ones */
const KNOWN_SQL = "verified = 1 AND source IN ('zarubin', 'manual')";

type Answer = "yes" | "no" | "skip";
type Mode = "cards" | "climb" | "flight";
const STEP_MODES = ["climb", "flight"] as const;
interface Card {
  kind: "known" | "waiting";
  /** Climb: stones to jump on (word ids) and which one is right */
  options?: number[];
  target?: number;
  /** Known cards: was the answer right (null for "не знаю") */
  right?: boolean | null;
  wordId: number;
  /** For known cards: is the meaning shown the word's own? */
  truth?: boolean;
  /** Word whose meaning is shown (the decoy for a known card shown with another meaning) */
  meaningOf: number;
  answer?: Answer;
}

const num = (v: unknown) => Number(v ?? 0) || 0;
const shuffle = <T,>(a: T[]) => a.map((x) => [Math.random(), x] as const).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
const norm = (s: string) => (s || "").trim().toLowerCase();

export async function migratePatrol() {
  await storage.sqlRun(`CREATE TABLE IF NOT EXISTS patrol_rounds (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    cards TEXT NOT NULL,
    created_at TEXT NOT NULL,
    finished_at TEXT,
    known_answered INTEGER NOT NULL DEFAULT 0,
    known_right INTEGER NOT NULL DEFAULT 0,
    votes_counted INTEGER NOT NULL DEFAULT 0
  )`);
  try { await storage.sqlRun("ALTER TABLE patrol_rounds ADD COLUMN mode TEXT NOT NULL DEFAULT 'cards'"); } catch { /* already there */ }
  try { await storage.sqlRun("CREATE INDEX IF NOT EXISTS idx_patrol_rounds_user ON patrol_rounds(user_id, finished_at)"); } catch { /* exists */ }
}

const toWord = (r: any): Word => ({
  id: num(r.id), latinPamiri: r.latin_pamiri, cyrillicPamiri: r.cyrillic_pamiri || "", english: r.english,
  russian: r.russian, tajik: r.tajik || "", category: r.category, source: r.source,
  addedByUserId: r.added_by_user_id ?? null, verified: !!num(r.verified), upvotesCount: num(r.upvotes_count), createdAt: r.created_at,
} as Word);

/** Waiting community words this player can still vote on, those nearest a decision first */
const WAITING_FOR = `w.verified = 0 AND w.source = 'community'
       AND (w.added_by_user_id IS NULL OR w.added_by_user_id <> ?)
       AND NOT EXISTS (SELECT 1 FROM word_votes v WHERE v.word_id = w.id AND v.user_id = ?)`;

/** A chapter (topic) of the learning path, or undefined for any topic */
export function asTopic(t: unknown): string | undefined {
  return typeof t === "string" && t in CATEGORY_UNLOCKS ? t : undefined;
}

/** Waiting community words this player can still vote on, those nearest a decision first */
async function waitingWords(userId: string, limit: number, topic?: string): Promise<Word[]> {
  if (limit <= 0) return [];
  const rows = await storage.sqlAll(
    `SELECT w.*, (SELECT COUNT(*) FROM word_votes v WHERE v.word_id = w.id) AS votes FROM words w
     WHERE ${WAITING_FOR}${topic ? " AND w.category = ?" : ""}
     ORDER BY votes DESC, w.id ASC LIMIT 60`, topic ? [userId, userId, topic] : [userId, userId]);
  // Mostly the words nearest a decision, with a little variety so players don't all see the same ten
  const near = rows.slice(0, Math.max(limit * 2, 12));
  return shuffle(near).slice(0, limit).map(toWord);
}

async function knownWords(): Promise<Word[]> {
  return (await storage.sqlAll(`SELECT * FROM words WHERE ${KNOWN_SQL}`)).map(toWord);
}

/** A meaning from another dictionary word that can't be a synonym: different topic and different meaning */
function decoyFor(word: Word, pool: Word[]): Word | undefined {
  const options = pool.filter((w) =>
    w.id !== word.id && w.category !== word.category &&
    norm(w.russian) !== norm(word.russian) && norm(w.english) !== norm(word.english));
  return options[Math.floor(Math.random() * options.length)];
}

async function speakerLevel(userId: string): Promise<string> {
  const rows = await storage.sqlAll("SELECT speaker_level FROM users WHERE id = ?", [userId]);
  return (rows[0]?.speaker_level as string) || "other";
}

/**
 * Known cards for a round. In a chapter of the learning path (owner, 9 Dec 2026)
 * they come from that chapter, words the player already met first, then other
 * chapters if the chapter is small.
 */
async function pickKnown(userId: string, pool: Word[], count: number, topic?: string): Promise<Word[]> {
  if (!topic) return shuffle(pool).slice(0, count);
  const seen = new Set((await storage.sqlAll("SELECT word_id FROM user_progress WHERE user_id = ?", [userId])).map((r: any) => num(r.word_id)));
  const inTopic = pool.filter((w) => w.category === topic);
  const ordered = [
    ...shuffle(inTopic.filter((w) => seen.has(w.id))),
    ...shuffle(inTopic.filter((w) => !seen.has(w.id))),
    ...shuffle(pool.filter((w) => w.category !== topic)),
  ];
  return shuffle(ordered.slice(0, count));
}

/** Stones for a climb step: the word and two others with clearly different meanings, from the same chapter when possible */
function stonesFor(word: Word, pool: Word[], topic?: string): number[] {
  const differs = (w: Word) => w.id !== word.id && norm(w.latinPamiri) !== norm(word.latinPamiri) &&
    norm(w.russian) !== norm(word.russian) && norm(w.english) !== norm(word.english);
  const near = shuffle(pool.filter((w) => differs(w) && w.category === (topic ?? word.category)));
  const far = shuffle(pool.filter((w) => differs(w) && w.category !== (topic ?? word.category)));
  const others: Word[] = [];
  for (const w of [...near, ...far]) {
    if (others.length >= PATROL.climb.options - 1) break;
    if (others.some((o) => norm(o.latinPamiri) === norm(w.latinPamiri) || norm(o.russian) === norm(w.russian))) continue;
    others.push(w);
  }
  return shuffle([word.id, ...others.map((o) => o.id)]);
}

async function startClimb(userId: string, topic: string | undefined, voter: boolean, level: string, pool: Word[], mode: "climb" | "flight") {
  const mysteryCount = voter ? (PATROL.climb.mystery[level] ?? PATROL.climb.mystery.other) : 0;
  const waiting = await waitingWords(userId, mysteryCount, topic);
  const known = await pickKnown(userId, pool, Math.min(pool.length, mode === "flight" ? PATROL.climb.flightSteps : PATROL.climb.steps), topic);
  const steps: Card[] = known.map((w) => {
    const options = stonesFor(w, pool, topic);
    return { kind: "known", wordId: w.id, truth: true, meaningOf: w.id, options, target: options.indexOf(w.id) };
  });
  // Mystery stones appear between steps, never first: the climb starts with known words
  for (const w of waiting) {
    const at = 2 + Math.floor(Math.random() * Math.max(1, steps.length - 1));
    steps.splice(Math.min(at, steps.length), 0, { kind: "waiting", wordId: w.id, meaningOf: w.id });
  }
  const id = randomBytes(12).toString("hex");
  await storage.sqlRun("INSERT INTO patrol_rounds (id, user_id, cards, created_at, mode) VALUES (?, ?, ?, ?, ?)",
    [id, userId, JSON.stringify(steps), new Date().toISOString(), mode]);
  const emoji = await emojiResolver();
  const byId = new Map(pool.map((w) => [w.id, w]));
  for (const w of waiting) byId.set(w.id, w);
  const stone = (w: Word) => ({ latinPamiri: w.latinPamiri, cyrillicPamiri: w.cyrillicPamiri });
  const meaning = (w: Word) => ({ russian: w.russian, english: w.english, tajik: w.tajik, emoji: emoji(w) });
  return {
    roundId: id, mode, topic: topic ?? null, votesCount: voter, waiting: waiting.length,
    steps: steps.map((c) => {
      const w = byId.get(c.wordId)!;
      return c.kind === "known"
        ? { kind: "known" as const, meaning: meaning(w), stones: c.options!.map((o) => stone(byId.get(o)!)) }
        : { kind: "mystery" as const, word: stone(w), meaning: meaning(w) };
    }),
  };
}

export async function startRound(userId: string, topic?: string, mode: Mode = "cards") {
  const voter = await canVote(userId);
  const level = await speakerLevel(userId);
  const pool = await knownWords();
  if (mode === "climb" || mode === "flight") return startClimb(userId, topic, voter, level, pool, mode);
  // Without a finished lesson votes can't count yet: the round is all known words (practice)
  let knownCount = voter ? (PATROL.known[level] ?? PATROL.known.other) : PATROL.size;
  const waiting = await waitingWords(userId, PATROL.size - knownCount, topic);
  knownCount = Math.min(pool.length, PATROL.size - waiting.length);

  const known = await pickKnown(userId, pool, knownCount, topic);
  const cards: Card[] = [];
  for (const w of known) {
    const decoy = Math.random() < PATROL.decoyShare ? decoyFor(w, pool) : undefined;
    cards.push({ kind: "known", wordId: w.id, truth: !decoy, meaningOf: decoy ? decoy.id : w.id });
  }
  for (const w of waiting) cards.push({ kind: "waiting", wordId: w.id, meaningOf: w.id });
  // A known card first, so the round starts with instant feedback
  const order = shuffle(cards);
  const firstKnown = order.findIndex((c) => c.kind === "known");
  if (firstKnown > 0) order.unshift(...order.splice(firstKnown, 1));

  const id = randomBytes(12).toString("hex");
  await storage.sqlRun("INSERT INTO patrol_rounds (id, user_id, cards, created_at) VALUES (?, ?, ?, ?)",
    [id, userId, JSON.stringify(order), new Date().toISOString()]);

  const emoji = await emojiResolver();
  const byId = new Map(pool.map((w) => [w.id, w]));
  for (const w of waiting) byId.set(w.id, w);
  return {
    roundId: id,
    topic: topic ?? null,
    votesCount: voter,
    waiting: waiting.length,
    cards: order.map((c) => {
      const w = byId.get(c.wordId)!, m = byId.get(c.meaningOf)!;
      // Same shape for every card: the player can't tell known from waiting before answering
      return {
        latinPamiri: w.latinPamiri, cyrillicPamiri: w.cyrillicPamiri,
        russian: m.russian, english: m.english, tajik: m.tajik, emoji: emoji(m),
      };
    }),
  };
}

async function loadRound(id: string, userId: string) {
  const rows = await storage.sqlAll("SELECT * FROM patrol_rounds WHERE id = ? AND user_id = ?", [id, userId]);
  const r = rows[0];
  if (!r) return undefined;
  const cards: Card[] = JSON.parse(r.cards);
  return { raw: r.cards as string, cards, mode: (r.mode || "cards") as Mode, finished: !!r.finished_at, old: Date.now() - Date.parse(r.created_at) > PATROL.roundTtlMs };
}

export async function answerCard(userId: string, roundId: string, index: number, answer: Answer, pick?: number) {
  const round = await loadRound(roundId, userId);
  if (!round || round.old) return { error: "Раунд закончился — начните новый", status: 404 };
  if (round.finished) return { error: "Раунд уже завершён", status: 409 };
  const card = round.cards[index];
  if (!card) return { error: "Нет такой карточки", status: 400 };
  if (card.answer) return { error: "Вы уже ответили на эту карточку", status: 409 };
  const climbStep = card.kind === "known" && card.options !== undefined;
  if (climbStep && answer !== "skip" && !(Number.isInteger(pick) && pick! >= 0 && pick! < card.options!.length)) {
    return { error: "Выберите камень", status: 400 };
  }
  card.answer = answer;
  if (card.kind === "known") {
    card.right = answer === "skip" ? null : climbStep ? pick === card.target : (answer === "yes") === card.truth;
  }
  // Only the first answer to a card counts, even when two requests race
  const saved = await storage.sqlRun("UPDATE patrol_rounds SET cards = ? WHERE id = ? AND cards = ? AND finished_at IS NULL",
    [JSON.stringify(round.cards), roundId, round.raw]);
  if (saved !== 1) return { error: "Попробуйте ещё раз", status: 409 };

  if (card.kind === "waiting") return { kind: "waiting" as const };
  const word = await storage.getWordById(card.wordId);
  return {
    kind: "known" as const,
    right: card.right ?? null,
    correctIndex: climbStep ? card.target : undefined,
    shownWasRight: !!card.truth,
    // What the word really means, so every known card teaches something
    meaning: word ? { russian: word.russian, english: word.english, tajik: word.tajik } : null,
  };
}

/** The votes count when the player recognised enough of the known words */
export function passes(answered: number, right: number) {
  return answered >= PATROL.passAnswered && right >= answered * PATROL.passShare - 1e-9;
}

export async function finishRound(userId: string, roundId: string, onApproved: (w: Word) => Promise<void>) {
  const round = await loadRound(roundId, userId);
  if (!round || round.old) return { error: "Раунд закончился — начните новый", status: 404 };
  const claimed = await storage.sqlRun("UPDATE patrol_rounds SET finished_at = ? WHERE id = ? AND finished_at IS NULL",
    [new Date().toISOString(), roundId]);
  if (claimed !== 1) return { error: "Раунд уже завершён", status: 409 };

  const known = round.cards.filter((c) => c.kind === "known" && c.answer && c.answer !== "skip");
  const knownRight = known.filter((c) => c.right === true).length;
  const knownTotal = round.cards.filter((c) => c.kind === "known").length;
  const waitingAnswered = round.cards.filter((c) => c.kind === "waiting" && (c.answer === "yes" || c.answer === "no"));
  const voter = await canVote(userId);
  const counted = voter && passes(known.length, knownRight);

  const decided: { word: string; decision: Decision; agreed: boolean }[] = [];
  let votesCounted = 0;
  if (counted) {
    for (const c of waitingAnswered) {
      const w = await storage.getWordById(c.wordId);
      if (!w || w.verified || w.addedByUserId === userId) continue;
      // A vote cast on the Слова page meanwhile stays as it is
      const mine = await storage.sqlAll("SELECT 1 AS x FROM word_votes WHERE word_id = ? AND user_id = ?", [w.id, userId]);
      if (mine.length) continue;
      const voteType = c.answer === "yes" ? "up" : "down";
      await storage.createVote({ wordId: w.id, userId, voteType });
      votesCounted++;
      const decision = await settleWord(w.id, onApproved);
      if (decision !== "pending") decided.push({ word: w.latinPamiri, decision, agreed: (decision === "approved") === (voteType === "up") });
    }
  }

  let xp = knownRight * PATROL.knownXp;
  const perfect = knownTotal >= PATROL.passAnswered && knownRight === knownTotal;
  if (perfect) xp += PATROL.perfectXp;
  await awardXp(userId, xp, "patrol", round.mode === "climb"
    ? `Восхождение Барсика: ${knownRight} из ${knownTotal} камней`
    : round.mode === "flight"
      ? `Полёт Барсика: ${knownRight} из ${knownTotal} ворот`
      : `Словарный патруль: ${knownRight} из ${knownTotal} знакомых слов`);
  if (known.length || waitingAnswered.length) await touchStreak(userId);
  await storage.sqlRun("UPDATE patrol_rounds SET known_answered = ?, known_right = ?, votes_counted = ? WHERE id = ?",
    [known.length, knownRight, votesCounted, roundId]);

  return {
    knownTotal, knownAnswered: known.length, knownRight, perfect, xp,
    waitingAnswered: waitingAnswered.length,
    votesCounted, counted, canVote: voter,
    decided,
    stats: await patrolStats(userId),
  };
}

export async function patrolStats(userId: string) {
  const rows = await storage.sqlAll(
    `SELECT COUNT(*) AS rounds, SUM(known_answered) AS answered, SUM(known_right) AS rightc, SUM(votes_counted) AS votes
     FROM patrol_rounds WHERE user_id = ? AND finished_at IS NOT NULL`, [userId]);
  const answered = num(rows[0]?.answered), right = num(rows[0]?.rightc);
  const best = await storage.sqlAll(
    "SELECT mode, MAX(known_right) AS best FROM patrol_rounds WHERE user_id = ? AND finished_at IS NOT NULL GROUP BY mode", [userId]);
  const bestOf = (m: Mode) => num(best.find((b: any) => b.mode === m)?.best);
  return {
    rounds: num(rows[0]?.rounds), votes: num(rows[0]?.votes), accuracy: answered ? right / answered : null,
    bestClimb: bestOf("climb"), bestFlight: bestOf("flight"),
  };
}

const isStartLimited = makeRateLimiter(40, 60 * 60_000);
const isAnswerLimited = makeRateLimiter(120, 60_000);

export function registerPatrolRoutes(app: Express, { requireAuth, onApproved }: { requireAuth: Mw; onApproved: (w: Word) => Promise<void> }) {
  app.get("/api/patrol/stats", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const topic = asTopic(req.query.topic);
      const waiting = await storage.sqlAll(
        `SELECT COUNT(*) AS c FROM words w WHERE ${WAITING_FOR}${topic ? " AND w.category = ?" : ""}`,
        topic ? [userId, userId, topic] : [userId, userId]);
      return res.json({ ...(await patrolStats(userId)), waitingForYou: num(waiting[0]?.c) });
    } catch (e) { return sendError(res, e, 500); }
  });

  app.post("/api/patrol/start", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      if (isStartLimited(userId)) return res.status(429).json({ error: "Отдохните немного и возвращайтесь в патруль" });
      // Forget this player's old unfinished rounds
      await storage.sqlRun("DELETE FROM patrol_rounds WHERE user_id = ? AND finished_at IS NULL AND created_at < ?",
        [userId, new Date(Date.now() - PATROL.roundTtlMs).toISOString()]);
      const mode: Mode = (STEP_MODES as readonly string[]).includes(req.body?.mode) ? req.body.mode : "cards";
      const round = await startRound(userId, asTopic(req.body?.topic), mode);
      if (("cards" in round ? round.cards : round.steps).length === 0) return res.status(503).json({ error: "Пока нет слов для патруля" });
      return res.json(round);
    } catch (e) { return sendError(res, e, 500); }
  });

  app.post("/api/patrol/:roundId/answer", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      if (isAnswerLimited(userId)) return res.status(429).json({ error: "Слишком быстро — помедленнее" });
      const answer = req.body?.answer;
      if (answer !== "yes" && answer !== "no" && answer !== "skip") return res.status(400).json({ error: "Ответ: yes, no или skip" });
      const pick = req.body?.pick === undefined ? undefined : Number(req.body.pick);
      const r = await answerCard(userId, String(req.params.roundId), Number(req.body?.index), answer, pick);
      if ("error" in r) return res.status(r.status!).json({ error: r.error });
      return res.json(r);
    } catch (e) { return sendError(res, e, 400); }
  });

  app.post("/api/patrol/:roundId/finish", requireAuth, async (req, res) => {
    try {
      const r = await finishRound(req.session.userId!, String(req.params.roundId), onApproved);
      if ("error" in r) return res.status(r.status!).json({ error: r.error });
      const user = await storage.getUser(req.session.userId!);
      return res.json({ ...r, user: user ? safeUser(user) : null });
    } catch (e) { return sendError(res, e, 400); }
  });
}
