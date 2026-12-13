// Latin → Cyrillic letter table for Shugni, and the converter built on it.
//
// DRAFT, waiting for a native speaker's approval (owner's rule: never invent
// Shugni text). Nothing here is a new Shugni word: every word keeps the
// spelling people gave it, only the letters are swapped one by one.
//
// Where the letters come from:
//  - The Cyrillic alphabet is M. Melenchenko's 39 letters, "Стандартизация
//    шугнанского алфавита" in «Шугнанские этюды» (Khorog Institute of
//    Humanities and HSE University, 2025, pp. 32-33; free PDF on pamiri.online).
//  - Deve's Latin letters are those of the pamiri.online dictionary (Karamshoev,
//    Zarubin), written with Deve's own characters (ẋ ʓ ϑ j for x̌ ʒ θ ǰ).
//  - Rows with `check` are letters the sources don't settle (Deve uses a letter
//    Melenchenko's alphabet doesn't have, or the sources disagree). The native
//    speaker decides those.
//
// Melenchenko writes ā and ê with Latin letters inside Cyrillic text. Here they
// are a Cyrillic а / е with the same accent mark (they look identical), so a
// Cyrillic word stays in one alphabet for search and sorting. Δδ, Θθ, Ɣ̌ɣ̌ and
// Ww have no Cyrillic form and are used as Melenchenko writes them.
//
// The moderator switch "Кириллица для всех" (Модерация → Кириллица) turns the
// automatic conversion on once the table is approved. Until then a learner who
// picks Cyrillic sees the Latin spelling, except words where a person typed a
// Cyrillic spelling.

export interface LetterRow {
  /** Deve's Latin letter (lower case, NFC) */
  latin: string;
  /** Cyrillic letter (lower case) */
  cyrillic: string;
  /** Other ways the same Latin letter is typed (dictionary spellings) */
  also?: string[];
  /** What the native speaker should decide, when the sources don't settle it */
  check?: string;
}

/** Bump when a row changes, so an approval is always of a known version */
export const CYRILLIC_TABLE_VERSION = 1;

const MACRON = "̄", CIRCUMFLEX = "̂", RING = "̊", CARON = "̌";

export const LETTER_TABLE: LetterRow[] = [
  { latin: "a", cyrillic: "а" },
  { latin: "ā", cyrillic: "а" + MACRON },
  { latin: "b", cyrillic: "б" },
  { latin: "v", cyrillic: "в" },
  { latin: "w", cyrillic: "w", check: "Меленченко пишет латинскую W w и в кириллице. Другие пишут в̌ или вь. Оставить w?" },
  { latin: "g", cyrillic: "г" },
  { latin: "ɣ", cyrillic: "ғ", also: ["γ"] },
  { latin: "ɣ̌", cyrillic: "ɣ̌", also: ["γ̌"], check: "Меленченко пишет ɣ̌ (гамма с птичкой). Клавиатура Deve сейчас даёт «гь», другие книги — г̌." },
  { latin: "ġ", cyrillic: "ғ", check: "Буквы ġ нет у Меленченко; в Deve она только в слове ġam (печаль). Это ғ?" },
  { latin: "d", cyrillic: "д" },
  { latin: "δ", cyrillic: "δ", check: "Меленченко пишет δ (дельта). Клавиатура Deve сейчас даёт «дъ», подсказка — «дь», другие книги — д̌." },
  { latin: "e", cyrillic: "е", check: "В начале слова писать е или э?" },
  { latin: "ē", cyrillic: "е" + MACRON, check: "Буквы ē нет у Меленченко (в Deve она из словаря Зарубина, например xēẋ). Писать е̄, е или е̂?" },
  { latin: "ê", cyrillic: "е" + CIRCUMFLEX, check: "Меленченко пишет ê; подсказка в Deve говорит «звук э». Писать е̂ или э?" },
  { latin: "ž", cyrillic: "ж" },
  { latin: "z", cyrillic: "з" },
  { latin: "ʓ", cyrillic: "ӡ", also: ["ʒ"] },
  { latin: "i", cyrillic: "и" },
  { latin: "ī", cyrillic: "ӣ" },
  { latin: "y", cyrillic: "й", check: "У Меленченко нет я, ю, ё: «ya» пишется «йа». Так и оставить?" },
  { latin: "k", cyrillic: "к" },
  { latin: "q", cyrillic: "қ" },
  { latin: "l", cyrillic: "л" },
  { latin: "m", cyrillic: "м" },
  { latin: "n", cyrillic: "н" },
  { latin: "o", cyrillic: "о" },
  { latin: "ō", cyrillic: "о" + MACRON, check: "Буквы ō нет у Меленченко (в Deve она из словаря Зарубина, например bōb, salōmolek). Писать о̄, о, у̊ или а̄?" },
  { latin: "p", cyrillic: "п" },
  { latin: "r", cyrillic: "р" },
  { latin: "s", cyrillic: "с" },
  { latin: "t", cyrillic: "т" },
  { latin: "ϑ", cyrillic: "θ", also: ["θ"], check: "Меленченко пишет θ (тета). Клавиатура Deve сейчас даёт «тъ», другие книги — т̌." },
  { latin: "u", cyrillic: "у" },
  { latin: "ū", cyrillic: "ӯ" },
  { latin: "ů", cyrillic: "у" + RING, check: "Меленченко пишет у̊, а ӯ оставляет для долгого ū. Подсказка в Deve сравнивает ů с ӯ." },
  { latin: "f", cyrillic: "ф" },
  { latin: "x", cyrillic: "х" },
  { latin: "ẋ", cyrillic: "х" + CARON, also: ["x̌"], check: "Меленченко пишет х̌. Клавиатура Deve сейчас даёт «хь»." },
  { latin: "h", cyrillic: "ҳ", check: "Буквы h нет у Меленченко (она в таджикских словах, например ched). Писать ҳ или х?" },
  { latin: "c", cyrillic: "ц" },
  { latin: "č", cyrillic: "ч" },
  { latin: "j", cyrillic: "ҷ", also: ["ǰ"] },
  { latin: "š", cyrillic: "ш" },
  // Some older Deve words are typed with two letters for one sound (ched, shīntō, zhēẋtō, zēkhtō)
  { latin: "ch", cyrillic: "ч", check: "Несколько слов в Deve записаны через ch (ched, chīz, chōrik). Читаем как ч?" },
  { latin: "sh", cyrillic: "ш", check: "Слово shīntō записано через sh. Читаем как ш?" },
  { latin: "zh", cyrillic: "ж", check: "Слово zhēẋtō записано через zh. Читаем как ж?" },
  { latin: "kh", cyrillic: "х", check: "Слово zēkhtō записано через kh. Читаем как х?" },
];

