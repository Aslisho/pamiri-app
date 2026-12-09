import { useState } from "react";
import { Type } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { HelpTip } from "@/components/HelpTip";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useUser } from "@/contexts/UserContext";
import { useScriptSettings } from "@/hooks/use-shugni";
import { errorText } from "@/hooks/use-learning";
import { toCyrillic } from "@shared/cyrillic";

// An example from the app's letter guide (PamiriKeyboard), shown in both scripts
const EXAMPLE = "ẋac";

/** Latin or Cyrillic for Shugni words, changeable any time (users kept asking how) */
export function ScriptSetting() {
  const { user, setUser } = useUser();
  const { autoCyrillic } = useScriptSettings();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (!user) return null;
  const script = user.preferredScript === "cyrillic" ? "cyrillic" : "latin";

  const choose = async (next: "latin" | "cyrillic") => {
    if (next === script || busy) return;
    setBusy(true); setMessage(null);
    try {
      const res = await apiRequest("PUT", "/api/users/preferences", {
        preferredScript: next,
        preferredLanguage: user.preferredLanguage,
      });
      setUser(await res.json());
      // Lessons and word lists are built for one script: fetch them again
      queryClient.invalidateQueries();
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const option = (id: "latin" | "cyrillic", sample: string, label: string) => (
    <button
      type="button"
      disabled={busy}
      onClick={() => choose(id)}
      className={`rounded-xl border px-2 py-2.5 text-center transition-colors ${script === id ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-primary/50"}`}
      aria-pressed={script === id}
      data-testid={`script-setting-${id}`}
    >
      <span className="block text-base font-bold lang-sh">{sample}</span>
      <span className="block text-xs">{label}</span>
    </button>
  );

  return (
    <Card data-testid="script-setting">
      <CardContent className="pt-4 pb-4 space-y-2">
        <p className="text-xs text-muted-foreground flex items-center gap-1">
          <Type size={13} className="text-primary" /> Шугнанские слова писать
          <HelpTip title="Латиница или кириллица">
            Можно поменять в любой момент. Уроки, словарь и слова покажут шугнанский выбранными буквами.
          </HelpTip>
        </p>
        <div className="grid grid-cols-2 gap-2">
          {option("latin", EXAMPLE, "Латиница")}
          {option("cyrillic", autoCyrillic ? toCyrillic(EXAMPLE) : "Абв", "Кириллица")}
        </div>
        {script === "cyrillic" && !autoCyrillic && (
          <p className="text-[11px] text-muted-foreground leading-snug" data-testid="cyrillic-pending">
            Кириллица скоро появится для всех слов: таблицу букв сейчас проверяет носитель языка. Пока слова показаны латиницей, кроме тех, где кириллицу вписали люди.
          </p>
        )}
        {message && <p className="text-xs text-destructive">{message}</p>}
      </CardContent>
    </Card>
  );
}
