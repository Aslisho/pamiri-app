import { useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { ArrowLeft, Edit3, ThumbsUp, ThumbsDown, Send, X } from "lucide-react";
import { Link, useLocation, useRoute } from "wouter";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cap } from "@/lib/utils";
import { PamiriKeyboard, insertAtCursor } from "@/components/PamiriKeyboard";
import { WORDS_SEARCH_KEY } from "@/components/MyWords";
import { getCategoryName, type Word, type WordSuggestion } from "@shared/schema";
import { tr } from "@/lib/translations";
import { trustLabel, sourceName, type WordPageData } from "@/lib/search";

/** One word's page (search-first dictionary, 13 Dec 2026): the main spelling,
 *  other spellings, and one line saying where the word comes from */
export default function WordPage() {
  const [, params] = useRoute("/word/:id");
  const id = Number(params?.id);
  const { user } = useUser();
  const { lang } = useLanguage();
  const [, navigate] = useLocation();
  const [suggesting, setSuggesting] = useState(false);

  const { data, isLoading, isError } = useQuery<WordPageData>({
    queryKey: ["/api/dictionary/word", id],
    queryFn: async () => (await apiRequest("GET", `/api/dictionary/word/${id}`)).json(),
    enabled: Number.isInteger(id),
    retry: false,
  });

  const back = () => { if (history.length > 1) history.back(); else navigate("/dictionary"); };

  if (isLoading) {
    return (
      <div className={`${user ? "pt-16" : "pt-4"} pb-24 px-4 max-w-lg mx-auto space-y-3`}>
        <Skeleton className="h-10 w-24 rounded-xl" />
        <Skeleton className="h-48 rounded-2xl" />
      </div>
    );
  }
  if (isError || !data) {
    return (
      <div className={`${user ? "pt-16" : "pt-4"} pb-24 px-4 max-w-lg mx-auto space-y-4 text-center`}>
        <p className="pt-10 text-base text-muted-foreground">{tr("Такого слова нет.", "There's no such word.")}</p>
        <Link href="/dictionary"><Button variant="secondary">{tr("К словарю", "To the dictionary")}</Button></Link>
      </div>
    );
  }

  const { word, trust } = data;
  const tl = trustLabel(trust);
  const showCyr = user?.preferredScript === "cyrillic" && !!word.cyrillicPamiri;
  const main = showCyr ? word.cyrillicPamiri : word.latinPamiri;
  const others = Array.from(new Set([
    ...(showCyr ? [word.latinPamiri] : word.cyrillicPamiri ? [word.cyrillicPamiri] : []),
    ...data.also,
    ...(data.dictionarySpelling ? [data.dictionarySpelling] : []),
  ].filter((s) => s && s !== main)));
  const sourcesLine = data.sources.length
    ? `${tr("Источники", "Sources")}: ${data.sources.map(sourceName).join(" · ")}`
    : word.source === "community" ? tr("Добавлено участниками Deve", "Added by Deve members")
    : tr("Из стартового набора слов Deve", "From Deve's starting words");

  const isThisRight = () => {
    if (!user) return navigate("/login");
    try { sessionStorage.setItem(WORDS_SEARCH_KEY, word.latinPamiri); } catch { /* storage blocked */ }
    navigate("/words");
  };

  return (
    <div className={`${user ? "pt-16" : "pt-4"} pb-24 px-4 max-w-lg mx-auto space-y-4`} data-testid="page-word">
      <button className="pt-2 h-10 flex items-center gap-1.5 text-base font-bold text-muted-foreground" onClick={back} data-testid="button-word-back">
        <ArrowLeft size={20} /> {tr("Назад", "Back")}
      </button>

      <div className="tile p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {word.emoji && <p className="text-[56px] leading-none select-none mb-2" aria-hidden="true">{word.emoji}</p>}
            <h1 className="word-text text-[40px] leading-[1.05] lang-sh break-words" data-testid="text-word-main">{cap(main)}</h1>
          </div>
        </div>
        <p className={`mt-2 text-sm font-bold ${tl.cls}`} data-testid="text-word-trust">{tl.icon} {tl.label}</p>

        <dl className="mt-5 space-y-2">
          {([["RU", word.russian, "lang-ru"], ["TG", word.tajik, "lang-tg"], ["EN", word.english, "lang-en"]] as const)
            .filter(([, v]) => v)
            .map(([code, v, cls]) => (
              <div key={code} className="flex items-baseline gap-3">
                <dt className={`text-xs font-extrabold w-6 shrink-0 ${cls}`}>{code}</dt>
                <dd className="text-lg font-bold">{cap(v)}</dd>
              </div>
            ))}
        </dl>

        {others.length > 0 && (
          <p className="mt-4 text-base" data-testid="text-word-also">
            <span className="text-muted-foreground">{tr("Ещё пишут", "Also written")}: </span>
            <span className="lang-sh font-semibold">{others.join(", ")}</span>
          </p>
        )}
        <p className="mt-3 text-sm text-muted-foreground" data-testid="text-word-sources">
          {sourcesLine} · {getCategoryName(word.category, lang)}
        </p>
      </div>

      {trust === "unchecked" && (
        <button className="btn-3d btn-apricot w-full h-14 text-base font-display font-black" onClick={isThisRight} data-testid="button-is-this-right">
          {tr("Это верно? Проверить", "Is this right? Check it")}
        </button>
      )}

      {/* Corrections: a small link, the form opens below */}
      {user && (
        <div className="space-y-3">
          {!suggesting ? (
            <button className="w-full flex items-center justify-center gap-1.5 text-sm font-bold text-muted-foreground h-10" onClick={() => setSuggesting(true)} data-testid="button-suggest-correction">
              <Edit3 size={14} /> {tr("Нашли ошибку? Предложить исправление", "Spotted a mistake? Suggest a fix")}
            </button>
          ) : (
            <SuggestionForm word={word} userId={user.id} onClose={() => setSuggesting(false)} />
          )}
          <SuggestionsList wordId={word.id} userId={user.id} />
        </div>
      )}
    </div>
  );
}

