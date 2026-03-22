import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Flame, BookOpen, Star, Trophy, Award, Zap, Shield, Target, Medal, KeyRound, CheckCircle, Mail } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiRequest } from "@/lib/queryClient";
import { useLocation } from "wouter";
import type { Badge as BadgeType, XpLog } from "@shared/schema";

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

  const [showEmailForm, setShowEmailForm] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailDone, setEmailDone] = useState(false);

  const connectEmailMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PUT", "/api/users/email", { email: emailInput.trim() });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Ошибка");
      }
      return res.json();
    },
    onSuccess: (data) => {
      setEmailError(null);
      setEmailDone(true);
      setUser(data);
      setEmailInput("");
    },
    onError: (err: Error) => {
      setEmailError(err.message || "Что-то пошло не так");
    },
  });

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

  if (!user) return null;

  const levelTitleEntry = LEVEL_TITLES[String(user.level)] || LEVEL_TITLES["17"];
  const levelTitle = levelTitleEntry[lang] || levelTitleEntry.ru;
  const earnedBadgeTypes = (badges || []).map(b => b.badgeType);

  return (
    <div className="pt-16 pb-20 px-4 max-w-lg mx-auto space-y-5">
      {/* Avatar + Name */}
      <div className="pt-4 text-center space-y-2">
        <div className="flex justify-center">
          <div
            className="w-20 h-20 rounded-full text-white flex items-center justify-center text-3xl font-black"
            style={{
              background: "linear-gradient(135deg, #f59e0b 0%, #f97316 60%, #ea580c 100%)",
              boxShadow: "0 4px 24px rgba(249,115,22,0.40)",
            }}
          >
            {user.displayName.charAt(0).toUpperCase()}
          </div>
        </div>
        <h2 className="text-lg font-bold" data-testid="text-profile-name">{user.displayName}</h2>
        <p className="text-sm text-muted-foreground">
          {t("profile.level")} {user.level} — {levelTitle}
        </p>
        {user.role === "moderator" && (
          <Badge variant="secondary" className="text-xs">
            <Shield size={12} className="mr-1" /> {t("profile.moderator")}
          </Badge>
        )}
      </div>

      {/* Stats */}
      {isLoading ? (
        <div className="grid grid-cols-3 gap-3">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-20 rounded-lg" />)}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: t("profile.totalXp"), value: stats?.totalXp || user.totalXp, icon: Zap },
            { label: t("profile.streak"), value: stats?.currentStreak || user.currentStreak, icon: Flame },
            { label: t("profile.maxStreak"), value: stats?.longestStreak || user.longestStreak, icon: Trophy },
            { label: t("profile.learned"), value: stats?.wordsLearned || 0, icon: BookOpen },
            { label: t("profile.contributed"), value: stats?.wordsContributed || 0, icon: Award },
            { label: t("profile.rank"), value: `#${stats?.globalRank || "—"}`, icon: Medal },
          ].map((s, i) => {
            const Icon = s.icon;
            return (
              <Card key={i}>
                <CardContent className="pt-3 pb-3 text-center">
                  <Icon size={14} className="mx-auto mb-1 text-primary" />
                  <p className="text-base font-bold" data-testid={`stat-${i}`}>{s.value}</p>
                  <p className="text-[10px] text-muted-foreground">{s.label}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Badges */}
      <div>
        <h3 className="text-sm font-semibold mb-2">{t("profile.badges")}</h3>
        <div className="grid grid-cols-3 gap-2">
          {Object.entries(BADGE_INFO).map(([type, info]) => {
            const earned = earnedBadgeTypes.includes(type);
            const Icon = info.icon;
            return (
              <Card
                key={type}
                className={`${earned ? "" : "opacity-40"}`}
                data-testid={`badge-${type}`}
              >
                <CardContent className="pt-3 pb-3 text-center">
                  <Icon size={20} className={`mx-auto mb-1 ${earned ? "text-primary" : "text-muted-foreground"}`} />
                  <p className="text-[10px] font-medium leading-tight">{info.label}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>

      {/* XP Log */}
      {xpLog && xpLog.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold mb-2">
            {t("profile.recentActions")}
          </h3>
          <Card>
            <CardContent className="pt-3 pb-3 space-y-2">
              {xpLog.slice(0, 10).map((entry) => (
                <div key={entry.id} className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground truncate flex-1 mr-2">{entry.details}</span>
                  <span className="font-medium text-primary shrink-0">+{entry.xpEarned} XP</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Email */}
      <div>
        <button
          type="button"
          className="flex items-center gap-1.5 text-sm font-semibold mb-2 text-muted-foreground hover:text-foreground transition-colors"
          onClick={() => { setShowEmailForm(v => !v); setEmailError(null); setEmailDone(false); setEmailInput(user.email || ""); }}
        >
          <Mail size={14} className="text-primary" />
          {user.email ? "Email: " + user.email : "Привязать email"}
        </button>
        {showEmailForm && (
          <Card>
            <CardContent className="pt-4 pb-4 space-y-3">
              {emailDone ? (
                <div className="flex items-center gap-2 text-green-600 text-sm py-2">
                  <CheckCircle size={16} />
                  <span>Email успешно привязан!</span>
                </div>
              ) : (
                <>
                  <Input
                    type="email"
                    placeholder="your@email.com"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    className="h-10"
                  />
                  {emailError && (
                    <p className="text-destructive text-xs">{emailError}</p>
                  )}
                  <Button
                    size="sm"
                    className="w-full"
                    disabled={!emailInput.includes("@") || connectEmailMutation.isPending}
                    onClick={() => { setEmailError(null); connectEmailMutation.mutate(); }}
                  >
                    {connectEmailMutation.isPending ? "..." : user.email ? "Обновить email" : "Привязать email"}
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Change Password */}
      <div>
        <button
          type="button"
          className="flex items-center gap-1.5 text-sm font-semibold mb-2 text-muted-foreground hover:text-foreground transition-colors"
          onClick={() => { setShowChangePassword(v => !v); setChangePasswordError(null); setChangePasswordDone(false); }}
        >
          <KeyRound size={14} className="text-primary" />
          Сменить пароль
        </button>
        {showChangePassword && (
          <Card>
            <CardContent className="pt-4 pb-4 space-y-3">
              {changePasswordDone ? (
                <div className="flex items-center gap-2 text-green-600 text-sm py-2">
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

      {/* Logout */}
      <Button
        variant="secondary"
        className="w-full"
        onClick={handleLogout}
        data-testid="button-logout"
      >
        {t("profile.logout")}
      </Button>

    </div>
  );
}
