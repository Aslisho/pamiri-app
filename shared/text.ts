// Folding text for search: Shughni Latin uses letters most phone keyboards
// can't type (ā ō ū ů č š ž x̌ γ δ θ ǰ), and Tajik Cyrillic has ӣ ӯ ҳ ҷ қ ғ.
// Folding them to plain letters lets "salomolek" find "Salōmolek" and
// "zord" find "zorδ". Used for search and "similar word" hints only — never
// to decide that two spellings are the same word.

const LETTERS: Record<string, string> = {
  // Greek letters used in Shughni Latin
  "δ": "d", "θ": "t", "γ": "g", "ϑ": "t",
  // Other special Latin letters
  "ʒ": "z", "ǯ": "j", "ə": "e", "ɣ": "g", "ʃ": "s", "ʌ": "a", "ı": "i", "ø": "o", "æ": "a",
  // Tajik / Pamiri Cyrillic
  "ӣ": "и", "ӯ": "у", "ҳ": "х", "ҷ": "ч", "қ": "к", "ғ": "г", "ё": "е", "й": "и",
  // Apostrophes and dashes people type in different ways
  "’": "'", "ʼ": "'", "`": "'", "‘": "'", "–": "-", "—": "-",
};

export function foldText(s: string | null | undefined): string {
  if (!s) return "";
  // Drop combining accents (ō → o, č → c, x̌ → x, ӯ → у)
  const lower = s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/g, "");
  let out = "";
  for (const ch of lower) out += LETTERS[ch] ?? ch;
  return out.normalize("NFC").replace(/\s+/g, " ").trim();
}

/** True when the folded query occurs in any of the folded fields */
export function foldedIncludes(query: string, ...fields: (string | null | undefined)[]): boolean {
  const q = foldText(query);
  if (!q) return true;
  return fields.some((f) => foldText(f).includes(q));
}
