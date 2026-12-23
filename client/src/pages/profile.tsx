import { HelpTip } from "@/components/HelpTip";
import { useQuery } from "@tanstack/react-query";
import { Flame, BookOpen, Star, Trophy, Award, Zap, Shield, Target, Medal, ShieldCheck, Eye, Landmark, Settings } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiRequest } from "@/lib/queryClient";
import { useLocation, Link } from "wouter";
import type { Badge as BadgeType, XpLog } from "@shared/schema";
import { tr } from "@/lib/translations";
import { useMyWordsSummary, WORDS_TAB_KEY } from "@/components/MyWords";

const LEVEL_TITLES: Record<string, { ru: string; sgh: string; tj: string; en: string }> = {
  "1":  { ru: "Начинающий",           sgh: "Shurukkon",           tj: "Шурӯъкунанда", en: "Beginner" },
  "2":  { ru: "Ученик",               sgh: "Kheyjendon",          tj: "Донишҷӯ", en: "Student" },
  "3":  { ru: "Ученик",               sgh: "Kheyjendon",          tj: "Донишҷӯ", en: "Student" },
  "4":  { ru: "Ученик",               sgh: "Kheyjendon",          tj: "Донишҷӯ", en: "Student" },
  "5":  { ru: "Говорящий",            sgh: "Guftugūkon",          tj: "Гӯянда", en: "Speaker" },
  "6":  { ru: "Говорящий",            sgh: "Guftugūkon",          tj: "Гӯянда", en: "Speaker" },
  "7":  { ru: "Говорящий",            sgh: "Guftugūkon",          tj: "Гӯянда", en: "Speaker" },
  "8":  { ru: "Участник",             sgh: "Shirkat",             tj: "Иштирокчӣ", en: "Contributor" },
  "9":  { ru: "Участник",             sgh: "Shirkat",             tj: "Иштирокчӣ", en: "Contributor" },
  "10": { ru: "Участник",             sgh: "Shirkat",             tj: "Иштирокчӣ", en: "Contributor" },
  "11": { ru: "Знаток",               sgh: "Fahmkor",             tj: "Огоҳ", en: "Expert" },
  "12": { ru: "Знаток",               sgh: "Fahmkor",             tj: "Огоҳ", en: "Expert" },
  "13": { ru: "Знаток",               sgh: "Fahmkor",             tj: "Огоҳ", en: "Expert" },
  "14": { ru: "Знаток",               sgh: "Fahmkor",             tj: "Огоҳ", en: "Expert" },
  "15": { ru: "Мастер",               sgh: "Usto",                tj: "Устод", en: "Master" },
  "16": { ru: "Мастер",               sgh: "Usto",                tj: "Устод", en: "Master" },
  "17": { ru: "Хранитель Шугнанского", sgh: "Nignabdori Shugnoni", tj: "Посбони Шуғнонӣ", en: "Keeper of Shugni" },
};

const BADGE_INFO: Record<string, { label: string; icon: typeof Star; description: string; labelEn: string; descriptionEn: string }> = {
  first_word: { label: "Первое слово", icon: Star, description: "Завершите первый урок", labelEn: "First word", descriptionEn: "Finish your first lesson" },
  word_warrior: { label: "Боец слов", icon: Target, description: "Добавьте 10 слов", labelEn: "Word warrior", descriptionEn: "Add 10 words" },
  streak_master: { label: "Мастер серий", icon: Flame, description: "Серия 7 дней", labelEn: "Streak master", descriptionEn: "A 7-day streak" },
  top_contributor: { label: "Лучший автор", icon: Award, description: "50 одобренных слов", labelEn: "Top contributor", descriptionEn: "50 approved words" },
  scholar: { label: "Учёный", icon: BookOpen, description: "Освойте 100 слов", labelEn: "Scholar", descriptionEn: "Master 100 words" },
  perfectionist: { label: "Перфекционист", icon: Medal, description: "5 идеальных тестов", labelEn: "Perfectionist", descriptionEn: "5 perfect tests" },
  checker_10: { label: "Проверяющий", icon: ShieldCheck, description: "10 голосов совпали с решением сообщества (точность от 70%)", labelEn: "Checker", descriptionEn: "10 votes matched the community's decision (70%+ accuracy)" },
  checker_50: { label: "Зоркий глаз", icon: Eye, description: "50 голосов совпали с решением сообщества (точность от 70%)", labelEn: "Sharp eye", descriptionEn: "50 votes matched the community's decision (70%+ accuracy)" },
  checker_150: { label: "Опора словаря", icon: Landmark, description: "150 голосов совпали с решением сообщества (точность от 70%)", labelEn: "Pillar of the dictionary", descriptionEn: "150 votes matched the community's decision (70%+ accuracy)" },
  trusted_checker: { label: "Знаток языка", icon: Zap, description: "Ваши голоса так часто совпадают с решением, что ваш голос весит больше", labelEn: "Language expert", descriptionEn: "Your votes match the decision so often that your vote counts for more" },
  expert: { label: "Эксперт словаря", icon: Trophy, description: "Ваш голос решает, попадёт ли слово в словарь", labelEn: "Dictionary expert", descriptionEn: "Your vote decides whether a word goes into the dictionary" },
};

