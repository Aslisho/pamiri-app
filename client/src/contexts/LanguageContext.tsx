import { createContext, useContext, useState, useCallback, useEffect, Fragment, type ReactNode } from "react";
import { setSaved } from "@/lib/storage";
import { type UILanguage, t, type TranslationKey, savedLang, pick, setActiveLang } from "@/lib/translations";

interface LanguageContextType {
  lang: UILanguage;
  setLang: (lang: UILanguage) => void;
  toggleLang: () => void;
  t: (key: TranslationKey) => string;
  /** Inline text: l("Русский", "English") */
  l: (ru: string, en: string) => string;
}

const LanguageContext = createContext<LanguageContextType>({
  lang: "ru",
  setLang: () => {},
  toggleLang: () => {},
  t: (key) => key,
  l: (ru) => ru,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<UILanguage>(() => {
    // Persist preference in localStorage
    return savedLang();
  });
  // Plain helpers (tr) read this, so set it before anything below renders
  setActiveLang(lang);

  const setLang = useCallback((l: UILanguage) => {
    setLangState(l);
    setSaved("deve-ui-lang", l);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: UILanguage = prev === "ru" ? "sgh" : prev === "sgh" ? "tj" : prev === "tj" ? "en" : "ru";
      setSaved("deve-ui-lang", next);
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

  const l = useCallback((ru: string, en: string) => pick(lang, ru, en), [lang]);

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang, t: translate, l }}>
      {/* Switching to or from English redraws every screen, so text written with tr() changes too */}
      <Fragment key={lang === "en" ? "en" : "ru"}>{children}</Fragment>
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
