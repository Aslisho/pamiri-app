/**
 * Monitor: the app's support system.
 *
 * - Saves every server crash, every error a user's phone hits, and every
 *   problem report or idea a user sends, in the app_events table.
 * - Alerts the owner at once: by Telegram (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID)
 *   and/or by email (ALERT_EMAIL, using the SMTP settings).
 * - The same error is alerted at most once per 10 minutes, and at most
 *   30 alerts go out per hour, so a broken page cannot flood the owner.
 *
 * Nothing in here may throw: a failure to report must never crash the app.
 * It does not import storage (storage imports security, which imports this),
 * so routes.ts hands it the database with initMonitor().
 */
import { randomUUID } from "crypto";
import { sendAlertEmail } from "./email";

export type EventKind = "server_error" | "client_error" | "feedback";

interface Db {
  sqlAll(sql: string, params?: unknown[]): Promise<any[]>;
  sqlRun(sql: string, params?: unknown[]): Promise<number>;
}

let db: Db | null = null;

const MAX_MESSAGE = 1000;
const MAX_DETAILS = 4000;
const SAME_ALERT_EVERY_MS = 10 * 60_000;
const MAX_ALERTS_PER_HOUR = 30;

const lastAlertAt = new Map<string, number>();
let alertTimes: number[] = [];

const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);

/** Create the table. Same SQL works on SQLite and PostgreSQL. */
export async function initMonitor(database: Db): Promise<void> {
  db = database;
  try {
    await db.sqlRun(`CREATE TABLE IF NOT EXISTS app_events (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      message TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      user_id TEXT,
      page TEXT,
      status TEXT NOT NULL DEFAULT 'new',
      created_at TEXT NOT NULL
    )`);
    await db.sqlRun("CREATE INDEX IF NOT EXISTS idx_app_events_created ON app_events(created_at)");
  } catch (e: any) {
    console.error("[monitor] could not create app_events:", e?.message || e);
  }
}

export interface ReportInput {
  kind: EventKind;
  message: string;
  details?: string;
  userId?: string | null;
  page?: string | null;
}

/** Save an event and alert the owner. Never throws, never blocks the request. */
export function report(input: ReportInput): void {
  const event = {
    id: randomUUID(),
    kind: input.kind,
    message: clip(input.message, MAX_MESSAGE) || "(no message)",
    details: clip(input.details, MAX_DETAILS),
    userId: input.userId ? clip(input.userId, 100) : null,
    page: input.page ? clip(input.page, 300) : null,
    createdAt: new Date().toISOString(),
  };

  if (input.kind !== "feedback") console.error(`[monitor] ${event.kind}: ${event.message}`);

  void (async () => {
    try {
      if (db) {
        await db.sqlRun(
          `INSERT INTO app_events (id, kind, message, details, user_id, page, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'new', ?)`,
          [event.id, event.kind, event.message, event.details, event.userId, event.page, event.createdAt],
        );
      }
    } catch (e: any) {
      console.error("[monitor] could not save event:", e?.message || e);
    }
    try {
      await alert(event);
    } catch (e: any) {
      console.error("[monitor] could not send alert:", e?.message || e);
    }
  })();
}

/** Server error helper for catch blocks and the Express error handler */
export function reportServerError(err: unknown, where: string, userId?: string | null): void {
  const e = err as any;
  report({
    kind: "server_error",
    message: `${where}: ${e?.message || String(err)}`,
    details: clip(e?.stack, MAX_DETAILS),
    userId,
    page: where,
  });
}

function shouldAlert(key: string): boolean {
  const now = Date.now();
  const last = lastAlertAt.get(key);
  if (last && now - last < SAME_ALERT_EVERY_MS) return false;
  alertTimes = alertTimes.filter((t) => now - t < 60 * 60_000);
  if (alertTimes.length >= MAX_ALERTS_PER_HOUR) return false;
  lastAlertAt.set(key, now);
  alertTimes.push(now);
  if (lastAlertAt.size > 1000) lastAlertAt.clear();
  return true;
}

