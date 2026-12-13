/**
 * Telegram commands for the app owner: send /status, /today, /errors… to the
 * alert bot and it answers with live numbers from the app.
 *
 * - Only answers the chat in TELEGRAM_CHAT_ID; everyone else is ignored.
 * - Uses long polling (getUpdates), so no webhook or public URL is needed.
 * - Only one copy of the app should poll a bot: set TELEGRAM_BOT_TOKEN on the
 *   live app only, or give staging its own bot.
 * - Read-only: no command changes anything in the app.
 * - Nothing in here may crash the server; every failure is logged and retried.
 */
import { storage } from "./storage";
import { listEvents } from "./monitor";
import { wordStatsReport } from "./wordStats";

const num = (v: unknown) => Number(v ?? 0) || 0;
const startedAt = Date.now();

const COMMANDS: { command: string; description: string }[] = [
  { command: "status", description: "Is the app healthy? Users, errors, reports" },
  { command: "today", description: "Last 24 hours: sign-ups, lessons, XP, words" },
  { command: "errors", description: "Newest unsolved errors" },
  { command: "feedback", description: "Newest messages from users" },
  { command: "count", description: "Word totals and change since last /count" },
  { command: "words", description: "Words waiting for review" },
  { command: "top", description: "Top 10 learners" },
  { command: "help", description: "List of commands" },
];

async function count(sql: string, params: unknown[] = []): Promise<number> {
  const rows = await storage.sqlAll(sql, params);
  return num(rows[0]?.c);
}

const sinceIso = (ms: number) => new Date(Date.now() - ms).toISOString();
const DAY = 24 * 60 * 60_000;

function formatUptime(ms: number): string {
  const m = Math.floor(ms / 60_000);
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${mm}m` : `${mm}m`;
}

function short(s: string, n = 160): string {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}

function ago(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

async function statusText(): Promise<string> {
  let dbOk = true;
  try { await storage.sqlAll("SELECT 1 AS c"); } catch { dbOk = false; }
  const day = sinceIso(DAY);
  const [users, newUsers, active, errors, newErrors, newFeedback, pending] = await Promise.all([
    count("SELECT COUNT(*) AS c FROM users"),
    count("SELECT COUNT(*) AS c FROM users WHERE created_at >= ?", [day]),
    count("SELECT COUNT(DISTINCT user_id) AS c FROM xp_logs WHERE created_at >= ?", [day]),
    count("SELECT COUNT(*) AS c FROM app_events WHERE kind != 'feedback' AND created_at >= ?", [day]),
    count("SELECT COUNT(*) AS c FROM app_events WHERE kind != 'feedback' AND status = 'new'"),
    count("SELECT COUNT(*) AS c FROM app_events WHERE kind = 'feedback' AND status = 'new'"),
    count("SELECT COUNT(*) AS c FROM words WHERE verified = 0 AND source <> 'rejected'"),
  ]);
  const mem = Math.round(process.memoryUsage().rss / 1024 / 1024);
  const healthy = dbOk && newErrors === 0;
  return [
    `${healthy ? "🟢" : newErrors ? "🟠" : "🔴"} Deve is ${dbOk ? "online" : "online, but the DATABASE IS NOT ANSWERING"}`,
    `Up for ${formatUptime(Date.now() - startedAt)} · memory ${mem} MB`,
    process.env.FLY_IMAGE_REF ? `Release: ${process.env.FLY_IMAGE_REF.split(":").pop()}` : "",
    "",
    `👥 ${users} users · +${newUsers} in 24h · ${active} studied in 24h`,
    `🔴 ${errors} errors in 24h · ${newErrors} unsolved  → /errors`,
    `💬 ${newFeedback} new messages  → /feedback`,
    `📝 ${pending} words waiting  → /words`,
  ].filter((l, i) => l !== "" || i === 3).join("\n");
}

async function todayText(): Promise<string> {
  const day = sinceIso(DAY);
  const [signups, lessons, xp, added, approved] = await Promise.all([
    count("SELECT COUNT(*) AS c FROM users WHERE created_at >= ?", [day]),
    count("SELECT COUNT(*) AS c FROM xp_logs WHERE action_type = 'quiz_complete' AND created_at >= ?", [day]),
    count("SELECT COALESCE(SUM(xp_earned), 0) AS c FROM xp_logs WHERE created_at >= ?", [day]),
    count("SELECT COUNT(*) AS c FROM words WHERE created_at >= ?", [day]),
    count("SELECT COUNT(*) AS c FROM xp_logs WHERE action_type = 'word_contribution' AND created_at >= ?", [day]),
  ]);
  return [
    "📊 Last 24 hours",
    `New users: ${signups}`,
    `Lessons finished: ${lessons}`,
    `XP earned: ${xp}`,
    `Words added: ${added} · approved: ${approved}`,
  ].join("\n");
}

async function eventsText(kind: "errors" | "feedback"): Promise<string> {
  const all = await listEvents(kind === "feedback" ? "feedback" : undefined, "new", 30);
  const items = (kind === "feedback" ? all : all.filter((e) => e.kind !== "feedback")).slice(0, 5);
  if (items.length === 0) return kind === "feedback" ? "💬 No new messages." : "✅ No unsolved errors.";
  const head = kind === "feedback" ? "💬 Newest messages" : "🔴 Newest unsolved errors";
  const lines = items.map((e, i) =>
    `${i + 1}. ${e.kind === "server_error" ? "[server] " : e.kind === "client_error" ? "[app] " : ""}${short(e.message)}\n   ${ago(e.createdAt)}${e.page ? " · " + short(e.page, 40) : ""}`,
  );
  const appUrl = process.env.APP_URL || "https://pamiri-app.fly.dev";
  return [head, "", ...lines, "", `Mark them solved: ${appUrl}/#/mod → Отчёты`].join("\n");
}

