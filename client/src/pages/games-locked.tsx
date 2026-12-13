import { Link, useLocation } from "wouter";
import { ArrowLeft } from "lucide-react";
import { Barsik } from "@/components/Barsik";
import { goToLoginThenBack } from "@/lib/word-games";
import { useLanguage } from "@/contexts/LanguageContext";

/** What a signed-out visitor sees on the game pages: games open after sign-up */

export default function GamesLockedPage() {
  const [location, navigate] = useLocation();
  const { l } = useLanguage();
  const open = (mode: "register" | "login") => {
    goToLoginThenBack(location, mode);
    navigate("/login");
  };

  return (
    <div className="pt-4 pb-8 px-4 max-w-lg mx-auto flex flex-col min-h-[100dvh]" data-testid="page-games-locked">
      <header className="flex items-center h-8">
        <Link href="/">
          <span className="flex items-center gap-1.5 text-sm font-bold text-muted-foreground cursor-pointer" data-testid="link-games-locked-back">
            <ArrowLeft size={18} /> {l("Назад", "Back")}
          </span>
        </Link>
      </header>

      <div className="flex-1 flex flex-col items-center justify-center text-center py-6">
        <Barsik mood="happy" size={92} />
        <p className="mono-label mt-3">{l("Игры Deve", "Deve games")}</p>
        <h1 className="font-display font-black text-[30px] leading-tight mt-1">
          {l("Игры открываются", "Games open")} <span className="text-flame">{l("после регистрации", "after you sign up")}</span>
        </h1>
        <p className="text-muted-foreground mt-2 max-w-xs">
          {l(
            "Зарегистрируйся за минуту, и Барсик пустит тебя играть. После входа ты сразу вернёшься к игре.",
            "Sign up in a minute and Barsik will let you play. After you log in, you go straight back to the game.",
          )}
        </p>

        <div className="w-full mt-5 space-y-2.5 text-left">
          <div className="tile px-4 py-3 flex items-center gap-3">
            <span className="text-[34px] leading-none" aria-hidden="true">🐍</span>
            <span className="min-w-0">
              <span className="block font-display font-black">{l("Змейка", "Word Snake")}</span>
              <span className="block text-sm text-muted-foreground">{l("Собирай буквы шугнанского слова змейкой", "Eat the letters of a Shugni word with your snake")}</span>
            </span>
            <span className="ml-auto text-lg" aria-hidden="true">🔒</span>
          </div>
          <div className="tile px-4 py-3 flex items-center gap-3">
            <span className="text-[34px] leading-none game-bob" aria-hidden="true">🎈</span>
            <span className="min-w-0">
              <span className="block font-display font-black">{l("Шарики", "Balloons")}</span>
              <span className="block text-sm text-muted-foreground">{l("Лопай шарики с нужным шугнанским словом", "Pop the balloons with the right Shugni word")}</span>
            </span>
            <span className="ml-auto text-lg" aria-hidden="true">🔒</span>
          </div>
          <div className="tile px-4 py-3 flex items-center gap-3">
            <span className="text-[34px] leading-none" aria-hidden="true">⏱</span>
            <span className="min-w-0">
              <span className="block font-display font-black">{l("Минута слов", "Word Minute")}</span>
              <span className="block text-sm text-muted-foreground">{l("Сколько слов угадаешь за 60 секунд?", "How many words can you get in 60 seconds?")}</span>
            </span>
            <span className="ml-auto text-lg" aria-hidden="true">🔒</span>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <button className="btn-3d btn-apricot w-full h-14 font-display font-black text-lg" onClick={() => open("register")} data-testid="button-games-locked-register">
          {l("Зарегистрироваться", "Sign up")}
        </button>
        <button className="btn-3d btn-snow w-full h-12 font-bold" onClick={() => open("login")} data-testid="button-games-locked-login">
          {l("У меня уже есть аккаунт", "I already have an account")}
        </button>
      </div>
    </div>
  );
}
