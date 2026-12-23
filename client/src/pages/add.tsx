import { useState, useRef, useEffect } from "react";
import { Link } from "wouter";
import { HelpTip } from "@/components/HelpTip";
import { Barsik } from "@/components/Barsik";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { PamiriKeyboard, insertAtCursor } from "@/components/PamiriKeyboard";
import { ReasonPicker, ADD_PREFILL_KEY } from "@/components/MyWords";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { CATEGORY_UNLOCKS, CATEGORY_RU, type PendingWordReview } from "@shared/schema";
import { errorText } from "@/hooks/use-learning";
import { cap } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Check, Sparkles, CheckCircle, ThumbsUp, ThumbsDown, ClipboardList, AlertTriangle, Info } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { tr, isEnglish } from "@/lib/translations";

// Example words (English) that help users pick the right category
const CATEGORY_EXAMPLES: Record<string, string> = {
  "Greetings and Basics": "hello, goodbye, yes, no, please, thank you",
  "Numbers and Quantities": "one, two, three, many, few, half",
  "Pronouns and Particles": "I, you, he, she, we, this, that",
  "Family and Kinship": "mother, father, brother, sister, son, daughter",
  "The Human Body": "head, hand, eye, ear, nose, heart, leg",
  "Adjectives and Qualities": "big, small, good, bad, hot, cold, new",
  "Verbs and Actions": "go, eat, sleep, work, speak, give, take",
  "Food and Drink": "bread, water, milk, meat, fruit, tea, salt",
  "Nature and Landscape": "mountain, river, sky, sun, rain, stone, forest",
  "House and Home": "door, window, roof, room, bed, fire, wall",
  "Time and Seasons": "day, night, morning, spring, year, hour, tomorrow",
  "Agriculture and Livestock": "field, seed, cow, sheep, harvest, wheat, plough",
  "Animals and Birds": "wolf, eagle, rabbit, fish, horse, goat, bear",
  "Household Objects and Tools": "knife, pot, axe, needle, rope, lamp, bowl",
  "Clothing and Appearance": "shirt, shoes, hat, coat, ring, belt, dress",
  "Social Life and Ceremonies": "wedding, guest, prayer, dance, feast, elder, gift",
  "Trade and Money": "buy, sell, price, market, gold, debt, trade",
  "Emotions and Mental States": "happy, sad, angry, love, fear, hope, tired",
  "Health and Illness": "sick, pain, doctor, medicine, wound, heal, fever",
  "Speech and Communication": "word, say, ask, answer, name, voice, language",
  "Movement and Travel": "road, walk, run, horse, bridge, far, arrive",
  "War and Conflict": "sword, arrow, battle, enemy, shield, victory, war",
  "Descriptive and Abstract": "color, shape, idea, truth, fate, spirit, reason",
};

// The same examples in Russian, shown when the app is not in English
const CATEGORY_EXAMPLES_RU: Record<string, string> = {
  "Greetings and Basics": "привет, пока, да, нет, спасибо",
  "Numbers and Quantities": "один, два, три, много, мало, половина",
  "Pronouns and Particles": "я, ты, он, она, мы, этот, тот",
  "Family and Kinship": "мама, папа, брат, сестра, сын, дочь",
  "The Human Body": "голова, рука, глаз, ухо, нос, сердце, нога",
  "Adjectives and Qualities": "большой, маленький, хороший, плохой, горячий, новый",
  "Verbs and Actions": "идти, есть, спать, работать, говорить, давать",
  "Food and Drink": "хлеб, вода, молоко, мясо, фрукты, чай, соль",
  "Nature and Landscape": "гора, река, небо, солнце, дождь, камень",
  "House and Home": "дверь, окно, крыша, комната, кровать, огонь",
  "Time and Seasons": "день, ночь, утро, весна, год, час, завтра",
  "Agriculture and Livestock": "поле, семена, корова, овца, урожай, пшеница",
  "Animals and Birds": "волк, орёл, заяц, рыба, лошадь, коза, медведь",
  "Household Objects and Tools": "нож, котёл, топор, иголка, верёвка, лампа",
  "Clothing and Appearance": "рубашка, обувь, шапка, пальто, кольцо, пояс",
  "Social Life and Ceremonies": "свадьба, гость, молитва, танец, праздник, подарок",
  "Trade and Money": "купить, продать, цена, базар, золото, долг",
  "Emotions and Mental States": "радость, грусть, злость, любовь, страх, усталость",
  "Health and Illness": "больной, боль, врач, лекарство, рана, жар",
  "Speech and Communication": "слово, сказать, спросить, ответ, имя, голос",
  "Movement and Travel": "дорога, идти, бежать, мост, далеко, прийти",
  "War and Conflict": "меч, стрела, битва, враг, щит, победа",
  "Descriptive and Abstract": "цвет, форма, мысль, правда, судьба, душа",
};

