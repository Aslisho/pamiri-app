// Shared bits of the search-first dictionary (dictionary and word pages)
import { tr } from "@/lib/translations";
import type { Word } from "@shared/schema";

export type Trust = "confirmed" | "dictionary" | "community" | "unchecked";
export type SourceName = "karamshoev" | "zarubin" | "editors";
export const TRUST_ORDER: Trust[] = ["confirmed", "dictionary", "community", "unchecked"];

export interface SearchResult {
  id: number;
  latinPamiri: string;
  cyrillicPamiri: string;
  russian: string;
  english: string;
  tajik: string;
  category: string;
  emoji: string;
  verified: boolean;
  trust: Trust;
  sources: SourceName[];
  also: string[];
  matchedIn: "shugni" | "russian" | "english" | "tajik";
  matchedText?: string;
  score: number;
}

export interface WordPageData {
  word: Word & { emoji: string };
  trust: Trust;
  sources: SourceName[];
  also: string[];
  dictionarySpelling: string | null;
}

export function trustLabel(t: Trust): { icon: string; label: string; cls: string } {
  switch (t) {
    case "confirmed": return { icon: "✅", label: tr("Подтверждено", "Confirmed"), cls: "text-success" };
    case "dictionary": return { icon: "📚", label: tr("Есть в словарях", "In dictionaries"), cls: "text-accent" };
    case "community": return { icon: "👥", label: tr("Одобрено сообществом", "Community-approved"), cls: "text-primary" };
    default: return { icon: "⏳", label: tr("Ещё не проверено", "Not checked yet"), cls: "text-muted-foreground" };
  }
}

export function sourceName(s: SourceName): string {
  return s === "karamshoev" ? tr("словарь Карамшоева", "Karamshoev's dictionary")
    : s === "zarubin" ? tr("Зарубин, 1960", "Zarubin, 1960")
    : "pamiri.online";
}

// ─── Recent searches (this phone only) ──────────────────────────────────────

const RECENT_KEY = "deve-recent-searches";

export function recentSearches(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x === "string").slice(0, 8) : [];
  } catch { return []; }
}

export function rememberSearch(q: string) {
  const query = q.trim();
  if (query.length < 2) return;
  try {
    const list = recentSearches().filter((x) => x.toLowerCase() !== query.toLowerCase());
    localStorage.setItem(RECENT_KEY, JSON.stringify([query, ...list].slice(0, 8)));
  } catch { /* storage blocked */ }
}

export function clearRecentSearches() {
  try { localStorage.removeItem(RECENT_KEY); } catch { /* storage blocked */ }
}

/** Cyrillic letters in the query: probably a Russian or Tajik meaning */
export const looksCyrillic = (s: string) => /[а-яёӣӯҳҷқғ]/i.test(s);
