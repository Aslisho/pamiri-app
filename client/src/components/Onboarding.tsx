import { useState } from "react";
import { getSaved, setSaved } from "@/lib/storage";
import { motion, AnimatePresence } from "framer-motion";
import { BookOpen, Users, Zap, ChevronRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useUser } from "@/contexts/UserContext";
import { apiRequest } from "@/lib/queryClient";
import { Link } from "wouter";
import { Barsik, type Mood } from "@/components/Barsik";
import { tr } from "@/lib/translations";

const ONBOARDING_KEY = "deve-onboarded";

export function hasCompletedOnboarding(): boolean {
  return getSaved(ONBOARDING_KEY) === "true";
}

export function markOnboardingComplete(): void {
  setSaved(ONBOARDING_KEY, "true");
}

const STEPS = [
  {
    icon: BookOpen,
    emoji: "🏔️",
    title: "Добро пожаловать в Deve!",
    titleEn: "Welcome to Deve!",
    titleSgh: "Salōmolek!",
    body: "Я Барсик, снежный барс. Поведу вас от Хорога до вершины: каждая тема — новый лагерь на тропе.",
    bodyEn: "I'm Barsik the snow leopard. I'll lead you from Khorog to the summit: every topic is a new camp on the trail.",
    mood: "happy" as Mood,
  },
  {
    icon: Zap,
    emoji: "⚡",
    title: "Учиться — это интересно",
    titleEn: "Learning is fun",
    titleSgh: "Ẋeydo!",
    body: "Урок занимает три минуты. Слова возвращаются для повторения как раз тогда, когда начинают забываться.",
    bodyEn: "A lesson takes three minutes. Words come back for review just when you start to forget them.",
    mood: "cheer" as Mood,
  },
  {
    icon: Users,
    emoji: "🤝",
    title: "Живой словарь",
    titleEn: "A living dictionary",
    titleSgh: "Jamoat!",
    body: "Знаете слово, которого нет в словаре? Добавьте его. Когда сообщество проверит слово, оно появится у всех.",
    bodyEn: "Know a word that isn't in the dictionary? Add it. Once the community checks it, everyone will see it.",
    mood: "think" as Mood,
  },
];

export function Onboarding({ onDone }: { onDone: () => void }) {
  const { user, setUser } = useUser();
  const [step, setStep] = useState(0);
  const [script, setScript] = useState<"latin" | "cyrillic">(
    (user?.preferredScript as "latin" | "cyrillic") ?? "latin"
  );
  const [saving, setSaving] = useState(false);

  // Clamped: a fast double tap on "Дальше" used to skip past the last step
  // and crash ("Cannot read properties of undefined (reading 'icon')")
  const isLast = step >= STEPS.length - 1;
  const current = STEPS[Math.min(step, STEPS.length - 1)];
  const Icon = current.icon;

  const handleNext = async () => {
    if (!isLast) {
      setStep((s) => Math.min(s + 1, STEPS.length - 1));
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
    <div className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-foreground/50 px-4 pb-4 sm:pb-0">
      <AnimatePresence mode="wait">
        <motion.div
          key={step}
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          transition={{ duration: 0.3 }}
          className="w-full max-w-sm bg-card rounded-3xl overflow-hidden border-2 border-border"
        >
          <div className="pt-7 px-6 text-center">
            <Barsik mood={current.mood} size={112} className="mx-auto" />
            <p className="word-text lang-sh text-lg mt-2">{current.titleSgh}</p>
            <h2 className="font-display font-bold text-xl mt-1">{tr(current.title, current.titleEn)}</h2>
          </div>

          {/* Body */}
          <div className="p-6 space-y-5">
            <p className="text-sm text-muted-foreground leading-relaxed text-center">
              {tr(current.body, current.bodyEn)}
            </p>

            {/* Script picker on last step */}
            {isLast && (
              <div className="space-y-2">
                <p className="text-sm font-bold text-center text-muted-foreground">
                  {tr("Выберите вид написания шугнанского", "Choose how to write Shugni")}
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
                    {tr("Латиница", "Latin")}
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
                    {tr("Кириллица", "Cyrillic")}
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
            <button
              className="btn-3d btn-apricot w-full h-14 text-base"
              onClick={handleNext}
              disabled={saving}
              data-testid="button-onboarding-next"
            >
              {isLast ? tr("Начать подъём", "Start the climb") : tr("Дальше", "Next")}
            </button>

            {!isLast && (
              <button
                onClick={() => { markOnboardingComplete(); onDone(); }}
                className="w-full text-sm font-bold text-muted-foreground text-center py-1 hover:text-foreground"
              >
                {tr("Пропустить", "Skip")}
              </button>
            )}
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
