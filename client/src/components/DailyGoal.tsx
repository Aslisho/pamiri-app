import { Flame, Snowflake, Zap, RotateCcw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import type { LearningStatus } from "@/hooks/use-learning";

/** Daily goal ring with streak, streak freezes and words due for review */
export function DailyGoalCard({ status }: { status: LearningStatus | undefined }) {
  if (!status) return null;
  const pct = Math.min(1, status.xpToday / Math.max(1, status.dailyGoal));
  const r = 26;
  const circ = 2 * Math.PI * r;
  return (
    <Card className={status.goalReached ? "border-primary/40" : ""} data-testid="daily-goal">
      <CardContent className="pt-3 pb-3 flex items-center gap-4">
        <div className="relative shrink-0">
          <svg width="64" height="64" viewBox="0 0 64 64" className="-rotate-90">
            <circle cx="32" cy="32" r={r} fill="none" stroke="currentColor" strokeWidth="6" className="text-muted/30" />
            <circle
              cx="32" cy="32" r={r} fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round"
              className="text-primary transition-all duration-700"
              strokeDasharray={`${pct * circ} ${circ}`}
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            {status.goalReached ? <span className="text-primary font-bold">✓</span> : <Zap size={18} className="text-primary" />}
          </div>
        </div>
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-semibold">Цель дня</span>
            <span className="text-xs text-muted-foreground" data-testid="text-xp-today">
              {Math.min(status.xpToday, status.dailyGoal)}/{status.dailyGoal} XP
            </span>
          </div>
          <p className="text-xs text-muted-foreground leading-snug">
            {status.goalReached
              ? "Цель выполнена! Возвращайтесь завтра."
              : status.studiedToday
                ? `Ещё ${status.dailyGoal - status.xpToday} XP до цели.`
                : status.streak > 0
                  ? "Пройдите урок сегодня, чтобы не потерять серию."
                  : "Один короткий урок — и цель ближе."}
          </p>
          <div className="flex items-center gap-3 text-xs pt-0.5">
            <span className="flex items-center gap-1 text-orange-500 font-semibold" title="Дней подряд">
              <Flame size={13} /> {status.streak}
            </span>
            <span className="flex items-center gap-1 text-sky-400" title="Заморозка серии спасает пропущенный день">
              <Snowflake size={13} /> {status.streakFreezes}/{status.maxStreakFreezes}
            </span>
            {status.dueReviews > 0 && (
              <span className="flex items-center gap-1 text-muted-foreground" title="Слова, которые пора повторить">
                <RotateCcw size={13} /> {status.dueReviews} на повтор
              </span>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
