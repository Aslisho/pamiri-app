import { isEnglish } from "@/lib/translations";
// The climb: learning Shugni as an ascent from Khorog to Ismoil Somoni Peak.
// XP is the real currency; altitude is how it feels.

export const BASE_ALTITUDE = 2200; // Khorog
export const PEAK_ALTITUDE = 7495; // Ismoil Somoni Peak
export const SUMMIT_XP = 5000;     // level 17

export function altitudeFromXp(xp: number): number {
  const share = Math.min(1, Math.max(0, xp) / SUMMIT_XP);
  return Math.round(BASE_ALTITUDE + share * (PEAK_ALTITUDE - BASE_ALTITUDE));
}

/** Metres climbed for an XP gain (at least 1 m for any gain) */
export function metresFromXp(xp: number): number {
  if (xp <= 0) return 0;
  return Math.max(1, Math.round((xp / SUMMIT_XP) * (PEAK_ALTITUDE - BASE_ALTITUDE)));
}

export function formatMetres(m: number): string {
  return isEnglish() ? `${m.toLocaleString("en-US")}\u00A0m` : `${m.toLocaleString("ru-RU")}\u00A0м`;
}

/** One picture per topic, used on the trail */
export const CATEGORY_ICON: Record<string, string> = {
  "Greetings and Basics": "👋",
  "Numbers and Quantities": "🔢",
  "Pronouns and Particles": "🫵",
  "Family and Kinship": "👪",
  "The Human Body": "✋",
  "Adjectives and Qualities": "🎨",
  "Verbs and Actions": "🏃",
  "Food and Drink": "🍑",
  "Nature and Landscape": "🏔️",
  "House and Home": "🏠",
  "Time and Seasons": "🌙",
  "Agriculture and Livestock": "🌾",
  "Animals and Birds": "🦅",
  "Household Objects and Tools": "🪓",
  "Clothing and Appearance": "🧦",
  "Social Life and Ceremonies": "🎉",
  "Trade and Money": "💰",
  "Emotions and Mental States": "❤️",
  "Health and Illness": "🩺",
  "Speech and Communication": "💬",
  "Movement and Travel": "🚶",
  "War and Conflict": "🛡️",
  "Descriptive and Abstract": "💭",
};