export default function AddPage() {
  const { user } = useUser();
  const { t } = useLanguage();
  if (!user) return null;

  return (
    <div className="pt-16 pb-24 px-4 max-w-lg mx-auto space-y-4">
      <div className="pt-2">
        <Link href="/words">
          <button className="text-base font-bold text-muted-foreground flex items-center gap-1 h-10" data-testid="link-review-words">← {tr("Слова", "Words")}</button>
        </Link>
        <h2 className="text-2xl font-black flex items-center gap-1">
          {t("add.addWord")}
          <HelpTip title={tr("Что будет со словом?", "What happens to the word?")}>
            {tr("Слово увидят другие участники и скажут: верно или нет. Когда все согласятся, слово попадёт в словарь и в уроки, а вы получите очки.", "Others will see the word and say whether it's right. Once everyone agrees, it goes into the dictionary and the lessons, and you get points.")}
          </HelpTip>
        </h2>
      </div>
      <div className="flex items-center gap-3">
        <Barsik mood="cheer" size={60} />
        <div className="relative tile flex-1 px-4 py-3">
          <span className="absolute -left-[7px] top-1/2 -translate-y-1/2 w-3 h-3 rotate-45 bg-card border-l-2 border-b-2 border-border" aria-hidden="true" />
          <p className="text-sm font-semibold leading-snug">{tr("Напишите шугнанское слово и что оно значит. Другие проверят — и оно попадёт в словарь!", "Write a Shugni word and what it means. Others will check it, and it goes into the dictionary!")}</p>
        </div>
      </div>

      <AddForm user={user} />
    </div>
  );
}

// ─── Add Form ───────────────────────────────────────────────────────────────

