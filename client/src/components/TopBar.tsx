import { Link } from "wouter";
import { Shield, Flame, Globe } from "lucide-react";
import { AppIcon } from "./AppIcon";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useLearning } from "@/hooks/use-learning";
import { Explain } from "./HelpTip";

export function TopBar() {
  const { user } = useUser();
  const { lang, toggleLang, l } = useLanguage();
  const { data: learning } = useLearning();

  if (!user) return null;
  const streak = learning?.streak ?? user.currentStreak;
  const studied = learning?.studiedToday ?? false;

  return (
    <header className="fixed top-0 left-0 right-0 z-50 border-b border-border">
      <div className="flex items-center justify-between h-14 max-w-lg mx-auto px-3 gap-2">
        <Link href="/learn">
          <span className="flex items-center gap-2 cursor-pointer text-foreground" data-testid="logo-link" aria-label="Deve">
            <AppIcon size={28} />
            <span className="font-display font-black text-[17px] tracking-tight">Deve</span>
          </span>
        </Link>

        <div className="flex items-center gap-1.5">
          <Explain
            title={l(`${streak} ${daysWord(streak)} подряд`, `${streak} days in a row`)}
            text={studied
              ? l("Столько дней подряд вы учитесь. Сегодня огонёк уже горит — молодец!", "How many days in a row you've studied. The flame is lit today, well done!")
              : l("Столько дней подряд вы учитесь. Пройдите один урок сегодня, чтобы огонёк загорелся.", "How many days in a row you've studied. Do one lesson today to light the flame.")}
            className={`flex items-center gap-1 h-9 px-3 rounded-full text-base font-extrabold whitespace-nowrap ${studied ? "text-primary glow-text" : "text-muted-foreground"}`}
            testId="text-streak"
          >
            <Flame size={19} fill={studied ? "currentColor" : "none"} />
            {streak}
          </Explain>
          <button
            onClick={toggleLang}
            className="h-9 px-2.5 rounded-full text-sm font-bold text-muted-foreground hover:text-foreground flex items-center gap-1 border border-border"
            data-testid="lang-toggle"
            title={l("Язык: русский, шугнанский, тоҷикӣ, English", "Language: Russian, Shugni, Tajik, English")}
            aria-label={l("Сменить язык", "Change language")}
          >
            <Globe size={15} />
            {lang === "ru" ? "РУ" : lang === "sgh" ? "ШУ" : lang === "tj" ? "ТҶ" : "EN"}
          </button>
          {user.role === "moderator" && (
            <Link href="/mod">
              <button className="h-8 w-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground" data-testid="mod-link" aria-label={l("Модерация", "Moderation")}>
                <Shield size={16} />
              </button>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

/** 1 день, 2 дня, 5 дней */
function daysWord(n: number): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "день";
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "дня";
  return "дней";
}
