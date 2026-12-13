import { useDeferredValue, useEffect, useRef, useState } from "react";
import { getSaved, setSaved } from "@/lib/storage";
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ThumbsUp, ThumbsDown, MessageCircle, Edit3, Plus, Send, Trash2, Search, X, Check, History, BookOpen, Users, PenLine, HelpCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import { errorText } from "@/hooks/use-learning";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cap } from "@/lib/utils";
import { getCategoryName } from "@shared/schema";
import { useAbout } from "@/components/AboutYouDialog";
import { HowItWorksSheet } from "@/components/HowItWorks";
import { Barsik } from "@/components/Barsik";
import { PamiriKeyboard, insertAtCursor } from "@/components/PamiriKeyboard";
import { MyWords, MyWordsNews, ReasonPicker, useMyWordsSummary, WORDS_TAB_KEY, WORDS_SEARCH_KEY } from "@/components/MyWords";
import { tr, isEnglish } from "@/lib/translations";

// "Слова": the community words page. People scroll words like a social feed,
// vote "верно / неверно", comment, and propose corrections. Pending words are
// accepted or removed by the community vote; for words already in the
// dictionary the votes work as likes, and doubts surface in "Обсуждают".

type Tab = "new" | "discuss" | "all" | "mine";

interface FeedItem {
  id: number;
  latinPamiri: string;
  cyrillicPamiri: string;
  english: string;
  russian: string;
  tajik: string;
  category: string;
  verified: boolean;
  createdAt: string;
  editedAt: string | null;
  up: number;
  down: number;
  myVote: "up" | "down" | null;
  comments: number;
  corrections: number;
  author: { name: string; native: boolean } | null;
  mine: boolean;
  ownWord: boolean;
  dictionaryForm: string | null;
  alsoForms: string[];
  awaitingModerator: boolean;
  hasHistory: boolean;
  dictCheck?: DictCheck;
  settled?: boolean;
}
interface DictCheck {
  status: "karamshoev" | "zarubin" | "editors" | "other_meaning" | "not_found" | "pending" | "skipped";
  match?: "exact" | "vowels" | "spelling"; head?: string; senses?: string; points: number;
}
type DownReason = "not_shugni" | "meaning" | "spelling" | "other";
interface VoteInput { voteType: "up" | "down"; reason?: DownReason; fix?: string }
interface FeedPage { items: FeedItem[]; total: number; nextOffset: number | null }
interface Comment { id: string; body: string; createdAt: string; author: string; native: boolean; moderator: boolean; mine: boolean }
interface Correction {
  id: number; latinPamiri: string; cyrillicPamiri: string; english: string; russian: string; tajik?: string | null;
  note: string; author: string; native: boolean; upVotes: number; downVotes: number; mine: boolean; userVoteType: string | null;
}

// Three tabs (simplified 10 Dec 2026). "discuss" still exists on the server;
// its words also show in "Все слова".
const TABS: { id: Tab; label: string; empty: string; labelEn: string; emptyEn: string }[] = [
  { id: "new", label: "Проверить", empty: "Все слова проверены! 🎉 Добавьте своё слово.", labelEn: "Check", emptyEn: "All words are checked! 🎉 Add your own word." },
  { id: "all", label: "Все слова", empty: "Ничего не нашлось.", labelEn: "All words", emptyEn: "Nothing found." },
  { id: "mine", label: "Мои", empty: "", labelEn: "Mine", emptyEn: "" },
];

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return tr("только что", "just now");
  if (s < 3600) return tr(`${Math.floor(s / 60)} мин назад`, `${Math.floor(s / 60)} min ago`);
  if (s < 86400) return tr(`${Math.floor(s / 3600)} ч назад`, `${Math.floor(s / 3600)} h ago`);
  const d = Math.floor(s / 86400);
  if (d < 30) return tr(`${d} дн назад`, `${d} d ago`);
  return new Date(iso).toLocaleDateString(tr("ru-RU", "en-GB"));
}

function NativeBadge() {
  return (
    <span className="text-xs font-bold bg-success/15 text-success rounded px-1.5 py-px" title={tr("Шугнанский — родной язык", "Shugni is their first language")}>
      {tr("родной язык", "native speaker")}
    </span>
  );
}

interface CheckingInfo {
  decided: number;
  matched: number;
  accuracy: number | null;
  unseen: { count: number; matched: number; xp: number; items: { kind: string; id: number; label: string; matched: boolean; xp: number }[] };
}

export function useChecking(enabled = true) {
  return useQuery<CheckingInfo>({
    queryKey: ["/api/me/checking"],
    queryFn: async () => (await apiRequest("GET", "/api/me/checking")).json(),
    enabled,
  });
}

