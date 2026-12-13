import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, Star, X, Clock } from "lucide-react";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiRequest } from "@/lib/queryClient";
import { cap } from "@/lib/utils";
import { BottomSheet } from "@/components/HowItWorks";
import { ADD_PREFILL_KEY, WORDS_SEARCH_KEY } from "@/components/MyWords";
import { CATEGORY_UNLOCKS, getCategoryName } from "@shared/schema";
import { tr, isEnglish } from "@/lib/translations";
import {
  TRUST_ORDER, trustLabel, recentSearches, rememberSearch, clearRecentSearches, looksCyrillic,
  type SearchResult, type WordPageData, type Trust,
} from "@/lib/search";

/**
 * Search-first dictionary (owner, 13 Dec 2026): no long list of every word.
 * A search box, the word of the day and recent searches. Search looks through
 * all words, approved and waiting, and shows the most trusted first.
 */
export default function DictionaryPage() {
  const { user } = useUser();
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const [query, setQuery] = useState("");
  const [q, setQ] = useState(""); // the query after the person stops typing
  const [category, setCategory] = useState<string | null>(null);
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>(() => recentSearches());
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = setTimeout(() => setQ(query.trim()), 250);
    return () => clearTimeout(id);
  }, [query]);

  const searching = q !== "" || category !== null;
  const { data, isFetching, isError, refetch } = useQuery<{ results: SearchResult[]; total: number }>({
    queryKey: ["/api/search", q, category],
    queryFn: async () => {
      const params = new URLSearchParams({ q, limit: "60" });
      if (category) params.set("category", category);
      return (await apiRequest("GET", `/api/search?${params}`)).json();
    },
    enabled: searching,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });

  const { data: wotd } = useQuery<WordPageData | null>({
    queryKey: ["/api/dictionary/word-of-day"],
    queryFn: async () => (await apiRequest("GET", "/api/dictionary/word-of-day")).json(),
    staleTime: 60 * 60_000,
  });

  const results = searching ? data?.results ?? [] : [];
  const noResults = searching && !!data && !isFetching && data.total === 0 && q !== "";

  // Nothing found: tell the moderator which word people are missing (once per search)
  const logged = useRef(new Set<string>());
  useEffect(() => {
    if (!noResults || q.length < 2 || logged.current.has(q)) return;
    const id = setTimeout(() => {
      logged.current.add(q);
      apiRequest("POST", "/api/search/miss", { q }).catch(() => { /* not important */ });
    }, 1200);
    return () => clearTimeout(id);
  }, [noResults, q]);

  const script = user?.preferredScript || "latin";
  const shugni = (w: { latinPamiri: string; cyrillicPamiri: string }) => cap(script === "cyrillic" && w.cyrillicPamiri ? w.cyrillicPamiri : w.latinPamiri);
  const meaning = (w: { russian: string; english: string; tajik: string }) =>
    cap(isEnglish() ? w.english : lang === "tj" && w.tajik ? w.tajik : w.russian);

  const open = (id: number) => {
    if (q) { rememberSearch(q); setRecent(recentSearches()); }
    navigate(`/word/${id}`);
  };
  const isThisRight = (w: SearchResult) => {
    if (!user) return navigate("/login");
    try { sessionStorage.setItem(WORDS_SEARCH_KEY, w.latinPamiri); } catch { /* storage blocked */ }
    navigate("/words");
  };
  const addThisWord = () => {
    if (!user) return navigate("/login");
    rememberSearch(q);
    // Cyrillic: most likely the Russian meaning; Latin: most likely the Shugni word
    try { sessionStorage.setItem(ADD_PREFILL_KEY, JSON.stringify({ ...(looksCyrillic(q) ? { russian: q } : { latinPamiri: q }), fromSearch: "1" })); } catch { /* storage blocked */ }
    navigate("/add");
  };
  const pickRecent = (s: string) => { setCategory(null); setQuery(s); setQ(s); };

  const groups = TRUST_ORDER
    .map((trust) => ({ trust, items: results.filter((r) => r.trust === trust) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className={`${user ? "pt-16 pb-24" : "pt-4 pb-8"} px-4 max-w-lg mx-auto space-y-4`} data-testid="page-dictionary">
      {!user && (
        <div className="bg-muted/50 border border-border rounded-lg px-4 py-3 flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">{tr("Войдите, чтобы голосовать и добавлять слова", "Log in to vote and add words")}</p>
          <Link href="/login">
            <Button size="sm" variant="outline" className="shrink-0 h-9 text-sm">{tr("Войти", "Log in")}</Button>
          </Link>
        </div>
      )}

      <h2 className="pt-2 text-2xl font-black" data-testid="text-dictionary-title">{t("dict.title")}</h2>

      {/* The one main thing on this page: the search box */}
      <form className="relative" role="search" onSubmit={(e) => { e.preventDefault(); setQ(query.trim()); inputRef.current?.blur(); }}>
        <Search size={20} className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={inputRef}
          type="search"
          inputMode="search"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          data-testid="input-search"
          placeholder={tr("Найти слово…", "Find a word…")}
          value={query}
          onChange={(e) => { setQuery(e.target.value); if (category) setCategory(null); }}
          className="w-full h-14 rounded-2xl border-2 border-border bg-card pl-12 pr-12 text-base font-semibold focus:outline-none focus:border-primary"
        />
        {query && (
          <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 h-10 w-10 flex items-center justify-center text-muted-foreground" aria-label={tr("Очистить", "Clear")} onClick={() => { setQuery(""); setQ(""); inputRef.current?.focus(); }} data-testid="button-clear-search">
            <X size={20} />
          </button>
        )}
      </form>

      {!searching && (
        <>
          <p className="-mt-2 text-sm text-muted-foreground px-1">{tr("Пишите на шугнанском, русском, тоҷикӣ или English — можно без особых букв.", "Type in Shugni, Russian, Tajik or English, special letters not needed.")}</p>
          {wotd && (
            <button
              className="tile w-full text-left px-5 py-4 border-l-4 border-l-primary"
              onClick={() => navigate(`/word/${wotd.word.id}`)}
              data-testid="word-of-day"
            >
              <span className="flex items-center gap-1.5 mono-label"><Star size={13} className="text-primary" /> {t("home.wordOfDay")}</span>
              <span className="mt-1.5 flex items-center gap-3">
                {wotd.word.emoji && <span className="text-[34px] leading-none" aria-hidden="true">{wotd.word.emoji}</span>}
                <span className="min-w-0">
                  <span className="block word-text text-2xl lang-sh leading-tight">{shugni(wotd.word)}</span>
                  <span className="block text-base text-muted-foreground">{meaning(wotd.word)}</span>
                </span>
              </span>
            </button>
          )}

          {recent.length > 0 && (
            <div data-testid="recent-searches">
              <div className="flex items-center justify-between">
                <p className="mono-label">{tr("Вы искали", "Recent searches")}</p>
                <button className="text-sm font-bold text-muted-foreground h-9 px-1" onClick={() => { clearRecentSearches(); setRecent([]); }} data-testid="button-clear-recent">
                  {tr("Очистить", "Clear")}
                </button>
              </div>
              <div className="flex flex-wrap gap-2 mt-1">
                {recent.map((s) => (
                  <button key={s} className="h-10 px-3.5 rounded-full border border-border text-base font-semibold flex items-center gap-1.5" onClick={() => pickRecent(s)}>
                    <Clock size={14} className="text-muted-foreground" /> {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Browsing by topic: a small link, the topics open in a sheet */}
          <button className="w-full text-center text-sm font-bold text-primary h-10" onClick={() => setTopicsOpen(true)} data-testid="button-topics">
            {tr("Смотреть слова по темам", "Browse words by topic")} ›
          </button>
        </>
      )}

      <BottomSheet open={topicsOpen} onClose={() => setTopicsOpen(false)} title={tr("Темы", "Topics")} testId="topics-sheet">
        <div className="grid grid-cols-2 gap-2">
          {Object.keys(CATEGORY_UNLOCKS).map((cat) => (
            <button
              key={cat}
              className="h-12 rounded-xl border-2 border-border text-sm font-bold px-2"
              onClick={() => { setQuery(""); setQ(""); setCategory(cat); setTopicsOpen(false); }}
              data-testid={`filter-${cat.replace(/\s+/g, "-").toLowerCase()}`}
            >
              {getCategoryName(cat, lang)}
            </button>
          ))}
        </div>
      </BottomSheet>

      {category && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-base font-bold">{getCategoryName(category, lang)}</p>
          <button className="text-sm font-bold text-muted-foreground h-9 flex items-center gap-1" onClick={() => setCategory(null)}>
            <X size={15} /> {tr("Закрыть тему", "Close topic")}
          </button>
        </div>
      )}

      {searching && (
        isError ? (
          <div className="text-center py-8 space-y-3">
            <p className="text-base text-muted-foreground">{tr("Не получилось найти. Проверьте интернет.", "Couldn't search. Check your connection.")}</p>
            <Button variant="secondary" onClick={() => refetch()}>{tr("Ещё раз", "Try again")}</Button>
          </div>
        ) : !data ? (
          <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}</div>
        ) : noResults ? (
          <div className="text-center py-6 space-y-4" data-testid="search-no-results">
            <p className="text-base text-muted-foreground">{tr(`Слова «${q}» пока нет в Deve.`, `"${q}" isn't in Deve yet.`)}</p>
            <button className="btn-3d btn-apricot w-full h-14 text-base font-display font-black" onClick={addThisWord} data-testid="button-add-this-word">
              ＋ {tr("Добавить это слово", "Add this word")}
            </button>
            <p className="text-sm text-muted-foreground">{tr("Мы запомнили, что его искали, — модератор увидит.", "We noted that people look for it, so the moderator will see.")}</p>
          </div>
        ) : (
          <div className={`space-y-5 transition-opacity ${isFetching ? "opacity-60" : ""}`} data-testid="search-results">
            {groups.map((g) => (
              <ResultGroup key={g.trust} trust={g.trust} items={g.items} shugni={shugni} meaning={meaning} onOpen={open} onCheck={isThisRight} />
            ))}
            {data.total > results.length && (
              <p className="text-sm text-muted-foreground text-center">{tr(`Показаны первые ${results.length} из ${data.total}. Уточните поиск.`, `Showing ${results.length} of ${data.total}. Try a longer word.`)}</p>
            )}
          </div>
        )
      )}
    </div>
  );
}

/** The query matched a meaning in another language than the one shown: show that one too ("mo" → Kūh · mountain) */
function otherMeaning(w: SearchResult): string {
  const shown = isEnglish() ? "english" : document.documentElement.lang === "tg" && w.tajik ? "tajik" : "russian";
  if (w.matchedIn === "shugni" || w.matchedIn === shown) return "";
  return w.matchedIn === "english" ? w.english : w.matchedIn === "tajik" ? w.tajik : w.russian;
}

function ResultGroup({ trust, items, shugni, meaning, onOpen, onCheck }: {
  trust: Trust; items: SearchResult[];
  shugni: (w: SearchResult) => string; meaning: (w: SearchResult) => string;
  onOpen: (id: number) => void; onCheck: (w: SearchResult) => void;
}) {
  const tl = trustLabel(trust);
  return (
    <section data-testid={`results-${trust}`}>
      <p className={`text-sm font-extrabold mb-1.5 ${tl.cls}`}>{tl.icon} {tl.label}</p>
      <div className="space-y-2">
        {items.map((w) => (
          <div key={w.id} className="tile flex items-center gap-3 px-4 py-3" data-testid={`result-${w.id}`}>
            <button className="flex-1 min-w-0 text-left flex items-center gap-3" onClick={() => onOpen(w.id)}>
              {w.emoji && <span className="text-[26px] leading-none shrink-0" aria-hidden="true">{w.emoji}</span>}
              <span className="min-w-0">
                <span className="block word-text text-xl lang-sh leading-tight truncate">{shugni(w)}</span>
                <span className="block text-base text-muted-foreground truncate">
                  {meaning(w)}
                  {w.matchedText && <span className="text-sm"> · {tr("также", "also")} {w.matchedText}</span>}
                  {!w.matchedText && otherMeaning(w) && <span className="text-sm"> · {otherMeaning(w)}</span>}
                </span>
              </span>
            </button>
            {trust === "unchecked" && (
              <button className="btn-3d btn-snow h-10 px-3 text-sm font-bold shrink-0" onClick={() => onCheck(w)} data-testid={`button-check-${w.id}`}>
                {tr("Это верно?", "Is this right?")}
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
