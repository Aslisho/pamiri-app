import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowLeft, Check, X } from "lucide-react";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { errorText, refreshLearning } from "@/hooks/use-learning";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cap } from "@/lib/utils";
import { Barsik, type Mood } from "@/components/Barsik";
import { HelpTip } from "@/components/HelpTip";
import { getCategoryName } from "@shared/schema";
import { CATEGORY_ICON } from "@/lib/climb";

// Восхождение Барсика (Barsik's climb), owner's pick on 9 Dec 2026: a small 2D
// runner. A meaning appears, three stones carry Shugni words, and Barsik jumps
// onto the one you tap. Right stones take him higher; a wrong stone or running
// out of time costs a heart. Glowing mystery stones are new community words
// waiting for a check: your ✓ / ✗ becomes a vote only if you recognised the
// known words (server/patrol.ts), so guessing never decides a word.

interface Stone { latinPamiri: string; cyrillicPamiri: string }
interface Meaning { russian: string; english: string; tajik: string; emoji: string }
type Step =
  | { kind: "known"; meaning: Meaning; stones: Stone[] }
  | { kind: "mystery"; word: Stone; meaning: Meaning };
interface Round { roundId: string; topic: string | null; votesCount: boolean; waiting: number; steps: Step[] }
interface AnswerResult { kind: "known" | "waiting"; right?: boolean | null; correctIndex?: number }
interface Result {
  knownTotal: number; knownAnswered: number; knownRight: number; perfect: boolean; xp: number;
  waitingAnswered: number; votesCounted: number; counted: boolean; canVote: boolean;
  decided: { word: string; decision: "approved" | "rejected"; agreed: boolean }[];
  stats: { rounds: number; votes: number; accuracy: number | null; bestClimb: number };
  user?: any;
}

const HEARTS = 3;
const METRES_PER_STONE = 50;
const STONE_X = [17, 50, 83]; // % across the scene
const timeFor = (streak: number) => Math.max(3500, 8000 - streak * 350);

type Phase = "choose" | "jump" | "slip" | "mystery" | "mystery-done";

