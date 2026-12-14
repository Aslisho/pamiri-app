/**
 * Deleting an account, by the person themselves (App Store rule 5.1.1(v):
 * an app that lets people sign up must let them delete their account in the
 * app) or by a moderator.
 *
 * Words the person added stay in the dictionary, which belongs to the whole
 * community, but no longer say who added them. Everything personal goes:
 * progress, votes, XP, badges, comments, reminders, expert status, sessions.
 */
import { storage } from "./storage";
import { endUserSessions } from "./sessions";

/** Each cleanup runs on its own: a table that does not exist yet must not stop the rest. */
async function tryRun(sql: string, params: unknown[]): Promise<void> {
  try {
    await storage.sqlRun(sql, params);
  } catch (e: any) {
    console.error("[account-deletion] cleanup step failed:", e?.message || e);
  }
}

export async function deleteAccount(userId: string): Promise<boolean> {
  // Keep the community's words, without the link to the person
  await tryRun("UPDATE words SET added_by_user_id = NULL WHERE added_by_user_id = ?", [userId]);
  await tryRun("UPDATE word_versions SET created_by = NULL WHERE created_by = ?", [userId]);

  // Personal records the main delete does not cover
  await tryRun("DELETE FROM push_subscriptions WHERE user_id = ?", [userId]);
  await tryRun("DELETE FROM word_comments WHERE user_id = ?", [userId]);
  await tryRun("DELETE FROM word_decisions WHERE user_id = ?", [userId]);
  await tryRun("DELETE FROM form_picks WHERE user_id = ?", [userId]);
  await tryRun("DELETE FROM active_games WHERE user_id = ?", [userId]);
  await tryRun("DELETE FROM word_experts WHERE user_id = ?", [userId]);
  await tryRun("DELETE FROM expert_vouches WHERE applicant_id = ? OR expert_id = ?", [userId, userId]);
  await tryRun("DELETE FROM expert_applications WHERE user_id = ?", [userId]);
  await tryRun("UPDATE app_events SET user_id = NULL WHERE user_id = ?", [userId]);

  // Progress, votes, suggestions, XP, badges and the user row itself
  const deleted = await storage.deleteUser(userId);

  // Sign the account out everywhere (other phones, other browsers)
  await endUserSessions(userId);
  return deleted;
}
