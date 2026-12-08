import { useState } from "react";
import { motion } from "framer-motion";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Barsik } from "@/components/Barsik";
import { apiRequest, queryClient } from "@/lib/queryClient";

export type SpeakerLevel = "native" | "understand" | "learner";
export interface About { hometown: string; speakerLevel: SpeakerLevel | null; answered: boolean }

export const SPEAKER_OPTIONS: { value: SpeakerLevel; title: string; hint: string }[] = [
  { value: "native", title: "Шугнанский — мой родной язык", hint: "Вы поможете проверять слова" },
  { value: "understand", title: "Понимаю, но говорю плохо", hint: "Уроки и проверка слов" },
  { value: "learner", title: "Учу с нуля", hint: "Начнём с уроков" },
];

// Place names only (no Shugni text): the owner can change this list
const PLACES = ["Хорог", "Шугнанский район", "Рошткалинский район", "Рушан / Бартанг", "Душанбе", "Россия", "Другая страна"];

export function useAbout(enabled = true) {
  return useQuery<About>({
    queryKey: ["/api/me/about"],
    queryFn: async () => (await apiRequest("GET", "/api/me/about")).json(),
    enabled,
    staleTime: 5 * 60_000,
  });
}

/**
 * "Расскажите о себе": where you are from and how well you know Shugni.
 * Shown once after sign-in (can be skipped) and from Profile. The answers
 * guide people: native speakers to checking words, learners to lessons.
 */
export function AboutYouDialog({ initial, onDone }: { initial?: About; onDone: () => void }) {
  const [, setLocation] = useLocation();
  const [level, setLevel] = useState<SpeakerLevel | null>(initial?.speakerLevel ?? null);
  const startPlace = initial?.hometown ?? "";
  const [place, setPlace] = useState(PLACES.includes(startPlace) ? startPlace : startPlace ? "other" : "");
  const [otherPlace, setOtherPlace] = useState(PLACES.includes(startPlace) ? "" : startPlace);

  const save = useMutation({
    mutationFn: async (skip: boolean) => {
      const hometown = skip ? (initial?.hometown ?? "") : place === "other" ? otherPlace.trim() : place;
      const body = skip ? { hometown, speakerLevel: initial?.speakerLevel ?? null } : { hometown, speakerLevel: level };
      return (await apiRequest("PUT", "/api/me/about", body)).json();
    },
    onSuccess: (about: About, skip) => {
      queryClient.setQueryData(["/api/me/about"], about);
      queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
      onDone();
      if (skip || initial?.answered) return;
      // Guide: native speakers to the words page, everyone else to lessons
      setLocation(about.speakerLevel === "native" ? "/words" : "/learn");
    },
  });

  return (
    <div className="fixed inset-0 z-[66] flex items-end sm:items-center justify-center bg-foreground/50 px-4 pb-4 sm:pb-0" data-testid="about-dialog">
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="w-full max-w-sm bg-card rounded-3xl overflow-hidden border-2 border-border max-h-[92vh] overflow-y-auto"
      >
        <div className="pt-6 px-6 text-center">
          <Barsik mood="happy" size={88} className="mx-auto" />
          <h2 className="font-display font-bold text-xl mt-1">Расскажите о себе</h2>
          <p className="text-xs text-muted-foreground mt-1">
            Так мы подскажем, с чего начать. Откуда вы — видит только модератор.
          </p>
        </div>

        <div className="p-5 space-y-5">
          <div className="space-y-2">
            <p className="text-sm font-bold">Как вы знаете шугнанский?</p>
            {SPEAKER_OPTIONS.map((o) => (
              <button
                key={o.value}
                data-testid={`about-level-${o.value}`}
                onClick={() => setLevel(o.value)}
                className={`w-full text-left rounded-xl border-2 px-3 py-2.5 transition-all ${
                  level === o.value ? "border-primary bg-primary/10" : "border-border"
                }`}
              >
                <div className={`text-sm font-semibold ${level === o.value ? "text-primary" : ""}`}>{o.title}</div>
                <div className="text-[11px] text-muted-foreground">{o.hint}</div>
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-bold">Откуда вы или ваша семья?</p>
            <div className="flex flex-wrap gap-1.5">
              {[...PLACES, "other"].map((p) => (
                <button
                  key={p}
                  onClick={() => setPlace(p)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                    place === p ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground"
                  }`}
                >
                  {p === "other" ? "Другое…" : p}
                </button>
              ))}
            </div>
            {place === "other" && (
              <Input
                autoFocus
                maxLength={80}
                placeholder="Кишлак, город или страна"
                value={otherPlace}
                onChange={(e) => setOtherPlace(e.target.value)}
                className="h-9 text-sm"
              />
            )}
          </div>

          <div className="space-y-2">
            <Button
              className="w-full h-11 font-bold"
              data-testid="about-save"
              disabled={!level || save.isPending}
              onClick={() => save.mutate(false)}
            >
              Сохранить
            </Button>
            <Button
              variant="ghost"
              className="w-full h-9 text-xs text-muted-foreground"
              disabled={save.isPending}
              onClick={() => (initial?.answered ? onDone() : save.mutate(true))}
            >
              {initial?.answered ? "Отмена" : "Пропустить"}
            </Button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