export default function ProfilePage() {
  const { user } = useUser();
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();

  const { data: stats, isLoading } = useQuery({
    queryKey: ["/api/users", user?.id, "stats"],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/users/${user!.id}/stats`);
      return res.json();
    },
    enabled: !!user,
  });

  const { data: badges } = useQuery<BadgeType[]>({
    queryKey: ["/api/badges", user?.id],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/badges/${user!.id}`);
      return res.json();
    },
    enabled: !!user,
  });

  const { data: xpLog } = useQuery<XpLog[]>({
    queryKey: ["/api/xp-log", user?.id],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/xp-log/${user!.id}`);
      return res.json();
    },
    enabled: !!user,
  });

  const { data: checking } = useQuery<{ decided: number; matched: number; accuracy: number | null; minDecided: number; nextBadge: { type: string; matched: number } | null }>({
    queryKey: ["/api/me/checking"],
    queryFn: async () => (await apiRequest("GET", "/api/me/checking")).json(),
    enabled: !!user,
  });
  if (!user) return null;

  const levelTitleEntry = LEVEL_TITLES[String(user.level)] || LEVEL_TITLES["17"];
  const levelTitle = levelTitleEntry[lang] || levelTitleEntry.ru;
  const earnedBadgeTypes = (badges || []).map(b => b.badgeType);

  return (
    <div className="pt-16 pb-20 px-4 max-w-lg mx-auto space-y-5">
      {/* Avatar + Name */}
      <div className="pt-3 flex items-center gap-3">
        <div
          className="w-14 h-14 rounded-full text-white flex items-center justify-center text-2xl font-black shrink-0"
          style={{ background: "linear-gradient(135deg, #fb923c 0%, #f97316 45%, #f59e0b 100%)" }}
        >
          {user.displayName.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-bold truncate" data-testid="text-profile-name">{user.displayName}</h2>
          <p className="text-sm text-muted-foreground flex items-center gap-1">
            {t("profile.level")} {user.level} — {levelTitle}
            {user.role === "moderator" && <Shield size={12} className="text-primary" aria-label={t("profile.moderator")} />}
          </p>
        </div>
      </div>

      {/* Stats: the three that matter, the rest in one line */}
      {isLoading ? (
        <Skeleton className="h-20 rounded-lg" />
      ) : (
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: t("profile.totalXp"), value: stats?.totalXp || user.totalXp, icon: Zap, help: tr("Опыт (XP) за уроки, проверку и добавление слов. От него зависит ваша высота на тропе и уровень.", "Experience (XP) from lessons, checking and adding words. It sets your height on the trail and your level.") },
              { label: t("profile.streak"), value: stats?.currentStreak || user.currentStreak, icon: Flame, help: tr("Сколько дней подряд вы занимаетесь. Пропустите день — серия начнётся заново.", "How many days in a row you've studied. Miss a day and the streak starts over.") },
              { label: t("profile.learned"), value: stats?.wordsLearned || 0, icon: BookOpen, help: tr("Сколько слов вы уже учили в уроках.", "How many words you've studied in lessons.") },
            ].map((st, i) => {
              const Icon = st.icon;
              return (
                <div key={i} className="rounded-2xl border border-border py-3 text-center">
                  <p className="text-2xl font-black flex items-center justify-center gap-1" data-testid={`stat-${i}`}>
                    <Icon size={18} className="text-primary" /> {st.value}
                  </p>
                  <p className="text-sm text-muted-foreground font-semibold leading-tight px-1">{st.label}</p>
                </div>
              );
            })}
          </div>
          {/* The leaderboard moved here from the bottom bar */}
          <Link href="/ranks">
            <button className="btn-3d btn-snow w-full h-14 flex items-center justify-between px-4 text-base" data-testid="button-leaderboard">
              <span className="flex items-center gap-2 font-bold"><Trophy size={20} className="text-primary" /> {tr("Таблица лидеров", "Leaderboard")}</span>
              <span className="text-muted-foreground font-bold">{stats?.globalRank ? tr(`вы ${stats.globalRank}-й`, `you're #${stats.globalRank}`) : ""} ›</span>
            </button>
          </Link>
          {checking && checking.decided > 0 && (
            <p className="text-sm text-muted-foreground text-center flex items-center justify-center gap-1 flex-wrap" data-testid="profile-checking">
              <ShieldCheck size={12} className="text-primary" />
              {tr("Проверка слов:", "Word checks:")}{" "}
              {checking.accuracy !== null
                ? <>{tr("угадано", "guessed")} <b className="text-foreground">{checking.matched} {tr("из", "of")} {checking.decided}</b></>
                : <>{tr("совпало", "matched")} <b className="text-foreground">{checking.matched} {tr("из", "of")} {checking.decided}</b></>}
              {checking.nextBadge && <> · {tr("до значка", "to the next badge")} {checking.nextBadge.matched - checking.matched}</>}
              <HelpTip title={tr("Проверка слов", "Word checks")}>
                {tr(
                  `Когда сообщество решает, верно ли новое слово или исправление, мы смотрим, совпал ли ваш голос с решением. За каждый совпавший голос +8 XP. Точность видна после ${checking.minDecided} решений. Не уверены — жмите «Не знаю»: это не снижает точность.`,
                  `When the community decides whether a new word or correction is right, we check whether your vote matched. Each matching vote gives +8 XP. Accuracy shows after ${checking.minDecided} decisions. Not sure? Tap I don't know: it doesn't lower your accuracy.`,
                )}
              </HelpTip>
            </p>
          )}
        </div>
      )}

      <MyWordsRow onOpen={() => {
        try { sessionStorage.setItem(WORDS_TAB_KEY, "mine"); } catch { /* storage blocked */ }
        navigate("/words");
      }} />

      {/* Badges and recent actions: folded */}
      <details className="group rounded-xl border border-border px-4 py-3">
        <summary className="text-base font-bold cursor-pointer list-none flex items-center justify-between min-h-[28px]">
          <span>🏅 {tr("Награды", "Badges")} · {earnedBadgeTypes.length} {tr("из", "of")} {Object.keys(BADGE_INFO).length}</span>
          <span className="text-muted-foreground text-sm group-open:hidden">{tr("показать ▾", "show ▾")}</span>
        </summary>
        <div className="grid grid-cols-3 gap-2 mt-3">
          {Object.entries(BADGE_INFO).map(([type, info]) => {
            const earned = earnedBadgeTypes.includes(type);
            const Icon = info.icon;
            return (
              <div key={type} className={`rounded-lg border border-border py-2.5 text-center ${earned ? "" : "opacity-40"}`} data-testid={`badge-${type}`}>
                <Icon size={18} className={`mx-auto mb-1 ${earned ? "text-primary" : "text-muted-foreground"}`} />
                <p className="text-xs font-semibold leading-tight">{tr(info.label, info.labelEn)}</p>
                <p className="text-[12px] text-muted-foreground leading-tight mt-0.5 px-1">{tr(info.description, info.descriptionEn)}</p>
              </div>
            );
          })}
        </div>
      </details>

      <details className="group rounded-xl border border-border px-4 py-3">
        <summary className="text-base font-bold cursor-pointer list-none flex items-center justify-between min-h-[28px]">
          <span>📜 {tr("Откуда мои очки", "Where my points came from")}</span>
          <span className="text-muted-foreground text-sm group-open:hidden">{tr("показать ▾", "show ▾")}</span>
        </summary>
        <div className="mt-3 space-y-2">
          {xpLog && xpLog.length > 0 ? (
            xpLog.slice(0, 10).map((entry) => (
              <div key={entry.id} className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground truncate flex-1 mr-2">{entry.details}</span>
                <span className="font-medium text-primary shrink-0">+{entry.xpEarned}</span>
              </div>
            ))
          ) : (
            <p className="text-xs text-muted-foreground">{tr("Пройдите первый урок, чтобы заработать очки!", "Do your first lesson to earn points!")}</p>
          )}
        </div>
      </details>

      {/* Language, colours, study, password, moderator link: one Settings page (13 Dec 2026) */}
      <Link href="/settings">
        <button className="btn-3d btn-snow w-full h-14 flex items-center justify-between px-4 text-base" data-testid="button-settings">
          <span className="flex items-center gap-2 font-bold"><Settings size={20} className="text-primary" /> {tr("Настройки", "Settings")}</span>
          <span className="text-muted-foreground font-bold">›</span>
        </button>
      </Link>

    </div>
  );
}

/** "Мои слова": how many of your words are waiting, in the dictionary, or not added */
function MyWordsRow({ onOpen }: { onOpen: () => void }) {
  const { data } = useMyWordsSummary();
  if (!data || data.pending + data.approved + data.rejected === 0) return null;
  return (
    <button
      onClick={onOpen}
      className="w-full rounded-2xl border border-border px-4 py-3 text-left flex items-center justify-between gap-2"
      data-testid="profile-my-words"
    >
      <span>
        <span className="text-base font-bold block">
          Мои слова{data.unseen > 0 && <span className="ml-1.5 text-xs font-bold text-primary">● {data.unseen} новых решений</span>}
        </span>
        <span className="text-sm text-muted-foreground">
          ⏳ на проверке {data.pending} · ✅ в словаре {data.approved} · ✗ не принято {data.rejected}
        </span>
      </span>
      <span className="text-muted-foreground text-sm font-semibold shrink-0">открыть ›</span>
    </button>
  );
}
