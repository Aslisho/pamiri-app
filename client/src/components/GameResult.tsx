import { Link } from "wouter";
import { Share2, RotateCcw } from "lucide-react";
import type { Word } from "@shared/schema";
import { Barsik } from "@/components/Barsik";
import { meaningOf, wordsLabel, ROUND_SECONDS } from "@/lib/word-games";

/** End of a timed word game: score, record, the words met, share and play again */
export function GameResult(props: {
  score: number;
  best: number;
  newBest: boolean;
  found: Word[];
  missed: Word[];
  missedTitle: string;
  lang: string;
  isLoggedIn: boolean;
  onShare: () => void;
  onAgain: () => void;
  testid: string;
}) {
  const { score, best, newBest, found, missed, lang } = props;
  const unique = (ws: Word[]) => Array.from(new Map(ws.map((w) => [w.id, w])).values());
  const chips = (ws: Word[], max: number) => (
    <div className="flex flex-wrap gap-1.5">
      {unique(ws).slice(0, max).map((w) => (
        <span key={w.id} className="rounded-full bg-muted/60 px-2.5 py-1 text-sm">
          <b className="word-text">{w.latinPamiri}</b> <span className="text-muted-foreground">{meaningOf(w, lang)}</span>
        </span>
      ))}
    </div>
  );

  return (
    <div className="flex-1 flex flex-col items-center text-center pt-6" data-testid={`${props.testid}-result`}>
      <Barsik mood={score > 0 ? "cheer" : "sad"} size={84} />
      <p className="mono-label mt-2">Время вышло</p>
      <p className="font-display font-black text-[56px] leading-none text-flame glow-text mt-1" data-testid={`text-${props.testid}-final`}>{score}</p>
      <p className="font-bold">{wordsLabel(score)} за {ROUND_SECONDS} секунд</p>
      <p className="mono-label mt-1">{newBest ? "🏆 Новый рекорд!" : `Рекорд: ${best}`}</p>

      {found.length > 0 && (
        <div className="tile w-full mt-4 px-4 py-3 text-left">
          <p className="mono-label mb-2">Ты угадал(а)</p>
          {chips(found, 30)}
        </div>
      )}
      {missed.length > 0 && (
        <div className="tile w-full mt-2 px-4 py-3 text-left">
          <p className="mono-label mb-2">{props.missedTitle}</p>
          {chips(missed, 12)}
        </div>
      )}

      <div className="w-full mt-5 space-y-2">
        <button className="btn-3d btn-apricot w-full h-12 flex items-center justify-center gap-2 font-display font-black" onClick={props.onShare} data-testid={`button-${props.testid}-share`}>
          <Share2 size={18} /> Поделиться результатом
        </button>
        <button className="btn-3d btn-snow w-full h-12 flex items-center justify-center gap-2 font-bold" onClick={props.onAgain} data-testid={`button-${props.testid}-again`}>
          <RotateCcw size={17} /> Ещё раз
        </button>
        <Link href="/games">
          <button className="btn-3d btn-snow w-full h-11 font-bold">Другие игры</button>
        </Link>
        {!props.isLoggedIn && (
          <Link href="/login">
            <button className="btn-3d btn-lapis w-full h-11 font-bold">Учить шугнанский</button>
          </Link>
        )}
      </div>
    </div>
  );
}
