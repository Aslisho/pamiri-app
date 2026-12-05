import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useUser } from "@/contexts/UserContext";

export interface LearningStatus {
  dailyGoal: number;
  xpToday: number;
  goalReached: boolean;
  streak: number;
  longestStreak: number;
  studiedToday: boolean;
  streakFreezes: number;
  maxStreakFreezes: number;
  dueReviews: number;
  timezone: string;
  remindersEnabled: boolean;
  reminderHour: number;
  pushDevices: number;
  dailyGoalOptions: number[];
  reviewIntervalsDays: number[];
}

export const LEARNING_KEY = ["/api/learning"];

export function useLearning() {
  const { user } = useUser();
  const query = useQuery<LearningStatus>({
    queryKey: LEARNING_KEY,
    queryFn: async () => (await apiRequest("GET", "/api/learning")).json(),
    enabled: !!user,
    staleTime: 30_000,
  });

  // Days are counted in the learner's own time zone
  const tz = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;
  useEffect(() => {
    if (!query.data || !tz || query.data.timezone === tz) return;
    apiRequest("PUT", "/api/learning", { timezone: tz })
      .then(() => queryClient.invalidateQueries({ queryKey: LEARNING_KEY }))
      .catch(() => {});
  }, [query.data?.timezone, tz]);

  return query;
}

export function refreshLearning() {
  queryClient.invalidateQueries({ queryKey: LEARNING_KEY });
}

/** '403: {"error":"text"}' → "text" */
export function errorText(e: unknown): string {
  const msg = (e instanceof Error ? e.message : String(e)).replace(/^\d{3}:\s*/, "");
  try {
    const body = JSON.parse(msg);
    if (body && typeof body.error === "string") return body.error;
  } catch { /* plain text */ }
  return msg;
}

/** Start a path lesson when the Learn page opens (set from the home screen) */
export const AUTOSTART_KEY = "deve-autostart-lesson";
