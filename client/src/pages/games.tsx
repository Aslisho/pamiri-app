import { Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { useUser } from "@/contexts/UserContext";
import { Barsik } from "@/components/Barsik";
import { useLanguage } from "@/contexts/LanguageContext";

/** The Games page: quick word games, open without signing in */

const GAMES = [
  {
    href: "/snake",
    testid: "snake",
    icon: "🐍",
    title: ["Змейка", "Word Snake"],
    text: ["Веди змейку и собирай буквы шугнанского слова по порядку.", "Steer the snake and eat the letters of a Shugni word in order."],
    best: "deve-snake-best",
    glow: "rgba(34,197,94,.22)",
  },
  {
    href: "/balloons",
    testid: "balloons",
    icon: "🎈",
    title: ["Шарики", "Balloons"],
    text: ["Шарики со словами летят вверх. Лопни тот, что подходит к значению.", "Word balloons float up. Pop the one that matches the meaning."],
    best: "deve-balloons-best",
    glow: "rgba(249,115,22,.22)",
  },
  {
    href: "/challenge",
    testid: "challenge",
    icon: "⏱",
    title: ["Минута слов", "Word Minute"],
    text: ["Шугнанское слово и четыре ответа. Сколько угадаешь за минуту?", "A Shugni word and four answers. How many can you get in a minute?"],
    best: "deve-challenge-best",
    glow: "rgba(139,92,246,.22)",
  },
];

function bestOf(key: string) {
  try { return Number(localStorage.getItem(key) || 0) || 0; } catch { return 0; }
}

export default function GamesPage() {
  const { isLoggedIn } = useUser();
  const { l } = useLanguage();
  return (
    <div className={`${isLoggedIn ? "pt-16 pb-24" : "pt-4 pb-8"} px-4 max-w-lg mx-auto`} data-testid="page-games">
      {!isLoggedIn && (
        <header className="flex items-center justify-between h-8">
          <Link href="/">
            <span className="flex items-center gap-1.5 text-sm font-bold text-muted-foreground cursor-pointer" data-testid="link-games-back">
              <ArrowLeft size={18} /> {l("Назад", "Back")}
            </span>
          </Link>
          <Link href="/login"><span className="text-sm font-bold text-primary cursor-pointer">{l("Войти", "Log in")}</span></Link>
        </header>
      )}

      <div className="flex items-end gap-3 mt-4">
        <div className="min-w-0 flex-1">
          <p className="mono-label">{l("Шугнанский играючи", "Shugni, the fun way")}</p>
          <h1 className="font-display font-black text-[34px] leading-tight">{l("Игры", "Games")}</h1>
          <p className="text-muted-foreground text-sm mt-1">{l("Минута на игру. Побей свой рекорд и отправь друзьям.", "One minute per game. Beat your best and send it to friends.")}</p>
        </div>
        <Barsik mood="happy" size={72} />
      </div>

      <div className="mt-5 space-y-3">
        {GAMES.map((g) => {
          const best = bestOf(g.best);
          return (
            <Link key={g.href} href={g.href}>
              <div
                className="tile px-4 py-4 flex items-center gap-4 cursor-pointer border-primary/40 mb-3"
                style={{ boxShadow: `0 0 26px ${g.glow}` }}
                data-testid={`link-games-${g.testid}`}
              >
                <span className="text-[44px] leading-none game-bob shrink-0" aria-hidden="true">{g.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display font-black text-lg">{l(g.title[0], g.title[1])}</span>
                  <span className="block text-sm text-muted-foreground">{l(g.text[0], g.text[1])}</span>
                  {best > 0 && <span className="block text-sm font-bold text-primary mt-1">{l("Рекорд", "Best")}: {best}</span>}
                </span>
                <span className="btn-3d btn-apricot h-11 px-4 flex items-center text-base font-black shrink-0">▶ {l("Играть", "Play")}</span>
              </div>
            </Link>
          );
        })}
      </div>

      {isLoggedIn && (
        <Link href="/ranks">
          <button className="btn-3d btn-snow w-full h-14 flex items-center justify-center gap-2 text-base font-bold mb-3" data-testid="games-leaderboard">
            🏆 {l("Таблица лидеров", "Leaderboard")}
          </button>
        </Link>
      )}

      <Link href="/new">
        <span className="mt-2 flex items-center justify-center gap-1.5 text-sm font-bold text-primary cursor-pointer" data-testid="link-games-whats-new">
          ✨ {l("Что нового в обновлении", "What's new in this update")}
        </span>
      </Link>
    </div>
  );
}
