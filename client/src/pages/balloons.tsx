import { useCallback, useEffect, useRef, useState } from "react";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { GameHeader } from "@/components/GameHeader";
import { GameResult } from "@/components/GameResult";
import { ROUND_SECONDS, shuffle, meaningOf, wordsLabel, useGameWords, useBest, shareResult, gameLink } from "@/lib/word-games";
import type { Word } from "@shared/schema";

/**
 * "Шарики": balloons with Shugni words float up. The meaning of one of them
 * is shown at the bottom; pop that balloon. As many as you can in 60 seconds.
 */

const WRONG_PENALTY = 3;
const MAX_ON_SCREEN = 6;

const COLORS = [
  ["#fb923c", "#ea580c"],
  ["#a78bfa", "#7c3aed"],
  ["#fbbf24", "#d97706"],
  ["#f472b6", "#db2777"],
  ["#60a5fa", "#2563eb"],
  ["#34d399", "#059669"],
];

interface Balloon {
  id: number;
  word: Word;
  x: number; // left edge, % of the field width
  y: number; // px above the bottom of the field
  speed: number; // px per second
  color: number;
  sway: number;
  poppedAt: number | null;
  wrongAt: number | null;
}

type Phase = "ready" | "playing" | "over";

export default function BalloonsPage() {
  const { isLoggedIn } = useUser();
  const { lang, l } = useLanguage();
  const { toast } = useToast();
  const { pool, isError, refetch } = useGameWords(10);
  const { best, record } = useBest("deve-balloons-best");

  const [phase, setPhase] = useState<Phase>("ready");
  const [balloons, setBalloons] = useState<Balloon[]>([]);
  const [target, setTarget] = useState<Word | null>(null);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [timeLeft, setTimeLeft] = useState(ROUND_SECONDS);
  const [found, setFound] = useState<Word[]>([]);
  const [missed, setMissed] = useState<Word[]>([]);
  const [flash, setFlash] = useState<{ text: string; good: boolean; key: number } | null>(null);
  const [newBest, setNewBest] = useState(false);

  const field = useRef<HTMLDivElement>(null);
  const s = useRef({
    balloons: [] as Balloon[],
    target: null as Word | null,
    nextId: 1,
    lastSpawn: 0,
    endAt: 0,
    last: 0,
    elapsed: 0,
    deck: [] as Word[],
    raf: 0,
    score: 0,
    combo: 0,
  }).current;

  const nextWord = useCallback((exclude: Set<number>) => {
    for (let tries = 0; tries < 2; tries++) {
      if (!s.deck.length) s.deck = shuffle(pool);
      const i = s.deck.findIndex((w) => !exclude.has(w.id));
      if (i >= 0) return s.deck.splice(i, 1)[0];
      s.deck = [];
    }
    return pool[Math.floor(Math.random() * pool.length)];
  }, [pool, s]);

  const pickTarget = useCallback(() => {
    const live = s.balloons.filter((b) => !b.poppedAt);
    const height = field.current?.clientHeight || 500;
    // Usually aim at a balloon already low in the air, so there is time to find it
    const candidates = live.filter((b) => b.y < height * 0.55 && b.word.id !== s.target?.id);
    const pick = candidates.length && Math.random() < 0.7 ? candidates[Math.floor(Math.random() * candidates.length)].word : null;
    s.target = pick || nextWord(new Set(live.map((b) => b.word.id)));
    setTarget(s.target);
  }, [nextWord, s]);

  const spawn = useCallback((now: number, forceWord?: Word) => {
    const live = s.balloons.filter((b) => !b.poppedAt);
    const word = forceWord || nextWord(new Set(live.map((b) => b.word.id)));
    // A lane away from the newest balloons, so they don't overlap
    const lanes = [2, 21, 40, 59, 78];
    const recent = live.slice(-3).map((b) => b.x);
    const free = lanes.filter((l) => recent.every((x) => Math.abs(x - l) > 12));
    const from = free.length ? free : lanes;
    const level = Math.min(1, s.elapsed / ROUND_SECONDS);
    s.balloons.push({
      id: s.nextId++,
      word,
      x: from[Math.floor(Math.random() * from.length)],
      y: -120,
      speed: 50 + level * 55 + Math.random() * 18,
      color: Math.floor(Math.random() * COLORS.length),
      sway: Math.random() * Math.PI * 2,
      poppedAt: null,
      wrongAt: null,
    });
    s.lastSpawn = now;
  }, [nextWord, s]);

  const tick = useCallback((now: number) => {
    const dt = Math.min(0.05, (now - (s.last || now)) / 1000);
    s.last = now;
    s.elapsed += dt;
    const height = field.current?.clientHeight || 520;

    // Float up; drop balloons that flew away or finished popping
    let targetEscaped = false;
    s.balloons = s.balloons.filter((b) => {
      if (b.poppedAt) return now - b.poppedAt < 320;
      b.y += b.speed * dt;
      if (b.y > height + 10) {
        if (s.target && b.word.id === s.target.id) targetEscaped = true;
        return false;
      }
      return true;
    });

    const live = s.balloons.filter((b) => !b.poppedAt);
    const level = Math.min(1, s.elapsed / ROUND_SECONDS);
    const gap = 1050 - level * 450;
    const targetInAir = !!s.target && live.some((b) => b.word.id === s.target!.id);

    if (targetEscaped) {
      const lost = s.target;
      if (lost) setMissed((m) => [...m, lost]);
      s.combo = 0;
      setCombo(0);
      pickTarget();
    } else if (s.target && !targetInAir && now - s.lastSpawn > 300) {
      spawn(now, s.target);
    } else if (now - s.lastSpawn > gap && live.length < MAX_ON_SCREEN) {
      spawn(now);
    }

    const left = Math.max(0, (s.endAt - now) / 1000);
    setTimeLeft(left);
    setBalloons([...s.balloons]);
    if (left <= 0) {
      setNewBest(record(s.score));
      setPhase("over");
      return;
    }
    s.raf = requestAnimationFrame(tick);
  }, [s, spawn, pickTarget, record]);

  const start = () => {
    if (!pool.length) return;
    cancelAnimationFrame(s.raf);
    const now = performance.now();
    Object.assign(s, { balloons: [], target: null, deck: shuffle(pool), elapsed: 0, last: now, lastSpawn: 0, endAt: now + ROUND_SECONDS * 1000, score: 0, combo: 0 });
    setScore(0);
    setCombo(0);
    setFound([]);
    setMissed([]);
    setNewBest(false);
    setFlash(null);
    setTimeLeft(ROUND_SECONDS);
    setPhase("playing");
    // Three balloons already on the way up, one of them the answer
    spawn(now);
    s.balloons[0].y = 60;
    spawn(now);
    s.balloons[1].y = -20;
    spawn(now);
    s.balloons[2].y = -100;
    s.target = s.balloons[Math.floor(Math.random() * 2)].word;
    setTarget(s.target);
    s.raf = requestAnimationFrame(tick);
  };

  useEffect(() => () => cancelAnimationFrame(s.raf), [s]);

  const tap = (b: Balloon) => {
    if (phase !== "playing" || !s.target) return;
    const real = s.balloons.find((x) => x.id === b.id);
    if (!real || real.poppedAt) return;
    const now = performance.now();
    if (real.word.id === s.target.id) {
      real.poppedAt = now;
      const got = s.target;
      s.score += 1;
      s.combo += 1;
      setScore(s.score);
      setCombo(s.combo);
      setFound((f) => [...f, got]);
      // Every 5 in a row gives 2 more seconds
      if (s.combo % 5 === 0) {
        s.endAt += 2000;
        setFlash({ text: l(`🔥 ${s.combo} подряд · +2 с`, `🔥 ${s.combo} in a row · +2 s`), good: true, key: now });
      } else {
        setFlash({ text: "+1", good: true, key: now });
      }
      pickTarget();
    } else {
      real.wrongAt = now;
      s.endAt -= WRONG_PENALTY * 1000;
      s.combo = 0;
      setCombo(0);
      setFlash({ text: `−${WRONG_PENALTY} ${l("с", "s")}`, good: false, key: now });
      if (navigator.vibrate) navigator.vibrate(60);
    }
    setBalloons([...s.balloons]);
  };

  const share = () =>
    shareResult(
      l(
        `Deve · Шарики 🎈\nЯ лопнул(а) ${score} ${wordsLabel(score)} на шугнанском за ${ROUND_SECONDS} секунд.\nСможешь больше? ${gameLink("/balloons")}`,
        `Deve · Balloons 🎈\nI popped ${score} Shugni ${wordsLabel(score, "en")} in ${ROUND_SECONDS} seconds.\nCan you beat it? ${gameLink("/balloons")}`,
      ),
      toast,
    );

  const now = performance.now();

  return (
    <div className={`${isLoggedIn ? "pt-16 pb-24" : "pt-4 pb-6"} px-4 max-w-lg mx-auto flex flex-col min-h-[100dvh]`} data-testid="page-balloons">
      <GameHeader playing={phase === "playing"} score={score} timeLeft={timeLeft} isLoggedIn={isLoggedIn} testid="balloons" icon="🎈" />

      {phase === "ready" && (
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 py-6">
          <div className="flex gap-2 text-[56px] leading-none" aria-hidden="true">
            <span className="game-bob">🎈</span>
            <span className="game-bob" style={{ animationDelay: ".5s" }}>🎈</span>
            <span className="game-bob" style={{ animationDelay: "1s" }}>🎈</span>
          </div>
          <h1 className="font-display font-black text-[32px] leading-tight">{l("Шарики", "Balloons")}</h1>
          <p className="text-muted-foreground max-w-xs">
            {l(
              "Шарики со словами летят вверх. Внизу написано значение: лопни шарик с этим шугнанским словом, пока он не улетел.",
              "Balloons with words float up. The meaning is at the bottom: pop the balloon with that Shugni word before it flies away.",
            )}
          </p>
          <ul className="text-sm text-muted-foreground space-y-1">
            <li>⏱ {ROUND_SECONDS} {l("секунд", "seconds")}</li>
            <li>❌ {l("Не тот шарик", "Wrong balloon")}: −{WRONG_PENALTY} {l("секунды", "seconds")}</li>
            <li>🔥 {l("5 подряд: +2 секунды", "5 in a row: +2 seconds")}</li>
          </ul>
          {best > 0 && <p className="mono-label">{l("Рекорд", "Best")}: {best}</p>}
          {isError ? (
            <button className="btn-3d btn-snow px-6 h-12 mt-2 font-bold" onClick={() => refetch()}>{l("Загрузить слова ещё раз", "Load the words again")}</button>
          ) : (
            <button
              className="btn-3d btn-apricot w-full max-w-xs h-14 mt-2 font-display font-black text-lg"
              onClick={start}
              disabled={!pool.length}
              data-testid="button-balloons-start"
            >
              {pool.length ? l("Начать", "Start") : l("Загрузка…", "Loading…")}
            </button>
          )}
        </div>
      )}

      {phase === "playing" && (
        <>
          <div
            ref={field}
            className="relative flex-1 min-h-[50vh] mt-3 rounded-3xl border border-border overflow-hidden bg-gradient-to-b from-violet-950/40 to-transparent touch-none select-none"
            data-testid="balloons-field"
          >
            {balloons.map((b) => {
              const [c1, c2] = COLORS[b.color];
              const popping = b.poppedAt !== null;
              const wrong = b.wrongAt !== null && now - b.wrongAt < 400;
              const swayX = Math.sin(b.y / 60 + b.sway) * 6;
              return (
                <button
                  key={b.id}
                  type="button"
                  onPointerDown={(e) => { e.preventDefault(); tap(b); }}
                  className="absolute flex flex-col items-center"
                  style={{
                    left: `${b.x}%`,
                    bottom: b.y,
                    width: "20%",
                    transform: `translateX(${swayX}px) scale(${popping ? 1.6 : 1})`,
                    opacity: popping ? 0 : 1,
                    transition: popping ? "transform .3s ease-out, opacity .3s ease-out" : undefined,
                  }}
                  aria-label={b.word.latinPamiri}
                  data-testid={`balloon-${b.word.id}`}
                >
                  <span
                    className={`relative w-full aspect-[4/5] rounded-[50%] flex items-center justify-center px-1 word-text text-[15px] leading-tight text-white break-all ${wrong ? "game-shake" : ""}`}
                    style={{
                      background: wrong
                        ? "radial-gradient(circle at 35% 30%, #fca5a5, #dc2626)"
                        : `radial-gradient(circle at 35% 30%, ${c1}, ${c2})`,
                      boxShadow: `0 0 18px ${c1}55, inset -6px -8px 14px rgba(0,0,0,.18)`,
                      textShadow: "0 1px 2px rgba(0,0,0,.4)",
                    }}
                  >
                    <span className="absolute left-[24%] top-[14%] w-[18%] h-[12%] rounded-full bg-white/45" aria-hidden="true" />
                    {b.word.latinPamiri}
                  </span>
                  <span className="w-0 h-0 border-x-[5px] border-x-transparent border-b-[7px] -mt-[2px]" style={{ borderBottomColor: c2 }} aria-hidden="true" />
                  <svg width="12" height="26" viewBox="0 0 12 26" aria-hidden="true">
                    <path d="M6 0 C 1 8, 11 14, 6 26" stroke="rgba(220,210,255,.45)" strokeWidth="1.5" fill="none" />
                  </svg>
                </button>
              );
            })}
            {flash && (
              <span
                key={flash.key}
                className={`game-flash absolute left-1/2 top-5 font-display font-black text-2xl pointer-events-none whitespace-nowrap ${flash.good ? "text-flame glow-text" : "text-red-400"}`}
              >
                {flash.text}
              </span>
            )}
          </div>

          {/* The meaning to find */}
          <div className="tile mt-3 px-4 py-3 flex items-center gap-3" data-testid="balloons-target">
            <span className="text-[34px] leading-none shrink-0" aria-hidden="true">{target?.emoji || "🎯"}</span>
            <div className="min-w-0">
              <p className="mono-label">{l("Лопни слово, которое значит", "Pop the word that means")}</p>
              <p className="font-display font-black text-xl text-flame break-words" data-testid="text-balloons-meaning">
                {target ? meaningOf(target, lang) : ""}
              </p>
            </div>
            {combo >= 2 && <span className="ml-auto font-display font-black text-primary shrink-0">🔥{combo}</span>}
          </div>
        </>
      )}

      {phase === "over" && (
        <GameResult
          score={score} best={best} newBest={newBest} found={found} missed={missed} missedTitle={l("Улетели", "Flew away")}
          lang={lang} isLoggedIn={isLoggedIn} onShare={share} onAgain={start} testid="balloons"
        />
      )}
    </div>
  );
}
