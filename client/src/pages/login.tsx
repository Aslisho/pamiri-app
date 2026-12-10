import React, { useState } from "react";
import { useHashLocation } from "wouter/use-hash-location";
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

// Sign in and sign up (simplified 10 Dec 2026: two big choices at the top,
// fewer fields, plain words). #/signup opens straight on "Я здесь впервые".
export default function LoginPage({ startMode = "login" }: { startMode?: "login" | "register" }) {
  const [, navigate] = useHashLocation();
  const { setUser } = useUser();
  const [mode, setMode] = useState<"login" | "register">(startMode);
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
      navigate("/learn");
    },
    onError: (err: Error) => {
      try {
        const body = JSON.parse(err.message.substring(err.message.indexOf("{")));
        setError(body.error || "Что-то пошло не так");
      } catch {
        setError("Неверное имя пользователя или пароль");
      }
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
      navigate("/learn");
    },
    onError: (err: Error) => {
      try {
        const body = JSON.parse(err.message.substring(err.message.indexOf("{")));
        setError(body.error || "Что-то пошло не так");
      } catch {
        setError("Ошибка регистрации");
      }
    },
  });

  const isPending = loginMutation.isPending || registerMutation.isPending;
  // Same rule as the server (registerUserSchema), checked while typing so a
  // Cyrillic or too-short username is explained before the form is sent
  const usernameProblem =
    mode !== "register" || username.trim().length === 0 ? null
    : !/^[A-Za-z0-9_.-]+$/.test(username.trim()) ? "Только английские буквы и цифры, без пробелов. Например: farida77"
    : username.trim().length < 3 ? "Минимум 3 символа"
    : username.trim().length > 32 ? "Максимум 32 символа"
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
            <p className="font-display font-bold text-base leading-tight">{mode === "login" ? "С возвращением!" : "Привет! Я Барсик 🐾"}</p>
            <p className="text-sm text-muted-foreground font-semibold">{mode === "login" ? "Введите имя и пароль." : "Придумайте имя и пароль — и начнём учить шугнанский."}</p>
          </div>
        </div>

        <Card>
          <CardContent className="pt-5 space-y-5">
            {/* Two big choices instead of a small link at the bottom */}
            <div className="grid grid-cols-2 gap-1 bg-muted rounded-2xl p-1" role="tablist">
              {([["register", "Я здесь впервые"], ["login", "У меня есть аккаунт"]] as const).map(([m, label]) => (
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

            {/* Name to show - register only, first and friendliest question */}
            {mode === "register" && (
              <div className="space-y-1.5">
                <label htmlFor="display-name" className="text-base font-bold">Как вас зовут?</label>
                <Input
                  id="display-name"
                  placeholder="Например: Фарида"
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
                {mode === "register" ? "Придумайте имя для входа" : "Имя для входа или email"}
              </label>
              <Input
                id="username"
                data-testid="input-username"
                placeholder={mode === "register" ? "Например: farida77" : "Ваше имя для входа"}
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
                  {usernameProblem ?? "Английскими буквами, можно с цифрами. Запишите его, чтобы не забыть."}
                </p>
              )}
            </div>

            {/* Email - register only, optional */}
            {mode === "register" && (
              <div className="space-y-1.5">
                <label className="text-base font-bold">
                  Email <span className="text-muted-foreground font-normal text-sm">(можно пропустить)</span>
                </label>
                <Input
                  type="email"
                  placeholder="Поможет, если забудете пароль"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-12 text-base"
                />
              </div>
            )}

            {/* Password */}
            <div className="space-y-1.5">
              <label htmlFor="password" className="text-base font-bold">{mode === "register" ? "Придумайте пароль" : "Пароль"}</label>
              <Input
                id="password"
                data-testid="input-password"
                type="password"
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                placeholder={mode === "register" ? "Не меньше 6 букв или цифр" : "Ваш пароль"}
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
              {isPending ? "Секунду…" : mode === "login" ? "Войти" : "Начать! 🚀"}
            </button>

          </CardContent>
        </Card>

        {/* Trouble signing in? Message the owner without an account */}
        <FeedbackButton variant="link" />
      </div>
    </div>
  );
}
