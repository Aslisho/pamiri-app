import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { Check, X, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useUser } from "@/contexts/UserContext";
import { useToast } from "@/hooks/use-toast";
import { errorText, refreshLearning } from "@/hooks/use-learning";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cap } from "@/lib/utils";
import { Barsik, type Mood } from "@/components/Barsik";
import { HelpTip } from "@/components/HelpTip";
import { useLanguage } from "@/contexts/LanguageContext";
import { getCategoryName } from "@shared/schema";
import { CATEGORY_ICON } from "@/lib/climb";

// Словарный патруль: 10 quick cards. "Знакомые" cards are words the dictionary
// already confirmed and score at once; the rest are waiting community words.
// Votes on waiting words count only when the player recognised the known
// ones, so guessing never decides a word. "Не знаю" never costs anything.

interface PatrolCard { latinPamiri: string; cyrillicPamiri: string; russian: string; english: string; tajik: string; emoji: string }
interface Round { roundId: string; votesCount: boolean; waiting: number; cards: PatrolCard[] }
type Answer = "yes" | "no" | "skip";
type Feedback =
  | { kind: "known"; right: boolean | null; shownWasRight: boolean; meaning: { russian: string; english: string; tajik: string } | null }
  | { kind: "waiting" };
interface Result {
  knownTotal: number; knownAnswered: number; knownRight: number; perfect: boolean; xp: number;
  waitingAnswered: number; votesCounted: number; counted: boolean; canVote: boolean;
  decided: { word: string; decision: "approved" | "rejected"; agreed: boolean }[];
  stats: { rounds: number; votes: number; accuracy: number | null };
  user?: any;
}
export interface PatrolStats { rounds: number; votes: number; accuracy: number | null; waitingForYou: number }

const CHEERS = ["Отлично!", "В точку!", "Так держать!", "Зоркий глаз!", "Браво!"];