export default function ClimbPage() {
  const params = useParams<{ topic?: string }>();
  const topic = params.topic ? decodeURIComponent(params.topic) : null;
  const { lang } = useLanguage();
  const { user, setUser } = useUser();
  const { toast } = useToast();
  const topicName = topic ? getCategoryName(topic, lang) : null;

  const [round, setRound] = useState<Round | null>(null);
  const [idx, setIdx] = useState(0);
  const [hearts, setHearts] = useState(HEARTS);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [metres, setMetres] = useState(0);
  const [phase, setPhase] = useState<Phase>("choose");
  const [picked, setPicked] = useState<number | null>(null);
  const [correct, setCorrect] = useState<number | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const busy = useRef(false);

  const { data: stats } = useQuery<{ bestClimb: number; accuracy: number | null; waitingForYou: number }>({
    queryKey: ["/api/patrol/stats", topic],
    queryFn: async () => (await apiRequest("GET", `/api/patrol/stats${topic ? `?topic=${encodeURIComponent(topic)}` : ""}`)).json(),
    enabled: !!user,
  });

  const start = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/patrol/start", { mode: "climb", ...(topic ? { topic } : {}) })).json() as Promise<Round>,
    onSuccess: (r) => {
      setRound(r); setIdx(0); setHearts(HEARTS); setStreak(0); setBestStreak(0); setMetres(0);
      setPicked(null); setCorrect(null); setResult(null);
      setPhase(r.steps[0]?.kind === "mystery" ? "mystery" : "choose");
      busy.current = false;
    },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });

  const finish = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/patrol/${round!.roundId}/finish`)).json() as Promise<Result>,
    onSuccess: (r) => {
      setResult(r);
      if (r.user) setUser(r.user);
      refreshLearning();
      queryClient.invalidateQueries({ queryKey: ["/api/patrol/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/checking"] });
      queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
    },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });

  const send = async (body: { answer: "yes" | "no" | "skip"; pick?: number }): Promise<AnswerResult | null> => {
    try {
      return await (await apiRequest("POST", `/api/patrol/${round!.roundId}/answer`, { index: idx, ...body })).json();
    } catch (e) {
      toast({ title: errorText(e), variant: "destructive" });
      return null;
    }
  };

  const advance = useCallback((heartsLeft: number) => {
    if (!round) return;
    const next = idx + 1;
    setPicked(null); setCorrect(null);
    if (heartsLeft <= 0 || next >= round.steps.length) { finish.mutate(); return; }
    setIdx(next);
    setPhase(round.steps[next].kind === "mystery" ? "mystery" : "choose");
    busy.current = false;
  }, [round, idx, finish]);

  // Tap a stone (or run out of time: pick = null)
  const jump = async (pick: number | null) => {
    if (!round || busy.current || phase !== "choose") return;
    busy.current = true;
    setPicked(pick);
    setPhase("jump");
    const res = await send(pick === null ? { answer: "skip" } : { answer: "yes", pick });
    if (!res) { busy.current = false; setPhase("choose"); return; }
    setCorrect(res.correctIndex ?? null);
    if (res.right) {
      const s = streak + 1;
      setStreak(s); setBestStreak((b) => Math.max(b, s));
      setMetres((m) => m + METRES_PER_STONE + (s >= 3 ? 10 * Math.min(s, 10) : 0));
      setTimeout(() => advance(hearts), 650);
    } else {
      const left = hearts - 1;
      setHearts(left); setStreak(0); setPhase("slip");
      setTimeout(() => advance(left), 1700);
    }
  };

  const judge = async (answer: "yes" | "no" | "skip") => {
    if (!round || busy.current || phase !== "mystery") return;
    busy.current = true;
    const res = await send({ answer });
    if (!res) { busy.current = false; return; }
    setPhase("mystery-done");
    setTimeout(() => advance(hearts), 900);
  };

  // Keyboard: 1 2 3 for stones; ← ✗, → ✓, ↓ не знаю on mystery stones
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phase === "choose" && ["1", "2", "3"].includes(e.key)) jump(Number(e.key) - 1);
      if (phase === "mystery") {
        if (e.key === "ArrowRight") judge("yes");
        if (e.key === "ArrowLeft") judge("no");
        if (e.key === "ArrowDown") judge("skip");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Time for each stone, shorter as the streak grows
  const step = round?.steps[idx];
  const limit = timeFor(streak);
  useEffect(() => {
    if (!round || phase !== "choose" || result) return;
    const t = setTimeout(() => jump(null), limit);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, idx, phase, result]);

  const backHref = "/learn";
  const script = user?.preferredScript === "cyrillic" ? "cyrillic" : "latin";
  const show = (s: Stone) => cap(script === "cyrillic" && s.cyrillicPamiri ? s.cyrillicPamiri : s.latinPamiri);

  // ── Start ──
  if (!round) {
    return (
      <div className="pt-16 pb-24 px-4 max-w-lg mx-auto space-y-5" data-testid="climb-start">
        <BackLink href={backHref} />
        <div className="text-center space-y-3">
          <Barsik mood="cheer" size={120} className="mx-auto" />
          {topic && <p className="text-sm font-bold text-primary" data-testid="climb-topic">{CATEGORY_ICON[topic] ?? "⛺"} {topicName}</p>}
          <h2 className="font-display font-black text-3xl flex items-center justify-center gap-1">
            Восхождение Барсика
            <HelpTip title="Как играть">
              <p>Сверху — значение слова. Нажмите камень с правильным шугнанским словом, и Барсик прыгнет выше.</p>
              <p className="mt-1">Ошибка или конец времени — минус сердечко ❤️. Чем длиннее серия, тем быстрее.</p>
              <p className="mt-1">Светящийся камень ✨ — новое слово от сообщества. Верно ли значение? Если вы хорошо прыгали по знакомым камням, ваш ответ станет голосом. Не уверены — «Не знаю», это ничего не стоит.</p>
            </HelpTip>
          </h2>
          <p className="text-sm text-muted-foreground">Прыгайте по камням со словами{topic ? " этой темы" : ""} и поднимайтесь к вершине.</p>
        </div>
        {stats && (
          <div className="grid grid-cols-2 gap-2 text-center">
            <Tile value={stats.bestClimb ? `${stats.bestClimb} 🪨` : "—"} label="лучший подъём" />
            <Tile value={stats.waitingForYou} label={`новых слов ждут${topic ? " в теме" : ""}`} />
          </div>
        )}
        <button className="btn-3d btn-apricot w-full h-14 text-lg" onClick={() => start.mutate()} disabled={start.isPending} data-testid="climb-go">
          {start.isPending ? "Готовим камни…" : "Вперёд! 🐆"}
        </button>
      </div>
    );
  }

  if (result) {
    return <Results result={result} metres={metres} bestStreak={bestStreak} onAgain={() => start.mutate()} again={start.isPending} backHref={backHref} />;
  }
  if (!step) return null;

  const mood: Mood = phase === "slip" ? "sad" : phase === "jump" && picked !== null ? "happy" : streak >= 3 ? "cheer" : "idle";
  // Barsik's place: on his ledge, or on the stone he jumped to
  const barsikX = (phase === "jump" || phase === "slip") && picked !== null ? STONE_X[picked] : 50;
  const barsikUp = phase === "jump" && picked !== null;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col climb-sky select-none" data-testid="climb-play">
      {/* HUD */}
      <div className="max-w-lg w-full mx-auto px-4 pt-4 flex items-center gap-3">
        <Link href={backHref}><button aria-label="Выйти" className="text-white/70"><X size={22} /></button></Link>
        <div className="flex gap-0.5 text-lg" aria-label={`Сердечки: ${hearts}`} data-testid="climb-hearts">
          {Array.from({ length: HEARTS }, (_, i) => <span key={i} className={i < hearts ? "" : "opacity-25 grayscale"}>❤️</span>)}
        </div>
        <div className="flex-1 h-2 rounded-full bg-white/15 overflow-hidden">
          <div className="h-full bg-white/70 transition-all" style={{ width: `${(idx / round.steps.length) * 100}%` }} />
        </div>
        <span className="text-white font-black text-sm" data-testid="climb-metres">⛰ {metres} м</span>
      </div>
      {streak >= 2 && <p className="text-center text-amber-300 font-black text-sm animate-scorepop" key={streak}>🔥 Серия ×{streak}</p>}

      {/* Mountains move down as Barsik climbs */}
      <div className="climb-mountains" style={{ backgroundPositionY: `${100 + metres / 6}px` }} aria-hidden="true" />

      <div className="relative flex-1 max-w-lg w-full mx-auto">
        {step.kind === "known" ? (
          <>
            {/* The meaning to find */}
            <div className="mx-4 mt-3 rounded-2xl bg-black/35 backdrop-blur px-4 py-3 text-center text-white" data-testid="climb-meaning">
              {step.meaning.emoji && <span className="text-3xl mr-2 align-middle" aria-hidden="true">{step.meaning.emoji}</span>}
              <span className="text-2xl font-black align-middle">«{cap(step.meaning.russian)}»</span>
              <p className="text-xs text-white/70 mt-0.5">{step.meaning.english}{step.meaning.tajik && ` · ${step.meaning.tajik}`}</p>
              {phase === "choose" && (
                <div className="h-1.5 mt-2 rounded-full bg-white/20 overflow-hidden">
                  <div key={`${idx}-${limit}`} className="h-full bg-amber-300 climb-timer" style={{ animationDuration: `${limit}ms` }} />
                </div>
              )}
            </div>

            {/* Stones */}
            {step.stones.map((s, i) => {
              const state = phase === "choose" ? "" :
                i === correct && (phase === "slip" || picked === i) ? "climb-stone-right" :
                i === picked && phase === "slip" ? "climb-stone-crumble" : "climb-stone-dim";
              return (
                <button
                  key={`${idx}-${i}`}
                  className={`climb-stone ${state}`}
                  style={{ left: `${STONE_X[i]}%`, animationDelay: `${i * 70}ms` }}
                  onClick={() => jump(i)}
                  disabled={phase !== "choose"}
                  data-testid={`climb-stone-${i}`}
                >
                  <span className="word-text">{show(s)}</span>
                </button>
              );
            })}
            {phase === "slip" && (
              <p className="absolute left-0 right-0 top-[58%] text-center text-white font-bold drop-shadow" data-testid="climb-slip">
                {picked === null ? "Время вышло!" : "Ой, камень шатается!"} Правильно: <span className="text-emerald-300">{correct !== null ? show(step.stones[correct]) : ""}</span>
              </p>
            )}
          </>
        ) : (
          /* Mystery stone: a waiting community word */
          <div className="mx-4 mt-6 text-center" data-testid="climb-mystery">
            <p className="text-xs font-bold text-amber-200 mb-2">✨ Новое слово от сообщества — проверьте его</p>
            <div className={`climb-mystery-stone ${phase === "mystery-done" ? "climb-stone-dim" : ""}`}>
              <p className="text-3xl font-black word-text text-white">{show(step.word)}</p>
              <p className="text-white/70 text-xs mt-1">значит</p>
              <p className="text-xl font-bold text-white">{step.meaning.emoji} «{cap(step.meaning.russian)}»</p>
              <p className="text-xs text-white/70">{step.meaning.english}{step.meaning.tajik && ` · ${step.meaning.tajik}`}</p>
            </div>
            {phase === "mystery" ? (
              <div className="grid grid-cols-3 gap-2 mt-4">
                <button className="btn-3d btn-snow h-14 flex flex-col items-center justify-center text-destructive" onClick={() => judge("no")} data-testid="climb-no"><X size={20} /><span className="text-xs">Неверно</span></button>
                <button className="btn-3d btn-snow h-14 flex flex-col items-center justify-center" onClick={() => judge("skip")} data-testid="climb-skip"><span>🤷</span><span className="text-xs">Не знаю</span></button>
                <button className="btn-3d btn-snow h-14 flex flex-col items-center justify-center text-success" onClick={() => judge("yes")} data-testid="climb-yes"><Check size={20} /><span className="text-xs">Верно</span></button>
              </div>
            ) : (
              <p className="mt-4 text-white font-bold">🗳️ Записано! Барсик перепрыгивает дальше…</p>
            )}
          </div>
        )}

        {/* Barsik */}
        <div
          className="absolute transition-all duration-300 ease-out"
          style={{
            left: `${barsikX}%`, bottom: barsikUp ? "54%" : "6%", zIndex: 2,
            transform: `translateX(-50%) ${phase === "slip" ? "translateY(20px) rotate(-8deg)" : ""}`,
          }}
        >
          <Barsik mood={mood} size={96} hat />
        </div>
        <div className="climb-ledge" aria-hidden="true" />
      </div>
      {!round.votesCount && idx === 0 && (
        <p className="text-center text-xs text-white/70 pb-4 px-6">Пройдите один урок — и светящиеся камни с новыми словами начнут появляться.</p>
      )}
    </div>
  );
}

function BackLink({ href }: { href: string }) {
  return (
    <Link href={href}>
      <button className="flex items-center gap-1 text-sm text-muted-foreground pt-2"><ArrowLeft size={16} /> К урокам</button>
    </Link>
  );
}

function Tile({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="tile py-2">
      <p className="text-lg font-black">{value}</p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}

function Results({ result: r, metres, bestStreak, onAgain, again, backHref }: {
  result: Result; metres: number; bestStreak: number; onAgain: () => void; again: boolean; backHref: string;
}) {
  const accepted = r.decided.filter((d) => d.decision === "approved");
  const top = r.knownTotal > 0 && r.knownRight === r.knownTotal;
  return (
    <div className="fixed inset-0 z-[60] lesson-bg overflow-y-auto" data-testid="climb-results">
      {(top || accepted.length > 0) && <Confetti />}
      <div className="max-w-lg mx-auto px-5 pt-12 pb-10 text-center space-y-4">
        <Barsik mood={top ? "cheer" : "happy"} size={130} className="mx-auto" />
        <h1 className="font-display font-black text-3xl">{top ? "На вершине! 🏔️" : r.knownRight >= r.knownTotal / 2 ? "Отличный подъём!" : "Каждый прыжок учит!"}</h1>
        <div className="grid grid-cols-3 gap-2">
          <Tile value={`${metres} м`} label="подъём" />
          <Tile value={`${r.knownRight}/${r.knownTotal}`} label="камней" />
          <Tile value={`+${r.xp}`} label="XP" />
        </div>
        <div className="tile p-3 text-sm text-left space-y-1.5" data-testid="climb-verdict">
          {bestStreak >= 3 && <p>🔥 Лучшая серия: <b>×{bestStreak}</b></p>}
          {!r.canVote ? (
            <p>Пройдите один урок — и в следующем подъёме появятся светящиеся камни с новыми словами.</p>
          ) : r.waitingAnswered === 0 ? (
            <p>В этот раз вы не голосовали за новые слова. «Не знаю» — тоже честный ответ!</p>
          ) : r.counted ? (
            <p>Вы уверенно прыгали по знакомым камням, поэтому ваши ответы на {r.waitingAnswered} новых слов стали голосами. XP за них придёт, когда сообщество решит так же — смотрите «Мои» на странице Слова.</p>
          ) : (
            <p>Знакомые камни в этот раз не сошлись, поэтому ответы на новые слова остались тренировкой. Ничего страшного — попробуйте ещё раз!</p>
          )}
          {accepted.map((d) => <p key={d.word} className="font-semibold text-success">🎉 «{cap(d.word)}» принято в словарь — ваш голос помог!</p>)}
          {r.stats.bestClimb > 0 && <p className="text-muted-foreground">Ваш рекорд: <b className="text-foreground">{r.stats.bestClimb} камней</b></p>}
        </div>
        <button className="btn-3d btn-apricot w-full h-14 text-lg" onClick={onAgain} disabled={again} data-testid="climb-again">
          {again ? "Готовим камни…" : "Ещё раз"}
        </button>
        <Link href={backHref}><button className="btn-3d btn-snow w-full h-12">К урокам</button></Link>
      </div>
    </div>
  );
}

function Confetti() {
  const colors = ["#F29A2E", "#D2353F", "#2B4BA8", "#2E8B57", "#F6C453"];
  const pieces = useMemo(
    () => Array.from({ length: 30 }, (_, i) => ({
      left: Math.random() * 100, delay: Math.random() * 0.6, dur: 2 + Math.random() * 1.6,
      drift: (Math.random() - 0.5) * 160, spin: 360 + Math.random() * 720, color: colors[i % colors.length], size: 8 + Math.random() * 8,
    })),
    [],
  );
  return (
    <div aria-hidden="true">
      {pieces.map((p, i) => (
        <span key={i} className="confetti-piece" style={{
          left: `${p.left}%`, background: p.color, width: p.size, height: p.size,
          ["--delay" as any]: `${p.delay}s`, ["--dur" as any]: `${p.dur}s`, ["--drift" as any]: `${p.drift}px`, ["--spin" as any]: `${p.spin}deg`,
        }} />
      ))}
    </div>
  );
}
