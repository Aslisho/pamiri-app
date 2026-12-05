import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ZivLogo } from "@/components/ZivLogo";
import { Barsik } from "@/components/Barsik";

interface Stats { wordCount: number; userCount: number }

const PHRASES = [
  { sgh: "Salōmolek!", ru: "Привет!" },
  { sgh: "Carang tu awōl?", ru: "Как дела?" },
  { sgh: "Tu nōm čāy?", ru: "Как тебя зовут?" },
  { sgh: "Tu fāmēyo?", ru: "Ты знаешь?" },
  { sgh: "Sarām čūd", ru: "Начнём" },
];

/** The Pamirs at dawn, with the trail that every learner climbs */
function Ridge() {
  return (
    <svg viewBox="0 0 400 230" className="w-full h-auto block" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F7C98B" />
          <stop offset="0.55" stopColor="#F4E3C8" />
          <stop offset="1" stopColor="#E9F0EE" />
        </linearGradient>
      </defs>
      <rect width="400" height="230" fill="url(#sky)" />
      <circle cx="300" cy="70" r="26" fill="#F29A2E" opacity="0.9" />
      {/* far range */}
      <path d="M0 150 L50 96 L82 120 L130 62 L168 104 L210 40 L250 96 L292 70 L336 112 L372 84 L400 104 V230 H0 Z" fill="#9DB0C0" />
      <path d="M130 62 L118 76 L128 74 L136 80 L142 70 Z M210 40 L196 58 L206 55 L214 62 L222 52 Z M292 70 L282 82 L292 80 L298 86 L304 78 Z" fill="#FCFDFC" />
      {/* near range */}
      <path d="M0 176 L64 126 L108 150 L170 98 L230 150 L270 124 L330 160 L400 132 V230 H0 Z" fill="#5E7384" />
      <path d="M170 98 L156 112 L168 110 L176 118 L186 108 Z M64 126 L54 136 L64 134 L72 140 Z" fill="#FCFDFC" />
      {/* valley */}
      <path d="M0 200 C80 180 150 196 220 186 C290 176 340 190 400 180 V230 H0 Z" fill="#2E8B57" opacity="0.85" />
      {/* the trail up to the summit flag */}
      <path d="M92 222 C130 206 112 190 150 180 C184 172 160 150 190 138 C212 128 200 116 210 100 C214 84 208 64 210 46" fill="none" stroke="#FCFDFC" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 10" />
      <path d="M210 44 V22" stroke="#1D2B36" strokeWidth="3" strokeLinecap="round" />
      <path d="M210 22 L228 28 L210 34 Z" fill="#D2353F" />
    </svg>
  );
}

export default function LandingPage() {
  const { data: stats } = useQuery<Stats>({
    queryKey: ["/api/stats"],
    queryFn: async () => (await fetch("/api/stats")).json(),
  });

  const [idx, setIdx] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setIdx((i) => (i + 1) % PHRASES.length), 2800);
    return () => clearInterval(id);
  }, []);
  const phrase = PHRASES[idx];

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="max-w-lg w-full mx-auto px-5 pt-5 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-foreground">
          <ZivLogo size={28} />
          <span className="font-display font-extrabold text-lg">deve</span>
        </span>
        <Link href="/login">
          <span className="text-sm font-extrabold text-accent cursor-pointer" data-testid="link-login">Войти</span>
        </Link>
      </header>

      <main className="flex-1 max-w-lg w-full mx-auto px-5 pt-5 pb-8 flex flex-col">
        {/* Hero: the mountain, the guide and a real phrase */}
        <div className="relative rounded-[28px] overflow-hidden border-2 border-border">
          <Ridge />
          <div className="absolute left-3 bottom-2 flex items-end gap-2">
            <Barsik mood="happy" size={86} />
            <div key={idx} className="relative bg-card rounded-2xl border-2 border-border px-3 py-2 mb-10 animate-bounce-in" aria-live="polite">
              <span className="absolute -left-[7px] bottom-3 w-3 h-3 rotate-45 bg-card border-l-2 border-b-2 border-border" aria-hidden="true" />
              <span className="block word-text lang-sh text-lg leading-tight">{phrase.sgh}</span>
              <span className="block text-xs font-semibold text-muted-foreground">{phrase.ru}</span>
            </div>
          </div>
        </div>

        <h1 className="font-display font-extrabold text-[34px] leading-[1.08] mt-7">
          Учите шугнанский. Пишите словарь вместе.
        </h1>
        <p className="mt-3 text-[17px] leading-relaxed text-muted-foreground">
          Уроки по три минуты, слова от носителей языка, переводы на русский, таджикский и английский.
          Каждое новое слово проверяет сообщество.
        </p>

        {stats && (
          <p className="mt-4 text-sm font-bold" data-testid="text-landing-stats">
            В словаре уже <span className="text-foreground">{stats.wordCount.toLocaleString("ru-RU")} слов</span>
            {stats.userCount > 0 && <>, участников: {stats.userCount.toLocaleString("ru-RU")}</>}
          </p>
        )}

        <div className="mt-auto pt-8 space-y-3">
          <Link href="/login">
            <button className="btn-3d btn-apricot w-full h-14 text-base" data-testid="button-start">
              Начать подъём
            </button>
          </Link>
          <Link href="/dictionary">
            <button className="btn-3d btn-snow w-full h-14 text-base" data-testid="button-open-dictionary">
              Открыть словарь
            </button>
          </Link>
          <p className="text-center text-xs text-muted-foreground pt-1">Бесплатно. Без рекламы.</p>
        </div>
      </main>
    </div>
  );
}
