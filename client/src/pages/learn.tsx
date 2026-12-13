import { useState, useEffect, useMemo, useRef, type ReactNode } from "react";
import { InstallBar } from "@/components/InstallApp";
import { Explain } from "@/components/HelpTip";
import { useQuery, useMutation } from "@tanstack/react-query";
import { X, Lock, Flag, Flame, Megaphone, Mountain, Gamepad2, Check, Sparkles, RotateCcw, Shuffle, BookOpen, Loader2 } from "lucide-react";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useLearning, refreshLearning, AUTOSTART_KEY, errorText } from "@/hooks/use-learning";
import { getCategoryName, type QuizQuestion, type Word } from "@shared/schema";
import { Barsik, type Mood } from "@/components/Barsik";
import { Chorkhona } from "@/components/Chorkhona";
import { CATEGORY_ICON, altitudeFromXp, formatMetres } from "@/lib/climb";
import { Link } from "wouter";
import { tr, isEnglish } from "@/lib/translations";

type View = "trail" | "intro" | "quiz" | "match" | "results";
type Meaning = { russian: string; tajik: string; english: string };
type LessonQuestion = QuizQuestion & {
  isNew?: boolean; isReview?: boolean; category?: string; direction?: string;
  emoji?: string; shugni?: string; meaning?: Meaning;
  warmup?: { options: Meaning[]; answerIndex: number };
};
/** A lesson is a list of steps: picture warm-ups in your own language,
 *  meeting each new word on a card, then the graded questions */
type Step = { kind: "warmup"; qi: number } | { kind: "meet"; qi: number } | { kind: "ask"; qi: number };

function buildSteps(qs: LessonQuestion[]): Step[] {
  const steps: Step[] = [];
  qs.forEach((q, qi) => { if (q.isNew && q.warmup) steps.push({ kind: "warmup", qi }); });
  qs.forEach((q, qi) => {
    if (q.isNew && q.meaning) steps.push({ kind: "meet", qi });
    steps.push({ kind: "ask", qi });
  });
  return steps;
}

/** The meaning in the learner's own language (Tajik when chosen and known) */
function ownMeaning(m: Meaning | undefined, lang: string): [string, string] {
  if (!m) return ["", ""];
  if (lang === "tj" && m.tajik) return [m.tajik, m.russian];
  if (lang === "en" && m.english) return [m.english, m.russian];
  return [m.russian, m.english];
}
interface Camp { category: string; wordCount: number; unlocked: boolean; level: number; xpRequired: number }

const BADGE_NAMES: Record<string, [string, string]> = {
  first_word: ["Первое слово", "First word"],
  perfectionist: ["Перфекционист", "Perfectionist"],
  streak_master: ["Мастер серии", "Streak master"],
  scholar: ["Знаток", "Scholar"],
  word_warrior: ["Хранитель слов", "Word warrior"],
  checker_10: ["Проверяющий", "Checker"],
  checker_50: ["Зоркий глаз", "Sharp eye"],
  checker_150: ["Опора словаря", "Pillar of the dictionary"],
  trusted_checker: ["Знаток языка", "Language expert"],
  expert: ["Эксперт словаря", "Dictionary expert"],
};

// A small celebration for answers in a row
const COMBO_CHEERS: Record<number, string> = { 3: "🔥", 5: "🔥🔥", 10: "🏆", 15: "🚀" };

const PRAISE: [string, string][] = [["Верно!", "Right!"], ["Отлично!", "Great!"], ["Так держать!", "Keep it up!"], ["Точно!", "Exactly!"], ["Молодец!", "Well done!"]];

/** "мама / mother" → ["мама", "mother"] */
function splitMeaning(s: string): [string, string] {
  const i = s.indexOf(" / ");
  if (i === -1) return [s, ""];
  // In English, the English half comes first
  return isEnglish() ? [s.slice(i + 3), s.slice(0, i)] : [s.slice(0, i), s.slice(i + 3)];
}

