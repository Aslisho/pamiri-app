import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from "react";
import { type UILanguage, t, type TranslationKey } from "@/lib/translations";

interface LanguageContextType {
  lang: UILanguage;
  setLang: (lang: UILanguage) => void;
  toggleLang: () => void;
  t: (key: TranslationKey) => string;
}

const LanguageContext = createContext<LanguageContextType>({
  lang: "ru",
  setLang: () => {},
  toggleLang: () => {},
  t: (key) => key,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<UILanguage>(() => {
    // Persist preference in localStorage
    const saved = localStorage.getItem("deve-ui-lang");
    return (saved === "sgh" ? "sgh" : saved === "tj" ? "tj" : "ru") as UILanguage;
  });

  const setLang = useCallback((l: UILanguage) => {
    setLangState(l);
    localStorage.setItem("deve-ui-lang", l);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: UILanguage = prev === "ru" ? "sgh" : prev === "sgh" ? "tj" : "ru";
      localStorage.setItem("deve-ui-lang", next);
      return next;
    });
  }, []);

  // Tell the browser which language the screen is in (ISO codes: Tajik is
  // "tg", Shughni "sgh"), so it does not think the page needs translating.
  useEffect(() => {
    try {
      document.documentElement.lang = lang === "tj" ? "tg" : lang;
    } catch {
      // not in a browser
    }
  }, [lang]);

  const translate = useCallback(
    (key: TranslationKey) => t(key, lang),
    [lang]
  );

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang, t: translate }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
