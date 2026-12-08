// Acts out the worst case between the e2e "main" and "restart" phases:
//  1. the server was killed while it was applying a correction (the last vote
//     is in and the correction is marked "applying", but the word is unchanged);
//  2. the new release changed seed_words.json: one untouched starting word gets
//     a fix, the corrected starting word gets a different fix (people's
//     correction must win), and a word with a pending correction is dropped.
//
//   node script/e2e-release-sim.mjs <stateFile>
// Uses DATABASE_URL (Postgres) if set, otherwise DATABASE_PATH (SQLite).
import { readFileSync, writeFileSync } from "fs";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const st = JSON.parse(readFileSync(process.argv[2] || "./e2e-state.json", "utf8"));
const d = st.durability;

// 1. Interrupted correction
const now = new Date().toISOString();
const vote = ["INSERT INTO suggestion_votes (suggestion_id, user_id, vote_type, created_at) VALUES ($1, $2, 'up', $3)",
  [d.interrupted.suggestionId, d.interrupted.lastVoterId, now]];
const claim = ["UPDATE word_suggestions SET status = 'applying' WHERE id = $1", [d.interrupted.suggestionId]];
if (process.env.DATABASE_URL) {
  const pg = require("pg");
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query(...vote);
  await c.query(...claim);
  await c.end();
} else {
  const Database = require("better-sqlite3");
  const db = new Database(process.env.DATABASE_PATH);
  const q = (sql) => sql.replace(/\$\d+/g, "?");
  db.prepare(q(vote[0])).run(...vote[1]);
  db.prepare(q(claim[0])).run(...claim[1]);
  db.close();
}

// 2. Release that changes the starting word list
const seed = JSON.parse(readFileSync("seed_words.json", "utf8"));
let touched = 0;
const out = [];
for (const e of seed) {
  if (e.english === d.goneProbe.seedEnglish) { touched++; continue; } // dropped from the list
  if (e.english === d.probe.seedEnglish) { e.russian = `${e.russian} (seed fix)`; touched++; }
  if (e.english === d.seedCorrectedEnglish) { e.latin_pamiri = `${e.latin_pamiri}-seedfix`; touched++; }
  out.push(e);
}
writeFileSync("seed_words.json", JSON.stringify(out, null, 2));
console.log(`release sim: correction ${d.interrupted.suggestionId} left "applying"; ${touched} seed entries changed`);
if (touched < 3) { console.error("release sim: could not find all seed entries"); process.exit(1); }
