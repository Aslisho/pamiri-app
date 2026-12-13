import {
  type User, type InsertUser,
  type Word, type InsertWord,
  type UserProgress, type InsertProgress,
  type WordVote, type InsertVote,
  type XpLog, type InsertXpLog,
  type Badge, type InsertBadge,
  type NewsItem, type InsertNews,
  type PendingWordReview,
  type WordSuggestion, type InsertSuggestion,
  type SuggestionVote, type InsertSuggestionVote,
  CATEGORY_UNLOCKS, getLevelFromXp,
} from "@shared/schema";
import { randomUUID, createHash } from "crypto";
import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import Database from "better-sqlite3";
import pg from "pg";
import { isModeratorUsername } from "./security";
const { Pool } = pg;

export interface IStorage {
  // Users
  createUser(user: InsertUser, passwordHash?: string): Promise<User>;
  getUser(id: string): Promise<User | undefined>;
  setUserRoleByUsername(username: string, role: string): Promise<void>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getPasswordHash(userId: string): Promise<string | null>;
  setPasswordHash(userId: string, passwordHash: string): Promise<void>;
  setUserEmail(userId: string, email: string): Promise<void>;
  updateUserXp(id: string, xp: number): Promise<User | undefined>;
  updateUserStreak(id: string): Promise<User | undefined>;
  updateUserPreferences(id: string, lang: string, script: string): Promise<User | undefined>;
  getLeaderboard(): Promise<User[]>;

  // Words
  getAllVerifiedWords(): Promise<Word[]>;
  getWordsByCategory(category: string): Promise<Word[]>;
  getUnverifiedWords(): Promise<Word[]>;
  getWordById(id: number): Promise<Word | undefined>;
  createWord(word: InsertWord): Promise<Word>;
  approveWord(id: number): Promise<Word | undefined>;
  rejectWord(id: number): Promise<boolean>;
  getUnlockedWordsForUser(userId: string): Promise<Word[]>;
  getCategoriesWithUnlockInfo(userId: string): Promise<Array<{ category: string; wordCount: number; unlocked: boolean; level: number; xpRequired: number }>>;

  // Progress
  getUserProgress(userId: string): Promise<UserProgress[]>;
  getProgressForWord(userId: string, wordId: number): Promise<UserProgress | undefined>;
  recordAnswer(userId: string, wordId: number, correct: boolean): Promise<UserProgress>;

  // Votes
  createVote(vote: InsertVote): Promise<WordVote>;
  getVotesForWord(wordId: number): Promise<WordVote[]>;
  getPendingCommunityWords(userId: string, includeVoted?: boolean): Promise<PendingWordReview[]>;

  // XP Log
  createXpLog(entry: InsertXpLog): Promise<XpLog>;
  getXpLogForUser(userId: string): Promise<XpLog[]>;

  // Badges
  createBadge(badge: InsertBadge): Promise<Badge>;
  getBadgesForUser(userId: string): Promise<Badge[]>;
  hasBadge(userId: string, badgeType: string): Promise<boolean>;

  // Admin: Users
  getAllUsers(): Promise<User[]>;
  deleteUser(id: string): Promise<boolean>;

  // Admin: All words (verified + unverified)
  getAllWords(): Promise<Word[]>;
  deleteWord(id: number): Promise<boolean>;

  // News
  createNews(news: InsertNews): Promise<NewsItem>;
  getAllNews(): Promise<NewsItem[]>;
  deleteNews(id: number): Promise<boolean>;

  // Word Suggestions
  createSuggestion(suggestion: InsertSuggestion): Promise<WordSuggestion>;
  getSuggestionsForWord(wordId: number): Promise<WordSuggestion[]>;
  getSuggestionById(id: number): Promise<WordSuggestion | undefined>;
  createSuggestionVote(vote: InsertSuggestionVote): Promise<SuggestionVote>;
  getSuggestionVotesForSuggestion(suggestionId: number): Promise<SuggestionVote[]>;
  approveSuggestion(id: number): Promise<Word | undefined>;
  rejectSuggestion(id: number): Promise<boolean>;
  getAllPendingSuggestions(): Promise<(WordSuggestion & { originalWord?: Word })[]>;

  // Raw SQL for features shared by both databases. Use ? placeholders.
  sqlAll(sql: string, params?: unknown[]): Promise<any[]>;
  sqlRun(sql: string, params?: unknown[]): Promise<number>;
}

function toPgPlaceholders(sql: string): string {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
}

// ─── Seed words (seed_words.json) ───────────────────────────────────────────
//
// seed_words.json is the starting word list. On start the server brings the
// database in line with it, but only when the file itself has changed since
// the last start, and never for a word a person has corrected (an approved
// correction sets words.edited_at). Each seed word remembers which seed entry
// it came from in words.seed_key, so a correction that changes the English
// meaning no longer makes the word look "removed from the seed file".
// Before this, every release reverted approved corrections (7 Dec 2026).

const SEED_SOURCES_SQL = "('zarubin', 'manual')";

export function seedKeyOf(e: { english: string; category: string; source?: string }): string {
  return `${e.english}|${e.category}|${e.source || "zarubin"}`;
}

export function readSeedFile(): { data: any[]; hash: string } {
  const raw = readFileSync(join(process.cwd(), "seed_words.json"), "utf-8");
  return { data: JSON.parse(raw), hash: createHash("sha256").update(raw).digest("hex") };
}

function seedFieldsDiffer(row: any, entry: any): boolean {
  return row.latin_pamiri !== entry.latin_pamiri
    || (row.cyrillic_pamiri || "") !== (entry.cyrillic_pamiri || "")
    || row.russian !== entry.russian
    || (row.tajik || "") !== (entry.tajik || "");
}

/**
 * Words people have worked on: a correction was suggested, or the word has
 * versions in its history. The seed sync never deletes these (8 Dec 2026).
 */
const WORKED_ON_SQL = "SELECT word_id FROM word_suggestions UNION SELECT word_id FROM word_versions";
const WORKED_ON_FALLBACK_SQL = "SELECT word_id FROM word_suggestions"; // before word_versions exists

/** One-time job: re-apply approved corrections that earlier releases reverted. */
const RESTORE_FLAG = "restored_approved_corrections_v1";
/** Second pass: corrections whose word the first pass could not find (also matches by Shugni spelling). */
const RESTORE_FLAG_V2 = "restored_orphaned_corrections_v2";

// ─── PostgreSQL Storage ─────────────────────────────────────────────────────

export class PostgresStorage implements IStorage {
  private pool: pg.Pool;
  private initialized: Promise<void>;

