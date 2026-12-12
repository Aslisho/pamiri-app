import { Link, useLocation } from "wouter";
import { ArrowLeft } from "lucide-react";
import { Barsik } from "@/components/Barsik";
import { goToLoginThenBack } from "@/lib/word-games";

/** What a signed-out visitor sees on the game pages: games open after sign-up */

export default function GamesLockedPage() {
  const [location, navigate] = useLocation();
  const open = (mode: "register" | "login") => {
    goToLoginThenBack(location, mode);
    navigate("/login");
  };

  return (
    <div className="pt-4 pb-8 px-4 max-w-lg mx-auto flex flex-col min-h-[100dvh]" data-testid="page-games-locked">
      <header className="flex items-center h-8">
        <Link href="/">
          <span className="flex items-center gap-1.5 text-sm font-bold text-muted-foreground cursor-pointer" data-testid="link-games-locked-back">
            <ArrowLeft size={18} /> Назад
          </span>
        </Link>
      </header>

      <div className="flex-1 flex flex-col items-center justify-center text-center py-6">
        <Barsik mood="happy" size={92} />
        <p className="mono-label mt-3">Игры Deve</p>
        <h1 className="font-display font-black text-[30px] leading-tight mt-1">
          Игры открываются <span className="text-flame">после регистрации</span>
        </h1>
        <p className="text-muted-foreground mt-2 max-w-xs">
          Зарегистрируйся за минуту, и Барсик пустит тебя играть. После входа ты сразу вернёшься к игре.
        </p>

        <div className="w-full mt-5 space-y-2.5 text-left">
          <div className="tile px-4 py-3 flex items-center gap-3">
            <span className="text-[34px] leading-none game-bob" aria-hidden="true">🎈</span>
            <span className="min-w-0">
              <span className="block font-display font-black">Шарики</span>
              <span className="block text-sm text-muted-foreground">Лопай шарики с нужным шугнанским словом</span>
            </span>
            <span className="ml-auto text-lg" aria-hidden="true">🔒</span>
          </div>
          <div className="tile px-4 py-3 flex items-center gap-3">
            <span className="text-[34px] leading-none" aria-hidden="true">⏱</span>
            <span className="min-w-0">
              <span className="block font-display font-black">Минута слов</span>
              <span className="block text-sm text-muted-foreground">Сколько слов угадаешь за 60 секунд?</span>
            </span>
            <span className="ml-auto text-lg" aria-hidden="true">🔒</span>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <button className="btn-3d btn-apricot w-full h-14 font-display font-black text-lg" onClick={() => open("register")} data-testid="button-games-locked-register">
          Зарегистрироваться
        </button>
        <button className="btn-3d btn-snow w-full h-12 font-bold" onClick={() => open("login")} data-testid="button-games-locked-login">
          У меня уже есть аккаунт
        </button>
      </div>
    </div>
  );
}
