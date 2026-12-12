import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Word } from "@shared/schema";

/** Shared bits of the word games: the word list, meanings, best scores, sharing. */

export const ROUND_SECONDS = 60;

export function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

/** First meaning only, in the reader's language (Tajik when chosen and present) */
export function meaningOf(w: Word, lang: string) {
  const main = lang === "tj" && w.tajik ? w.tajik : w.russian;
  return main.split(/[;,]/)[0].trim();
}

/** "1 слово", "3 слова", "7 слов" */
export function wordsLabel(n: number) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "слово";
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "слова";
  return "слов";
}

/**
 * Verified words that work in a game: a short single word, and a meaning no
 * other word in the pool has, so only one answer is ever right.
 */
export function useGameWords(maxLength = 12) {
  const query = useQuery<Word[]>({
    queryKey: ["/api/words"],
    queryFn: async () => {
      const res = await fetch("/api/words", { credentials: "include" });
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  const pool = useMemo(() => {
    const seen = new Set<string>();
    return (query.data || []).filter((w) => {
      const latin = (w.latinPamiri || "").trim();
      const m = meaningOf(w, "ru").toLowerCase();
      if (!latin || latin.length > maxLength || /\s/.test(latin) || !m || seen.has(m)) return false;
      seen.add(m);
      return true;
    });
  }, [query.data, maxLength]);
  return { pool, isError: query.isError, refetch: query.refetch };
}

/** Best score kept on this phone */
export function useBest(key: string) {
  const [best, setBest] = useState<number>(() => {
    try { return Number(localStorage.getItem(key) || 0) || 0; } catch { return 0; }
  });
  /** Saves the score if it beats the record; true when it does */
  const record = (score: number) => {
    if (score <= best) return false;
    try { localStorage.setItem(key, String(score)); } catch { /* storage off */ }
    setBest(score);
    return true;
  };
  return { best, record };
}

/** Phone share sheet, or copy to the clipboard where there is none */
export async function shareResult(text: string, toast: (t: { title: string }) => void) {
  try {
    if (navigator.share) {
      await navigator.share({ text });
      return;
    }
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast({ title: "Результат скопирован, отправь друзьям" });
  } catch {
    toast({ title: text });
  }
}

export function gameLink(path: string) {
  return `${typeof window !== "undefined" ? window.location.origin : ""}/#${path}`;
}
