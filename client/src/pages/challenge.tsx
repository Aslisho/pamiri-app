import { useEffect, useRef, useState } from "react";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { GameHeader } from "@/components/GameHeader";
import { GameResult } from "@/components/GameResult";
import { ROUND_SECONDS, shuffle, meaningOf, wordsLabel, useGameWords, useBest, shareResult, gameLink } from "@/lib/word-games";
import type { Word } from "@shared/schema";

/**
 * "Минута слов": a Shugni word and four meanings. Tap the right one, as many
 * words as you can in 60 seconds. A wrong answer costs seconds.
 */

const WRONG_PENALTY = 3;
const OPTIONS = 4;

interface Round {
  word: Word;
  options: Word[];
}

type Phase = "ready" | "playing" | "over";

export default function ChallengePage() {
  const { isLoggedIn } = useUser();
  const { lang, l } = useLanguage();
  const { toast } = useToast();
  const { pool, isError, refetch } = useGameWords(16);
  const { best, record } = useBest("deve-challenge-best");

  const [phase, setPhase] = useState<Phase>("ready");
  const [round, setRound] = useState<Round | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [timeLeft, setTimeLeft] = useState(ROUND_SECONDS);
  const [found, setFound] = useState<Word[]>([]);
  const [missed, setMissed] = useState<Word[]>([]);
  const [flash, setFlash] = useState<{ text: string; good: boolean; key: number } | null>(null);
  const [newBest, setNewBest] = useState(false);

  const s = useRef({ deck: [] as Word[], endAt: 0, score: 0, combo: 0, timer: 0, next: 0, locked: false }).current;

  const makeRound = (): Round => {
    if (!s.deck.length) s.deck = shuffle(pool);
    const word = s.deck.pop()!;
    // Wrong answers from the same topic first, so they aren't too easy
    const same = shuffle(pool.filter((w) => w.id !== word.id && w.category === word.category));
    const rest = shuffle(pool.filter((w) => w.id !== word.id && w.category !== word.category));
    const wrong = [...same.slice(0, 2), ...rest].slice(0, OPTIONS - 1);
    return { word, options: shuffle([word, ...wrong]) };
  };

  const finish = () => {
    clearInterval(s.timer);
    clearTimeout(s.next);
    setTimeLeft(0);
    setNewBest(record(s.score));
    setPhase("over");
  };

  const start = () => {
    if (pool.length < OPTIONS) return;
    clearInterval(s.timer);
    clearTimeout(s.next);
    Object.assign(s, { deck: shuffle(pool), endAt: performance.now() + ROUND_SECONDS * 1000, score: 0, combo: 0, locked: false });
    setScore(0);
    setCombo(0);
    setFound([]);
    setMissed([]);
    setNewBest(false);
    setFlash(null);
    setPicked(null);
    setTimeLeft(ROUND_SECONDS);
    setRound(makeRound());
    setPhase("playing");
    s.timer = window.setInterval(() => {
      const left = (s.endAt - performance.now()) / 1000;
      if (left <= 0) finish();
      else setTimeLeft(left);
    }, 100);
  };

  useEffect(() => () => { clearInterval(s.timer); clearTimeout(s.next); }, [s]);

  const answer = (opt: Word) => {
    if (!round || s.locked || phase !== "playing") return;
    s.locked = true;
    setPicked(opt.id);
    const now = performance.now();
    const right = opt.id === round.word.id;
    if (right) {
      s.score += 1;
      s.combo += 1;
      setScore(s.score);
      setCombo(s.combo);
      setFound((f) => [...f, round.word]);
      if (s.combo % 5 === 0) {
        s.endAt += 2000;
        setFlash({ text: l(`🔥 ${s.combo} подряд · +2 с`, `🔥 ${s.combo} in a row · +2 s`), good: true, key: now });
      } else {
        setFlash({ text: "+1", good: true, key: now });
      }
    } else {
      s.combo = 0;
      s.endAt -= WRONG_PENALTY * 1000;
      setCombo(0);
      setMissed((m) => [...m, round.word]);
      setFlash({ text: `−${WRONG_PENALTY} ${l("с", "s")}`, good: false, key: now });
      if (navigator.vibrate) navigator.vibrate(60);
    }
    // A short look at the answer, longer after a mistake so the right one sinks in
    s.next = window.setTimeout(() => {
      if (s.endAt - performance.now() <= 0) return finish();
      s.locked = false;
      setPicked(null);
      setRound(makeRound());
    }, right ? 280 : 900);
  };

  const share = () =>
    shareResult(
      l(
        `Deve · Минута слов ⏱\nЯ угадал(а) ${score} ${wordsLabel(score)} на шугнанском за ${ROUND_SECONDS} секунд.\nСможешь больше? ${gameLink("/challenge")}`,
        `Deve · Word Minute ⏱\nI guessed ${score} Shugni ${wordsLabel(score, "en")} in ${ROUND_SECONDS} seconds.\nCan you beat it? ${gameLink("/challenge")}`,
      ),
      toast,
    );

  return (
    <div className={`${isLoggedIn ? "pt-16 pb-24" : "pt-4 pb-6"} px-4 max-w-lg mx-auto flex flex-col min-h-[100dvh]`} data-testid="page-challenge">
      <GameHeader playing={phase === "playing"} score={score} timeLeft={timeLeft} isLoggedIn={isLoggedIn} testid="challenge" icon="✅" />

      {phase === "ready" && (
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 py-6">
          <div className="text-[64px] leading-none game-bob" aria-hidden="true">⏱</div>
          <h1 className="font-display font-black text-[32px] leading-tight">{l("Минута слов", "Word Minute")}</h1>
          <p className="text-muted-foreground max-w-xs">
            {l(
              "Появляется шугнанское слово. Выбери, что оно значит. Сколько слов успеешь угадать за минуту?",
              "A Shugni word appears. Pick what it means. How many words can you get in a minute?",
            )}
          </p>
          <ul className="text-sm text-muted-foreground space-y-1">
            <li>⏱ {ROUND_SECONDS} {l("секунд", "seconds")}</li>
            <li>❌ {l("Ошибка", "Mistake")}: −{WRONG_PENALTY} {l("секунды", "seconds")}</li>
            <li>🔥 {l("5 подряд: +2 секунды", "5 in a row: +2 seconds")}</li>
          </ul>
          {best > 0 && <p className="mono-label">{l("Рекорд", "Best")}: {best}</p>}
          {isError ? (
            <button className="btn-3d btn-snow px-6 h-12 mt-2 font-bold" onClick={() => refetch()}>{l("Загрузить слова ещё раз", "Load the words again")}</button>
          ) : (
            <button
              className="btn-3d btn-apricot w-full max-w-xs h-14 mt-2 font-display font-black text-lg"
              onClick={start}
              disabled={pool.length < OPTIONS}
              data-testid="button-challenge-start"
            >
              {pool.length >= OPTIONS ? l("Начать", "Start") : l("Загрузка…", "Loading…")}
            </button>
          )}
        </div>
      )}

      {phase === "playing" && round && (
        <div className="flex-1 flex flex-col">
          <div className="relative flex-1 flex flex-col items-center justify-center text-center py-6">
            {flash && (
              <span
                key={flash.key}
                className={`game-flash absolute left-1/2 top-2 font-display font-black text-2xl pointer-events-none whitespace-nowrap ${flash.good ? "text-flame glow-text" : "text-red-400"}`}
              >
                {flash.text}
              </span>
            )}
            <p className="mono-label">{l("Что значит", "What does it mean")}</p>
            <p key={round.word.id} className="word-text font-black text-[44px] leading-tight text-flame glow-text break-words mt-1" data-testid="text-challenge-word">
              {round.word.latinPamiri}
            </p>
            {round.word.cyrillicPamiri && <p className="text-muted-foreground mt-1">{round.word.cyrillicPamiri}</p>}
            {combo >= 2 && <p className="mt-2 font-display font-black text-primary">🔥 {combo} {l("подряд", "in a row")}</p>}
          </div>

          <div className="grid grid-cols-2 gap-2.5 pb-2" data-testid="challenge-options">
            {round.options.map((opt) => {
              const isRight = opt.id === round.word.id;
              const shown = picked !== null;
              const state = !shown ? "" : isRight ? "right" : picked === opt.id ? "wrong" : "dim";
              return (
                <button
                  key={opt.id}
                  type="button"
                  onPointerDown={(e) => { e.preventDefault(); answer(opt); }}
                  className={`btn-3d min-h-[84px] !rounded-2xl px-2 py-2 flex flex-col items-center justify-center gap-1 text-center font-bold leading-tight border-[1.5px] transition-opacity ${
                    state === "right"
                      ? "bg-gradient-to-br from-orange-400 to-amber-500 text-[#1a0d03] border-transparent"
                      : state === "wrong"
                        ? "bg-red-500 text-white border-transparent game-shake"
                        : state === "dim"
                          ? "btn-snow opacity-50"
                          : "btn-snow"
                  }`}
                  data-testid={`challenge-option-${opt.id}`}
                >
                  {opt.emoji && <span className="text-[26px] leading-none" aria-hidden="true">{opt.emoji}</span>}
                  <span className="text-[15px] break-words">{meaningOf(opt, lang)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {phase === "over" && (
        <GameResult
          score={score} best={best} newBest={newBest} found={found} missed={missed} missedTitle={l("Стоит повторить", "Worth reviewing")}
          lang={lang} isLoggedIn={isLoggedIn} onShare={share} onAgain={start} testid="challenge"
        />
      )}
    </div>
  );
}
