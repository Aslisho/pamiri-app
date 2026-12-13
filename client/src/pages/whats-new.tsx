import { Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { useUser } from "@/contexts/UserContext";
import { Barsik } from "@/components/Barsik";
import { useLanguage } from "@/contexts/LanguageContext";

/** "Что нового": what this release brings, in plain words, with the games as the way out */

const UPDATES = [
  {
    icon: "🔎",
    title: ["Словарь: просто найдите слово", "Dictionary: just search"],
    text: [
      "Пишите слово на шугнанском, русском, тоҷикӣ или English — можно без особых букв. Сначала показываем самые проверенные слова. Нет слова? Добавьте его одним касанием.",
      "Type a word in Shugni, Russian, Tajik or English, special letters not needed. The best-checked words come first. Not there? Add it with one tap.",
    ],
    accent: true,
  },
  {
    icon: "🧘",
    title: ["Проще и спокойнее", "Simpler and calmer"],
    text: [
      "Внизу теперь четыре кнопки: Учить, Словарь, Добавить, Профиль. Язык, цвет и остальное — в Профиль → Настройки.",
      "Four buttons at the bottom now: Learn, Dictionary, Add, Profile. Language, colours and the rest are in Profile → Settings.",
    ],
  },
  {
    icon: "🎈",
    title: ["Игры со словами", "Word games"],
    text: [
      "«Шарики» и «Минута слов» теперь во вкладке «Учить», в ряду «Играть». Побей свой рекорд и отправь друзьям.",
      "Balloons and Word Minute are now in Learn, in the Play row. Beat your best and send it to friends.",
    ],
  },
  {
    icon: "✅",
    title: ["Честная проверка слов", "Fair word checks"],
    text: [
      "Голоса за слова считаются точно, даже когда голосуют сразу многие. Ни одно слово не теряется и не зависает на проверке.",
      "Votes on words are counted exactly, even when many people vote at once. No word gets lost or stuck in review.",
    ],
  },
  {
    icon: "🇹🇯",
    title: ["Таджикский перевод сам", "Tajik meanings on their own"],
    text: [
      "Новые слова сами получают значение на таджикском вскоре после добавления. То, что кто-то написал вручную, не заменяется.",
      "New words get a Tajik meaning on their own soon after they are added. Anything someone typed by hand is never replaced.",
    ],
  },
  {
    icon: "📲",
    title: ["Deve на главном экране", "Deve on your home screen"],
    text: [
      "Кнопка «Установить Deve» ставит приложение на телефон в одно касание. Открывается как обычное приложение.",
      "The Install Deve button puts the app on your phone in one tap. It opens like a normal app.",
    ],
  },
  {
    icon: "🔑",
    title: ["Понятный вход", "Clearer log in"],
    text: [
      "Если войти не получилось, Deve говорит, что именно не так, а не всегда «неверный пароль».",
      "If logging in fails, Deve tells you what exactly went wrong instead of always saying wrong password.",
    ],
  },
];

export default function WhatsNewPage() {
  const { isLoggedIn } = useUser();
  const { l } = useLanguage();
  return (
    <div className={`${isLoggedIn ? "pt-16 pb-24" : "pt-4 pb-8"} px-4 max-w-lg mx-auto flex flex-col min-h-[100dvh]`} data-testid="page-whats-new">
      <header className="flex items-center justify-between h-8">
        <Link href={isLoggedIn ? "/learn" : "/"}>
          <span className="flex items-center gap-1.5 text-sm font-bold text-muted-foreground cursor-pointer" data-testid="link-whats-new-back">
            <ArrowLeft size={18} /> {l("Назад", "Back")}
          </span>
        </Link>
        {!isLoggedIn && (
          <Link href="/login"><span className="text-sm font-bold text-primary cursor-pointer">{l("Войти", "Log in")}</span></Link>
        )}
      </header>

      <div className="flex items-end gap-3 mt-4">
        <div className="min-w-0 flex-1">
          <p className="mono-label">{l("Обновление Deve", "Deve update")}</p>
          <h1 className="font-display font-black text-[34px] leading-tight">
            {l("Что", "What's")} <span className="text-flame">{l("нового", "new")}</span>
          </h1>
          <p className="text-muted-foreground text-sm mt-1">{l("Учить шугнанский стало веселее.", "Learning Shugni just got more fun.")}</p>
        </div>
        <Barsik mood="cheer" size={76} />
      </div>

      <div className="mt-5 space-y-2.5">
        {UPDATES.map((u) => (
          <div
            key={u.title[0]}
            className={`tile px-4 py-3.5 flex gap-3.5 ${u.accent ? "border-primary/50 shadow-[0_0_24px_rgba(249,115,22,.2)]" : ""}`}
            data-testid="whats-new-item"
          >
            <span className={`text-[30px] leading-none shrink-0 pt-0.5 ${u.accent ? "game-bob" : ""}`} aria-hidden="true">{u.icon}</span>
            <span className="min-w-0">
              <span className="block font-display font-black text-[16px]">{l(u.title[0], u.title[1])}</span>
              <span className="block text-sm text-muted-foreground mt-0.5">{l(u.text[0], u.text[1])}</span>
            </span>
          </div>
        ))}
      </div>

      <div className="mt-auto pt-6 space-y-2">
        <Link href="/games">
          <button className="btn-3d btn-apricot w-full h-14 font-display font-black text-lg" data-testid="button-whats-new-games">
            🎈 {l("Попробовать игры", "Try the games")}
          </button>
        </Link>
        {!isLoggedIn && (
          <Link href="/login">
            <button className="btn-3d btn-snow w-full h-12 font-bold">{l("Учить шугнанский", "Learn Shugni")}</button>
          </Link>
        )}
      </div>
    </div>
  );
}
