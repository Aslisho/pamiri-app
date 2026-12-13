import React, { useState } from "react";
import { useHashLocation } from "wouter/use-hash-location";
import { takeReturnPath, takeLoginMode } from "@/lib/word-games";
import { useMutation } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Barsik } from "@/components/Barsik";
import { useUser } from "@/contexts/UserContext";
import { apiRequest } from "@/lib/queryClient";
import { FeedbackButton } from "@/components/FeedbackDialog";
import { tr } from "@/lib/translations";

/**
 * Turn a failed request into words for the person. apiRequest throws
 * "status: message", with the server's own message already taken out of the
 * JSON, so show that message. When the server can't be reached or is down
 * (no status, or 5xx with an HTML page from the host), say so plainly instead
 * of "wrong password", so nobody is told their password is wrong when it isn't.
 */
function loginErrorText(err: Error, fallback: string): string {
  const m = /^(\d{3}):\s*([\s\S]*)$/.exec(err?.message || "");
  if (!m) return tr("Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.", "Can't reach the server. Check your internet and try again.");
  const status = Number(m[1]);
  const text = m[2].trim();
  if (status >= 500 || text.startsWith("<")) {
    return tr("Сервер Deve сейчас не отвечает. Попробуйте чуть позже.", "The Deve server isn't answering right now. Try again a bit later.");
  }
  return text && text.length < 300 ? text : fallback;
}

