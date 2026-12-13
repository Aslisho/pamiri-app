import { Button } from "@/components/ui/button";
import { tr } from "@/lib/translations";

/*
 * Special Shugni letters, always shown together with how each one sounds and an
 * example word (owner request, 8 Dec 2026: "both the letters and the instruction
 * for letters should be visible" when adding or fixing a word).
 * The sounds and examples are the ones the app's letter guide already had; do not
 * add new Shugni examples here unless a native speaker gives them.
 */
export const LATIN_LETTERS = [
  { char: "ā", sound: "ā", example: "āga / agā", meaning: "если / пробужд.", en: "if / awake" },
  { char: "č", sound: "ch · ч", example: "čodar", meaning: "простыня", en: "sheet" },
  { char: "ê", sound: "э", example: "mênat", meaning: "труд", en: "work" },
  { char: "š", sound: "sh · ш", example: "šamol", meaning: "ветер", en: "wind" },
  { char: "ž", sound: "zh · ж", example: "žow", meaning: "корова", en: "cow" },
  { char: "ů", sound: "ū · ӯ", example: "ůn", meaning: "да", en: "yes" },
  { char: "ẋ", sound: "х̌", example: "ẋac", meaning: "вода", en: "water" },
  { char: "ɣ", sound: "ғ", example: "ɣulla", meaning: "большой", en: "big" },
  { char: "ɣ̌", sound: "гь", example: "ɣ̌inik", meaning: "женщина", en: "woman" },
  { char: "δ", sound: "дь", example: "δusten", meaning: "руки", en: "hands" },
  { char: "ϑ", sound: "тh", example: "ϑir", meaning: "пепел", en: "ash" },
  { char: "ʓ", sound: "зь", example: "ʓulik", meaning: "маленький", en: "small" },
];

const CYRILLIC_SPECIAL = [
  ["ғ", "гь", "дъ", "ӣ", "қ"],
  ["тъ", "ҳ", "хь", "ч̣"],
];

/** Puts `char` where the cursor is in `el` (or at the end) and returns the new text. */
export function insertAtCursor(
  el: HTMLInputElement | null,
  value: string,
  char: string,
  setValue: (v: string) => void,
) {
  const start = el?.selectionStart ?? value.length;
  const end = el?.selectionEnd ?? value.length;
  const next = value.slice(0, start) + char + value.slice(end);
  setValue(next);
  const caret = start + char.length;
  requestAnimationFrame(() => {
    if (!el) return;
    el.focus();
    el.setSelectionRange(caret, caret);
  });
}

interface PamiriKeyboardProps {
  script?: "latin" | "cyrillic";
  onKeyPress: (char: string) => void;
}

export function PamiriKeyboard({ script = "latin", onKeyPress }: PamiriKeyboardProps) {
  // Keep focus (and the phone keyboard) in the text field when a letter is tapped.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  if (script === "cyrillic") {
    return (
      <div className="bg-muted/60 border border-border rounded-xl p-2 space-y-1.5" data-testid="pamiri-keyboard">
        {CYRILLIC_SPECIAL.map((row, i) => (
          <div key={i} className="flex items-center justify-center gap-1">
            {row.map((char) => (
              <Button
                key={char}
                type="button"
                variant="secondary"
                size="sm"
                className="h-11 min-w-[44px] px-2 text-base font-medium"
                onMouseDown={keepFocus}
                onClick={() => onKeyPress(char)}
                data-testid={`key-${char}`}
              >
                {char}
              </Button>
            ))}
          </div>
        ))}
      </div>
    );
  }

  // Big letter keys with their sound always visible; the example words fold
  // out on request (simplified 10 Dec 2026: the full table made the add form
  // very long, which scared people off).
  return (
    <div className="bg-muted/60 border border-border rounded-2xl p-2.5 space-y-2" data-testid="pamiri-keyboard">
      <p className="text-sm text-muted-foreground px-0.5">{tr("Нет буквы на телефоне? Нажмите её здесь 👇", "Letter not on your phone? Tap it here 👇")}</p>
      <div className="grid grid-cols-4 gap-1.5">
        {LATIN_LETTERS.map(({ char, sound, example }) => (
          <button
            key={char}
            type="button"
            onMouseDown={keepFocus}
            onClick={() => onKeyPress(char)}
            className="flex flex-col items-center justify-center rounded-xl bg-background border border-border h-14 active:scale-95 hover:border-primary/50 transition"
            data-testid={`key-${char}`}
            aria-label={tr(`Вставить ${char}, звук ${sound}, например ${example}`, `Type ${char}, sound ${sound}, for example ${example}`)}
          >
            <span className="text-xl font-bold leading-none">{char}</span>
            <span className="text-xs text-muted-foreground leading-tight mt-0.5 truncate max-w-full px-0.5">{tr("как", "like")} {sound}</span>
          </button>
        ))}
      </div>
      <details className="group">
        <summary className="list-none cursor-pointer text-sm font-semibold text-primary px-0.5" data-testid="letter-examples-toggle">
          <span className="group-open:hidden">{tr("Показать примеры слов ▾", "Show example words ▾")}</span>
          <span className="hidden group-open:inline">{tr("Скрыть примеры ▴", "Hide examples ▴")}</span>
        </summary>
        <ul className="grid grid-cols-2 gap-x-3 gap-y-1 pt-2 text-sm">
          {LATIN_LETTERS.map(({ char, example, meaning, en }) => (
            <li key={char} className="truncate"><b>{char}</b> · {example} <span className="text-muted-foreground">— {tr(meaning, en)}</span></li>
          ))}
        </ul>
      </details>
    </div>
  );
}
