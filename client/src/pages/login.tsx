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

/**
 * Turn a failed request into words for the person. apiRequest throws
 * "status: message", with the server's own message already taken out of the
 * JSON, so show that message. When the server can't be reached or is down
 * (no status, or 5xx with an HTML page from the host), say so plainly instead
 * of "wrong password", so nobody is told their password is wrong when it isn't.
 */
function loginErrorText(err: Error, fallback: string): string {
  const m = /^(\d{3}):\s*([\s\S]*)$/.exec(err?.message || "");
  if (!m) return "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.";
  const status = Number(m[1]);
  const text = m[2].trim();
  if (status >= 500 || text.startsWith("<")) {
    return "Сервер Deve сейчас не отвечает. Попробуйте чуть позже.";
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
      setError(loginErrorText(err, "Неверное имя пользователя или пароль"));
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
      setError(loginErrorText(err, "Ошибка регистрации"));
    },
  });

  const isPending = loginMutation.isPending || registerMutation.isPending;
  // Same rule as the server (registerUserSchema), checked while typing so a
  // Cyrillic or too-short username is explained before the form is sent
  const usernameProblem =
    mode !== "register" || username.trim().length === 0 ? null
    : !/^[A-Za-z0-9_.-]+$/.test(username.trim()) ? "Только латинские буквы, цифры и _ . - (без пробелов)"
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
            <p className="font-display font-bold text-base leading-tight">{mode === "login" ? "С возвращением!" : "Давайте знакомиться"}</p>
            <p className="text-sm text-muted-foreground font-semibold">{mode === "login" ? "Тропа ждёт вас." : "Аккаунт нужен, чтобы сохранять путь."}</p>
          </div>
        </div>

        <Card>
          <CardContent className="pt-6 space-y-5">
            {/* Username */}
            <div className="space-y-1.5">
              <label htmlFor="username" className="text-sm font-medium">
                {mode === "register" ? "Имя пользователя" : "Имя пользователя или email"}
              </label>
              <Input
                id="username"
                data-testid="input-username"
                placeholder={mode === "register" ? "Например: aslisho_99" : "Введите имя пользователя или email"}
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
                  {usernameProblem ?? "Латинские буквы, цифры и _ . - · от 3 символов"}
                </p>
              )}
            </div>

            {/* Display Name - register only */}
            {mode === "register" && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Отображаемое имя</label>
                <Input
                  placeholder="Как вас называть? (необязательно)"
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
                  Email <span className="text-muted-foreground font-normal">(необязательно)</span>
                </label>
                <Input
                  type="email"
                  placeholder="Для напоминаний о серии"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-11"
                />
              </div>
            )}

            {/* Password */}
            <div className="space-y-1.5">
              <label htmlFor="password" className="text-sm font-medium">Пароль</label>
              <Input
                id="password"
                data-testid="input-password"
                type="password"
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                placeholder={mode === "register" ? "Минимум 6 символов" : "Введите пароль"}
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
                  Шугнанское письмо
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
                    Латиница
                  </Button>
                  <Button
                    type="button"
                    variant={script === "cyrillic" ? "default" : "secondary"}
                    size="sm"
                    onClick={() => setScript("cyrillic")}
                    data-testid="script-cyrillic"
                    className="h-9"
                  >
                    Кириллица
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
              {isPending ? "Секунду…" : mode === "login" ? "Войти" : "Создать аккаунт"}
            </button>

            {/* Toggle mode */}
            <p className="text-center text-sm text-muted-foreground">
              {mode === "login" ? (
                <>
                  Нет аккаунта?{" "}
                  <button
                    type="button"
                    className="text-primary underline-offset-4 hover:underline font-extrabold"
                    onClick={() => { setMode("register"); setError(null); }}
                  >
                    Зарегистрироваться
                  </button>
                </>
              ) : (
                <>
                  Уже есть аккаунт?{" "}
                  <button
                    type="button"
                    className="text-primary underline-offset-4 hover:underline font-extrabold"
                    onClick={() => { setMode("login"); setError(null); }}
                  >
                    Войти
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