/** tr("Сообщество согласилось с вами", "The community agreed with you"): how your votes turned out since last time */
function CheckingResults() {
  const { data } = useChecking();
  const seen = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/me/checking/seen")).json(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/me/checking"] }),
  });
  const u = data?.unseen;
  if (!u || u.count === 0) return null;
  const title = u.matched > 0 ? tr("Сообщество согласилось с вами", "The community agreed with you") : tr("Сообщество решило иначе", "The community decided otherwise");
  return (
    <Card className="border-primary/40 bg-primary/5" data-testid="checking-results">
      <CardContent className="py-3 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-semibold">{u.matched > 0 ? "🎯 " : ""}{title}</p>
            <p className="text-xs text-muted-foreground" data-testid="checking-summary">
              {u.matched} {tr("из", "of")} {u.count} {u.count === 1 ? tr("решения", "decision") : tr("решений", "decisions")} {tr("— как вы голосовали", "went your way")}
              {u.xp > 0 && <b className="text-primary"> · +{u.xp} XP</b>}
            </p>
          </div>
          {data.accuracy !== null && (
            <span className="text-xs font-semibold text-primary shrink-0" data-testid="checking-accuracy">{tr("Точность", "Accuracy")} {data.accuracy}%</span>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {u.items.map((it) => (
            <span
              key={`${it.kind}-${it.id}`}
              className={`text-xs rounded-full px-2 py-0.5 border ${it.matched ? "border-primary/40 text-foreground" : "border-border text-muted-foreground"}`}
            >
              {it.matched ? "✓" : "✗"} {it.label}{it.kind === "correction" ? " ✏️" : ""}
            </span>
          ))}
          {u.count > u.items.length && <span className="text-xs text-muted-foreground">{tr("и ещё", "and")} {u.count - u.items.length}{tr("", " more")}</span>}
        </div>
        <Button className="h-11 w-full text-base" disabled={seen.isPending} onClick={() => seen.mutate()} data-testid="button-checking-seen">
          {u.matched > 0 ? tr("Отлично!", "Great!") : tr("Понятно", "Got it")}
        </Button>
      </CardContent>
    </Card>
  );
}

interface ExpertStatus {
  expert: boolean; trusted: boolean; trustedWeight: number; application: "new" | "accepted" | "declined" | null;
  progress?: { decided: number; matched: number; needDecided: number; needPercent: number };
}

const LEVEL_SEEN_KEY = "deve-trusted-level-seen";

/** Celebrate the level-up once (a toast, even when the How it works sheet is closed) */
function useLevelUpToast(status: ExpertStatus | undefined) {
  const { toast } = useToast();
  useEffect(() => {
    if (status && status.trusted && !status.expert && getSaved(LEVEL_SEEN_KEY) !== "1") {
      setSaved(LEVEL_SEEN_KEY, "1");
      toast({ title: tr("🎉 Новый уровень: Знаток языка!", "🎉 New level: Language expert!"), description: tr("Вы так часто угадываете решение, что ваш голос теперь весит больше. +50 XP", "You guess the decision so often that your vote now counts for more. +50 XP") });
    }
  }, [status?.trusted, status?.expert, toast]);
}

/** The checker's level as a small game: your vote's power, progress to the next level, and the expert invite */
function ExpertNote({ status, level }: { status: ExpertStatus; level: string | null }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const { toast } = useToast();
  const apply = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/me/expert/apply", { note })).json(),
    onSuccess: () => {
      setOpen(false);
      queryClient.invalidateQueries({ queryKey: ["/api/me/expert"] });
      toast({ title: tr("Заявка улетела! 🚀", "Request sent! 🚀"), description: tr("Спасибо! Как только её примут, ваш голос станет решающим.", "Thanks! Once it's accepted, your vote will decide.") });
    },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });

  if (status.expert) {
    return (
      <div className="rounded-2xl bg-primary/10 px-4 py-3 text-sm" data-testid="text-expert-note">
        <b>{tr("🏅 Вы эксперт словаря.", "🏅 You're a dictionary expert.")}</b> {tr("Ваше «Верно» сразу добавляет слово в словарь.", "Your \"Right\" puts a word in the dictionary at once.")}
        <div className="mt-2"><ExpertVouches /></div>
      </div>
    );
  }

  // Plain words, no "×½ / ×5" numbers: just your level and how far the next one is
  const rank = status.trusted ? tr("🎓 Знаток языка", "🎓 Language expert") : level === "native" ? tr("🏔 Носитель языка", "🏔 Native speaker") : level === "learner" ? tr("🌱 Ученик", "🌱 Learner") : tr("🔎 Помощник", "🔎 Helper");
  const p = status.progress;
  const pct = p && !status.trusted ? Math.min(100, Math.round((p.decided / p.needDecided) * 100)) : 100;
  const left = p ? Math.max(0, p.needDecided - p.decided) : 0;
  const canBeExpert = level === "native" || level === "understand" || level == null;

  return (
    <div className="space-y-2">
      <div className="rounded-2xl bg-muted/60 px-4 py-3 text-sm space-y-2" data-testid="text-vote-hint">
        <p className="flex items-center justify-between gap-2">
          <span>{tr("Ваш уровень:", "Your level:")} <b>{rank}</b></span>
          {status.trusted && <span>🎉</span>}
        </p>
        {!status.trusted && p && (
          <>
            <div className="h-2.5 rounded-full bg-background overflow-hidden">
              <div className="h-full bg-primary rounded-full" style={{ width: `${pct}%` }} />
            </div>
            <p className="text-muted-foreground">
              {left > 0
                ? tr(`Ещё ${left} проверенных слов — и вы можете стать Знатоком языка 🎓`, `${left} more checked words and you can become a Language expert 🎓`)
                : tr("Почти Знаток языка! Отвечайте только когда уверены.", "Almost a Language expert! Only answer when you're sure.")}
            </p>
          </>
        )}
      </div>
      {canBeExpert && (status.application === "new" ? (
        <p className="text-sm text-muted-foreground px-1" data-testid="text-expert-applied">{tr("✨ Заявка в эксперты отправлена — ждём ответа.", "✨ Expert request sent, waiting for an answer.")}</p>
      ) : (
        <div className="rounded-2xl border-2 border-dashed border-border px-4 py-3 text-sm">
          {!open ? (
            <div className="flex items-center justify-between gap-3">
              <p>{tr("🌟 Шугнанский — ваш родной язык? Станьте экспертом!", "🌟 Is Shugni your first language? Become an expert!")}</p>
              <Button variant="outline" className="shrink-0 h-10" onClick={() => setOpen(true)} data-testid="button-become-expert">
                {tr("Хочу!", "Yes!")}
              </Button>
            </div>
          ) : (
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); apply.mutate(); }}>
              <p className="text-muted-foreground">{tr("Пара слов о себе 🙂 Откуда вы? Говорите на шугнанском с детства?", "A few words about yourself 🙂 Where are you from? Have you spoken Shugni since childhood?")}</p>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                rows={3}
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-base"
                data-testid="input-expert-note"
              />
              <div className="flex gap-2 justify-end">
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>{tr("Отмена", "Cancel")}</Button>
                <Button type="submit" disabled={apply.isPending || note.trim().length < 3} data-testid="button-send-expert">{tr("Отправить 🚀", "Send 🚀")}</Button>
              </div>
            </form>
          )}
        </div>
      ))}
    </div>
  );
}

