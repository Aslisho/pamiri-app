// The "Cyrillic for everyone" switch: once a native speaker approves the
// Latin → Cyrillic letter table (shared/cyrillic.ts), a moderator turns it on
// and learners who chose Cyrillic see every word converted automatically.
// Kept in app_settings; off until a moderator turns it on.
import type { Express, Request, Response, NextFunction } from "express";
import { storage } from "./storage";
import { CYRILLIC_TABLE_VERSION } from "@shared/cyrillic";

const KEY = "cyrillic_auto";

export interface CyrillicSetting {
  on: boolean;
  /** Table version that was approved when it was turned on */
  version: number | null;
  by: string | null;
  at: string | null;
  /** Who approved the letter table (as the moderator typed it) */
  approvedBy: string | null;
}

const OFF: CyrillicSetting = { on: false, version: null, by: null, at: null, approvedBy: null };
let cache: CyrillicSetting | null = null;

export async function cyrillicSetting(): Promise<CyrillicSetting> {
  if (cache) return cache;
  try {
    const rows = await storage.sqlAll("SELECT value FROM app_settings WHERE key = ?", [KEY]);
    cache = rows[0] ? { ...OFF, ...JSON.parse(rows[0].value) } : { ...OFF };
  } catch {
    cache = { ...OFF };
  }
  return cache!;
}

/** True when words should be converted to Cyrillic automatically */
export async function autoCyrillicOn(): Promise<boolean> {
  const s = await cyrillicSetting();
  // A table changed since it was approved needs approving again
  return s.on && s.version === CYRILLIC_TABLE_VERSION;
}

async function save(next: CyrillicSetting) {
  const value = JSON.stringify(next);
  const n = await storage.sqlRun("UPDATE app_settings SET value = ? WHERE key = ?", [value, KEY]);
  if (n === 0) await storage.sqlRun("INSERT INTO app_settings (key, value) VALUES (?, ?)", [KEY, value]);
  cache = next;
}

export function registerCyrillicRoutes(app: Express, { requireModerator }: { requireModerator: (req: Request, res: Response, next: NextFunction) => unknown }) {
  // Everyone: is automatic Cyrillic on?
  app.get("/api/script", async (_req, res) => {
    res.json({ autoCyrillic: await autoCyrillicOn(), tableVersion: CYRILLIC_TABLE_VERSION });
  });

  // Moderator: the switch and who approved the table
  app.get("/api/mod/cyrillic", requireModerator, async (_req, res) => {
    res.json({ ...(await cyrillicSetting()), tableVersion: CYRILLIC_TABLE_VERSION, active: await autoCyrillicOn() });
  });

  app.put("/api/mod/cyrillic", requireModerator, async (req, res) => {
    const on = req.body?.on === true;
    const approvedBy = typeof req.body?.approvedBy === "string" ? req.body.approvedBy.trim().slice(0, 120) : "";
    if (on && !approvedBy) {
      return res.status(400).json({ error: "Напишите, кто из носителей языка проверил таблицу букв" });
    }
    const user = await storage.getUser(req.session.userId!);
    const next: CyrillicSetting = on
      ? { on: true, version: CYRILLIC_TABLE_VERSION, by: user?.username ?? null, at: new Date().toISOString(), approvedBy }
      : { ...(await cyrillicSetting()), on: false, by: user?.username ?? null, at: new Date().toISOString() };
    await save(next);
    console.log(`Cyrillic: automatic conversion ${on ? "on" : "off"} (table v${CYRILLIC_TABLE_VERSION}) by ${next.by}${on ? `, approved by ${approvedBy}` : ""}`);
    res.json({ ...next, tableVersion: CYRILLIC_TABLE_VERSION, active: await autoCyrillicOn() });
  });
}
