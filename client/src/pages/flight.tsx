import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowLeft, Check, Pause, Play, Volume2, VolumeX, X } from "lucide-react";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { errorText, refreshLearning } from "@/hooks/use-learning";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cap } from "@/lib/utils";
import { Barsik } from "@/components/Barsik";
import { HelpTip } from "@/components/HelpTip";
import { GameResults, GameTile, type GameResult } from "@/components/GameResults";
import { getCategoryName } from "@shared/schema";
import { CATEGORY_ICON } from "@/lib/climb";
import { FlightGame, type Spawn } from "@/games/flightEngine";

// Полёт Барсика (Barsik's flight): the canvas game in client/src/games/flightEngine.ts.
// The page starts a round on the server (same rules as Barsik's climb), feeds
// the walls and lanterns to the engine, and reports each answer back. Answers
// on lanterns (new community words) become votes only when the player flew
// through most of the right words (server/patrol.ts).

interface Word { latinPamiri: string; cyrillicPamiri: string }
interface Meaning { russian: string; english: string; tajik: string; emoji: string }
type Step = { kind: "known"; meaning: Meaning; stones: Word[] } | { kind: "mystery"; word: Word; meaning: Meaning };
interface Round { roundId: string; topic: string | null; votesCount: boolean; waiting: number; steps: Step[] }

const MUTE_KEY = "deve-game-muted";
const BEST_KEY = "deve-flight-best";

