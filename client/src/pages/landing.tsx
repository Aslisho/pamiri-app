import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ZivLogo } from "@/components/ZivLogo";
import { Chorkhona } from "@/components/Chorkhona";
import { BookOpen, Users, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

interface Stats {
  wordCount: number;
  userCount: number;
}

const FLOATING_WORDS = [
  { sgh: "Salōmolek!", ru: "Привет!" },
  { sgh: "Wālek!", ru: "Ответ на привет" },
  { sgh: "Carang tu awōl?", ru: "Как дела?" },
  { sgh: "Tu nōm čāy?", ru: "Как тебя зовут?" },
  { sgh: "Wūz", ru: "Я" },
  { sgh: "Tu", ru: "Ты" },
  { sgh: "Jūr", ru: "Ладно" },
  { sgh: "Sarām čūd", ru: "Начнём" },
  { sgh: "Tu fāmēyo?", ru: "Ты знаешь?" },
  { sgh: "Wāth", ru: "Они" },
];

export default function LandingPage() {
  const { data: stats } = useQuery<Stats>({
    queryKey: ["/api/stats"],
    queryFn: async () => {
      const res = await fetch("/api/stats");
      return res.json();
    },
  });

  // A phrasebook card that cycles through real Shugni phrases
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setIdx((i) => (i + 1) % FLOATING_WORDS.length), 2600);
    return () => clearInterval(id);
  }, []);
  const word = FLOATING_WORDS[idx];

  // Small chips that drift only along the top and bottom edges,
  // so they never cover the text or the buttons
  const chips = FLOATING_WORDS.map((w, i) => ({
    w,
    left: 4 + ((i * 41) % 84),
    top: i % 2 === 0 ? 2 + ((i * 7) % 9) : 88 + ((i * 5) % 8),
    delay: (i * 0.9) % 6,
    dur: 7 + (i % 4),
  }));

  return (
    <div className="relative min-h-screen overflow-hidden flex flex-col items-center justify-center px-5 py-10" style={{ background: "#0e0d12", color: "#efeae1" }}>
      {/* Glow */}
      <div className="absolute top-[18%] left-1/2 -translate-x-1/2 w-[520px] h-[520px] rounded-full blur-3xl pointer-events-none" style={{ background: "rgba(240,163,94,0.13)" }} />
      <div className="absolute bottom-0 right-0 w-80 h-80 rounded-full blur-3xl pointer-events-none" style={{ background: "rgba(124,58,237,0.07)" }} />

      {/* Edge chips */}
      <div className="absolute inset-0 pointer-events-none select-none" aria-hidden="true">
        {chips.map((c, i) => (
          <div
            key={i}
            className="absolute rounded-full px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap"
            style={{
              left: `${c.left}%`,
              top: `${c.top}%`,
              color: "rgba(239,234,225,0.55)",
              background: "rgba(23,21,29,0.85)",
              border: "1px solid rgba(240,163,94,0.18)",
              animation: `edgeDrift ${c.dur}s ease-in-out ${c.delay}s infinite`,
            }}
          >
            <span style={{ color: "#f0a35e" }}>{c.w.sgh}</span>
            <span className="opacity-60"> · {c.w.ru}</span>
          </div>
        ))}
      </div>
      <style>{`
        @keyframes edgeDrift {
          0%, 100% { transform: translateY(0); opacity: .75; }
          50% { transform: translateY(-8px); opacity: 1; }
        }
        @keyframes cardSwap {
          0% { opacity: 0; transform: translateY(8px); }
          100% { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      <div className="relative z-10 w-full max-w-sm mx-auto flex flex-col items-center">
        <p className="mono-label mb-6" style={{ color: "#f0a35e" }}>Shugni · Pamiri language</p>

        {/* Logo inside the chorkhona skylight */}
        <div className="relative w-[260px] h-[260px] flex items-center justify-center mb-2">
          <div className="absolute inset-0 flex items-center justify-center">
            <Chorkhona size={260} />
          </div>
          <div
            className="relative w-24 h-24 rounded-[28px] flex items-center justify-center text-white"
            style={{
              background: "linear-gradient(135deg, #f0a35e 0%, #e88a3c 55%, #d9822b 100%)",
              boxShadow: "0 8px 40px rgba(240,163,94,0.45), 0 2px 8px rgba(0,0,0,0.5)",
            }}
          >
            <ZivLogo size={52} />
          </div>
        </div>

        <h1 className="text-6xl font-black tracking-tight leading-none" style={{ fontFamily: "var(--font-display)" }}>Deve</h1>
        <p className="mt-3 text-center text-xl font-extrabold leading-snug" style={{ fontFamily: "var(--font-display)" }}>
          Словарь, который <span style={{ color: "#f0a35e" }}>пишем вместе</span>
        </p>
        <p className="mt-2 text-center text-sm leading-relaxed" style={{ color: "rgba(239,234,225,0.55)" }}>
          Шугнанский ⇄ таджикский, русский, английский. Учитесь в игре и добавляйте свои слова.
        </p>

        {/* Phrasebook card */}
        <div className="w-full mt-6 rounded-xl overflow-hidden" style={{ background: "#17151d", border: "1px solid #2e2a36" }}>
          <div className="px-4 pt-3 pb-1 mono-label" style={{ color: "#8f8794" }}>Фразы на шугнанском</div>
          <div key={idx} style={{ animation: "cardSwap .45s ease-out both" }}>
            <div className="flex items-center gap-4 px-4 py-2.5" style={{ borderTop: "1px solid #2e2a36" }}>
              <span className="mono-label w-6" style={{ color: "#f0a35e" }}>SH</span>
              <span className="text-2xl font-black" style={{ color: "#f0a35e", fontFamily: "var(--font-display)" }}>{word.sgh}</span>
            </div>
            <div className="flex items-center gap-4 px-4 py-2.5" style={{ borderTop: "1px solid #2e2a36" }}>
              <span className="mono-label w-6" style={{ color: "#e0505e" }}>RU</span>
              <span className="text-base font-medium">{word.ru}</span>
            </div>
          </div>
        </div>

        {/* Stats */}
        {stats && (
          <div className="flex gap-3 mt-4 w-full">
            <div className="flex-1 rounded-xl px-4 py-3 flex flex-col items-center" style={{ background: "#17151d", border: "1px solid #2e2a36" }}>
              <div className="flex items-center gap-1.5">
                <BookOpen size={14} style={{ color: "#f0a35e" }} />
                <span className="text-2xl font-black leading-none" style={{ fontFamily: "var(--font-display)" }}>{stats.wordCount.toLocaleString("ru-RU")}</span>
              </div>
              <span className="mono-label mt-1" style={{ color: "#8f8794" }}>слов</span>
            </div>
            <div className="flex-1 rounded-xl px-4 py-3 flex flex-col items-center" style={{ background: "#17151d", border: "1px solid #2e2a36" }}>
              <div className="flex items-center gap-1.5">
                <Users size={14} style={{ color: "#5fd68a" }} />
                <span className="text-2xl font-black leading-none" style={{ fontFamily: "var(--font-display)" }}>{stats.userCount.toLocaleString("ru-RU")}</span>
              </div>
              <span className="mono-label mt-1" style={{ color: "#8f8794" }}>участников</span>
            </div>
          </div>
        )}

        {/* CTA */}
        <div className="flex flex-col gap-3 w-full mt-6">
          <Link href="/login" className="w-full">
            <button
              className="w-full py-4 rounded-2xl font-extrabold text-base flex items-center justify-center gap-2 transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
              style={{
                background: "linear-gradient(135deg, #f0a35e 0%, #e88a3c 55%, #d9822b 100%)",
                color: "#0e0d12",
                boxShadow: "0 6px 28px rgba(240,163,94,0.40), 0 1px 4px rgba(0,0,0,0.4)",
                fontFamily: "var(--font-display)",
              }}
            >
              <Sparkles size={17} />
              Войти / Зарегистрироваться
            </button>
          </Link>
          <Link href="/dictionary" className="w-full">
            <button
              className="w-full py-4 rounded-2xl font-semibold text-base flex items-center justify-center gap-2 transition-all duration-200 active:scale-[0.98]"
              style={{ background: "#17151d", border: "1px solid #2e2a36", color: "#efeae1" }}
            >
              <BookOpen size={17} />
              Открыть словарь
            </button>
          </Link>
        </div>

        <p className="mt-8 mono-label text-center" style={{ color: "rgba(239,234,225,0.3)" }}>
          Шугнанский · один из языков Таджикистана
        </p>
      </div>
    </div>
  );
}
