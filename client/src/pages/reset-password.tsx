import { useState } from "react";
import { useParams } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { useMutation } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { ZivLogo } from "@/components/ZivLogo";
import { apiRequest } from "@/lib/queryClient";
import { tr } from "@/lib/translations";

export default function ResetPasswordPage() {
  const { token: urlToken } = useParams<{ token: string }>();
  const [, navigate] = useHashLocation();
  const [token, setToken] = useState(urlToken?.toUpperCase() ?? "");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const resetMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/reset-password", {
        token: token.trim().toUpperCase(),
        newPassword,
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || tr("Ошибка", "Error"));
      }
      return res.json();
    },
    onSuccess: () => {
      setError(null);
      setDone(true);
    },
    onError: (err: Error) => {
      setError(err.message || tr("Неверный или истёкший код", "The code is wrong or has expired"));
    },
  });

  return (
    <div className="login-bg min-h-screen flex flex-col items-center justify-center p-6 relative overflow-hidden">
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <motion.div className="absolute -top-10 -left-10 w-40 h-40 rounded-full bg-primary/10 blur-3xl"
          animate={{ y: [0, 20, 0] }} transition={{ duration: 8, repeat: Infinity }} />
        <motion.div className="absolute bottom-20 right-10 w-32 h-32 rounded-full bg-primary/10 blur-2xl"
          animate={{ y: [0, 15, 0] }} transition={{ duration: 6, repeat: Infinity }} />
      </div>

      <div className="w-full max-w-sm space-y-8 relative z-10">
        <div className="text-center space-y-3">
          <div className="flex justify-center">
            <div className="w-20 h-20 rounded-[24px] flex items-center justify-center text-white"
              style={{ background: "linear-gradient(135deg, #fb923c 0%, #f97316 45%, #f59e0b 100%)", boxShadow: "0 0 34px rgba(249,115,22,.45)" }}>
              <ZivLogo size={44} />
            </div>
          </div>
          <h1 className="text-3xl font-black tracking-tight">Deve</h1>
        </div>

        <Card className="border-border/60">
          <CardContent className="pt-6 space-y-5">
            {done ? (
              <div className="text-center space-y-4 py-4">
                <div className="flex justify-center">
                  <CheckCircle size={48} className="text-success" />
                </div>
                <p className="font-semibold">{tr("Пароль успешно изменён!", "Password changed!")}</p>
                <Button className="w-full h-11" onClick={() => navigate("/login")}>
                  {tr("Войти", "Log in")}
                </Button>
              </div>
            ) : (
              <>
                <div>
                  <p className="text-base font-semibold">{tr("Новый пароль", "New password")}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{tr("Введите новый пароль для вашего аккаунта", "Enter a new password for your account")}</p>
                </div>

                {/* Token field — pre-filled from URL, editable if expired */}
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">{tr("Код сброса", "Reset code")}</label>
                  <Input
                    placeholder="XXXXXXXX"
                    value={token}
                    onChange={(e) => setToken(e.target.value.toUpperCase())}
                    className="h-11 font-mono tracking-widest"
                    maxLength={8}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">{tr("Новый пароль", "New password")}</label>
                  <Input
                    type="password"
                    placeholder={tr("Минимум 6 символов", "At least 6 characters")}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="h-11"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && token.length >= 8 && newPassword.length >= 6) {
                        resetMutation.mutate();
                      }
                    }}
                  />
                </div>

                {error && <p className="text-destructive text-xs text-center">{error}</p>}

                <Button className="w-full h-11"
                  disabled={token.trim().length < 8 || newPassword.length < 6 || resetMutation.isPending}
                  onClick={() => { setError(null); resetMutation.mutate(); }}>
                  {resetMutation.isPending ? "..." : tr("Сменить пароль", "Change password")}
                </Button>

                <p className="text-center text-xs text-muted-foreground">
                  <button type="button" className="text-primary hover:underline"
                    onClick={() => navigate("/login")}>
                    {tr("Вернуться ко входу", "Back to log in")}
                  </button>
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
