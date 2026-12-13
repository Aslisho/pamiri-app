import { useState } from "react";
import { HelpTip } from "@/components/HelpTip";
import { Bell, BellOff, Target } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { useLearning, refreshLearning, errorText } from "@/hooks/use-learning";
import { enableReminders, disableReminders, pushSupported, needsHomeScreenInstall } from "@/lib/push";
import { tr } from "@/lib/translations";

const GOAL_LABELS: Record<number, [string, string]> = {
  10: ["Легко", "Easy"],
  20: ["Обычно", "Regular"],
  30: ["Серьёзно", "Serious"],
  50: ["Интенсив", "Intense"],
};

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
        setMessage(tr("Напоминания выключены.", "Reminders are off."));
      } else {
        const err = await enableReminders();
        setMessage(err ?? tr("Готово! Напомним, если вы ещё не занимались в этот день.", "Done! We'll remind you if you haven't studied that day."));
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
        <Target size={14} className="text-primary" /> {tr("Учёба каждый день", "Study every day")}
      </h3>
      <Card>
        <CardContent className="pt-4 pb-4 space-y-4">
          <div>
            <p className="text-xs text-muted-foreground mb-2 flex items-center gap-1">
              {tr("Дневная цель", "Daily goal")}
              <HelpTip title={tr("Дневная цель", "Daily goal")}>{tr("Сколько опыта (XP) вы хотите набирать в день. Урок даёт 2 XP за каждый верный ответ и +10 XP, если без ошибок. Кольцо на кнопке «Урок по пути» показывает, сколько уже набрано сегодня.", "How much experience (XP) you want to earn a day. A lesson gives 2 XP for each right answer and +10 XP with no mistakes. The ring on the trail lesson button shows how much you've earned today.")}</HelpTip>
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
                  <span className="block text-[10px] text-muted-foreground">{GOAL_LABELS[g] ? tr(GOAL_LABELS[g][0], GOAL_LABELS[g][1]) : ""}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium flex items-center gap-1">{tr("Ежедневное напоминание", "Daily reminder")} <HelpTip title={tr("Напоминание", "Reminder")}>{tr("Телефон пришлёт уведомление в выбранное время, если вы ещё не выполнили цель дня. Браузер спросит разрешение на уведомления.", "Your phone gets a notification at the time you pick if you haven't met your daily goal yet. The browser will ask to allow notifications.")}</HelpTip></p>
                <p className="text-xs text-muted-foreground">
                  {tr("Только если вы ещё не выполнили цель дня", "Only if you haven't met your daily goal yet")}
                </p>
              </div>
              <Button size="sm" variant={remindersOn ? "secondary" : "default"} disabled={busy} onClick={toggleReminders} data-testid="button-reminders">
                {remindersOn ? <><BellOff size={14} className="mr-1" /> {tr("Выкл.", "Off")}</> : <><Bell size={14} className="mr-1" /> {tr("Вкл.", "On")}</>}
              </Button>
            </div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="reminder-hour" className="text-xs text-muted-foreground">{tr("Время напоминания", "Reminder time")}</label>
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
                {tr("На iPhone напоминания работают, если добавить Deve на экран «Домой»: Поделиться → На экран «Домой».", "On iPhone, reminders work once you add Deve to your Home Screen: Share → Add to Home Screen.")}
              </p>
            )}
            {message && <p className="text-xs text-primary leading-snug">{message}</p>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
