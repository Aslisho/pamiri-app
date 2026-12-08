// Word counter for the owner: totals plus the change since the last check.
// /count in Telegram and the daily backup message both use it. Each answer
// saves a snapshot, so the next one can say "+9 since yesterday 14:10".
// (Owner request, 8 Dec 2026.)

import { storage } from "./storage";

const num = (v: unknown) => Number(v ?? 0) || 0;

export interface WordStats {
  at: string;
  inDictionary: number;
  waiting: number;
  communityAdded: number;
  communityApproved: number;
  correctionsWaiting: number;
  correctionsAccepted: number;
  comments: number;
  users: number;
  natives: number;
}

const LABELS: [keyof Omit<WordStats, "at">, string][] = [
  ["inDictionary", "📖 Words in the dictionary"],
  ["waiting", "⏳ Waiting for votes"],
  ["communityAdded", "✍️ Added by people (all time)"],
  ["communityApproved", "✅ …of them accepted"],
  ["correctionsWaiting", "✏️ Corrections waiting"],
  ["correctionsAccepted", "🔁 Corrections accepted"],
  ["comments", "💬 Comments"],
  ["users", "👥 Users"],
  ["natives", "🗣 Native speakers (said so)"],
];

async function count(sql: string): Promise<number> {
  try {
    return num((await storage.sqlAll(sql))[0]?.c);
  } catch {
    return 0; // table not there yet on an old database
  }
}

export async function currentWordStats(): Promise<WordStats> {
  const [inDictionary, waiting, communityAdded, communityApproved, correctionsWaiting, correctionsAccepted, comments, users, natives] =
    await Promise.all([
      count("SELECT COUNT(*) AS c FROM words WHERE verified = 1 AND source <> 'rejected'"),
      count("SELECT COUNT(*) AS c FROM words WHERE verified = 0 AND source = 'community'"),
      // Accepted community words are still in words; removed ones are gone, so count from the XP log too
      count("SELECT COUNT(*) AS c FROM words WHERE source = 'community'"),
      count("SELECT COUNT(*) AS c FROM words WHERE source = 'community' AND verified = 1"),
      count("SELECT COUNT(*) AS c FROM word_suggestions WHERE status = 'pending'"),
      count("SELECT COUNT(*) AS c FROM word_suggestions WHERE status = 'approved'"),
      count("SELECT COUNT(*) AS c FROM word_comments"),
      count("SELECT COUNT(*) AS c FROM users"),
      count("SELECT COUNT(*) AS c FROM users WHERE speaker_level = 'native'"),
    ]);
  return {
    at: new Date().toISOString(), inDictionary, waiting, communityAdded, communityApproved,
    correctionsWaiting, correctionsAccepted, comments, users, natives,
  };
}

async function loadSnapshot(key: string): Promise<WordStats | null> {
  try {
    const rows = await storage.sqlAll("SELECT value FROM app_settings WHERE key = ?", [key]);
    return rows[0] ? JSON.parse(rows[0].value) : null;
  } catch {
    return null;
  }
}

async function saveSnapshot(key: string, s: WordStats) {
  const value = JSON.stringify(s);
  const n = await storage.sqlRun("UPDATE app_settings SET value = ? WHERE key = ?", [value, key]);
  if (n === 0) await storage.sqlRun("INSERT INTO app_settings (key, value) VALUES (?, ?)", [key, value]);
}

function when(iso: string): string {
  const d = new Date(iso);
  const fmt = new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Dushanbe", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return fmt.format(d);
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `${n}` : "±0");

/**
 * Totals with the change since the previous check of the same kind.
 * kind "count" = the /count command, "backup" = the daily backup message.
 */
export async function wordStatsReport(kind: "count" | "backup"): Promise<{ text: string; short: string }> {
  const key = `word_stats_last_${kind}`;
  const prev = await loadSnapshot(key);
  const now = await currentWordStats();
  await saveSnapshot(key, now);

  const lines = LABELS.map(([k, label]) => {
    const diff = prev ? ` (${signed(now[k] - num(prev[k]))})` : "";
    return `${label}: ${now[k]}${diff}`;
  });
  const head = prev
    ? `📊 Deve words · change since ${when(prev.at)} (Dushanbe time)`
    : "📊 Deve words · first count, the next one will show the change";
  const shortLine = prev
    ? `Words in dictionary: ${now.inDictionary} (${signed(now.inDictionary - num(prev.inDictionary))}), waiting ${now.waiting}, corrections accepted ${signed(now.correctionsAccepted - num(prev.correctionsAccepted))}`
    : `Words in dictionary: ${now.inDictionary}, waiting ${now.waiting}`;
  return { text: [head, "", ...lines].join("\n"), short: shortLine };
}