  constructor() {
    this.pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL?.includes("render.com")
        ? { rejectUnauthorized: false }
        : undefined,
    });
    this.pool.on("error", (err) => {
      console.error("Unexpected PostgreSQL pool error:", err.message);
    });
    this.initialized = this.init();
  }

  private async init() {
    await this.initTables();
    await this.loadSeedData();
    await this.markSeedOrigins();
    await this.restoreApprovedCorrectionsOnce(RESTORE_FLAG, false);
    await this.restoreApprovedCorrectionsOnce(RESTORE_FLAG_V2, true);
    await this.updateSeedData();
  }

  async ready() {
    await this.initialized;
  }

  async sqlAll(sql: string, params: unknown[] = []): Promise<any[]> {
    const { rows } = await this.pool.query(toPgPlaceholders(sql), params as any[]);
    return rows;
  }

  async sqlRun(sql: string, params: unknown[] = []): Promise<number> {
    const result = await this.pool.query(toPgPlaceholders(sql), params as any[]);
    return result.rowCount ?? 0;
  }

  private async initTables() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL DEFAULT '',
        preferred_language TEXT NOT NULL DEFAULT 'ru',
        preferred_script TEXT NOT NULL DEFAULT 'latin',
        role TEXT NOT NULL DEFAULT 'user',
        total_xp INTEGER NOT NULL DEFAULT 0,
        level INTEGER NOT NULL DEFAULT 1,
        current_streak INTEGER NOT NULL DEFAULT 0,
        longest_streak INTEGER NOT NULL DEFAULT 0,
        last_active_date TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS words (
        id SERIAL PRIMARY KEY,
        latin_pamiri TEXT NOT NULL,
        cyrillic_pamiri TEXT NOT NULL DEFAULT '',
        english TEXT NOT NULL,
        russian TEXT NOT NULL,
        tajik TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'community',
        added_by_user_id TEXT,
        verified INTEGER NOT NULL DEFAULT 0,
        upvotes_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_progress (
        id SERIAL PRIMARY KEY,
        user_id TEXT NOT NULL,
        word_id INTEGER NOT NULL,
        correct_count INTEGER NOT NULL DEFAULT 0,
        incorrect_count INTEGER NOT NULL DEFAULT 0,
        mastery_level INTEGER NOT NULL DEFAULT 0,
        last_reviewed_at TEXT,
        UNIQUE(user_id, word_id)
      );

      CREATE TABLE IF NOT EXISTS word_votes (
        id SERIAL PRIMARY KEY,
        word_id INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        vote_type TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(word_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS xp_logs (
        id SERIAL PRIMARY KEY,
        user_id TEXT NOT NULL,
        action_type TEXT NOT NULL,
        xp_earned INTEGER NOT NULL,
        details TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS badges (
        id SERIAL PRIMARY KEY,
        user_id TEXT NOT NULL,
        badge_type TEXT NOT NULL,
        earned_at TEXT NOT NULL,
        UNIQUE(user_id, badge_type)
      );

      CREATE TABLE IF NOT EXISTS news (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        author_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS word_suggestions (
        id SERIAL PRIMARY KEY,
        word_id INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        latin_pamiri TEXT NOT NULL,
        cyrillic_pamiri TEXT NOT NULL DEFAULT '',
        english TEXT NOT NULL,
        russian TEXT NOT NULL,
        upvotes_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS suggestion_votes (
        id SERIAL PRIMARY KEY,
        suggestion_id INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        vote_type TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(suggestion_id, user_id)
      );
    `);

    // Add password_hash column if it doesn't exist (migration for existing DBs)
    await this.pool.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'users' AND column_name = 'password_hash'
        ) THEN
          ALTER TABLE users ADD COLUMN password_hash TEXT;
        END IF;
      END $$;
    `);

    // Add email column if it doesn't exist
    await this.pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT UNIQUE`);

    // Add tajik column if it doesn't exist (migration for existing DBs)
    await this.pool.query(`ALTER TABLE words ADD COLUMN IF NOT EXISTS tajik TEXT NOT NULL DEFAULT ''`);
    // Which seed entry a word came from, and when a person last corrected it
    await this.pool.query(`ALTER TABLE words ADD COLUMN IF NOT EXISTS seed_key TEXT`);
    await this.pool.query(`ALTER TABLE words ADD COLUMN IF NOT EXISTS edited_at TEXT`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);

    // Create indexes (using IF NOT EXISTS)
    await this.pool.query(`CREATE INDEX IF NOT EXISTS idx_words_category ON words(category)`);
    await this.pool.query(`CREATE INDEX IF NOT EXISTS idx_words_verified ON words(verified)`);
    await this.pool.query(`CREATE INDEX IF NOT EXISTS idx_progress_user ON user_progress(user_id)`);
    await this.pool.query(`CREATE INDEX IF NOT EXISTS idx_xp_logs_user ON xp_logs(user_id)`);
    await this.pool.query(`CREATE INDEX IF NOT EXISTS idx_badges_user ON badges(user_id)`);
    await this.pool.query(`CREATE INDEX IF NOT EXISTS idx_users_xp ON users(total_xp DESC)`);
    await this.pool.query(`CREATE INDEX IF NOT EXISTS idx_votes_word ON word_votes(word_id)`);
    await this.pool.query(`CREATE INDEX IF NOT EXISTS idx_votes_user ON word_votes(user_id)`);
    await this.pool.query(`CREATE INDEX IF NOT EXISTS idx_suggestions_word ON word_suggestions(word_id)`);
    await this.pool.query(`CREATE INDEX IF NOT EXISTS idx_suggestion_votes_suggestion ON suggestion_votes(suggestion_id)`);
  }

  private async loadSeedData() {
    const { rows } = await this.pool.query("SELECT COUNT(*) as c FROM words");
    if (parseInt(rows[0].c) > 0) return;

    try {
      const seedPath = join(process.cwd(), "seed_words.json");
      const data = JSON.parse(readFileSync(seedPath, "utf-8"));
      const now = new Date().toISOString();

      // Batch insert seed words
      for (const entry of data) {
        await this.pool.query(
          `INSERT INTO words (latin_pamiri, cyrillic_pamiri, english, russian, tajik, category, source, added_by_user_id, verified, upvotes_count, created_at, seed_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, 1, 0, $8, $9)`,
          [
            entry.latin_pamiri,
            entry.cyrillic_pamiri || "",
            entry.english,
            entry.russian,
            entry.tajik || "",
            entry.category,
            entry.source || "zarubin",
            now,
            seedKeyOf(entry),
          ]
        );
      }
      console.log(`Loaded ${data.length} seed words into database`);
    } catch (e) {
      console.error("Failed to load seed data:", e);
    }
  }

  /** Remember each seed word's seed entry, and mark words people corrected. */
  private async markSeedOrigins() {
    try {
      await this.pool.query(
        `UPDATE words SET seed_key = english || '|' || category || '|' || source
         WHERE seed_key IS NULL AND source IN ${SEED_SOURCES_SQL}`
      );
      await this.pool.query(
        `UPDATE words SET edited_at = $1
         WHERE edited_at IS NULL AND id IN (SELECT word_id FROM word_suggestions WHERE status = 'approved')`,
        [new Date().toISOString()]
      );
    } catch (e) {
      console.error("Failed to mark seed words:", e);
    }
  }

  private async restoreApprovedCorrectionsOnce(flagKey: string, orphansOnly: boolean) {
    try {
      const flag = await this.pool.query(`SELECT value FROM app_meta WHERE key = $1`, [flagKey]);
      if (flag.rows.length) return;
      const { rows: approved } = await this.pool.query(
        `SELECT * FROM word_suggestions WHERE status = 'approved' ORDER BY id`
      );
      const now = new Date().toISOString();
      let restored = 0;
      for (const s of approved) {
        let { rows: [word] } = await this.pool.query(`SELECT * FROM words WHERE id = $1`, [s.word_id]);
        if (word && orphansOnly) continue;
        if (!word) {
          // The word was deleted and re-added by a release: find the re-added copy
          let { rows: c } = await this.pool.query(
            `SELECT * FROM words WHERE source IN ${SEED_SOURCES_SQL} AND LOWER(english) = LOWER($1)`, [s.english]);
          if (c.length !== 1) {
            ({ rows: c } = await this.pool.query(
              `SELECT * FROM words WHERE source IN ${SEED_SOURCES_SQL} AND LOWER(russian) = LOWER($1)`, [s.russian]));
          }
          if (c.length !== 1) {
            ({ rows: c } = await this.pool.query(
              `SELECT * FROM words WHERE source IN ${SEED_SOURCES_SQL} AND LOWER(latin_pamiri) = LOWER($1)`, [s.latin_pamiri]));
          }
          if (c.length !== 1) {
            console.log(`Restore: could not find the word for approved correction ${s.id} (${s.latin_pamiri} = ${s.english}); left as is`);
            continue;
          }
          word = c[0];
          await this.pool.query(`UPDATE word_suggestions SET word_id = $1 WHERE word_id = $2`, [word.id, s.word_id]);
          await this.pool.query(
            `UPDATE user_progress SET word_id = $1 WHERE word_id = $2
             AND user_id NOT IN (SELECT user_id FROM user_progress WHERE word_id = $1)`, [word.id, s.word_id]);
        }
        const changed = word.latin_pamiri !== s.latin_pamiri || word.cyrillic_pamiri !== s.cyrillic_pamiri
          || word.english !== s.english || word.russian !== s.russian;
        await this.pool.query(
          `UPDATE words SET latin_pamiri = $1, cyrillic_pamiri = $2, english = $3, russian = $4, edited_at = COALESCE(edited_at, $5) WHERE id = $6`,
          [s.latin_pamiri, s.cyrillic_pamiri, s.english, s.russian, now, word.id]
        );
        if (changed) {
          restored++;
          console.log(`Restore: word ${word.id} ${word.latin_pamiri} (${word.english}) -> ${s.latin_pamiri} (${s.english})`);
        }
      }
      await this.pool.query(`INSERT INTO app_meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`, [flagKey, now]);
      console.log(`Restore: re-applied ${restored} of ${approved.length} approved corrections`);
    } catch (e) {
      console.error("Failed to restore approved corrections:", e);
    }
  }

  private async updateSeedData() {
    try {
      const { data, hash } = readSeedFile();
      const meta = await this.pool.query(`SELECT value FROM app_meta WHERE key = 'seed_hash'`);
      if (meta.rows[0]?.value === hash) return; // seed file unchanged since the last start

      const { rows } = await this.pool.query(
        `SELECT id, seed_key, edited_at, latin_pamiri, cyrillic_pamiri, russian, tajik FROM words WHERE source IN ${SEED_SOURCES_SQL}`
      );
      const byKey = new Map<string, any>();
      for (const r of rows) if (r.seed_key) byKey.set(r.seed_key, r);
      const seedKeys = new Set(data.map(seedKeyOf));
      const now = new Date().toISOString();
      let updated = 0, inserted = 0, deleted = 0, kept = 0;
      let workedOn: Set<number>;
      try { workedOn = new Set((await this.pool.query(WORKED_ON_SQL)).rows.map((r: any) => Number(r.word_id))); }
      catch { workedOn = new Set((await this.pool.query(WORKED_ON_FALLBACK_SQL)).rows.map((r: any) => Number(r.word_id))); }

      for (const entry of data) {
        const key = seedKeyOf(entry);
        const row = byKey.get(key);
        if (!row) {
          await this.pool.query(
            `INSERT INTO words (latin_pamiri, cyrillic_pamiri, english, russian, tajik, category, source, verified, upvotes_count, created_at, seed_key)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 0, $8, $9)`,
            [entry.latin_pamiri, entry.cyrillic_pamiri || "", entry.english, entry.russian, entry.tajik || "", entry.category, entry.source || "zarubin", now, key]
          );
          inserted++;
        } else if (seedFieldsDiffer(row, entry)) {
          if (row.edited_at) { kept++; continue; } // a person corrected it: theirs wins
          await this.pool.query(
            `UPDATE words SET latin_pamiri = $1, cyrillic_pamiri = $2, russian = $3, tajik = $4 WHERE id = $5`,
            [entry.latin_pamiri, entry.cyrillic_pamiri || "", entry.russian, entry.tajik || "", row.id]
          );
          // Keep the word's history in step: its shown dictionary version gets the same fix
          if (workedOn.has(Number(row.id))) {
            await this.pool.query(
              `UPDATE word_versions SET latin_pamiri = $1, cyrillic_pamiri = $2, russian = $3, tajik = $4 WHERE word_id = $5 AND status = 'main' AND origin = 'dictionary'`,
              [entry.latin_pamiri, entry.cyrillic_pamiri || "", entry.russian, entry.tajik || "", row.id]
            ).catch(() => {});
          }
          updated++;
        }
      }
      // Remove seed words taken out of the seed file, unless people corrected or discussed them
      for (const r of rows) {
        if (!r.seed_key || !seedKeys.has(r.seed_key)) {
          if (r.edited_at || workedOn.has(Number(r.id))) { kept++; continue; }
          await this.pool.query(`DELETE FROM words WHERE id = $1`, [r.id]);
          deleted++;
        }
      }
      await this.pool.query(
        `INSERT INTO app_meta (key, value) VALUES ('seed_hash', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [hash]);
      console.log(`Seed sync: ${updated} updated, ${inserted} added, ${deleted} removed, ${kept} corrected words kept`);
    } catch (e) {
      console.error("Failed to update seed data:", e);
    }
  }

  // ─── Row mappers ────────────────────────────────────────────────

  private rowToUser(row: any): User {
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      email: row.email ?? null,
      preferredLanguage: row.preferred_language,
      preferredScript: row.preferred_script,
      role: row.role,
      totalXp: row.total_xp,
      level: row.level,
      currentStreak: row.current_streak,
      longestStreak: row.longest_streak,
      lastActiveDate: row.last_active_date,
      createdAt: row.created_at,
      password: row.password_hash ?? undefined,
    };
  }

  static hashPassword(p: string): string {
    return createHash("sha256").update(`deve_pamiri_${p}_2024`).digest("hex");
  }

  private rowToWord(row: any): Word {
    return {
      id: row.id,
      latinPamiri: row.latin_pamiri,
      cyrillicPamiri: row.cyrillic_pamiri,
      english: row.english,
      russian: row.russian,
      tajik: row.tajik || "",
      category: row.category,
      source: row.source,
      addedByUserId: row.added_by_user_id,
      verified: !!row.verified,
      upvotesCount: row.upvotes_count,
      createdAt: row.created_at,
    };
  }

  private rowToProgress(row: any): UserProgress {
    return {
      id: row.id,
      userId: row.user_id,
      wordId: row.word_id,
      correctCount: row.correct_count,
      incorrectCount: row.incorrect_count,
      masteryLevel: row.mastery_level,
      lastReviewedAt: row.last_reviewed_at,
    };
  }

  private rowToVote(row: any): WordVote {
    return {
      id: row.id,
      wordId: row.word_id,
      userId: row.user_id,
      voteType: row.vote_type,
      createdAt: row.created_at,
    };
  }

  private rowToXpLog(row: any): XpLog {
    return {
      id: row.id,
      userId: row.user_id,
      actionType: row.action_type,
      xpEarned: row.xp_earned,
      details: row.details,
      createdAt: row.created_at,
    };
  }

  private rowToBadge(row: any): Badge {
    return {
      id: row.id,
      userId: row.user_id,
      badgeType: row.badge_type,
      earnedAt: row.earned_at,
    };
  }

  private rowToNews(row: any): NewsItem {
    return {
      id: row.id,
      title: row.title,
      content: row.content,
      authorId: row.author_id,
      createdAt: row.created_at,
    };
  }

  private rowToSuggestion(row: any): WordSuggestion {
    return {
      id: row.id,
      wordId: row.word_id,
      userId: row.user_id,
      latinPamiri: row.latin_pamiri,
      cyrillicPamiri: row.cyrillic_pamiri,
      english: row.english,
      russian: row.russian,
      upvotesCount: row.upvotes_count,
      status: row.status,
      createdAt: row.created_at,
    };
  }

  private rowToSuggestionVote(row: any): SuggestionVote {
    return {
      id: row.id,
      suggestionId: row.suggestion_id,
      userId: row.user_id,
      voteType: row.vote_type,
      createdAt: row.created_at,
    };
  }

  // ─── Users ──────────────────────────────────────────────────────

  async createUser(insert: InsertUser, passwordHash?: string): Promise<User> {
    const id = randomUUID();
    const now = new Date().toISOString();
    const role = isModeratorUsername(insert.username) ? "moderator" : "user";
    const email = insert.email || null;
    await this.pool.query(
      `INSERT INTO users (id, username, display_name, email, preferred_language, preferred_script, role, total_xp, level, current_streak, longest_streak, last_active_date, created_at, password_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 1, 0, 0, NULL, $8, $9)`,
      [id, insert.username, insert.displayName, email, insert.preferredLanguage || "ru", insert.preferredScript || "latin", role, now, passwordHash || null]
    );
    return (await this.getUser(id))!;
  }

  async getUser(id: string): Promise<User | undefined> {
    const { rows } = await this.pool.query("SELECT * FROM users WHERE id = $1", [id]);
    return rows[0] ? this.rowToUser(rows[0]) : undefined;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const { rows } = await this.pool.query("SELECT * FROM users WHERE LOWER(username) = LOWER($1)", [username]);
    return rows[0] ? this.rowToUser(rows[0]) : undefined;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const { rows } = await this.pool.query("SELECT * FROM users WHERE LOWER(email) = LOWER($1)", [email]);
    return rows[0] ? this.rowToUser(rows[0]) : undefined;
  }

  async getPasswordHash(userId: string): Promise<string | null> {
    const { rows } = await this.pool.query("SELECT password_hash FROM users WHERE id = $1", [userId]);
    return rows[0]?.password_hash || null;
  }

  async setPasswordHash(userId: string, passwordHash: string): Promise<void> {
    await this.pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [passwordHash, userId]);
  }

  async setUserEmail(userId: string, email: string): Promise<void> {
    await this.pool.query("UPDATE users SET email = $1 WHERE id = $2", [email, userId]);
  }

  async setUserRoleByUsername(username: string, role: string): Promise<void> {
    await this.pool.query("UPDATE users SET role = $1 WHERE LOWER(username) = LOWER($2)", [role, username]);
  }

  async updateUserXp(id: string, xp: number): Promise<User | undefined> {
    // Atomic update to prevent race conditions
    await this.pool.query("UPDATE users SET total_xp = total_xp + $1 WHERE id = $2", [xp, id]);
    const { rows } = await this.pool.query("SELECT total_xp FROM users WHERE id = $1", [id]);
    if (!rows[0]) return undefined;
    const newLevel = getLevelFromXp(rows[0].total_xp);
    await this.pool.query("UPDATE users SET level = $1 WHERE id = $2", [newLevel, id]);
    return this.getUser(id);
  }

  async updateUserStreak(id: string): Promise<User | undefined> {
    const user = await this.getUser(id);
    if (!user) return undefined;
    const today = new Date().toISOString().split("T")[0];
    if (user.lastActiveDate === today) return user;

    const yesterday = new Date(Date.now() - 86400000).toISOString().split("T")[0];
    let newStreak: number;
    if (user.lastActiveDate === yesterday) {
      newStreak = user.currentStreak + 1;
    } else {
      newStreak = 1;
    }
    const newLongest = Math.max(newStreak, user.longestStreak);
    await this.pool.query(
      "UPDATE users SET current_streak = $1, longest_streak = $2, last_active_date = $3 WHERE id = $4",
      [newStreak, newLongest, today, id]
    );
    return this.getUser(id);
  }

  async updateUserPreferences(id: string, lang: string, script: string): Promise<User | undefined> {
    await this.pool.query(
      "UPDATE users SET preferred_language = $1, preferred_script = $2 WHERE id = $3",
      [lang, script, id]
    );
    return this.getUser(id);
  }

  async getLeaderboard(): Promise<User[]> {
    const { rows } = await this.pool.query(
      "SELECT * FROM users WHERE role != 'moderator' ORDER BY total_xp DESC LIMIT 20"
    );
    return rows.map(r => this.rowToUser(r));
  }

  // ─── Words ──────────────────────────────────────────────────────

  async getAllVerifiedWords(): Promise<Word[]> {
    const { rows } = await this.pool.query("SELECT * FROM words WHERE verified = 1");
    return rows.map(r => this.rowToWord(r));
  }

  async getWordsByCategory(category: string): Promise<Word[]> {
    const { rows } = await this.pool.query(
      "SELECT * FROM words WHERE verified = 1 AND category = $1", [category]
    );
    return rows.map(r => this.rowToWord(r));
  }

  async getUnverifiedWords(): Promise<Word[]> {
    const { rows } = await this.pool.query("SELECT * FROM words WHERE verified = 0 AND source <> 'rejected'");
    return rows.map(r => this.rowToWord(r));
  }

  async getWordById(id: number): Promise<Word | undefined> {
    const { rows } = await this.pool.query("SELECT * FROM words WHERE id = $1", [id]);
    return rows[0] ? this.rowToWord(rows[0]) : undefined;
  }

  async createWord(insert: InsertWord): Promise<Word> {
    const now = new Date().toISOString();
    const { rows } = await this.pool.query(
      `INSERT INTO words (latin_pamiri, cyrillic_pamiri, english, russian, tajik, category, source, added_by_user_id, verified, upvotes_count, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, 0, $9) RETURNING id`,
      [
        insert.latinPamiri,
        insert.cyrillicPamiri || "",
        insert.english,
        insert.russian,
        (insert as any).tajik || "",
        insert.category,
        insert.source || "community",
        insert.addedByUserId || null,
        now,
      ]
    );
    return (await this.getWordById(rows[0].id))!;
  }

  async approveWord(id: number): Promise<Word | undefined> {
    // A word the community had turned down can still be accepted by the moderator
    await this.pool.query("UPDATE words SET verified = 1, source = CASE WHEN source = 'rejected' THEN 'community' ELSE source END WHERE id = $1", [id]);
    return this.getWordById(id);
  }

  async rejectWord(id: number): Promise<boolean> {
    // A waiting word is kept as "not confirmed", like a word the community turns down;
    // its open corrections close with it
    const soft = await this.pool.query("UPDATE words SET source = 'rejected' WHERE id = $1 AND verified = 0", [id]);
    if ((soft.rowCount ?? 0) > 0) {
      await this.pool.query("UPDATE word_suggestions SET status = 'rejected' WHERE word_id = $1 AND status = 'pending'", [id]);
      return true;
    }
    return this.deleteWord(id);
  }

  async getUnlockedWordsForUser(userId: string): Promise<Word[]> {
    const user = await this.getUser(userId);
    if (!user) return [];
    const allVerified = await this.getAllVerifiedWords();
    return allVerified.filter(w => {
      const unlock = CATEGORY_UNLOCKS[w.category];
      return unlock && user.level >= unlock.level;
    });
  }

  async getCategoriesWithUnlockInfo(userId: string): Promise<Array<{ category: string; wordCount: number; unlocked: boolean; level: number; xpRequired: number }>> {
    const user = await this.getUser(userId);
    const { rows } = await this.pool.query(
      "SELECT category, COUNT(*) as cnt FROM words WHERE verified = 1 GROUP BY category"
    );
    const categoryCounts: Record<string, number> = {};
    for (const r of rows) {
      categoryCounts[r.category] = parseInt(r.cnt);
    }

    return Object.entries(CATEGORY_UNLOCKS).map(([category, info]) => ({
      category,
      wordCount: categoryCounts[category] || 0,
      unlocked: user ? user.level >= info.level : false,
      level: info.level,
      xpRequired: info.xpRequired,
    }));
  }

  // ─── Progress ───────────────────────────────────────────────────

  async getUserProgress(userId: string): Promise<UserProgress[]> {
    const { rows } = await this.pool.query("SELECT * FROM user_progress WHERE user_id = $1", [userId]);
    return rows.map(r => this.rowToProgress(r));
  }

  async getProgressForWord(userId: string, wordId: number): Promise<UserProgress | undefined> {
    const { rows } = await this.pool.query(
      "SELECT * FROM user_progress WHERE user_id = $1 AND word_id = $2", [userId, wordId]
    );
    return rows[0] ? this.rowToProgress(rows[0]) : undefined;
  }

  async recordAnswer(userId: string, wordId: number, correct: boolean): Promise<UserProgress> {
    const existing = await this.getProgressForWord(userId, wordId);
    const now = new Date().toISOString();

    if (existing) {
      if (correct) {
        const newCorrect = existing.correctCount + 1;
        const newMastery = Math.min(5, Math.floor(newCorrect / 2));
        await this.pool.query(
          "UPDATE user_progress SET correct_count = $1, mastery_level = $2, last_reviewed_at = $3 WHERE id = $4",
          [newCorrect, newMastery, now, existing.id]
        );
      } else {
        await this.pool.query(
          "UPDATE user_progress SET incorrect_count = incorrect_count + 1, last_reviewed_at = $1 WHERE id = $2",
          [now, existing.id]
        );
      }
      return (await this.getProgressForWord(userId, wordId))!;
    }

    const { rows } = await this.pool.query(
      `INSERT INTO user_progress (user_id, word_id, correct_count, incorrect_count, mastery_level, last_reviewed_at)
       VALUES ($1, $2, $3, $4, 0, $5) RETURNING id`,
      [userId, wordId, correct ? 1 : 0, correct ? 0 : 1, now]
    );
    return (await this.getProgressForWord(userId, wordId))!;
  }

  // ─── Votes ──────────────────────────────────────────────────────

  async createVote(vote: InsertVote): Promise<WordVote> {
    const now = new Date().toISOString();
    const { rows: existing } = await this.pool.query(
      "SELECT * FROM word_votes WHERE word_id = $1 AND user_id = $2", [vote.wordId, vote.userId]
    );

    if (existing[0]) {
      await this.pool.query("UPDATE word_votes SET vote_type = $1 WHERE id = $2", [vote.voteType, existing[0].id]);
      await this.recalcVotes(vote.wordId);
      const { rows } = await this.pool.query("SELECT * FROM word_votes WHERE id = $1", [existing[0].id]);
      return this.rowToVote(rows[0]);
    }

    const { rows } = await this.pool.query(
      `INSERT INTO word_votes (word_id, user_id, vote_type, created_at)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [vote.wordId, vote.userId, vote.voteType, now]
    );
    await this.recalcVotes(vote.wordId);
    const { rows: voteRows } = await this.pool.query("SELECT * FROM word_votes WHERE id = $1", [rows[0].id]);
    return this.rowToVote(voteRows[0]);
  }

  private async recalcVotes(wordId: number) {
    // Lock the word row first, so votes arriving at the same moment recount one
    // after another and the last recount sees every committed vote. Counting
    // without the lock let an older count overwrite a newer one under load.
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT id FROM words WHERE id = $1 FOR UPDATE", [wordId]);
      await client.query(
        `UPDATE words SET upvotes_count =
           (SELECT COUNT(*) FROM word_votes WHERE word_id = $1 AND vote_type = 'up') -
           (SELECT COUNT(*) FROM word_votes WHERE word_id = $1 AND vote_type = 'down')
         WHERE id = $1`,
        [wordId],
      );
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  async getVotesForWord(wordId: number): Promise<WordVote[]> {
    const { rows } = await this.pool.query("SELECT * FROM word_votes WHERE word_id = $1", [wordId]);
    return rows.map(r => this.rowToVote(r));
  }

  async getPendingCommunityWords(userId: string, includeVoted = false): Promise<PendingWordReview[]> {
    const voteFilter = includeVoted ? '' : 'AND uv.vote_type IS NULL';
    const orderBy = includeVoted ? 'ORDER BY w.upvotes_count DESC, w.created_at ASC' : 'ORDER BY w.created_at ASC';
    const { rows } = await this.pool.query(
      `SELECT w.*,
              uv.vote_type AS user_vote,
              COALESCE(u.cnt, 0)::int AS up_votes,
              COALESCE(d.cnt, 0)::int AS down_votes
       FROM words w
       LEFT JOIN word_votes uv ON uv.word_id = w.id AND uv.user_id = $1
       LEFT JOIN (SELECT word_id, COUNT(*) AS cnt FROM word_votes WHERE vote_type = 'up'   GROUP BY word_id) u ON u.word_id = w.id
       LEFT JOIN (SELECT word_id, COUNT(*) AS cnt FROM word_votes WHERE vote_type = 'down' GROUP BY word_id) d ON d.word_id = w.id
       WHERE w.verified = 0
         AND w.source = 'community'
         AND (w.added_by_user_id IS NULL OR w.added_by_user_id != $1)
         ${voteFilter}
       ${orderBy}`,
      [userId]
    );
    return rows.map(r => ({
      ...this.rowToWord(r),
      userVote: r.user_vote || null,
      upVotes: parseInt(r.up_votes) || 0,
      downVotes: parseInt(r.down_votes) || 0,
    }));
  }

  // ─── XP Log ─────────────────────────────────────────────────────

  async createXpLog(entry: InsertXpLog): Promise<XpLog> {
    const now = new Date().toISOString();
    const { rows } = await this.pool.query(
      `INSERT INTO xp_logs (user_id, action_type, xp_earned, details, created_at)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [entry.userId, entry.actionType, entry.xpEarned, entry.details || "", now]
    );
    return this.rowToXpLog(rows[0]);
  }

  async getXpLogForUser(userId: string): Promise<XpLog[]> {
    const { rows } = await this.pool.query(
      "SELECT * FROM xp_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50", [userId]
    );
    return rows.map(r => this.rowToXpLog(r));
  }

  // ─── Badges ─────────────────────────────────────────────────────

  async createBadge(badge: InsertBadge): Promise<Badge> {
    const now = new Date().toISOString();
    await this.pool.query(
      `INSERT INTO badges (user_id, badge_type, earned_at)
       VALUES ($1, $2, $3) ON CONFLICT (user_id, badge_type) DO NOTHING`,
      [badge.userId, badge.badgeType, now]
    );
    const { rows } = await this.pool.query(
      "SELECT * FROM badges WHERE user_id = $1 AND badge_type = $2",
      [badge.userId, badge.badgeType]
    );
    return this.rowToBadge(rows[0]);
  }

  async getBadgesForUser(userId: string): Promise<Badge[]> {
    const { rows } = await this.pool.query("SELECT * FROM badges WHERE user_id = $1", [userId]);
    return rows.map(r => this.rowToBadge(r));
  }

  async hasBadge(userId: string, badgeType: string): Promise<boolean> {
    const { rows } = await this.pool.query(
      "SELECT 1 FROM badges WHERE user_id = $1 AND badge_type = $2", [userId, badgeType]
    );
    return rows.length > 0;
  }

  // ─── Admin: Users ───────────────────────────────────────────────

  async getAllUsers(): Promise<User[]> {
    const { rows } = await this.pool.query("SELECT * FROM users ORDER BY created_at DESC");
    return rows.map(r => this.rowToUser(r));
  }

  async deleteUser(id: string): Promise<boolean> {
    await this.pool.query("DELETE FROM user_progress WHERE user_id = $1", [id]);
    await this.pool.query("DELETE FROM word_votes WHERE user_id = $1", [id]);
    await this.pool.query("DELETE FROM suggestion_votes WHERE user_id = $1", [id]);
    await this.pool.query("DELETE FROM word_suggestions WHERE user_id = $1", [id]);
    await this.pool.query("DELETE FROM xp_logs WHERE user_id = $1", [id]);
    await this.pool.query("DELETE FROM badges WHERE user_id = $1", [id]);
    await this.pool.query("DELETE FROM vote_outcomes WHERE user_id = $1", [id]).catch(() => {});
    const result = await this.pool.query("DELETE FROM users WHERE id = $1", [id]);
    return (result.rowCount ?? 0) > 0;
  }

  // ─── Admin: All words ───────────────────────────────────────────

  async getAllWords(): Promise<Word[]> {
    const { rows } = await this.pool.query("SELECT * FROM words ORDER BY created_at DESC");
    return rows.map(r => this.rowToWord(r));
  }

  async deleteWord(id: number): Promise<boolean> {
    await this.pool.query("DELETE FROM user_progress WHERE word_id = $1", [id]);
    await this.pool.query("DELETE FROM word_votes WHERE word_id = $1", [id]);
    await this.pool.query("DELETE FROM suggestion_votes WHERE suggestion_id IN (SELECT id FROM word_suggestions WHERE word_id = $1)", [id]);
    await this.pool.query("DELETE FROM word_suggestions WHERE word_id = $1", [id]);
    const result = await this.pool.query("DELETE FROM words WHERE id = $1", [id]);
    return (result.rowCount ?? 0) > 0;
  }

  // ─── News ───────────────────────────────────────────────────────

  async createNews(news: InsertNews): Promise<NewsItem> {
    const now = new Date().toISOString();
    const { rows } = await this.pool.query(
      `INSERT INTO news (title, content, author_id, created_at)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [news.title, news.content, news.authorId, now]
    );
    return this.rowToNews(rows[0]);
  }

  async getAllNews(): Promise<NewsItem[]> {
    const { rows } = await this.pool.query("SELECT * FROM news ORDER BY created_at DESC");
    return rows.map(r => this.rowToNews(r));
  }

  async deleteNews(id: number): Promise<boolean> {
    const result = await this.pool.query("DELETE FROM news WHERE id = $1", [id]);
    return (result.rowCount ?? 0) > 0;
  }

  // ─── Word Suggestions ──────────────────────────────────────────

  async createSuggestion(insert: InsertSuggestion): Promise<WordSuggestion> {
    const now = new Date().toISOString();
    const { rows } = await this.pool.query(
      `INSERT INTO word_suggestions (word_id, user_id, latin_pamiri, cyrillic_pamiri, english, russian, upvotes_count, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 0, 'pending', $7) RETURNING *`,
      [insert.wordId, insert.userId, insert.latinPamiri, insert.cyrillicPamiri || "", insert.english, insert.russian, now]
    );
    return this.rowToSuggestion(rows[0]);
  }

  async getSuggestionsForWord(wordId: number): Promise<WordSuggestion[]> {
    const { rows } = await this.pool.query(
      "SELECT * FROM word_suggestions WHERE word_id = $1 AND status = 'pending' ORDER BY upvotes_count DESC, created_at ASC",
      [wordId]
    );
    return rows.map(r => this.rowToSuggestion(r));
  }

  async getSuggestionById(id: number): Promise<WordSuggestion | undefined> {
    const { rows } = await this.pool.query("SELECT * FROM word_suggestions WHERE id = $1", [id]);
    return rows[0] ? this.rowToSuggestion(rows[0]) : undefined;
  }

  async createSuggestionVote(vote: InsertSuggestionVote): Promise<SuggestionVote> {
    const now = new Date().toISOString();
    const { rows: existing } = await this.pool.query(
      "SELECT * FROM suggestion_votes WHERE suggestion_id = $1 AND user_id = $2",
      [vote.suggestionId, vote.userId]
    );

    if (existing[0]) {
      await this.pool.query("UPDATE suggestion_votes SET vote_type = $1 WHERE id = $2", [vote.voteType, existing[0].id]);
      await this.recalcSuggestionVotes(vote.suggestionId);
      const { rows } = await this.pool.query("SELECT * FROM suggestion_votes WHERE id = $1", [existing[0].id]);
      return this.rowToSuggestionVote(rows[0]);
    }

    const { rows } = await this.pool.query(
      `INSERT INTO suggestion_votes (suggestion_id, user_id, vote_type, created_at)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [vote.suggestionId, vote.userId, vote.voteType, now]
    );
    await this.recalcSuggestionVotes(vote.suggestionId);
    return this.rowToSuggestionVote(rows[0]);
  }

  private async recalcSuggestionVotes(suggestionId: number) {
    const { rows: ups } = await this.pool.query(
      "SELECT COUNT(*) as c FROM suggestion_votes WHERE suggestion_id = $1 AND vote_type = 'up'", [suggestionId]
    );
    const { rows: downs } = await this.pool.query(
      "SELECT COUNT(*) as c FROM suggestion_votes WHERE suggestion_id = $1 AND vote_type = 'down'", [suggestionId]
    );
    await this.pool.query(
      "UPDATE word_suggestions SET upvotes_count = $1 WHERE id = $2",
      [parseInt(ups[0].c) - parseInt(downs[0].c), suggestionId]
    );
  }

  async getSuggestionVotesForSuggestion(suggestionId: number): Promise<SuggestionVote[]> {
    const { rows } = await this.pool.query(
      "SELECT * FROM suggestion_votes WHERE suggestion_id = $1", [suggestionId]
    );
    return rows.map(r => this.rowToSuggestionVote(r));
  }

  async approveSuggestion(id: number): Promise<Word | undefined> {
    const suggestion = await this.getSuggestionById(id);
    if (!suggestion) return undefined;

    // Apply the suggestion's fields to the original word
    await this.pool.query(
      `UPDATE words SET latin_pamiri = $1, cyrillic_pamiri = $2, english = $3, russian = $4, edited_at = $6 WHERE id = $5`,
      [suggestion.latinPamiri, suggestion.cyrillicPamiri, suggestion.english, suggestion.russian, suggestion.wordId, new Date().toISOString()]
    );
    // Mark suggestion as approved, reject all other pending suggestions for this word
    await this.pool.query("UPDATE word_suggestions SET status = 'approved' WHERE id = $1", [id]);
    // ("Another spelling" proposals add a form instead of replacing one, so they stay open)
    await this.pool.query(
      "UPDATE word_suggestions SET status = 'rejected' WHERE word_id = $1 AND id != $2 AND status = 'pending' AND kind <> 'variant'",
      [suggestion.wordId, id]
    );
    return this.getWordById(suggestion.wordId);
  }

  async rejectSuggestion(id: number): Promise<boolean> {
    const result = await this.pool.query(
      "UPDATE word_suggestions SET status = 'rejected' WHERE id = $1", [id]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async getAllPendingSuggestions(): Promise<(WordSuggestion & { originalWord?: Word })[]> {
    const { rows } = await this.pool.query(
      `SELECT s.*, w.latin_pamiri AS orig_latin, w.cyrillic_pamiri AS orig_cyrillic,
              w.english AS orig_english, w.russian AS orig_russian, w.tajik AS orig_tajik,
              w.category AS orig_category
       FROM word_suggestions s
       LEFT JOIN words w ON w.id = s.word_id
       WHERE s.status = 'pending'
       ORDER BY s.upvotes_count DESC, s.created_at ASC`
    );
    return rows.map(r => ({
      ...this.rowToSuggestion(r),
      originalWord: r.orig_latin ? {
        id: r.word_id,
        latinPamiri: r.orig_latin,
        cyrillicPamiri: r.orig_cyrillic,
        english: r.orig_english,
        russian: r.orig_russian,
        tajik: r.orig_tajik || "",
        category: r.orig_category,
        source: "",
        addedByUserId: null,
        verified: true,
        upvotesCount: 0,
        createdAt: "",
      } : undefined,
    }));
  }
}

// ─── Choose storage based on environment ────────────────────────────────────

let storage: IStorage;

if (process.env.DATABASE_URL) {
  console.log("Using PostgreSQL database");
  const pgStorage = new PostgresStorage();
  pgStorage.ready()
    .then(() => console.log("PostgreSQL tables initialized"))
    .catch((err) => {
      console.error("Failed to initialize PostgreSQL:", err.message);
      process.exit(1);
    });
  storage = pgStorage;
} else {
  console.log("No DATABASE_URL found, falling back to SQLite");

  // Keep the old SQLite class inline for fallback
  class SqliteStorage implements IStorage {
    private db: any;
    private dbPath = "";
    constructor() {
      const dbPath = process.env.DATABASE_PATH || join(process.cwd(), "deve.db");
      this.db = new Database(dbPath);
      this.db.pragma("journal_mode = WAL");
      this.db.pragma("foreign_keys = ON");
      this.initTables();
      // Migrate: add password_hash column if missing (for existing databases)
      try { this.db.exec("ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''"); } catch (_e) { /* column already exists */ }
      // Migrate: add tajik column if missing (for existing databases)
      try { this.db.exec("ALTER TABLE words ADD COLUMN tajik TEXT NOT NULL DEFAULT ''"); } catch (_e) { /* column already exists */ }
      // Migrate: add email column if missing (SQLite doesn't support UNIQUE on ADD COLUMN, use separate index)
      try { this.db.exec("ALTER TABLE users ADD COLUMN email TEXT"); } catch (_e) { /* column already exists */ }
      try { this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL"); } catch (_e) { /* index already exists */ }
      // Which seed entry a word came from, and when a person last corrected it
      try { this.db.exec("ALTER TABLE words ADD COLUMN seed_key TEXT"); } catch (_e) { /* column already exists */ }
      try { this.db.exec("ALTER TABLE words ADD COLUMN edited_at TEXT"); } catch (_e) { /* column already exists */ }
      this.db.exec("CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
      this.dbPath = dbPath;
      this.loadSeedData();
      this.markSeedOrigins();
      this.restoreApprovedCorrectionsOnce(RESTORE_FLAG, false);
      this.restoreApprovedCorrectionsOnce(RESTORE_FLAG_V2, true);
      this.updateSeedData();
    }
    async sqlAll(sql: string, params: unknown[] = []): Promise<any[]> { return this.db.prepare(sql).all(...params); }
    async sqlRun(sql: string, params: unknown[] = []): Promise<number> { return this.db.prepare(sql).run(...params).changes; }
    private initTables() {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, display_name TEXT NOT NULL, password_hash TEXT NOT NULL DEFAULT '', preferred_language TEXT NOT NULL DEFAULT 'ru', preferred_script TEXT NOT NULL DEFAULT 'latin', role TEXT NOT NULL DEFAULT 'user', total_xp INTEGER NOT NULL DEFAULT 0, level INTEGER NOT NULL DEFAULT 1, current_streak INTEGER NOT NULL DEFAULT 0, longest_streak INTEGER NOT NULL DEFAULT 0, last_active_date TEXT, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS words (id INTEGER PRIMARY KEY AUTOINCREMENT, latin_pamiri TEXT NOT NULL, cyrillic_pamiri TEXT NOT NULL DEFAULT '', english TEXT NOT NULL, russian TEXT NOT NULL, tajik TEXT NOT NULL DEFAULT '', category TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'community', added_by_user_id TEXT, verified INTEGER NOT NULL DEFAULT 0, upvotes_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS user_progress (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, word_id INTEGER NOT NULL, correct_count INTEGER NOT NULL DEFAULT 0, incorrect_count INTEGER NOT NULL DEFAULT 0, mastery_level INTEGER NOT NULL DEFAULT 0, last_reviewed_at TEXT, UNIQUE(user_id, word_id));
        CREATE TABLE IF NOT EXISTS word_votes (id INTEGER PRIMARY KEY AUTOINCREMENT, word_id INTEGER NOT NULL, user_id TEXT NOT NULL, vote_type TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(word_id, user_id));
        CREATE TABLE IF NOT EXISTS xp_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, action_type TEXT NOT NULL, xp_earned INTEGER NOT NULL, details TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS badges (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, badge_type TEXT NOT NULL, earned_at TEXT NOT NULL, UNIQUE(user_id, badge_type));
        CREATE TABLE IF NOT EXISTS news (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, content TEXT NOT NULL, author_id TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS word_suggestions (id INTEGER PRIMARY KEY AUTOINCREMENT, word_id INTEGER NOT NULL, user_id TEXT NOT NULL, latin_pamiri TEXT NOT NULL, cyrillic_pamiri TEXT NOT NULL DEFAULT '', english TEXT NOT NULL, russian TEXT NOT NULL, upvotes_count INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS suggestion_votes (id INTEGER PRIMARY KEY AUTOINCREMENT, suggestion_id INTEGER NOT NULL, user_id TEXT NOT NULL, vote_type TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(suggestion_id, user_id));
        CREATE INDEX IF NOT EXISTS idx_words_category ON words(category);
        CREATE INDEX IF NOT EXISTS idx_words_verified ON words(verified);
        CREATE INDEX IF NOT EXISTS idx_progress_user ON user_progress(user_id);
        CREATE INDEX IF NOT EXISTS idx_xp_logs_user ON xp_logs(user_id);
        CREATE INDEX IF NOT EXISTS idx_badges_user ON badges(user_id);
        CREATE INDEX IF NOT EXISTS idx_users_xp ON users(total_xp DESC);
        CREATE INDEX IF NOT EXISTS idx_votes_word ON word_votes(word_id);
        CREATE INDEX IF NOT EXISTS idx_votes_user ON word_votes(user_id);
        CREATE INDEX IF NOT EXISTS idx_suggestions_word ON word_suggestions(word_id);
        CREATE INDEX IF NOT EXISTS idx_suggestion_votes_suggestion ON suggestion_votes(suggestion_id);
      `);
      try { this.db.exec("ALTER TABLE users ADD COLUMN password_hash TEXT"); } catch (e) { /* column already exists */ }
      try { this.db.exec("ALTER TABLE words ADD COLUMN tajik TEXT NOT NULL DEFAULT ''"); } catch (_e) { /* column already exists */ }
    }
    private loadSeedData() {
      const count = this.db.prepare("SELECT COUNT(*) as c FROM words").get() as { c: number };
      if (count.c > 0) return;
      try {
        const seedPath = join(process.cwd(), "seed_words.json");
        const data = JSON.parse(readFileSync(seedPath, "utf-8"));
        const insert = this.db.prepare(`INSERT INTO words (latin_pamiri, cyrillic_pamiri, english, russian, tajik, category, source, added_by_user_id, verified, upvotes_count, created_at, seed_key) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 1, 0, ?, ?)`);
        const now = new Date().toISOString();
        const insertMany = this.db.transaction((entries: any[]) => { for (const entry of entries) { insert.run(entry.latin_pamiri, entry.cyrillic_pamiri || "", entry.english, entry.russian, entry.tajik || "", entry.category, entry.source || "zarubin", now, seedKeyOf(entry)); } });
        insertMany(data);
        console.log(`Loaded ${data.length} seed words into database`);
      } catch (e) { console.error("Failed to load seed data:", e); }
    }
    /** Remember each seed word's seed entry, and mark words people corrected. */
    private markSeedOrigins() {
      try {
        this.db.prepare(`UPDATE words SET seed_key = english || '|' || category || '|' || source WHERE seed_key IS NULL AND source IN ${SEED_SOURCES_SQL}`).run();
        this.db.prepare(`UPDATE words SET edited_at = ? WHERE edited_at IS NULL AND id IN (SELECT word_id FROM word_suggestions WHERE status = 'approved')`).run(new Date().toISOString());
      } catch (e) { console.error("Failed to mark seed words:", e); }
    }
    private restoreApprovedCorrectionsOnce(flagKey: string, orphansOnly: boolean) {
      try {
        if (this.db.prepare(`SELECT value FROM app_meta WHERE key = ?`).get(flagKey)) return;
        let approved = this.db.prepare(`SELECT * FROM word_suggestions WHERE status = 'approved' ORDER BY id`).all() as any[];
        if (orphansOnly) approved = approved.filter((s) => !this.db.prepare(`SELECT 1 FROM words WHERE id = ?`).get(s.word_id));
        const now = new Date().toISOString();
        if (approved.length > 0) {
          // Keep a copy of the database as it was, next to it on the same disk
          const file = join(dirname(this.dbPath), `deve-before-restore${orphansOnly ? "-v2" : ""}-${now.slice(0, 10)}.db`);
          if (!existsSync(file)) this.db.exec(`VACUUM INTO '${file.replace(/'/g, "")}'`);
          console.log(`Restore: copy of the database before the restore saved as ${file}`);
        }
        let restored = 0;
        const run = this.db.transaction(() => {
          for (const s of approved) {
            let word = this.db.prepare(`SELECT * FROM words WHERE id = ?`).get(s.word_id) as any;
            if (!word) {
              // The word was deleted and re-added by a release: find the re-added copy
              let c = this.db.prepare(`SELECT * FROM words WHERE source IN ${SEED_SOURCES_SQL} AND LOWER(english) = LOWER(?)`).all(s.english) as any[];
              if (c.length !== 1) c = this.db.prepare(`SELECT * FROM words WHERE source IN ${SEED_SOURCES_SQL} AND LOWER(russian) = LOWER(?)`).all(s.russian) as any[];
              if (c.length !== 1) c = this.db.prepare(`SELECT * FROM words WHERE source IN ${SEED_SOURCES_SQL} AND LOWER(latin_pamiri) = LOWER(?)`).all(s.latin_pamiri) as any[];
              if (c.length !== 1) { console.log(`Restore: could not find the word for approved correction ${s.id} (${s.latin_pamiri} = ${s.english}); left as is`); continue; }
              word = c[0];
              this.db.prepare(`UPDATE word_suggestions SET word_id = ? WHERE word_id = ?`).run(word.id, s.word_id);
              this.db.prepare(`UPDATE OR IGNORE user_progress SET word_id = ? WHERE word_id = ?`).run(word.id, s.word_id);
            }
            const changed = word.latin_pamiri !== s.latin_pamiri || word.cyrillic_pamiri !== s.cyrillic_pamiri || word.english !== s.english || word.russian !== s.russian;
            this.db.prepare(`UPDATE words SET latin_pamiri = ?, cyrillic_pamiri = ?, english = ?, russian = ?, edited_at = COALESCE(edited_at, ?) WHERE id = ?`).run(s.latin_pamiri, s.cyrillic_pamiri, s.english, s.russian, now, word.id);
            if (changed) { restored++; console.log(`Restore: word ${word.id} ${word.latin_pamiri} (${word.english}) -> ${s.latin_pamiri} (${s.english})`); }
          }
          this.db.prepare(`INSERT OR IGNORE INTO app_meta (key, value) VALUES (?, ?)`).run(flagKey, now);
        });
        run();
        console.log(`Restore: re-applied ${restored} of ${approved.length} approved corrections`);
      } catch (e) { console.error("Failed to restore approved corrections:", e); }
    }
    private updateSeedData() {
      try {
        const { data, hash } = readSeedFile();
        const meta = this.db.prepare(`SELECT value FROM app_meta WHERE key = 'seed_hash'`).get() as any;
        if (meta?.value === hash) return; // seed file unchanged since the last start

        const rows = this.db.prepare(`SELECT id, seed_key, edited_at, latin_pamiri, cyrillic_pamiri, russian, tajik FROM words WHERE source IN ${SEED_SOURCES_SQL}`).all() as any[];
        const byKey = new Map<string, any>();
        for (const r of rows) if (r.seed_key) byKey.set(r.seed_key, r);
        const seedKeys = new Set(data.map(seedKeyOf));
        const insert = this.db.prepare(`INSERT INTO words (latin_pamiri, cyrillic_pamiri, english, russian, tajik, category, source, verified, upvotes_count, created_at, seed_key) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`);
        const update = this.db.prepare(`UPDATE words SET latin_pamiri = ?, cyrillic_pamiri = ?, russian = ?, tajik = ? WHERE id = ?`);
        const del = this.db.prepare(`DELETE FROM words WHERE id = ?`);
        const now = new Date().toISOString();
        let updated = 0, inserted = 0, deleted = 0, kept = 0;
        let workedOn: Set<number>;
        try { workedOn = new Set((this.db.prepare(WORKED_ON_SQL).all() as any[]).map((r) => Number(r.word_id))); }
        catch { workedOn = new Set((this.db.prepare(WORKED_ON_FALLBACK_SQL).all() as any[]).map((r) => Number(r.word_id))); }
        let updateVersion: any = null;
        try { updateVersion = this.db.prepare(`UPDATE word_versions SET latin_pamiri = ?, cyrillic_pamiri = ?, russian = ?, tajik = ? WHERE word_id = ? AND status = 'main' AND origin = 'dictionary'`); } catch { /* no history table yet */ }
        this.db.transaction(() => {
          for (const entry of data) {
            const key = seedKeyOf(entry);
            const row = byKey.get(key);
            if (!row) { insert.run(entry.latin_pamiri, entry.cyrillic_pamiri || "", entry.english, entry.russian, entry.tajik || "", entry.category, entry.source || "zarubin", now, key); inserted++; }
            else if (seedFieldsDiffer(row, entry)) {
              if (row.edited_at) { kept++; continue; } // a person corrected it: theirs wins
              update.run(entry.latin_pamiri, entry.cyrillic_pamiri || "", entry.russian, entry.tajik || "", row.id); updated++;
              // Keep the word's history in step: its shown dictionary version gets the same fix
              if (updateVersion && workedOn.has(Number(row.id))) updateVersion.run(entry.latin_pamiri, entry.cyrillic_pamiri || "", entry.russian, entry.tajik || "", row.id);
            }
          }
          // Remove seed words taken out of the seed file, unless people corrected or discussed them
          for (const r of rows) {
            if (r.seed_key && seedKeys.has(r.seed_key)) continue;
            if (r.edited_at || workedOn.has(Number(r.id))) { kept++; continue; } // people corrected or discussed it
            del.run(r.id); deleted++;
          }
          this.db.prepare(`INSERT INTO app_meta (key, value) VALUES ('seed_hash', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(hash);
        })();
        console.log(`Seed sync: ${updated} updated, ${inserted} added, ${deleted} removed, ${kept} corrected words kept`);
      } catch (e) { console.error("Failed to update seed data:", e); }
    }
    private rowToUser(row: any): User { return { id: row.id, username: row.username, displayName: row.display_name, email: row.email ?? null, preferredLanguage: row.preferred_language, preferredScript: row.preferred_script, role: row.role, totalXp: row.total_xp, level: row.level, currentStreak: row.current_streak, longestStreak: row.longest_streak, lastActiveDate: row.last_active_date, createdAt: row.created_at, password: row.password_hash ?? undefined }; }
    private rowToWord(row: any): Word { return { id: row.id, latinPamiri: row.latin_pamiri, cyrillicPamiri: row.cyrillic_pamiri, english: row.english, russian: row.russian, tajik: row.tajik || "", category: row.category, source: row.source, addedByUserId: row.added_by_user_id, verified: !!row.verified, upvotesCount: row.upvotes_count, createdAt: row.created_at }; }
    private rowToProgress(row: any): UserProgress { return { id: row.id, userId: row.user_id, wordId: row.word_id, correctCount: row.correct_count, incorrectCount: row.incorrect_count, masteryLevel: row.mastery_level, lastReviewedAt: row.last_reviewed_at }; }
    private rowToVote(row: any): WordVote { return { id: row.id, wordId: row.word_id, userId: row.user_id, voteType: row.vote_type, createdAt: row.created_at }; }
    private rowToXpLog(row: any): XpLog { return { id: row.id, userId: row.user_id, actionType: row.action_type, xpEarned: row.xp_earned, details: row.details, createdAt: row.created_at }; }
    private rowToBadge(row: any): Badge { return { id: row.id, userId: row.user_id, badgeType: row.badge_type, earnedAt: row.earned_at }; }
    private rowToNews(row: any): NewsItem { return { id: row.id, title: row.title, content: row.content, authorId: row.author_id, createdAt: row.created_at }; }

    async createUser(insert: InsertUser, passwordHash?: string): Promise<User> { const id = randomUUID(); const now = new Date().toISOString(); const role = isModeratorUsername(insert.username) ? "moderator" : "user"; const email = insert.email || null; this.db.prepare(`INSERT INTO users (id, username, display_name, email, preferred_language, preferred_script, role, total_xp, level, current_streak, longest_streak, last_active_date, created_at, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, 0, 0, NULL, ?, ?)`).run(id, insert.username, insert.displayName, email, insert.preferredLanguage || "ru", insert.preferredScript || "latin", role, now, passwordHash || null); return (await this.getUser(id))!; }
    async getUser(id: string): Promise<User | undefined> { const row = this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as any; return row ? this.rowToUser(row) : undefined; }
    async getUserByUsername(username: string): Promise<User | undefined> { const row = this.db.prepare("SELECT * FROM users WHERE LOWER(username) = LOWER(?)").get(username) as any; return row ? this.rowToUser(row) : undefined; }
    async getUserByEmail(email: string): Promise<User | undefined> { const row = this.db.prepare("SELECT * FROM users WHERE LOWER(email) = LOWER(?)").get(email) as any; return row ? this.rowToUser(row) : undefined; }
    async getPasswordHash(userId: string): Promise<string | null> { const row = this.db.prepare("SELECT password_hash FROM users WHERE id = ?").get(userId) as any; return row?.password_hash || null; }
    async setPasswordHash(userId: string, passwordHash: string): Promise<void> { this.db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, userId); }
    async setUserEmail(userId: string, email: string): Promise<void> { this.db.prepare("UPDATE users SET email = ? WHERE id = ?").run(email, userId); }
    async setUserRoleByUsername(username: string, role: string): Promise<void> { this.db.prepare("UPDATE users SET role = ? WHERE LOWER(username) = LOWER(?)").run(role, username); }
    async updateUserXp(id: string, xp: number): Promise<User | undefined> { const user = await this.getUser(id); if (!user) return undefined; const newXp = user.totalXp + xp; const newLevel = getLevelFromXp(newXp); this.db.prepare("UPDATE users SET total_xp = ?, level = ? WHERE id = ?").run(newXp, newLevel, id); return this.getUser(id); }
    async updateUserStreak(id: string): Promise<User | undefined> { const user = await this.getUser(id); if (!user) return undefined; const today = new Date().toISOString().split("T")[0]; if (user.lastActiveDate === today) return user; const yesterday = new Date(Date.now() - 86400000).toISOString().split("T")[0]; let newStreak: number; if (user.lastActiveDate === yesterday) { newStreak = user.currentStreak + 1; } else { newStreak = 1; } const newLongest = Math.max(newStreak, user.longestStreak); this.db.prepare("UPDATE users SET current_streak = ?, longest_streak = ?, last_active_date = ? WHERE id = ?").run(newStreak, newLongest, today, id); return this.getUser(id); }
    async updateUserPreferences(id: string, lang: string, script: string): Promise<User | undefined> { this.db.prepare("UPDATE users SET preferred_language = ?, preferred_script = ? WHERE id = ?").run(lang, script, id); return this.getUser(id); }
    async getLeaderboard(): Promise<User[]> { const rows = this.db.prepare("SELECT * FROM users WHERE role != 'moderator' ORDER BY total_xp DESC LIMIT 20").all() as any[]; return rows.map(r => this.rowToUser(r)); }
    async getAllVerifiedWords(): Promise<Word[]> { const rows = this.db.prepare("SELECT * FROM words WHERE verified = 1").all() as any[]; return rows.map(r => this.rowToWord(r)); }
    async getWordsByCategory(category: string): Promise<Word[]> { const rows = this.db.prepare("SELECT * FROM words WHERE verified = 1 AND category = ?").all(category) as any[]; return rows.map(r => this.rowToWord(r)); }
    async getUnverifiedWords(): Promise<Word[]> { const rows = this.db.prepare("SELECT * FROM words WHERE verified = 0 AND source <> 'rejected'").all() as any[]; return rows.map(r => this.rowToWord(r)); }
    async getWordById(id: number): Promise<Word | undefined> { const row = this.db.prepare("SELECT * FROM words WHERE id = ?").get(id) as any; return row ? this.rowToWord(row) : undefined; }
    async createWord(insert: InsertWord): Promise<Word> { const now = new Date().toISOString(); const result = this.db.prepare(`INSERT INTO words (latin_pamiri, cyrillic_pamiri, english, russian, tajik, category, source, added_by_user_id, verified, upvotes_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`).run(insert.latinPamiri, insert.cyrillicPamiri || "", insert.english, insert.russian, (insert as any).tajik || "", insert.category, insert.source || "community", insert.addedByUserId || null, now); return (await this.getWordById(Number(result.lastInsertRowid)))!; }
    async approveWord(id: number): Promise<Word | undefined> { this.db.prepare("UPDATE words SET verified = 1, source = CASE WHEN source = 'rejected' THEN 'community' ELSE source END WHERE id = ?").run(id); return this.getWordById(id); }
    async rejectWord(id: number): Promise<boolean> { const soft = this.db.prepare("UPDATE words SET source = 'rejected' WHERE id = ? AND verified = 0").run(id); if (soft.changes > 0) { this.db.prepare("UPDATE word_suggestions SET status = 'rejected' WHERE word_id = ? AND status = 'pending'").run(id); return true; } return this.deleteWord(id); }
    async getUnlockedWordsForUser(userId: string): Promise<Word[]> { const user = await this.getUser(userId); if (!user) return []; const allVerified = await this.getAllVerifiedWords(); return allVerified.filter(w => { const unlock = CATEGORY_UNLOCKS[w.category]; return unlock && user.level >= unlock.level; }); }
    async getCategoriesWithUnlockInfo(userId: string): Promise<Array<{ category: string; wordCount: number; unlocked: boolean; level: number; xpRequired: number }>> { const user = await this.getUser(userId); const rows = this.db.prepare("SELECT category, COUNT(*) as cnt FROM words WHERE verified = 1 GROUP BY category").all() as any[]; const categoryCounts: Record<string, number> = {}; for (const r of rows) { categoryCounts[r.category] = r.cnt; } return Object.entries(CATEGORY_UNLOCKS).map(([category, info]) => ({ category, wordCount: categoryCounts[category] || 0, unlocked: user ? user.level >= info.level : false, level: info.level, xpRequired: info.xpRequired })); }
    async getUserProgress(userId: string): Promise<UserProgress[]> { const rows = this.db.prepare("SELECT * FROM user_progress WHERE user_id = ?").all(userId) as any[]; return rows.map(r => this.rowToProgress(r)); }
    async getProgressForWord(userId: string, wordId: number): Promise<UserProgress | undefined> { const row = this.db.prepare("SELECT * FROM user_progress WHERE user_id = ? AND word_id = ?").get(userId, wordId) as any; return row ? this.rowToProgress(row) : undefined; }
    async recordAnswer(userId: string, wordId: number, correct: boolean): Promise<UserProgress> { const existing = await this.getProgressForWord(userId, wordId); const now = new Date().toISOString(); if (existing) { if (correct) { const newCorrect = existing.correctCount + 1; const newMastery = Math.min(5, Math.floor(newCorrect / 2)); this.db.prepare("UPDATE user_progress SET correct_count = ?, mastery_level = ?, last_reviewed_at = ? WHERE id = ?").run(newCorrect, newMastery, now, existing.id); } else { this.db.prepare("UPDATE user_progress SET incorrect_count = incorrect_count + 1, last_reviewed_at = ? WHERE id = ?").run(now, existing.id); } return (await this.getProgressForWord(userId, wordId))!; } const result = this.db.prepare(`INSERT INTO user_progress (user_id, word_id, correct_count, incorrect_count, mastery_level, last_reviewed_at) VALUES (?, ?, ?, ?, 0, ?)`).run(userId, wordId, correct ? 1 : 0, correct ? 0 : 1, now); const row = this.db.prepare("SELECT * FROM user_progress WHERE id = ?").get(Number(result.lastInsertRowid)) as any; return this.rowToProgress(row); }
    async createVote(vote: InsertVote): Promise<WordVote> { const now = new Date().toISOString(); const existing = this.db.prepare("SELECT * FROM word_votes WHERE word_id = ? AND user_id = ?").get(vote.wordId, vote.userId) as any; if (existing) { this.db.prepare("UPDATE word_votes SET vote_type = ? WHERE id = ?").run(vote.voteType, existing.id); this.recalcVotes(vote.wordId); const row = this.db.prepare("SELECT * FROM word_votes WHERE id = ?").get(existing.id) as any; return this.rowToVote(row); } const result = this.db.prepare(`INSERT INTO word_votes (word_id, user_id, vote_type, created_at) VALUES (?, ?, ?, ?)`).run(vote.wordId, vote.userId, vote.voteType, now); this.recalcVotes(vote.wordId); const row = this.db.prepare("SELECT * FROM word_votes WHERE id = ?").get(Number(result.lastInsertRowid)) as any; return this.rowToVote(row); }
    private recalcVotes(wordId: number) { const ups = (this.db.prepare("SELECT COUNT(*) as c FROM word_votes WHERE word_id = ? AND vote_type = 'up'").get(wordId) as any).c; const downs = (this.db.prepare("SELECT COUNT(*) as c FROM word_votes WHERE word_id = ? AND vote_type = 'down'").get(wordId) as any).c; this.db.prepare("UPDATE words SET upvotes_count = ? WHERE id = ?").run(ups - downs, wordId); }
    async getVotesForWord(wordId: number): Promise<WordVote[]> { const rows = this.db.prepare("SELECT * FROM word_votes WHERE word_id = ?").all(wordId) as any[]; return rows.map(r => this.rowToVote(r)); }
    async getPendingCommunityWords(userId: string, includeVoted = false): Promise<PendingWordReview[]> {
      const voteFilter = includeVoted ? '' : 'AND uv.vote_type IS NULL';
      const orderBy = includeVoted ? 'ORDER BY w.upvotes_count DESC, w.created_at ASC' : 'ORDER BY w.created_at ASC';
      const rows = this.db.prepare(`SELECT w.*, uv.vote_type AS user_vote, COALESCE(u.cnt, 0) AS up_votes, COALESCE(d.cnt, 0) AS down_votes FROM words w LEFT JOIN word_votes uv ON uv.word_id = w.id AND uv.user_id = ? LEFT JOIN (SELECT word_id, COUNT(*) AS cnt FROM word_votes WHERE vote_type = 'up' GROUP BY word_id) u ON u.word_id = w.id LEFT JOIN (SELECT word_id, COUNT(*) AS cnt FROM word_votes WHERE vote_type = 'down' GROUP BY word_id) d ON d.word_id = w.id WHERE w.verified = 0 AND w.source = 'community' AND (w.added_by_user_id IS NULL OR w.added_by_user_id != ?) ${voteFilter} ${orderBy}`).all(userId, userId) as any[];
      return rows.map(r => ({ ...this.rowToWord(r), userVote: r.user_vote || null, upVotes: r.up_votes || 0, downVotes: r.down_votes || 0 }));
    }
    async createXpLog(entry: InsertXpLog): Promise<XpLog> { const now = new Date().toISOString(); const result = this.db.prepare(`INSERT INTO xp_logs (user_id, action_type, xp_earned, details, created_at) VALUES (?, ?, ?, ?, ?)`).run(entry.userId, entry.actionType, entry.xpEarned, entry.details || "", now); const row = this.db.prepare("SELECT * FROM xp_logs WHERE id = ?").get(Number(result.lastInsertRowid)) as any; return this.rowToXpLog(row); }
    async getXpLogForUser(userId: string): Promise<XpLog[]> { const rows = this.db.prepare("SELECT * FROM xp_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 50").all(userId) as any[]; return rows.map(r => this.rowToXpLog(r)); }
    async createBadge(badge: InsertBadge): Promise<Badge> { const now = new Date().toISOString(); this.db.prepare(`INSERT OR IGNORE INTO badges (user_id, badge_type, earned_at) VALUES (?, ?, ?)`).run(badge.userId, badge.badgeType, now); const row = this.db.prepare("SELECT * FROM badges WHERE user_id = ? AND badge_type = ?").get(badge.userId, badge.badgeType) as any; return this.rowToBadge(row); }
    async getBadgesForUser(userId: string): Promise<Badge[]> { const rows = this.db.prepare("SELECT * FROM badges WHERE user_id = ?").all(userId) as any[]; return rows.map(r => this.rowToBadge(r)); }
    async hasBadge(userId: string, badgeType: string): Promise<boolean> { const row = this.db.prepare("SELECT 1 FROM badges WHERE user_id = ? AND badge_type = ?").get(userId, badgeType); return !!row; }
    async getAllUsers(): Promise<User[]> { const rows = this.db.prepare("SELECT * FROM users ORDER BY created_at DESC").all() as any[]; return rows.map(r => this.rowToUser(r)); }
    async deleteUser(id: string): Promise<boolean> { this.db.prepare("DELETE FROM user_progress WHERE user_id = ?").run(id); this.db.prepare("DELETE FROM word_votes WHERE user_id = ?").run(id); this.db.prepare("DELETE FROM suggestion_votes WHERE user_id = ?").run(id); this.db.prepare("DELETE FROM word_suggestions WHERE user_id = ?").run(id); this.db.prepare("DELETE FROM xp_logs WHERE user_id = ?").run(id); this.db.prepare("DELETE FROM badges WHERE user_id = ?").run(id); try { this.db.prepare("DELETE FROM vote_outcomes WHERE user_id = ?").run(id); } catch { /* table not made yet */ } const result = this.db.prepare("DELETE FROM users WHERE id = ?").run(id); return result.changes > 0; }
    async getAllWords(): Promise<Word[]> { const rows = this.db.prepare("SELECT * FROM words ORDER BY created_at DESC").all() as any[]; return rows.map(r => this.rowToWord(r)); }
    async deleteWord(id: number): Promise<boolean> { this.db.prepare("DELETE FROM user_progress WHERE word_id = ?").run(id); this.db.prepare("DELETE FROM word_votes WHERE word_id = ?").run(id); this.db.prepare("DELETE FROM suggestion_votes WHERE suggestion_id IN (SELECT id FROM word_suggestions WHERE word_id = ?)").run(id); this.db.prepare("DELETE FROM word_suggestions WHERE word_id = ?").run(id); const result = this.db.prepare("DELETE FROM words WHERE id = ?").run(id); return result.changes > 0; }
    async createNews(news: InsertNews): Promise<NewsItem> { const now = new Date().toISOString(); const result = this.db.prepare(`INSERT INTO news (title, content, author_id, created_at) VALUES (?, ?, ?, ?)`).run(news.title, news.content, news.authorId, now); const row = this.db.prepare("SELECT * FROM news WHERE id = ?").get(Number(result.lastInsertRowid)) as any; return this.rowToNews(row); }
    async getAllNews(): Promise<NewsItem[]> { const rows = this.db.prepare("SELECT * FROM news ORDER BY created_at DESC").all() as any[]; return rows.map(r => this.rowToNews(r)); }
    async deleteNews(id: number): Promise<boolean> { const result = this.db.prepare("DELETE FROM news WHERE id = ?").run(id); return result.changes > 0; }
    private rowToSuggestion(row: any): WordSuggestion { return { id: row.id, wordId: row.word_id, userId: row.user_id, latinPamiri: row.latin_pamiri, cyrillicPamiri: row.cyrillic_pamiri, english: row.english, russian: row.russian, upvotesCount: row.upvotes_count, status: row.status, createdAt: row.created_at }; }
    private rowToSuggestionVote(row: any): SuggestionVote { return { id: row.id, suggestionId: row.suggestion_id, userId: row.user_id, voteType: row.vote_type, createdAt: row.created_at }; }
    async createSuggestion(insert: InsertSuggestion): Promise<WordSuggestion> { const now = new Date().toISOString(); const result = this.db.prepare(`INSERT INTO word_suggestions (word_id, user_id, latin_pamiri, cyrillic_pamiri, english, russian, upvotes_count, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, 'pending', ?)`).run(insert.wordId, insert.userId, insert.latinPamiri, insert.cyrillicPamiri || "", insert.english, insert.russian, now); const row = this.db.prepare("SELECT * FROM word_suggestions WHERE id = ?").get(Number(result.lastInsertRowid)) as any; return this.rowToSuggestion(row); }
    async getSuggestionsForWord(wordId: number): Promise<WordSuggestion[]> { const rows = this.db.prepare("SELECT * FROM word_suggestions WHERE word_id = ? AND status = 'pending' ORDER BY upvotes_count DESC, created_at ASC").all(wordId) as any[]; return rows.map(r => this.rowToSuggestion(r)); }
    async getSuggestionById(id: number): Promise<WordSuggestion | undefined> { const row = this.db.prepare("SELECT * FROM word_suggestions WHERE id = ?").get(id) as any; return row ? this.rowToSuggestion(row) : undefined; }
    async createSuggestionVote(vote: InsertSuggestionVote): Promise<SuggestionVote> { const now = new Date().toISOString(); const existing = this.db.prepare("SELECT * FROM suggestion_votes WHERE suggestion_id = ? AND user_id = ?").get(vote.suggestionId, vote.userId) as any; if (existing) { this.db.prepare("UPDATE suggestion_votes SET vote_type = ? WHERE id = ?").run(vote.voteType, existing.id); this.recalcSuggestionVotes(vote.suggestionId); const row = this.db.prepare("SELECT * FROM suggestion_votes WHERE id = ?").get(existing.id) as any; return this.rowToSuggestionVote(row); } const result = this.db.prepare(`INSERT INTO suggestion_votes (suggestion_id, user_id, vote_type, created_at) VALUES (?, ?, ?, ?)`).run(vote.suggestionId, vote.userId, vote.voteType, now); this.recalcSuggestionVotes(vote.suggestionId); const row = this.db.prepare("SELECT * FROM suggestion_votes WHERE id = ?").get(Number(result.lastInsertRowid)) as any; return this.rowToSuggestionVote(row); }
    private recalcSuggestionVotes(suggestionId: number) { const ups = (this.db.prepare("SELECT COUNT(*) as c FROM suggestion_votes WHERE suggestion_id = ? AND vote_type = 'up'").get(suggestionId) as any).c; const downs = (this.db.prepare("SELECT COUNT(*) as c FROM suggestion_votes WHERE suggestion_id = ? AND vote_type = 'down'").get(suggestionId) as any).c; this.db.prepare("UPDATE word_suggestions SET upvotes_count = ? WHERE id = ?").run(ups - downs, suggestionId); }
    async getSuggestionVotesForSuggestion(suggestionId: number): Promise<SuggestionVote[]> { const rows = this.db.prepare("SELECT * FROM suggestion_votes WHERE suggestion_id = ?").all(suggestionId) as any[]; return rows.map(r => this.rowToSuggestionVote(r)); }
    async approveSuggestion(id: number): Promise<Word | undefined> { const suggestion = await this.getSuggestionById(id); if (!suggestion) return undefined; this.db.prepare(`UPDATE words SET latin_pamiri = ?, cyrillic_pamiri = ?, english = ?, russian = ?, edited_at = ? WHERE id = ?`).run(suggestion.latinPamiri, suggestion.cyrillicPamiri, suggestion.english, suggestion.russian, new Date().toISOString(), suggestion.wordId); this.db.prepare("UPDATE word_suggestions SET status = 'approved' WHERE id = ?").run(id); this.db.prepare("UPDATE word_suggestions SET status = 'rejected' WHERE word_id = ? AND id != ? AND status = 'pending' AND kind <> 'variant'").run(suggestion.wordId, id); return this.getWordById(suggestion.wordId); }
    async rejectSuggestion(id: number): Promise<boolean> { const result = this.db.prepare("UPDATE word_suggestions SET status = 'rejected' WHERE id = ?").run(id); return result.changes > 0; }
    async getAllPendingSuggestions(): Promise<(WordSuggestion & { originalWord?: Word })[]> { const rows = this.db.prepare(`SELECT s.*, w.latin_pamiri AS orig_latin, w.cyrillic_pamiri AS orig_cyrillic, w.english AS orig_english, w.russian AS orig_russian, w.tajik AS orig_tajik, w.category AS orig_category FROM word_suggestions s LEFT JOIN words w ON w.id = s.word_id WHERE s.status = 'pending' ORDER BY s.upvotes_count DESC, s.created_at ASC`).all() as any[]; return rows.map(r => ({ ...this.rowToSuggestion(r), originalWord: r.orig_latin ? { id: r.word_id, latinPamiri: r.orig_latin, cyrillicPamiri: r.orig_cyrillic, english: r.orig_english, russian: r.orig_russian, tajik: r.orig_tajik || "", category: r.orig_category, source: "", addedByUserId: null, verified: true, upvotesCount: 0, createdAt: "" } as Word : undefined })); }
  }

  storage = new SqliteStorage();
}

export { storage };
