import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Delete, Share2, Shuffle, HelpCircle, X, ArrowLeft } from "lucide-react";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { Barsik } from "@/components/Barsik";
import { Chorkhona } from "@/components/Chorkhona";
import { AppIcon } from "@/components/AppIcon";
import { getCategoryName } from "@shared/schema";

/**
 * "Угадай слово": one Shugni word a day, six tries, Wordle style.
 * The meaning is shown from the start, so every game teaches a word.
 * Letter tiles stand in for a keyboard (Shugni letters are hard to type).
 */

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

type Mark = "correct" | "present" | "absent";

interface DailySave { guesses: string[][]; done: boolean; won: boolean }
interface Stats { played: number; wins: number; streak: number; best: number; lastWinDay: number | null; dist: number[] }
interface Save { days: Record<string, DailySave>; stats: Stats }

const SAVE_KEY = "deve-game-v1";
const EMPTY_STATS: Stats = { played: 0, wins: 0, streak: 0, best: 0, lastWinDay: null, dist: [0, 0, 0, 0, 0, 0] };
const REVEAL_MS = 260;

function loadSave(): Save {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
    if (raw && typeof raw === "object" && raw.days && raw.stats) {
      return { days: raw.days, stats: { ...EMPTY_STATS, ...raw.stats } };
    }
  } catch {
    // broken save: start again
  }
  return { days: {}, stats: { ...EMPTY_STATS, dist: [...EMPTY_STATS.dist] } };
}

function writeSave(save: Save) {
  try {
    // Keep the last 60 days only
    const keys = Object.keys(save.days).map(Number).sort((a, b) => b - a);
    for (const k of keys.slice(60)) delete save.days[String(k)];
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    // private mode or full storage: the game still works, it just forgets
  }
}

