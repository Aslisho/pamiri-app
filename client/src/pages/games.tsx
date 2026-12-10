import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiRequest } from "@/lib/queryClient";
import { getCategoryName } from "@shared/schema";
import { CATEGORY_ICON } from "@/lib/climb";
import { HelpTip } from "@/components/HelpTip";

// Игры: the games page (owner, 9 Dec 2026). Pick a chapter of the learning
// path (or all words) and a game. Every game plays with confirmed dictionary
// words; glowing ✨ items are new community words you can help check.

interface Camp { category: string; wordCount: number; unlocked: boolean }

const GAMES = [
  {
    id: "flight", path: "/flight", icon: "🪂", name: "Полёт Барсика", badge: "Новое",
    about: "Барсик летит на параплане сквозь горы. Пролетайте через проход с правильным словом, собирайте абрикосы.",
    bg: "from-indigo-900 via-purple-700 to-orange-400",
  },
  {
    id: "climb", path: "/climb", icon: "🐆", name: "Восхождение Барсика", badge: null,
    about: "Прыгайте по камням со словами и поднимайтесь к вершине. Чем длиннее серия, тем быстрее.",
    bg: "from-slate-800 via-indigo-800 to-amber-500",
  },
] as const;

export default function GamesPage() {
  const params = useParams<{ topic?: string }>();
  const topic = params.topic ? decodeURIComponent(params.topic) : null;
  const { user } = useUser();
  const { lang } = useLanguage();

  const { data: camps } = useQuery<Camp[]>({
    queryKey: ["/api/words/categories", user?.id],
    queryFn: async () => (await apiRequest("GET", `/api/words/categories/${user!.id}`)).json(),
    enabled: !!user,
  });
  const { data: stats } = useQuery<{ bestClimb: number; bestFlight: number; waitingForYou: number }>({
    queryKey: ["/api/patrol/stats", topic],
    queryFn: async () => (await apiRequest("GET", `/api/patrol/stats${topic ? `?topic=${encodeURIComponent(topic)}` : ""}`)).json(),
    enabled: !!user,
  });
  const open = (camps ?? []).filter((c) => c.unlocked && c.wordCount >= 3);
  const flightBest = Number(localStorage.getItem("deve-flight-best") || 0);
  const suffix = topic ? `/${encodeURIComponent(topic)}` : "";

  return (
    <div className="pt-16 pb-24 px-4 max-w-lg mx-auto space-y-4" data-testid="games-page">
      <div className="pt-2">
        <h2 className="text-2xl font-black flex items-center gap-1">
          🎮 Игры
          <HelpTip title="Игры и проверка слов">
            <p>Все игры используют слова, которые уже есть в словаре. Выберите тему — и играйте её словами.</p>
            <p className="mt-1">Светящиеся ✨ предметы — новые слова от сообщества. Если вы хорошо узнаёте знакомые слова, ваш ответ на новое слово станет голосом. Угадывать не нужно: «Не знаю» ничего не стоит.</p>
          </HelpTip>
        </h2>
        <p className="text-base text-muted-foreground">Выберите игру и нажмите «Играть».</p>
      </div>

      {/* Chapter picker */}
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4" data-testid="games-topics">
        <Link href="/games">
          <button className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-bold border ${!topic ? "bg-primary text-primary-foreground border-primary" : "border-border"}`}>
            Все темы
          </button>
        </Link>
        {open.map((c) => (
          <Link key={c.category} href={`/games/${encodeURIComponent(c.category)}`}>
            <button className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-bold border whitespace-nowrap ${topic === c.category ? "bg-primary text-primary-foreground border-primary" : "border-border"}`}>
              {CATEGORY_ICON[c.category] ?? "⛺"} {getCategoryName(c.category, lang)}
            </button>
          </Link>
        ))}
      </div>

      {stats && stats.waitingForYou > 0 && (
        <p className="text-sm rounded-xl bg-amber-400/10 border border-amber-400/30 px-3 py-2">
          ✨ {topic ? "В этой теме" : "В играх"} вас ждут <b>{stats.waitingForYou}</b> новых слов для проверки
        </p>
      )}


      <div className="space-y-3">
        {GAMES.map((g) => (
          <Link key={g.id} href={`${g.path}${suffix}`}>
            <button className="w-full text-left tile overflow-hidden" data-testid={`game-${g.id}`}>
              <div className={`h-24 bg-gradient-to-br ${g.bg} flex items-center justify-between px-5`}>
                <span className="text-5xl drop-shadow" aria-hidden="true">{g.icon}</span>
                {g.badge && <span className="rounded-full bg-amber-300 text-amber-950 text-xs font-black px-2 py-0.5">{g.badge}</span>}
              </div>
              <div className="p-4 space-y-1">
                <p className="text-lg font-black">{g.name}</p>
                <p className="text-sm text-muted-foreground">{g.about}</p>
                <div className="flex items-center justify-between gap-2 pt-2">
                  <span className="text-sm font-semibold text-muted-foreground">
                    {g.id === "flight" ? (flightBest ? `Рекорд: ${flightBest}` : "Ещё не играли") : stats?.bestClimb ? `Рекорд: ${stats.bestClimb}` : "Ещё не играли"}
                  </span>
                  <span className="btn-3d btn-apricot h-11 px-5 flex items-center text-base font-black">▶ Играть</span>
                </div>
              </div>
            </button>
          </Link>
        ))}
      </div>

      <Link href="/ranks">
        <button className="btn-3d btn-snow w-full h-14 flex items-center justify-center gap-2 text-base font-bold" data-testid="games-leaderboard">
          🏆 Таблица лидеров
        </button>
      </Link>
    </div>
  );
}
