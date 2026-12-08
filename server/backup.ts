/**
 * Backups: a daily copy of the whole database, kept away from the server.
 *
 * Fly.io already takes a snapshot of the disk every day, but those snapshots
 * live with the same provider as the app. This adds a second, separate copy:
 *
 * - Once a day (and at start-up if the last copy is more than a day old) the
 *   database is copied with SQLite's VACUUM INTO, which gives a consistent
 *   file even while people are using the app.
 * - The copy is compressed and sent as a file to the owner's private Telegram
 *   chat (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID), when BACKUP_TO_TELEGRAM=1.
 * - A moderator can also download a fresh copy at any time: /api/admin/backup.
 *
 * Only for SQLite (DATABASE_PATH). With PostgreSQL (DATABASE_URL) the database
 * provider's own backups are used instead, and this does nothing.
 *
 * Nothing in here may throw into the app: a failed backup is reported, never
 * a crash.
 */
import { gzipSync } from "zlib";
import { wordStatsReport } from "./wordStats";
import { readFileSync, unlinkSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { report } from "./monitor";

interface Db {
  sqlAll(sql: string, params?: unknown[]): Promise<any[]>;
  sqlRun(sql: string, params?: unknown[]): Promise<number>;
}

const DAY_MS = 24 * 60 * 60_000;
const CHECK_EVERY_MS = 60 * 60_000;
/** Telegram bots may send files up to 50 MB */
const TELEGRAM_MAX_BYTES = 49 * 1024 * 1024;

export function backupsSupported(): boolean {
  return !process.env.DATABASE_URL;
}

/** Make a consistent, compressed copy of the database. Returns the gzip bytes. */
export async function makeBackup(db: Db): Promise<{ gz: Buffer; rawBytes: number; users: number; words: number }> {
  if (!backupsSupported()) throw new Error("Backups here are for SQLite only");
  const file = join(tmpdir(), `deve-backup-${process.pid}-${Date.now()}.db`);
  try {
    // VACUUM INTO refuses a path that contains a quote; ours never does
    await db.sqlRun(`VACUUM INTO '${file.replace(/'/g, "")}'`);
    const raw = readFileSync(file);
    const [u] = await db.sqlAll("SELECT COUNT(*) AS c FROM users");
    const [w] = await db.sqlAll("SELECT COUNT(*) AS c FROM words");
    return { gz: gzipSync(raw, { level: 9 }), rawBytes: raw.length, users: Number(u?.c) || 0, words: Number(w?.c) || 0 };
  } finally {
    try { if (existsSync(file)) unlinkSync(file); } catch { /* ignore */ }
  }
}

export function backupFileName(date = new Date()): string {
  return `deve-backup-${date.toISOString().slice(0, 16).replace(/[:T]/g, "-")}.db.gz`;
}

async function ensureLog(db: Db): Promise<void> {
  await db.sqlRun(`CREATE TABLE IF NOT EXISTS backup_log (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    ok INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT ''
  )`);
}

async function lastGoodBackupAt(db: Db): Promise<number> {
  const rows = await db.sqlAll("SELECT created_at FROM backup_log WHERE ok = 1 ORDER BY created_at DESC LIMIT 1");
  return rows[0]?.created_at ? Date.parse(rows[0].created_at) : 0;
}

async function lastFailedBackupAt(db: Db): Promise<number> {
  const rows = await db.sqlAll("SELECT created_at FROM backup_log WHERE ok = 0 ORDER BY created_at DESC LIMIT 1");
  return rows[0]?.created_at ? Date.parse(rows[0].created_at) : 0;
}

async function logBackup(db: Db, bytes: number, ok: boolean, note: string): Promise<void> {
  const now = new Date().toISOString();
  await db.sqlRun("INSERT INTO backup_log (id, created_at, bytes, ok, note) VALUES (?, ?, ?, ?, ?)",
    [`${now}-${Math.random().toString(36).slice(2, 8)}`, now, bytes, ok ? 1 : 0, note.slice(0, 300)]);
}

async function sendToTelegram(gz: Buffer, caption: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) throw new Error("Telegram is not set up");
  if (gz.length > TELEGRAM_MAX_BYTES) throw new Error(`Backup is ${Math.round(gz.length / 1048576)} MB, over Telegram's 50 MB limit`);

  const form = new FormData();
  form.append("chat_id", chatId);
  form.append("caption", caption.slice(0, 1000));
  form.append("document", new Blob([gz], { type: "application/gzip" }), backupFileName());

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
      method: "POST", body: form, signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Telegram answered ${res.status}: ${body.slice(0, 200)}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

let running = false;

/** Make a backup and send it to Telegram. Never throws. */
export async function runDailyBackup(db: Db, force = false): Promise<"sent" | "skipped" | "failed"> {
  if (running) return "skipped";
  running = true;
  try {
    await ensureLog(db);
    if (!force) {
      if (Date.now() - (await lastGoodBackupAt(db)) < DAY_MS - 5 * 60_000) return "skipped";
      // After a failure, wait 6 hours before trying again, so a broken setup alerts a few times a day, not every hour
      if (Date.now() - (await lastFailedBackupAt(db)) < 6 * 60 * 60_000) return "skipped";
    }
    let size = 0;
    try {
      const b = await makeBackup(db);
      size = b.gz.length;
      const caption = [
        "🗄 Daily backup — Deve",
        `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`,
        `${b.users} users, ${b.words} words, ${(b.gz.length / 1024).toFixed(0)} KB`,
        await wordStatsReport("backup").then((r) => `Since the last backup: ${r.short}`).catch(() => ""),
        "Keep this file private: it has users' emails.",
      ].join("\n");
      await sendToTelegram(b.gz, caption);
      await logBackup(db, size, true, "telegram");
      console.log(`[backup] sent ${size} bytes to Telegram`);
      return "sent";
    } catch (e: any) {
      const msg = e?.message || String(e);
      await logBackup(db, size, false, msg).catch(() => {});
      report({ kind: "server_error", message: `Daily backup failed: ${msg}`, page: "backup" });
      return "failed";
    }
  } catch (e: any) {
    console.error("[backup] could not run:", e?.message || e);
    return "failed";
  } finally {
    running = false;
  }
}

/** Check every hour; back up when the last good copy is a day old. */
export function startBackupLoop(db: Db): ReturnType<typeof setInterval> | null {
  if (!backupsSupported() || process.env.BACKUP_TO_TELEGRAM !== "1") return null;
  // A short wait after start-up, so a restart loop cannot send a flood of files
  setTimeout(() => void runDailyBackup(db), 2 * 60_000).unref?.();
  const timer = setInterval(() => void runDailyBackup(db), CHECK_EVERY_MS);
  timer.unref?.();
  return timer;
}