export default function PatrolPage() {
  // /patrol/<chapter>: a round with the words of one chapter of the learning path
  const params = useParams<{ topic?: string }>();
  const topic = params.topic ? decodeURIComponent(params.topic) : null;
  const { lang } = useLanguage();
  const topicName = topic ? getCategoryName(topic, lang) : null;
  const backHref = topic ? "/learn" : "/words";
  const { user, setUser } = useUser();
  const { toast } = useToast();
  const [round, setRound] = useState<Round | null>(null);
  const [index, setIndex] = useState(0);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [marks, setMarks] = useState<("right" | "wrong" | "skip" | "vote")[]>([]);
  const [result, setResult] = useState<Result | null>(null);

  const { data: stats } = useQuery<PatrolStats>({
    queryKey: ["/api/patrol/stats", topic],
    queryFn: async () => (await apiRequest("GET", `/api/patrol/stats${topic ? `?topic=${encodeURIComponent(topic)}` : ""}`)).json(),
    enabled: !!user,
  });

  const start = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/patrol/start", topic ? { topic } : {})).json() as Promise<Round>,
    onSuccess: (r) => {
      setRound(r); setIndex(0); setFeedback(null); setCombo(0); setBestCombo(0); setMarks([]); setResult(null);
    },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });

  const answer = useMutation({
    mutationFn: async (a: Answer) =>
      (await apiRequest("POST", `/api/patrol/${round!.roundId}/answer`, { index, answer: a })).json() as Promise<Feedback>,
    onSuccess: (f, a) => {
      setFeedback(f);
      if (f.kind === "known") {
        if (f.right === true) { setCombo((c) => { const n = c + 1; setBestCombo((b) => Math.max(b, n)); return n; }); setMarks((m) => [...m, "right"]); }
        else if (f.right === false) { setCombo(0); setMarks((m) => [...m, "wrong"]); }
        else setMarks((m) => [...m, "skip"]);
      } else {
        setMarks((m) => [...m, a === "skip" ? "skip" : "vote"]);
      }
    },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });

  const finish = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/patrol/${round!.roundId}/finish`)).json() as Promise<Result>,
    onSuccess: (r) => {
      setResult(r);
      if (r.user) setUser(r.user);
      queryClient.invalidateQueries({ queryKey: ["/api/patrol/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/checking"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/expert"] });
      refreshLearning();
      queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
    },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });

  const next = () => {
    if (!round) return;
    setFeedback(null);
    if (index + 1 >= round.cards.length) finish.mutate();
    else setIndex(index + 1);
  };

  // ── Start screen ──
  if (!round) {
    return (
      <div className="pt-16 pb-24 px-4 max-w-lg mx-auto space-y-5" data-testid="patrol-start">
        <BackToWords href={backHref} />
        <div className="text-center space-y-3 pt-2">
          <Barsik mood="cheer" size={110} className="mx-auto" />
          {topic && (
            <p className="text-sm font-bold text-primary" data-testid="patrol-topic">
              {CATEGORY_ICON[topic] ?? "⛺"} {topicName}
            </p>
          )}
          <h2 className="text-2xl font-bold flex items-center justify-center gap-1">
            🛡️ Словарный патруль
            <HelpTip title="Как играть">
              <p>10 карточек: шугнанское слово и значение. Верно ли значение?</p>
              <p className="mt-1">Часть слов уже точно есть в словаре — за них очки сразу, и они показывают, насколько хорошо вы знаете язык. Остальные слова ждут проверки.</p>
              <p className="mt-1">Если вы узнали знакомые слова, ваши ответы на новые слова станут голосами. XP за них придёт, когда сообщество решит так же.</p>
              <p className="mt-1">Не уверены — жмите «Не знаю». Это никогда не снимает очков.</p>
            </HelpTip>
          </h2>
          <p className="text-sm text-muted-foreground">
            {topic ? <>Слова этой темы: 10 карточек, около минуты.<br />Узнавайте знакомые слова — и ваш голос решает, какие новые слова темы войдут в словарь.</> : <>Помогите словарю: 10 карточек, около минуты.<br />Узнавайте слова — и ваш голос решает, какие новые слова войдут в словарь.</>}
          </p>
        </div>
        {stats && (
          <div className="grid grid-cols-3 gap-2 text-center" data-testid="patrol-stats">
            <Stat value={stats.rounds} label="раундов" />
            <Stat value={stats.accuracy === null ? "—" : `${Math.round(stats.accuracy * 100)}%`} label="меткость" />
            <Stat value={stats.votes} label="голосов в деле" />
          </div>
        )}
        {stats && stats.waitingForYou > 0 && (
          <p className="text-center text-sm">{topic ? "В этой теме вас ждут" : "Вас ждут"} <b>{stats.waitingForYou}</b> новых слов 👀</p>
        )}
        <Button className="w-full h-12 text-base rounded-2xl" onClick={() => start.mutate()} disabled={start.isPending} data-testid="patrol-go">
          {start.isPending ? "Готовим карточки…" : "В патруль!"}
        </Button>
      </div>
    );
  }

  // ── Results ──
  if (result) return <Results result={result} bestCombo={bestCombo} onAgain={() => start.mutate()} again={start.isPending} backHref={backHref} />;

  const card = round.cards[index];
  const primary = user?.preferredScript === "cyrillic" && card.cyrillicPamiri ? card.cyrillicPamiri : card.latinPamiri;
  const secondary = primary === card.latinPamiri ? card.cyrillicPamiri : card.latinPamiri;

  return (
    <div className="pt-16 pb-24 px-4 max-w-lg mx-auto space-y-4" data-testid="patrol-play">
      <div className="flex items-center gap-3 pt-2">
        <BackToWords compact href={backHref} />
        <div className="flex-1 flex gap-1" aria-label={`Карточка ${index + 1} из ${round.cards.length}`}>
          {round.cards.map((_, i) => (
            <div key={i} className={`h-2 flex-1 rounded-full ${
              marks[i] === "right" ? "bg-success" : marks[i] === "wrong" ? "bg-destructive/70" : marks[i] === "vote" ? "bg-primary" : marks[i] === "skip" ? "bg-muted-foreground/40" : i === index ? "bg-foreground/30" : "bg-muted"
            }`} />
          ))}
        </div>
        <span className={`text-sm font-bold w-12 text-right transition-transform ${combo >= 2 ? "scale-110 text-primary" : "text-muted-foreground"}`} data-testid="patrol-combo">
          {combo >= 2 ? `🔥×${combo}` : ""}
        </span>
      </div>

      <SwipeCard
        key={index}
        disabled={!!feedback || answer.isPending}
        onSwipe={(a) => answer.mutate(a)}
      >
        <div className="text-center space-y-3 py-6">
          {card.emoji && <div className="text-5xl" aria-hidden="true">{card.emoji}</div>}
          <p className="text-3xl font-bold word-text" data-testid="patrol-word">{cap(primary)}</p>
          {secondary && <p className="text-sm text-muted-foreground -mt-2">{cap(secondary)}</p>}
          <div className="text-muted-foreground text-xs">значит</div>
          <p className="text-xl font-semibold" data-testid="patrol-meaning">«{cap(card.russian)}»</p>
          <p className="text-sm text-muted-foreground">{card.english}{card.tajik && ` · ${card.tajik}`}</p>
        </div>
      </SwipeCard>

      {feedback ? (
        <FeedbackPanel feedback={feedback} combo={combo} onNext={next} last={index + 1 >= round.cards.length} finishing={finish.isPending} />
      ) : (
        <div className="grid grid-cols-3 gap-2">
          <Button variant="outline" className="h-14 rounded-2xl border-destructive/40 text-destructive flex-col gap-0" disabled={answer.isPending} onClick={() => answer.mutate("no")} data-testid="patrol-no">
            <X size={20} /> <span className="text-xs">Неверно</span>
          </Button>
          <Button variant="ghost" className="h-14 rounded-2xl flex-col gap-0 text-muted-foreground" disabled={answer.isPending} onClick={() => answer.mutate("skip")} data-testid="patrol-skip">
            <span className="text-lg leading-none">🤷</span> <span className="text-xs">Не знаю</span>
          </Button>
          <Button variant="outline" className="h-14 rounded-2xl border-success/50 text-success flex-col gap-0" disabled={answer.isPending} onClick={() => answer.mutate("yes")} data-testid="patrol-yes">
            <Check size={20} /> <span className="text-xs">Верно</span>
          </Button>
        </div>
      )}
      {!feedback && <p className="text-center text-xs text-muted-foreground">Можно смахнуть карточку: вправо — верно, влево — неверно</p>}
      {!round.votesCount && index === 0 && !feedback && (
        <p className="text-center text-xs text-muted-foreground">Это тренировочный раунд. Пройдите один урок — и ваши ответы начнут помогать словарю.</p>
      )}
    </div>
  );
}

function BackToWords({ compact = false, href }: { compact?: boolean; href: string }) {
  const label = href === "/learn" ? "К урокам" : "Слова";
  return (
    <Link href={href}>
      <button className="flex items-center gap-1 text-sm text-muted-foreground" aria-label={label}>
        <ArrowLeft size={16} /> {!compact && label}
      </button>
    </Link>
  );
}

function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card/60 py-2">
      <p className="text-lg font-bold">{value}</p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}

/** A card that can be dragged: right = "верно", left = "неверно" */
function SwipeCard({ children, onSwipe, disabled }: { children: React.ReactNode; onSwipe: (a: Answer) => void; disabled: boolean }) {
  const [dx, setDx] = useState(0);
  const startX = useRef<number | null>(null);
  const end = () => {
    if (startX.current === null) return;
    startX.current = null;
    if (dx > 90) onSwipe("yes");
    else if (dx < -90) onSwipe("no");
    setDx(0);
  };
  const tint = dx > 40 ? "border-success" : dx < -40 ? "border-destructive" : "border-border";
  return (
    <div
      className={`rounded-3xl border-2 ${tint} bg-card shadow-sm select-none touch-pan-y transition-colors`}
      style={{ transform: `translateX(${dx}px) rotate(${dx / 25}deg)`, transition: startX.current === null ? "transform .2s" : "none" }}
      onPointerDown={(e) => { if (!disabled) { startX.current = e.clientX; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); } }}
      onPointerMove={(e) => { if (startX.current !== null) setDx(e.clientX - startX.current); }}
      onPointerUp={end}
      onPointerCancel={() => { startX.current = null; setDx(0); }}
    >
      {children}
    </div>
  );
}

function FeedbackPanel({ feedback, combo, onNext, last, finishing }: { feedback: Feedback; combo: number; onNext: () => void; last: boolean; finishing: boolean }) {
  const cheer = useMemo(() => CHEERS[Math.floor(Math.random() * CHEERS.length)], []);
  let mood: Mood = "think", title = "", body: React.ReactNode = null, tone = "bg-muted/60";
  if (feedback.kind === "waiting") {
    mood = "happy"; title = "🗳️ Ответ записан"; tone = "bg-primary/10";
    body = "Это новое слово на проверке. Если вы узнали знакомые слова раунда, ваш ответ станет голосом, а XP придёт, когда сообщество решит так же.";
  } else if (feedback.right === true) {
    mood = "cheer"; title = combo >= 3 ? `${cheer} Серия ×${combo} 🔥` : `🎯 ${cheer}`; tone = "bg-success/15";
    body = feedback.shownWasRight ? "Это знакомое слово, и значение верное." : <>Значение было не то. Это слово значит «{cap(feedback.meaning?.russian ?? "")}».</>;
  } else if (feedback.right === false) {
    mood = "think"; title = "Почти!"; tone = "bg-destructive/10";
    body = <>Это слово из словаря, оно значит «{cap(feedback.meaning?.russian ?? "")}». Теперь вы знаете!</>;
  } else {
    mood = "idle"; title = "Хорошо, что честно 👍"; tone = "bg-muted/60";
    body = <>Это слово из словаря, оно значит «{cap(feedback.meaning?.russian ?? "")}».</>;
  }
  return (
    <div className={`rounded-2xl ${tone} p-3 flex items-start gap-3`} data-testid="patrol-feedback">
      <Barsik mood={mood} size={52} className="shrink-0" />
      <div className="flex-1 space-y-2">
        <p className="font-bold">{title}</p>
        <p className="text-sm">{body}</p>
        <Button className="w-full rounded-xl" onClick={onNext} disabled={finishing} data-testid="patrol-next">
          {last ? (finishing ? "Считаем…" : "Итоги") : "Дальше"}
        </Button>
      </div>
    </div>
  );
}

function Results({ result, bestCombo, onAgain, again, backHref }: { result: Result; bestCombo: number; onAgain: () => void; again: boolean; backHref: string }) {
  const r = result;
  const accepted = r.decided.filter((d) => d.decision === "approved");
  const mood: Mood = r.counted || r.perfect ? "cheer" : "happy";
  return (
    <div className="pt-16 pb-24 px-4 max-w-lg mx-auto space-y-4" data-testid="patrol-results">
      {(r.perfect || accepted.length > 0) && <Confetti />}
      <div className="text-center space-y-2 pt-2">
        <Barsik mood={mood} size={100} className="mx-auto" />
        <h2 className="text-2xl font-bold">{r.perfect ? "Идеальный патруль! 🏆" : r.counted ? "Патруль завершён! 🛡️" : "Хорошая тренировка! 💪"}</h2>
        {r.xp > 0 && <p className="text-lg font-semibold text-primary" data-testid="patrol-xp">+{r.xp} XP</p>}
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat value={`${r.knownRight}/${r.knownTotal}`} label="знакомых слов" />
        <Stat value={r.votesCounted} label="голосов засчитано" />
        <Stat value={bestCombo ? `×${bestCombo}` : "—"} label="лучшая серия" />
      </div>

      <div className="rounded-2xl border border-border bg-card/60 p-3 text-sm space-y-1.5" data-testid="patrol-verdict">
        {!r.canVote ? (
          <p>Пройдите один урок — и в следующем патруле ваши ответы станут голосами за новые слова.</p>
        ) : r.waitingAnswered === 0 ? (
          <p>В этом раунде вы не голосовали за новые слова. Всё честно — «Не знаю» тоже помогает.</p>
        ) : r.counted ? (
          <p>Вы узнали знакомые слова, поэтому ваши ответы на {r.waitingAnswered} {plural(r.waitingAnswered, "новое слово", "новых слова", "новых слов")} стали голосами. XP за них придёт, когда сообщество решит так же — смотрите «Мои».</p>
        ) : (
          <p>В этот раз знакомые слова не сошлись, поэтому ответы на новые слова остались тренировкой и не пошли в голоса. Ничего страшного — в следующем раунде будут другие слова!</p>
        )}
        {accepted.map((d) => (
          <p key={d.word} className="font-semibold text-success">🎉 «{cap(d.word)}» принято в словарь — ваш голос помог!</p>
        ))}
        {r.decided.filter((d) => d.decision === "rejected").map((d) => (
          <p key={d.word} className="text-muted-foreground">«{cap(d.word)}» сообщество решило убрать.</p>
        ))}
        {r.stats.accuracy !== null && (
          <p className="text-muted-foreground">Ваша меткость в патруле: <b className="text-foreground">{Math.round(r.stats.accuracy * 100)}%</b></p>
        )}
      </div>

      <Button className="w-full h-12 text-base rounded-2xl" onClick={onAgain} disabled={again} data-testid="patrol-again">
        {again ? "Готовим карточки…" : "Ещё раунд"}
      </Button>
      <Link href={backHref}><Button variant="ghost" className="w-full">{backHref === "/learn" ? "К урокам" : "К словам"}</Button></Link>
    </div>
  );
}

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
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
