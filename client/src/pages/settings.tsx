import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowLeft, KeyRound, CheckCircle, Shield } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { apiRequest } from "@/lib/queryClient";
import { useLocation, Link } from "wouter";
import type { UILanguage } from "@/lib/translations";
import { tr, isEnglish } from "@/lib/translations";
import { StudySettings } from "@/components/StudySettings";
import { InstallRow } from "@/components/InstallApp";
import { FeedbackButton } from "@/components/FeedbackDialog";
import { AboutYouDialog, useAbout, SPEAKER_OPTIONS, PLACE_EN } from "@/components/AboutYouDialog";

/** Settings, opened from Profile (owner, 13 Dec 2026): language and colours
 *  (moved off the top bar), study settings, about you, password, moderator link. */
export default function SettingsPage() {
  const { user, logout } = useUser();
  const { t } = useLanguage();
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

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

  if (!user) return null;

  return (
    <div className="pt-16 pb-24 px-4 max-w-lg mx-auto space-y-5" data-testid="page-settings">
      <div className="pt-3 flex items-center gap-2">
        <Link href="/profile">
          <button className="h-10 w-10 -ml-2 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground" data-testid="settings-back" aria-label={tr("Назад", "Back")}>
            <ArrowLeft size={22} />
          </button>
        </Link>
        <h1 className="font-display font-black text-2xl">{tr("Настройки", "Settings")}</h1>
      </div>
      <InstallRow />
      <LookSettings />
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

      {user.role === "moderator" && (
        <Link href="/mod">
          <button className="btn-3d btn-snow w-full h-14 flex items-center justify-between px-4 text-base" data-testid="mod-link">
            <span className="flex items-center gap-2 font-bold"><Shield size={20} className="text-primary" /> {tr("Модерация", "Moderation")}</span>
            <span className="text-muted-foreground font-bold">›</span>
          </button>
        </Link>
      )}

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
        <p className="text-base font-bold">{tr("О себе", "About you")}</p>
        <p className="text-sm text-muted-foreground">
          {level ? `${level}${about.hometown ? ` · ${isEnglish() ? PLACE_EN[about.hometown] || about.hometown : about.hometown}` : ""}` : tr("Расскажите, как вы знаете шугнанский", "Tell us how well you know Shugni")}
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
  const langs: [UILanguage, string][] = [["ru", "Русский"], ["tj", "Тоҷикӣ"], ["sgh", "Шугнанский"], ["en", "English"]];
  return (
    <div className="rounded-2xl border border-border px-4 py-3 space-y-3" data-testid="look-settings">
      <div className="space-y-1.5">
        <p className="text-base font-bold">{tr("Язык приложения", "App language")}</p>
        <div className="grid grid-cols-2 gap-1.5">
          {langs.map(([code, label]) => (
            <button
              key={code}
              type="button"
              onClick={() => setLang(code)}
              aria-pressed={lang === code}
              data-testid={`set-lang-${code}`}
              className={`h-11 rounded-xl text-sm font-bold border-2 ${lang === code ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <p className="text-base font-bold">{tr("Цвет", "Colours")}</p>
        <div className="grid grid-cols-2 gap-1.5">
          {([["dark", tr("🌙 Ночь", "🌙 Night")], ["light", tr("☀️ День", "☀️ Day")]] as const).map(([th, label]) => (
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

