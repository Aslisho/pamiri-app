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
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useLocation } from "wouter";
import type { Badge as BadgeType, XpLog } from "@shared/schema";
import { StudySettings } from "@/components/StudySettings";
import { InstallRow } from "@/components/InstallApp";
import { FeedbackButton } from "@/components/FeedbackDialog";
import { AboutYouDialog, useAbout, SPEAKER_OPTIONS, PLACE_EN } from "@/components/AboutYouDialog";
import { tr, isEnglish } from "@/lib/translations";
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
  trusted_checker: { label: "Знаток языка", icon: Zap, description: "Ваши голоса так часто совпадают с решением, что голос считается ×5", labelEn: "Language expert", descriptionEn: "Your votes match the decision so often that your vote counts ×5" },
  expert: { label: "Эксперт словаря", icon: Trophy, description: "Ваш голос решает, попадёт ли слово в словарь", labelEn: "Dictionary expert", descriptionEn: "Your vote decides whether a word goes into the dictionary" },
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
        throw new Error(err.error || tr("Ошибка", "Error"));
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
      setChangePasswordError(err.message || tr("Что-то пошло не так", "Something went wrong"));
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
                <div key={i} className="rounded-xl border border-border py-2.5 text-center">
                  <p className="text-lg font-bold flex items-center justify-center gap-1" data-testid={`stat-${i}`}>
                    <Icon size={14} className="text-primary" /> {st.value}
                  </p>
                  <p className="text-[11px] text-muted-foreground flex items-center justify-center gap-0.5">
                    {st.label} <HelpTip title={st.label}>{st.help}</HelpTip>
                  </p>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground text-center">
            {t("profile.maxStreak")}: <b className="text-foreground">{stats?.longestStreak || user.longestStreak}</b>
            {" · "}{t("profile.contributed")}: <b className="text-foreground">{stats?.wordsContributed || 0}</b>
            {" · "}{t("profile.rank")}: <b className="text-foreground">{stats?.globalRank ? `#${stats.globalRank}` : "—"}</b>
          </p>
          {checking && checking.decided > 0 && (
            <p className="text-xs text-muted-foreground text-center flex items-center justify-center gap-1" data-testid="profile-checking">
              <ShieldCheck size={12} className="text-primary" />
              {tr("Проверка слов:", "Word checks:")}{" "}
              {checking.accuracy !== null
                ? <>{tr("точность", "accuracy")} <b className="text-foreground">{checking.accuracy}%</b> ({checking.matched} {tr("из", "of")} {checking.decided})</>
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
        <summary className="text-sm font-semibold cursor-pointer list-none flex items-center justify-between">
          <span>{t("profile.badges")} · {earnedBadgeTypes.length} {tr("из", "of")} {Object.keys(BADGE_INFO).length}</span>
          <span className="text-muted-foreground text-xs group-open:hidden">{tr("показать", "show")}</span>
        </summary>
        <div className="grid grid-cols-3 gap-2 mt-3">
          {Object.entries(BADGE_INFO).map(([type, info]) => {
            const earned = earnedBadgeTypes.includes(type);
            const Icon = info.icon;
            return (
              <div key={type} className={`rounded-lg border border-border py-2.5 text-center ${earned ? "" : "opacity-40"}`} data-testid={`badge-${type}`}>
                <Icon size={18} className={`mx-auto mb-1 ${earned ? "text-primary" : "text-muted-foreground"}`} />
                <p className="text-[10px] font-medium leading-tight">{tr(info.label, info.labelEn)}</p>
              </div>
            );
          })}
        </div>
      </details>

      <details className="group rounded-xl border border-border px-4 py-3">
        <summary className="text-sm font-semibold cursor-pointer list-none flex items-center justify-between">
          <span>{t("profile.recentActions")}</span>
          <span className="text-muted-foreground text-xs group-open:hidden">{tr("показать", "show")}</span>
        </summary>
        <div className="mt-3 space-y-2">
          {xpLog && xpLog.length > 0 ? (
            xpLog.slice(0, 10).map((entry) => (
              <div key={entry.id} className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground truncate flex-1 mr-2">{entry.details}</span>
                <span className="font-medium text-primary shrink-0">+{entry.xpEarned} XP</span>
              </div>
            ))
          ) : (
            <p className="text-xs text-muted-foreground">{tr("Пройдите первый урок, чтобы заработать XP!", "Do your first lesson to earn XP!")}</p>
          )}
        </div>
      </details>

      <h3 className="text-sm font-semibold pt-2">{tr("Настройки", "Settings")}</h3>
      <InstallRow />
      <StudySettings />

      <AboutYouEntry />

      {/* Change Password */}
      <div>
        <button
          type="button"
          className="flex items-center gap-1.5 text-sm font-semibold mb-2 text-muted-foreground hover:text-foreground transition-colors"
          onClick={() => { setShowChangePassword(v => !v); setChangePasswordError(null); setChangePasswordDone(false); }}
        >
          <KeyRound size={14} className="text-primary" />
          {tr("Сменить пароль", "Change password")}
        </button>
        {showChangePassword && (
          <Card>
            <CardContent className="pt-4 pb-4 space-y-3">
              {changePasswordDone ? (
                <div className="flex items-center gap-2 text-success text-sm py-2">
                  <CheckCircle size={16} />
                  <span>{tr("Пароль успешно изменён!", "Password changed!")}</span>
                </div>
              ) : (
                <>
                  <Input
                    type="password"
                    placeholder={tr("Текущий пароль", "Current password")}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="h-10"
                  />
                  <Input
                    type="password"
                    placeholder={tr("Новый пароль (минимум 6 символов)", "New password (at least 6 characters)")}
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
                    {changePasswordMutation.isPending ? "..." : tr("Сохранить новый пароль", "Save new password")}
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
        className="w-full"
        onClick={handleLogout}
        data-testid="button-logout"
      >
        {t("profile.logout")}
      </Button>

      <DeleteAccount
        onDeleted={() => {
          setUser(null);
          navigate("/");
        }}
      />

    </div>
  );
}

/** "Удалить аккаунт": the person can erase their account from inside the app */
function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/auth/delete-account", { password })).json(),
    onSuccess: () => {
      queryClient.clear();
      onDeleted();
    },
    onError: (err: Error) => {
      setError(err.message.replace(/^\d+:\s*/, "") || tr("Что-то пошло не так", "Something went wrong"));
    },
  });

  return (
    <div className="pt-2 text-center">
      {!open ? (
        <button
          type="button"
          className="text-xs text-muted-foreground underline hover:text-destructive transition-colors"
          onClick={() => { setOpen(true); setError(null); }}
          data-testid="button-delete-account"
        >
          {tr("Удалить аккаунт", "Delete account")}
        </button>
      ) : (
        <Card className="text-left">
          <CardContent className="pt-4 pb-4 space-y-3">
            <p className="text-sm font-semibold">{tr("Удалить аккаунт навсегда?", "Delete your account for good?")}</p>
            <p className="text-xs text-muted-foreground">
              {tr(
                "Ваш профиль, XP, серия, значки, голоса и комментарии будут удалены. Добавленные вами слова останутся в словаре, но без вашего имени. Это нельзя отменить.",
                "Your profile, XP, streak, badges, votes and comments will be erased. Words you added stay in the dictionary, without your name. This can't be undone.",
              )}
            </p>
            <Input
              type="password"
              placeholder={tr("Ваш пароль", "Your password")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-10"
              data-testid="input-delete-password"
            />
            {error && <p className="text-destructive text-xs">{error}</p>}
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" className="flex-1" onClick={() => { setOpen(false); setPassword(""); }}>
                {tr("Отмена", "Cancel")}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                className="flex-1"
                disabled={!password || mutation.isPending}
                onClick={() => mutation.mutate()}
                data-testid="button-confirm-delete-account"
              >
                {mutation.isPending ? "..." : tr("Удалить", "Delete")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/** "О себе": how well you know Shugni and where you are from (only moderators see the place) */
function AboutYouEntry() {
  const { data: about } = useAbout();
  const [open, setOpen] = useState(false);
  if (!about) return null;
  const levelOption = SPEAKER_OPTIONS.find((o) => o.value === about.speakerLevel);
  const level = levelOption ? tr(levelOption.title, levelOption.titleEn) : undefined;
  return (
    <>
      <button
        type="button"
        data-testid="button-about-you"
        onClick={() => setOpen(true)}
        className="w-full text-left rounded-xl border border-border px-4 py-3 hover:bg-muted/50 transition-colors"
      >
        <p className="text-sm font-semibold">{tr("О себе", "About you")}</p>
        <p className="text-xs text-muted-foreground">
          {level ? `${level}${about.hometown ? ` · ${isEnglish() ? PLACE_EN[about.hometown] || about.hometown : about.hometown}` : ""}` : tr("Расскажите, как вы знаете шугнанский", "Tell us how well you know Shugni")}
        </p>
      </button>
      {open && <AboutYouDialog initial={about} onDone={() => setOpen(false)} />}
    </>
  );
}

/** "Мои слова": how many of your words are waiting, in the dictionary, or not added */
function MyWordsRow({ onOpen }: { onOpen: () => void }) {
  const { data } = useMyWordsSummary();
  if (!data || data.pending + data.approved + data.rejected === 0) return null;
  return (
    <button
      onClick={onOpen}
      className="w-full rounded-xl border border-border px-4 py-3 text-left flex items-center justify-between gap-2"
      data-testid="profile-my-words"
    >
      <span>
        <span className="text-sm font-semibold block">
          Мои слова{data.unseen > 0 && <span className="ml-1.5 text-[10px] font-bold text-primary">● {data.unseen} новых решений</span>}
        </span>
        <span className="text-xs text-muted-foreground">
          ⏳ на проверке {data.pending} · ✅ в словаре {data.approved} · ✗ не принято {data.rejected}
        </span>
      </span>
      <span className="text-muted-foreground text-xs shrink-0">открыть</span>
    </button>
  );
}
