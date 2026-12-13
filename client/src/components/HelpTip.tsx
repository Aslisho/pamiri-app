import type { ReactNode } from "react";
import { HelpCircle } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { tr } from "@/lib/translations";

/**
 * A short explanation for a button or number that isn't obvious.
 * <HelpTip title="Серия">…</HelpTip> shows a small "?"; tap it to read.
 * <Explain title="…" text="…">{anything}</Explain> makes the thing itself tappable.
 * (Owner request, 8 Dec 2026: explain the harder buttons.)
 */
export function HelpTip({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={title ? `${tr("Что это", "What is this")}: ${title}` : tr("Подсказка", "Help")}
          className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-muted-foreground hover:text-foreground align-middle shrink-0 ${className}`}
          onClick={(e) => e.stopPropagation()}
          data-testid="help-tip"
        >
          <HelpCircle size={14} />
        </button>
      </PopoverTrigger>
      <PopoverContent className="z-[80] w-64 p-3 text-xs leading-relaxed rounded-xl" sideOffset={6}>
        {title && <p className="font-semibold text-sm mb-1">{title}</p>}
        <div className="text-muted-foreground">{children}</div>
      </PopoverContent>
    </Popover>
  );
}

export function Explain({ title, text, children, className = "", testId }: {
  title: string; text: ReactNode; children: ReactNode; className?: string; testId?: string;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={className} aria-label={title} data-testid={testId}>
          {children}
        </button>
      </PopoverTrigger>
      <PopoverContent className="z-[80] w-64 p-3 text-xs leading-relaxed rounded-xl" sideOffset={6}>
        <p className="font-semibold text-sm mb-1">{title}</p>
        <div className="text-muted-foreground">{text}</div>
      </PopoverContent>
    </Popover>
  );
}