async function wordsText(): Promise<string> {
  const pending = await count("SELECT COUNT(*) AS c FROM words WHERE verified = 0 AND source <> 'rejected'");
  const rows = await storage.sqlAll(
    "SELECT latin_pamiri, russian, created_at FROM words WHERE verified = 0 AND source <> 'rejected' ORDER BY created_at DESC LIMIT 5",
  );
  if (pending === 0) return "📝 No words waiting for review.";
  return [
    `📝 ${pending} words waiting for review. Newest:`,
    ...rows.map((r: any) => `• ${short(r.latin_pamiri, 40)} — ${short(r.russian, 40)} (${ago(r.created_at)})`),
  ].join("\n");
}

async function topText(): Promise<string> {
  const rows = await storage.sqlAll(
    "SELECT display_name, total_xp FROM users WHERE role != 'moderator' ORDER BY total_xp DESC, created_at ASC LIMIT 10",
  );
  if (rows.length === 0) return "🏆 No learners yet.";
  return ["🏆 Top 10", ...rows.map((r: any, i: number) => `${i + 1}. ${short(r.display_name, 30)} — ${num(r.total_xp)} XP`)].join("\n");
}

function helpText(): string {
  return ["Deve bot commands:", ...COMMANDS.map((c) => `/${c.command} — ${c.description}`)].join("\n");
}

export async function answerCommand(text: string): Promise<string> {
  const cmd = (text || "").trim().split(/\s+/)[0].replace(/@.*$/, "").replace(/^\//, "").toLowerCase();
  switch (cmd) {
    case "status": return statusText();
    case "today": case "stats": return todayText();
    case "errors": return eventsText("errors");
    case "feedback": return eventsText("feedback");
    case "count": return (await wordStatsReport("count")).text;
    case "words": return wordsText();
    case "top": return topText();
    case "start": case "help": case "": return helpText();
    default: return `I don't know "${short(text, 30)}".\n\n${helpText()}`;
  }
}

// ─── Telegram plumbing ──────────────────────────────────────────────────────

async function tg(method: string, body: unknown, timeoutMs = 15_000): Promise<any> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!data?.ok) throw new Error(`${method}: ${res.status} ${data?.description || ""}`);
  return data.result;
}

let running = false;

export function startTelegramBot(): void {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const owner = process.env.TELEGRAM_CHAT_ID;
  if (!token || !owner || running || process.env.TELEGRAM_COMMANDS === "0") return;
  running = true;

  tg("setMyCommands", { commands: COMMANDS }).catch((e) => console.error("[telegram] setMyCommands:", e?.message));

  let offset = 0;
  const loop = async () => {
    while (running) {
      try {
        const updates: any[] = await tg("getUpdates", { offset, timeout: 30, allowed_updates: ["message"] }, 40_000);
        for (const u of updates) {
          offset = u.update_id + 1;
          const msg = u.message;
          if (!msg?.text || String(msg.chat?.id) !== String(owner)) continue; // only the owner
          let reply: string;
          try {
            reply = await answerCommand(msg.text);
          } catch (e: any) {
            reply = `⚠️ Could not get that: ${short(e?.message || String(e), 200)}`;
          }
          await tg("sendMessage", { chat_id: owner, text: reply.slice(0, 4000), disable_web_page_preview: true })
            .catch((e) => console.error("[telegram] sendMessage:", e?.message));
        }
      } catch (e: any) {
        // 409: another copy of the app is polling (e.g. during a deploy). Wait and retry.
        console.error("[telegram] polling:", e?.message || e);
        await new Promise((r) => setTimeout(r, 15_000));
      }
    }
  };
  void loop();
}

export function stopTelegramBot(): void {
  running = false;
}
