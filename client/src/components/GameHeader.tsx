import { Link } from "wouter";
import { ArrowLeft, Timer } from "lucide-react";
import { ROUND_SECONDS } from "@/lib/word-games";
import { useLanguage } from "@/contexts/LanguageContext";

/** Top of a word game: back to Learn (or the Games page before sign-up), and the score and clock while playing */
export function GameHeader(props: { playing: boolean; score: number; timeLeft: number; isLoggedIn: boolean; testid: string; icon: string }) {
  const { playing, score, timeLeft } = props;
  const { l } = useLanguage();
  return (
    <>
      <header className="flex items-center justify-between h-8">
        {/* Signed in, games live in the Play row on Learn (13 Dec 2026) */}
        <Link href={props.isLoggedIn ? "/learn" : "/games"}>
          <span className="flex items-center gap-1.5 text-sm font-bold text-muted-foreground cursor-pointer" data-testid={`link-${props.testid}-back`}>
            <ArrowLeft size={18} /> {props.isLoggedIn ? l("Учить", "Learn") : l("Игры", "Games")}
          </span>
        </Link>
        {playing ? (
          <div className="flex items-center gap-3">
            <span className="font-display font-black text-lg" data-testid={`text-${props.testid}-score`}>{props.icon} {score}</span>
            <span className={`flex items-center gap-1 font-display font-black text-lg tabular-nums ${timeLeft < 10 ? "text-red-400" : ""}`} data-testid={`text-${props.testid}-time`}>
              <Timer size={18} /> {Math.ceil(timeLeft)}
            </span>
          </div>
        ) : !props.isLoggedIn ? (
          <Link href="/login"><span className="text-sm font-bold text-primary cursor-pointer">{l("Войти", "Log in")}</span></Link>
        ) : null}
      </header>
      {playing && (
        <div className="mt-2 h-1.5 rounded-full bg-muted overflow-hidden" aria-hidden="true">
          <div className="h-full bg-gradient-to-r from-orange-400 to-amber-500" style={{ width: `${Math.min(100, (timeLeft / ROUND_SECONDS) * 100)}%` }} />
        </div>
      )}
    </>
  );
}
