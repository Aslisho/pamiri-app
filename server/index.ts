import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import session from "express-session";
import { randomBytes } from "crypto";
import connectPgSimple from "connect-pg-simple";
import pg from "pg";
import { join } from "path";
import { SqliteSessionStore } from "./sqliteSessionStore";
import compression from "compression";
import { installProcessHandlers, reportServerError } from "./monitor";
import { buildCsp, inlineScriptHashes, sameOriginGuard } from "./security";
import { setSessionEnder } from "./sessions";
import fs from "fs";
import { englishMessages } from "./messagesEn";

// Report crashes anywhere in the process, not only inside requests
installProcessHandlers();

const app = express();
// Do not tell visitors which server software runs the site
app.disable("x-powered-by");
const httpServer = createServer(app);

// gzip responses: the app's JavaScript is ~3x smaller over slow mobile networks
app.use(compression());

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

// ─── Body parsing ────────────────────────────────────────────────────────────
app.use(
  express.json({
    limit: "100kb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);
// (No form-encoded bodies: the app only sends JSON, and accepting forms would
// make it easier for another website to post into the API.)

// ─── Security headers ───────────────────────────────────────────────────────
const isProduction = process.env.NODE_ENV === "production";
let csp: string | null = null;
if (isProduction) {
  // The built page has one small inline script (the theme); allow exactly it
  try {
    const html = fs.readFileSync(join(__dirname, "public", "index.html"), "utf8");
    csp = buildCsp(inlineScriptHashes(html));
  } catch (e: any) {
    console.error("Could not read index.html for the Content Security Policy:", e?.message);
    csp = buildCsp([]);
  }
}
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  // The old browser XSS filter causes more harm than good; the CSP replaces it
  res.setHeader("X-XSS-Protection", "0");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  if (csp) res.setHeader("Content-Security-Policy", csp);
  if (isProduction && req.secure) {
    // Browsers remember to use https only for this site for a year
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (req.path.startsWith("/api/")) {
    // Answers with personal data must not be kept in shared caches (proxies)
    res.setHeader("Cache-Control", "private, no-cache");
  }
  next();
});

// ─── CORS (only if CORS_ORIGIN is set) ──────────────────────────────────────
const corsOrigin = process.env.CORS_ORIGIN;
if (corsOrigin) {
  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", corsOrigin);
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    if (req.method === "OPTIONS") return res.sendStatus(200);
    next();
  });
}

// ─── Session ─────────────────────────────────────────────────────────────────
if (!process.env.SESSION_SECRET) {
  if (process.env.NODE_ENV === "production") {
    console.error("FATAL: SESSION_SECRET environment variable must be set in production.");
    process.exit(1);
  }
  console.warn("⚠ No SESSION_SECRET set. Sessions won't persist across restarts.");
}
const sessionSecret = process.env.SESSION_SECRET || randomBytes(32).toString("hex");

let sessionStore: session.Store | undefined;

if (process.env.DATABASE_URL) {
  const PgStore = connectPgSimple(session);
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL?.includes("render.com")
      ? { rejectUnauthorized: false }
      : undefined,
  });
  sessionStore = new PgStore({ pool, createTableIfMissing: true });
  setSessionEnder(async (userId, keepSid) => {
    const r = await pool.query(
      `DELETE FROM "session" WHERE sess->>'userId' = $1 AND sid <> $2`,
      [userId, keepSid ?? ""],
    );
    return r.rowCount ?? 0;
  });
} else {
  // Keep sessions in the same SQLite file as the data, so logins survive
  // restarts (an in-memory store logged everyone out whenever the server slept).
  const dbPath = process.env.DATABASE_PATH || join(process.cwd(), "deve.db");
  const store = new SqliteSessionStore(dbPath);
  sessionStore = store;
  setSessionEnder(async (userId, keepSid) => store.destroyByUser(userId, keepSid));
}

app.set("trust proxy", 1);

// Messages in English for people who use the app in English
app.use(englishMessages);

// Changes to the API must come from this site's own pages
app.use(sameOriginGuard(corsOrigin));

app.use(
  session({
    store: sessionStore,
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      // COOKIE_INSECURE=1 is only for local/CI testing over plain http
      secure: process.env.NODE_ENV === "production" && process.env.COOKIE_INSECURE !== "1",
      httpOnly: true,
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
      sameSite: "lax",
    },
  }),
);

// ─── Logging ─────────────────────────────────────────────────────────────────
export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      log(`${req.method} ${path} ${res.statusCode} in ${duration}ms`);
    }
  });

  next();
});

// ─── Routes & startup ────────────────────────────────────────────────────────
(async () => {
  await registerRoutes(httpServer, app);

  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) reportServerError(err, `${req.method} ${req.originalUrl}`, req.session?.userId ?? null);

    if (process.env.NODE_ENV !== "production") {
      console.error("Internal Server Error:", err);
    } else {
      console.error("Internal Server Error:", err.message);
    }

    if (res.headersSent) {
      return next(err);
    }

    return res.status(status).json({ error: "Internal Server Error" });
  });

  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen(
    {
      port,
      host: "0.0.0.0",
      // reusePort is Linux-only; skip on Windows to avoid ENOTSUP
      ...(process.platform !== "win32" ? { reusePort: true } : {}),
    },
    () => {
      log(`serving on port ${port}`);
    },
  );

  // ─── Graceful shutdown ───────────────────────────────────────────
  const shutdown = () => {
    log("Shutting down gracefully...");
    httpServer.close(() => {
      log("HTTP server closed");
      process.exit(0);
    });
    // Force exit after 10 seconds
    setTimeout(() => process.exit(1), 10_000);
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
})();