export default function LearnPage() {
  const { user, setUser } = useUser();
  const { lang } = useLanguage();
  const { data: learning } = useLearning();

  const [view, setView] = useState<View>("trail");
  const [gameMode, setGameMode] = useState<"quiz" | "match">("quiz");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [sheetCamp, setSheetCamp] = useState<Camp | null>(null);
  const [confirmExit, setConfirmExit] = useState(false);

  // Quiz
  const [questions, setQuestions] = useState<LessonQuestion[]>([]);
  const [currentQ, setCurrentQ] = useState(0);
  const [steps, setSteps] = useState<Step[]>([]);
  const [stepIdx, setStepIdx] = useState(0);
  const [warmChoice, setWarmChoice] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [showFeedback, setShowFeedback] = useState(false);

  // Match
  const [matchWords, setMatchWords] = useState<Word[]>([]);
  const [matchRound, setMatchRound] = useState(0);
  const [rightOrder, setRightOrder] = useState<number[]>([]);
  const [selectedLeft, setSelectedLeft] = useState<number | null>(null);
  const [selectedRight, setSelectedRight] = useState<number | null>(null);
  const [matchedIds, setMatchedIds] = useState<Set<number>>(new Set());
  const [wrongPairIds, setWrongPairIds] = useState<Set<number>>(new Set());
  const [matchScore, setMatchScore] = useState(0);
  const [matchLocked, setMatchLocked] = useState(false);

  // Intro cards (new topic)
  const [introWords, setIntroWords] = useState<Word[]>([]);
  const [introIndex, setIntroIndex] = useState(0);
  const [introRevealed, setIntroRevealed] = useState(false);
  const [pendingMode, setPendingMode] = useState<"quiz" | "match">("quiz");

  // Results
  const [quizResult, setQuizResult] = useState<any>(null);
  const [resultScore, setResultScore] = useState(0);
  const [resultTotal, setResultTotal] = useState(0);

  // ── Data ─────────────────────────────────────────────────────────
  const { data: camps, isLoading } = useQuery<Camp[]>({
    queryKey: ["/api/words/categories", user?.id],
    queryFn: async () => (await apiRequest("GET", `/api/words/categories/${user!.id}`)).json(),
    enabled: !!user,
  });

  const { data: xpLog } = useQuery<{ actionType: string; createdAt: string }[]>({
    queryKey: ["/api/xp-log", user?.id],
    queryFn: async () => (await apiRequest("GET", `/api/xp-log/${user!.id}`)).json(),
    enabled: !!user,
  });

  const { data: news } = useQuery<{ id: number; title: string; content: string }[]>({
    queryKey: ["/api/news"],
    queryFn: async () => (await apiRequest("GET", "/api/news")).json(),
    staleTime: 5 * 60 * 1000,
  });

  const startQuizMutation = useMutation({
    // No category: a path lesson (reviews due + new words)
    mutationFn: async (category: string | null) => {
      const query = category ? `?category=${encodeURIComponent(category)}` : "";
      return (await apiRequest("GET", `/api/quiz/${user!.id}${query}`)).json() as Promise<LessonQuestion[]>;
    },
    onSuccess: (data, category) => {
      setSelectedCategory(category);
      setQuestions(data);
      const built = buildSteps(data);
      setSteps(built);
      setStepIdx(0);
      setWarmChoice(null);
      setCurrentQ(built[0]?.qi ?? 0);
      setScore(0);
      setCombo(0);
      setSelectedAnswer(null);
      setShowFeedback(false);
      setGameMode("quiz");
      setSheetCamp(null);
      setView("quiz");
    },
  });

  const startMatchMutation = useMutation({
    mutationFn: async (category: string) =>
      (await apiRequest("GET", `/api/words?category=${encodeURIComponent(category)}`)).json() as Promise<Word[]>,
    onSuccess: (words, category) => {
      const shuffled = [...words].sort(() => Math.random() - 0.5);
      const count = Math.min(12, Math.floor(shuffled.length / 4) * 4);
      const gameWords = shuffled.slice(0, count);
      apiRequest("POST", "/api/game/start", { wordIds: gameWords.map((w) => w.id) }).catch(() => {});
      const round0 = gameWords.slice(0, 4);
      setSelectedCategory(category);
      setMatchWords(gameWords);
      setRightOrder([...round0].sort(() => Math.random() - 0.5).map((w) => w.id));
      setMatchRound(0);
      setMatchedIds(new Set());
      setMatchScore(0);
      setSelectedLeft(null);
      setSelectedRight(null);
      setWrongPairIds(new Set());
      setMatchLocked(false);
      setGameMode("match");
      setSheetCamp(null);
      setView("match");
    },
  });

  const introMutation = useMutation({
    mutationFn: async ({ category, mode }: { category: string; mode: "quiz" | "match" }) => {
      const words = (await (await apiRequest("GET", `/api/words?category=${encodeURIComponent(category)}`)).json()) as Word[];
      return { words, mode, category };
    },
    onSuccess: ({ words, mode, category }) => {
      setSelectedCategory(category);
      setIntroWords([...words].sort(() => Math.random() - 0.5).slice(0, 6));
      setIntroIndex(0);
      setIntroRevealed(false);
      setPendingMode(mode);
      setSheetCamp(null);
      setView("intro");
    },
  });

  const completeGameMutation = useMutation({
    mutationFn: async ({ finalScore, total }: { finalScore: number; total: number }) =>
      (await apiRequest("POST", "/api/quiz/complete", {
        userId: user!.id, score: finalScore, totalQuestions: total, categoryId: selectedCategory,
      })).json(),
    onSuccess: (data) => {
      setQuizResult(data);
      if (typeof data.score === "number") setResultScore(data.score);
      if (typeof data.total === "number") setResultTotal(data.total);
      setView("results");
      if (data.user) setUser(data.user);
      refreshLearning();
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/xp-log"] });
      queryClient.invalidateQueries({ queryKey: ["/api/leaderboard"] });
      queryClient.invalidateQueries({ queryKey: ["/api/leaderboard/summary"] });
      queryClient.invalidateQueries({ queryKey: ["/api/words/categories"] });
      queryClient.invalidateQueries({ queryKey: ["/api/words/unlocked"] });
    },
    onError: () => setMatchLocked(false),
  });

  const recordAnswer = useMutation({
    mutationFn: async (body: { wordId: number; correct: boolean; answer?: string; matchedWordId?: number }) =>
      (await apiRequest("POST", "/api/progress", body)).json(),
  });

  // Start a path lesson straight away when asked to (e.g. from a reminder)
  useEffect(() => {
    let flag: string | null = null;
    try { flag = sessionStorage.getItem(AUTOSTART_KEY); sessionStorage.removeItem(AUTOSTART_KEY); } catch { /* ignore */ }
    if (flag && user) startQuizMutation.mutate(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Helpers ──────────────────────────────────────────────────────
  const norm = (s: string) => (s || "").trim().normalize("NFC").toLowerCase();
  const shugni = (w: Word) => (user?.preferredScript === "cyrillic" && w.cyrillicPamiri ? w.cyrillicPamiri : w.latinPamiri);
  const busy = startQuizMutation.isPending || startMatchMutation.isPending || introMutation.isPending;

  const exitToTrail = () => { setConfirmExit(false); setQuizResult(null); setView("trail"); };

  // ── Quiz ─────────────────────────────────────────────────────────
  const handleAnswer = (answer: string) => {
    if (showFeedback) return;
    const q = questions[currentQ];
    const isCorrect = norm(answer) === norm(q.correctAnswer);
    setSelectedAnswer(answer);
    setShowFeedback(true);
    if (isCorrect) { setScore((s) => s + 1); setCombo((c) => c + 1); } else setCombo(0);
    recordAnswer.mutate({ wordId: q.wordId, correct: isCorrect, answer });
  };

  const lastStep = stepIdx >= steps.length - 1;
  const handleNext = () => {
    if (lastStep) {
      setResultScore(score);
      setResultTotal(questions.length);
      completeGameMutation.mutate({ finalScore: score, total: questions.length });
    } else {
      const next = stepIdx + 1;
      setStepIdx(next);
      setCurrentQ(steps[next].qi);
      setWarmChoice(null);
      setSelectedAnswer(null);
      setShowFeedback(false);
    }
  };

  // Warm-up: the picture and meanings in your own language, not graded
  const handleWarmup = (i: number) => {
    if (warmChoice !== null) return;
    const q = questions[currentQ];
    setWarmChoice(i);
    if (i === q.warmup?.answerIndex) setCombo((c) => c + 1); else setCombo(0);
  };

  // ── Match ────────────────────────────────────────────────────────
  const totalMatchRounds = Math.ceil(matchWords.length / 4);
  const advanceMatchRound = (newScore: number) => {
    setMatchLocked(true);
    setTimeout(() => {
      const next = matchRound + 1;
      if (next < totalMatchRounds) {
        const nextWords = matchWords.slice(next * 4, (next + 1) * 4);
        setMatchRound(next);
        setRightOrder([...nextWords].sort(() => Math.random() - 0.5).map((w) => w.id));
        setSelectedLeft(null);
        setSelectedRight(null);
        setMatchLocked(false);
      } else {
        setResultScore(newScore);
        setResultTotal(matchWords.length);
        completeGameMutation.mutate({ finalScore: newScore, total: matchWords.length });
      }
    }, 450);
  };
  const checkMatch = (leftId: number, rightId: number) => {
    if (leftId === rightId) {
      const newMatched = new Set(matchedIds); newMatched.add(leftId);
      const newScore = matchScore + 1;
      setMatchedIds(newMatched); setMatchScore(newScore);
      setSelectedLeft(null); setSelectedRight(null);
      recordAnswer.mutate({ wordId: leftId, correct: true, matchedWordId: rightId });
      const roundWords = matchWords.slice(matchRound * 4, (matchRound + 1) * 4);
      if (roundWords.every((w) => newMatched.has(w.id))) advanceMatchRound(newScore);
    } else {
      setWrongPairIds(new Set([leftId, rightId]));
      setMatchLocked(true);
      recordAnswer.mutate({ wordId: leftId, correct: false, matchedWordId: rightId });
      setTimeout(() => { setWrongPairIds(new Set()); setSelectedLeft(null); setSelectedRight(null); setMatchLocked(false); }, 600);
    }
  };
  const pickLeft = (id: number) => {
    if (matchLocked || matchedIds.has(id)) return;
    if (selectedLeft === id) return setSelectedLeft(null);
    setSelectedLeft(id);
    if (selectedRight !== null) checkMatch(id, selectedRight);
  };
  const pickRight = (id: number) => {
    if (matchLocked || matchedIds.has(id)) return;
    if (selectedRight === id) return setSelectedRight(null);
    setSelectedRight(id);
    if (selectedLeft !== null) checkMatch(selectedLeft, id);
  };

  // ── Week of practice (for the streak strip) ─────────────────────
  const week = useMemo(() => {
    // Every action that keeps the streak alive marks the day: lessons, adding
    // and checking words. Before, only lessons counted, so a day kept by
    // reviewing words showed as missed even though the streak went up.
    const STUDY = new Set(["quiz_complete", "word_contribution", "word_review"]);
    const done = new Set(
      (xpLog || []).filter((l) => STUDY.has(l.actionType)).map((l) => new Date(l.createdAt).toDateString()),
    );
    const today = new Date();
    if ((learning as { studiedToday?: boolean } | undefined)?.studiedToday) done.add(today.toDateString());
    const monday = new Date(today);
    monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    return (isEnglish() ? ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] : ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]).map((label, i) => {
      const d = new Date(monday); d.setDate(monday.getDate() + i);
      return { label, done: done.has(d.toDateString()), today: d.toDateString() === today.toDateString(), future: d > today };
    });
  }, [xpLog, learning]);

  if (!user) return null;

  // ═════════════════════════════════════════════════════════════════
  // LESSON SCREENS — full screen, the trail and nav step aside
  // ═════════════════════════════════════════════════════════════════
  // ── Intro cards ──────────────────────────────────────────────────
  if (view === "intro" && introWords.length > 0) {
    const w = introWords[introIndex];
    const last = introIndex === introWords.length - 1;
    const next = () => {
      if (!introRevealed) return setIntroRevealed(true);
      if (!last) { setIntroIndex((i) => i + 1); setIntroRevealed(false); return; }
      if (pendingMode === "quiz") startQuizMutation.mutate(selectedCategory);
      else startMatchMutation.mutate(selectedCategory!);
    };
    return (
      <Shell
        onExit={exitToTrail} confirmExit={confirmExit} setConfirmExit={setConfirmExit} combo={combo}
        progress={(introIndex + (introRevealed ? 1 : 0.5)) / introWords.length}
        footer={
          <div className="border-t-2 border-border bg-card">
            <div className="max-w-lg mx-auto p-4 pb-6">
              <button className="btn-3d btn-apricot w-full h-14 text-base" onClick={next} disabled={busy} data-testid="button-intro-next">
                {!introRevealed ? tr("Показать перевод", "Show the translation") : last ? (pendingMode === "quiz" ? tr("Проверить себя", "Test yourself") : tr("Начать игру", "Start the game")) : tr("Следующее слово", "Next word")}
              </button>
            </div>
          </div>
        }
      >
        <Bubble mood="think">{tr("Новые слова", "New words")}: {getCategoryName(selectedCategory || "", lang)}. {tr("Запомните, потом проверим.", "Remember them, we'll test you after.")}</Bubble>
        <button
          type="button"
          onClick={() => setIntroRevealed(true)}
          className="tile w-full text-left p-6 min-h-[260px] flex flex-col justify-between"
          data-testid="flashcard"
        >
          <div>
            <span className="mono-label">{tr("Шугнанский", "Shugni")} · {introIndex + 1} {tr("из", "of")} {introWords.length}</span>
            {w.emoji && <p className="text-[64px] leading-none mt-3 select-none" aria-hidden="true">{w.emoji}</p>}
            <p className="word-text text-[44px] leading-[1.05] mt-2 lang-sh break-words">{shugni(w)}</p>
            {user.preferredScript !== "cyrillic" && w.cyrillicPamiri && (
              <p className="text-muted-foreground font-semibold mt-1">{w.cyrillicPamiri}</p>
            )}
          </div>
          {introRevealed ? (
            <dl className="mt-6 space-y-2 animate-bounce-in">
              {([["RU", w.russian, "lang-ru"], ["TG", w.tajik, "lang-tg"], ["EN", w.english, "lang-en"]] as const)
                .filter(([, v]) => v)
                .map(([code, v, cls]) => (
                  <div key={code} className="flex items-baseline gap-3">
                    <dt className={`text-xs font-extrabold w-6 ${cls}`}>{code}</dt>
                    <dd className="text-lg font-bold">{v}</dd>
                  </div>
                ))}
            </dl>
          ) : (
            <p className="mt-6 text-sm text-muted-foreground">{tr("Нажмите, чтобы увидеть перевод", "Tap to see the translation")}</p>
          )}
        </button>
      </Shell>
    );
  }

  // ── Quiz: warm-up, meet and question steps ───────────────────────
  if (view === "quiz" && questions.length > 0 && steps.length > 0) {
    const step = steps[Math.min(stepIdx, steps.length - 1)];
    const q = questions[currentQ];
    const progress = (stepIdx + (showFeedback || warmChoice !== null ? 1 : step.kind === "meet" ? 1 : 0)) / steps.length;
    const [ownA, ownB] = ownMeaning(q.meaning, lang);
    const nextBtn = (label: string, cls: string, testId: string) => (
      <div className="border-t-2 border-border bg-card">
        <div className="max-w-lg mx-auto p-4 pb-6">
          <button className={`btn-3d ${cls} w-full h-14 text-base`} onClick={handleNext} disabled={completeGameMutation.isPending} data-testid={testId} autoFocus>
            {lastStep ? tr("Закончить урок", "Finish the lesson") : label}
          </button>
        </div>
      </div>
    );

    // Warm-up: picture → meaning in your own language
    if (step.kind === "warmup" && q.warmup) {
      const w = q.warmup;
      const done = warmChoice !== null;
      const right = warmChoice === w.answerIndex;
      return (
        <Shell onExit={exitToTrail} confirmExit={confirmExit} setConfirmExit={setConfirmExit} combo={combo} progress={progress} showCombo
          footer={done ? nextBtn(right ? tr("Дальше", "Next") : tr("Понятно", "Got it"), right ? "btn-juniper" : "btn-felt", "button-warmup-next") : null}>
          <Bubble mood={done ? (right ? "happy" : "think") : "idle"}>
            <span className="inline-flex items-center gap-1 text-xs font-extrabold mr-1.5 text-primary"><Sparkles size={12} /> {tr("Разминка.", "Warm-up.")}</span>
            {tr("Что на картинке? Запомните её: скоро она поможет со словом на шугнанском.", "What's in the picture? Remember it: soon it will help with a Shugni word.")}
          </Bubble>
          <p className="text-[88px] leading-none text-center mb-6 animate-bounce-in select-none" key={stepIdx} data-testid="text-warmup-emoji" aria-label={ownA}>{q.emoji}</p>
          <div className="grid grid-cols-2 gap-3" role="group" aria-label={tr("Варианты ответа", "Answer options")}>
            {w.options.map((m, i) => {
              const [a, b] = ownMeaning(m, lang);
              let state = "btn-snow";
              if (done && i === w.answerIndex) state = "btn-snow !border-success !bg-success/15 animate-correct";
              else if (done && i === warmChoice) state = "btn-snow !border-destructive !bg-destructive/10 animate-shake";
              else if (done) state = "btn-snow opacity-50";
              return (
                <button key={i} onClick={() => handleWarmup(i)} disabled={done} className={`btn-3d btn-static ${state} min-h-[72px] px-3 py-2 flex flex-col items-center justify-center text-center`} data-testid={`warmup-option-${i}`}>
                  <span className="text-[17px] font-bold break-words">{a}</span>
                  {b && <span className="text-xs font-medium text-muted-foreground break-words">{b}</span>}
                </button>
              );
            })}
          </div>
        </Shell>
      );
    }

    // Meet a new word before it is asked
    if (step.kind === "meet") {
      return (
        <Shell onExit={exitToTrail} confirmExit={confirmExit} setConfirmExit={setConfirmExit} combo={combo} progress={progress}
          footer={nextBtn(tr("Запомнил(а), дальше", "Got it, next"), "btn-apricot", "button-meet-next")}>
          <Bubble mood="think">
            <span className="inline-flex items-center gap-1 text-xs font-extrabold mr-1.5 text-primary"><Sparkles size={12} /> {tr("Новое слово.", "New word.")}</span>
            {q.emoji ? tr("Вот как эта картинка звучит по-шугнански.", "This is how this picture sounds in Shugni.") : tr("Запомните это слово, сейчас проверим.", "Remember this word, we'll test it now.")}
          </Bubble>
          <div className="tile w-full p-6 text-center animate-bounce-in" key={stepIdx} data-testid="meet-card">
            {q.emoji && <p className="text-[80px] leading-none select-none" aria-hidden="true">{q.emoji}</p>}
            <p className="word-text text-[44px] leading-[1.05] mt-3 lang-sh break-words" data-testid="text-meet-shugni">{q.shugni}</p>
            <div className="mt-4 border-t-2 border-border pt-4">
              <p className="text-xl font-bold">{ownA}</p>
              {ownB && <p className="text-muted-foreground font-semibold">{ownB}</p>}
            </div>
          </div>
        </Shell>
      );
    }

    // A graded question
    const dir = q.direction || "";
    const toEmoji = dir === "pamiri_to_emoji";
    const fromEmoji = dir === "emoji_to_pamiri";
    const fromShugni = dir === "pamiri_to_meaning" || toEmoji || (!dir && !q.prompt.includes(" / "));
    const optionsAreShugni = dir === "meaning_to_pamiri" || fromEmoji;
    const correct = selectedAnswer !== null && norm(selectedAnswer) === norm(q.correctAnswer);
    const [promptRu, promptEn] = splitMeaning(q.prompt);
    const ask = toEmoji ? tr("Какая картинка подходит к слову?", "Which picture matches the word?") : fromEmoji ? tr("Как это будет по-шугнански?", "How do you say this in Shugni?") : fromShugni ? tr("Что значит это слово?", "What does this word mean?") : tr("Как это будет по-шугнански?", "How do you say this in Shugni?");
    return (
      <Shell
        onExit={exitToTrail} confirmExit={confirmExit} setConfirmExit={setConfirmExit} combo={combo}
        progress={progress}
        showCombo
        footer={
          showFeedback ? (
            <div className={`animate-sheet border-t ${correct ? "bg-success/15 dark:bg-[#0f2418]/95 border-success/50 shadow-[0_-12px_40px_rgba(74,222,128,.12)]" : "bg-destructive/10 dark:bg-[#2a0f14]/95 border-destructive/50 shadow-[0_-12px_40px_rgba(224,80,94,.12)]"}`} data-testid="feedback-sheet">
              <div className="max-w-lg mx-auto p-4 pb-6 flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <Barsik mood={correct ? "happy" : "sad"} size={56} />
                  <div className="min-w-0">
                    <p className={`font-display font-bold ${correct ? "text-xl text-success" : "text-base text-destructive"}`}>
                      {correct ? tr(...PRAISE[currentQ % PRAISE.length]) : tr("Правильный ответ:", "Right answer:")}
                    </p>
                    {/* The whole word every time: picture, Shugni and meaning */}
                    <p className={`font-extrabold text-lg break-words ${correct ? "" : "text-destructive"}`} data-testid="text-feedback-word">
                      {q.emoji && <span className="mr-1.5" aria-hidden="true">{q.emoji}</span>}
                      <span className="lang-sh">{q.shugni ?? q.correctAnswer}</span>
                      {ownA && <span className="font-semibold"> = {ownA}</span>}
                    </p>
                  </div>
                </div>
                <button
                  className={`btn-3d w-full h-14 text-base ${correct ? "btn-juniper" : "btn-felt"}`}
                  onClick={handleNext}
                  disabled={completeGameMutation.isPending}
                  data-testid="button-next-question"
                  autoFocus
                >
                  {lastStep ? tr("Закончить урок", "Finish the lesson") : correct ? tr("Продолжить", "Continue") : tr("Понятно", "Got it")}
                </button>
              </div>
            </div>
          ) : null
        }
      >
        <Bubble mood={showFeedback ? (correct ? "happy" : "sad") : "idle"}>
          {(q.isNew || q.isReview) && (
            <span className={`inline-flex items-center gap-1 text-xs font-extrabold mr-1.5 ${q.isNew ? "text-primary" : "text-accent"}`} data-testid={q.isNew ? "badge-new-word" : "badge-review"}>
              {q.isNew ? <><Sparkles size={12} /> {tr("Новое слово.", "New word.")}</> : <><RotateCcw size={12} /> {tr("Повтор.", "Review.")}</>}
            </span>
          )}
          {ask}
        </Bubble>

        <div className="mb-6" key={stepIdx}>
          {fromEmoji ? (
            <p className="text-[88px] leading-none text-center select-none animate-bounce-in" data-testid="text-quiz-prompt">{q.prompt}</p>
          ) : fromShugni ? (
            <p className="word-text text-[42px] leading-[1.05] lang-sh break-words" data-testid="text-quiz-prompt">{q.prompt}</p>
          ) : (
            <div data-testid="text-quiz-prompt" className="flex items-center gap-4">
              {q.emoji && <span className="text-[56px] leading-none select-none" aria-hidden="true">{q.emoji}</span>}
              <div className="min-w-0">
                <p className="font-display font-bold text-[30px] leading-tight break-words">{promptRu}</p>
                {promptEn && <p className="text-muted-foreground font-semibold text-lg">{promptEn}</p>}
              </div>
            </div>
          )}
        </div>

        <div className={toEmoji ? "grid grid-cols-2 gap-3" : "space-y-3"} role="group" aria-label={tr("Варианты ответа", "Answer options")}>
          {q.options.map((opt, i) => {
            const isRight = norm(opt) === norm(q.correctAnswer);
            const isChosen = selectedAnswer === opt;
            const [a, b] = splitMeaning(opt);
            let state = "btn-snow";
            if (showFeedback && isRight) state = "btn-snow !border-success !bg-success/15 animate-correct";
            else if (showFeedback && isChosen) state = "btn-snow !border-destructive !bg-destructive/10 animate-shake";
            else if (showFeedback) state = "btn-snow opacity-50";
            if (toEmoji) {
              return (
                <button key={opt} onClick={() => handleAnswer(opt)} disabled={showFeedback}
                  className={`btn-3d btn-static ${state} h-[96px] flex items-center justify-center text-[52px] leading-none select-none`}
                  data-testid={`option-${i}`}>
                  {opt}
                </button>
              );
            }
            return (
              <button
                key={opt}
                onClick={() => handleAnswer(opt)}
                disabled={showFeedback}
                className={`btn-3d btn-static ${state} w-full min-h-[60px] px-4 py-3 flex items-center gap-3 text-left`}
                data-testid={`option-${i}`}
              >
                <span className="w-7 h-7 shrink-0 rounded-lg border-2 border-border text-xs font-extrabold flex items-center justify-center text-muted-foreground">{i + 1}</span>
                <span className="min-w-0">
                  <span className={`block text-[17px] font-bold break-words ${optionsAreShugni ? "word-text lang-sh" : ""}`}>{a}</span>
                  {b && <span className="block text-sm font-medium text-muted-foreground">{b}</span>}
                </span>
                {showFeedback && isRight && <Check className="ml-auto text-success shrink-0" size={22} strokeWidth={3} />}
              </button>
            );
          })}
        </div>
      </Shell>
    );
  }

  // ── Match ────────────────────────────────────────────────────────
  if (view === "match" && matchWords.length > 0) {
    const roundWords = matchWords.slice(matchRound * 4, (matchRound + 1) * 4);
    const right = rightOrder.map((id) => matchWords.find((w) => w.id === id)!).filter(Boolean);
    const tile = (id: number, side: "l" | "r") => {
      const matched = matchedIds.has(id);
      const wrong = wrongPairIds.has(id) && (side === "l" ? selectedLeft === id : selectedRight === id);
      const sel = side === "l" ? selectedLeft === id : selectedRight === id;
      if (matched) return "btn-snow !border-success !bg-success/10 opacity-50";
      if (wrong) return "btn-snow !border-destructive !bg-destructive/10 animate-shake";
      if (sel) return "btn-snow !border-accent !bg-accent/10";
      return "btn-snow";
    };
    return (
      <Shell onExit={exitToTrail} confirmExit={confirmExit} setConfirmExit={setConfirmExit} combo={combo} progress={(matchRound * 4 + roundWords.filter((w) => matchedIds.has(w.id)).length) / matchWords.length}>
        <Bubble mood="idle">{tr("Соедините слово и перевод. Раунд", "Match each word with its translation. Round")} {matchRound + 1} {tr("из", "of")} {totalMatchRounds}.</Bubble>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-3">
            {roundWords.map((w) => (
              <button key={w.id} onClick={() => pickLeft(w.id)} disabled={matchedIds.has(w.id)} className={`btn-3d btn-static ${tile(w.id, "l")} w-full min-h-[64px] px-3 word-text lang-sh text-[17px] break-words`} data-testid={`match-left-${w.id}`}>
                {shugni(w)}
              </button>
            ))}
          </div>
          <div className="space-y-3">
            {right.map((w) => (
              <button key={w.id} onClick={() => pickRight(w.id)} disabled={matchedIds.has(w.id)} className={`btn-3d btn-static ${tile(w.id, "r")} w-full min-h-[64px] px-3 text-[15px] font-bold break-words`} data-testid={`match-right-${w.id}`}>
                {w.emoji && <span className="block text-[26px] leading-none mb-1" aria-hidden="true">{w.emoji}</span>}
                {ownMeaning(w, lang)[0] || w.russian}
              </button>
            ))}
          </div>
        </div>
      </Shell>
    );
  }

  // ── Results ──────────────────────────────────────────────────────
  if (view === "results") {
    const xp = quizResult?.xpEarned ?? 0;
    const pct = resultTotal ? Math.round((resultScore / resultTotal) * 100) : 0;
    const [titleA, titleB] = pct === 100 ? [tr("Без единой", "Not a single"), tr("ошибки!", "mistake!")] : pct >= 70 ? [tr("Отличный", "A great"), tr("подъём!", "climb!")] : [tr("Каждый шаг", "Every step"), tr("ведёт вверх", "leads up")];
    const unlocks: string[] = quizResult?.newUnlocks || [];
    const badges: string[] = quizResult?.newBadges || [];
    return (
      <div className="fixed inset-0 z-[60] lesson-bg flex flex-col" role="dialog" aria-modal="true">
        {pct >= 70 && <Confetti />}
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-lg mx-auto px-5 pt-12 pb-6 text-center">
            <div className="relative w-[230px] h-[200px] mx-auto flex items-center justify-center">
              <Chorkhona size={230} className="absolute inset-0 m-auto" opacity={0.85} />
              <Barsik mood={pct >= 70 ? "cheer" : "happy"} size={150} className="relative" />
            </div>
            <h1 className="font-display font-black text-[32px] leading-[1.05] mt-3" data-testid="text-results-title">
              <span className="block">{titleA}</span>
              <span className="block text-flame glow-text">{titleB}</span>
            </h1>
            <p className="text-muted-foreground mt-1">{resultScore} {tr("из", "of")} {resultTotal} {tr("правильно", "right")}</p>

            <div className="grid grid-cols-2 gap-3 mt-7">
              {[
                { label: tr("Очки", "Points"), value: `+${xp}`, cls: "border-primary/60", txt: "text-flame", id: "text-xp-earned" },
                { label: tr("Правильно", "Right"), value: `${pct}%`, cls: "border-success/50", txt: "text-success", id: "text-quiz-score" },
              ].map((s) => (
                <div key={s.label} className={`tile !rounded-2xl border ${s.cls} overflow-hidden`}>
                  <div className="pt-3 text-sm font-bold text-muted-foreground">{s.label}</div>
                  <div className={`font-display font-black text-[22px] pt-1 pb-3 animate-scorepop ${s.txt}`} data-testid={s.id}>{s.value}</div>
                </div>
              ))}
            </div>

            <p className="text-sm text-muted-foreground mt-5">
              {learning && <>{tr("Цель на сегодня:", "Today's goal:")} <b className="text-foreground">{Math.min(learning.xpToday, learning.dailyGoal)} {tr("из", "of")} {learning.dailyGoal}</b> {tr("очков", "points")}</>}
            </p>

            {(unlocks.length > 0 || badges.length > 0) && (
              <div className="mt-6 space-y-2 text-left">
                {unlocks.map((c) => (
                  <div key={c} className="tile p-3 flex items-center gap-3 animate-bounce-in">
                    <span className="text-2xl" aria-hidden="true">{CATEGORY_ICON[c] ?? "⛺"}</span>
                    <span className="font-bold">{tr("Новая тема открыта", "New topic open")}: {getCategoryName(c, lang)}</span>
                  </div>
                ))}
                {badges.map((b) => (
                  <div key={b} className="tile p-3 flex items-center gap-3 animate-bounce-in">
                    <span className="text-2xl" aria-hidden="true">🏅</span>
                    <span className="font-bold">{tr("Награда", "Badge")}: {BADGE_NAMES[b] ? tr(BADGE_NAMES[b][0], BADGE_NAMES[b][1]) : b}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="border-t-2 border-border bg-card">
          <div className="max-w-lg mx-auto p-4 pb-6 flex gap-3">
            <button
              className="btn-3d btn-snow h-14 px-5"
              disabled={busy}
              onClick={() => {
                setQuizResult(null);
                if (gameMode === "match" && selectedCategory) startMatchMutation.mutate(selectedCategory);
                else startQuizMutation.mutate(selectedCategory);
              }}
              data-testid="button-play-again"
            >
              {tr("Ещё раз", "Try again")}
            </button>
            <button className="btn-3d btn-apricot h-14 flex-1 text-base" onClick={exitToTrail} data-testid="button-continue">
              {tr("Продолжить", "Continue")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ═════════════════════════════════════════════════════════════════
  // THE TRAIL — topics are camps on the way up
  // ═════════════════════════════════════════════════════════════════
  return (
    <Trail
      camps={camps}
      isLoading={isLoading}
      lang={lang}
      week={week}
      learning={learning}
      news={news}
      busy={busy}
      startError={
        startQuizMutation.isError ? errorText(startQuizMutation.error)
        : startMatchMutation.isError ? errorText(startMatchMutation.error)
        : introMutation.isError ? errorText(introMutation.error)
        : null
      }
      onPathLesson={() => startQuizMutation.mutate(null)}
      sheetCamp={sheetCamp}
      setSheetCamp={setSheetCamp}
      onLearnTopic={(c) => introMutation.mutate({ category: c, mode: "quiz" })}
      onQuizTopic={(c) => startQuizMutation.mutate(c)}
      onMatchTopic={(c) => startMatchMutation.mutate(c)}
    />
  );
}

// ═════════════════════════════════════════════════════════════════════
function Shell({ progress, children, footer, showCombo, combo, confirmExit, setConfirmExit, onExit }: {
  progress: number; children: ReactNode; footer?: ReactNode; showCombo?: boolean; combo: number;
  confirmExit: boolean; setConfirmExit: (v: boolean) => void; onExit: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[60] lesson-bg flex flex-col" role="dialog" aria-modal="true">
      <div className="max-w-lg w-full mx-auto px-4 pt-4 flex items-center gap-3">
        <button onClick={() => setConfirmExit(true)} className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground" aria-label={tr("Выйти из урока", "Leave the lesson")} data-testid="button-back-categories">
          <X size={26} strokeWidth={2.6} />
        </button>
        <div className="flex-1 h-4 rounded-full bg-muted overflow-hidden" data-testid="quiz-progress">
          <div className="h-full rounded-full embroidery transition-[width] duration-300 ease-out" style={{ width: `${Math.max(4, progress * 100)}%` }} />
        </div>
        {showCombo && combo >= 3 && (
          <span className="flex items-center gap-0.5 text-destructive font-display font-bold text-sm animate-bounce-in" key={combo} title={tr("Правильных ответов подряд", "Right answers in a row")}>
            <Flame size={16} fill="currentColor" /> {combo}
          </span>
        )}
      </div>
      {showCombo && COMBO_CHEERS[combo] && (
        <div key={combo} className="fixed left-1/2 top-20 z-[65] animate-combo tile px-4 py-2 font-display font-bold text-lg whitespace-nowrap" role="status" data-testid="combo-burst">
          {COMBO_CHEERS[combo]} {combo} {tr("подряд!", "in a row!")}
        </div>
      )}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-lg mx-auto px-4 pt-5 pb-6">{children}</div>
      </div>
      {footer}
      {confirmExit && (
        <div className="fixed inset-0 z-[70] bg-foreground/40 flex items-end" onClick={() => setConfirmExit(false)}>
          <div className="w-full bg-card rounded-t-3xl p-5 pb-8 animate-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="max-w-lg mx-auto text-center space-y-4">
              <Barsik mood="sad" size={72} className="mx-auto" />
              <p className="font-display font-bold text-lg">{tr("Сойти с тропы?", "Leave the trail?")}</p>
              <p className="text-sm text-muted-foreground">{tr("Ответы сохранятся для повторения, но опыт за этот урок не начислится.", "Your answers are saved for review, but you won't get XP for this lesson.")}</p>
              <button className="btn-3d btn-apricot w-full h-12" onClick={() => setConfirmExit(false)}>{tr("Продолжить урок", "Keep going")}</button>
              <button className="w-full h-11 font-bold text-destructive" onClick={onExit} data-testid="button-exit-lesson">{tr("Выйти", "Leave")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Bubble({ mood, children }: { mood: Mood; children: ReactNode }) {
  return (
    <div className="flex items-end gap-2 mb-6">
      <Barsik mood={mood} size={76} className="shrink-0" />
      <div className="relative tile px-4 py-3 mb-4 text-[15px] font-semibold leading-snug">
        <span className="absolute -left-[7px] bottom-4 w-3 h-3 rotate-45 bg-card border-l-2 border-b-2 border-border" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════
function Confetti() {
  const colors = ["#F29A2E", "#D2353F", "#2B4BA8", "#2E8B57", "#F6C453"];
  const pieces = useMemo(
    () => Array.from({ length: 36 }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * 0.6,
      dur: 2 + Math.random() * 1.6,
      drift: (Math.random() - 0.5) * 160,
      spin: 360 + Math.random() * 720,
      color: colors[i % colors.length],
      size: 8 + Math.random() * 8,
    })),
    [],
  );
  return (
    <div aria-hidden="true">
      {pieces.map((p, i) => (
        <span
          key={i}
          className="confetti-piece"
          style={{
            left: `${p.left}%`, background: p.color, width: p.size, height: p.size,
            ["--delay" as any]: `${p.delay}s`, ["--dur" as any]: `${p.dur}s`, ["--drift" as any]: `${p.drift}px`, ["--spin" as any]: `${p.spin}deg`,
          }}
        />
      ))}
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════
const ROW = 128;                       // vertical distance between camps
const SWAY = [0, 70, 100, 70, 0, -70, -100, -70]; // the switchbacks

function Trail(props: {
  camps?: Camp[]; isLoading: boolean; lang: any;
  week: { label: string; done: boolean; today: boolean; future: boolean }[];
  learning?: { xpToday: number; dailyGoal: number; dueReviews: number; goalReached: boolean; streakFreezes: number } | undefined;
  news?: { id: number; title: string; content: string }[];
  busy: boolean; startError: string | null;
  onPathLesson: () => void;
  sheetCamp: Camp | null; setSheetCamp: (c: Camp | null) => void;
  onLearnTopic: (c: string) => void; onQuizTopic: (c: string) => void; onMatchTopic: (c: string) => void;
}) {
  const { camps, isLoading, lang, week, learning, news, busy, startError, sheetCamp, setSheetCamp } = props;
  const currentRef = useRef<HTMLButtonElement | null>(null);
  const [newsOpen, setNewsOpen] = useState(false);
  // Which sheet button is loading, so only that one shows a spinner
  const [pressed, setPressed] = useState<"learn" | "quiz" | "match" | null>(null);
  useEffect(() => { if (!busy) setPressed(null); }, [busy]);

  const list = (camps || []).filter((c) => c.wordCount > 0);
  const currentIndex = list.reduce((acc, c, i) => (c.unlocked ? i : acc), 0);
  // Highest camp at the top: draw from the peak down to Khorog
  const top = [...list].reverse();
  const height = top.length * ROW + 40;
  const pos = (iFromBottom: number) => ({
    x: SWAY[iFromBottom % SWAY.length],
    y: (top.length - 1 - iFromBottom) * ROW + 56,
  });

  useEffect(() => {
    if (!isLoading && currentRef.current) currentRef.current.scrollIntoView({ block: "center" });
  }, [isLoading, list.length]);

  const goalPct = learning ? Math.min(1, learning.xpToday / Math.max(1, learning.dailyGoal)) : 0;
  const latestNews = news?.[0];
  const { user } = useUser();
  const playRef = useRef<HTMLDivElement | null>(null);

  return (
    <div className="pt-14 pb-44 max-w-lg mx-auto overflow-x-clip">
      {/* Week strip */}
      <div className="sticky top-14 z-30 bg-background/80 dark:bg-[#0e0b16]/75 backdrop-blur-xl px-4 pt-3 pb-2 border-b border-border">
        <Explain
          title={tr("Ваша неделя", "Your week")}
          text={tr("Огонёк — день, когда вы занимались. Занимайтесь каждый день, чтобы серия росла.", "A flame is a day you studied. Study every day to grow your streak.")}
          className="w-full"
        >
        <div className="flex items-center justify-between gap-2" data-testid="week-strip">
          {week.map((d) => (
            <div key={d.label} className="flex flex-col items-center gap-1 flex-1">
              <span className={`mono-label !tracking-[0.1em] ${d.today ? "!text-foreground" : ""}`}>{d.label}</span>
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center border-2 ${
                  d.done ? "border-transparent text-[#1a0d03] bg-gradient-to-br from-orange-400 to-amber-500 shadow-[0_0_14px_rgba(249,115,22,.55)]" : d.today ? "border-primary/70" : "border-border"
                } ${d.future ? "opacity-50" : ""}`}
                aria-label={d.done ? `${d.label}: ${tr("занимались", "studied")}` : `${d.label}: ${tr("нет урока", "no lesson")}`}
              >
                {d.done && <Flame size={14} fill="currentColor" />}
              </span>
            </div>
          ))}
        </div>
        </Explain>
        {/* Altitude lives here now, not on the top bar (13 Dec 2026) */}
        <div className="mt-2 flex items-center justify-between gap-2">
          <Explain
            title={tr("Высота — ваш опыт", "Altitude is your experience")}
            text={tr("За каждый урок и проверенное слово вы поднимаетесь выше по тропе: от Хорога к пику Исмоили Сомони. Новые темы открываются по пути.", "Every lesson and checked word takes you higher up the trail, from Khorog to Ismoil Somoni Peak. New topics open along the way.")}
            className="flex items-center gap-1 h-8 px-2.5 -ml-2.5 rounded-full text-sm font-extrabold text-accent whitespace-nowrap"
            testId="text-altitude"
          >
            <Mountain size={16} />
            {formatMetres(altitudeFromXp(user?.totalXp ?? 0))}
          </Explain>
          <button
            type="button"
            onClick={() => playRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })}
            className="flex items-center gap-1.5 h-8 px-2.5 -mr-2.5 rounded-full text-sm font-bold text-primary"
            data-testid="link-play-row"
          >
            <Gamepad2 size={16} /> {tr("Играть", "Play")} ↓
          </button>
        </div>
        {latestNews && (
          <button className="mt-2 w-full flex items-center gap-2 text-left text-sm" onClick={() => setNewsOpen((v) => !v)} data-testid="news-banner">
            <Megaphone size={15} className="text-accent shrink-0" />
            <span className="font-bold truncate">{latestNews.title}</span>
          </button>
        )}
        {newsOpen && latestNews?.content && <p className="text-sm text-muted-foreground mt-1 whitespace-pre-line">{latestNews.content}</p>}
        {/* Put Deve on the phone's home screen */}
        <InstallBar />
      </div>

      {/* Summit */}
      <div className="text-center pt-6 pb-2 px-4">
        <Flag className="mx-auto text-primary glow-text" size={28} />
        <p className="font-display font-black text-base mt-1">{tr("Пик Исмоили Сомони", "Ismoil Somoni Peak")}</p>
        <p className="text-sm text-muted-foreground font-semibold mt-1">{tr("Вершина · свободный разговор", "The peak · fluent conversation")}</p>
      </div>

      {/* The trail */}
      {isLoading ? (
        <div className="h-[60vh] flex items-center justify-center"><Barsik mood="think" size={80} /></div>
      ) : (
        <div className="relative mx-auto" style={{ height, width: 320 }} data-testid="trail">
          <svg className="absolute inset-0" width={320} height={height} aria-hidden="true">
            <polyline
              points={top.map((_, j) => { const p = pos(top.length - 1 - j); return `${160 + p.x},${p.y + 36}`; }).join(" ")}
              fill="none" stroke="rgba(150,130,200,.35)" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1 16"
            />
            <polyline
              points={list.slice(0, currentIndex + 1).map((_, i) => { const p = pos(i); return `${160 + p.x},${p.y + 36}`; }).join(" ")}
              fill="none" stroke="#f97316" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1 16" style={{ filter: "drop-shadow(0 0 6px rgba(249,115,22,.8))" }}
            />
          </svg>

          {list.map((c, i) => {
            const p = pos(i);
            const isCurrent = i === currentIndex;
            const done = c.unlocked && i < currentIndex;
            const altitudeLeft = p.x > 0;
            return (
              <div key={c.category} className="absolute" style={{ left: 160 + p.x - 36, top: p.y }}>
                {isCurrent && (
                  <span className="absolute left-1/2 top-9 -translate-x-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true">
                    <Chorkhona size={150} opacity={0.9} />
                  </span>
                )}
                <button
                  ref={isCurrent ? currentRef : undefined}
                  onClick={() => setSheetCamp(c)}
                  className={`btn-3d w-[72px] h-[72px] !rounded-full flex items-center justify-center text-[30px] ${
                    !c.unlocked ? "btn-snow opacity-80" : isCurrent ? "btn-apricot animate-camp" : done ? "btn-snow !border-primary/70 shadow-[0_4px_0_var(--edge),0_0_22px_rgba(249,115,22,.22)]" : "btn-apricot"
                  }`}
                  aria-label={`${getCategoryName(c.category, lang)}${c.unlocked ? "" : tr(", закрыто", ", locked")}`}
                  data-testid={`camp-${i}`}
                >
                  {c.unlocked ? <span aria-hidden="true">{CATEGORY_ICON[c.category] ?? "⛺"}</span> : <Lock size={24} strokeWidth={2.6} className="text-muted-foreground" />}
                </button>
                {/* Kept inside the 320px trail, so small phones never scroll sideways */}
                <p
                  className={`absolute top-[84px] w-32 text-center text-[13px] leading-tight font-bold font-display ${c.unlocked ? "" : "text-muted-foreground"}`}
                  style={{ left: Math.min(Math.max(160 + p.x - 64, 2), 320 - 128 - 2) - (160 + p.x - 36) }}
                >
                  {getCategoryName(c.category, lang)}
                </p>
                {isCurrent && (
                  <span className={`absolute top-2 ${altitudeLeft ? "left-[82px]" : "right-[82px]"}`} aria-hidden="true">
                    <Barsik mood="idle" size={58} />
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Base camp */}
      <div className="text-center pt-4 px-4">
        <p className="font-display font-black text-base">{tr("Хорог", "Khorog")}</p>
        <p className="text-sm text-muted-foreground font-semibold mt-1">{tr("Начало пути", "Start of the trail")}</p>
      </div>

      {/* Play: the word games, inside Learn instead of their own tab (13 Dec 2026) */}
      <div ref={playRef} className="px-4 pt-8" data-testid="play-row">
        <p className="mono-label mb-2">{tr("Играть", "Play")}</p>
        <div className="grid grid-cols-2 gap-3">
          {PLAY.map((g) => (
            <Link key={g.href} href={g.href}>
              <button className="tile w-full h-[88px] px-3 flex flex-col items-center justify-center gap-1 cursor-pointer" data-testid={`play-${g.testid}`}>
                <span className="text-[32px] leading-none game-bob" aria-hidden="true">{g.icon}</span>
                <span className="font-display font-black text-base">{tr(g.title[0], g.title[1])}</span>
              </button>
            </Link>
          ))}
        </div>
      </div>

      {/* The main action, in thumb reach */}
      <div className="fixed left-0 right-0 bottom-16 z-40 pointer-events-none pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-lg mx-auto px-4 pb-3 pointer-events-auto">
          {startError && <p className="text-sm font-bold text-destructive bg-card rounded-xl px-3 py-2 mb-2 border-2 border-destructive/30">{startError}</p>}
          <button
            onClick={props.onPathLesson}
            disabled={busy}
            className="btn-3d btn-apricot w-full h-16 flex items-center gap-3 px-3 text-left"
            data-testid="button-path-lesson"
          >
            <span className="relative w-11 h-11 shrink-0" aria-hidden="true">
              <svg viewBox="0 0 44 44" className="w-11 h-11 -rotate-90">
                <circle cx="22" cy="22" r="18" fill="none" stroke="rgba(26,13,3,.2)" strokeWidth="5" />
                <circle cx="22" cy="22" r="18" fill="none" stroke="#1a0d03" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${goalPct * 113} 113`} />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-xs font-extrabold">
                {learning?.goalReached ? <Check size={16} strokeWidth={3.5} /> : `${learning?.xpToday ?? 0}`}
              </span>
            </span>
            <span className="flex-1 min-w-0">
              <span className="block font-display font-black text-[19px] leading-tight">{busy ? tr("Секунду…", "One moment…") : learning?.goalReached ? tr("Ещё урок", "One more lesson") : tr("▶ Начать урок", "▶ Start a lesson")}</span>
              <span className="block text-sm font-bold opacity-80 truncate">
                {learning
                  ? learning.goalReached
                    ? tr("Цель на сегодня выполнена! 🎉", "Today's goal is done! 🎉")
                    : `${tr("Сегодня", "Today")} ${learning.xpToday} ${tr("из", "of")} ${learning.dailyGoal} ${tr("очков", "points")} · ${tr("3 минуты", "3 minutes")}`
                  : tr("3 минуты", "3 minutes")}
              </span>
            </span>
          </button>
        </div>
      </div>

      {/* Camp sheet */}
      {sheetCamp && (
        <div className="fixed inset-0 z-[55] bg-black/55 flex items-end" onClick={() => { if (!busy) setSheetCamp(null); }}>
          <div className="w-full bg-card dark:bg-[#15121d] border-t border-border rounded-t-3xl animate-sheet" onClick={(e) => e.stopPropagation()} data-testid="camp-sheet">
            <div className="max-w-lg mx-auto p-5 pb-8">
              <div className="w-10 h-1.5 rounded-full bg-border mx-auto mb-4" />
              <div className="flex items-center gap-4 mb-5">
                <span className="w-16 h-16 rounded-2xl bg-primary/15 flex items-center justify-center text-4xl" aria-hidden="true">{CATEGORY_ICON[sheetCamp.category] ?? "⛺"}</span>
                <div>
                  <h2 className="font-display font-black text-xl leading-tight">{getCategoryName(sheetCamp.category, lang)}</h2>
                  <p className="text-base text-muted-foreground font-semibold">{sheetCamp.wordCount} {wordsWord(sheetCamp.wordCount)}</p>
                </div>
              </div>
              {startError && !busy && (
                <p className="text-sm font-bold text-destructive rounded-xl px-3 py-2 mb-3 border-2 border-destructive/30" role="alert">{startError}</p>
              )}
              {sheetCamp.unlocked ? (
                <div className="space-y-3">
                  <button className="btn-3d btn-apricot w-full h-14 flex items-center justify-center gap-2 text-base" disabled={busy} onClick={() => { setPressed("learn"); props.onLearnTopic(sheetCamp.category); }} data-testid="button-learn-topic">
                    {pressed === "learn" ? <><Loader2 size={20} className="animate-spin" /> {tr("Загружаем слова…", "Loading words…")}</> : <><BookOpen size={20} /> {tr("Учить слова", "Learn words")}</>}
                  </button>
                  <p className="text-sm text-muted-foreground text-center -mt-1">{tr("Новые слова с картинками, потом простые вопросы", "New words with pictures, then easy questions")}</p>
                  <div className="grid grid-cols-2 gap-3">
                    <button className="btn-3d btn-snow h-16 flex flex-col items-center justify-center leading-tight" disabled={busy} onClick={() => { setPressed("quiz"); props.onQuizTopic(sheetCamp.category); }} data-testid="button-quiz-topic">
                      <span className="flex items-center gap-1.5 text-base font-bold">{pressed === "quiz" ? <Loader2 size={17} className="animate-spin" /> : <RotateCcw size={17} />} {tr("Повторить", "Review")}</span>
                      <span className="text-xs text-muted-foreground font-semibold">{tr("что уже знаю", "what I know")}</span>
                    </button>
                    <button className="btn-3d btn-snow h-16 flex flex-col items-center justify-center leading-tight" disabled={busy || sheetCamp.wordCount < 4} onClick={() => { setPressed("match"); props.onMatchTopic(sheetCamp.category); }} data-testid="button-match-topic">
                      <span className="flex items-center gap-1.5 text-base font-bold">{pressed === "match" ? <Loader2 size={17} className="animate-spin" /> : <Shuffle size={17} />} {tr("Пары", "Pairs")}</span>
                      <span className="text-xs text-muted-foreground font-semibold">{tr("слово + перевод", "word + meaning")}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 rounded-2xl bg-muted p-4">
                  <Lock className="text-muted-foreground shrink-0" />
                  <p className="text-sm font-semibold">
                    {tr("Эта тема пока закрыта. Нажимайте «Начать урок» — и она скоро откроется! 🔓", "This topic is closed for now. Keep pressing \"Start a lesson\" and it will open soon! 🔓")}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** The word games in the Play row (Змейка left out: owner, 13 Dec 2026) */
const PLAY = [
  { href: "/balloons", testid: "balloons", icon: "🎈", title: ["Шарики", "Balloons"] },
  { href: "/challenge", testid: "challenge", icon: "⏱", title: ["Минута слов", "Word Minute"] },
];

/** 1 слово, 2 слова, 5 слов */
function wordsWord(n: number): string {
  if (isEnglish()) return n === 1 ? "word" : "words";
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "слово";
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "слова";
  return "слов";
}