function AddForm({ user }: { user: NonNullable<ReturnType<typeof useUser>["user"]> }) {
  const { setUser } = useUser();
  const { t } = useLanguage();
  // "Исправить и отправить снова" in "Мои" opens the form filled with the turned-down word
  const [prefill] = useState<Record<string, string> | null>(() => {
    try {
      const raw = sessionStorage.getItem(ADD_PREFILL_KEY);
      sessionStorage.removeItem(ADD_PREFILL_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  });
  const [latinPamiri, setLatinPamiri] = useState(prefill?.latinPamiri ?? "");
  const [cyrillicPamiri, setCyrillicPamiri] = useState(prefill?.cyrillicPamiri ?? "");
  const [english, setEnglish] = useState(prefill?.english ?? "");
  const [russian, setRussian] = useState(prefill?.russian ?? "");
  const [tajik, setTajik] = useState(prefill?.tajik ?? "");
  const [category, setCategory] = useState(prefill?.category && prefill.category in CATEGORY_UNLOCKS ? prefill.category : "");
  const [showMore, setShowMore] = useState(!!(prefill?.cyrillicPamiri || prefill?.tajik));
  const [focusedField, setFocusedField] = useState<"latin" | "cyrillic" | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [debouncedLatin, setDebouncedLatin] = useState("");
  const latinRef = useRef<HTMLInputElement>(null);
  const cyrillicRef = useRef<HTMLInputElement>(null);

  // Debounce latin input for duplicate check
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedLatin(latinPamiri.trim()), 500);
    return () => clearTimeout(timer);
  }, [latinPamiri]);

  const { data: duplicateCheck } = useQuery<{ exists: boolean; similar?: boolean; word: any }>({
    queryKey: ["/api/words/check-duplicate", debouncedLatin],
    queryFn: async () => {
      if (!debouncedLatin) return { exists: false, word: null };
      const res = await apiRequest("GET", `/api/words/check-duplicate?latin=${encodeURIComponent(debouncedLatin)}`);
      return res.json();
    },
    enabled: debouncedLatin.length > 0,
    staleTime: 10_000,
  });

  // Same meaning already in the dictionary? Then this may be another spelling of that word
  const [debouncedMeaning, setDebouncedMeaning] = useState({ ru: "", en: "" });
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedMeaning({ ru: russian.trim(), en: english.trim() }), 600);
    return () => clearTimeout(timer);
  }, [russian, english]);
  const [variantOf, setVariantOf] = useState<number | null>(null);
  const [notVariant, setNotVariant] = useState<number[]>([]);
  const { data: meaningMatches } = useQuery<{ id: number; latinPamiri: string; russian: string; english: string }[]>({
    queryKey: ["/api/words/meaning-match", debouncedMeaning.ru, debouncedMeaning.en],
    queryFn: async () => (await apiRequest("GET", `/api/words/meaning-match?ru=${encodeURIComponent(debouncedMeaning.ru)}&en=${encodeURIComponent(debouncedMeaning.en)}`)).json(),
    enabled: debouncedMeaning.ru.length > 1 || debouncedMeaning.en.length > 1,
    staleTime: 30_000,
  });
  const sameMeaning = (meaningMatches ?? []).filter(
    (m) => !notVariant.includes(m.id) && m.latinPamiri.toLowerCase() !== latinPamiri.trim().toLowerCase(),
  )[0];

  const variantMutation = useMutation({
    mutationFn: async (target: { id: number; russian: string; english: string }) => {
      setVariantOf(target.id);
      const res = await apiRequest("POST", `/api/words/${target.id}/suggest`, {
        kind: "variant", latinPamiri, cyrillicPamiri, russian: target.russian, english: target.english,
        note: "Другое написание этого слова",
      });
      return res.json();
    },
    onSuccess: () => {
      setSubmitted(true);
      queryClient.invalidateQueries({ queryKey: ["/api/words"] });
      setTimeout(() => {
        setSubmitted(false); setVariantOf(null);
        setLatinPamiri(""); setCyrillicPamiri(""); setEnglish(""); setRussian(""); setTajik(""); setCategory("");
      }, 2500);
    },
    onError: () => setVariantOf(null),
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/words", {
        latinPamiri,
        cyrillicPamiri,
        english,
        russian,
        tajik,
        category,
        source: "community",
        addedByUserId: user.id,
      });
      return res.json();
    },
    onSuccess: () => {
      setSubmitted(true);
      queryClient.invalidateQueries({ queryKey: ["/api/words"] });
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      apiRequest("GET", `/api/users/${user.id}`).then(r => r.json()).then(u => setUser(u));
      setTimeout(() => {
        setSubmitted(false);
        setLatinPamiri("");
        setCyrillicPamiri("");
        setEnglish("");
        setRussian("");
        setTajik("");
        setCategory("");
      }, 2500);
    },
  });

  const typeLatin = (char: string) => insertAtCursor(latinRef.current, latinPamiri, char, setLatinPamiri);
  const typeCyrillic = (char: string) => insertAtCursor(cyrillicRef.current, cyrillicPamiri, char, setCyrillicPamiri);

  const allCategories = Object.keys(CATEGORY_UNLOCKS);
  const canSubmit = latinPamiri.trim() && english.trim() && russian.trim() && category;

  return (
    <>
      <AnimatePresence>
        {submitted ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="text-center py-12 space-y-3"
          >
            <div className="flex justify-center">
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center text-white"
                style={{
                  background: "linear-gradient(135deg, #fb923c 0%, #f97316 45%, #f59e0b 100%)",
                  boxShadow: "0 4px 20px transparent",
                }}
              >
                <Check size={32} />
              </div>
            </div>
            <p className="text-base font-semibold">{t("add.thanks")}</p>
            <div className="flex items-center justify-center gap-1 text-primary font-bold">
              <Sparkles size={16} />
              <span>{t("add.xpOnApproval")}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {variantOf ? tr("Ваше написание появится рядом со словом, когда его проверят. Потом все выберут, как писать 🏁", "Your spelling will appear next to the word once it's checked. Then everyone picks how to write it 🏁") : t("add.sentForReview")}
            </p>
            <p className="text-xs text-muted-foreground">Что стало со словом, видно в «Слова» → «Мои».</p>
          </motion.div>
        ) : (
          <motion.div initial={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-4">
            {prefill?.fromSearch ? (
              <div className="rounded-lg bg-primary/10 border border-primary/20 px-3 py-2 text-sm" data-testid="from-search-hint">
                {tr("Этого слова ещё нет в словаре. Проверьте, что написано, и допишите значение.", "This word isn't in the dictionary yet. Check what's written and add the meaning.")}
              </div>
            ) : prefill && (
              <div className="rounded-lg bg-destructive/10 border border-destructive/20 px-3 py-2 text-xs" data-testid="resend-hint">
                Это слово не приняли{prefill.hint ? <>: <b>{prefill.hint}</b></> : ""}. Исправьте его и отправьте снова.
              </div>
            )}
            <Card>
              <CardContent className="pt-4 pb-4 space-y-3">
                <div className="space-y-1">
                  <label className="text-base font-bold">{tr("1. Слово на шугнанском", "1. The word in Shugni")}</label>
                  <Input
                    ref={latinRef}
                    data-testid="input-latin"
                    placeholder={tr("напр. salomolek", "e.g. salomolek")}
                    value={latinPamiri}
                    onChange={e => setLatinPamiri(e.target.value)}
                    onFocus={() => setFocusedField("latin")}
                    className={`h-12 text-lg ${duplicateCheck?.exists || duplicateCheck?.similar ? "border-primary focus-visible:ring-primary" : ""}`}
                  />
                  {(duplicateCheck?.exists || duplicateCheck?.similar) && (
                    <div className="flex items-start gap-1.5 rounded-lg bg-primary/10 border border-primary/30 px-3 py-2 mt-1" role="status">
                      <AlertTriangle size={13} className="text-primary mt-0.5 shrink-0" />
                      <div className="text-xs text-primary dark:text-primary">
                        <span className="font-semibold">{duplicateCheck.exists ? tr("Слово уже существует.", "This word already exists.") : tr("Похожее слово уже есть.", "A similar word already exists.")}</span>
                        {duplicateCheck.word && (
                          <span> «{cap(duplicateCheck.word.latinPamiri)}» — {duplicateCheck.word.english} / {duplicateCheck.word.russian}</span>
                        )}
                        <span className="block text-xs mt-0.5 opacity-80">{tr("Вы всё равно можете добавить слово, если это другое значение.", "You can still add the word if it has a different meaning.")}</span>
                      </div>
                    </div>
                  )}
                </div>
                {/* Special letters with how they sound, always visible right under the word (owner request, 8 Dec 2026) */}
                {!submitted && (
                  <PamiriKeyboard
                    script="latin"
                    onKeyPress={typeLatin}
                  />
                )}
                <div className="space-y-1">
                  <label className="text-base font-bold">{tr("2. Что оно значит по-русски?", "2. What does it mean in Russian?")}</label>
                  <Input
                    data-testid="input-russian"
                    placeholder={tr("Например: вода", "For example: вода")}
                    value={russian}
                    onChange={e => setRussian(e.target.value)}
                    onFocus={() => setFocusedField(null)}
                    className="h-12 text-base"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-base font-bold">{tr("3. А по-английски?", "3. And in English?")}</label>
                  <Input
                    data-testid="input-english"
                    placeholder={tr("Например: water", "For example: water")}
                    value={english}
                    onChange={e => setEnglish(e.target.value)}
                    onFocus={() => setFocusedField(null)}
                    className="h-12 text-base"
                  />
                </div>
                {showMore ? (
                  <>
                <div className="space-y-1">
                  <label className="text-base font-bold">{tr("Кириллицей", "In Cyrillic")}</label>
                  <Input
                    ref={cyrillicRef}
                    data-testid="input-cyrillic"
                    placeholder={tr("напр. саломолек", "e.g. саломолек")}
                    value={cyrillicPamiri}
                    onChange={e => setCyrillicPamiri(e.target.value)}
                    onFocus={() => setFocusedField("cyrillic")}
                    className="h-12 text-base"
                  />
                  {focusedField === "cyrillic" && (
                    <PamiriKeyboard script="cyrillic" onKeyPress={typeCyrillic} />
                  )}
                </div>

                <div className="space-y-1">
                  <label className="text-base font-bold">{tr("По-таджикски", "In Tajik")}</label>
                  <Input
                    data-testid="input-tajik"
                    placeholder="Тарҷума ба тоҷикӣ"
                    value={tajik}
                    onChange={e => setTajik(e.target.value)}
                    onFocus={() => setFocusedField(null)}
                    className="h-12 text-base"
                  />
                </div>
                  </>
                ) : (
                  <button type="button" className="text-sm font-semibold text-muted-foreground py-1" onClick={() => setShowMore(true)} data-testid="button-more-fields">
                    {tr("+ кириллицей и по-таджикски (можно пропустить)", "+ Cyrillic and Tajik (you can skip these)")}
                  </button>
                )}
                <div className="space-y-1">
                  <label className="text-base font-bold">{tr("4. О чём это слово?", "4. What is the word about?")}</label>
                  <Select value={category} onValueChange={setCategory}>
                    <SelectTrigger data-testid="select-category" className="h-12 text-base">
                      <SelectValue placeholder={tr("Выберите тему", "Pick a topic")} />
                    </SelectTrigger>
                    <SelectContent>
                      {allCategories.map(c => (
                        <SelectItem key={c} value={c} className="py-2.5 text-base">{CATEGORY_RU[c] || c}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {category && CATEGORY_EXAMPLES[category] && (
                    <div className="flex items-start gap-1.5 pt-0.5">
                      <Info size={12} className="text-muted-foreground mt-0.5 shrink-0" />
                      <p className="text-sm text-muted-foreground leading-snug">
                        {tr("Например:", "For example:")} {isEnglish() ? CATEGORY_EXAMPLES[category] : CATEGORY_EXAMPLES_RU[category] ?? CATEGORY_EXAMPLES[category]}
                      </p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            <button
              className="btn-3d btn-apricot w-full h-14 text-base font-display font-black"
              disabled={!canSubmit || submitMutation.isPending}
              onClick={() => submitMutation.mutate()}
              data-testid="button-submit-word"
            >
              {submitMutation.isPending ? "..." : tr("Отправить на проверку ✨", "Send for checking ✨")}
            </button>

            {!canSubmit && (
              <p className="text-sm text-muted-foreground text-center" data-testid="add-missing">
                {tr("Заполните ещё:", "Still to fill in:")} {[!latinPamiri.trim() && "1", !russian.trim() && "2", !english.trim() && "3", !category && "4"].filter(Boolean).join(", ")}
              </p>
            )}
            {submitMutation.isError && (
              <p className="text-destructive text-sm font-semibold text-center">
                {submitMutation.error?.message || t("add.error")}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

    </>
  );
}

// ─── Review Queue ────────────────────────────────────────────────────────────

export function ReviewQueue({ user, isModerator = false }: {
  user: NonNullable<ReturnType<typeof useUser>["user"]>;
  isModerator?: boolean;
}) {
  const { setUser } = useUser();
  const { t } = useLanguage();
  // Words this person already handled here (voted, approved or skipped). The
  // list refetches after each vote and the voted word drops out of it, so the
  // screen shows the first word not handled yet instead of counting positions
  // (counting skipped the word after each vote, 7 Dec 2026 feedback).
  const [handled, setHandled] = useState<number[]>([]);
  const skippedKey = `deve-review-skipped-${user.id}`;
  const [skipped, setSkipped] = useState<number[]>(() => {
    try { return JSON.parse(localStorage.getItem(skippedKey) || "[]"); } catch { return []; }
  });
  const lastShown = useRef<PendingWordReview | null>(null);
  const markHandled = (id: number) => setHandled(prev => (prev.includes(id) ? prev : [...prev, id]));
  const skipWord = (id: number) => {
    markHandled(id);
    setSkipped(prev => {
      const next = prev.includes(id) ? prev : [...prev, id].slice(-500);
      try { localStorage.setItem(skippedKey, JSON.stringify(next)); } catch { /* storage full or blocked */ }
      return next;
    });
  };
  const [sessionXp, setSessionXp] = useState(0);
  const [xpFlash, setXpFlash] = useState(false);
  const [voteFeedback, setVoteFeedback] = useState<{ netVotes: number; autoApproved?: boolean; autoRejected?: boolean; xpEarned?: number } | null>(null);
  const [sessionVotedWords, setSessionVotedWords] = useState<Array<{ id: number; netVotes: number }>>([]);

  const queryKeyTag = isModerator ? "mod" : "user";
  // How many votes a word needs right now (grows with the community)
  const { data: rules } = useQuery<{ requiredVotes: number; approvePercent: number; rejectPercent: number; activeLearners: number; reviewerAgreementXp: number }>({
    queryKey: ["/api/community/rules"],
    queryFn: async () => (await apiRequest("GET", "/api/community/rules")).json(),
    staleTime: 60_000,
  });
  const required = rules?.requiredVotes ?? 3;
  const { data: words, isLoading } = useQuery<PendingWordReview[]>({
    queryKey: ["/api/words/pending-review", user.id, queryKeyTag],
    queryFn: async () => {
      const params = isModerator ? "?includeVoted=true" : "";
      const res = await apiRequest("GET", `/api/words/pending-review${params}`);
      return res.json();
    },
  });

  const voteMutation = useMutation({
    mutationFn: async ({ wordId, voteType, reason, fix }: { wordId: number; voteType: "up" | "down"; reason?: string | null; fix?: string }) => {
      const res = await apiRequest("POST", `/api/words/${wordId}/vote`, {
        userId: user.id,
        voteType,
        reason,
        fix,
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Vote failed");
      }
      return res.json();
    },
    onSuccess: (data, vars) => {
      // Show vote feedback with net votes
      const netVotes = data.word?.upvotesCount ?? 0;
      setVoteFeedback({ netVotes, autoApproved: data.autoApproved, autoRejected: data.autoRejected, xpEarned: data.xpEarned });
      setSessionVotedWords(prev => [...prev, { id: vars.wordId, netVotes }]);

      if (data.xpEarned > 0) {
        setSessionXp(prev => prev + data.xpEarned);
        apiRequest("GET", `/api/users/${user.id}`).then(r => r.json()).then(u => setUser(u));
      }

      // Invalidate cache so voted words don't reappear on next visit
      queryClient.invalidateQueries({ queryKey: ["/api/words/pending-review"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/checking"] });

      // Delay card advance so feedback is visible
      setTimeout(() => {
        setVoteFeedback(null);
        markHandled(vars.wordId);
      }, 1200);
    },
  });

  // "Что не так?" after "Неверно", and the moderator's "Не добавлять" with a reason
  const [askWhy, setAskWhy] = useState<number | null>(null);
  const [modReject, setModReject] = useState<number | null>(null);
  const rejectMutation = useMutation({
    mutationFn: async ({ wordId, reason, note }: { wordId: number; reason: string | null; note: string }) =>
      (await apiRequest("POST", `/api/words/${wordId}/reject`, { reason, note })).json(),
    onSuccess: (_data, vars) => {
      setModReject(null);
      markHandled(vars.wordId);
      queryClient.invalidateQueries({ queryKey: ["/api/words/pending-review"] });
      queryClient.invalidateQueries({ queryKey: ["/api/words/pending"] });
    },
  });

  const approveMutation = useMutation({
    mutationFn: async (wordId: number) => {
      const res = await apiRequest("POST", `/api/words/${wordId}/approve`);
      return res.json();
    },
    onSuccess: (_data, wordId) => {
      markHandled(wordId);
      queryClient.invalidateQueries({ queryKey: ["/api/words/pending-review"] });
      queryClient.invalidateQueries({ queryKey: ["/api/words"] });
      queryClient.invalidateQueries({ queryKey: ["/api/words/pending"] });
      queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-48 rounded-xl" />
        <div className="grid grid-cols-2 gap-3">
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-12 rounded-xl" />
        </div>
      </div>
    );
  }

  // While a vote's feedback is showing, keep that word on screen even if the
  // refetched list no longer has it
  const remaining = (words ?? []).filter(w => !handled.includes(w.id) && !skipped.includes(w.id));
  const shownVoted = voteFeedback && voteMutation.variables
    ? (words ?? []).find(w => w.id === voteMutation.variables!.wordId) ?? lastShown.current
    : null;
  const current = shownVoted ?? remaining[0] ?? null;
  if (current) lastShown.current = current;
  const reviewed = handled.length;
  const inFlight = shownVoted && !remaining.some(w => w.id === shownVoted.id) ? 1 : 0;
  const totalWords = reviewed + inFlight + remaining.length;
  const done = !current;

  if (done) {
    const closeToApproval = sessionVotedWords.filter(
      w => w.netVotes >= required - 1 && w.netVotes > 0
    ).length;

    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="text-center py-12 space-y-4"
      >
        <div className="flex justify-center">
          <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
            <CheckCircle size={32} className="text-primary" />
          </div>
        </div>
        {reviewed === 0 ? (
          <>
            <p className="text-base font-semibold">{t("add.noWordsToReview")}</p>
            <p className="text-sm text-muted-foreground">
              {t("add.comeBackLater")}
            </p>
          </>
        ) : (
          <>
            <p className="text-base font-semibold">{t("add.allReviewed")}</p>
            <p className="text-sm text-muted-foreground">
              {t("add.sessionSummary")
                .replace("{x}", String(sessionVotedWords.length))
                .replace("{y}", String(closeToApproval))}
            </p>
            {closeToApproval > 0 && (
              <p className="text-sm text-success font-medium">
                {closeToApproval} {tr("слов близки к одобрению", "words are close to approval")}
              </p>
            )}
            {sessionXp > 0 && (
              <div className="flex items-center justify-center gap-1 text-primary font-bold text-lg">
                <Sparkles size={18} />
                <span>+{sessionXp} {t("add.xpEarned")}</span>
              </div>
            )}
          </>
        )}
        {(words ?? []).some(w => skipped.includes(w.id)) && (
          <Button
            variant="outline"
            size="sm"
            data-testid="button-show-skipped"
            onClick={() => {
              setHandled(prev => prev.filter(id => !skipped.includes(id)));
              setSkipped([]);
              try { localStorage.removeItem(skippedKey); } catch { /* ignore */ }
            }}
          >
            {tr("Показать пропущенные слова", "Show skipped words")} ({(words ?? []).filter(w => skipped.includes(w.id)).length})
          </Button>
        )}
      </motion.div>
    );
  }

  const word = current!;
  const isVoting = voteMutation.isPending || voteFeedback !== null;
  const alreadyVoted = isModerator && word.userVote;

  return (
    <div className="space-y-4">
      {/* Progress header */}
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{remaining.length} {t("add.wordsWaiting")}</span>
        <span className="font-medium">{Math.min(reviewed + 1, totalWords)} / {totalWords}</span>
      </div>

      {/* Vote feedback flash */}
      <AnimatePresence>
        {voteFeedback && (
          <motion.div
            key="vote-feedback"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="text-center space-y-1"
          >
            <p className="text-sm font-medium text-success dark:text-success">
              {t("add.voteRecorded").replace("{n}", voteFeedback.netVotes > 0 ? `+${voteFeedback.netVotes}` : String(voteFeedback.netVotes))}
            </p>
            {voteFeedback.autoApproved && (
              <p className="text-xs font-medium text-success">{tr("Сообщество согласно — слово добавлено в словарь!", "The community agrees: the word is in the dictionary!")}</p>
            )}
            {voteFeedback.autoRejected && (
              <p className="text-xs font-medium text-destructive">{tr("Сообщество решило: слово не прошло проверку.", "The community decided the word didn't pass.")}</p>
            )}
            {(voteFeedback.xpEarned ?? 0) > 0 && (
              <div className="flex items-center justify-center gap-1 text-primary font-bold text-sm">
                <Sparkles size={14} />
                +{voteFeedback.xpEarned} XP
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Word card */}
      <AnimatePresence mode="wait">
        <motion.div
          key={word.id}
          initial={{ opacity: 0, x: 30 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -30 }}
          transition={{ duration: 0.2 }}
        >
          <Card>
            <CardContent className="pt-5 pb-5 space-y-4">
              {/* Pamiri word */}
              <div>
                <p className="text-2xl font-bold tracking-wide">{cap(word.latinPamiri)}</p>
                {word.cyrillicPamiri && (
                  <p className="text-base text-muted-foreground mt-0.5">{cap(word.cyrillicPamiri)}</p>
                )}
              </div>

              {/* Translations */}
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="space-y-0.5">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{t("add.english")}</p>
                  <p className="font-medium">{cap(word.english)}</p>
                </div>
                <div className="space-y-0.5">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{t("add.russian")}</p>
                  <p className="font-medium">{cap(word.russian)}</p>
                </div>
                {word.tajik && (
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{tr("Тоҷикӣ", "Tajik")}</p>
                    <p className="font-medium">{cap(word.tajik)}</p>
                  </div>
                )}
              </div>

              {/* Category + current vote tally + mod prior vote */}
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs bg-muted px-2 py-1 rounded-full">
                    {CATEGORY_RU[word.category] || word.category}
                  </span>
                  {alreadyVoted && (
                    <Badge variant="secondary" className="text-xs">
                      {word.userVote === "up" ? tr("Вы: +", "You: +") : tr("Вы: -", "You: -")}
                    </Badge>
                  )}
                </div>
                <div className="flex gap-3 text-xs">
                  <span className="flex items-center gap-1 text-success font-medium">
                    <ThumbsUp size={12} /> {word.upVotes}
                  </span>
                  <span className="flex items-center gap-1 text-destructive font-medium">
                    <ThumbsDown size={12} /> {word.downVotes}
                  </span>
                </div>
              </div>

              {/* Progress toward a community decision */}
              <div className="space-y-1 pt-1" data-testid="consensus-progress">
                <div className="h-1.5 rounded-full bg-muted overflow-hidden flex">
                  <div className="h-full bg-success" style={{ width: `${Math.min(100, (word.upVotes / required) * 100)}%` }} />
                  <div className="h-full bg-destructive" style={{ width: `${Math.min(100 - Math.min(100, (word.upVotes / required) * 100), (word.downVotes / required) * 100)}%` }} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {word.upVotes + word.downVotes}/{required} {tr("голосов · нужно", "votes · needs")} {rules?.approvePercent ?? 75}% {tr("«верно»", "right")}
                </p>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </AnimatePresence>

      {/* Explanation */}
      <p className="text-xs text-center text-muted-foreground">
        {t("add.isCorrect")}
      </p>

      {askWhy === word.id && (
        <ReasonPicker
          mode="vote"
          withFix
          options={["not_shugni", "meaning", "spelling", "other"]}
          busy={isVoting}
          onCancel={() => setAskWhy(null)}
          onSubmit={(reason, fix) => { setAskWhy(null); voteMutation.mutate({ wordId: word.id, voteType: "down", reason, fix }); }}
        />
      )}

      {/* Vote buttons */}
      {!alreadyVoted && askWhy !== word.id && (
        <div className="grid grid-cols-2 gap-3">
          <Button
            variant="outline"
            className="h-12 text-sm font-semibold border-destructive/40 text-destructive hover:bg-destructive/10"
            disabled={isVoting}
            data-testid="button-vote-down"
            onClick={() => setAskWhy(word.id)}
          >
            <ThumbsDown size={16} className="mr-2" />
            {t("add.incorrect")}
          </Button>
          <Button
            className="h-12 text-sm font-semibold bg-success hover:bg-success text-white"
            disabled={isVoting}
            onClick={() => voteMutation.mutate({ wordId: word.id, voteType: "up" })}
          >
            <ThumbsUp size={16} className="mr-2" />
            {t("add.correct")}
          </Button>
        </div>
      )}

      {/* Mod: approve, or turn down with a reason the author sees */}
      {isModerator && (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <Button
            className="h-10 text-sm font-semibold"
            disabled={approveMutation.isPending}
            onClick={() => approveMutation.mutate(word.id)}
          >
            <Check size={16} className="mr-2" />
            {t("add.markReady")}
          </Button>
          <Button
            variant="outline"
            className="h-10 text-sm border-destructive/40 text-destructive"
            data-testid="button-mod-reject"
            onClick={() => setModReject(modReject === word.id ? null : word.id)}
          >
            Не добавлять
          </Button>
        </div>
      )}
      {isModerator && modReject === word.id && (
        <ReasonPicker
          mode="moderator"
          busy={rejectMutation.isPending}
          onCancel={() => setModReject(null)}
          onSubmit={(reason, note) => rejectMutation.mutate({ wordId: word.id, reason, note })}
        />
      )}

      {/* Not sure: move on without voting (asked for on 6 Dec 2026), or skip a word a moderator already voted on */}
      <Button
        variant="ghost"
        data-testid="button-skip-word"
        className="w-full h-10 text-sm text-muted-foreground"
        disabled={isVoting}
        onClick={() => skipWord(word.id)}
      >
        {alreadyVoted ? tr("Пропустить", "Skip") : t("add.skip")}
      </Button>

      {/* Error / rate limit */}
      {voteMutation.isError && (
        <p className="text-destructive text-xs text-center">
          {voteMutation.error?.message?.includes("Too many")
            ? tr("Слишком много голосов. Подождите немного.", "Too many votes. Wait a little.")
            : errorText(voteMutation.error) || t("add.error")}
        </p>
      )}

      {/* XP info */}
      {!alreadyVoted && (
        <p className="text-xs text-center text-muted-foreground">
          {rules ? `+${rules.reviewerAgreementXp} ` : ""}{t("add.xpPerReview")}
        </p>
      )}
    </div>
  );
}
