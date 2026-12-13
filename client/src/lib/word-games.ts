import { useMemo, useState } from "react";
import { netFetch } from "@/lib/net";
import { useQuery } from "@tanstack/react-query";
import type { Word } from "@shared/schema";
import { savedLang } from "@/lib/translations";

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

/** First meaning only, in the reader's language (Tajik or English when chosen and present) */
export function meaningOf(w: Word, lang: string) {
  const main = lang === "tj" && w.tajik ? w.tajik : lang === "en" && w.english ? w.english : w.russian;
  return main.split(/[;,]/)[0].trim();
}

/** "1 слово", "3 слова", "7 слов"; "1 word", "7 words" in English */
export function wordsLabel(n: number, lang = "ru") {
  if (lang === "en") return n === 1 ? "word" : "words";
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
      const res = await netFetch("/api/words", { credentials: "include" });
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
      const e = "en:" + meaningOf(w, "en").toLowerCase();
      if (!latin || latin.length > maxLength || /\s/.test(latin) || !m || seen.has(m) || seen.has(e)) return false;
      seen.add(m);
      seen.add(e);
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
    toast({ title: savedLang() === "en" ? "Result copied, send it to your friends" : "Результат скопирован, отправь друзьям" });
  } catch {
    toast({ title: text });
  }
}

export function gameLink(path: string) {
  return `${typeof window !== "undefined" ? window.location.origin : ""}/#${path}`;
}

// Games open only after sign-up. A signed-out visitor is sent to the login
// page, and comes back to the game they wanted once signed in.
const RETURN_KEY = "deve-after-login";
const MODE_KEY = "deve-login-mode";
const GAME_PATHS = ["/games", "/balloons", "/challenge"];

export function goToLoginThenBack(path: string, mode: "register" | "login") {
  try {
    sessionStorage.setItem(RETURN_KEY, GAME_PATHS.includes(path) ? path : "/games");
    sessionStorage.setItem(MODE_KEY, mode);
  } catch { /* storage off: they land on /learn as usual */ }
}

/** Where to go after signing in: the game they came for, else the Learn screen */
export function takeReturnPath() {
  try {
    const p = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return p && GAME_PATHS.includes(p) ? p : "/learn";
  } catch {
    return "/learn";
  }
}

/** Register or log in, as the button they pressed asked; read once */
export function takeLoginMode(): "register" | "login" {
  try {
    const m = sessionStorage.getItem(MODE_KEY);
    sessionStorage.removeItem(MODE_KEY);
    return m === "register" ? "register" : "login";
  } catch {
    return "login";
  }
}
