import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AppIcon } from "@/components/AppIcon";
import { Chorkhona } from "@/components/Chorkhona";
import { Barsik } from "@/components/Barsik";

interface Stats { wordCount: number; userCount: number }

// Real Shugni phrases orbiting the app icon, as in the @aqle_naw poster
const ORBIT = [
  { sgh: "Salōmolek!", ru: "Привет!", x: 4, y: 12 },
  { sgh: "Jūr", ru: "Ладно", x: 58, y: 1 },
  { sgh: "Carang tu awōl?", ru: "Как дела?", x: 64, y: 20 },
  { sgh: "Wālek!", ru: "Ответ на привет", x: 72, y: 58 },
  { sgh: "Tu nōm čāy?", ru: "Как тебя зовут?", x: 40, y: 86 },
  { sgh: "Tu", ru: "Ты", x: 6, y: 64 },
  { sgh: "Wūz", ru: "Я", x: 14, y: 86 },
];

export default function LandingPage() {
  const { data: stats } = useQuery<Stats>({
    queryKey: ["/api/stats"],
    queryFn: async () => (await fetch("/api/stats")).json(),
  });

  // One phrase at a time lights up and shows its translation
  const [lit, setLit] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setLit((i) => (i + 1) % ORBIT.length), 2200);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="min-h-screen flex flex-col">
      <header className="max-w-lg w-full mx-auto px-5 pt-5 flex items-center justify-between">
        <span className="flex items-center gap-2">
          <AppIcon size={30} />
          <span className="font-display font-black text-lg">Deve</span>
        </span>
        <Link href="/login">
          <span className="text-sm font-bold text-primary cursor-pointer" data-testid="link-login">Войти</span>
        </Link>
      </header>

      <main className="flex-1 max-w-lg w-full mx-auto px-5 pb-8 flex flex-col">
        {/* Hero: the glowing app icon inside the chorkhona, Shugni phrases in orbit */}
        <div className="relative h-[330px] mt-2" aria-hidden="true">
          <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
            {ORBIT.map((o, i) => (
              <line
                key={i} x1="50" y1="50" x2={o.x + 8} y2={o.y + 5}
                stroke={i === lit ? "rgba(249,115,22,.75)" : "rgba(150,120,220,.2)"}
                strokeWidth="1" vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <Chorkhona size={250} />
          </div>
          <div className="absolute inset-0 flex items-center justify-center">
            <AppIcon size={92} glow />
          </div>
          {ORBIT.map((o, i) => (
            <div
              key={o.sgh}
              className={`absolute rounded-2xl border px-2.5 py-1.5 transition-all duration-500 ${
                i === lit
                  ? "border-primary/70 bg-card shadow-[0_0_24px_rgba(249,115,22,.35)] scale-105"
                  : "border-border bg-card/70 backdrop-blur-sm"
              }`}
              style={{ left: `${o.x}%`, top: `${o.y}%` }}
            >
              <span className={`block word-text text-[13px] leading-tight ${i === lit ? "text-flame" : "text-foreground/85"}`}>{o.sgh}</span>
              {i === lit && <span className="block text-[11px] text-muted-foreground font-medium">{o.ru}</span>}
            </div>
          ))}
          <div className="absolute right-0 bottom-[-8px]">
            <Barsik mood="happy" size={80} />
          </div>
        </div>

        <h1 className="font-display font-black text-[34px] leading-[1.05] mt-4 tracking-tight">
          <span className="block">Ответь бабушке</span>
          <span className="block text-flame glow-text">по-шугнански</span>
        </h1>
        <p className="mt-3 text-[16px] leading-relaxed text-muted-foreground">
          Короткие уроки, слова от носителей языка, переводы на русский, таджикский и английский.
          Вносите слова, учитесь вместе, сохраняйте язык живым.
        </p>

        {stats && (
          <div className="mt-5 flex gap-3" data-testid="text-landing-stats">
            <div className="tile flex-1 px-4 py-3">
              <div className="font-display font-black text-2xl text-flame">{stats.wordCount.toLocaleString("ru-RU")}</div>
              <div className="mono-label mt-0.5">слов в словаре</div>
            </div>
            {stats.userCount >= 10 ? (
              <div className="tile flex-1 px-4 py-3">
                <div className="font-display font-black text-2xl">{stats.userCount.toLocaleString("ru-RU")}</div>
                <div className="mono-label mt-0.5">участников</div>
              </div>
            ) : (
              <div className="tile flex-1 px-4 py-3">
                <div className="font-display font-black text-2xl">4</div>
                <div className="mono-label mt-0.5">языка: sh · ru · tj · en</div>
              </div>
            )}
          </div>
        )}

        {/* Today's word game: open to everyone, no sign-in needed */}
        <Link href="/game">
          <div className="tile mt-4 px-4 py-3 flex items-center gap-3 cursor-pointer border-primary/50 shadow-[0_0_22px_rgba(249,115,22,.18)]" data-testid="link-landing-game">
            <span className="flex gap-1" aria-hidden="true">
              {["game-correct", "game-present", "game-absent"].map((c, i) => (
                <span key={c} className={`w-6 h-6 rounded-md border-2 ${c} flex items-center justify-center word-text text-[13px]`}>{"dev"[i]}</span>
              ))}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display font-black text-[15px]">Угадай слово дня</span>
              <span className="block text-sm text-muted-foreground">Шугнанское слово за 6 попыток</span>
            </span>
            <span className="text-primary font-black text-lg" aria-hidden="true">→</span>
          </div>
        </Link>

        <div className="mt-auto pt-7 space-y-3">
          <Link href="/login">
            <button className="btn-3d btn-apricot w-full h-14 text-base font-display font-black" data-testid="button-start">
              Учить шугнанский
            </button>
          </Link>
          <Link href="/dictionary">
            <button className="btn-3d btn-snow w-full h-14 text-base" data-testid="button-open-dictionary">
              Открыть словарь
            </button>
          </Link>
          <p className="text-center mono-label pt-2">Бесплатно · без рекламы · open source</p>
        </div>
      </main>
    </div>
  );
}
