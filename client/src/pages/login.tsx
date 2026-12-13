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

// Sign in and sign up (simplified 10 Dec 2026: two big choices at the top,
// fewer fields, plain words). #/signup opens straight on "Я здесь впервые".
export default function LoginPage({ startMode }: { startMode?: "login" | "register" }) {
  const [, navigate] = useHashLocation();
  const { setUser } = useUser();
  const [mode, setMode] = useState<"login" | "register">(() => { const m = takeLoginMode(); return startMode ?? m; });
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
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
        preferredScript: "latin",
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
    : !/^[A-Za-z0-9_.-]+$/.test(username.trim()) ? tr("Только английские буквы и цифры, без пробелов. Например: farida77", "Only English letters and numbers, no spaces. For example: farida77")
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
            <p className="font-display font-bold text-base leading-tight">{mode === "login" ? tr("С возвращением!", "Welcome back!") : tr("Привет! Я Барсик 🐾", "Hi! I'm Barsik 🐾")}</p>
            <p className="text-sm text-muted-foreground font-semibold">{mode === "login" ? tr("Введите имя и пароль.", "Enter your name and password.") : tr("Придумайте имя и пароль — и начнём учить шугнанский.", "Pick a name and a password, and let's start learning Shugni.")}</p>
          </div>
        </div>

        <Card>
          <CardContent className="pt-6 space-y-5">
            {/* Two big choices instead of a small link at the bottom */}
            <div className="grid grid-cols-2 gap-1 bg-muted rounded-2xl p-1" role="tablist">
              {([["register", tr("Я здесь впервые", "I'm new here")], ["login", tr("У меня есть аккаунт", "I have an account")]] as const).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  data-testid={`tab-${m}`}
                  onClick={() => { setMode(m); setError(null); }}
                  className={`rounded-xl py-2.5 px-1 text-sm font-extrabold leading-tight transition-colors ${mode === m ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground"}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Name to show - register only, the first and friendliest question */}
            {mode === "register" && (
              <div className="space-y-1.5">
                <label htmlFor="display-name" className="text-base font-bold">{tr("Как вас зовут?", "What's your name?")}</label>
                <Input
                  id="display-name"
                  placeholder={tr("Например: Фарида", "For example: Farida")}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="h-12 text-base"
                  data-testid="input-display-name"
                />
              </div>
            )}

            {/* Username */}
            <div className="space-y-1.5">
              <label htmlFor="username" className="text-base font-bold">
                {mode === "register" ? tr("Придумайте имя для входа", "Pick a name to log in with") : tr("Имя для входа или email", "Login name or email")}
              </label>
              <Input
                id="username"
                data-testid="input-username"
                placeholder={mode === "register" ? tr("Например: farida77", "For example: farida77") : tr("Ваше имя для входа", "Your login name")}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={`h-12 text-base ${usernameProblem ? "border-destructive focus-visible:ring-destructive" : ""}`}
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
                  {usernameProblem ?? tr("Английскими буквами, можно с цифрами. Запишите его, чтобы не забыть.", "English letters, numbers are fine. Write it down so you don't forget.")}
                </p>
              )}
            </div>

            {/* Email - register only, optional */}
            {mode === "register" && (
              <div className="space-y-1.5">
                <label className="text-base font-bold">
                  Email <span className="text-muted-foreground font-normal text-sm">{tr("(можно пропустить)", "(you can skip it)")}</span>
                </label>
                <Input
                  type="email"
                  placeholder={tr("Поможет, если забудете пароль", "Helps if you forget your password")}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-12 text-base"
                />
              </div>
            )}

            {/* Password */}
            <div className="space-y-1.5">
              <label htmlFor="password" className="text-base font-bold">{mode === "register" ? tr("Придумайте пароль", "Pick a password") : tr("Пароль", "Password")}</label>
              <Input
                id="password"
                data-testid="input-password"
                type="password"
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                placeholder={mode === "register" ? tr("Не меньше 6 букв или цифр", "At least 6 letters or numbers") : tr("Ваш пароль", "Your password")}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-12 text-base"
                onKeyDown={(e) => e.key === "Enter" && canSubmit && handleSubmit()}
              />
            </div>

            {/* Error */}
            {error && (
              <p className="text-destructive text-sm font-semibold text-center" data-testid="login-error">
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
              {isPending ? tr("Секунду…", "One moment…") : mode === "login" ? tr("Войти", "Log in") : tr("Начать! 🚀", "Let's go! 🚀")}
            </button>

          </CardContent>
        </Card>

        {/* Trouble signing in? Message the owner without an account */}
        <FeedbackButton variant="link" />
      </div>
    </div>
  );
}