export default function LoginPage() {
  const [, navigate] = useHashLocation();
  const { setUser } = useUser();
  const [mode, setMode] = useState<"login" | "register">(takeLoginMode);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [script, setScript] = useState<"latin" | "cyrillic">("latin");
  const [error, setError] = useState<string | null>(null);

  const loginMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/login", {
        usernameOrEmail: username.trim(),
        password,
      });
      return res.json();
    },
    onSuccess: (data) => {
      setError(null);
      setUser(data);
      navigate(takeReturnPath());
    },
    onError: (err: Error) => {
      setError(loginErrorText(err, tr("Неверное имя пользователя или пароль", "Wrong username or password")));
    },
  });

  const registerMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/register", {
        username: username.trim(),
        displayName: displayName.trim() || username.trim(),
        password,
        preferredLanguage: "ru",
        preferredScript: script,
        ...(email.trim() ? { email: email.trim() } : {}),
      });
      return res.json();
    },
    onSuccess: (data) => {
      setError(null);
      setUser(data);
      navigate(takeReturnPath());
    },
    onError: (err: Error) => {
      setError(loginErrorText(err, tr("Ошибка регистрации", "Sign-up failed")));
    },
  });

  const isPending = loginMutation.isPending || registerMutation.isPending;
  // Same rule as the server (registerUserSchema), checked while typing so a
  // Cyrillic or too-short username is explained before the form is sent
  const usernameProblem =
    mode !== "register" || username.trim().length === 0 ? null
    : !/^[A-Za-z0-9_.-]+$/.test(username.trim()) ? tr("Только латинские буквы, цифры и _ . - (без пробелов)", "Only Latin letters, numbers and _ . - (no spaces)")
    : username.trim().length < 3 ? tr("Минимум 3 символа", "At least 3 characters")
    : username.trim().length > 32 ? tr("Максимум 32 символа", "At most 32 characters")
    : null;
  const canSubmit =
    username.trim().length > 0 &&
    !usernameProblem &&
    password.length >= (mode === "register" ? 6 : 1);

  const handleSubmit = () => {
    setError(null);
    if (mode === "login") {
      loginMutation.mutate();
    } else {
      registerMutation.mutate();
    }
  };

  return (
    <div className="login-bg min-h-screen flex flex-col items-center justify-center p-6 relative overflow-hidden">
      <div className="w-full max-w-sm space-y-6 relative z-10">
        <div className="flex items-end gap-3" data-testid="app-title">
          <Barsik mood={mode === "login" ? "happy" : "cheer"} size={92} />
          <div className="relative tile flex-1 px-4 py-3 mb-6">
            <span className="absolute -left-[7px] bottom-4 w-3 h-3 rotate-45 bg-card border-l-2 border-b-2 border-border" aria-hidden="true" />
            <p className="font-display font-bold text-base leading-tight">{mode === "login" ? tr("С возвращением!", "Welcome back!") : tr("Давайте знакомиться", "Let's get to know you")}</p>
            <p className="text-sm text-muted-foreground font-semibold">{mode === "login" ? tr("Тропа ждёт вас.", "The trail is waiting for you.") : tr("Аккаунт нужен, чтобы сохранять путь.", "An account keeps your progress saved.")}</p>
          </div>
        </div>

        <Card>
          <CardContent className="pt-6 space-y-5">
            {/* Username */}
            <div className="space-y-1.5">
              <label htmlFor="username" className="text-sm font-medium">
                {mode === "register" ? tr("Имя пользователя", "Username") : tr("Имя пользователя или email", "Username or email")}
              </label>
              <Input
                id="username"
                data-testid="input-username"
                placeholder={mode === "register" ? tr("Например: aslisho_99", "For example: aslisho_99") : tr("Введите имя пользователя или email", "Enter your username or email")}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={`h-11 ${usernameProblem ? "border-destructive focus-visible:ring-destructive" : ""}`}
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={!!usernameProblem}
                aria-describedby={mode === "register" ? "username-hint" : undefined}
                onKeyDown={(e) => e.key === "Enter" && canSubmit && handleSubmit()}
              />
              {mode === "register" && (
                <p id="username-hint" className={`text-xs ${usernameProblem ? "text-destructive font-semibold" : "text-muted-foreground"}`}>
                  {usernameProblem ?? tr("Латинские буквы, цифры и _ . - · от 3 символов", "Latin letters, numbers and _ . - · 3 characters or more")}
                </p>
              )}
            </div>

            {/* Display Name - register only */}
            {mode === "register" && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">{tr("Отображаемое имя", "Display name")}</label>
                <Input
                  placeholder={tr("Как вас называть? (необязательно)", "What should we call you? (optional)")}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="h-11"
                />
              </div>
            )}

            {/* Email - register only, optional */}
            {mode === "register" && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">
                  Email <span className="text-muted-foreground font-normal">{tr("(необязательно)", "(optional)")}</span>
                </label>
                <Input
                  type="email"
                  placeholder={tr("Для напоминаний о серии", "For streak reminders")}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-11"
                />
              </div>
            )}

            {/* Password */}
            <div className="space-y-1.5">
              <label htmlFor="password" className="text-sm font-medium">{tr("Пароль", "Password")}</label>
              <Input
                id="password"
                data-testid="input-password"
                type="password"
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                placeholder={mode === "register" ? tr("Минимум 6 символов", "At least 6 characters") : tr("Введите пароль", "Enter your password")}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-11"
                onKeyDown={(e) => e.key === "Enter" && canSubmit && handleSubmit()}
              />
            </div>

            {/* Script Selection - register only */}
            {mode === "register" && (
              <div className="space-y-2">
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  {tr("Шугнанское письмо", "Shugni script")}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={script === "latin" ? "default" : "secondary"}
                    size="sm"
                    onClick={() => setScript("latin")}
                    data-testid="script-latin"
                    className="h-9"
                  >
                    {tr("Латиница", "Latin")}
                  </Button>
                  <Button
                    type="button"
                    variant={script === "cyrillic" ? "default" : "secondary"}
                    size="sm"
                    onClick={() => setScript("cyrillic")}
                    data-testid="script-cyrillic"
                    className="h-9"
                  >
                    {tr("Кириллица", "Cyrillic")}
                  </Button>
                </div>
              </div>
            )}

            {/* Error */}
            {error && (
              <p className="text-destructive text-xs text-center" data-testid="login-error">
                {error}
              </p>
            )}

            {/* Submit */}
            <button
              data-testid="button-login"
              className="btn-3d btn-apricot w-full h-14 text-base"
              disabled={!canSubmit || isPending}
              onClick={handleSubmit}
            >
              {isPending ? tr("Секунду…", "One moment…") : mode === "login" ? tr("Войти", "Log in") : tr("Создать аккаунт", "Create account")}
            </button>

            {/* Toggle mode */}
            <p className="text-center text-sm text-muted-foreground">
              {mode === "login" ? (
                <>
                  {tr("Нет аккаунта?", "No account?")}{" "}
                  <button
                    type="button"
                    className="text-primary underline-offset-4 hover:underline font-extrabold"
                    onClick={() => { setMode("register"); setError(null); }}
                  >
                    {tr("Зарегистрироваться", "Sign up")}
                  </button>
                </>
              ) : (
                <>
                  {tr("Уже есть аккаунт?", "Already have an account?")}{" "}
                  <button
                    type="button"
                    className="text-primary underline-offset-4 hover:underline font-extrabold"
                    onClick={() => { setMode("login"); setError(null); }}
                  >
                    {tr("Войти", "Log in")}
                  </button>
                </>
              )}
            </p>
          </CardContent>
        </Card>

        {/* Trouble signing in? Message the owner without an account */}
        <FeedbackButton variant="link" className="mt-3" />
      </div>
    </div>
  );
}