const MAP = new Map<string, string>();
for (const row of LETTER_TABLE) {
  MAP.set(row.latin.normalize("NFC"), row.cyrillic);
  for (const a of row.also ?? []) MAP.set(a.normalize("NFC"), row.cyrillic);
}

const COMBINING = /[̀-ͯ]/;

/** Splits text into letters, each with its accent marks */
function letters(text: string): string[] {
  const s = text.normalize("NFD");
  const out: string[] = [];
  for (const ch of s) {
    if (COMBINING.test(ch) && out.length) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out.map((g) => g.normalize("NFC"));
}

const isUpper = (ch: string) => ch !== ch.toLowerCase() && ch === ch.toUpperCase();

export interface Converted {
  text: string;
  /** Latin letters the table has no row for (they are left as they were) */
  unknown: string[];
}

/** Converts Shugni Latin text to Cyrillic, letter by letter, by LETTER_TABLE */
export function toCyrillicDetailed(latin: string | null | undefined): Converted {
  if (!latin) return { text: "", unknown: [] };
  const unknown = new Set<string>();
  let out = "";
  const all = letters(latin);
  for (let i = 0; i < all.length; i++) {
    let g = all[i];
    // Two Latin letters for one sound (ch, sh, zh, kh)
    if (i + 1 < all.length && MAP.has((g + all[i + 1]).toLowerCase())) { g += all[i + 1]; i++; }
    const lower = g.toLowerCase();
    const cyr = MAP.get(lower);
    if (cyr === undefined) {
      // Spaces, punctuation, digits and Cyrillic letters stay as they are
      const base = lower.normalize("NFD").charCodeAt(0);
      // Latin (a-z and extended) or Greek letters the table doesn't know
      if ((base >= 0x61 && base <= 0x7a) || (base >= 0xc0 && base <= 0x2af && base !== 0xd7 && base !== 0xf7) || (base >= 0x370 && base <= 0x3ff) || (base >= 0x1e00 && base <= 0x1eff)) unknown.add(lower);
      out += g;
      continue;
    }
    out += isUpper(g.normalize("NFD")[0]) ? cyr.charAt(0).toUpperCase() + cyr.slice(1) : cyr;
  }
  return { text: out.normalize("NFC"), unknown: Array.from(unknown) };
}

export function toCyrillic(latin: string | null | undefined): string {
  return toCyrillicDetailed(latin).text;
}

export type Script = "latin" | "cyrillic";

/**
 * The Shugni spelling to show a learner:
 *  - Latin script: the Latin spelling.
 *  - Cyrillic: a Cyrillic spelling a person typed, else (once the table is
 *    approved and switched on) the automatic one, else the Latin spelling.
 */
export function shugniFor(
  word: { latinPamiri: string; cyrillicPamiri?: string | null },
  script: string | null | undefined,
  autoCyrillic: boolean,
): string {
  if (script !== "cyrillic") return word.latinPamiri;
  if (word.cyrillicPamiri && word.cyrillicPamiri.trim()) return word.cyrillicPamiri;
  return autoCyrillic ? toCyrillic(word.latinPamiri) : word.latinPamiri;
}
