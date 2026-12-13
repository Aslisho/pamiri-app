import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Volume2, VolumeX } from "lucide-react";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { GameHeader } from "@/components/GameHeader";
import { GameResult } from "@/components/GameResult";
import { ROUND_SECONDS, shuffle, meaningOf, wordsLabel, useGameWords, useBest, shareResult, gameLink } from "@/lib/word-games";
import type { Word } from "@shared/schema";

/**
 * "Змейка" (Word snake): the classic snake game with Shugni letters.
 * The top shows a meaning and its Shugni word as empty tiles. Letters lie on
 * the board: steer the snake to eat the word's letters in order. A whole word
 * scores 1. Wrong letter or biting your own tail: −3 seconds. The edges wrap
 * around, so there is no wall to crash into. 60 seconds, like the other games.
 * Every letter on the board comes from real dictionary words.
 */

const COLS = 11;
const ROWS = 13;
const WRONG_PENALTY = 3;
const DECOYS = 3;
const START_STEP_MS = 260;
const MIN_STEP_MS = 140;
const MUTE_KEY = "deve-game-muted";

type Dir = { x: number; y: number };
type Cell = { x: number; y: number };
interface Food extends Cell { letter: string; good: boolean }
interface Spark { x: number; y: number; vx: number; vy: number; life: number; color: string }

const UP: Dir = { x: 0, y: -1 }, DOWN: Dir = { x: 0, y: 1 }, LEFT: Dir = { x: -1, y: 0 }, RIGHT: Dir = { x: 1, y: 0 };

const LETTER_RE = new RegExp("\\p{L}\\p{M}*", "gu");
const NOT_LETTER_RE = new RegExp("[^\\p{L}\\p{M}]", "gu");

/** Letters as people see them: a base letter with its accents (x̌, ā, ϑ …), lower case */
export function lettersOf(word: string): string[] {
  return (word.normalize("NFC").toLowerCase().match(LETTER_RE) || []);
}

/** Words that work in the snake: Latin-script Shugni letters only, 2 to 7 letters */
function snakeWords(pool: Word[]) {
  return pool.filter((w) => {
    const latin = (w.latinPamiri || "").trim();
    if (/[Ѐ-ӿ0-9]/.test(latin)) return false; // a Cyrillic letter typed into the Latin field
    const ls = lettersOf(latin);
    return ls.length >= 2 && ls.length <= 7 && ls.join("") === latin.normalize("NFC").toLowerCase().replace(NOT_LETTER_RE, "");
  });
}

