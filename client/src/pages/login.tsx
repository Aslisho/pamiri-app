import React, { useState } from "react";
import { useHashLocation } from "wouter/use-hash-location";
import { useMutation } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, CheckCircle, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { ZivLogo } from "@/components/ZivLogo";
import { useUser } from "@/contexts/UserContext";
import { apiRequest } from "@/lib/queryClient";

type Mode = "login" | "register" | "forgot" | "reset";

export default function LoginPage() {
  const [, navigate] = useHashLocation();
  const { setUser } = useUser();
  const [mode, setMode] = useState<Mode>("login");

  // Login / register fields
  const [usernameOrEmail, setUsernameOrEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [registerEmail, setRegisterEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Forgot / reset fields
  const [forgotEmail, setForgotEmail] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [forgotSent, setForgotSent] = useState(false);
  const [resetDone, setResetDone] = useState(false);


  const loginMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/login", {
        usernameOrEmail: usernameOrEmail.trim(),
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
        setError("Неверные данные для входа");
      }
    },
  });

  const registerMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/register", {
        username: usernameOrEmail.trim(),
        displayName: displayName.trim() || usernameOrEmail.trim(),
        email: registerEmail.trim() || undefined,
        password,
        preferredLanguage: "ru",
        preferredScript: "latin",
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

  const forgotMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/forgot-password", {
        email: forgotEmail.trim().toLowerCase(),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Ошибка");
      }
      return res.json();
    },
    onSuccess: () => {
      setError(null);
      setForgotSent(true);
    },
    onError: (err: Error) => {
      setError(err.message || "Ошибка");
    },
  });

  const resetMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/reset-password", {
        token: resetToken.trim().toUpperCase(),
        newPassword: resetNewPassword,
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Ошибка");
      }
      return res.json();
    },
    onSuccess: () => {
      setError(null);
      setResetDone(true);
    },
    onError: (err: Error) => {
      setError(err.message || "Неверный или истёкший код");
    },
  });

  const isPending = loginMutation.isPending || registerMutation.isPending;
  const canSubmit =
    usernameOrEmail.trim().length > 0 &&
    password.length >= (mode === "register" ? 6 : 1);

  const handleSubmit = () => {
    setError(null);
    if (mode === "login") loginMutation.mutate();
    else registerMutation.mutate();
  };

  const goBack = () => {
    setMode("login");
    setError(null);
    setForgotSent(false);
    setResetDone(false);
    setForgotEmail("");
    setResetToken("");
    setResetNewPassword("");
  };

  return (
    <div className="login-bg min-h-screen flex flex-col items-center justify-center p-6 relative overflow-hidden">
      {/* Decorative blobs */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <motion.div className="absolute -top-10 -left-10 w-40 h-40 rounded-full bg-primary/10 blur-3xl"
          animate={{ y: [0, 20, 0], x: [0, 10, 0] }} transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }} />
        <motion.div className="absolute top-1/4 -right-16 w-56 h-56 rounded-full bg-amber-500/10 blur-3xl"
          animate={{ y: [0, -30, 0], x: [0, -15, 0] }} transition={{ duration: 10, repeat: Infinity, ease: "easeInOut" }} />
        <motion.div className="absolute bottom-20 left-1/4 w-32 h-32 rounded-full bg-orange-400/10 blur-2xl"
          animate={{ y: [0, 15, 0] }} transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }} />
      </div>

      <div className="w-full max-w-sm space-y-8 relative z-10">
        {/* Logo */}
        <motion.div className="text-center space-y-3"
          initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6, ease: "easeOut" }}>
          <motion.div className="flex justify-center" initial={{ y: -20 }} animate={{ y: 0 }}
            transition={{ delay: 0.2, type: "spring", stiffness: 200 }}>
            <div className="w-24 h-24 rounded-[28px] flex items-center justify-center text-white"
              style={{ background: "linear-gradient(135deg, #f59e0b 0%, #f97316 55%, #ea580c 100%)", boxShadow: "0 8px 40px rgba(249,115,22,0.40), 0 2px 8px rgba(0,0,0,0.3)" }}>
              <ZivLogo size={52} />
            </div>
          </motion.div>
          <motion.h1 className="text-4xl font-black tracking-tight text-foreground" data-testid="app-title"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }}>Deve</motion.h1>
          <motion.p className="text-xs font-semibold tracking-[0.2em] uppercase" style={{ color: "#f59e0b" }}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.35 }}>Памирский язык</motion.p>
          <motion.p className="text-sm text-muted-foreground"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }}>Учи шугнанский памирский язык</motion.p>
        </motion.div>

        <AnimatePresence mode="wait">
          {/* ── Login / Register ──────────────────────────────────── */}
          {(mode === "login" || mode === "register") && (
            <motion.div key="auth" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
              <Card className="border-border/60">
                <CardContent className="pt-6 space-y-5">

                  {/* Username or email */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">
                      {mode === "register" ? "Имя пользователя" : "Имя пользователя или Email"}
                    </label>
                    <Input
                      data-testid="input-username"
                      placeholder={mode === "register" ? "Придумайте имя пользователя" : "Введите имя или email"}
                      value={usernameOrEmail}
                      onChange={(e) => setUsernameOrEmail(e.target.value)}
                      className="h-11"
                      onKeyDown={(e) => e.key === "Enter" && canSubmit && handleSubmit()}
                    />
                  </div>

                  {/* Display name - register only */}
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

                  {/* Email - register only (optional) */}
                  {mode === "register" && (
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium flex items-center gap-1.5">
                        Email
                        <span className="text-xs font-normal text-muted-foreground">(для сброса пароля)</span>
                      </label>
                      <Input
                        type="email"
                        placeholder="your@email.com"
                        value={registerEmail}
                        onChange={(e) => setRegisterEmail(e.target.value)}
                        className="h-11"
                      />
                    </div>
                  )}

                  {/* Password */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Пароль</label>
                    <Input
                      data-testid="input-password"
                      type="password"
                      placeholder={mode === "register" ? "Минимум 6 символов" : "Введите пароль"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="h-11"
                      onKeyDown={(e) => e.key === "Enter" && canSubmit && handleSubmit()}
                    />
                  </div>


                  {error && (
                    <p className="text-destructive text-xs text-center" data-testid="login-error">{error}</p>
                  )}

                  <Button data-testid="button-login" className="w-full h-12 text-base font-semibold"
                    disabled={!canSubmit || isPending} onClick={handleSubmit}>
                    {isPending ? "..." : mode === "login" ? "Войти" : "Зарегистрироваться"}
                  </Button>

                  {/* Forgot password - login only */}
                  {mode === "login" && (
                    <p className="text-center text-xs text-muted-foreground">
                      <button type="button" className="text-primary underline-offset-4 hover:underline"
                        onClick={() => { setMode("forgot"); setError(null); }}>
                        Забыли пароль?
                      </button>
                    </p>
                  )}

                  {/* Toggle mode */}
                  <p className="text-center text-sm text-muted-foreground">
                    {mode === "login" ? (
                      <>Нет аккаунта?{" "}
                        <button type="button" className="text-primary underline-offset-4 hover:underline font-medium"
                          onClick={() => { setMode("register"); setError(null); }}>
                          Зарегистрироваться
                        </button>
                      </>
                    ) : (
                      <>Уже есть аккаунт?{" "}
                        <button type="button" className="text-primary underline-offset-4 hover:underline font-medium"
                          onClick={() => { setMode("login"); setError(null); }}>
                          Войти
                        </button>
                      </>
                    )}
                  </p>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* ── Forgot Password ───────────────────────────────────── */}
          {mode === "forgot" && !resetDone && (
            <motion.div key="forgot" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
              <Card className="border-border/60">
                <CardContent className="pt-6 space-y-5">
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={goBack} className="text-muted-foreground hover:text-foreground">
                      <ArrowLeft size={18} />
                    </button>
                    <div>
                      <p className="text-sm font-semibold">Сброс пароля</p>
                      <p className="text-xs text-muted-foreground">Отправим ссылку на ваш email</p>
                    </div>
                  </div>

                  {!forgotSent ? (
                    <>
                      <div className="space-y-1.5">
                        <label className="text-sm font-medium">Email</label>
                        <Input
                          type="email"
                          placeholder="your@email.com"
                          value={forgotEmail}
                          onChange={(e) => setForgotEmail(e.target.value)}
                          className="h-11"
                          onKeyDown={(e) => e.key === "Enter" && forgotEmail.includes("@") && forgotMutation.mutate()}
                        />
                      </div>

                      {error && <p className="text-destructive text-xs text-center">{error}</p>}

                      <Button className="w-full h-11"
                        disabled={!forgotEmail.includes("@") || forgotMutation.isPending}
                        onClick={() => { setError(null); forgotMutation.mutate(); }}>
                        {forgotMutation.isPending ? "..." : "Отправить ссылку"}
                      </Button>
                    </>
                  ) : (
                    <>
                      <div className="rounded-xl bg-muted p-4 space-y-3 text-center">
                        <div className="flex justify-center">
                          <Mail size={28} className="text-primary" />
                        </div>
                        <p className="text-sm font-semibold">Письмо отправлено!</p>
                        <p className="text-xs text-muted-foreground">
                          Проверьте почту <strong>{forgotEmail}</strong> и перейдите по ссылке в письме. Ссылка действует 15 минут.
                        </p>
                      </div>

                      <p className="text-xs text-center text-muted-foreground">
                        Уже есть код?{" "}
                        <button type="button" className="text-primary hover:underline"
                          onClick={() => setMode("reset")}>
                          Ввести вручную
                        </button>
                      </p>
                    </>
                  )}
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* ── Reset Password (enter token manually) ─────────────── */}
          {mode === "reset" && !resetDone && (
            <motion.div key="reset" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
              <Card className="border-border/60">
                <CardContent className="pt-6 space-y-5">
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setMode("forgot")} className="text-muted-foreground hover:text-foreground">
                      <ArrowLeft size={18} />
                    </button>
                    <div>
                      <p className="text-sm font-semibold">Введите код сброса</p>
                      <p className="text-xs text-muted-foreground">Код из письма + новый пароль</p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Код из письма</label>
                    <Input
                      placeholder="XXXXXXXX"
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value.toUpperCase())}
                      className="h-11 font-mono tracking-widest"
                      maxLength={8}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Новый пароль</label>
                    <Input
                      type="password"
                      placeholder="Минимум 6 символов"
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      className="h-11"
                    />
                  </div>

                  {error && <p className="text-destructive text-xs text-center">{error}</p>}

                  <Button className="w-full h-11"
                    disabled={resetToken.trim().length < 8 || resetNewPassword.length < 6 || resetMutation.isPending}
                    onClick={() => { setError(null); resetMutation.mutate(); }}>
                    {resetMutation.isPending ? "..." : "Сменить пароль"}
                  </Button>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* ── Success ───────────────────────────────────────────── */}
          {resetDone && (
            <motion.div key="reset-done" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}>
              <Card className="border-border/60">
                <CardContent className="pt-8 pb-8 text-center space-y-4">
                  <div className="flex justify-center">
                    <CheckCircle size={48} className="text-green-500" />
                  </div>
                  <p className="font-semibold">Пароль успешно изменён!</p>
                  <Button className="w-full h-11" onClick={goBack}>Войти</Button>
                </CardContent>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