/* ===== SUGGESTION FORM (moved here from the old dictionary list) ===== */
function SuggestionForm({ word, userId, onClose }: { word: Word; userId: string; onClose: () => void }) {
  const { t } = useLanguage();
  const [latin, setLatin] = useState(word.latinPamiri);
  const latinRef = useRef<HTMLInputElement>(null);
  const [cyrillic, setCyrillic] = useState(word.cyrillicPamiri);
  const [english, setEnglish] = useState(word.english);
  const [russian, setRussian] = useState(word.russian);
  const [tajik, setTajik] = useState(word.tajik || "");
  const [submitted, setSubmitted] = useState(false);

  const submitMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/words/${word.id}/suggest`, {
        userId,
        latinPamiri: latin.trim(),
        cyrillicPamiri: cyrillic.trim(),
        english: english.trim(),
        russian: russian.trim(),
        tajik: tajik.trim(),
      });
      return res.json();
    },
    onSuccess: () => {
      setSubmitted(true);
      queryClient.invalidateQueries({ queryKey: ["/api/words", word.id, "suggestions"] });
      setTimeout(() => onClose(), 1500);
    },
  });

  const hasChanges =
    latin.trim() !== word.latinPamiri ||
    cyrillic.trim() !== word.cyrillicPamiri ||
    english.trim() !== word.english ||
    russian.trim() !== word.russian ||
    tajik.trim() !== (word.tajik || "");

  if (submitted) {
    return (
      <div className="text-center py-2 text-xs text-success font-medium">
        {t("dict.correctionSent")}
      </div>
    );
  }

  return (
    <div className="space-y-2 bg-muted/50 rounded-lg p-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium">{t("dict.yourVariant")}</span>
        <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={onClose}>
          <X size={12} />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Input
          ref={latinRef}
          placeholder={t("dict.latin")}
          value={latin}
          onChange={e => setLatin(e.target.value)}
          className="h-8 text-xs"
        />
        <Input
          placeholder={t("dict.cyrillic")}
          value={cyrillic}
          onChange={e => setCyrillic(e.target.value)}
          className="h-8 text-xs"
        />
        <Input
          placeholder="English"
          value={english}
          onChange={e => setEnglish(e.target.value)}
          className="h-8 text-xs"
        />
        <Input
          placeholder={tr("Русский", "Russian")}
          value={russian}
          onChange={e => setRussian(e.target.value)}
          className="h-8 text-xs"
        />
        <Input
          placeholder={tr("Тоҷикӣ", "Tajik")}
          value={tajik}
          onChange={e => setTajik(e.target.value)}
          className="h-8 text-xs col-span-2"
        />
      </div>
      <PamiriKeyboard onKeyPress={(c) => insertAtCursor(latinRef.current, latin, c, setLatin)} />
      <Button
        size="sm"
        className="w-full h-8 text-xs gap-1"
        disabled={!hasChanges || !latin.trim() || !english.trim() || !russian.trim() || submitMutation.isPending}
        onClick={() => submitMutation.mutate()}
      >
        <Send size={12} /> {t("dict.submit")}
      </Button>
    </div>
  );
}

/* ===== SUGGESTIONS LIST ===== */
type SuggestionWithVote = WordSuggestion & { userVoteType?: string | null };

function SuggestionsList({ wordId, userId }: { wordId: number; userId: string }) {
  const { t } = useLanguage();
  const { data: suggestions } = useQuery<SuggestionWithVote[]>({
    queryKey: ["/api/words", wordId, "suggestions", userId],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/words/${wordId}/suggestions?userId=${userId}`);
      return res.json();
    },
  });

  const voteMutation = useMutation({
    mutationFn: async ({ suggestionId, voteType }: { suggestionId: number; voteType: string }) => {
      const res = await apiRequest("POST", `/api/suggestions/${suggestionId}/vote`, {
        userId,
        voteType,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/words", wordId, "suggestions", userId] });
    },
  });

  if (!suggestions || suggestions.length === 0) return null;

  return (
    <div className="space-y-1.5">
      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
        {t("dict.suggestions")} ({suggestions.length})
      </span>
      {suggestions.map(s => {
        const userVoted = s.userVoteType;
        return (
          <div key={s.id} className="flex items-center gap-2 bg-muted/40 rounded-md p-2">
            <div className="flex-1 min-w-0 text-xs">
              <span className="font-medium">{cap(s.latinPamiri)}</span>
              <span className="text-muted-foreground"> — {cap(s.russian)} / {cap(s.english)}{s.tajik && ` / ${cap(s.tajik)}`}</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Button
                variant="ghost"
                size="sm"
                className={`h-6 w-6 p-0 ${userVoted === "up" ? "text-success bg-success/15" : ""}`}
                onClick={() => voteMutation.mutate({ suggestionId: s.id, voteType: "up" })}
                disabled={s.userId === userId}
              >
                <ThumbsUp size={11} />
              </Button>
              <span className={`text-xs font-bold min-w-[16px] text-center ${
                s.upvotesCount > 0 ? "text-success" : s.upvotesCount < 0 ? "text-destructive" : "text-muted-foreground"
              }`}>
                {s.upvotesCount > 0 ? `+${s.upvotesCount}` : s.upvotesCount}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className={`h-6 w-6 p-0 ${userVoted === "down" ? "text-destructive bg-destructive/15" : ""}`}
                onClick={() => voteMutation.mutate({ suggestionId: s.id, voteType: "down" })}
                disabled={s.userId === userId}
              >
                <ThumbsDown size={11} />
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
