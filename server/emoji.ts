// Emoji pictures for words: the default picked from each word's meaning
// (shared/emoji.ts), plus moderators' changes kept in app_settings.
import type { Express, Request, Response, NextFunction } from "express";
import { storage } from "./storage";
import { defaultEmojiFor, isEmojiOnly } from "@shared/emoji";
import type { Word } from "@shared/schema";

const OVERRIDES_KEY = "word_emoji_overrides";
let cache: Record<string, string> | null = null;

async function overrides(): Promise<Record<string, string>> {
  if (cache) return cache;
  try {
    const rows = await storage.sqlAll("SELECT value FROM app_settings WHERE key = ?", [OVERRIDES_KEY]);
    cache = rows[0] ? JSON.parse(rows[0].value) : {};
  } catch {
    cache = {};
  }
  return cache!;
}

async function saveOverrides(next: Record<string, string>) {
  const value = JSON.stringify(next);
  const n = await storage.sqlRun("UPDATE app_settings SET value = ? WHERE key = ?", [value, OVERRIDES_KEY]);
  if (n === 0) await storage.sqlRun("INSERT INTO app_settings (key, value) VALUES (?, ?)", [OVERRIDES_KEY, value]);
  cache = next;
}

/** A word's emoji: a moderator's choice ("" = none on purpose), else the default */
export async function emojiResolver(): Promise<(w: Pick<Word, "id" | "english">) => string> {
  const o = await overrides();
  return (w) => (Object.prototype.hasOwnProperty.call(o, String(w.id)) ? o[String(w.id)] : defaultEmojiFor(w.english));
}

export async function withEmoji<T extends Pick<Word, "id" | "english">>(words: T[]): Promise<(T & { emoji: string })[]> {
  const emojiOf = await emojiResolver();
  return words.map((w) => ({ ...w, emoji: emojiOf(w) }));
}

export function registerEmojiRoutes(app: Express, { requireModerator }: { requireModerator: (req: Request, res: Response, next: NextFunction) => unknown }) {
  // Moderator: set a word's emoji, remove it ("" = no picture), or go back to the default (null)
  app.put("/api/words/:id/emoji", requireModerator, async (req, res) => {
    const id = Number(req.params.id);
    const word = Number.isInteger(id) ? await storage.getWordById(id) : undefined;
    if (!word) return res.status(404).json({ error: "Слово не найдено" });
    const raw = req.body?.emoji;
    const next = { ...(await overrides()) };
    if (raw === null) {
      delete next[String(id)];
    } else if (typeof raw === "string" && (raw.trim() === "" || isEmojiOnly(raw))) {
      next[String(id)] = raw.trim();
    } else {
      return res.status(400).json({ error: "Только эмодзи, например 🍞" });
    }
    await saveOverrides(next);
    const emojiOf = await emojiResolver();
    return res.json({ id, emoji: emojiOf(word), isDefault: raw === null });
  });
}
