import { Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { useUser } from "@/contexts/UserContext";
import { Barsik } from "@/components/Barsik";

/** "Что нового": what this release brings, in plain words, with the games as the way out */

const UPDATES = [
  {
    icon: "🎈",
    title: "Игры со словами",
    text: "Новый раздел «Игры». В «Шариках» лопай шарик с нужным шугнанским словом, в «Минуте слов» угадывай значения на время. Побей свой рекорд и отправь друзьям.",
    accent: true,
  },
  {
    icon: "✅",
    title: "Честная проверка слов",
    text: "Голоса за слова считаются точно, даже когда голосуют сразу многие. Ни одно слово не теряется и не зависает на проверке.",
  },
  {
    icon: "🇹🇯",
    title: "Таджикский перевод сам",
    text: "Новые слова сами получают значение на таджикском вскоре после добавления. То, что кто-то написал вручную, не заменяется.",
  },
  {
    icon: "📲",
    title: "Deve на главном экране",
    text: "Кнопка «Установить Deve» ставит приложение на телефон в одно касание. Открывается как обычное приложение.",
  },
  {
    icon: "🛠",
    title: "Без вылетов",
    text: "Страницы больше не ломаются после обновления и когда браузер переводит страницу.",
  },
  {
    icon: "🔑",
    title: "Понятный вход",
    text: "Если войти не получилось, Deve говорит, что именно не так, а не всегда «неверный пароль».",
  },
];

export default function WhatsNewPage() {
  const { isLoggedIn } = useUser();
  return (
    <div className={`${isLoggedIn ? "pt-16 pb-24" : "pt-4 pb-8"} px-4 max-w-lg mx-auto flex flex-col min-h-[100dvh]`} data-testid="page-whats-new">
      <header className="flex items-center justify-between h-8">
        <Link href="/">
          <span className="flex items-center gap-1.5 text-sm font-bold text-muted-foreground cursor-pointer" data-testid="link-whats-new-back">
            <ArrowLeft size={18} /> Назад
          </span>
        </Link>
        {!isLoggedIn && (
          <Link href="/login"><span className="text-sm font-bold text-primary cursor-pointer">Войти</span></Link>
        )}
      </header>

      <div className="flex items-end gap-3 mt-4">
        <div className="min-w-0 flex-1">
          <p className="mono-label">Обновление Deve</p>
          <h1 className="font-display font-black text-[34px] leading-tight">
            Что <span className="text-flame">нового</span>
          </h1>
          <p className="text-muted-foreground text-sm mt-1">Учить шугнанский стало веселее, а приложение работает надёжнее.</p>
        </div>
        <Barsik mood="cheer" size={76} />
      </div>

      <div className="mt-5 space-y-2.5">
        {UPDATES.map((u) => (
          <div
            key={u.title}
            className={`tile px-4 py-3.5 flex gap-3.5 ${u.accent ? "border-primary/50 shadow-[0_0_24px_rgba(249,115,22,.2)]" : ""}`}
            data-testid="whats-new-item"
          >
            <span className={`text-[30px] leading-none shrink-0 pt-0.5 ${u.accent ? "game-bob" : ""}`} aria-hidden="true">{u.icon}</span>
            <span className="min-w-0">
              <span className="block font-display font-black text-[16px]">{u.title}</span>
              <span className="block text-sm text-muted-foreground mt-0.5">{u.text}</span>
            </span>
          </div>
        ))}
      </div>

      <div className="mt-auto pt-6 space-y-2">
        <Link href="/games">
          <button className="btn-3d btn-apricot w-full h-14 font-display font-black text-lg" data-testid="button-whats-new-games">
            🎈 Попробовать игры
          </button>
        </Link>
        {!isLoggedIn && (
          <Link href="/login">
            <button className="btn-3d btn-snow w-full h-12 font-bold">Учить шугнанский</button>
          </Link>
        )}
      </div>
    </div>
  );
}
