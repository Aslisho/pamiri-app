// Emoji pictures for words, used by the emoji steps of a lesson.
//
// Each emoji is chosen from the word's MEANING (its English text), never from
// the Shugni spelling, so a correction to the Shugni word keeps its picture.
// A word without a clear picture (justice, who, uncle...) has none and is
// taught with text only, so nobody learns a misleading picture.
// Moderators can change or remove any word's emoji (server/emoji.ts).

export const DEFAULT_EMOJI: Record<string, string> = {
  // Adjectives and qualities
  "warm; hot": "🥵",
  "cold": "🥶",
  "light; bright": "💡",
  "new": "🆕",
  "old (person); elder": "🧓",
  "true; right": "✅",
  "good; well": "👍",
  "bad": "👎",
  "white": "⬜",
  "black; dark": "⬛",
  "red": "🟥",
  "yellow": "🟨",
  "green": "🟩",
  "beautiful": "✨",
  // Agriculture and livestock
  "livestock; cattle": "🐄🐑",
  "cow; bull; ox": "🐄",
  "ox (for ploughing)": "🐂",
  "horse": "🐎",
  "camel": "🐫",
  "hen; chicken": "🐔",
  "goat": "🐐",
  "wheat": "🌾",
  // Animals and birds
  "wolf": "🐺",
  "fox": "🦊",
  "bear": "🐻",
  "snake": "🐍",
  "partridge": "🐦",
  // Clothing
  "shirt": "👕",
  "stockings; socks": "🧦",
  "high soft boots": "👢",
  // Emotions
  "sadness; grief": "😔",
  "joy; happiness": "😄",
  "fear": "😨",
  "sorrow; worry": "😟",
  "love": "❤️",
  // Family and people
  "mother": "🤱",
  "father": "👨‍👧",
  "grandfather": "👴",
  "grandmother": "👵",
  "brother": "👬",
  "son": "👦",
  "children": "👧👦",
  "child": "👶",
  "people; relatives": "👨‍👩‍👧‍👦",
  "man": "👨",
  "woman": "👩",
  "friend": "🤝",
  "wedding; feast": "💒",
  // Food and drink
  "milk": "🥛",
  "butter": "🧈",
  "millet flatbread": "🫓",
  "walnut-flour soup with bread": "🍲",
  "porridge; gruel": "🥣",
  "bread; food": "🍞",
  "fruit": "🍎",
  "grape": "🍇",
  "cheese": "🧀",
  "melon": "🍈",
  "onion": "🧅",
  "potato": "🥔",
  // Greetings
  "hi! hello!": "👋",
  "okay": "👌",
  // Health
  "sick; ill": "🤒",
  "pain": "🤕",
  "medicine": "💊",
  // House and home
  "house; home": "🏠",
  "village; settlement": "🏘️",
  "door": "🚪",
  "wall": "🧱",
  // Household objects
  "household belongings; luggage": "🧳",
  "knife": "🔪",
  "spit; skewer; rod": "🍢",
  "scissors": "✂️",
  "tie; rope; knot": "🪢",
  "glass; cup": "🍵",
  "pen": "🖊️",
  // Movement
  "road; path": "🛤️",
  "run; running": "🏃",
  // Nature
  "water": "💧",
  "wind": "🌬️",
  "snow": "❄️",
  "fire; flame": "🔥",
  "grass; hay": "🌿",
  "tree": "🌳",
  "forest; grove": "🌲",
  "mountain": "⛰️",
  "river": "🏞️",
  // Numbers
  "one": "1️⃣",
  "two": "2️⃣",
  "three": "3️⃣",
  "four": "4️⃣",
  "five": "5️⃣",
  "six": "6️⃣",
  "seven": "7️⃣",
  "eight": "8️⃣",
  "ten": "🔟",
  "hundred": "💯",
  // Pronouns
  "i": "🙋",
  "you": "🫵",
  // Speech
  "talk; conversation": "💬",
  "name": "📛",
  "book": "📖",
  "letter (written)": "✉️",
  // The human body
  "eye": "👁️",
  "ear": "👂",
  "nose": "👃",
  "mouth": "👄",
  "tongue": "👅",
  "tooth": "🦷",
  "hand": "✋",
  "foot; leg": "🦵",
  "heart": "🫀",
  "blood": "🩸",
  // Time
  "day": "☀️",
  "night": "🌃",
  "month; moon": "🌙",
  "year": "🗓️",
  "in the morning": "🌅",
  "in the evening": "🌆",
  // Trade
  "price; cost": "💰",
  "shop; bazaar": "🏪",
  // Verbs
  "to go; to leave": "🚶",
  "to see; to look": "👀",
  "to eat": "🍽️",
  "to do; to make": "🛠️",
  "to sit; to stay": "🪑",
  "to sleep; to lie down": "😴",
  "to give": "🎁",
  "to say; to speak": "🗣️",
  "to stand; to rise": "🧍",
  "to cook; to boil": "🍳",
  "to dance": "💃",
  "to laugh": "😂",
  "to cry; to weep": "😭",
  "to run": "🏃",
  "to know; to understand": "🧠",
  // War
  "fight; war": "⚔️",
};

const key = (english: string) => (english || "").trim().normalize("NFC").toLowerCase().replace(/\s+/g, " ");

/** The emoji picked for this meaning, or "" when it has none */
export function defaultEmojiFor(english: string): string {
  const k = key(english);
  if (DEFAULT_EMOJI[k]) return DEFAULT_EMOJI[k];
  // A word added later by the community, e.g. "bread" or "mother / mom"
  const first = k.split(/[;/,]/)[0].trim();
  return DEFAULT_EMOJI[first] || "";
}

/** True for a short text that is only emoji (what a moderator may set) */
export function isEmojiOnly(s: string): boolean {
  const t = (s || "").trim();
  if (!t || t.length > 24) return false;
  const all = new RegExp("^(?:\\p{Extended_Pictographic}|\\p{Emoji_Component}|\\uFE0F|\\u200D|\\u20E3)+$", "u");
  const some = new RegExp("\\p{Extended_Pictographic}|\\u20E3", "u");
  return all.test(t) && some.test(t);
}
