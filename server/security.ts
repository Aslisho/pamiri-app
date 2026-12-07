import type { Request, Response } from "express";
import type { User } from "@shared/schema";
import { reportServerError } from "./monitor";
import { createHash } from "crypto";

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

/**
 * Counts only failures (wrong password, wrong reset code). `blocked` answers
 * true once a key has failed `limit` times inside the window; successes are
 * never counted, so a user who types the right password is never slowed down.
 */
export function makeFailureCounter(limit: number, windowMs: number) {
  const fails = new Map<string, number[]>();
  const timer = setInterval(() => {
    const now = Date.now();
    fails.forEach((list, key) => {
      const fresh = list.filter((t) => now - t < windowMs);
      if (fresh.length === 0) fails.delete(key);
      else fails.set(key, fresh);
    });
  }, Math.max(windowMs, 60_000));
  timer.unref?.();
  const recent = (key: string) => (fails.get(key) || []).filter((t) => Date.now() - t < windowMs);
  return {
    blocked: (key: string) => recent(key).length >= limit,
    fail: (key: string) => {
      const list = recent(key);
      list.push(Date.now());
      fails.set(key, list);
    },
    clear: (key: string) => {
      fails.delete(key);
    },
  };
}

/** Escape text before putting it inside an HTML email. */
export function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** sha256 hashes ('sha256-…') of the inline <script> blocks in an HTML page, for the CSP. */
export function inlineScriptHashes(html: string): string[] {
  const out: string[] = [];
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (!m[1].trim()) continue;
    out.push(`'sha256-${createHash("sha256").update(m[1], "utf8").digest("base64")}'`);
  }
  return out;
}

/**
 * Content Security Policy: the page may only run its own scripts (plus the
 * known inline theme script), load fonts from Google Fonts, and talk to its
 * own server. This stops injected scripts from running or sending data away.
 */
export function buildCsp(scriptHashes: string[]): string {
  return [
    "default-src 'self'",
    `script-src 'self' ${scriptHashes.join(" ")}`.trim(),
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * Refuse changes (POST, PUT, DELETE…) to /api that a browser sends from
 * another website. Session cookies are SameSite=Lax already; this is a second
 * lock on the same door (cross-site request forgery).
 */
export function sameOriginGuard(allowedOrigin?: string) {
  return (req: Request, res: Response, next: () => void) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
    if (!req.path.startsWith("/api/")) return next();
    const site = req.headers["sec-fetch-site"];
    const origin = req.headers.origin;
    if (typeof origin === "string" && origin && origin !== "null") {
      if (allowedOrigin && origin === allowedOrigin) return next();
      let host = "";
      try {
        host = new URL(origin).host;
      } catch {
        /* bad origin: refused below */
      }
      const reqHost = req.headers["x-forwarded-host"] || req.headers.host;
      if (host && host === reqHost) return next();
      return res.status(403).json({ error: "Запрос с другого сайта отклонён" });
    }
    if (site === "cross-site" && !allowedOrigin) {
      return res.status(403).json({ error: "Запрос с другого сайта отклонён" });
    }
    return next();
  };
}
