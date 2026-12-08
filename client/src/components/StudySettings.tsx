import { useState } from "react";
import { HelpTip } from "@/components/HelpTip";
import { Bell, BellOff, Target } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { useLearning, refreshLearning, errorText } from "@/hooks/use-learning";
import { enableReminders, disableReminders, pushSupported, needsHomeScreenInstall } from "@/lib/push";

const GOAL_LABELS: Record<number, string> = { 10: "Легко", 20: "Обычно", 30: "Серьёзно", 50: "Интенсив" };

/** Daily goal and daily reminder settings */
export function StudySettings() {
  const { data: learning } = useLearning();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (!learning) return null;

  const save = async (body: Record<string, unknown>) => {
    setBusy(true); setMessage(null);
    try {
      await apiRequest("PUT", "/api/learning", body);
      refreshLearning();
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleReminders = async () => {
    setBusy(true); setMessage(null);
    try {
      if (learning.remindersEnabled && learning.pushDevices > 0) {
        await disableReminders();
        setMessage("Напоминания выключены.");
      } else {
        const err = await enableReminders();
        setMessage(err ?? "Готово! Напомним, если вы ещё не занимались в этот день.");
      }
      refreshLearning();
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const remindersOn = learning.remindersEnabled && learning.pushDevices > 0;

  return (
    <div>
      <h3 className="text-sm font-semibold mb-2 flex items-center gap-1.5">
        <Target size={14} className="text-primary" /> Учёба каждый день
      </h3>
      <Card>
        <CardContent className="pt-4 pb-4 space-y-4">
          <div>
            <p className="text-xs text-muted-foreground mb-2 flex items-center gap-1">
              Дневная цель
              <HelpTip title="Дневная цель">Сколько опыта (XP) вы хотите набирать в день. Урок даёт 2 XP за каждый верный ответ и +10 XP, если без ошибок. Кольцо на кнопке «Урок по пути» показывает, сколько уже набрано сегодня.</HelpTip>
            </p>
            <div className="grid grid-cols-4 gap-2">
              {learning.dailyGoalOptions.map((g) => (
                <button
                  key={g}
                  type="button"
                  disabled={busy}
                  onClick={() => save({ dailyGoal: g })}
                  className={`rounded-xl border px-1 py-2 text-center transition-colors ${learning.dailyGoal === g ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-primary/50"}`}
                  data-testid={`goal-${g}`}
                >
                  <span className="block text-sm font-bold">{g} XP</span>
                  <span className="block text-[10px] text-muted-foreground">{GOAL_LABELS[g] ?? ""}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium flex items-center gap-1">Ежедневное напоминание <HelpTip title="Напоминание">Телефон пришлёт уведомление в выбранное время, если вы ещё не выполнили цель дня. Браузер спросит разрешение на уведомления.</HelpTip></p>
                <p className="text-xs text-muted-foreground">
                  Только если вы ещё не выполнили цель дня
                </p>
              </div>
              <Button size="sm" variant={remindersOn ? "secondary" : "default"} disabled={busy} onClick={toggleReminders} data-testid="button-reminders">
                {remindersOn ? <><BellOff size={14} className="mr-1" /> Выкл.</> : <><Bell size={14} className="mr-1" /> Вкл.</>}
              </Button>
            </div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="reminder-hour" className="text-xs text-muted-foreground">Время напоминания</label>
              <select
                id="reminder-hour"
                className="bg-background border border-border rounded-lg px-2 py-1 text-sm"
                value={learning.reminderHour}
                disabled={busy}
                onChange={(e) => save({ reminderHour: Number(e.target.value) })}
                data-testid="select-reminder-hour"
              >
                {Array.from({ length: 16 }, (_, i) => i + 7).map((h) => (
                  <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
                ))}
              </select>
            </div>
            {!pushSupported() && needsHomeScreenInstall() && (
              <p className="text-[11px] text-muted-foreground leading-snug">
                На iPhone напоминания работают, если добавить Deve на экран «Домой»: Поделиться → На экран «Домой».
              </p>
            )}
            {message && <p className="text-xs text-primary leading-snug">{message}</p>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