/** Same rules as the server: right place, elsewhere in the word, or not in it */
function scoreGuess(guess: string[], answer: string[]): Mark[] {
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

const SQUARE: Record<Mark, string> = { correct: "🟧", present: "🟪", absent: "⬛" };

const TEXT = {
  title: { ru: "Угадай слово", tj: "Калимаро ёб" },
  daily: { ru: "Слово дня", tj: "Калимаи рӯз" },
  practice: { ru: "Тренировка", tj: "Машқ" },
  meaning: { ru: "Шугнанское слово, которое значит", tj: "Калимаи шуғнонӣ, ки маънояш" },
  check: { ru: "Проверить", tj: "Санҷидан" },
  erase: { ru: "Стереть", tj: "Тоза" },
  needLetters: { ru: "Нужно букв: ", tj: "Ҳарф лозим: " },
  win: { ru: "Отлично! Ты угадал(а)", tj: "Офарин! Ёфтӣ" },
  lose: { ru: "Не угадал(а). Это слово:", tj: "Наёфтӣ. Калима ин аст:" },
  share: { ru: "Поделиться результатом", tj: "Натиҷаро фиристодан" },
  copied: { ru: "Результат скопирован, отправь друзьям", tj: "Натиҷа нусхабардорӣ шуд" },
  next: { ru: "Новое слово через", tj: "Калимаи нав баъд аз" },
  more: { ru: "Ещё слово (тренировка)", tj: "Боз як калима (машқ)" },
  backDaily: { ru: "К слову дня", tj: "Ба калимаи рӯз" },
  played: { ru: "Игр", tj: "Бозӣ" },
  winsPct: { ru: "Побед", tj: "Бурд" },
  streak: { ru: "Серия", tj: "Силсила" },
  best: { ru: "Рекорд", tj: "Беҳтарин" },
  learn: { ru: "Учить шугнанский", tj: "Шуғнониро омӯхтан" },
  addWords: { ru: "Знаешь больше слов? Добавь их в Deve", tj: "Калимаҳои бештар медонӣ? Ба Deve илова кун" },
  howTitle: { ru: "Как играть", tj: "Чӣ тавр бозӣ кунем" },
  how1: { ru: "Угадай шугнанское слово за 6 попыток. Его значение уже написано сверху.", tj: "Калимаи шуғнониро дар 6 кӯшиш ёб. Маънояш дар боло навишта шудааст." },
  how2: { ru: "Собери слово из букв внизу и нажми «Проверить».", tj: "Калимаро аз ҳарфҳои поён созед ва «Санҷидан»-ро пахш кунед." },
  howCorrect: { ru: "буква на своём месте", tj: "ҳарф дар ҷояш" },
  howPresent: { ru: "буква есть, но в другом месте", tj: "ҳарф ҳаст, вале дар ҷои дигар" },
  howAbsent: { ru: "такой буквы в слове нет", tj: "ин ҳарф дар калима нест" },
  how3: { ru: "Каждый день новое слово, одно для всех. Сравни результат с друзьями.", tj: "Ҳар рӯз калимаи нав, барои ҳама якхела." },
  loading: { ru: "Загрузка…", tj: "Боркунӣ…" },
  error: { ru: "Не получилось загрузить игру. Проверь интернет и попробуй ещё раз.", tj: "Бозӣ бор нашуд. Интернетро санҷед." },
  retry: { ru: "Ещё раз", tj: "Боз" },
} as const;

type TextKey = keyof typeof TEXT;

function useCountdown(day: number | undefined) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (day === undefined) return "";
  // Next day starts at midnight in Dushanbe (UTC+5)
  const next = (day + 1) * 86_400_000 - 5 * 3_600_000;
  const left = Math.max(0, next - now);
  const h = Math.floor(left / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  const s = Math.floor((left % 60_000) / 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function GamePage() {
  const { isLoggedIn } = useUser();
  const { lang } = useLanguage();
  const { toast } = useToast();
  const tr = useCallback((k: TextKey) => (lang === "tj" ? TEXT[k].tj : TEXT[k].ru), [lang]);

  const daily = useQuery<Puzzle>({
    queryKey: ["/api/game/daily"],
    queryFn: async () => {
      const res = await fetch("/api/game/daily", { credentials: "include" });
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    },
    staleTime: 5 * 60_000,
  });

  const [practice, setPractice] = useState<Puzzle | null>(null);
  const [practiceLoading, setPracticeLoading] = useState(false);
  const puzzle = practice || daily.data;

  const [save, setSave] = useState<Save>(() => loadSave());
  const [guesses, setGuesses] = useState<string[][]>([]);
  const [current, setCurrent] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const [won, setWon] = useState(false);
  const [revealRow, setRevealRow] = useState(-1);
  const [revealed, setRevealed] = useState(0);
  const [shake, setShake] = useState(0);
  const [showHelp, setShowHelp] = useState(false);
  const timers = useRef<number[]>([]);

  // Load the saved game for today's word, or start fresh for practice
  useEffect(() => {
    if (!puzzle) return;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setCurrent([]);
    setRevealRow(-1);
    setRevealed(0);
    if (puzzle.mode === "daily") {
      const s = loadSave().days[String(puzzle.day)];
      const ok = s && s.guesses.every((g) => g.length === puzzle.letters.length);
      setGuesses(ok ? s.guesses : []);
      setDone(ok ? s.done : false);
      setWon(ok ? s.won : false);
      // First visit ever: show how to play
      if (!ok && Object.keys(loadSave().days).length === 0) setShowHelp(true);
    } else {
      setGuesses([]);
      setDone(false);
      setWon(false);
    }
  }, [puzzle?.mode, puzzle?.day, puzzle?.wordId]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const marks = useMemo(
    () => (puzzle ? guesses.map((g) => scoreGuess(g, puzzle.letters)) : []),
    [guesses, puzzle],
  );

  // Best known state of each letter tile (only rows already revealed)
  const tileState = useMemo(() => {
    const rank: Record<Mark, number> = { absent: 1, present: 2, correct: 3 };
    const out = new Map<string, Mark>();
    guesses.forEach((g, r) => {
      g.forEach((l, i) => {
        if (r === revealRow && i >= revealed) return;
        const m = marks[r][i];
        const prev = out.get(l);
        if (!prev || rank[m] > rank[prev]) out.set(l, m);
      });
    });
    return out;
  }, [guesses, marks, revealRow, revealed]);

  const busy = revealRow >= 0 && puzzle !== undefined && revealed < (puzzle?.letters.length ?? 0);

  const finish = useCallback((p: Puzzle, all: string[][], didWin: boolean) => {
    setDone(true);
    setWon(didWin);
    if (p.mode !== "daily") return;
    setSave((prev) => {
      const next: Save = { days: { ...prev.days }, stats: { ...prev.stats, dist: [...prev.stats.dist] } };
      const already = prev.days[String(p.day)]?.done;
      next.days[String(p.day)] = { guesses: all, done: true, won: didWin };
      if (!already) {
        const st = next.stats;
        st.played += 1;
        if (didWin) {
          st.wins += 1;
          st.streak = st.lastWinDay === p.day - 1 ? st.streak + 1 : 1;
          st.lastWinDay = p.day;
          st.best = Math.max(st.best, st.streak);
          st.dist[Math.min(5, all.length - 1)] += 1;
        } else {
          st.streak = 0;
        }
      }
      writeSave(next);
      return next;
    });
  }, []);

  const submit = useCallback(() => {
    if (!puzzle || done || busy) return;
    const need = puzzle.letters.length;
    if (current.length !== need) {
      setShake((n) => n + 1);
      toast({ title: `${tr("needLetters")}${need}` });
      return;
    }
    const all = [...guesses, current];
    const row = all.length - 1;
    setGuesses(all);
    setCurrent([]);
    setRevealRow(row);
    setRevealed(0);
    for (let i = 1; i <= need; i++) {
      timers.current.push(window.setTimeout(() => setRevealed(i), i * REVEAL_MS));
    }
    const didWin = current.join("") === puzzle.letters.join("");
    const over = didWin || all.length >= puzzle.maxTries;
    if (puzzle.mode === "daily") {
      setSave((prev) => {
        const next: Save = { ...prev, days: { ...prev.days, [String(puzzle.day)]: { guesses: all, done: false, won: false } } };
        writeSave(next);
        return next;
      });
    }
    if (over) {
      timers.current.push(window.setTimeout(() => finish(puzzle, all, didWin), need * REVEAL_MS + 300));
    }
  }, [puzzle, done, busy, current, guesses, finish, toast, tr]);

  const type = useCallback((letter: string) => {
    if (!puzzle || done || busy) return;
    setCurrent((c) => (c.length < puzzle.letters.length ? [...c, letter] : c));
  }, [puzzle, done, busy]);

  const erase = useCallback(() => {
    if (done || busy) return;
    setCurrent((c) => c.slice(0, -1));
  }, [done, busy]);

  // A computer keyboard works too
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !puzzle) return;
      if (e.key === "Enter") { e.preventDefault(); submit(); return; }
      if (e.key === "Backspace") { e.preventDefault(); erase(); return; }
      const k = e.key.normalize("NFC").toLowerCase();
      if (puzzle.tiles.includes(k)) type(k);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [puzzle, submit, erase, type]);

  const shareText = useMemo(() => {
    if (!puzzle || !done) return "";
    const head = puzzle.mode === "daily" ? `Deve · ${tr("title")} #${puzzle.number}` : `Deve · ${tr("title")} · ${tr("practice")}`;
    const score = `${won ? guesses.length : "X"}/${puzzle.maxTries}`;
    const grid = marks.map((row) => row.map((m) => SQUARE[m]).join("")).join("\n");
    const url = `${window.location.origin}/#/game`;
    return `${head}\n${score}\n${grid}\n\nУгадаешь шугнанское слово? ${url}`;
  }, [puzzle, done, won, guesses.length, marks, tr]);

  const share = async () => {
    if (!shareText) return;
    try {
      if (navigator.share) {
        await navigator.share({ text: shareText });
        return;
      }
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(shareText);
      toast({ title: tr("copied") });
    } catch {
      toast({ title: shareText });
    }
  };

  const playMore = async () => {
    setPracticeLoading(true);
    try {
      const res = await fetch(`/api/game/practice?skip=${puzzle?.wordId ?? ""}`, { credentials: "include" });
      if (!res.ok) throw new Error(String(res.status));
      setPractice(await res.json());
    } catch {
      toast({ title: tr("error") });
    } finally {
      setPracticeLoading(false);
    }
  };

  const countdown = useCountdown(daily.data?.day);
  const stats = save.stats;

  const pad = isLoggedIn ? "pt-16 pb-28" : "pt-4 pb-10";

  if (!puzzle) {
    return (
      <div className={`${pad} px-4 max-w-lg mx-auto`}>
        {!isLoggedIn && <PublicHeader />}
        <div className="flex flex-col items-center text-center pt-16 gap-4">
          <Barsik mood={daily.isError ? "sad" : "think"} size={90} />
          {daily.isError ? (
            <>
              <p className="text-muted-foreground">{tr("error")}</p>
              <button className="btn-3d btn-snow px-6 h-11" onClick={() => daily.refetch()}>{tr("retry")}</button>
            </>
          ) : (
            <p className="text-muted-foreground">{tr("loading")}</p>
          )}
        </div>
      </div>
    );
  }

  const cols = puzzle.letters.length;
  // Cells fill the width on small phones and stop growing on big screens
  const cell = `min(56px, calc((min(100vw, 32rem) - 2rem - ${(cols - 1) * 8}px) / ${cols}))`;
  const meaningMain = lang === "tj" && puzzle.tajik ? puzzle.tajik : puzzle.russian;
  const meaningSecond = lang === "tj" ? puzzle.russian : puzzle.tajik;

  return (
    <div className={`${pad} px-4 max-w-lg mx-auto`} data-testid="page-game">
      {!isLoggedIn && <PublicHeader />}

      {/* Title row */}
      <div className="flex items-start justify-between gap-3 mt-2">
        <div>
          <p className="mono-label" data-testid="text-game-number">
            {puzzle.mode === "daily" ? `${tr("daily")} · #${puzzle.number}` : tr("practice")}
          </p>
          <h1 className="font-display font-black text-[28px] leading-tight tracking-tight">
            {tr("title")}
          </h1>
        </div>
        <button
          className="btn-3d btn-snow w-10 h-10 !rounded-full flex items-center justify-center shrink-0"
          onClick={() => setShowHelp(true)}
          aria-label={tr("howTitle")}
          data-testid="button-game-help"
        >
          <HelpCircle size={20} />
        </button>
      </div>

      {/* The meaning: the clue, and what the game teaches */}
      <div className="tile relative overflow-hidden mt-3 px-4 py-3 flex items-center gap-3" data-testid="game-clue">
        <span className="absolute -right-10 -top-10 pointer-events-none opacity-60" aria-hidden="true">
          <Chorkhona size={120} />
        </span>
        <span className="text-[36px] leading-none shrink-0" aria-hidden="true">{puzzle.emoji || "🗝️"}</span>
        <div className="min-w-0 relative">
          <p className="mono-label !tracking-[0.12em]">{tr("meaning")}</p>
          <p className="font-display font-black text-xl leading-snug text-flame break-words" data-testid="text-game-meaning">{meaningMain}</p>
          {meaningSecond && <p className="text-sm text-muted-foreground break-words">{meaningSecond}</p>}
        </div>
      </div>

      {/* The board */}
      <div className="mt-4 flex flex-col items-center gap-2" data-testid="game-board" aria-label={`${puzzle.maxTries} × ${cols}`}>
        {Array.from({ length: puzzle.maxTries }).map((_, r) => {
          const isTyped = r === guesses.length && !done;
          const row = r < guesses.length ? guesses[r] : isTyped ? current : [];
          const winRow = done && won && r === guesses.length - 1;
          return (
            <div key={isTyped ? `row-${r}-${shake}` : `row-${r}`} className={`flex gap-2 ${isTyped && shake ? "game-shake" : ""}`}>
              {Array.from({ length: cols }).map((__, i) => {
                const letter = row[i] || "";
                const checked = r < guesses.length;
                const shown = checked && (r !== revealRow || i < revealed);
                const mark = checked ? marks[r][i] : null;
                const cls = shown && mark ? `game-${mark}` : letter ? "border-primary/60" : "border-border";
                const flipping = checked && r === revealRow && i < revealed;
                return (
                  <div
                    key={`${i}-${shown ? mark : letter}`}
                    className={`rounded-xl border-2 flex items-center justify-center word-text select-none ${cls} ${
                      flipping ? "game-flip" : letter && !checked ? "game-pop" : ""
                    } ${winRow ? "game-win" : ""}`}
                    style={{
                      width: cell, height: cell, fontSize: `calc(${cell} * 0.5)`,
                      animationDelay: winRow ? `${i * 90}ms` : undefined,
                    }}
                    data-testid={`game-cell-${r}-${i}`}
                    aria-label={letter ? `${letter}${shown && mark ? `, ${mark}` : ""}` : undefined}
                  >
                    {letter}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {!done ? (
        <>
          {/* Letter tiles */}
          <div className="mt-5 grid grid-cols-7 gap-2" data-testid="game-tiles">
            {puzzle.tiles.map((l) => {
              const st = tileState.get(l);
              return (
                <button
                  key={l}
                  onClick={() => type(l)}
                  className={`btn-3d h-12 !rounded-xl word-text text-xl border-[1.5px] ${st ? `game-${st}` : "btn-snow"}`}
                  data-testid={`game-tile-${l}`}
                >
                  {l}
                </button>
              );
            })}
          </div>
          <div className="mt-3 grid grid-cols-[1fr_2fr] gap-2">
            <button className="btn-3d btn-snow h-12 flex items-center justify-center gap-1.5 font-bold" onClick={erase} data-testid="button-game-erase">
              <Delete size={18} /> {tr("erase")}
            </button>
            <button
              className="btn-3d btn-apricot h-12 font-display font-black"
              onClick={submit}
              disabled={current.length !== cols || busy}
              data-testid="button-game-check"
            >
              {tr("check")}
            </button>
          </div>
        </>
      ) : (
        <div className="mt-5 tile px-4 py-4 text-center" data-testid="game-result">
          <div className="flex justify-center"><Barsik mood={won ? "cheer" : "sad"} size={72} /></div>
          <p className="font-bold mt-1">{won ? tr("win") : tr("lose")}</p>
          <p className="word-text text-[34px] leading-tight text-flame glow-text mt-1" data-testid="text-game-answer">{puzzle.answer}</p>
          <p className="text-sm text-muted-foreground">
            {[puzzle.russian, puzzle.tajik, puzzle.english].filter(Boolean).join(" · ")}
          </p>
          <p className="mono-label mt-1">{getCategoryName(puzzle.category, lang)}</p>

          <button className="btn-3d btn-apricot w-full h-12 mt-4 flex items-center justify-center gap-2 font-display font-black" onClick={share} data-testid="button-game-share">
            <Share2 size={18} /> {tr("share")}
          </button>

          {puzzle.mode === "daily" && (
            <>
              <div className="grid grid-cols-4 gap-2 mt-4" data-testid="game-stats">
                {([
                  [stats.played, tr("played")],
                  [stats.played ? Math.round((stats.wins / stats.played) * 100) : 0, tr("winsPct") + " %"],
                  [stats.streak, tr("streak")],
                  [stats.best, tr("best")],
                ] as const).map(([n, label]) => (
                  <div key={label} className="rounded-xl bg-muted/50 py-2">
                    <div className="font-display font-black text-xl">{n}</div>
                    <div className="text-[11px] text-muted-foreground font-semibold">{label}</div>
                  </div>
                ))}
              </div>
              <p className="mono-label mt-4">{tr("next")}</p>
              <p className="font-display font-black text-2xl tabular-nums" data-testid="text-game-countdown">{countdown}</p>
            </>
          )}

          <div className="mt-4 space-y-2">
            <button className="btn-3d btn-snow w-full h-11 flex items-center justify-center gap-2 font-bold" onClick={playMore} disabled={practiceLoading} data-testid="button-game-more">
              <Shuffle size={17} /> {tr("more")}
            </button>
            {practice && (
              <button className="w-full text-sm font-bold text-primary py-1" onClick={() => setPractice(null)} data-testid="button-game-back-daily">
                {tr("backDaily")}
              </button>
            )}
            {isLoggedIn ? (
              <Link href="/words">
                <span className="block text-sm font-bold text-primary py-1 cursor-pointer">{tr("addWords")}</span>
              </Link>
            ) : (
              <Link href="/login">
                <button className="btn-3d btn-lapis w-full h-11 font-bold" data-testid="button-game-learn">{tr("learn")}</button>
              </Link>
            )}
          </div>
        </div>
      )}

      {showHelp && <HowToPlay tr={tr} onClose={() => setShowHelp(false)} />}
    </div>
  );
}

function PublicHeader() {
  return (
    <header className="flex items-center justify-between">
      <Link href="/">
        <span className="flex items-center gap-2 cursor-pointer">
          <ArrowLeft size={18} className="text-muted-foreground" />
          <AppIcon size={28} />
          <span className="font-display font-black text-lg">Deve</span>
        </span>
      </Link>
      <Link href="/login">
        <span className="text-sm font-bold text-primary cursor-pointer">Войти</span>
      </Link>
    </header>
  );
}

function HowToPlay({ tr, onClose }: { tr: (k: TextKey) => string; onClose: () => void }) {
  const example: { l: string; m: Mark | null }[][] = [
    [{ l: "x", m: "correct" }, { l: "ā", m: null }, { l: "c", m: null }],
    [{ l: "n", m: null }, { l: "ā", m: "present" }, { l: "n", m: null }],
    [{ l: "d", m: null }, { l: "i", m: null }, { l: "l", m: "absent" }],
  ];
  const notes = [tr("howCorrect"), tr("howPresent"), tr("howAbsent")];
  return (
    <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-3" onClick={onClose} data-testid="game-help">
      <div className="tile w-full max-w-md p-5 relative" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={tr("howTitle")}>
        <button className="absolute right-3 top-3 text-muted-foreground" onClick={onClose} aria-label="Закрыть" data-testid="button-game-help-close">
          <X size={20} />
        </button>
        <h2 className="font-display font-black text-xl">{tr("howTitle")}</h2>
        <p className="mt-2 text-[15px]">{tr("how1")}</p>
        <p className="mt-1 text-[15px]">{tr("how2")}</p>
        <div className="mt-3 space-y-2.5">
          {example.map((row, r) => (
            <div key={r} className="flex items-center gap-3">
              <div className="flex gap-1.5">
                {row.map((c, i) => (
                  <span key={i} className={`w-9 h-9 rounded-lg border-2 flex items-center justify-center word-text text-lg ${c.m ? `game-${c.m}` : "border-border"}`}>
                    {c.l}
                  </span>
                ))}
              </div>
              <span className="text-sm text-muted-foreground">{notes[r]}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[15px]">{tr("how3")}</p>
        <button className="btn-3d btn-apricot w-full h-12 mt-4 font-display font-black" onClick={onClose}>OK</button>
      </div>
    </div>
  );
}
