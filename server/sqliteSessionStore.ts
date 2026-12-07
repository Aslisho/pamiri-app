import session from "express-session";
import Database from "better-sqlite3";

/**
 * express-session store kept in the same SQLite file as the app's data.
 * Sessions survive restarts (for example when Fly stops an idle machine),
 * so users are not logged out every time the server sleeps.
 */
export class SqliteSessionStore extends session.Store {
  private db: Database.Database;
  private ttlMs: number;

  constructor(dbPath: string, ttlMs = 30 * 24 * 60 * 60 * 1000) {
    super();
    this.ttlMs = ttlMs;
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, sess TEXT NOT NULL, expires INTEGER NOT NULL)",
    );
    this.db.exec("CREATE INDEX IF NOT EXISTS sessions_expires ON sessions (expires)");
    const timer = setInterval(() => this.prune(), 60 * 60 * 1000);
    timer.unref?.();
  }

  private expiryOf(sess: session.SessionData): number {
    const maxAge = sess?.cookie?.maxAge;
    return Date.now() + (typeof maxAge === "number" ? maxAge : this.ttlMs);
  }

  private prune() {
    try {
      this.db.prepare("DELETE FROM sessions WHERE expires < ?").run(Date.now());
    } catch (e) {
      console.error("Session prune failed:", (e as Error).message);
    }
  }

  get(sid: string, cb: (err: any, session?: session.SessionData | null) => void) {
    try {
      const row = this.db.prepare("SELECT sess, expires FROM sessions WHERE sid = ?").get(sid) as
        | { sess: string; expires: number }
        | undefined;
      if (!row) return cb(null, null);
      if (row.expires < Date.now()) {
        this.db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
        return cb(null, null);
      }
      cb(null, JSON.parse(row.sess));
    } catch (e) {
      cb(e);
    }
  }

  set(sid: string, sess: session.SessionData, cb?: (err?: any) => void) {
    try {
      this.db
        .prepare(
          "INSERT INTO sessions (sid, sess, expires) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires = excluded.expires",
        )
        .run(sid, JSON.stringify(sess), this.expiryOf(sess));
      cb?.();
    } catch (e) {
      cb?.(e);
    }
  }

  destroy(sid: string, cb?: (err?: any) => void) {
    try {
      this.db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
      cb?.();
    } catch (e) {
      cb?.(e);
    }
  }

  /** Sign a user out everywhere, except the session `keepSid` (if given). */
  destroyByUser(userId: string, keepSid?: string): number {
    const r = this.db
      .prepare("DELETE FROM sessions WHERE json_extract(sess, '$.userId') = ? AND sid != ?")
      .run(userId, keepSid ?? "");
    return r.changes;
  }

  touch(sid: string, sess: session.SessionData, cb?: (err?: any) => void) {
    try {
      this.db.prepare("UPDATE sessions SET expires = ? WHERE sid = ?").run(this.expiryOf(sess), sid);
      cb?.();
    } catch (e) {
      cb?.(e);
    }
  }
}
