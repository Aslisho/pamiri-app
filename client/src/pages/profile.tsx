import { useState } from "react";
import { HelpTip } from "@/components/HelpTip";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Flame, BookOpen, Star, Trophy, Award, Zap, Shield, Target, Medal, KeyRound, CheckCircle, ShieldCheck, Eye, Landmark } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiRequest } from "@/lib/queryClient";
import { useLocation, Link } from "wouter";
import { useTheme } from "@/contexts/ThemeContext";
import type { UILanguage } from "@/lib/translations";
import type { Badge as BadgeType, XpLog } from "@shared/schema";
import { StudySettings } from "@/components/StudySettings";
import { FeedbackButton } from "@/components/FeedbackDialog";
import { AboutYouDialog, useAbout, SPEAKER_OPTIONS } from "@/components/AboutYouDialog";

const LEVEL_TITLES: Record<string, { ru: string; sgh: string; tj: string }> = {
  "1":  { ru: "Начинающий",           sgh: "Shurukkon",           tj: "Шурӯъкунанда" },
  "2":  { ru: "Ученик",               sgh: "Kheyjendon",          tj: "Донишҷӯ" },
  "3":  { ru: "Ученик",               sgh: "Kheyjendon",          tj: "Донишҷӯ" },
  "4":  { ru: "Ученик",               sgh: "Kheyjendon",          tj: "Донишҷӯ" },
  "5":  { ru: "Говорящий",            sgh: "Guftugūkon",          tj: "Гӯянда" },
  "6":  { ru: "Говорящий",            sgh: "Guftugūkon",          tj: "Гӯянда" },
  "7":  { ru: "Говорящий",            sgh: "Guftugūkon",          tj: "Гӯянда" },
  "8":  { ru: "Участник",             sgh: "Shirkat",             tj: "Иштирокчӣ" },
  "9":  { ru: "Участник",             sgh: "Shirkat",             tj: "Иштирокчӣ" },
  "10": { ru: "Участник",             sgh: "Shirkat",             tj: "Иштирокчӣ" },
  "11": { ru: "Знаток",               sgh: "Fahmkor",             tj: "Огоҳ" },
  "12": { ru: "Знаток",               sgh: "Fahmkor",             tj: "Огоҳ" },
  "13": { ru: "Знаток",               sgh: "Fahmkor",             tj: "Огоҳ" },
  "14": { ru: "Знаток",               sgh: "Fahmkor",             tj: "Огоҳ" },
  "15": { ru: "Мастер",               sgh: "Usto",                tj: "Устод" },
  "16": { ru: "Мастер",               sgh: "Usto",                tj: "Устод" },
  "17": { ru: "Хранитель Шугнанского", sgh: "Nignabdori Shugnoni", tj: "Посбони Шуғнонӣ" },
};

const BADGE_INFO: Record<string, { label: string; icon: typeof Star; description: string }> = {
  first_word: { label: "Первое слово", icon: Star, description: "Завершите первый урок" },
  word_warrior: { label: "Боец слов", icon: Target, description: "Добавьте 10 слов" },
  streak_master: { label: "Мастер серий", icon: Flame, description: "Серия 7 дней" },
  top_contributor: { label: "Лучший автор", icon: Award, description: "50 одобренных слов" },
  scholar: { label: "Учёный", icon: BookOpen, description: "Освойте 100 слов" },
  perfectionist: { label: "Перфекционист", icon: Medal, description: "5 идеальных тестов" },
  checker_10: { label: "Проверяющий", icon: ShieldCheck, description: "10 голосов совпали с решением сообщества (точность от 70%)" },
  checker_50: { label: "Зоркий глаз", icon: Eye, description: "50 голосов совпали с решением сообщества (точность от 70%)" },
  checker_150: { label: "Опора словаря", icon: Landmark, description: "150 голосов совпали с решением сообщества (точность от 70%)" },
  trusted_checker: { label: "Знаток языка", icon: Zap, description: "Ваши голоса так часто совпадают с решением, что голос считается ×5" },
  expert: { label: "Эксперт словаря", icon: Trophy, description: "Ваш голос решает, попадёт ли слово в словарь" },
};

