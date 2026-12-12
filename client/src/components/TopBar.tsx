import { Link } from "wouter";
import { Moon, Sun, Shield, Flame, Mountain } from "lucide-react";
import { AppIcon } from "./AppIcon";
import { useUser } from "@/contexts/UserContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useLearning } from "@/hooks/use-learning";
import { altitudeFromXp, formatMetres } from "@/lib/climb";
import { Explain } from "./HelpTip";

export function TopBar() {
  const { user } = useUser();
  const { theme, toggleTheme } = useTheme();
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
            title={l(`Серия: ${streak} дн.`, `Streak: ${streak} days`)}
            text={studied
              ? l("Сколько дней подряд вы занимаетесь. Сегодня вы уже занимались — огонёк горит.", "How many days in a row you've studied. You've studied today, so the flame is lit.")
              : l("Сколько дней подряд вы занимаетесь. Пройдите урок сегодня, чтобы серия не прервалась.", "How many days in a row you've studied. Do a lesson today to keep your streak.")}
            className={`flex items-center gap-1 h-8 px-2.5 rounded-full text-sm font-extrabold whitespace-nowrap ${studied ? "text-primary glow-text" : "text-muted-foreground"}`}
            testId="text-streak"
          >
            <Flame size={17} fill={studied ? "currentColor" : "none"} />
            {streak}
          </Explain>
          <Explain
            title={l("Высота — ваш опыт", "Altitude is your experience")}
            text={l("За каждый урок и проверенное слово вы получаете опыт (XP) и поднимаетесь выше по тропе: от Хорога к пику Исмоили Сомони. Новые темы открываются по пути.", "Every lesson and checked word gives you experience (XP) and takes you higher up the trail, from Khorog to Ismoil Somoni Peak. New topics open along the way.")}
            className="flex items-center gap-1 h-8 px-2.5 rounded-full text-sm font-extrabold text-accent whitespace-nowrap"
            testId="text-altitude"
          >
            <Mountain size={16} />
            {formatMetres(altitudeFromXp(user.totalXp))}
          </Explain>

          <button
            onClick={toggleLang}
            className="h-8 px-2 rounded-full text-xs font-bold text-muted-foreground hover:text-foreground"
            data-testid="lang-toggle"
            title={l("Язык интерфейса: русский, шугнанский, тоҷикӣ, English", "Screen language: Russian, Shugni, Tajik, English")}
            aria-label={l("Сменить язык интерфейса", "Change interface language")}
          >
            {lang === "ru" ? "РУ" : lang === "sgh" ? "ШУ" : lang === "tj" ? "ТҶ" : "EN"}
          </button>
          <button
            onClick={toggleTheme}
            className="h-8 w-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground"
            data-testid="theme-toggle"
            aria-label={theme === "dark" ? l("Дневная тема", "Day theme") : l("Ночная тема", "Night theme")}
          >
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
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
