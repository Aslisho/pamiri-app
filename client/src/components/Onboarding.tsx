import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { BookOpen, Users, Zap, ChevronRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useUser } from "@/contexts/UserContext";
import { apiRequest } from "@/lib/queryClient";
import { Link } from "wouter";

const ONBOARDING_KEY = "deve-onboarded";

export function hasCompletedOnboarding(): boolean {
  return localStorage.getItem(ONBOARDING_KEY) === "true";
}

export function markOnboardingComplete(): void {
  localStorage.setItem(ONBOARDING_KEY, "true");
}

const STEPS = [
  {
    icon: BookOpen,
    emoji: "🏔️",
    title: "Добро пожаловать в Deve!",
    titleSgh: "Salōmolek!",
    body: "Deve — приложение для изучения шугнанского языка. Учите слова в своём темпе, когда удобно — дома, в дороге, в любое время.",
    color: "from-amber-500 to-orange-500",
  },
  {
    icon: Zap,
    emoji: "⚡",
    title: "Учиться — это интересно",
    titleSgh: "Ẋeydo!",
    body: "Тесты, карточки, игры на сопоставление слов. За каждый правильный ответ вы получаете XP и открываете новые темы.",
    color: "from-violet-500 to-purple-600",
  },
  {
    icon: Users,
    emoji: "🤝",
    title: "Живой словарь",
    titleSgh: "Jamoat!",
    body: "Знаете слово, которого нет в словаре? Добавьте его. Другие пользователи проверят — и оно появится для всех.",
    color: "from-emerald-500 to-teal-600",
  },
];

export function Onboarding({ onDone }: { onDone: () => void }) {
  const { user, setUser } = useUser();
  const [step, setStep] = useState(0);
  const [script, setScript] = useState<"latin" | "cyrillic">(
    (user?.preferredScript as "latin" | "cyrillic") ?? "latin"
  );
  const [saving, setSaving] = useState(false);

  const isLast = step === STEPS.length - 1;
  const current = STEPS[step];
  const Icon = current.icon;

  const handleNext = async () => {
    if (!isLast) {
      setStep((s) => s + 1);
      return;
    }
    // Save script preference and mark done
    setSaving(true);
    try {
      if (user && script !== user.preferredScript) {
        const res = await apiRequest("PUT", "/api/users/preferences", {
          preferredScript: script,
          preferredLanguage: user.preferredLanguage,
        });
        setUser(await res.json());
      }
    } catch {
      // non-blocking
    } finally {
      markOnboardingComplete();
      setSaving(false);
      onDone();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm px-4 pb-4 sm:pb-0">
      <AnimatePresence mode="wait">
        <motion.div
          key={step}
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          transition={{ duration: 0.3 }}
          className="w-full max-w-sm bg-card rounded-3xl overflow-hidden shadow-2xl"
        >
          {/* Colored header */}
          <div className={`bg-gradient-to-br ${current.color} p-8 text-center`}>
            <div className="text-5xl mb-3">{current.emoji}</div>
            <Icon size={28} className="mx-auto text-white/80 mb-2" />
            <h2 className="text-xl font-black text-white">{current.title}</h2>
            <p className="text-sm text-white/70 mt-0.5 font-medium">{current.titleSgh}</p>
          </div>

          {/* Body */}
          <div className="p-6 space-y-5">
            <p className="text-sm text-muted-foreground leading-relaxed text-center">
              {current.body}
            </p>

            {/* Script picker on last step */}
            {isLast && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-center text-muted-foreground uppercase tracking-wide">
                  Выберите вид написания шугнанского
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setScript("latin")}
                    className={`rounded-xl border-2 py-3 text-sm font-semibold transition-all ${
                      script === "latin"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground"
                    }`}
                  >
                    <div className="text-base font-bold">Abc</div>
                    Латиница
                  </button>
                  <button
                    onClick={() => setScript("cyrillic")}
                    className={`rounded-xl border-2 py-3 text-sm font-semibold transition-all ${
                      script === "cyrillic"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground"
                    }`}
                  >
                    <div className="text-base font-bold">Абв</div>
                    Кириллица
                  </button>
                </div>
              </div>
            )}

            {/* Step dots */}
            <div className="flex justify-center gap-2">
              {STEPS.map((_, i) => (
                <div
                  key={i}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    i === step ? "w-6 bg-primary" : "w-1.5 bg-muted"
                  }`}
                />
              ))}
            </div>

            {/* CTA */}
            <Button
              className="w-full h-12 text-base font-bold"
              onClick={handleNext}
              disabled={saving}
            >
              {isLast ? (
                <>
                  <Check size={18} className="mr-2" />
                  Начать учиться!
                </>
              ) : (
                <>
                  Далее
                  <ChevronRight size={18} className="ml-2" />
                </>
              )}
            </Button>

            {!isLast && (
              <button
                onClick={() => { markOnboardingComplete(); onDone(); }}
                className="w-full text-xs text-muted-foreground text-center py-1 hover:text-foreground transition-colors"
              >
                Пропустить
              </button>
            )}
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
