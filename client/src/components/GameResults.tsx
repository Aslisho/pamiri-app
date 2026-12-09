import { useMemo, type ReactNode } from "react";
import { Link } from "wouter";
import { cap } from "@/lib/utils";
import { Barsik } from "@/components/Barsik";

// The end of a word game round (Barsik's climb, Barsik's flight): what you
// scored, and what happened to your answers on new community words.

export interface GameResult {
  knownTotal: number; knownAnswered: number; knownRight: number; perfect: boolean; xp: number;
  waitingAnswered: number; votesCounted: number; counted: boolean; canVote: boolean;
  decided: { word: string; decision: "approved" | "rejected"; agreed: boolean }[];
  stats: { rounds: number; votes: number; accuracy: number | null; bestClimb: number; bestFlight: number };
  user?: any;
}

export function GameTile({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="tile py-2 text-center">
      <p className="text-lg font-black">{value}</p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}

export function GameResults({ result: r, title, tiles, lines, onAgain, again, backHref, backLabel, testId }: {
  result: GameResult; title: string; tiles: { value: ReactNode; label: string }[]; lines?: ReactNode;
  onAgain: () => void; again: boolean; backHref: string; backLabel: string; testId: string;
}) {
  const accepted = r.decided.filter((d) => d.decision === "approved");
  const great = r.knownTotal > 0 && r.knownRight === r.knownTotal;
  return (
    <div className="fixed inset-0 z-[60] lesson-bg overflow-y-auto" data-testid={testId}>
      {(great || accepted.length > 0) && <Confetti />}
      <div className="max-w-lg mx-auto px-5 pt-12 pb-10 text-center space-y-4">
        <Barsik mood={great ? "cheer" : "happy"} size={130} className="mx-auto" />
        <h1 className="font-display font-black text-3xl">{title}</h1>
        <div className="grid grid-cols-3 gap-2">{tiles.map((t) => <GameTile key={t.label} {...t} />)}</div>
        <div className="tile p-3 text-sm text-left space-y-1.5" data-testid={`${testId}-verdict`}>
          {lines}
          {!r.canVote ? (
            <p>Пройдите один урок — и в игре появятся светящиеся ✨ новые слова, которые вы сможете проверить.</p>
          ) : r.waitingAnswered === 0 ? (
            <p>В этот раз вы не голосовали за новые слова. «Не знаю» — тоже честный ответ!</p>
          ) : r.counted ? (
            <p>Вы уверенно узнавали знакомые слова, поэтому ваши ответы на {r.waitingAnswered} новых слов стали голосами. XP за них придёт, когда сообщество решит так же — смотрите «Мои» на странице Слова.</p>
          ) : (
            <p>Знакомые слова в этот раз не сошлись, поэтому ответы на новые слова остались тренировкой. Ничего страшного — попробуйте ещё раз!</p>
          )}
          {accepted.map((d) => <p key={d.word} className="font-semibold text-success">🎉 «{cap(d.word)}» принято в словарь — ваш голос помог!</p>)}
        </div>
        <button className="btn-3d btn-apricot w-full h-14 text-lg" onClick={onAgain} disabled={again} data-testid={`${testId}-again`}>
          {again ? "Готовим…" : "Ещё раз"}
        </button>
        <Link href={backHref}><button className="btn-3d btn-snow w-full h-12">{backLabel}</button></Link>
      </div>
    </div>
  );
}

export function Confetti() {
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