const TITLES: Record<EventKind, string> = {
  server_error: "🔴 Server error",
  client_error: "🟠 Error in a user's app",
  feedback: "💬 New feedback",
};

async function alert(event: {
  kind: EventKind; message: string; details: string; userId: string | null; page: string | null; createdAt: string;
}): Promise<void> {
  // Feedback is always worth a message; errors are grouped by their text
  const key = event.kind === "feedback" ? `feedback:${event.createdAt}` : `${event.kind}:${event.message.slice(0, 200)}`;
  if (!shouldAlert(key)) return;

  const appUrl = process.env.APP_URL || "https://pamiri-app.fly.dev";
  const lines = [
    `${TITLES[event.kind]} — Deve`,
    "",
    event.message,
    event.page ? `Page: ${event.page}` : "",
    event.userId ? `User: ${event.userId}` : "",
    `Time: ${event.createdAt}`,
    "",
    `Open: ${appUrl}/#/mod`,
  ].filter((l, i, all) => l !== "" || (i > 0 && all[i - 1] !== ""));
  const text = lines.join("\n");

  await Promise.allSettled([sendTelegram(text), sendAlertEmail(`${TITLES[event.kind]}: ${event.message.slice(0, 80)}`, text)]);
}

async function sendTelegram(text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4000), disable_web_page_preview: true }),
      signal: controller.signal,
    });
    if (!res.ok) {
      // Most common: 401 = wrong token; 400 "chat not found" = wrong chat id;
      // 403 = the owner never pressed Start in the bot
      const data: any = await res.json().catch(() => ({}));
      console.error(`[monitor] Telegram refused the alert: ${res.status} ${data?.description || ""}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

// ─── Reading events (moderator screen) ──────────────────────────────────────

export async function listEvents(kind: string | undefined, status: string | undefined, limit = 100) {
  if (!db) return [];
  const where: string[] = [];
  const params: unknown[] = [];
  if (kind && ["server_error", "client_error", "feedback"].includes(kind)) { where.push("kind = ?"); params.push(kind); }
  if (status && ["new", "done"].includes(status)) { where.push("status = ?"); params.push(status); }
  params.push(Math.min(Math.max(1, Math.floor(limit) || 100), 200));
  const rows = await db.sqlAll(
    `SELECT id, kind, message, details, user_id, page, status, created_at FROM app_events
     ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT ?`,
    params,
  );
  return rows.map((r) => ({
    id: r.id, kind: r.kind, message: r.message, details: r.details,
    userId: r.user_id ?? null, page: r.page ?? null, status: r.status, createdAt: r.created_at,
  }));
}

export async function countNewEvents(): Promise<Record<string, number>> {
  if (!db) return {};
  const rows = await db.sqlAll("SELECT kind, COUNT(*) AS c FROM app_events WHERE status = 'new' GROUP BY kind");
  const out: Record<string, number> = { server_error: 0, client_error: 0, feedback: 0 };
  for (const r of rows) out[r.kind] = Number(r.c) || 0;
  return out;
}

export async function setEventStatus(id: string, status: "new" | "done"): Promise<boolean> {
  if (!db) return false;
  return (await db.sqlRun("UPDATE app_events SET status = ? WHERE id = ?", [status, id])) > 0;
}

// ─── Process-wide safety net ────────────────────────────────────────────────

let installed = false;
export function installProcessHandlers(): void {
  if (installed) return;
  installed = true;
  // A forgotten await somewhere: report it and keep serving (Node would otherwise exit)
  process.on("unhandledRejection", (reason) => {
    reportServerError(reason, "unhandledRejection");
  });
  // A real crash: report it, give the alert a moment to leave, then exit so
  // Fly restarts the app in a clean state.
  process.on("uncaughtException", (err) => {
    reportServerError(err, "uncaughtException");
    setTimeout(() => process.exit(1), 3000).unref();
  });
}
