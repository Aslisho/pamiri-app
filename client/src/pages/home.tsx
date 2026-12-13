import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { useLearning, AUTOSTART_KEY } from "@/hooks/use-learning";
import { DailyGoalCard } from "@/components/DailyGoal";
import { Flame, BookOpen, Globe, ChevronRight, Lock, Sparkles, Megaphone, RotateCcw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getXpForNextLevel, getXpForLevel, getCategoryName, type Word } from "@shared/schema";
import { useState } from "react";
import { apiRequest } from "@/lib/queryClient";
import { cap } from "@/lib/utils";
import { tr } from "@/lib/translations";


// Circular progress ring
function XpRing({ current, total }: { current: number; total: number }) {
  const pct = Math.min(1, current / total);
  const r = 28;
  const circ = 2 * Math.PI * r;
  const dash = pct * circ;
  return (
    <svg width="72" height="72" viewBox="0 0 72 72" className="-rotate-90">
      <circle cx="36" cy="36" r={r} fill="none" stroke="currentColor" strokeWidth="5" className="text-muted/20" />
      <circle
        cx="36" cy="36" r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
        className="text-primary transition-all duration-700"
        strokeDasharray={`${dash} ${circ}`}
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function HomePage() {
  const { user } = useUser();
  const { t, lang } = useLanguage();
  const [flipped, setFlipped] = useState(false);
  const [, navigate] = useLocation();
  const { data: learning } = useLearning();
  const startPathLesson = () => {
    try { sessionStorage.setItem(AUTOSTART_KEY, "1"); } catch { /* private mode */ }
    navigate("/learn");
  };

  const { data: stats } = useQuery({
    queryKey: ["/api/users", user?.id, "stats"],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/users/${user!.id}/stats`);
      return res.json();
    },
    enabled: !!user,
  });

  const { data: categories } = useQuery({
    queryKey: ["/api/words/categories", user?.id],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/words/categories/${user!.id}`);
      return res.json();
    },
    enabled: !!user,
  });

  const { data: unlockedWords } = useQuery<Word[]>({
    queryKey: ["/api/words/unlocked", user?.id],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/words/unlocked/${user!.id}`);
      return res.json();
    },
    enabled: !!user,
  });

  const { data: news } = useQuery<{ id: number; title: string; content: string; createdAt: string }[]>({
    queryKey: ["/api/news"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/news");
      return res.json();
    },
    staleTime: 5 * 60 * 1000, // 5 min
  });

  const wordOfTheDay = unlockedWords && unlockedWords.length > 0
    ? unlockedWords[Math.floor(new Date().getDate() * 7 + new Date().getMonth() * 31) % unlockedWords.length]
    : null;

  if (!user) return null;

  const totalXp = stats?.totalXp || user.totalXp;
  const currentLevel = stats?.level || user.level;
  const xpForCurrent = getXpForLevel(currentLevel);
  const xpForNext = getXpForNextLevel(currentLevel);
  const levelPct = xpForNext > xpForCurrent
    ? ((totalXp - xpForCurrent) / (xpForNext - xpForCurrent)) * 100
    : 100;

  const script = user.preferredScript;

  // Next recommended category
  const nextCategory = categories?.find((c: any) => c.unlocked && c.wordCount >= 4);
  const nextLocked = categories?.find((c: any) => !c.unlocked);

  return (
    <div className="pt-16 pb-20 px-4 max-w-lg mx-auto space-y-4">
      {/* Welcome */}
      <div className="pt-4 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold" data-testid="text-welcome">
            {t("home.welcome")}, {user.displayName}!
          </h2>
          <p className="text-sm text-muted-foreground">{t("home.subtitle")}</p>
        </div>
        {/* Streak badge */}
        <div className="flex flex-col items-center gap-0.5">
          <div className="flex items-center gap-1 bg-orange-500/10 border border-orange-500/20 rounded-full px-3 py-1.5">
            <Flame size={16} className="text-orange-500" />
            <span className="text-sm font-bold text-orange-500" data-testid="text-streak">
              {learning?.streak ?? stats?.currentStreak ?? user.currentStreak}
            </span>
          </div>
          <span className="text-[9px] text-muted-foreground uppercase tracking-wide">{t("home.streak")}</span>
        </div>
      </div>

      {/* New user empty state — no categories loaded yet */}
      {!nextCategory && categories && categories.length === 0 && (
        <Link href="/learn">
          <div className="rounded-2xl border-2 border-dashed border-primary/30 p-6 text-center cursor-pointer hover:border-primary/60 transition-colors">
            <Sparkles size={32} className="mx-auto mb-3 text-primary/60" />
            <p className="font-semibold text-base mb-1">{tr("Начните первый урок!", "Start your first lesson!")}</p>
            <p className="text-sm text-muted-foreground">{tr("Откройте категорию и заработайте первые XP", "Open a topic and earn your first XP")}</p>
          </div>
        </Link>
      )}

      {/* Next Lesson — hero CTA */}
      {nextCategory && (
        <button type="button" onClick={startPathLesson} className="block w-full text-left">
          <div
            className="rounded-2xl brand-gradient p-4 cursor-pointer hover:scale-[1.01] active:scale-[0.99] transition-all duration-200 shadow-lg shadow-primary/20"
            data-testid="next-lesson-card"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-[#0e0d12]/70 uppercase tracking-wider mb-1">
                  {learning && learning.xpToday > 0 ? tr("Продолжить путь", "Keep going") : t("home.nextLesson")}
                </p>
                <p className="text-xl font-bold text-[#0e0d12] leading-tight">
                  {learning && learning.dueReviews > 0 ? tr("Урок: повтор + новые слова", "Lesson: review + new words") : tr("Урок: новые слова", "Lesson: new words")}
                </p>
                <p className="text-sm text-[#0e0d12]/70 mt-0.5 flex items-center gap-1">
                  {learning && learning.dueReviews > 0 && <><RotateCcw size={12} /> {learning.dueReviews} {tr("на повтор", "to review")} · </>}
                  {tr("~3 мин · до 20 XP", "~3 min · up to 20 XP")}
                </p>
              </div>
              <div className="w-12 h-12 rounded-full bg-[#0e0d12]/15 flex items-center justify-center shrink-0">
                <ChevronRight size={22} className="text-[#0e0d12]" />
              </div>
            </div>
          </div>
        </button>
      )}

      {/* Stats row: Level ring + Words + Rank */}
      <div className="grid grid-cols-3 gap-3">
        {/* Level + XP ring */}
        <Card>
          <CardContent className="pt-3 pb-3 flex flex-col items-center gap-1">
            <div className="relative">
              <XpRing current={levelPct} total={100} />
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-xs font-bold">{currentLevel}</span>
              </div>
            </div>
            <p className="text-[10px] text-muted-foreground">{t("home.level")}</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-3 pb-3 text-center">
            <div className="flex items-center justify-center gap-1 mb-1">
              <BookOpen size={14} className="text-primary" />
              <span className="text-lg font-bold" data-testid="text-words-learned">
                {stats?.wordsLearned || 0}
              </span>
            </div>
            <p className="text-[10px] text-muted-foreground">{t("home.learned")}</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-3 pb-3 text-center">
            <div className="flex items-center justify-center gap-1 mb-1">
              <Globe size={14} className="text-accent-foreground" />
              <span className="text-lg font-bold" data-testid="text-rank">
                {stats?.globalRank ? `#${stats.globalRank}` : "—"}
              </span>
            </div>
            <p className="text-[10px] text-muted-foreground">{t("home.rank")}</p>
          </CardContent>
        </Card>
      </div>

      {/* Daily goal */}
      <DailyGoalCard status={learning} />

      {/* Word of the Day */}
      {wordOfTheDay && (
        <Card
          className="cursor-pointer overflow-hidden border-l-4 border-l-primary"
          onClick={() => setFlipped(!flipped)}
          data-testid="word-of-day"
        >
          <CardContent className="pt-4 pb-4">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                {t("home.wordOfDay")}
              </span>
            </div>
            <div className="text-center py-2 min-h-[60px] flex flex-col items-center justify-center">
              {!flipped ? (
                <>
                  <p className="text-2xl font-bold">
                    {cap(script === "cyrillic" && wordOfTheDay.cyrillicPamiri
                      ? wordOfTheDay.cyrillicPamiri
                      : wordOfTheDay.latinPamiri)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">{t("home.tapToFlip")}</p>
                </>
              ) : (
                <>
                  <p className="text-lg font-semibold text-primary">
                    {cap(wordOfTheDay.russian)} / {cap(wordOfTheDay.english)}
                  </p>
                  {wordOfTheDay.tajik && (
                    <p className="text-sm text-muted-foreground mt-0.5">{wordOfTheDay.tajik}</p>
                  )}
                  <p className="text-xs text-muted-foreground mt-1">
                    {cap(script === "cyrillic" && wordOfTheDay.cyrillicPamiri
                      ? wordOfTheDay.cyrillicPamiri
                      : wordOfTheDay.latinPamiri)}
                  </p>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* News / Announcements */}
      {news && news.length > 0 && (
        <div className="space-y-2">
          {news.slice(0, 3).map((item) => (
            <div
              key={item.id}
              className="flex gap-3 items-start rounded-xl border border-primary/20 bg-primary/5 px-4 py-3"
            >
              <Megaphone size={16} className="text-primary mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold leading-snug">{item.title}</p>
                {item.content && (
                  <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed whitespace-pre-line">{item.content}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Teaser: next locked level */}
      {nextLocked && (
        <div className="flex items-center gap-2 px-1 py-0.5">
          <Lock size={12} className="text-muted-foreground/50" />
          <p className="text-xs text-muted-foreground/60">
            {t("home.nextUnlock")}{" "}
            <span className="font-medium">{getCategoryName(nextLocked.category, lang)}</span>
            {" "}{t("home.atLevel")} {nextLocked.level}
          </p>
        </div>
      )}
    </div>
  );
}