export default function ProfilePage() {
  const { user, setUser, logout } = useUser();
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changePasswordError, setChangePasswordError] = useState<string | null>(null);
  const [changePasswordDone, setChangePasswordDone] = useState(false);

  const changePasswordMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/change-password", {
        currentPassword,
        newPassword,
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Ошибка");
      }
      return res.json();
    },
    onSuccess: () => {
      setChangePasswordError(null);
      setChangePasswordDone(true);
      setCurrentPassword("");
      setNewPassword("");
    },
    onError: (err: Error) => {
      setChangePasswordError(err.message || "Что-то пошло не так");
    },
  });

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

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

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
    <div className="pt-16 pb-24 px-4 max-w-lg mx-auto space-y-5">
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
              { label: t("profile.totalXp"), value: stats?.totalXp || user.totalXp, icon: Zap, help: "Опыт (XP) за уроки, проверку и добавление слов. От него зависит ваша высота на тропе и уровень." },
              { label: t("profile.streak"), value: stats?.currentStreak || user.currentStreak, icon: Flame, help: "Сколько дней подряд вы занимаетесь. Пропустите день — серия начнётся заново." },
              { label: t("profile.learned"), value: stats?.wordsLearned || 0, icon: BookOpen, help: "Сколько слов вы уже учили в уроках." },
            ].map((st, i) => {
              const Icon = st.icon;
              return (
                <div key={i} className="rounded-2xl border border-border py-3 text-center">
                  <p className="text-2xl font-black flex items-center justify-center gap-1" data-testid={`stat-${i}`}>
                    <Icon size={18} className="text-primary" /> {st.value}
                  </p>
                  <p className="text-sm text-muted-foreground font-semibold">{st.label}</p>
                </div>
              );
            })}
          </div>
          {/* The leaderboard moved here from the bottom bar */}
          <Link href="/ranks">
            <button className="btn-3d btn-snow w-full h-14 flex items-center justify-between px-4 text-base" data-testid="button-leaderboard">
              <span className="flex items-center gap-2 font-bold"><Trophy size={20} className="text-primary" /> Таблица лидеров</span>
              <span className="text-muted-foreground font-bold">{stats?.globalRank ? `вы ${stats.globalRank}-й` : ""} ›</span>
            </button>
          </Link>
          {checking && checking.decided > 0 && (
            <p className="text-sm text-muted-foreground text-center flex items-center justify-center gap-1 flex-wrap" data-testid="profile-checking">
              <ShieldCheck size={12} className="text-primary" />
              Проверка слов:{" "}
              {checking.accuracy !== null
                ? <>угадано <b className="text-foreground">{checking.matched} из {checking.decided}</b></>
                : <>совпало <b className="text-foreground">{checking.matched} из {checking.decided}</b></>}
              {checking.nextBadge && <> · до значка {checking.nextBadge.matched - checking.matched}</>}
              <HelpTip title="Проверка слов">
                Когда сообщество решает, верно ли новое слово или исправление, мы смотрим, совпал ли ваш голос с решением.
                За каждый совпавший голос +8 XP. Точность видна после {checking.minDecided} решений. Не уверены — жмите «Не знаю»: это не снижает точность.
              </HelpTip>
            </p>
          )}
        </div>
      )}

      {/* Badges and recent actions: folded */}
      <details className="group rounded-xl border border-border px-4 py-3">
        <summary className="text-base font-bold cursor-pointer list-none flex items-center justify-between min-h-[28px]">
          <span>🏅 Награды · {earnedBadgeTypes.length} из {Object.keys(BADGE_INFO).length}</span>
          <span className="text-muted-foreground text-sm group-open:hidden">показать ▾</span>
        </summary>
        <div className="grid grid-cols-3 gap-2 mt-3">
          {Object.entries(BADGE_INFO).map(([type, info]) => {
            const earned = earnedBadgeTypes.includes(type);
            const Icon = info.icon;
            return (
              <div key={type} className={`rounded-lg border border-border py-2.5 text-center ${earned ? "" : "opacity-40"}`} data-testid={`badge-${type}`}>
                <Icon size={18} className={`mx-auto mb-1 ${earned ? "text-primary" : "text-muted-foreground"}`} />
                <p className="text-xs font-semibold leading-tight">{info.label}</p>
                <p className="text-[12px] text-muted-foreground leading-tight mt-0.5 px-1">{info.description}</p>
              </div>
            );
          })}
        </div>
      </details>

      <details className="group rounded-xl border border-border px-4 py-3">
        <summary className="text-base font-bold cursor-pointer list-none flex items-center justify-between min-h-[28px]">
          <span>📜 Откуда мои очки</span>
          <span className="text-muted-foreground text-sm group-open:hidden">показать ▾</span>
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
            <p className="text-xs text-muted-foreground">Пройдите первый урок, чтобы заработать очки!</p>
          )}
        </div>
      </details>

      <h3 className="text-lg font-black pt-2">Настройки</h3>
      <LookSettings />
      <StudySettings />

      <AboutYouEntry />

      {/* Change Password */}
      <div>
        <button
          type="button"
          className="flex items-center gap-1.5 text-base font-semibold mb-2 text-muted-foreground hover:text-foreground transition-colors h-10"
          onClick={() => { setShowChangePassword(v => !v); setChangePasswordError(null); setChangePasswordDone(false); }}
        >
          <KeyRound size={14} className="text-primary" />
          Сменить пароль
        </button>
        {showChangePassword && (
          <Card>
            <CardContent className="pt-4 pb-4 space-y-3">
              {changePasswordDone ? (
                <div className="flex items-center gap-2 text-success text-sm py-2">
                  <CheckCircle size={16} />
                  <span>Пароль успешно изменён!</span>
                </div>
              ) : (
                <>
                  <Input
                    type="password"
                    placeholder="Текущий пароль"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="h-10"
                  />
                  <Input
                    type="password"
                    placeholder="Новый пароль (минимум 6 символов)"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="h-10"
                  />
                  {changePasswordError && (
                    <p className="text-destructive text-xs">{changePasswordError}</p>
                  )}
                  <Button
                    size="sm"
                    className="w-full"
                    disabled={!currentPassword || newPassword.length < 6 || changePasswordMutation.isPending}
                    onClick={() => changePasswordMutation.mutate()}
                  >
                    {changePasswordMutation.isPending ? "..." : "Сохранить новый пароль"}
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Report a problem / send an idea */}
      <FeedbackButton />

      {/* Logout */}
      <Button
        variant="secondary"
        className="w-full h-12 text-base"
        onClick={handleLogout}
        data-testid="button-logout"
      >
        {t("profile.logout")}
      </Button>

    </div>
  );
}

/** "О себе": how well you know Shugni and where you are from (only moderators see the place) */
function AboutYouEntry() {
  const { data: about } = useAbout();
  const [open, setOpen] = useState(false);
  if (!about) return null;
  const level = SPEAKER_OPTIONS.find((o) => o.value === about.speakerLevel)?.title;
  return (
    <>
      <button
        type="button"
        data-testid="button-about-you"
        onClick={() => setOpen(true)}
        className="w-full text-left rounded-xl border border-border px-4 py-3 hover:bg-muted/50 transition-colors"
      >
        <p className="text-base font-bold">О себе</p>
        <p className="text-sm text-muted-foreground">
          {level ? `${level}${about.hometown ? ` · ${about.hometown}` : ""}` : "Расскажите, как вы знаете шугнанский"}
        </p>
      </button>
      {open && <AboutYouDialog initial={about} onDone={() => setOpen(false)} />}
    </>
  );
}

/** Language and day/night, moved here from the top bar (10 Dec 2026) */
function LookSettings() {
  const { lang, setLang } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const langs: [UILanguage, string][] = [["ru", "Русский"], ["tj", "Тоҷикӣ"], ["sgh", "Шугнанский"]];
  return (
    <div className="rounded-2xl border border-border px-4 py-3 space-y-3" data-testid="look-settings">
      <div className="space-y-1.5">
        <p className="text-base font-bold">Язык приложения</p>
        <div className="grid grid-cols-3 gap-1.5">
          {langs.map(([l, label]) => (
            <button
              key={l}
              type="button"
              onClick={() => setLang(l)}
              aria-pressed={lang === l}
              data-testid={`set-lang-${l}`}
              className={`h-11 rounded-xl text-sm font-bold border-2 ${lang === l ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <p className="text-base font-bold">Цвет</p>
        <div className="grid grid-cols-2 gap-1.5">
          {([["dark", "🌙 Ночь"], ["light", "☀️ День"]] as const).map(([th, label]) => (
            <button
              key={th}
              type="button"
              onClick={() => { if (theme !== th) toggleTheme(); }}
              aria-pressed={theme === th}
              data-testid={`set-theme-${th}`}
              className={`h-11 rounded-xl text-sm font-bold border-2 ${theme === th ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
