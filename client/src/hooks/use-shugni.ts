import { useQuery } from "@tanstack/react-query";
import { useUser } from "@/contexts/UserContext";
import { shugniFor, type Script } from "@shared/cyrillic";

/** Is automatic Cyrillic switched on (the letter table approved by a native speaker)? */
export function useScriptSettings() {
  const { data } = useQuery<{ autoCyrillic: boolean; tableVersion: number }>({
    queryKey: ["/api/script"],
    staleTime: 5 * 60_000,
  });
  return { autoCyrillic: !!data?.autoCyrillic };
}

/**
 * The learner's script and a function giving each word's Shugni spelling in it.
 * `other(word)` is the spelling in the other script, when there is one to show.
 */
export function useShugni() {
  const { user } = useUser();
  const { autoCyrillic } = useScriptSettings();
  const script: Script = user?.preferredScript === "cyrillic" ? "cyrillic" : "latin";
  type W = { latinPamiri: string; cyrillicPamiri?: string | null };
  const show = (w: W) => shugniFor(w, script, autoCyrillic);
  const other = (w: W) => {
    const shown = show(w);
    const alt = shown === w.latinPamiri ? shugniFor(w, "cyrillic", autoCyrillic) : w.latinPamiri;
    return alt && alt !== shown ? alt : "";
  };
  /** The Cyrillic spelling, typed by a person or (when switched on) automatic; "" if none */
  const cyrillicOf = (w: W) => {
    const c = shugniFor(w, "cyrillic", autoCyrillic);
    return c !== w.latinPamiri ? c : "";
  };
  return { script, autoCyrillic, show, other, cyrillicOf };
}
