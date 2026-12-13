// Automatic Tajik meanings for new words (asked for by the owner on 9 Dec 2026:
// "it would be good if the words get the tajik translation automatically").
//
// When a word has no Tajik meaning, Claude translates its Russian and English
// meaning into Tajik. Only the Tajik field is written, and only while it is
// still empty, so a meaning someone typed or corrected is never replaced.
// Shugni text is never sent for translation and never changed.
//
// Turned on by the Fly secret ANTHROPIC_API_KEY. Without it nothing happens.
// It runs shortly after a word is added, and every 15 minutes for anything missed.

import Anthropic from "@anthropic-ai/sdk";
import { storage } from "./storage";

const MODEL = "claude-opus-5-5";
const SWEEP_EVERY_MS = 15 * 60 * 1000;
const PER_SWEEP = 40;
// Tajik Cyrillic, spaces and simple punctuation only; anything else is not saved
const TAJIK_TEXT = /^[А-Яа-яЁёҒғӢӣҚқӮӯҲҳҶҷ\s;,.!?()'’-]{1,120}$/;

let client: Anthropic | null = null;
let running = false;
let timer: NodeJS.Timeout | null = null;

export function autoTajikEnabled() {
  return !!process.env.ANTHROPIC_API_KEY;
}

function getClient() {
  if (!client) client = new Anthropic();
  return client;
}

const SYSTEM = `You translate word meanings from a Shugni (Pamiri) learning dictionary into Tajik.
You get the word's Russian and English meaning. Reply with only the Tajik meaning in Tajik Cyrillic script (with ғ ӣ қ ӯ ҳ ҷ where needed): no quotes, no explanations, no Latin letters.
Keep it as short as the Russian meaning. If the Russian gives several meanings separated by "/" or ",", give the Tajik for each, separated by "; ".
Write a verb in its infinitive form (for example "хондан"), unless the Russian is a command or a past form.`;

/** Tajik meaning for one word, or null if it could not be made */
export async function translateToTajik(russian: string, english: string): Promise<string | null> {
  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: 2000,
    output_config: { effort: "low" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    messages: [{ role: "user", content: `Russian: ${russian}\nEnglish: ${english}` }],
  });
  if (response.stop_reason !== "end_turn") return null;
  const text = response.content
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("")
    .trim()
    .replace(/^["«]|["»]$/g, "")
    .trim();
  return TAJIK_TEXT.test(text) ? text : null;
}

/** Fill the Tajik meaning of words that have none */
export async function fillTajikNow() {
  if (!autoTajikEnabled() || running) return;
  running = true;
  try {
    const rows = await storage.sqlAll(
      `SELECT id, russian, english FROM words
        WHERE (tajik IS NULL OR TRIM(tajik) = '') AND source <> 'rejected'
          AND TRIM(COALESCE(russian, '')) <> ''
        ORDER BY id DESC LIMIT ${PER_SWEEP}`);
    for (const w of rows) {
      const russian = String(w.russian || "").trim();
      const english = String(w.english || "").trim();
      let tajik: string | null = null;
      try {
        tajik = await translateToTajik(russian, english);
      } catch (e: any) {
        console.error(`[tajik] auto-translation failed for word ${w.id}:`, e?.message || e);
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return;
        continue;
      }
      if (!tajik) {
        console.warn(`[tajik] no usable Tajik for word ${w.id} (${russian})`);
        continue;
      }
      // Only while still empty and the Russian is unchanged
      await storage.sqlRun(
        "UPDATE words SET tajik = ? WHERE id = ? AND (tajik IS NULL OR TRIM(tajik) = '') AND russian = ?",
        [tajik, w.id, w.russian]);
      await storage.sqlRun(
        "UPDATE word_versions SET tajik = ? WHERE word_id = ? AND status = 'main' AND (tajik IS NULL OR TRIM(tajik) = '')",
        [tajik, w.id]);
      console.log(`[tajik] auto: word ${w.id} ${russian} → ${tajik}`);
    }
  } catch (e: any) {
    console.error("[tajik] automatic Tajik sweep failed:", e?.message || e);
  } finally {
    running = false;
  }
}

/** Ask for a fill soon, e.g. right after someone adds a word */
export function requestTajikFill() {
  if (!autoTajikEnabled()) return;
  setTimeout(() => void fillTajikNow(), 2000);
}

export function startAutoTajik() {
  if (!autoTajikEnabled()) {
    console.log("[tajik] automatic Tajik meanings are off (no ANTHROPIC_API_KEY)");
    return;
  }
  if (timer) return;
  requestTajikFill();
  timer = setInterval(() => void fillTajikNow(), SWEEP_EVERY_MS);
  timer.unref?.();
  console.log("[tajik] automatic Tajik meanings are on");
}