// ── A tiny synth for game sounds ──
class Sfx {
  ctx: AudioContext | null = null;
  muted = false;
  private tone(f: number, dur: number, type: OscillatorType, vol: number, to?: number, delay = 0) {
    if (this.muted) return;
    try {
      if (!this.ctx) this.ctx = new ((window as any).AudioContext || (window as any).webkitAudioContext)();
      const c = this.ctx!;
      if (c.state === "suspended") c.resume().catch(() => {});
      const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch { /* no audio on this device */ }
  }
  eat(n: number) { this.tone(520 + n * 60, 0.09, "triangle", 0.09); }
  word() { [659, 784, 988, 1319].forEach((f, i) => this.tone(f, 0.16, "sine", 0.09, undefined, i * 0.08)); }
  wrong() { this.tone(200, 0.25, "sawtooth", 0.06, 100); }
  bite() { this.tone(140, 0.3, "square", 0.06, 60); }
}

type Phase = "ready" | "playing" | "over";

export default function SnakePage() {
  const { isLoggedIn } = useUser();
  const { lang, l } = useLanguage();
  const { toast } = useToast();
  const { pool, isError, refetch } = useGameWords(10);
  const { best, record } = useBest("deve-snake-best");

  const [phase, setPhase] = useState<Phase>("ready");
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(ROUND_SECONDS);
  const [target, setTarget] = useState<Word | null>(null);
  const [letters, setLetters] = useState<string[]>([]);
  const [done, setDone] = useState(0);
  const [found, setFound] = useState<Word[]>([]);
  const [missed, setMissed] = useState<Word[]>([]);
  const [flash, setFlash] = useState<{ text: string; good: boolean; key: number } | null>(null);
  const [newBest, setNewBest] = useState(false);
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; } });

  const canvas = useRef<HTMLCanvasElement>(null);
  const s = useRef({
    snake: [] as Cell[], dir: RIGHT, queue: [] as Dir[], grow: 0,
    food: [] as Food[], sparks: [] as Spark[],
    words: [] as Word[], deck: [] as Word[], target: null as Word | null, letters: [] as string[], done: 0,
    mistakes: false, score: 0, endAt: 0, last: 0, acc: 0, step: START_STEP_MS, raf: 0,
    shake: 0, hurt: 0, time: 0, sfx: new Sfx(),
  }).current;

  useEffect(() => { s.sfx.muted = muted; }, [muted, s]);
  // For the automatic browser test only
  useEffect(() => { try { if (localStorage.getItem("deve-test-hooks") === "1") (window as any).__snake = s; } catch { /* storage off */ } }, [s]);

  const free = (avoidNearHead: boolean): Cell => {
    const head = s.snake[0];
    for (let tries = 0; tries < 400; tries++) {
      const c = { x: Math.floor(Math.random() * COLS), y: Math.floor(Math.random() * ROWS) };
      if (s.snake.some((p) => p.x === c.x && p.y === c.y)) continue;
      if (s.food.some((f) => f.x === c.x && f.y === c.y)) continue;
      if (avoidNearHead && head && Math.abs(c.x - head.x) + Math.abs(c.y - head.y) < 3) continue;
      return c;
    }
    return { x: 0, y: 0 };
  };

  /** The next letter of the word, and a few other real Shugni letters */
  const layFood = () => {
    s.food = [];
    const need = s.letters[s.done];
    if (!need) return;
    s.food.push({ ...free(true), letter: need, good: true });
    const others = Array.from(new Set(s.words.flatMap((w) => lettersOf(w.latinPamiri)).filter((x) => x !== need)));
    for (const letter of shuffle(others).slice(0, DECOYS)) s.food.push({ ...free(true), letter, good: false });
  };

  const nextWord = () => {
    if (!s.deck.length) s.deck = shuffle(s.words);
    s.target = s.deck.pop()!;
    s.letters = lettersOf(s.target.latinPamiri);
    s.done = 0; s.mistakes = false;
    setTarget(s.target); setLetters(s.letters); setDone(0);
    layFood();
  };

  const burst = (c: Cell, color: string, n = 14) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 4;
      s.sparks.push({ x: c.x + 0.5, y: c.y + 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.6 + Math.random() * 0.3, color });
    }
  };

  const say = (text: string, good: boolean) => setFlash({ text, good, key: performance.now() });

  const penalty = (why: string) => {
    s.endAt -= WRONG_PENALTY * 1000;
    s.shake = 10; s.hurt = 0.5;
    say(`${why} −${WRONG_PENALTY} ${l("с", "s")}`, false);
    if (navigator.vibrate) navigator.vibrate(60);
    if (s.target && !s.mistakes) { s.mistakes = true; const w = s.target; setMissed((m) => [...m, w]); }
  };

  const move = () => {
    // Turn (never straight back into yourself)
    while (s.queue.length) {
      const d = s.queue.shift()!;
      if (d.x !== -s.dir.x || d.y !== -s.dir.y) { if (d.x !== s.dir.x || d.y !== s.dir.y) { s.dir = d; break; } }
    }
    const head = s.snake[0];
    const next = { x: (head.x + s.dir.x + COLS) % COLS, y: (head.y + s.dir.y + ROWS) % ROWS };

    // Biting your own tail: −3 seconds and the snake gets short again
    if (s.snake.slice(0, -1).some((p) => p.x === next.x && p.y === next.y)) {
      s.sfx.bite(); burst(next, "#f87171", 18);
      s.snake = s.snake.slice(0, 3);
      penalty(l("Ой, хвост!", "Ouch, your tail!"));
      return;
    }
    s.snake.unshift(next);
    const food = s.food.find((f) => f.x === next.x && f.y === next.y);
    if (food) {
      if (food.good) {
        s.grow += 1;
        s.done += 1; setDone(s.done);
        s.sfx.eat(s.done); burst(next, "#fbbf24");
        if (s.done >= s.letters.length) {
          // The whole word
          s.score += 1; setScore(s.score);
          const w = s.target!;
          if (!s.mistakes) setFound((f) => [...f, w]);
          s.sfx.word(); burst(next, "#86efac", 30);
          say(`✓ ${w.latinPamiri} · ${meaningOf(w, lang)}`, true);
          s.step = Math.max(MIN_STEP_MS, s.step - 10);
          nextWord();
        } else {
          layFood();
        }
      } else {
        s.sfx.wrong(); burst(next, "#f87171");
        s.food = s.food.filter((f) => f !== food);
        if (s.snake.length > 3) s.snake.pop();
        penalty(l(`Не «${food.letter}»`, `Not “${food.letter}”`));
      }
    }
    if (s.grow > 0) s.grow -= 1; else s.snake.pop();
  };

  const draw = () => {
    const cv = canvas.current; if (!cv) return;
    const c = cv.getContext("2d")!;
    const W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const size = Math.min(W / COLS, H / ROWS);
    const ox = (W - size * COLS) / 2, oy = (H - size * ROWS) / 2;
    c.save();
    if (s.shake > 0) c.translate((Math.random() - 0.5) * s.shake, (Math.random() - 0.5) * s.shake);
    // Board: a soft meadow checkerboard
    c.clearRect(-20, -20, W + 40, H + 40);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      c.fillStyle = (x + y) % 2 ? "rgba(74,222,128,.10)" : "rgba(74,222,128,.17)";
      c.fillRect(ox + x * size, oy + y * size, size, size);
    }
    if (s.hurt > 0) { c.fillStyle = `rgba(239,68,68,${s.hurt * 0.35})`; c.fillRect(ox, oy, size * COLS, size * ROWS); }

    // Letters: round apricots with a letter
    c.textAlign = "center"; c.textBaseline = "middle";
    s.food.forEach((f, i) => {
      const cx = ox + (f.x + 0.5) * size, cy = oy + (f.y + 0.5) * size + Math.sin(s.time * 4 + i) * size * 0.04;
      const r = size * 0.44;
      const g = c.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
      g.addColorStop(0, "#fff7ed"); g.addColorStop(1, "#fb923c");
      c.fillStyle = g; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#4d7c0f"; c.beginPath(); c.ellipse(cx + r * 0.45, cy - r * 0.95, r * 0.35, r * 0.15, -0.6, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#431407"; c.font = `900 ${Math.round(size * 0.52)}px system-ui, sans-serif`;
      c.fillText(f.letter, cx, cy + size * 0.03);
    });

    // The snake: tail to head, getting wider towards the head
    const n = s.snake.length;
    for (let i = n - 1; i >= 0; i--) {
      const p = s.snake[i];
      const cx = ox + (p.x + 0.5) * size, cy = oy + (p.y + 0.5) * size;
      const t = i / Math.max(1, n - 1);
      c.fillStyle = i === 0 ? "#f97316" : i % 2 ? `hsl(${28 + t * 12}, 92%, ${55 + t * 8}%)` : `hsl(${8 + t * 20}, 80%, ${50 + t * 8}%)`;
      const r = size * (0.46 - t * 0.12);
      c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
      // Pamiri pattern dots on the back
      if (i > 0 && i % 3 === 0) { c.fillStyle = "rgba(255,247,237,.85)"; c.beginPath(); c.arc(cx, cy, r * 0.28, 0, Math.PI * 2); c.fill(); }
    }
    if (n) {
      const h = s.snake[0], cx = ox + (h.x + 0.5) * size, cy = oy + (h.y + 0.5) * size;
      const ex = s.dir.y !== 0 ? size * 0.18 : 0, ey = s.dir.x !== 0 ? size * 0.18 : 0;
      const fx = s.dir.x * size * 0.14, fy = s.dir.y * size * 0.14;
      for (const k of [-1, 1]) {
        c.fillStyle = "#fff"; c.beginPath(); c.arc(cx + fx + ex * k, cy + fy + ey * k, size * 0.13, 0, Math.PI * 2); c.fill();
        c.fillStyle = "#1e293b"; c.beginPath(); c.arc(cx + fx * 1.4 + ex * k, cy + fy * 1.4 + ey * k, size * 0.065, 0, Math.PI * 2); c.fill();
      }
      // Tongue flicks
      if (Math.sin(s.time * 9) > 0.4) {
        c.strokeStyle = "#e11d48"; c.lineWidth = Math.max(1.5, size * 0.06);
        c.beginPath(); c.moveTo(cx + s.dir.x * size * 0.45, cy + s.dir.y * size * 0.45); c.lineTo(cx + s.dir.x * size * 0.7, cy + s.dir.y * size * 0.7); c.stroke();
      }
    }
    // Sparks
    for (const p of s.sparks) {
      c.globalAlpha = Math.max(0, p.life); c.fillStyle = p.color;
      c.fillRect(ox + p.x * size - 2, oy + p.y * size - 2, 4, 4);
    }
    c.globalAlpha = 1;
    c.restore();
  };

  const tick = useCallback((now: number) => {
    const dt = Math.min(0.05, (now - (s.last || now)) / 1000);
    s.last = now; s.time += dt;
    s.acc += dt * 1000;
    while (s.acc >= s.step) { s.acc -= s.step; move(); }
    s.sparks = s.sparks.filter((p) => (p.life -= dt) > 0);
    for (const p of s.sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 6 * dt; }
    s.shake = Math.max(0, s.shake - dt * 40); s.hurt = Math.max(0, s.hurt - dt);
    draw();
    const left = Math.max(0, (s.endAt - now) / 1000);
    setTimeLeft(left);
    if (left <= 0) {
      if (s.target && s.done > 0 && !s.mistakes) { const w = s.target; setMissed((m) => [...m, w]); }
      setNewBest(record(s.score));
      setPhase("over");
      return;
    }
    s.raf = requestAnimationFrame(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, record]);

  const start = () => {
    const words = snakeWords(pool);
    if (!words.length) return;
    cancelAnimationFrame(s.raf);
    const now = performance.now();
    const mid = { x: Math.floor(COLS / 2), y: Math.floor(ROWS / 2) };
    Object.assign(s, {
      snake: [mid, { x: mid.x - 1, y: mid.y }, { x: mid.x - 2, y: mid.y }], dir: RIGHT, queue: [], grow: 0,
      food: [], sparks: [], words, deck: shuffle(words), score: 0, endAt: now + ROUND_SECONDS * 1000,
      last: now, acc: 0, step: START_STEP_MS, shake: 0, hurt: 0,
    });
    setScore(0); setFound([]); setMissed([]); setNewBest(false); setFlash(null); setTimeLeft(ROUND_SECONDS);
    setPhase("playing");
    nextWord();
    s.raf = requestAnimationFrame(tick);
  };

  useEffect(() => () => cancelAnimationFrame(s.raf), [s]);

  const turn = (d: Dir) => { if (s.queue.length < 3) s.queue.push(d); };

  // Keyboard: arrows or WASD
  useEffect(() => {
    if (phase !== "playing") return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const d = k === "arrowup" || k === "w" ? UP : k === "arrowdown" || k === "s" ? DOWN : k === "arrowleft" || k === "a" ? LEFT : k === "arrowright" || k === "d" ? RIGHT : null;
      if (d) { e.preventDefault(); turn(d); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Swipe on the board
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onDown = (e: React.PointerEvent) => { swipe.current = { x: e.clientX, y: e.clientY }; };
  const onMove = (e: React.PointerEvent) => {
    if (!swipe.current) return;
    const dx = e.clientX - swipe.current.x, dy = e.clientY - swipe.current.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
    turn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? RIGHT : LEFT) : (dy > 0 ? DOWN : UP));
    swipe.current = { x: e.clientX, y: e.clientY };
  };

  const share = () =>
    shareResult(
      l(
        `Deve · Змейка 🐍\nМоя змейка собрала ${score} ${wordsLabel(score)} на шугнанском за ${ROUND_SECONDS} секунд.\nСможешь больше? ${gameLink("/snake")}`,
        `Deve · Word Snake 🐍\nMy snake spelled ${score} Shugni ${wordsLabel(score, "en")} in ${ROUND_SECONDS} seconds.\nCan you beat it? ${gameLink("/snake")}`,
      ),
      toast,
    );

  const toggleMute = () => {
    const m = !muted; setMuted(m);
    try { localStorage.setItem(MUTE_KEY, m ? "1" : "0"); } catch { /* storage off */ }
  };

  const pad = (d: Dir, icon: React.ReactNode, label: string, id: string) => (
    <button
      type="button"
      className="btn-3d btn-snow h-12 flex items-center justify-center"
      onPointerDown={(e) => { e.preventDefault(); turn(d); }}
      aria-label={label}
      data-testid={`snake-${id}`}
    >
      {icon}
    </button>
  );

  return (
    <div className={`${isLoggedIn ? "pt-16 pb-24" : "pt-4 pb-6"} px-4 max-w-lg mx-auto flex flex-col min-h-[100dvh]`} data-testid="page-snake">
      <GameHeader playing={phase === "playing"} score={score} timeLeft={timeLeft} isLoggedIn={isLoggedIn} testid="snake" icon="🐍" />

      {phase === "ready" && (
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 py-6">
          <div className="text-[64px] leading-none game-bob" aria-hidden="true">🐍</div>
          <h1 className="font-display font-black text-[32px] leading-tight">{l("Змейка", "Word Snake")}</h1>
          <p className="text-muted-foreground max-w-xs">
            {l(
              "Наверху — значение и шугнанское слово. Веди змейку и собирай буквы этого слова по порядку. Собрал слово — +1!",
              "The top shows a meaning and its Shugni word. Steer the snake to eat the word's letters in order. A whole word is +1!",
            )}
          </p>
          <ul className="text-sm text-muted-foreground space-y-1">
            <li>👆 {l("Смахни или жми стрелки", "Swipe or press the arrows")}</li>
            <li>⏱ {ROUND_SECONDS} {l("секунд", "seconds")}</li>
            <li>❌ {l("Не та буква или свой хвост", "Wrong letter or your own tail")}: −{WRONG_PENALTY} {l("секунды", "seconds")}</li>
            <li>🌀 {l("Края поля соединены — через стену можно проползти", "The edges wrap around: crawl through a wall")}</li>
          </ul>
          {best > 0 && <p className="mono-label">{l("Рекорд", "Best")}: {best}</p>}
          {isError ? (
            <button className="btn-3d btn-snow px-6 h-12 mt-2 font-bold" onClick={() => refetch()}>{l("Загрузить слова ещё раз", "Load the words again")}</button>
          ) : (
            <button
              className="btn-3d btn-apricot w-full max-w-xs h-14 mt-2 font-display font-black text-lg"
              onClick={start}
              disabled={!pool.length}
              data-testid="button-snake-start"
            >
              {pool.length ? l("Начать", "Start") : l("Загрузка…", "Loading…")}
            </button>
          )}
        </div>
      )}

      {phase === "playing" && (
        <>
          {/* The word to spell */}
          <div className="tile mt-3 px-3 py-2.5" data-testid="snake-target">
            <div className="flex items-center gap-2">
              <span className="text-[28px] leading-none shrink-0" aria-hidden="true">{(target as any)?.emoji || "🎯"}</span>
              <p className="font-display font-black text-lg text-flame truncate flex-1" data-testid="text-snake-meaning">{target ? meaningOf(target, lang) : ""}</p>
              <button className="text-muted-foreground p-1" onClick={toggleMute} aria-label={muted ? l("Включить звук", "Sound on") : l("Выключить звук", "Sound off")}>
                {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 mt-1.5" data-testid="snake-letters">
              {letters.map((ch, i) => (
                <span
                  key={i}
                  className={`w-9 h-10 rounded-xl flex items-center justify-center font-display font-black text-xl word-text border-2 ${
                    i < done ? "bg-emerald-500 text-white border-emerald-500" : i === done ? "border-primary text-primary animate-pulse" : "border-border text-muted-foreground"
                  }`}
                >
                  {ch}
                </span>
              ))}
            </div>
          </div>

          <div className="relative mt-3">
            <canvas
              ref={canvas}
              style={{ width: "min(100%, calc((100dvh - 440px) * 11 / 13))", minWidth: 240 }}
              className="block mx-auto aspect-[11/13] rounded-3xl border border-border bg-emerald-950/30 touch-none select-none"
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={() => { swipe.current = null; }}
              onPointerCancel={() => { swipe.current = null; }}
              data-testid="snake-board"
            />
            {flash && (
              <span
                key={flash.key}
                className={`game-flash absolute left-1/2 top-4 font-display font-black text-xl pointer-events-none whitespace-nowrap ${flash.good ? "text-flame glow-text" : "text-red-400"}`}
              >
                {flash.text}
              </span>
            )}
          </div>

          {/* Arrows for small hands */}
          <div className="grid grid-cols-3 gap-2 mt-3 max-w-[210px] mx-auto w-full">
            <span />{pad(UP, <ChevronUp size={26} />, l("Вверх", "Up"), "up")}<span />
            {pad(LEFT, <ChevronLeft size={26} />, l("Влево", "Left"), "left")}
            {pad(DOWN, <ChevronDown size={26} />, l("Вниз", "Down"), "down")}
            {pad(RIGHT, <ChevronRight size={26} />, l("Вправо", "Right"), "right")}
          </div>
        </>
      )}

      {phase === "over" && (
        <GameResult
          score={score} best={best} newBest={newBest} found={found} missed={missed} missedTitle={l("Повторить", "To practise")}
          lang={lang} isLoggedIn={isLoggedIn} onShare={share} onAgain={start} testid="snake"
        />
      )}
    </div>
  );
}