export default function FlightPage() {
  const params = useParams<{ topic?: string }>();
  const topic = params.topic ? decodeURIComponent(params.topic) : null;
  const { lang } = useLanguage();
  const { user, setUser } = useUser();
  const { toast } = useToast();
  const backHref = topic ? `/games/${encodeURIComponent(topic)}` : "/games";

  const [round, setRound] = useState<Round | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [hearts, setHearts] = useState(3);
  const [score, setScore] = useState(0);
  const [apricots, setApricots] = useState(0);
  const [lantern, setLantern] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(() => localStorage.getItem(MUTE_KEY) === "1");
  const [result, setResult] = useState<GameResult | null>(null);
  const [finalScore, setFinalScore] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<FlightGame | null>(null);
  const pending = useRef<Promise<unknown>[]>([]);
  const best = Number(localStorage.getItem(BEST_KEY) || 0);

  const { data: stats } = useQuery<{ bestFlight: number; waitingForYou: number }>({
    queryKey: ["/api/patrol/stats", topic],
    queryFn: async () => (await apiRequest("GET", `/api/patrol/stats${topic ? `?topic=${encodeURIComponent(topic)}` : ""}`)).json(),
    enabled: !!user,
  });

  const start = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/patrol/start", { mode: "flight", ...(topic ? { topic } : {}) })).json() as Promise<Round>,
    onSuccess: (r) => { setResult(null); setHearts(3); setScore(0); setApricots(0); setLantern(null); setTarget(null); setPaused(false); setRound(r); },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });

  const finish = useMutation({
    mutationFn: async (roundId: string) => {
      await Promise.allSettled(pending.current); // every answer is saved before the round ends
      return (await apiRequest("POST", `/api/patrol/${roundId}/finish`)).json() as Promise<GameResult>;
    },
    onSuccess: (r) => {
      gameRef.current?.destroy();
      setResult(r);
      if (r.user) setUser(r.user);
      refreshLearning();
      queryClient.invalidateQueries({ queryKey: ["/api/patrol/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/checking"] });
      queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
    },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });

  const answer = (roundId: string, index: number, body: object) => {
    const p = apiRequest("POST", `/api/patrol/${roundId}/answer`, { index, ...body }).then((r) => r.json());
    pending.current.push(p.catch(() => null));
    return p;
  };

  const script = user?.preferredScript === "cyrillic" ? "cyrillic" : "latin";
  const show = (w: Word) => cap(script === "cyrillic" && w.cyrillicPamiri ? w.cyrillicPamiri : w.latinPamiri);

  // Start the engine when a round arrives
  useEffect(() => {
    if (!round || !canvasRef.current) return;
    pending.current = [];
    const spawns: Spawn[] = round.steps.map((s, i) =>
      s.kind === "known" ? { kind: "gate", step: i, words: s.stones.map(show) } : { kind: "lantern", step: i });
    const game = new FlightGame(canvasRef.current, spawns, {
      onGate: (step, pick) => {
        answer(round.roundId, step, pick === null ? { answer: "skip" } : { answer: "yes", pick })
          .then((r: any) => game.gateResult(step, !!r.right, r.correctIndex ?? null, pick))
          .catch(() => {});
      },
      onLantern: (step) => setLantern(step),
      onTarget: (step) => setTarget(step),
      onScore: (s, a) => { setScore(s); setApricots(a); },
      onCrash: () => { const h = game.heartsLeft; setHearts((old) => { if (h < old) navigator.vibrate?.(60); return h; }); },
      onFinish: () => {
        const sc = game.currentScore;
        setFinalScore(sc);
        if (sc > Number(localStorage.getItem(BEST_KEY) || 0)) localStorage.setItem(BEST_KEY, String(sc));
        finish.mutate(round.roundId);
      },
    });
    game.setMuted(localStorage.getItem(MUTE_KEY) === "1");
    gameRef.current = game;
    const onResize = () => game.resize();
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.key === "ArrowUp") { e.preventDefault(); game.flap(); }
      if (e.key === "p" || e.key === "Escape") togglePause();
    };
    const onHide = () => { if (document.hidden) { game.pause(); setPaused(game.paused); } };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      game.destroy(); gameRef.current = null;
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onHide);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  const togglePause = () => {
    const g = gameRef.current; if (!g) return;
    if (g.paused) g.unpause(); else g.pause();
    setPaused(g.paused);
  };

  const judge = (a: "yes" | "no" | "skip") => {
    if (!round || lantern === null) return;
    answer(round.roundId, lantern, { answer: a }).catch((e) => toast({ title: errorText(e), variant: "destructive" }));
    setLantern(null);
    gameRef.current?.resume();
  };

  // ── Start screen ──
  if (!round) {
    return (
      <div className="pt-16 pb-24 px-4 max-w-lg mx-auto space-y-5" data-testid="flight-start">
        <Link href={backHref}><button className="flex items-center gap-1 text-sm text-muted-foreground pt-2"><ArrowLeft size={16} /> К играм</button></Link>
        <div className="text-center space-y-3">
          <div className="relative w-40 h-40 mx-auto rounded-full bg-gradient-to-b from-indigo-900 via-purple-700 to-orange-400 flex items-end justify-center overflow-hidden">
            <span className="absolute top-3 text-5xl" aria-hidden="true">🪂</span>
            <Barsik mood="cheer" size={100} />
          </div>
          {topic && <p className="text-sm font-bold text-primary">{CATEGORY_ICON[topic] ?? "⛺"} {getCategoryName(topic, lang)}</p>}
          <h2 className="font-display font-black text-3xl flex items-center justify-center gap-1">
            Полёт Барсика
            <HelpTip title="Как играть">
              <p>Нажимайте на экран (или пробел), чтобы Барсик взмыл вверх на параплане.</p>
              <p className="mt-1">Сверху — значение. Пролетите через проход в скале с правильным шугнанским словом. Камни, река и неверное слово отнимают сердечко ❤️, а каждые 5 верных слов подряд возвращают его.</p>
              <p className="mt-1">Собирайте абрикосы 🍑 для очков. Фонарик ✨ — новое слово от сообщества: игра остановится и спросит, верно ли значение. Если вы хорошо летели через знакомые слова, ваш ответ станет голосом.</p>
            </HelpTip>
          </h2>
          <p className="text-sm text-muted-foreground">Летите сквозь горы и находите слова{topic ? " этой темы" : ""}.</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <GameTile value={best || "—"} label="рекорд очков" />
          <GameTile value={stats?.waitingForYou ?? "—"} label={`новых слов ждут${topic ? " в теме" : ""}`} />
        </div>
        <button className="btn-3d btn-apricot w-full h-14 text-lg" onClick={() => start.mutate()} disabled={start.isPending} data-testid="flight-go">
          {start.isPending ? "Готовим полёт…" : "Взлететь! 🪂"}
        </button>
      </div>
    );
  }

  if (result) {
    const great = result.knownTotal > 0 && result.knownRight === result.knownTotal;
    return (
      <GameResults
        result={result} testId="flight-results" backHref={backHref} backLabel="К играм"
        onAgain={() => start.mutate()} again={start.isPending}
        title={great ? "Долетели до кишлака! 🏡" : hearts > 0 ? "Отличный полёт!" : "Хороший полёт!"}
        tiles={[
          { value: finalScore, label: "очков" },
          { value: `${result.knownRight}/${result.knownTotal}`, label: "слов" },
          { value: `+${result.xp}`, label: "XP" },
        ]}
        lines={<>
          {apricots > 0 && <p>🍑 Абрикосов собрано: <b>{apricots}</b></p>}
          {finalScore >= best && finalScore > 0 && <p className="font-semibold text-primary">🏆 Новый рекорд!</p>}
        </>}
      />
    );
  }

  const step = target !== null ? round.steps[target] : null;
  const ask = lantern !== null ? round.steps[lantern] : null;

  return (
    <div className="fixed inset-0 z-[60] bg-black select-none touch-none" data-testid="flight-play">
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full"
        onPointerDown={(e) => { e.preventDefault(); gameRef.current?.flap(); }}
        data-testid="flight-canvas"
      />
      {/* HUD */}
      <div className="absolute top-0 left-0 right-0 pointer-events-none">
        <div className="max-w-lg mx-auto px-3 pt-3 flex items-center gap-2">
          <Link href={backHref}><button className="pointer-events-auto text-white/80 p-1" aria-label="Выйти"><X size={22} /></button></Link>
          <div className="flex text-lg" aria-label={`Сердечки: ${hearts}`} data-testid="flight-hearts">
            {[0, 1, 2].map((i) => <span key={i} className={i < hearts ? "" : "opacity-25 grayscale"}>❤️</span>)}
          </div>
          <span className="ml-auto text-white font-black text-lg drop-shadow" data-testid="flight-score">{score}</span>
          <button className="pointer-events-auto text-white/80 p-1" aria-label={muted ? "Включить звук" : "Выключить звук"}
            onClick={() => { const m = !muted; setMuted(m); localStorage.setItem(MUTE_KEY, m ? "1" : "0"); gameRef.current?.setMuted(m); }}>
            {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
          </button>
          <button className="pointer-events-auto text-white/80 p-1" aria-label="Пауза" onClick={togglePause}><Pause size={20} /></button>
        </div>
        {step && step.kind === "known" && (
          <div className="mx-auto mt-2 max-w-xs rounded-2xl bg-black/45 backdrop-blur px-4 py-2 text-center text-white" data-testid="flight-meaning">
            <p className="text-[10px] uppercase tracking-widest text-amber-200/90">Летите к слову</p>
            <p className="text-xl font-black leading-tight">{step.meaning.emoji} «{cap(step.meaning.russian)}»</p>
            <p className="text-[11px] text-white/70">{step.meaning.english}{step.meaning.tajik && ` · ${step.meaning.tajik}`}</p>
          </div>
        )}
      </div>

      {paused && (
        <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-4 text-white">
          <p className="text-2xl font-black">Пауза</p>
          <button className="btn-3d btn-apricot h-14 px-8 flex items-center gap-2" onClick={togglePause}><Play size={20} /> Продолжить</button>
        </div>
      )}

      {/* A lantern: a new community word to check */}
      {ask && ask.kind === "mystery" && (
        <div className="absolute inset-0 bg-black/55 flex items-center justify-center p-5" data-testid="flight-lantern">
          <div className="w-full max-w-sm rounded-3xl bg-gradient-to-b from-violet-700 to-indigo-900 p-5 text-center text-white shadow-2xl border-2 border-amber-300/60">
            <p className="text-xs font-bold text-amber-200">✨ Фонарик принёс новое слово от сообщества</p>
            <p className="text-3xl font-black mt-3 word-text">{show(ask.word)}</p>
            <p className="text-white/70 text-xs mt-1">значит</p>
            <p className="text-xl font-bold">{ask.meaning.emoji} «{cap(ask.meaning.russian)}»</p>
            <p className="text-xs text-white/70">{ask.meaning.english}{ask.meaning.tajik && ` · ${ask.meaning.tajik}`}</p>
            <p className="text-xs text-white/70 mt-3">Верно? Не уверены — «Не знаю», это ничего не стоит.</p>
            <div className="grid grid-cols-3 gap-2 mt-3">
              <button className="btn-3d btn-snow h-14 flex flex-col items-center justify-center text-destructive" onClick={() => judge("no")} data-testid="flight-no"><X size={20} /><span className="text-xs">Неверно</span></button>
              <button className="btn-3d btn-snow h-14 flex flex-col items-center justify-center" onClick={() => judge("skip")} data-testid="flight-skip"><span>🤷</span><span className="text-xs">Не знаю</span></button>
              <button className="btn-3d btn-snow h-14 flex flex-col items-center justify-center text-success" onClick={() => judge("yes")} data-testid="flight-yes"><Check size={20} /><span className="text-xs">Верно</span></button>
            </div>
          </div>
        </div>
      )}

      {finish.isPending && (
        <div className="absolute inset-0 bg-black/40 flex items-center justify-center text-white font-bold">Считаем очки…</div>
      )}
      {!round.votesCount && target === 0 && (
        <p className="absolute bottom-14 left-0 right-0 text-center text-xs text-white/80 px-6 pointer-events-none">Пройдите один урок — и в полёте появятся фонарики ✨ с новыми словами.</p>
      )}
    </div>
  );
}