export default function WordsPage() {
  const { user } = useUser();
  const [tab, setTab] = useState<Tab>(() => {
    // Profile's "Мои слова" opens this page on the "Мои" tab
    try {
      const t = sessionStorage.getItem(WORDS_TAB_KEY);
      sessionStorage.removeItem(WORDS_TAB_KEY);
      if (t === "mine") return "mine";
    } catch { /* storage blocked */ }
    return "new";
  });
  const { data: mySummary } = useMyWordsSummary(!!user);
  // "Is this right?" in the dictionary opens this page searching for that word
  const [search, setSearch] = useState(() => {
    try {
      const w = sessionStorage.getItem(WORDS_SEARCH_KEY) || "";
      sessionStorage.removeItem(WORDS_SEARCH_KEY);
      return w;
    } catch { return ""; }
  });
  const [showSearch, setShowSearch] = useState(() => search !== "");
  const [showHow, setShowHow] = useState(false);
  const q = useDeferredValue(search.trim());
  const { data: about } = useAbout(!!user);
  const { data: expert } = useQuery<ExpertStatus>({
    queryKey: ["/api/me/expert"],
    queryFn: async () => (await apiRequest("GET", "/api/me/expert")).json(),
    enabled: !!user,
    staleTime: 60_000,
  });
  const { data: rules } = useQuery<{ requiredVotes: number; approvePercent: number }>({
    queryKey: ["/api/community/rules"],
    queryFn: async () => (await apiRequest("GET", "/api/community/rules")).json(),
    staleTime: 60_000,
  });

  const feed = useInfiniteQuery<FeedPage>({
    queryKey: ["/api/feed", tab, q],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) =>
      (await apiRequest("GET", `/api/feed?tab=${tab}&offset=${pageParam}&q=${encodeURIComponent(q)}`)).json(),
    getNextPageParam: (last) => last.nextOffset ?? undefined,
    enabled: tab !== "mine",
    // Words get accepted elsewhere (other voters, the moderator panel), and the
    // home-screen app stays open for days: refresh when the page is opened or the
    // app comes back to the front, instead of showing a list from hours ago
    staleTime: 20_000,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  useLevelUpToast(expert);
  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];
  const tabInfo = TABS.find((t) => t.id === tab)!;

  return (
    <div className="pt-16 pb-24 px-4 max-w-lg mx-auto space-y-4">
      <div className="pt-2 flex items-center justify-between gap-3">
        <h2 className="text-2xl font-black flex items-center gap-1" data-testid="text-words-title">
          {tr("Слова", "Words")}
        </h2>
        <div className="flex items-center gap-1">
          {/* One plain "How it works" sheet: the rules, your level and the expert invite */}
          <button type="button" onClick={() => setShowHow(true)} className="h-11 px-2 rounded-full flex items-center gap-1 text-sm font-bold text-muted-foreground hover:text-foreground whitespace-nowrap" data-testid="button-how-it-works" aria-label={tr("Как это работает", "How it works")}>
            <HelpCircle size={20} /> <span className="hidden min-[360px]:inline">{tr("Как это работает", "How it works")}</span>
          </button>
          <Button size="icon" variant="ghost" className="h-11 w-11" aria-label={tr("Найти слово", "Find a word")} onClick={() => setShowSearch((v) => !v)} data-testid="button-search">
            <Search size={22} />
          </Button>
        </div>
      </div>
      <HowItWorksSheet open={showHow} onClose={() => setShowHow(false)}>
        {user && expert && <ExpertNote status={expert} level={about?.speakerLevel ?? null} />}
      </HowItWorksSheet>

      {/* Barsik explains the page in one sentence */}
      {tab === "new" && (
        <div className="flex items-center gap-3" data-testid="words-intro">
          <Barsik mood="happy" size={64} />
          <div className="relative tile flex-1 px-4 py-3">
            <span className="absolute -left-[7px] top-1/2 -translate-y-1/2 w-3 h-3 rotate-45 bg-card border-l-2 border-b-2 border-border" aria-hidden="true" />
            <p className="text-sm font-semibold leading-snug">
              {tr("Знаете слово? Нажмите", "Know the word? Press")} <b className="text-success">{tr("Верно", "Right")}</b> {tr("или", "or")} <b className="text-destructive">{tr("Неверно", "Wrong")}</b>. {tr("Не знаете — листайте дальше 👇", "Don't know it? Just scroll on 👇")}
            </p>
          </div>
        </div>
      )}

      <Link href="/add">
        <button className="btn-3d btn-apricot w-full h-14 flex items-center justify-center gap-2 text-base font-display font-black" data-testid="button-add-word">
          <Plus size={22} strokeWidth={3} /> {tr("Добавить своё слово", "Add your own word")}
        </button>
      </Link>

      {user && <CheckingResults />}
      {user && tab !== "mine" && <MyWordsNews onOpen={() => setTab("mine")} />}

      {showSearch && (
        <Input
          autoFocus
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={tr("Найти слово", "Find a word")}
          className="h-12 text-base"
        />
      )}

      <div className="grid grid-cols-3 gap-1 bg-muted rounded-2xl p-1" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            data-testid={`feed-tab-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`rounded-xl py-2.5 text-[15px] min-[360px]:text-base font-extrabold transition-colors whitespace-nowrap ${
              tab === t.id ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground"
            }`}
          >
            {tr(t.label, t.labelEn)}
            {t.id === "mine" && tab !== "mine" && (mySummary?.unseen ?? 0) > 0 && (
              <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-primary align-middle" data-testid="mine-dot" />
            )}
          </button>
        ))}
      </div>


      {tab === "mine" ? (
        <MyWords />
      ) : feed.isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
        </div>
      ) : items.length === 0 ? (
        <p className="text-base text-muted-foreground text-center py-10">{q ? tr("Ничего не нашлось.", "Nothing found.") : tr(tabInfo.empty, tabInfo.emptyEn)}</p>
      ) : (
        <div className="space-y-3">
          {items.map((w) => (
            <WordPost key={w.id} word={w} required={rules?.requiredVotes ?? 3} approvePercent={rules?.approvePercent ?? 75} />
          ))}
          {feed.hasNextPage && (
            <Button
              variant="ghost"
              className="w-full text-muted-foreground"
              disabled={feed.isFetchingNextPage}
              onClick={() => feed.fetchNextPage()}
            >
              {tr("Показать ещё", "Show more")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function WordPost({ word, required, approvePercent }: { word: FeedItem; required: number; approvePercent: number }) {
  const { user } = useUser();
  const { lang } = useLanguage();
  const { toast } = useToast();
  const [open, setOpen] = useState<"comments" | "fix" | "history" | "forms" | "why" | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [myVote, setMyVote] = useState(word.myVote);
  const [counts, setCounts] = useState({ up: word.up, down: word.down });
  const [status, setStatus] = useState<"pending" | "approved" | "removed">(word.verified ? "approved" : "pending");
  // A refreshed list can bring news from elsewhere (e.g. the moderator accepted it)
  useEffect(() => { if (word.verified) setStatus("approved"); }, [word.verified]);
  const isAuthor = word.ownWord;

  const vote = useMutation({
    mutationFn: async (input: VoteInput) =>
      (await apiRequest("POST", `/api/words/${word.id}/vote`, input)).json(),
    onMutate: ({ voteType }) => {
      const prev = { myVote, counts };
      setCounts((c) => {
        const n = { ...c };
        if (myVote) n[myVote] -= 1;
        n[voteType] += 1;
        return n;
      });
      setMyVote(voteType);
      return prev;
    },
    onSuccess: (data) => {
      if (data.autoApproved) {
        setStatus("approved");
        toast({ title: tr("Сообщество согласно — слово добавлено в словарь!", "The community agrees: the word is in the dictionary!") });
      } else if (data.autoRejected) {
        setStatus("removed");
        toast({ title: tr("Сообщество решило: слово не прошло проверку.", "The community decided the word didn't pass.") });
      }
      if (data.xpEarned > 0) toast({ title: tr(`🎯 +${data.xpEarned} XP — сообщество решило так же, как вы`, `🎯 +${data.xpEarned} XP, the community decided the same as you`) });
      if (data.proposedSpelling) toast({ title: tr("✏️ Ваше написание отправлено", "✏️ Your spelling was sent"), description: tr("Его увидят другие и проголосуют. Спасибо!", "Others will see it and vote. Thanks!") });
      if (open === "why") setOpen(null);
      queryClient.invalidateQueries({ queryKey: ["/api/words"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/checking"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/words"] });
    },
    onError: (e, _v, prev) => {
      if (prev) { setMyVote(prev.myVote); setCounts(prev.counts); }
      toast({ title: errorText(e), variant: "destructive" });
    },
  });

  const totalVotes = counts.up + counts.down;
  const primary = user?.preferredScript === "cyrillic" && word.cyrillicPamiri ? word.cyrillicPamiri : word.latinPamiri;
  const secondary = primary === word.latinPamiri ? word.cyrillicPamiri : word.latinPamiri;

  if (status === "removed") {
    return (
      <p className="text-center text-xs text-muted-foreground py-3">
        «{cap(word.latinPamiri)}» {tr("— сообщество решило убрать это слово.", ": the community decided to remove this word.")}
      </p>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-card/60 px-4 pt-3.5 pb-2 space-y-2" data-testid={`word-post-${word.id}`}>
      {/* The word and its meaning */}
      <button className="w-full text-left" onClick={() => setShowDetails((v) => !v)} aria-expanded={showDetails}>
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-2xl font-black word-text truncate">{cap(primary)}</p>
          <span
            className={`shrink-0 text-xs font-bold rounded-full px-2 py-0.5 ${status === "approved" ? "text-success bg-success/10" : "text-primary bg-primary/10"}`}
            title={status === "approved" ? tr("В словаре", "In the dictionary") : tr("На проверке", "In review")}
            data-testid="word-status"
          >
            {word.settled ? tr("🏁 все согласны", "🏁 everyone agrees") : status === "approved" ? tr("✓ в словаре", "✓ in the dictionary") : tr("🕐 проверяем", "🕐 checking")}
          </span>
        </div>
        <p className="text-base">{cap(isEnglish() ? word.english : word.russian)} <span className="text-muted-foreground">· {isEnglish() ? word.russian : word.english}</span>{word.tajik && <span className="text-muted-foreground" data-testid="word-tajik"> · {word.tajik}</span>}</p>
        {(word.dictionaryForm || word.alsoForms.length > 0 || word.awaitingModerator) && (
          <p className="text-sm text-muted-foreground mt-0.5" data-testid="word-forms">
            {word.dictionaryForm && <>{tr("В словаре", "In the dictionary")}: <b className="text-foreground">{cap(word.dictionaryForm)}</b> </>}
            {word.alsoForms.length > 0 && <>{tr("Также говорят", "Also said")}: <b className="text-foreground">{word.alsoForms.map(cap).join(", ")}</b> </>}
            {word.awaitingModerator && <span className="text-primary">· {tr("ждёт решения модератора", "waiting for a moderator")}</span>}
          </p>
        )}
        {word.dictCheck && <DictLine check={word.dictCheck} />}
      </button>

      {showDetails && (
        <div className="text-sm text-muted-foreground space-y-0.5">
          {secondary && <p>{cap(secondary)}</p>}
          <p>{getCategoryName(word.category, lang)}</p>
          <p className="flex items-center gap-1.5">
            {word.author?.name ?? tr("Словарь Deve", "Deve dictionary")} {word.author?.native && <NativeBadge />}
            · {timeAgo(word.editedAt ?? word.createdAt)}{word.editedAt ? tr(" · исправлено", " · edited") : ""}
          </p>
          {status === "pending" && <p>{totalVotes} {tr("из", "of")} {required} {tr("голосов", "votes")}</p>}
        </div>
      )}

      {status === "pending" && (
        <div className="h-2 rounded-full bg-muted overflow-hidden flex">
          <div className="h-full bg-success" style={{ width: `${Math.min(100, (counts.up / required) * 100)}%` }} />
          <div className="h-full bg-destructive" style={{ width: `${Math.min(100 - Math.min(100, (counts.up / required) * 100), (counts.down / required) * 100)}%` }} />
        </div>
      )}

      {/* Two big answers with words on them, then the smaller extras (10 Dec 2026) */}
      {isAuthor ? (
        <p className="text-sm text-muted-foreground py-1">{tr("✍️ Это ваше слово — его проверяют другие.", "✍️ This is your word: others are checking it.")}</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            data-testid="vote-up"
            disabled={vote.isPending}
            onClick={() => vote.mutate({ voteType: "up" })}
            aria-pressed={myVote === "up"}
            className={`h-12 rounded-xl border-2 flex items-center justify-center gap-2 text-base font-extrabold transition-colors disabled:opacity-50 ${
              myVote === "up" ? "bg-success text-white border-success" : "border-success/40 text-success hover:bg-success/10"
            }`}
          >
            <ThumbsUp size={20} /> {status === "pending" ? tr("Верно", "Right") : tr("Нравится", "Like")}{counts.up ? <span className="font-bold opacity-80">· {counts.up}</span> : null}
          </button>
          <button
            data-testid="vote-down"
            disabled={vote.isPending}
            onClick={() => setOpen(open === "why" ? null : "why")}
            aria-pressed={myVote === "down" || open === "why"}
            className={`h-12 rounded-xl border-2 flex items-center justify-center gap-2 text-base font-extrabold transition-colors disabled:opacity-50 ${
              myVote === "down" || open === "why" ? "bg-destructive text-white border-destructive" : "border-destructive/40 text-destructive hover:bg-destructive/10"
            }`}
          >
            <ThumbsDown size={20} /> {status === "pending" ? tr("Неверно", "Wrong") : tr("Ошибка", "Mistake")}{counts.down ? <span className="font-bold opacity-80">· {counts.down}</span> : null}
          </button>
        </div>
      )}
      <div className="flex items-center flex-wrap -mx-1">
        <ActionButton testId="open-comments" active={open === "comments"} activeClass="text-primary" onClick={() => setOpen(open === "comments" ? null : "comments")} title={tr("Обсудить", "Discuss")}>
          <MessageCircle size={18} /> {tr("Обсудить", "Discuss")}{word.comments ? ` · ${word.comments}` : ""}
        </ActionButton>
        <ActionButton testId="open-fix" active={open === "fix"} activeClass="text-primary" onClick={() => setOpen(open === "fix" ? null : "fix")} title={tr("Исправить", "Correct")}>
          <Edit3 size={18} /> {tr("Исправить", "Correct")}{word.corrections ? ` · ${word.corrections}` : ""}
        </ActionButton>
        {status === "approved" && (
          <ActionButton testId="open-forms" active={open === "forms"} activeClass="text-primary" onClick={() => setOpen(open === "forms" ? null : "forms")} title={tr("Как пишете вы?", "How do you write it?")}>
            <PenLine size={18} /> {tr("Как пишете вы?", "Your spelling?")}
          </ActionButton>
        )}
        {word.hasHistory && (
          <ActionButton testId="open-history" active={open === "history"} activeClass="text-primary" onClick={() => setOpen(open === "history" ? null : "history")} title={tr("История слова", "Word history")}>
            <History size={18} /> {tr("История", "History")}
          </ActionButton>
        )}
      </div>

      {open === "why" && (
        <DownReasons
          word={word.latinPamiri}
          pending={vote.isPending}
          onPick={(reason, fix) => vote.mutate({ voteType: "down", reason, fix })}
          onSkip={() => { setOpen(null); toast({ title: tr("Правильно! 🙂 Не знаете — листайте дальше, это не стоит очков.", "Right! 🙂 If you don't know, scroll on, it costs nothing.") }); }}
        />
      )}
      {open === "forms" && <FormsPoll wordId={word.id} />}
      {open === "comments" && <Comments wordId={word.id} />}
      {open === "fix" && <Corrections word={word} />}
      {open === "history" && <Versions wordId={word.id} />}
    </div>
  );
}

const SOURCE_NAMES: Record<string, string> = {
  karamshoev: "словаре Карамшоева", zarubin: "словаре Зарубина", editors: "словаре pamiri.online", starting_list: "стартовом списке Deve",
};
const SOURCE_NAMES_EN: Record<string, string> = {
  karamshoev: "Karamshoev's dictionary", zarubin: "Zarubin's dictionary", editors: "the pamiri.online dictionary", starting_list: "the Deve starting list",
};
const HEAD_START_NAMES: Record<string, string> = {
  karamshoev: "словарь Карамшоева", zarubin: "словарь Зарубина", editors: "pamiri.online", starting_list: "стартовый список",
};
const HEAD_START_NAMES_EN: Record<string, string> = {
  karamshoev: "Karamshoev's dictionary", zarubin: "Zarubin's dictionary", editors: "pamiri.online", starting_list: "the starting list",
};

/** What the old dictionaries say about this word: a friendly hint, never a verdict */
function DictLine({ check }: { check: DictCheck }) {
  const { status, head, senses, match } = check;
  if (status === "pending" || status === "skipped") return null;
  let text: React.ReactNode;
  if (status === "other_meaning") {
    const s = senses ?? "";
    text = <>📙 {tr("В словарях есть", "The dictionaries have")} <b className="text-foreground">{head}</b>{tr(", но там это", ", but there it means")} «{s.slice(0, 60)}{s.length > 60 ? "…" : ""}»</>;
  } else if (status === "not_found") {
    text = <>🔍 {tr("В старых словарях не нашли. Тут слово за носителями!", "Not found in the old dictionaries. Native speakers decide this one!")}</>;
  } else {
    text = (
      <>
        📗 {tr("Есть в", "Found in")} {(isEnglish() ? SOURCE_NAMES_EN : SOURCE_NAMES)[status]}
        {head && match && match !== "exact" ? <> ({tr("там пишут", "written there as")} <b className="text-foreground">{head}</b>)</> : null}
        {" · "}<span className="text-success">+{check.points} {tr("к «верно»", "toward right")}</span>
      </>
    );
  }
  return <p className="text-xs text-muted-foreground mt-0.5" data-testid="word-dict-check" data-status={status}>{text}</p>;
}

/** 👎 asks what is wrong, so the author and the dictionary learn from it */
function DownReasons({ word, pending, onPick, onSkip }: {
  word: string; pending: boolean; onPick: (reason: DownReason, fix?: string) => void; onSkip: () => void;
}) {
  const [spelling, setSpelling] = useState(false);
  const [fix, setFix] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const pick = (reason: DownReason) => { if (!pending) onPick(reason); };
  const chip = "rounded-xl border-2 border-border px-3 h-11 text-sm font-semibold text-left hover:bg-muted transition-colors disabled:opacity-50";
  return (
    <div className="rounded-xl bg-muted/50 px-3 py-2.5 space-y-2" data-testid="down-reasons">
      <p className="text-base font-bold">{tr("Что не так? 🤔", "What's wrong? 🤔")}</p>
      <div className="grid grid-cols-2 gap-1.5">
        <button className={chip} disabled={pending} onClick={() => pick("not_shugni")} data-testid="reason-not_shugni">{tr("🚫 Нет такого слова", "🚫 No such word")}</button>
        <button className={chip} disabled={pending} onClick={() => pick("meaning")} data-testid="reason-meaning">{tr("🔀 Другое значение", "🔀 Different meaning")}</button>
        <button className={chip} disabled={pending} onClick={() => { setSpelling(true); setFix(word); setTimeout(() => ref.current?.focus(), 0); }} data-testid="reason-spelling">{tr("✏️ Пишется иначе", "✏️ Spelled differently")}</button>
        <button className={chip} disabled={pending} onClick={() => pick("other")} data-testid="reason-other">{tr("🤷 Другое", "🤷 Other")}</button>
        <button className={`${chip} text-muted-foreground`} onClick={onSkip} data-testid="reason-skip">{tr("🙂 Не знаю", "🙂 I don't know")}</button>
      </div>
      {spelling && (
        <form className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); if (fix.trim()) onPick("spelling", fix.trim()); }}>
          <p className="text-xs text-muted-foreground">{tr("Как пишете вы? Ваш вариант уйдёт на голосование, а слово не потеряется.", "How do you write it? Your version goes to a vote, and the word won't get lost.")}</p>
          <div className="flex gap-2">
            <Input ref={ref} value={fix} onChange={(e) => setFix(e.target.value)} maxLength={60} className="h-12 text-lg word-text" data-testid="input-spelling-fix" />
            <Button type="submit" className="h-12 shrink-0" disabled={pending || !fix.trim()} data-testid="button-send-spelling">{tr("Отправить", "Send")}</Button>
          </div>
          <PamiriKeyboard script="latin" onKeyPress={(c) => insertAtCursor(ref.current, fix, c, setFix)} />
        </form>
      )}
    </div>
  );
}

interface FormChoice {
  id: string; latinPamiri: string; cyrillicPamiri: string; picks: number; headStart: number; headStartFrom: string | null;
  share: number; main: boolean; settled: boolean; region: string | null; mine: boolean;
}
interface FormPollData {
  forms: FormChoice[]; pickers: number; settled: { id: string; at: string } | null; canPick: boolean;
  rule: { share: number; minPickers: number; days: number };
}

/** tr("Как пишете вы?", "How do you write it?"): speakers pick the spelling; the favourite is shown first and settles over time */
function FormsPoll({ wordId }: { wordId: number }) {
  const { user } = useUser();
  const { toast } = useToast();
  const key = [`/api/words/${wordId}/forms`];
  const { data } = useQuery<FormPollData>({ queryKey: key });
  const pick = useMutation({
    mutationFn: async (versionId: string) => (await apiRequest("POST", `/api/words/${wordId}/forms/pick`, { versionId })).json(),
    onSuccess: (d) => {
      queryClient.setQueryData(key, d);
      queryClient.invalidateQueries({ queryKey: ["/api/words"] });
      toast({ title: d.xpEarned ? tr(`✍️ +${d.xpEarned} XP — ваш голос за написание учтён!`, `✍️ +${d.xpEarned} XP, your spelling vote counted!`) : tr("✍️ Выбор обновлён", "✍️ Choice updated") });
    },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });
  if (!data) return <Skeleton className="h-16 w-full" />;
  const left = Math.max(0, data.rule.minPickers - data.pickers);
  return (
    <div className="rounded-xl bg-muted/50 px-3 py-2.5 space-y-2" data-testid="forms-poll">
      <p className="text-xs font-medium">{tr("✍️ Как пишете вы?", "✍️ How do you write it?")}</p>
      {data.forms.length < 2 && <p className="text-xs text-muted-foreground">{tr("Пока одно написание. Пишете иначе? Нажмите ✏️ и предложите своё.", "Only one spelling so far. Write it differently? Tap ✏️ and suggest yours.")}</p>}
      <div className="space-y-1.5">
        {data.forms.map((f) => (
          <button
            key={f.id}
            disabled={!user || !data.canPick || pick.isPending}
            onClick={() => pick.mutate(f.id)}
            className={`relative w-full overflow-hidden rounded-lg border px-3 py-2 text-left text-sm disabled:cursor-default ${f.mine ? "border-primary" : "border-border"}`}
            data-testid={`form-choice-${f.latinPamiri}`}
          >
            <span className="absolute inset-y-0 left-0 bg-primary/10" style={{ width: `${Math.round(f.share * 100)}%` }} />
            <span className="relative flex items-center justify-between gap-2">
              <span className="font-semibold word-text">
                {f.mine && "✓ "}{cap(f.latinPamiri)}
                {f.settled && <span className="ml-1.5 text-xs font-normal text-success" data-testid="form-settled">{tr("🏁 принято", "🏁 agreed")}</span>}
              </span>
              <span className="text-xs text-muted-foreground shrink-0">{f.picks} 🙋</span>
            </span>
            {(f.headStart > 0 || f.region) && (
              <span className="relative block text-xs text-muted-foreground">
                {f.headStart > 0 && f.headStartFrom && <>📗 +{f.headStart} {tr("за", "for")} {(isEnglish() ? HEAD_START_NAMES_EN : HEAD_START_NAMES)[f.headStartFrom] ?? tr("словарь", "dictionary")} </>}
                {f.region && <>· {tr("также говорят", "also said in")}: {f.region}</>}
              </span>
            )}
          </button>
        ))}
      </div>
      {!user ? (
        <p className="text-xs text-muted-foreground">{tr("Войдите, чтобы выбрать.", "Log in to choose.")}</p>
      ) : !data.canPick ? (
        <p className="text-xs text-muted-foreground" data-testid="forms-cant-pick">{tr("Выбирают носители и те, кто понимает шугнанский. Отметьте это в профиле 🙂", "Native speakers and those who understand Shugni choose. Mark it in your profile 🙂")}</p>
      ) : data.settled ? (
        <p className="text-xs text-muted-foreground">{tr("🏁 Сообщество договорилось! Передумали? Выбор можно поменять.", "🏁 The community agreed! Changed your mind? You can change your choice.")}</p>
      ) : (
        <p className="text-xs text-muted-foreground">
          {left > 0 ? tr(`Ещё ${left} 🙋, и написание может стать общим 🏁`, `${left} more 🙋 and the spelling can become the shared one 🏁`) : tr(`Если лидер продержится ${data.rule.days} дней, написание станет общим 🏁`, `If the leader holds for ${data.rule.days} days, it becomes the shared spelling 🏁`)}
        </p>
      )}
    </div>
  );
}

interface VouchList {
  enabled: boolean; needed: number; minExperts: number;
  applications: { id: string; username: string; hometown: string; native: boolean; note: string; vouches: number; mine: boolean }[];
}

/** Experts welcome new experts: two vouches and the newcomer is in */
function ExpertVouches() {
  const { toast } = useToast();
  const { data } = useQuery<VouchList>({ queryKey: ["/api/experts/applications"] });
  const vouch = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `/api/experts/applications/${id}/vouch`, {})).json(),
    onSuccess: (d) => {
      queryClient.invalidateQueries({ queryKey: ["/api/experts/applications"] });
      toast({ title: d.accepted ? tr("🎉 Новый эксперт в команде!", "🎉 A new expert on the team!") : tr("🤝 Вы поручились! Ждём ещё одного эксперта.", "🤝 You vouched! Waiting for one more expert.") });
    },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });
  if (!data?.enabled || data.applications.length === 0) return null;
  return (
    <div className="rounded-xl border border-dashed px-3 py-2.5 space-y-2" data-testid="expert-vouches">
      <p className="text-xs font-medium">{tr("🤝 Хотят в эксперты. Знаете человека и его шугнанский? Поручитесь!", "🤝 They want to be experts. Know the person and their Shugni? Vouch for them!")}</p>
      {data.applications.map((a) => (
        <div key={a.id} className="flex items-start justify-between gap-2 text-xs">
          <div className="min-w-0">
            <p><b>{a.username}</b>{a.native && tr(" · носитель", " · native")}{a.hometown && ` · ${a.hometown}`}</p>
            {a.note && <p className="text-muted-foreground break-words">«{a.note}»</p>}
            <p className="text-muted-foreground">{a.vouches} {tr("из", "of")} {data.needed} 🤝</p>
          </div>
          <Button size="sm" variant="outline" className="h-7 shrink-0" disabled={a.mine || vouch.isPending} onClick={() => vouch.mutate(a.id)} data-testid={`button-vouch-${a.username}`}>
            {a.mine ? tr("✓ Вы поручились", "✓ You vouched") : tr("Поручиться 🤝", "Vouch 🤝")}
          </Button>
        </div>
      ))}
    </div>
  );
}

function Meaning({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5 min-w-0">
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{label}</p>
      <p className="font-medium break-words">{cap(value)}</p>
    </div>
  );
}

function ActionButton({ children, active, activeClass, onClick, disabled, title, testId }: {
  children: React.ReactNode; active?: boolean; activeClass: string; onClick: () => void; disabled?: boolean; title: string; testId: string;
}) {
  return (
    <button
      data-testid={testId}
      onClick={onClick}
      disabled={disabled}
      aria-label={title}
      title={title}
      className={`h-11 px-2.5 rounded-lg flex items-center gap-1.5 text-sm font-semibold transition-colors disabled:opacity-40 ${
        active ? activeClass : "text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

// ─── History (every version of the word) ────────────────────────────────────

interface Version {
  id: string; latinPamiri: string; cyrillicPamiri: string; english: string; russian: string; tajik: string;
  origin: "dictionary" | "community" | "moderator"; source: string; status: "main" | "also" | "old" | "proposed" | "declined";
  author: string | null; native: boolean; createdAt: string;
}
const ORIGIN_LABEL: Record<Version["origin"], string> = { dictionary: "Словарь", community: "Сообщество", moderator: "Модератор" };
const ORIGIN_LABEL_EN: Record<Version["origin"], string> = { dictionary: "Dictionary", community: "Community", moderator: "Moderator" };
const STATUS_LABEL_EN: Record<Version["status"], string> = {
  main: "shown now", also: "also right", old: "earlier version", proposed: "waiting for a decision", declined: "dictionary kept",
};
const STATUS_LABEL: Record<Version["status"], string> = {
  main: "показывается сейчас", also: "тоже верно", old: "прежний вариант", proposed: "ждёт решения", declined: "оставлен словарный",
};

function Versions({ wordId }: { wordId: number }) {
  const { user } = useUser();
  const { toast } = useToast();
  const key = ["/api/words", wordId, "versions"];
  const { data } = useQuery<Version[]>({
    queryKey: key,
    queryFn: async () => (await apiRequest("GET", `/api/words/${wordId}/versions`)).json(),
  });
  const makeMain = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `/api/admin/versions/${id}/main`)).json(),
    onSuccess: () => {
      toast({ title: tr("Теперь показывается этот вариант", "This version is shown now") });
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
      queryClient.invalidateQueries({ queryKey: ["/api/words"] });
    },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });
  if (!data) return <Skeleton className="h-16" />;
  return (
    <div className="space-y-1.5" data-testid="versions">
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{tr("История слова", "Word history")}</p>
      {data.map((v) => (
        <div key={v.id} className={`rounded-lg p-2.5 text-xs space-y-0.5 ${v.status === "main" ? "bg-success/10 border border-success/30" : "bg-muted/40"}`}>
          <div className="flex items-center gap-1.5 text-xs">
            <span className="font-bold uppercase">{(isEnglish() ? ORIGIN_LABEL_EN : ORIGIN_LABEL)[v.origin]}</span>
            <span className="text-muted-foreground">· {(isEnglish() ? STATUS_LABEL_EN : STATUS_LABEL)[v.status]} · {timeAgo(v.createdAt)}</span>
          </div>
          <p><b className="text-sm">{cap(v.latinPamiri)}</b>{v.cyrillicPamiri && <span className="text-muted-foreground"> · {v.cyrillicPamiri}</span>} — {v.russian} / {v.english}{v.tajik && ` / ${v.tajik}`}</p>
          {v.source && <p className="text-xs text-muted-foreground flex items-center gap-1">{v.source}{v.native && <NativeBadge />}</p>}
          {user?.role === "moderator" && v.status !== "main" && (
            <button className="text-xs text-primary font-semibold" onClick={() => makeMain.mutate(v.id)} disabled={makeMain.isPending}>
              {tr("Показывать этот вариант", "Show this version")}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// ─── Comments ───────────────────────────────────────────────────────────────

function Comments({ wordId }: { wordId: number }) {
  const { toast } = useToast();
  const [text, setText] = useState("");
  const key = ["/api/words", wordId, "comments"];
  const { data: comments, isLoading } = useQuery<Comment[]>({
    queryKey: key,
    queryFn: async () => (await apiRequest("GET", `/api/words/${wordId}/comments`)).json(),
  });
  const send = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/words/${wordId}/comments`, { body: text.trim() })).json(),
    onSuccess: () => {
      setText("");
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
    },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => (await apiRequest("DELETE", `/api/comments/${id}`)).json(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  return (
    <div className="space-y-2.5 pt-1" data-testid="comments">
      {isLoading ? (
        <Skeleton className="h-8" />
      ) : comments && comments.length > 0 ? (
        comments.map((c) => (
          <div key={c.id} className="text-xs space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="font-semibold">{c.author}</span>
              {c.native && <NativeBadge />}
              {c.moderator && <span className="text-xs font-bold uppercase text-primary">{tr("модератор", "moderator")}</span>}
              <span className="text-muted-foreground">· {timeAgo(c.createdAt)}</span>
              {c.mine && (
                <button className="ml-auto text-muted-foreground hover:text-destructive" aria-label={tr("Удалить", "Delete")} onClick={() => remove.mutate(c.id)}>
                  <Trash2 size={11} />
                </button>
              )}
            </div>
            <p className="whitespace-pre-wrap break-words">{c.body}</p>
          </div>
        ))
      ) : (
        <p className="text-xs text-muted-foreground">{tr("Пока нет комментариев. Как говорят у вас?", "No comments yet. How do people say it where you're from?")}</p>
      )}
      <div className="flex gap-1.5">
        <Input
          value={text}
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && text.trim()) send.mutate(); }}
          placeholder={tr("Написать комментарий", "Write a comment")}
          className="h-11 text-base"
          data-testid="comment-input"
        />
        <Button size="sm" className="h-11 w-11 p-0 shrink-0" disabled={!text.trim() || send.isPending} onClick={() => send.mutate()} aria-label={tr("Отправить", "Send")} data-testid="comment-send">
          <Send size={13} />
        </Button>
      </div>
    </div>
  );
}

// ─── Corrections ────────────────────────────────────────────────────────────

function Corrections({ word }: { word: FeedItem }) {
  const { toast } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [askWhy, setAskWhy] = useState<number | null>(null);
  const key = ["/api/words", word.id, "suggestions"];
  const { data: list } = useQuery<Correction[]>({
    queryKey: key,
    queryFn: async () => (await apiRequest("GET", `/api/words/${word.id}/suggestions`)).json(),
  });
  const vote = useMutation({
    mutationFn: async ({ id, voteType, reason }: { id: number; voteType: "up" | "down"; reason?: string | null }) =>
      (await apiRequest("POST", `/api/suggestions/${id}/vote`, { voteType, reason })).json(),
    onSuccess: (data) => {
      if (data.decision === "approved") toast({ title: tr("Сообщество согласно — слово исправлено!", "The community agrees: the word is corrected!") });
      if (data.xpEarned > 0) toast({ title: tr(`🎯 +${data.xpEarned} XP — сообщество решило так же, как вы`, `🎯 +${data.xpEarned} XP, the community decided the same as you`) });
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: ["/api/me/checking"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/words"] });
      queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
      queryClient.invalidateQueries({ queryKey: ["/api/words"] });
    },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });

  const changed = (a: string | null | undefined, b: string) => a != null && a.trim() !== b.trim();

  return (
    <div className="space-y-2" data-testid="corrections">
      {list && list.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{tr("Предложенные исправления", "Suggested corrections")}</p>
          <p className="text-xs text-muted-foreground">{tr("Словарный вариант не заменяется: модератор покажет оба.", "The dictionary version isn't replaced: a moderator will show both.")}</p>
          {list.map((s) => (
            <div key={s.id} className="bg-muted/40 rounded-lg p-2.5 space-y-1.5 text-xs">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">{s.author}</span>
                {s.native && <NativeBadge />}
              </div>
              <div className="space-y-0.5">
                <Diff label={tr("Слово", "Word")} from={word.latinPamiri} to={s.latinPamiri} show={changed(s.latinPamiri, word.latinPamiri)} />
                <Diff label={tr("Кириллица", "Cyrillic")} from={word.cyrillicPamiri} to={s.cyrillicPamiri} show={changed(s.cyrillicPamiri, word.cyrillicPamiri)} />
                <Diff label={tr("Русский", "Russian")} from={word.russian} to={s.russian} show={changed(s.russian, word.russian)} />
                <Diff label="English" from={word.english} to={s.english} show={changed(s.english, word.english)} />
                <Diff label={tr("Тоҷикӣ", "Tajik")} from={word.tajik} to={s.tajik ?? ""} show={changed(s.tajik, word.tajik)} />
              </div>
              {s.note && <p className="text-xs italic text-muted-foreground">«{s.note}»</p>}
              <div className="flex items-center gap-2">
                <Button
                  size="sm" variant="ghost"
                  className={`h-10 px-3 gap-1.5 text-sm ${s.userVoteType === "up" ? "text-success bg-success/15" : ""}`}
                  disabled={s.mine || vote.isPending}
                  onClick={() => vote.mutate({ id: s.id, voteType: "up" })}
                >
                  <ThumbsUp size={15} /> {tr("Согласен", "Agree")} · {s.upVotes}
                </Button>
                <Button
                  size="sm" variant="ghost"
                  className={`h-10 px-3 gap-1.5 text-sm ${s.userVoteType === "down" ? "text-destructive bg-destructive/15" : ""}`}
                  disabled={s.mine || vote.isPending}
                  onClick={() => (s.userVoteType === "down" ? vote.mutate({ id: s.id, voteType: "down" }) : setAskWhy(askWhy === s.id ? null : s.id))}
                >
                  <ThumbsDown size={15} /> {tr("Нет", "No")} · {s.downVotes}
                </Button>
                {s.mine && <span className="text-xs text-muted-foreground">{tr("ваше исправление", "your correction")}</span>}
              </div>
              {askWhy === s.id && (
                <ReasonPicker
                  mode="vote"
                  busy={vote.isPending}
                  submitLabel="Не согласен"
                  options={["meaning", "not_shugni", "other"]}
                  onCancel={() => setAskWhy(null)}
                  onSubmit={(reason) => { setAskWhy(null); vote.mutate({ id: s.id, voteType: "down", reason }); }}
                />
              )}
            </div>
          ))}
        </div>
      )}
      {showForm ? (
        <CorrectionForm word={word} onClose={() => setShowForm(false)} />
      ) : (
        <Button variant="outline" className="w-full h-12 text-base gap-1.5" onClick={() => setShowForm(true)} data-testid="button-propose-fix">
          <Edit3 size={16} /> {tr("Предложить, как правильно", "Suggest the right way")}
        </Button>
      )}
    </div>
  );
}

function Diff({ label, from, to, show }: { label: string; from: string; to: string; show: boolean }) {
  if (!show) return null;
  return (
    <p>
      <span className="text-muted-foreground">{label}: </span>
      {from ? <span className="line-through text-destructive/80">{from}</span> : <span className="text-muted-foreground">—</span>}
      {" → "}
      <span className="font-semibold text-success">{to || "—"}</span>
    </p>
  );
}

function CorrectionForm({ word, onClose }: { word: FeedItem; onClose: () => void }) {
  const { toast } = useToast();
  const [f, setF] = useState({
    latinPamiri: word.latinPamiri, cyrillicPamiri: word.cyrillicPamiri,
    russian: word.russian, english: word.english, tajik: word.tajik, note: "",
  });
  const [moreFields, setMoreFields] = useState(false);
  const latinRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const hasChanges = (["latinPamiri", "cyrillicPamiri", "russian", "english", "tajik"] as const)
    .some((k) => f[k].trim() !== (word[k] || "").trim());

  const send = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/words/${word.id}/suggest`, {
      latinPamiri: f.latinPamiri.trim(), cyrillicPamiri: f.cyrillicPamiri.trim(),
      russian: f.russian.trim(), english: f.english.trim(), tajik: f.tajik.trim(), note: f.note.trim(),
    })).json(),
    onSuccess: () => {
      toast({ title: tr("Исправление отправлено. Сообщество проголосует за него.", "Correction sent. The community will vote on it.") });
      queryClient.invalidateQueries({ queryKey: ["/api/words", word.id, "suggestions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
      onClose();
    },
    onError: (e) => toast({ title: errorText(e), variant: "destructive" }),
  });

  return (
    <div className="space-y-2 pt-1" data-testid="correction-form">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold">{tr("Как правильно?", "What's right?")}</span>
        <button onClick={onClose} aria-label={tr("Закрыть", "Close")}><X size={14} /></button>
      </div>
      <div className="space-y-2">
        <Input ref={latinRef} value={f.latinPamiri} onChange={set("latinPamiri")} placeholder={tr("Шугнанский", "Shugni")} className="h-12 text-base" data-testid="fix-latin" />
        <PamiriKeyboard onKeyPress={(c) => insertAtCursor(latinRef.current, f.latinPamiri, c, (v) => setF((p) => ({ ...p, latinPamiri: v })))} />
        <Input value={f.russian} onChange={set("russian")} placeholder={tr("Русский", "Russian")} className="h-12 text-base" />
        {moreFields ? (
          <>
            <Input value={f.cyrillicPamiri} onChange={set("cyrillicPamiri")} placeholder={tr("Шугнанский (кириллица)", "Shugni (Cyrillic)")} className="h-12 text-base" />
            <Input value={f.english} onChange={set("english")} placeholder="English" className="h-12 text-base" />
            <Input value={f.tajik} onChange={set("tajik")} placeholder={tr("Тоҷикӣ", "Tajik")} className="h-12 text-base" />
          </>
        ) : (
          <button className="text-xs text-muted-foreground" onClick={() => setMoreFields(true)}>{tr("+ кириллица, English, тоҷикӣ", "+ Cyrillic, English, Tajik")}</button>
        )}
        <Input value={f.note} onChange={set("note")} maxLength={300} placeholder={tr("Почему? Источник (словарь, кишлак…)", "Why? Source (dictionary, village…)")} className="h-12 text-base" />
      </div>
      <Button
        size="sm"
        className="w-full h-12 text-base gap-1.5"
        disabled={!hasChanges || !f.latinPamiri.trim() || !f.russian.trim() || !f.english.trim() || send.isPending}
        onClick={() => send.mutate()}
        data-testid="fix-send"
      >
        <Send size={12} /> {tr("Отправить на голосование", "Send to a vote")}
      </Button>
    </div>
  );
}
