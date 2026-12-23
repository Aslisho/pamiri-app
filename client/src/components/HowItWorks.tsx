import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { tr } from "@/lib/translations";

/** A sheet that slides up from the bottom, in the same style as the camp sheet on Learn */
export function BottomSheet({ open, onClose, title, children, testId }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; testId?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] bg-black/55 flex items-end" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-h-[85vh] overflow-y-auto bg-card dark:bg-[#15121d] border-t border-border rounded-t-3xl animate-sheet"
        onClick={(e) => e.stopPropagation()}
        data-testid={testId}
      >
        <div className="max-w-lg mx-auto p-5 pb-8">
          <div className="w-10 h-1.5 rounded-full bg-border mx-auto mb-3" />
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-display font-black text-xl">{title}</h2>
            <button type="button" onClick={onClose} className="h-10 w-10 -mr-2 rounded-full flex items-center justify-center text-muted-foreground" aria-label={tr("Закрыть", "Close")} data-testid="sheet-close">
              <X size={22} />
            </button>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

/** How word checking works, in plain words and no numbers like ×½ / ×2 / ×5 (owner, 13 Dec 2026) */
export function HowItWorksSheet({ open, onClose, children }: { open: boolean; onClose: () => void; children?: ReactNode }) {
  const steps: [string, string, string][] = [
    ["✍️", "Люди добавляют шугнанские слова.", "People add Shugni words."],
    ["👍", "Вы смотрите слово и жмёте «Верно» или «Неверно». Не знаете — просто пропустите.", "You look at a word and press \"Right\" or \"Wrong\". Don't know it? Just skip it."],
    ["📖", "Когда хватает голосов «Верно», слово попадает в словарь и в уроки.", "When enough people say \"Right\", the word goes into the dictionary and the lessons."],
    ["🏔", "Голос тех, кто хорошо знает язык, весит больше. Эксперты 🏅 решают сразу.", "People who know the language well count for more. Experts 🏅 decide at once."],
    ["⭐", "Ответили так же, как решили все, — получаете очки.", "Answer the way everyone decided and you get points."],
    ["🤝", "Если люди говорят иначе, чем в книжном словаре, сохраняются оба варианта.", "If people say it differently from the book dictionary, both versions are kept."],
  ];
  return (
    <BottomSheet open={open} onClose={onClose} title={tr("Как это работает", "How it works")} testId="how-it-works">
      <ol className="space-y-3">
        {steps.map(([icon, ru, en]) => (
          <li key={icon} className="flex items-start gap-3 text-base leading-snug">
            <span className="text-2xl leading-none w-8 shrink-0 text-center" aria-hidden="true">{icon}</span>
            <span>{tr(ru, en)}</span>
          </li>
        ))}
      </ol>
      {children && <div className="mt-5">{children}</div>}
    </BottomSheet>
  );
}
