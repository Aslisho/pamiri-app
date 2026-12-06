import type { Request, Response } from "express";
import type { User } from "@shared/schema";
import { reportServerError } from "./monitor";

/**
 * The signed-in user's own record: everything except the password hash.
 * Use only when the response goes to the user it describes (or a moderator).
 */
export function safeUser(u: User): Omit<User, "password"> {
  const { password: _pw, ...rest } = u;
  return rest;
}

/**
 * What anyone may see about another user: no password hash, no email.
 */
export function publicUser(u: User): Omit<User, "password" | "email"> {
  const { password: _pw, email: _email, ...rest } = u;
  return rest;
}

/**
 * Usernames that become moderators, from the MODERATOR_USERNAMES environment
 * variable (comma separated). Nothing is hard-coded, so a stranger cannot
 * become a moderator by registering a known name on a fresh database.
 */
export function moderatorUsernames(): Set<string> {
  return new Set(
    (process.env.MODERATOR_USERNAMES || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isModeratorUsername(username: string): boolean {
  return moderatorUsernames().has(username.trim().toLowerCase());
}

/**
 * Small in-memory sliding-window rate limiter.
 * Returns a function that answers true when `key` has gone over the limit.
 */
export function makeRateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  // Periodic cleanup so the map cannot grow without bound
  const timer = setInterval(() => {
    const now = Date.now();
    hits.forEach((list, key) => {
      const fresh = list.filter((t) => now - t < windowMs);
      if (fresh.length === 0) hits.delete(key);
      else hits.set(key, fresh);
    });
  }, Math.max(windowMs, 60_000));
  timer.unref?.();

  return (key: string): boolean => {
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (list.length >= limit) {
      hits.set(key, list);
      return true;
    }
    list.push(now);
    hits.set(key, list);
    return false;
  };
}

/**
 * A quota that only counts what you record: check `full(key)` before an
 * action and call `add(key)` after it succeeds. Used for sign-ups, so typos
 * and "name taken" answers don't use up a whole network's allowance.
 */
export function makeQuota(limit: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  const fresh = (key: string, now: number) => (hits.get(key) || []).filter((t) => now - t < windowMs);
  const timer = setInterval(() => {
    const now = Date.now();
    hits.forEach((_list, key) => {
      const f = fresh(key, now);
      if (f.length === 0) hits.delete(key);
      else hits.set(key, f);
    });
  }, Math.max(windowMs, 60_000));
  timer.unref?.();
  return {
    full: (key: string) => fresh(key, Date.now()).length >= limit,
    add: (key: string) => {
      const now = Date.now();
      hits.set(key, [...fresh(key, now), now]);
    },
  };
}

export function clientIp(req: Request): string {
  // On Fly.io a request passes through more than one Fly proxy, so req.ip can be
  // a Fly proxy address shared by many users. Fly puts the real visitor's
  // address in Fly-Client-IP; prefer it.
  const fly = req.headers["fly-client-ip"];
  if (typeof fly === "string" && fly.trim()) return fly.trim();
  return req.ip || req.socket.remoteAddress || "unknown";
}

/**
 * Answer a failed request without leaking internals.
 * Validation errors (zod) keep their user-facing message; anything else is
 * logged on the server and answered with a generic text.
 */
export function sendError(res: Response, e: any, fallbackStatus = 500) {
  if (e?.name === "ZodError") {
    return res.status(400).json({ error: e.errors?.[0]?.message || "Ошибка валидации" });
  }
  console.error("Request failed:", e?.message || e);
  if (fallbackStatus >= 500) reportServerError(e, `${res.req?.method ?? ""} ${res.req?.originalUrl ?? ""}`.trim() || "request");
  return res
    .status(fallbackStatus)
    .json({ error: fallbackStatus === 400 ? "Некорректный запрос" : "Внутренняя ошибка сервера" });
}

/** Regenerate the session (prevents session fixation), then sign the user in. */
export function signIn(req: Request, user: User): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = user.id;
      req.session.role = user.role;
      req.session.save((err2) => (err2 ? reject(err2) : resolve()));
    });
  });
}
