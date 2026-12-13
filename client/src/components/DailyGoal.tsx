import { Flame, Snowflake, Zap, RotateCcw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import type { LearningStatus } from "@/hooks/use-learning";
import { tr } from "@/lib/translations";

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
            <span className="text-sm font-semibold">{tr("Цель дня", "Daily goal")}</span>
            <span className="text-xs text-muted-foreground" data-testid="text-xp-today">
              {Math.min(status.xpToday, status.dailyGoal)}/{status.dailyGoal} XP
            </span>
          </div>
          <p className="text-xs text-muted-foreground leading-snug">
            {status.goalReached
              ? tr("Цель выполнена! Возвращайтесь завтра.", "Goal met! Come back tomorrow.")
              : status.studiedToday
                ? tr(`Ещё ${status.dailyGoal - status.xpToday} XP до цели.`, `${status.dailyGoal - status.xpToday} more XP to your goal.`)
                : status.streak > 0
                  ? tr("Пройдите урок сегодня, чтобы не потерять серию.", "Do a lesson today to keep your streak.")
                  : tr("Один короткий урок — и цель ближе.", "One short lesson brings your goal closer.")}
          </p>
          <div className="flex items-center gap-3 text-xs pt-0.5">
            <span className="flex items-center gap-1 text-primary font-semibold" title={tr("Дней подряд", "Days in a row")}>
              <Flame size={13} /> {status.streak}
            </span>
            <span className="flex items-center gap-1 text-accent" title={tr("Заморозка серии спасает пропущенный день", "A streak freeze saves a missed day")}>
              <Snowflake size={13} /> {status.streakFreezes}/{status.maxStreakFreezes}
            </span>
            {status.dueReviews > 0 && (
              <span className="flex items-center gap-1 text-muted-foreground" title={tr("Слова, которые пора повторить", "Words due for review")}>
                <RotateCcw size={13} /> {status.dueReviews} {tr("на повтор", "to review")}
              </span>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
