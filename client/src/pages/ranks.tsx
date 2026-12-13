import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Trophy, Flame, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiRequest } from "@/lib/queryClient";
import { tr } from "@/lib/translations";

interface RankedUser {
  id: string;
  displayName: string;
  totalXp: number;
  level: number;
  currentStreak: number;
  rank: number;
}

interface Summary {
  total: number;
  me: RankedUser | null;
  pageSize: number;
}

const PAGE = 50;
// Gold, silver, bronze
const TROPHY_COLORS = ["text-primary", "text-slate-400", "text-amber-700 dark:text-amber-600"];
const TOP3_BORDER = ["border-primary/30 bg-primary/5", "border-slate-400/20 bg-slate-400/5", "border-amber-700/25 bg-amber-700/5"];

function RankRow({ u, isCurrentUser, t }: { u: RankedUser; isCurrentUser: boolean; t: (k: any) => string }) {
  const top = u.rank <= 3 ? u.rank - 1 : -1;
  return (
    <Card
      className={isCurrentUser ? "border-primary/40 bg-primary/5" : top >= 0 ? TOP3_BORDER[top] : ""}
      data-testid={`rank-${u.rank}`}
    >
      <CardContent className="pt-3 pb-3 flex items-center gap-3">
        <div className="w-8 text-center shrink-0">
          {top >= 0 ? (
            <Trophy size={20} className={TROPHY_COLORS[top]} aria-label={`${u.rank}`} />
          ) : (
            <span className="text-sm font-bold text-muted-foreground">{u.rank}</span>
          )}
        </div>

        <div
          className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${
            isCurrentUser || top >= 0 ? "text-white" : "bg-secondary text-secondary-foreground"
          }`}
          style={isCurrentUser || top >= 0 ? {
            background: "linear-gradient(135deg, #fb923c 0%, #f97316 45%, #f59e0b 100%)",
            boxShadow: "0 2px 8px rgba(240,163,94,0.30)",
          } : undefined}
          aria-hidden="true"
        >
          {u.displayName.charAt(0).toUpperCase()}
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold truncate">
            {u.displayName}
            {isCurrentUser && <span className="text-xs text-primary ml-1">{t("ranks.you")}</span>}
          </p>
          <div className="flex items-center gap-2 text-xs text-muted-foreground whitespace-nowrap">
            <span>{t("ranks.level")} {u.level}</span>
            {u.currentStreak > 0 && (
              <span className="flex items-center gap-0.5 text-primary font-medium whitespace-nowrap">
                <Flame size={11} />
                {u.currentStreak} {t("ranks.days")}
              </span>
            )}
          </div>
        </div>

        <div className="text-right shrink-0">
          <p className="text-sm font-bold text-primary">{u.totalXp}</p>
          <p className="text-xs text-muted-foreground">{tr("очков", "points")}</p>
        </div>
      </CardContent>
    </Card>
  );
}

export default function RanksPage() {
  const { user } = useUser();
  const { t } = useLanguage();

  const { data: summary } = useQuery<Summary>({
    queryKey: ["/api/leaderboard/summary"],
    queryFn: async () => (await apiRequest("GET", "/api/leaderboard/summary")).json(),
    enabled: !!user,
    // XP changes all the time, so always fetch fresh places when this page opens
    staleTime: 0,
    refetchOnMount: "always",
  });

  const board = useInfiniteQuery<RankedUser[]>({
    queryKey: ["/api/leaderboard", "pages"],
    queryFn: async ({ pageParam }) =>
      (await apiRequest("GET", `/api/leaderboard?limit=${PAGE}&offset=${pageParam}`)).json(),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length < PAGE ? undefined : all.length * PAGE),
    enabled: !!user,
    staleTime: 0,
    refetchOnMount: "always",
  });

  if (!user) return null;

  const rows = board.data?.pages.flat() ?? [];
  const me = summary?.me ?? null;
  const meShown = rows.some((u) => u.id === user.id);

  return (
    <div className={`pt-16 ${me && !meShown ? "pb-52" : "pb-24"} px-4 max-w-lg mx-auto space-y-4`}>
      <button className="text-base font-bold text-muted-foreground h-10 pt-2" onClick={() => history.back()} data-testid="button-ranks-back">← {tr("Назад", "Back")}</button>
      <div className="text-center">
        <h2 className="text-2xl font-black" data-testid="text-ranks-title">{t("ranks.title")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("ranks.subtitle")}
          {summary && summary.total > 0 && <> · {summary.total} {t("ranks.learners")}</>}
        </p>
      </div>

      {board.isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-16 rounded-lg" />)}
        </div>
      ) : board.isError ? (
        <div className="text-center py-12 space-y-3">
          <p className="text-sm text-muted-foreground">{t("ranks.error")}</p>
          <Button variant="secondary" onClick={() => board.refetch()}>{t("ranks.retry")}</Button>
        </div>
      ) : rows.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground text-sm">{t("ranks.noParticipants")}</div>
      ) : (
        <>
          <div className="space-y-2">
            {rows.map((u) => <RankRow key={u.id} u={u} isCurrentUser={u.id === user.id} t={t} />)}
          </div>

          {board.hasNextPage && (
            <Button
              variant="secondary"
              className="w-full h-11"
              onClick={() => board.fetchNextPage()}
              disabled={board.isFetchingNextPage}
              data-testid="button-ranks-more"
            >
              {board.isFetchingNextPage ? <Loader2 size={16} className="animate-spin" /> : t("ranks.more")}
            </Button>
          )}
        </>
      )}

      {/* Your own place, always in reach even when you are far down the list */}
      {me && !meShown && !board.isLoading && (
        <div className="fixed left-0 right-0 bottom-[calc(72px+env(safe-area-inset-bottom))] z-40 px-4" data-testid="rank-me">
          <div className="max-w-lg mx-auto">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1 pl-1">
              {t("ranks.yourPlace")}
            </p>
            <div className="shadow-lg rounded-lg bg-background">
              <RankRow u={me} isCurrentUser t={t} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
