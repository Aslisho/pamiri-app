// Full end-to-end test of the Deve API against a running server.
//
//   node script/e2e-test.mjs <baseUrl> <phase> <stateFile>
//
// phase "main"    — everything, with many random users; saves state for phase 2
// phase "restart" — run after the server restarted: data and logins must survive
// phase "reset"   — run after restarting with ADMIN_RESET_USERNAME/PASSWORD set
//
// The server must run with MODERATOR_USERNAMES=modtester and COOKIE_INSECURE=1.
import { readFileSync, writeFileSync } from "fs";
import { createServer } from "http";
import { createPublicKey, verify } from "crypto";

const base = process.argv[2] || "http://localhost:5055";
const phase = process.argv[3] || "main";
const stateFile = process.argv[4] || "./e2e-state.json";

let passed = 0, failed = 0;
const failures = [];
function check(cond, msg, extra) {
  if (cond) { passed++; return true; }
  failed++; failures.push(msg);
  console.log(`FAIL  ${msg}${extra !== undefined ? "  → " + JSON.stringify(extra).slice(0, 300) : ""}`);
  return false;
}
function section(name) { console.log(`\n== ${name}`); }

let ipCounter = 10;
function client(ip) {
  const fakeIp = ip || `10.0.${Math.floor(ipCounter / 250)}.${ipCounter++ % 250 + 1}`;
  const c = { cookie: "", ip: fakeIp };
  c.req = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": c.ip,
        ...(c.cookie ? { Cookie: c.cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) c.cookie = set.split(";")[0];
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
  return c;
}

const rand = (n = 6) => Math.random().toString(36).slice(2, 2 + n);
const noPrivate = (u) => !!u && !("password" in u) && !("email" in u);
function levelFromXp(xp) {
  const t = [[5000, 17], [4500, 16], [4000, 15], [3600, 14], [3200, 13], [2800, 12], [2400, 11], [2100, 10], [1800, 9], [1500, 8], [1200, 7], [1000, 6], [800, 5], [600, 4], [400, 3], [200, 2]];
  for (const [x, l] of t) if (xp >= x) return l;
  return 1;
}

async function newUser(prefix = "user") {
  const c = client();
  const username = `${prefix}_${rand(8)}`;
  const password = `pw-${rand(10)}`;
  const email = `${username}@example.com`.toLowerCase();
  const r = await c.req("POST", "/api/auth/register", { username, displayName: `${prefix} ${rand(3)}`, password, email });
  check(r.status === 200, `register ${username}`, r.data);
  return { c, username, password, email, id: r.data?.id };
}

// Speaker level ("native" or none): a decision needs a native speaker on the winning side
async function setLevel(u, speakerLevel) {
  const r = await u.c.req("PUT", "/api/me/about", { hometown: "", speakerLevel });
  check(r.status === 200, `${u.username}: speaker level ${speakerLevel ?? "none"}`, r.data);
}

async function playQuiz(u, { wrong = 0 } = {}) {
  const q = await u.c.req("GET", `/api/quiz/${u.id}`);
  if (!check(q.status === 200 && Array.isArray(q.data) && q.data.length >= 4, "quiz generated", q.data)) return null;
  let correct = 0;
  for (const [i, question] of q.data.entries()) {
    const right = i >= wrong;
    const answer = right ? question.correctAnswer : question.options.find((o) => o !== question.correctAnswer);
    const p = await u.c.req("POST", "/api/progress", { wordId: question.wordId, correct: true, answer });
    check(p.status === 200, "answer recorded", p.data);
    if (right) correct++;
  }
  const done = await u.c.req("POST", "/api/quiz/complete", { score: 999, totalQuestions: 999 });
  check(done.status === 200, "quiz complete accepted", done.data);
  check(done.data?.score === correct, `server score ${done.data?.score} = real ${correct}`);
  const expectedXp = correct * 2 + (correct === q.data.length ? 10 : 0);
  check(done.data?.xpEarned === expectedXp, `quiz XP ${done.data?.xpEarned} = ${expectedXp}`);
  check(done.data?.user && !("password" in done.data.user), "quiz result hides password hash");
  return { total: q.data.length, correct, xp: expectedXp };
}

async function integrity(users, label) {
  section(`Data integrity (${label})`);
  for (const u of users) {
    const s = await u.c.req("GET", `/api/users/${u.id}/stats`);
    const log = await u.c.req("GET", `/api/xp-log/${u.id}`);
    if (s.status !== 200 || !Array.isArray(log.data)) { check(false, `stats/xp-log for ${u.username}`, [s.status, log.status]); continue; }
    const sum = log.data.reduce((a, l) => a + (l.xpEarned || 0), 0);
    check(s.data.totalXp === sum, `${u.username}: total XP ${s.data.totalXp} equals XP log sum ${sum}`);
    check(s.data.level === levelFromXp(s.data.totalXp), `${u.username}: level ${s.data.level} matches XP ${s.data.totalXp}`);
    check(s.data.totalXp >= 0 && s.data.currentStreak >= 0, `${u.username}: no negative values`);
    check(noPrivate(s.data), `${u.username}: public stats hide private fields`);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
if (phase === "main") {
  section("Public endpoints");
  const anon = client();
  const health = await anon.req("GET", "/api/health");
  check(health.status === 200 && health.data?.status === "ok", "health ok");
  const words = await anon.req("GET", "/api/words");
  check(Array.isArray(words.data) && words.data.length >= 200, `dictionary has ${words.data?.length} words`);
  const sample = words.data?.[0] || {};
  check(sample.latinPamiri && sample.russian && sample.english && "tajik" in sample, "words have Shugni, Russian, English, Tajik");
  const dil = words.data?.find((w) => w.latinPamiri === "dil");
  check(dil && dil.russian.includes("сердце"), "dil = сердце is in the dictionary");
  const stats0 = await anon.req("GET", "/api/stats");
  check(typeof stats0.data?.wordCount === "number", "stats");
  const unauthWrite = await anon.req("POST", "/api/words", { latinPamiri: "x", english: "x", russian: "x", category: "Greetings and Basics" });
  check(unauthWrite.status === 401, "adding a word requires login");
  const unauthComplete = await anon.req("POST", "/api/quiz/complete", {});
  check(unauthComplete.status === 401, "quiz completion requires login");

  section("Installed app picks up new versions");
  {
    const page = await fetch(base + "/");
    const html = await page.text();
    check(page.status === 200 && /no-cache|no-store/.test(page.headers.get("cache-control") || ""), "index.html is re-checked on every visit", page.headers.get("cache-control"));
    check(!html.includes("registerSW.js"), "the app registers its service worker itself (no injected registerSW.js)");
    const sw = await fetch(base + "/sw.js");
    const swText = await sw.text();
    check(sw.status === 200 && /no-cache|no-store/.test(sw.headers.get("cache-control") || ""), "sw.js is re-checked on every visit", `${sw.status} ${sw.headers.get("cache-control")}`);
    check(/skipWaiting/.test(swText) && /clientsClaim/.test(swText), "a new version takes over at once (skipWaiting + clientsClaim)");
    check(swText.includes("push-sw.js"), "daily reminders still load in the service worker");
    const asset = (html.match(/assets\/[^"']+\.js/) || [])[0];
    if (asset) {
      const a = await fetch(base + "/" + asset);
      check(/immutable/.test(a.headers.get("cache-control") || ""), "hashed page files are cached long", a.headers.get("cache-control"));
    }
  }

  section("Word games (Шарики, Минута слов)");
  const gw = await anon.req("GET", "/api/words");
  const playable = (gw.data || []).filter((w) => w.latinPamiri && w.latinPamiri.trim().length <= 12 && !/\s/.test(w.latinPamiri.trim()) && w.russian);
  check(gw.status === 200 && playable.length >= 20, `games get enough words without login (${playable.length})`, gw.status);
  check(playable.every((w) => typeof w.id === "number" && typeof w.category === "string"), "game words carry id and topic");

  section("English messages");
  const loginBody = JSON.stringify({ username: `nobody_${rand(8)}`, password: "wrongpass1" });
  const ruLogin = await fetch(base + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.9.9.1" }, body: loginBody });
  const enLogin = await fetch(base + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.9.9.2", "X-Deve-Lang": "en" }, body: loginBody });
  const ruErr = (await ruLogin.json().catch(() => ({}))).error || "";
  const enErr = (await enLogin.json().catch(() => ({}))).error || "";
  check(/[А-Яа-яЁё]/.test(ruErr), "a wrong log in is explained in Russian by default", ruErr);
  check(enErr && !/[А-Яа-яЁё]/.test(enErr), "with English chosen, the same message comes in English", enErr);

  section("Registration validation");
  const bad = [
    [{ username: "ab", displayName: "A", password: "secret1" }, "too-short username"],
    [{ username: "имя кириллицей", displayName: "A", password: "secret1" }, "username with spaces/Cyrillic"],
    [{ username: "x".repeat(40), displayName: "A", password: "secret1" }, "too-long username"],
    [{ username: `ok_${rand()}`, displayName: "A", password: "12345" }, "too-short password"],
    [{ username: `ok_${rand()}`, displayName: "   ", password: "secret1" }, "blank display name"],
    [{ username: `ok_${rand()}`, displayName: "A", password: "secret1", email: "not-an-email" }, "invalid email"],
  ];
  for (const [body, label] of bad) {
    const r = await client().req("POST", "/api/auth/register", body);
    check(r.status === 400 && typeof r.data?.error === "string", `rejects ${label}`, r);
  }
  const flood = client();
  let limited = false;
  for (let i = 0; i < 32; i++) {
    const r = await flood.req("POST", "/api/auth/register", { username: `fl_${rand(8)}`, displayName: "F", password: "secret12" });
    if (r.status === 429) limited = true;
  }
  check(limited, "mass sign-ups from one address are slowed down");

  section("Accounts");
  const alice = await newUser("alice");
  const meA = await alice.c.req("GET", "/api/auth/me");
  check(meA.status === 200 && meA.data.username === alice.username, "session works after register");
  check(meA.data && !("password" in meA.data), "own profile hides password hash");
  const dupCase = await client().req("POST", "/api/auth/register", { username: alice.username.toUpperCase(), displayName: "X", password: "secret12" });
  check(dupCase.status === 409, "same username in other letter case is taken");
  const dupEmail = await client().req("POST", "/api/auth/register", { username: `other_${rand()}`, displayName: "X", password: "secret12", email: alice.email.toUpperCase() });
  check(dupEmail.status === 409, "email already used is rejected");

  const out = await alice.c.req("POST", "/api/auth/logout");
  check(out.status === 200, "logout");
  check((await alice.c.req("GET", "/api/auth/me")).status === 401, "logged out session is gone");
  const wrong = await alice.c.req("POST", "/api/auth/login", { usernameOrEmail: alice.username, password: "wrong-password" });
  check(wrong.status === 401, "wrong password rejected");
  const byEmail = await alice.c.req("POST", "/api/auth/login", { usernameOrEmail: alice.email, password: alice.password });
  check(byEmail.status === 200, "login with email");
  await alice.c.req("POST", "/api/auth/logout");
  const byUpper = await alice.c.req("POST", "/api/auth/login", { usernameOrEmail: alice.username.toUpperCase(), password: alice.password });
  check(byUpper.status === 200, "login with username in other letter case");

  const cpWrong = await alice.c.req("POST", "/api/auth/change-password", { currentPassword: "nope-nope", newPassword: "newpass123" });
  check(cpWrong.status === 401, "change password needs the current password");
  const cpOk = await alice.c.req("POST", "/api/auth/change-password", { currentPassword: alice.password, newPassword: "newpass123" });
  check(cpOk.status === 200, "change password");
  alice.password = "newpass123";
  await alice.c.req("POST", "/api/auth/logout");
  check((await alice.c.req("POST", "/api/auth/login", { usernameOrEmail: alice.username, password: "newpass123" })).status === 200, "login with new password");

  const prefBad = await alice.c.req("PUT", "/api/users/preferences", { preferredLanguage: "xx", preferredScript: "latin" });
  check(prefBad.status === 400, "invalid preferences rejected");
  const prefOk = await alice.c.req("PUT", "/api/users/preferences", { preferredLanguage: "ru", preferredScript: "cyrillic" });
  check(prefOk.status === 200 && prefOk.data.preferredScript === "cyrillic", "preferences saved");
  await alice.c.req("PUT", "/api/users/preferences", { preferredLanguage: "ru", preferredScript: "latin" });

  const forgotUnknown = await client().req("POST", "/api/auth/forgot-password", { email: "nobody-here@example.com" });
  check(forgotUnknown.status === 200, "forgot password does not reveal unknown emails");
  const resetBad = await client().req("POST", "/api/auth/reset-password", { token: "AAAAAAAA", newPassword: "whatever1" });
  check(resetBad.status === 400, "invalid reset code rejected");

  section("Moderator from MODERATOR_USERNAMES");
  const modC = client();
  const modReg = await modC.req("POST", "/api/auth/register", { username: "modtester", displayName: "Mod", password: "modpass123", email: "mod@example.com" });
  check(modReg.status === 200 && modReg.data?.role === "moderator", "modtester becomes moderator", modReg.data);
  const mod = { c: modC, id: modReg.data?.id, username: "modtester" };
  check((await alice.c.req("GET", "/api/admin/users")).status === 403, "normal user cannot open admin");
  const adminUsers = await mod.c.req("GET", "/api/admin/users");
  check(adminUsers.status === 200 && adminUsers.data.every((u) => !("password" in u)), "admin user list has no password hashes");

  section("Voting needs a finished lesson");
  const fresh = await newUser("fresh");
  const freshWord = await alice.c.req("POST", "/api/words", { latinPamiri: `fw${rand(6)}`, english: "fresh test", russian: "свежий тест", category: "Greetings and Basics" });
  check(freshWord.status === 200, "word for eligibility test");
  const early = await fresh.c.req("POST", `/api/words/${freshWord.data?.id}/vote`, { voteType: "up" });
  check(early.status === 403, "new account without a lesson cannot vote", early.data);
  check((await fresh.c.req("POST", "/api/progress", { wordId: 1, correct: true, answer: "x" })).status === 400, "answers outside a lesson are refused");

  section("Path lesson with spaced repetition");
  const pl = await fresh.c.req("GET", `/api/quiz/${fresh.id}`);
  check(pl.status === 200 && pl.data.length >= 4, "path lesson generated", pl.data);
  const PATH = ["Greetings and Basics", "Numbers and Quantities", "Pronouns and Particles", "Family and Kinship"];
  check(pl.data.length === 8, `first lesson introduces 8 words (got ${pl.data.length})`);
  check(pl.data.every((q) => q.isNew), "first lesson: every word is new");
  // Emoji steps: a new word with a picture is asked "which picture?", with a warm-up in the learner's language
  const withPic = pl.data.filter((q) => q.emoji);
  check(withPic.length > 0, `first lesson has words with pictures (${withPic.length})`);
  check(withPic.every((q) => q.direction === "pamiri_to_emoji" && q.correctAnswer === q.emoji && q.options.length === 4 && new Set(q.options).size === 4),
    "new picture words ask for the picture", withPic);
  check(withPic.every((q) => q.warmup && q.warmup.options[q.warmup.answerIndex]?.russian === q.meaning?.russian), "warm-up has the right meaning", withPic.map((q) => q.warmup));
  check(pl.data.filter((q) => !q.emoji).every((q) => q.direction === "pamiri_to_meaning" && !q.warmup), "new words without a picture use text");
  check(pl.data.every((q) => q.shugni && q.meaning?.russian), "every question carries the word and its meaning for the meet card");
  check(pl.data[0].category === "Greetings and Basics" || pl.data.some((q) => q.category === "Greetings and Basics"), "path starts with Greetings");
  const greetCount = words.data.filter((w) => w.category === "Greetings and Basics").length;
  check(pl.data.filter((q) => q.category === "Greetings and Basics").length === Math.min(8, greetCount),
    `all ${greetCount} Greetings words come before the next topic`);
  check(pl.data.every((q) => PATH.includes(q.category)), "only topics at the start of the path");
  const firstNew = pl.data.findIndex((q) => !q.isNew);
  check(firstNew === -1 || pl.data.slice(firstNew).every((q) => !q.isNew), "new words come first");
  const learnedRight = new Set();
  for (const [i, q] of pl.data.entries()) {
    const right = i % 3 !== 0;
    const ans = right ? q.correctAnswer : q.options.find((o) => o !== q.correctAnswer);
    const r = await fresh.c.req("POST", "/api/progress", { wordId: q.wordId, correct: true, answer: ans });
    check(r.status === 200 && r.data.review && r.data.correct === right, "answer graded and scheduled", r.data);
    if (right) {
      learnedRight.add(q.wordId);
      const days = (Date.parse(r.data.review.nextReviewAt) - Date.now()) / 86400000;
      check(days > 0.9 && days < 1.1, `correct new word comes back in 1 day (got ${days.toFixed(2)})`);
    } else {
      const mins = (Date.parse(r.data.review.nextReviewAt) - Date.now()) / 60000;
      check(mins > 5 && mins < 15, `wrong word comes back in ~10 minutes (got ${mins.toFixed(1)})`);
    }
  }
  const again1 = await fresh.c.req("POST", "/api/progress", { wordId: pl.data[0].wordId, correct: true, answer: pl.data[0].correctAnswer });
  check(again1.status === 200 && again1.data.review === null, "second answer to the same word is not counted again");
  const plDone = await fresh.c.req("POST", "/api/quiz/complete", {});
  check(plDone.status === 200 && plDone.data.score === learnedRight.size, "path lesson graded");
  const pl2 = await fresh.c.req("GET", `/api/quiz/${fresh.id}`);
  const lesson1Ids = new Set(pl.data.map((q) => q.wordId));
  check(pl2.status === 200 && pl2.data.filter((q) => q.isNew).length >= 3, "second lesson brings new words", pl2.data?.map((q) => q.isNew));
  check(pl2.data.filter((q) => q.isNew).every((q) => !lesson1Ids.has(q.wordId)), "words marked new really are new");
  check(!pl2.data.some((q) => q.isReview), "nothing is due for review yet (next review is tomorrow)");
  const cats = (await fresh.c.req("GET", `/api/words/categories/${fresh.id}`)).data;
  const reachedCats = new Set([...pl.data, ...pl2.data].map((q) => q.category));
  check([...reachedCats].every((c) => cats.find((x) => x.category === c)?.unlocked), "topics reached on the path open for practice");
  await fresh.c.req("POST", "/api/quiz/complete", {}).catch(() => {});

  section("Daily goal and streak");
  const ls = await fresh.c.req("GET", "/api/learning");
  check(ls.status === 200 && ls.data.xpToday === plDone.data.xpEarned, `XP today ${ls.data?.xpToday} = lesson XP ${plDone.data?.xpEarned}`);
  check(ls.data?.streak === 1 && ls.data?.studiedToday === true, "streak 1 after the first lesson", ls.data);
  check(ls.data?.dailyGoal === 20 && ls.data?.streakFreezes === 0, "defaults: goal 20 XP, no freezes yet");
  check((await fresh.c.req("PUT", "/api/learning", { dailyGoal: 15 })).status === 400, "only 10/20/30/50 goals allowed");
  check((await fresh.c.req("PUT", "/api/learning", { timezone: "Mars/Olympus" })).status === 400, "unknown time zone refused");
  check((await fresh.c.req("PUT", "/api/learning", { reminderHour: 25 })).status === 400, "reminder hour must be 0–23");
  const g10 = await fresh.c.req("PUT", "/api/learning", { dailyGoal: 10, timezone: "Asia/Dushanbe" });
  check(g10.status === 200 && g10.data.dailyGoal === 10 && g10.data.goalReached === (plDone.data.xpEarned >= 10), "daily goal saved", g10.data);
  check((await anon.req("GET", "/api/learning")).status === 401, "learning status needs login");

  section("20 random users take quizzes");
  const users = [alice];
  for (let i = 0; i < 19; i++) users.push(await newUser("learner"));
  for (const [i, u] of users.entries()) {
    const res = await playQuiz(u, { wrong: i % 4 });
    if (!res) continue;
    const me = await u.c.req("GET", "/api/auth/me");
    check(me.data?.currentStreak === 1, `${u.username}: streak starts at 1`);
  }
  const fake = await users[1].c.req("POST", "/api/quiz/complete", { score: 10, totalQuestions: 10 });
  check(fake.status === 400, "made-up quiz result refused");

  section("Match game");
  const greetings = words.data.filter((w) => w.category === "Greetings and Basics").slice(0, 4);
  const mu = users[2];
  const start = await mu.c.req("POST", "/api/game/start", { wordIds: greetings.map((w) => w.id) });
  check(start.status === 200 && start.data.count === 4, "match game started", start.data);
  await mu.c.req("POST", "/api/progress", { wordId: greetings[0].id, correct: false, matchedWordId: greetings[1].id });
  for (const w of greetings) await mu.c.req("POST", "/api/progress", { wordId: w.id, correct: true, matchedWordId: w.id });
  const mDone = await mu.c.req("POST", "/api/quiz/complete", {});
  check(mDone.status === 200 && mDone.data.score === 4 && mDone.data.xpEarned === 18, "match graded on server (4/4, 18 XP)", mDone.data);
  const fakeMatch = await mu.c.req("POST", "/api/game/start", { wordIds: [999999, 888888] });
  check(fakeMatch.status === 400, "match game with unknown words refused");

  section("Community words: add → vote → auto-approve");
  const author = users[3];
  const newWord = { latinPamiri: `tst${rand(5)}`, cyrillicPamiri: "", english: "test word", russian: "тестовое слово", tajik: "калимаи санҷишӣ", category: "Greetings and Basics" };
  const add = await author.c.req("POST", "/api/words", newWord);
  check(add.status === 200 && add.data.verified === false, "word submitted for review", add.data);
  const wid = add.data?.id;
  const xpBefore = (await author.c.req("GET", "/api/auth/me")).data.totalXp;
  check((await users[4].c.req("POST", "/api/words", { ...newWord, latinPamiri: newWord.latinPamiri.toUpperCase() })).status === 409, "duplicate word (other letter case) rejected");
  const dupExact = await anon.req("GET", `/api/words/check-duplicate?latin=${encodeURIComponent(newWord.latinPamiri.toUpperCase())}`);
  check(dupExact.data.exists === true && dupExact.data.word?.id === wid, "duplicate check finds the same spelling");
  const accented = newWord.latinPamiri.replace("t", "ṭ");
  const dupSimilar = await anon.req("GET", `/api/words/check-duplicate?latin=${encodeURIComponent(accented)}`);
  check(dupSimilar.data.exists === false && dupSimilar.data.similar === true && dupSimilar.data.word?.id === wid, "duplicate check hints at a similar spelling (accents ignored)", dupSimilar.data);
  check((await author.c.req("POST", "/api/words", { ...newWord, latinPamiri: `x${rand()}`, category: "Not a category" })).status === 400, "unknown category rejected");
  check((await author.c.req("POST", "/api/words", { ...newWord, latinPamiri: "   " })).status === 400, "blank word rejected");
  check((await author.c.req("POST", "/api/words/" + wid + "/vote", { voteType: "up" })).status === 400, "author cannot vote for own word");
  const review = await users[4].c.req("GET", "/api/words/pending-review");
  check(Array.isArray(review.data) && review.data.some((w) => w.id === wid), "word appears in other users' review queue");
  const rules = (await anon.req("GET", "/api/community/rules")).data;
  const expectedRequired = Math.min(10, Math.max(3, Math.ceil(rules.activeLearners * 0.15)));
  check(rules.requiredVotes === expectedRequired, `votes needed ${rules.requiredVotes} = 15% of ${rules.activeLearners} active (min 3, max 10)`);
  check(rules.approvePercent === 75 && rules.rejectPercent === 40, "75% yes approves, under 40% rejects");
  section("The crowd alone can't decide: a native speaker must agree");
  const crowdW = await users[2].c.req("POST", "/api/words", { ...newWord, latinPamiri: `crowd${rand(5)}` });
  let crowdLast = null;
  for (let i = 0; i < rules.requiredVotes + 1; i++) {
    crowdLast = await users[5 + i].c.req("POST", `/api/words/${crowdW.data.id}/vote`, { voteType: "up" });
  }
  check(crowdLast?.data?.decision === "pending", `${rules.requiredVotes + 1} "верно" votes without a native speaker: still waiting`, crowdLast?.data);
  const crowdNative = users[5 + rules.requiredVotes + 1];
  await setLevel(crowdNative, "native");
  const crowdYes = await crowdNative.c.req("POST", `/api/words/${crowdW.data.id}/vote`, { voteType: "up" });
  check(crowdYes.data?.decision === "approved", "a native speaker's 👍 lets the crowd's decision through", crowdYes.data);
  // A native speaker (2) and learners (½ each): the same people as plain voters would reach the bar
  const learnerW = await users[2].c.req("POST", "/api/words", { ...newWord, latinPamiri: `lrn${rand(5)}` });
  const learners = users.slice(5, 5 + rules.requiredVotes - 2);
  for (const u of learners) await setLevel(u, "learner");
  await setLevel(crowdNative, "native");
  let learnerLast = null;
  for (const u of [crowdNative, ...learners]) {
    learnerLast = await u.c.req("POST", `/api/words/${learnerW.data.id}/vote`, { voteType: "up" });
  }
  check(learnerLast?.data?.decision === "pending", "votes from people learning from zero count half", learnerLast?.data);
  for (const u of [crowdNative, ...learners]) await setLevel(u, null);

  section("Community accepts a word");
  let auto = null;
  const lastYes = users[4 + rules.requiredVotes - 1];
  await setLevel(lastYes, "native");
  const voterXp0 = (await users[4].c.req("GET", "/api/auth/me")).data.totalXp;
  for (let i = 4; i < 4 + rules.requiredVotes + 1 && auto === null; i++) {
    const r = await users[i].c.req("POST", `/api/words/${wid}/vote`, { voteType: "up" });
    check(r.status === 200, `vote ${i - 3}`, r.data);
    if (i === 4) check(r.data.xpEarned === 0, "a vote by itself earns no XP");
    if (i - 3 < rules.requiredVotes) check(r.data.decision === "pending", `still pending after ${i - 3} votes`);
    if (r.data?.autoApproved) auto = i - 3;
  }
  check(auto === rules.requiredVotes, `approved exactly when ${rules.requiredVotes} votes are in (got ${auto})`);
  await setLevel(lastYes, null);
  const voterXp1 = (await users[4].c.req("GET", "/api/auth/me")).data.totalXp;
  check(voterXp1 - voterXp0 === 8, `reviewer got 8 XP only for agreeing with the community (got ${voterXp1 - voterXp0})`);
  const chk = await users[4].c.req("GET", "/api/me/checking");
  check(chk.status === 200 && chk.data.unseen.items.some((it) => it.id === wid && it.matched && it.xp === 8), "checking results show the word went your way", chk.data);
  check(chk.data.decided >= 1 && chk.data.matched >= 1, "checking counts decided votes", chk.data);
  check((await users[4].c.req("POST", "/api/me/checking/seen")).status === 200, "checking results marked as seen");
  check((await users[4].c.req("GET", "/api/me/checking")).data.unseen.count === 0, "seen results are not shown again");
  check((await anon.req("GET", "/api/me/checking")).status === 401, "checking results need sign-in");
  const again = await users[4].c.req("POST", `/api/words/${wid}/vote`, { voteType: "up" });
  check(again.data?.xpEarned === 0, "voting twice gives no extra XP");
  const xpAfter = (await author.c.req("GET", "/api/auth/me")).data.totalXp;
  check(xpAfter - xpBefore === 50, `author got +50 XP on approval (got ${xpAfter - xpBefore})`);
  const dict2 = await anon.req("GET", "/api/words");
  check(dict2.data.some((w) => w.id === wid && w.verified), "approved word is in the public dictionary");
  // An accepted word goes straight into lessons: a new learner meets it in the first lesson
  const learnerN = await newUser("newlearner");
  const firstLesson = await learnerN.c.req("GET", `/api/quiz/${learnerN.id}`);
  check(firstLesson.status === 200 && firstLesson.data.some((q) => q.wordId === wid && q.isNew), "accepted community word is in the next lesson", firstLesson.data?.map?.((q) => q.wordId));
  const topicLesson = await learnerN.c.req("GET", `/api/quiz/${learnerN.id}?category=${encodeURIComponent(newWord.category)}`);
  check(topicLesson.status === 200, "topic lesson still works with the new word");

  section("Moderator approve / reject");
  const w2 = await users[9].c.req("POST", "/api/words", { ...newWord, latinPamiri: `mod${rand(5)}` });
  const w3 = await users[9].c.req("POST", "/api/words", { ...newWord, latinPamiri: `rej${rand(5)}` });
  const pending = await mod.c.req("GET", "/api/words/pending");
  check(pending.status === 200 && pending.data.some((w) => w.id === w2.data.id), "moderator sees pending words");
  check((await users[9].c.req("POST", `/api/words/${w2.data.id}/approve`)).status === 403, "normal user cannot approve");
  const x0 = (await users[9].c.req("GET", "/api/auth/me")).data.totalXp;
  check((await mod.c.req("POST", `/api/words/${w2.data.id}/approve`)).status === 200, "moderator approves");
  await mod.c.req("POST", `/api/words/${w2.data.id}/approve`);
  const x1 = (await users[9].c.req("GET", "/api/auth/me")).data.totalXp;
  check(x1 - x0 === 50, `approving twice still gives +50 only once (got ${x1 - x0})`);
  check((await mod.c.req("POST", `/api/words/${w3.data.id}/reject`, { reason: "not_shugni", note: "Это таджикское слово" })).status === 200, "moderator rejects with a reason");
  const dict3 = await anon.req("GET", "/api/words");
  check(!dict3.data.some((w) => w.id === w3.data.id), "rejected word is not in the dictionary");

  section("Trusted experts decide at once");
  const expertU = users[15];
  check((await users[9].c.req("GET", "/api/admin/experts")).status === 403, "normal user cannot see experts");
  check((await users[9].c.req("POST", "/api/admin/experts", { username: expertU.username })).status === 403, "normal user cannot add experts");
  check((await mod.c.req("POST", "/api/admin/experts", { username: "nobody_" + rand(8) })).status === 404, "unknown username is refused");
  check((await mod.c.req("POST", "/api/admin/experts", { username: expertU.username })).status === 200, "moderator makes a user an expert");
  const exList = await mod.c.req("GET", "/api/admin/experts");
  check(exList.status === 200 && exList.data.experts.some((x) => x.id === expertU.id), "expert is listed", exList.data);
  check((await expertU.c.req("GET", "/api/me/expert")).data?.expert === true, "expert knows they are an expert");
  check((await users[16].c.req("GET", "/api/me/expert")).data?.expert === false, "other users are not experts");
  const exGood = await users[13].c.req("POST", "/api/words", { ...newWord, latinPamiri: `exg${rand(5)}` });
  const exUp = await expertU.c.req("POST", `/api/words/${exGood.data.id}/vote`, { voteType: "up" });
  check(exUp.status === 200 && exUp.data.decision === "approved" && exUp.data.autoApproved, "one expert 👍 adds the word at once", exUp.data);
  check((await anon.req("GET", "/api/words")).data.some((w) => w.id === exGood.data.id && w.verified), "expert-approved word is in the dictionary");
  const exSearch = (await anon.req("GET", `/api/search?q=${encodeURIComponent(exGood.data.latinPamiri)}`)).data;
  check(exSearch.results?.find((r) => r.id === exGood.data.id)?.trust === "confirmed", "search shows an expert-approved word as «Confirmed»", exSearch);
  const exBad = await users[13].c.req("POST", "/api/words", { ...newWord, latinPamiri: `exb${rand(5)}` });
  await users[16].c.req("POST", `/api/words/${exBad.data.id}/vote`, { voteType: "up" });
  const exDown = await expertU.c.req("POST", `/api/words/${exBad.data.id}/vote`, { voteType: "down" });
  check(exDown.status === 200 && exDown.data.decision === "rejected", "one expert 👎 turns the word down at once", exDown.data);
  check(!(await anon.req("GET", "/api/words")).data.some((w) => w.id === exBad.data.id), "expert-rejected word is not in the dictionary");
  check((await mod.c.req("DELETE", `/api/admin/experts/${expertU.id}`)).status === 200, "moderator removes the expert");
  check((await expertU.c.req("GET", "/api/me/expert")).data?.expert === false, "removed expert is a normal voter again");
  const exAfter = await users[13].c.req("POST", "/api/words", { ...newWord, latinPamiri: `exa${rand(5)}` });
  const exAfterVote = await expertU.c.req("POST", `/api/words/${exAfter.data.id}/vote`, { voteType: "up" });
  check(exAfterVote.data?.decision === "pending", "a former expert's vote counts like anyone's", exAfterVote.data);

  section("Anyone can apply to be an expert; trusted checkers need no one");
  const applicant = users[17];
  const st0 = await applicant.c.req("GET", "/api/me/expert");
  check(st0.data?.expert === false && st0.data?.trusted === false && st0.data?.trustedWeight === 5 && st0.data?.application === null, "new user: not an expert, not trusted yet", st0.data);
  check(st0.data?.progress?.needDecided === 25 && st0.data.progress.needPercent === 90 && typeof st0.data.progress.decided === "number", "progress to Знаток языка is shown", st0.data);
  check((await anon.req("POST", "/api/me/expert/apply", { note: "native speaker" })).status === 401, "applying needs sign-in");
  check((await applicant.c.req("POST", "/api/me/expert/apply", { note: "a" })).status === 400, "an empty application is refused");
  check((await applicant.c.req("POST", "/api/me/expert/apply", { note: "Из Хорога, говорю с детства" })).status === 200, "user applies to be an expert");
  check((await applicant.c.req("GET", "/api/me/expert")).data?.application === "new", "the app shows the application was sent");
  await new Promise((r) => setTimeout(r, 300));
  const apps = await mod.c.req("GET", "/api/admin/experts");
  check(apps.data.applications?.some((a) => a.id === applicant.id && a.note.includes("Хорога")), "moderator sees the application", apps.data.applications);
  check(Array.isArray(apps.data.trusted) && apps.data.trustedRule?.weight === 5, "moderator sees the trusted checkers rule");
  const inbox = await mod.c.req("GET", "/api/admin/events?kind=feedback&limit=20");
  check(JSON.stringify(inbox.data).includes("хочет стать экспертом"), "the application reaches the owner's inbox and Telegram");
  check((await mod.c.req("POST", "/api/admin/experts", { username: applicant.username })).status === 200, "one tap accepts the application");
  check((await applicant.c.req("GET", "/api/me/expert")).data?.expert === true, "accepted applicant is an expert");
  check(!(await mod.c.req("GET", "/api/admin/experts")).data.applications.some((a) => a.id === applicant.id), "accepted application leaves the list");
  await mod.c.req("DELETE", `/api/admin/experts/${applicant.id}`);
  const decl = users[18];
  await decl.c.req("POST", "/api/me/expert/apply", { note: "Хочу помочь со словами" });
  check((await mod.c.req("POST", `/api/admin/experts/applications/${decl.id}/decline`)).status === 200, "moderator can say not now");
  check(!(await mod.c.req("GET", "/api/admin/experts")).data.applications.some((a) => a.id === decl.id), "declined application leaves the list");

  section("Old dictionaries count as evidence (source_checks.json)");
  const srcW = await users[13].c.req("POST", "/api/words", { ...newWord, latinPamiri: "Joga", russian: "посуда" });
  const srcInfo = await anon.req("GET", `/api/words/${srcW.data.id}/sources`);
  check(srcInfo.status === 200 && srcInfo.data.summary?.status === "karamshoev" && srcInfo.data.summary.points === 6, "a word found in Karamshoev's dictionary gets 6 points", srcInfo.data);
  const srcFeed = await users[14].c.req("GET", "/api/feed?tab=new");
  const srcItem = (srcFeed.data.items ?? []).find((w) => w.id === srcW.data.id);
  check(srcItem?.dictCheck?.status === "karamshoev", "the word card shows the dictionary match", srcItem?.dictCheck);
  const srcVote = await users[14].c.req("POST", `/api/words/${srcW.data.id}/vote`, { voteType: "up" });
  check(srcVote.data?.decision === "approved", "the dictionary counts as someone who knows: one 👍 is enough", srcVote.data);

  section("👎 says what is wrong; a different spelling becomes a correction");
  const rsW = await users[13].c.req("POST", "/api/words", { ...newWord, latinPamiri: `rsn${rand(5)}` });
  const rsBad = await users[14].c.req("POST", `/api/words/${rsW.data.id}/vote`, { voteType: "down", reason: "made_up" });
  check(rsBad.status === 200 && rsBad.data.reason === null, "an unknown reason is ignored", rsBad.data);
  const rsMeaning = await users[15].c.req("POST", `/api/words/${rsW.data.id}/vote`, { voteType: "down", reason: "meaning" });
  check(rsMeaning.data?.reason === "meaning", "reason «Другое значение» is saved", rsMeaning.data);
  const fixSpelling = `rsf${rand(5)}`;
  const rsSpell = await users[16].c.req("POST", `/api/words/${rsW.data.id}/vote`, { voteType: "down", reason: "spelling", fix: fixSpelling });
  check(rsSpell.data?.reason === "spelling" && rsSpell.data.proposedSpelling, "«Пишется иначе» sends the voter's spelling", rsSpell.data);
  const rsSugs = await anon.req("GET", `/api/words/${rsW.data.id}/suggestions`);
  check(JSON.stringify(rsSugs.data).includes(fixSpelling), "the spelling waits as a correction for others to vote on", rsSugs.data);
  check(rsSpell.data?.decision === "pending", "a spelling 👎 does not count against the word itself", rsSpell.data);

  section("Another spelling joins the word; speakers pick which one to show");
  const fw = await users[13].c.req("POST", "/api/words", { ...newWord, latinPamiri: `frm${rand(5)}`, russian: "пробное слово формы" });
  const fwExpert = users[15];
  await mod.c.req("POST", "/api/admin/experts", { username: fwExpert.username });
  await fwExpert.c.req("POST", `/api/words/${fw.data.id}/vote`, { voteType: "up" });
  await mod.c.req("DELETE", `/api/admin/experts/${fwExpert.id}`);
  const mm = await anon.req("GET", `/api/words/meaning-match?ru=${encodeURIComponent("пробное слово формы")}&en=`);
  check(mm.status === 200 && mm.data.some((w) => w.id === fw.data.id), "the add page finds a word with the same meaning", mm.data);
  const altForm = `alt${rand(5)}`;
  const vs = await users[14].c.req("POST", `/api/words/${fw.data.id}/suggest`, { kind: "variant", latinPamiri: altForm, english: newWord.english, russian: "пробное слово формы" });
  check(vs.status === 200, "another spelling is sent", vs.data);
  await mod.c.req("POST", `/api/suggestions/${vs.data.suggestion.id}/approve`);
  const fp0 = await anon.req("GET", `/api/words/${fw.data.id}/forms`);
  check(fp0.data?.forms?.length === 2 && fp0.data.forms.some((f) => f.latinPamiri === altForm && !f.main), "the new spelling joins as «также говорят», nothing is replaced", fp0.data);
  check((await anon.req("GET", "/api/words")).data.find((w) => w.id === fw.data.id)?.latinPamiri !== altForm, "the word keeps its spelling for now");
  const alt = fp0.data.forms.find((f) => f.latinPamiri === altForm);
  check((await users[17].c.req("POST", `/api/words/${fw.data.id}/forms/pick`, { versionId: alt.id })).status === 403, "a learner cannot pick spellings");
  await setLevel(users[17], "native");
  const pk1 = await users[17].c.req("POST", `/api/words/${fw.data.id}/forms/pick`, { versionId: alt.id });
  check(pk1.status === 200 && pk1.data.xpEarned === 2, "a speaker picks a spelling, +2 XP", pk1.data);
  check(pk1.data.forms[0].latinPamiri === altForm && pk1.data.forms[0].mine && pk1.data.forms[0].main, "the favourite spelling is shown first", pk1.data.forms);
  check((await anon.req("GET", "/api/words")).data.find((w) => w.id === fw.data.id)?.latinPamiri === altForm, "the dictionary shows the favourite");
  const pk2 = await users[17].c.req("POST", `/api/words/${fw.data.id}/forms/pick`, { versionId: alt.id });
  check(pk2.data?.xpEarned === 0, "picking again gives no more XP", pk2.data);
  check(pk1.data.settled === null && pk1.data.rule.minPickers === 15, "one pick does not settle the spelling", pk1.data);
  await setLevel(users[17], null);

  section("Search-first dictionary: one search over all words, most trusted first");
  {
    const search = async (q, extra = "") => (await users[5].c.req("GET", `/api/search?q=${encodeURIComponent(q)}${extra}`)).data;
    const find = (r, id) => (r?.results ?? []).find((x) => x.id === id);
    const TRUST = ["confirmed", "dictionary", "community", "unchecked"];
    const wordsBefore = (await anon.req("GET", "/api/words")).data.length;

    // Trust levels
    const sPending = await search(rsW.data.latinPamiri);
    check(find(sPending, rsW.data.id)?.trust === "unchecked" && find(sPending, rsW.data.id)?.verified === false, "a waiting word is found too, as «Not checked yet»", sPending);
    const guestPending = (await anon.req("GET", `/api/search?q=${encodeURIComponent(rsW.data.latinPamiri)}`)).data;
    check(!find(guestPending, rsW.data.id), "a guest doesn't see words nobody has checked yet", guestPending);
    check((await anon.req("GET", `/api/dictionary/word/${rsW.data.id}`)).status === 404 && (await users[5].c.req("GET", `/api/dictionary/word/${rsW.data.id}`)).status === 200, "an unchecked word's page is for signed-in people only");
    check((await anon.req("GET", `/api/dictionary/word/${srcW.data.id}`)).data?.word?.addedByUserId === null, "the word page doesn't show who added the word");
    check(find(await search(exGood.data.latinPamiri), exGood.data.id)?.trust === "community", "once that expert is removed, the word counts as «Community-approved»");
    const sJoga = find(await search("joga"), srcW.data.id);
    check(sJoga?.trust === "dictionary" && sJoga.sources.includes("karamshoev"), "a word found in Karamshoev's dictionary is «In dictionaries»", sJoga);
    check(find(await search(w2.data.latinPamiri), w2.data.id)?.trust === "community", "a word the community (moderator) accepted is «Community-approved»");

    // Languages and spellings
    const sRu = await search("тестовое");
    check(sRu.total > 0 && sRu.results.every((r) => /тестов/i.test(r.russian) || r.matchedIn !== "russian"), "Russian meaning finds words", sRu.total);
    check(find(await search("test word"), exGood.data.id) !== undefined, "English meaning finds words");
    check(find(await search("калимаи санчиши"), exGood.data.id) !== undefined, "Tajik meaning without ҷ/ӣ still finds words");
    const order = sRu.results.map((r) => TRUST.indexOf(r.trust));
    check(order.every((v, i) => i === 0 || order[i - 1] <= v), "results come most trusted first", sRu.results.map((r) => r.trust));
    const all = (await anon.req("GET", "/api/words")).data;
    const nan = all.find((w) => w.latinPamiri === "nān");
    if (nan) check(find(await search("nan"), nan.id) !== undefined, "no accents typed: «nan» finds nān");
    const withSh = all.find((w) => /^[a-zāēīōūů]*š[a-zāēīōūů]*$/i.test(w.latinPamiri));
    if (withSh) {
      const typed = withSh.latinPamiri.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
      const sh = withSh.latinPamiri.toLowerCase().replace(/š/g, "sh").normalize("NFD").replace(/[̀-ͯ]/g, "");
      check(find(await search(sh), withSh.id) !== undefined, `phone-keyboard spelling: «${sh}» finds ${withSh.latinPamiri}`);
      check(find(await search(typed), withSh.id) !== undefined, `plain letters: «${typed}» finds ${withSh.latinPamiri}`);
    }
    const cyrForm = "тсткир" + Array.from({ length: 5 }, () => "абвгдежзиклмнопрст"[Math.floor(Math.random() * 18)]).join("");
    const cyrW = await users[13].c.req("POST", "/api/words", { ...newWord, latinPamiri: `cyr${rand(5)}`, cyrillicPamiri: cyrForm, russian: "кириллический тест" });
    check(find(await search(cyrForm), cyrW.data?.id) !== undefined, "Shugni written in Cyrillic is found", cyrW.data);
    const sOld = find(await search(fw.data.latinPamiri), fw.data.id);
    check(sOld !== undefined && sOld.latinPamiri === altForm && sOld.matchedText === fw.data.latinPamiri, "another spelling of a word finds it, and says which spelling matched", sOld);

    // Empty query, topics
    check((await search("")).results.length === 0, "an empty search returns nothing (no long list)");
    const topic = await search("", "&category=" + encodeURIComponent("Family and Kinship"));
    check(topic.results.length > 0 && topic.results.every((r) => r.category === "Family and Kinship" && r.verified), "browsing a topic shows its words from the dictionary");

    // Word page and word of the day
    const wp = await anon.req("GET", `/api/dictionary/word/${fw.data.id}`);
    check(wp.status === 200 && wp.data.word.latinPamiri === altForm && wp.data.also.includes(fw.data.latinPamiri) && TRUST.includes(wp.data.trust), "word page: main spelling, other spellings, trust", wp.data);
    const wpJoga = await anon.req("GET", `/api/dictionary/word/${srcW.data.id}`);
    check(wpJoga.data?.sources?.includes("karamshoev"), "word page lists the dictionaries that have it", wpJoga.data);
    check((await anon.req("GET", `/api/dictionary/word/${w3.data.id}`)).status === 404, "a turned-down word has no page");
    const wotd = await anon.req("GET", "/api/dictionary/word-of-day");
    const wotd2 = await anon.req("GET", "/api/dictionary/word-of-day");
    check(wotd.status === 200 && wotd.data?.word?.verified === true && wotd.data.word.id === wotd2.data.word.id, "word of the day is a dictionary word, the same all day", wotd.data?.word);

    // Nothing found: log it for the moderator
    const missing = `zzq${rand(6)}`;
    check((await search(missing)).total === 0, "an unknown word finds nothing");
    check((await anon.req("POST", "/api/search/miss", { q: missing })).data?.logged === true, "a search that found nothing is noted");
    await users[5].c.req("POST", "/api/search/miss", { q: missing.toUpperCase() });
    check((await anon.req("POST", "/api/search/miss", { q: "joga" })).data?.logged === false, "a search that does find words is not noted");
    check((await users[5].c.req("GET", "/api/mod/search-misses")).status === 403, "only the moderator sees missed searches");
    const misses = await mod.c.req("GET", "/api/mod/search-misses");
    const mine = (misses.data ?? []).find((m) => m.query.toLowerCase() === missing);
    check(mine?.count === 2, "the moderator sees the missed word and how many times it was searched", misses.data);
    await mod.c.req("POST", "/api/mod/search-misses/dismiss", { key: mine?.key });
    check(!(await mod.c.req("GET", "/api/mod/search-misses")).data.some((m) => m.key === mine?.key), "the moderator can hide a missed search");

    check((await anon.req("GET", "/api/words")).data.length === wordsBefore, "searching changes no word data");
  }

  section("Experts welcome new experts once there are three");
  const vEx = [users[15], users[16], users[17]];
  const newbie = users[19];
  await newbie.c.req("POST", "/api/me/expert/apply", { note: "Говорю с детства, из Хорога" });
  check((await newbie.c.req("GET", "/api/experts/applications")).status === 403, "only experts see who wants to join");
  await mod.c.req("POST", "/api/admin/experts", { username: vEx[0].username });
  const v1 = await vEx[0].c.req("GET", "/api/experts/applications");
  check(v1.data?.enabled === false, "with one expert the moderator still decides", v1.data);
  for (const e of vEx.slice(1)) await mod.c.req("POST", "/api/admin/experts", { username: e.username });
  const v2 = await vEx[0].c.req("GET", "/api/experts/applications");
  check(v2.data?.enabled === true && v2.data.applications.some((a) => a.id === newbie.id), "three experts see the application", v2.data);
  const vo1 = await vEx[0].c.req("POST", `/api/experts/applications/${newbie.id}/vouch`);
  check(vo1.data?.vouches === 1 && vo1.data.accepted === false, "one vouch is not enough", vo1.data);
  await vEx[0].c.req("POST", `/api/experts/applications/${newbie.id}/vouch`);
  check((await newbie.c.req("GET", "/api/me/expert")).data?.expert === false, "the same expert cannot vouch twice");
  const vo2 = await vEx[1].c.req("POST", `/api/experts/applications/${newbie.id}/vouch`);
  check(vo2.data?.accepted === true, "two vouches make a new expert", vo2.data);
  check((await newbie.c.req("GET", "/api/me/expert")).data?.expert === true, "the new expert knows it");
  for (const e of [...vEx, newbie]) await mod.c.req("DELETE", `/api/admin/experts/${e.id}`);

  section("Community rejects a wrong word");
  const badW = await users[13].c.req("POST", "/api/words", { ...newWord, latinPamiri: `bad${rand(5)}` });
  const req2 = (await anon.req("GET", "/api/community/rules")).data.requiredVotes;
  let rejectedAt = null;
  const lastNo = users[14 + ((req2 - 1) % 6)];
  await setLevel(lastNo, "native");
  for (let i = 0; i < req2 && rejectedAt === null; i++) {
    const r = await users[14 + (i % 6)].c.req("POST", `/api/words/${badW.data.id}/vote`, { voteType: "down" });
    if (r.data?.autoRejected) rejectedAt = i + 1;
  }
  check(rejectedAt === req2, `rejected when ${req2} "wrong" votes are in (got ${rejectedAt})`);
  await setLevel(lastNo, null);
  check(!(await anon.req("GET", "/api/words")).data.some((w) => w.id === badW.data.id), "a turned-down word leaves the dictionary list");
  check((await users[19].c.req("POST", `/api/words/${badW.data.id}/vote`, { voteType: "up" })).status === 409, "a turned-down word is kept, but closed for votes");
  check(!(await mod.c.req("GET", "/api/admin/words")).data.some((w) => w.id === badW.data.id), "rejected word removed");
  const badChk = await users[14].c.req("GET", "/api/me/checking");
  check(badChk.data.unseen.items.some((it) => it.id === badW.data.id && it.matched), "voters who said wrong were right when the word was removed", badChk.data);

  section("Moderator decision settles votes");
  const modW = await users[13].c.req("POST", "/api/words", { ...newWord, latinPamiri: `md${rand(5)}` });
  await users[15].c.req("POST", `/api/words/${modW.data.id}/vote`, { voteType: "up" });
  await users[16].c.req("POST", `/api/words/${modW.data.id}/vote`, { voteType: "down" });
  const mx15 = (await users[15].c.req("GET", "/api/auth/me")).data.totalXp;
  const mx16 = (await users[16].c.req("GET", "/api/auth/me")).data.totalXp;
  check((await mod.c.req("POST", `/api/words/${modW.data.id}/approve`)).status === 200, "moderator approves a voted word");
  check((await users[15].c.req("GET", "/api/auth/me")).data.totalXp - mx15 === 8, "voter who matched the moderator gets 8 XP");
  check((await users[16].c.req("GET", "/api/auth/me")).data.totalXp - mx16 === 0, "voter who did not match gets nothing");
  const c16 = await users[16].c.req("GET", "/api/me/checking");
  check(c16.data.unseen.items.some((it) => it.id === modW.data.id && !it.matched), "a missed vote is shown as not matched", c16.data);

  section("Mixed votes stay open");
  const mixed = await users[13].c.req("POST", "/api/words", { ...newWord, latinPamiri: `mix${rand(5)}` });
  const mixVoters = users.slice(14, 14 + Math.max(req2, 4));
  let lastMix = null;
  for (const [i, u] of mixVoters.entries()) {
    lastMix = await u.c.req("POST", `/api/words/${mixed.data.id}/vote`, { voteType: i % 2 === 0 ? "up" : "down" });
  }
  check(lastMix?.data?.decision === "pending", "50/50 votes: no decision yet", lastMix?.data);

  section("My words: status and what was wrong");
  check((await anon.req("GET", "/api/me/words")).status === 401, "my words need sign-in");
  const mine9 = (await users[9].c.req("GET", "/api/me/words")).data;
  const it2 = mine9.items.find((i) => i.key === `word-${w2.data.id}`);
  const it3 = mine9.items.find((i) => i.key === `word-${w3.data.id}`);
  check(it2?.status === "approved" && it2.decidedBy === "moderator", "approved word shows as in the dictionary", it2);
  check(it3?.status === "rejected" && it3.reason === "not_shugni" && it3.note === "Это таджикское слово" && it3.decidedBy === "moderator",
    "turned-down word stays visible with the moderator's reason and note", it3);
  check(mine9.summary.unseenRejected >= 1 && mine9.summary.unseenApproved >= 1, "new decisions are counted as unseen", mine9.summary);
  check(!(await users[10].c.req("GET", "/api/me/words")).data.items.some((i) => i.key === `word-${w3.data.id}`), "other people's words are not in my list");
  check((await users[9].c.req("POST", "/api/me/words/seen")).status === 200, "decisions marked as seen");
  check((await users[9].c.req("GET", "/api/me/words/summary")).data.unseen === 0, "seen decisions are not new any more");

  const whyW = await users[13].c.req("POST", "/api/words", { ...newWord, latinPamiri: `why${rand(5)}` });
  const fixText = `fx${rand(4)}`;
  const whyV1 = await users[14].c.req("POST", `/api/words/${whyW.data.id}/vote`, { voteType: "down", reason: "spelling", fix: fixText });
  check(whyV1.status === 200 && whyV1.data.decision === "pending", "vote with a reason accepted", whyV1.data);
  await users[19].c.req("POST", `/api/words/${whyW.data.id}/comments`, { body: "Пишется через ẋ" });
  const whyEarly = (await users[13].c.req("GET", "/api/me/words")).data.items.find((i) => i.key === `word-${whyW.data.id}`);
  check(whyEarly?.status === "pending" && whyEarly.feedback.reasons.some((r) => r.reason === "spelling") && whyEarly.feedback.fixes.some((f) => f.text === fixText && f.count === 1),
    "author sees doubts while the word still waits (the proposed spelling once)", whyEarly);
  const reqW = (await anon.req("GET", "/api/community/rules")).data.requiredVotes;
  await setLevel(users[15], "native");
  let whyRejected = false;
  for (let i = 0; i < reqW + 4 && !whyRejected; i++) {
    const r = await users[15 + (i % 5)].c.req("POST", `/api/words/${whyW.data.id}/vote`, { voteType: "down", reason: "meaning" });
    if (r.data?.autoRejected) whyRejected = true;
  }
  await setLevel(users[15], null);
  check(whyRejected, "community turns the word down");
  const whyAfter = (await users[13].c.req("GET", "/api/me/words")).data.items.find((i) => i.key === `word-${whyW.data.id}`);
  check(whyAfter?.status === "rejected" && whyAfter.decidedBy === "community" && whyAfter.reason === "meaning", "turned-down word shows the voters' main reason", whyAfter);
  check(whyAfter?.feedback.fixes.some((f) => f.text === fixText), "the spelling a voter proposed is kept", whyAfter?.feedback);
  check(whyAfter?.feedback.comments.some((c) => c.body === "Пишется через ẋ"), "comments are kept with the decision", whyAfter?.feedback);
  check(whyAfter?.down >= 1 && whyAfter?.isNew === true, "vote counts kept and marked new", whyAfter);

  section("Corrections (suggestions)");
  const target = dict3.data.find((w) => w.id === wid);
  const sugU = users[10];
  const sug = await sugU.c.req("POST", `/api/words/${target.id}/suggest`, { latinPamiri: target.latinPamiri, english: "corrected english", russian: "исправлено" });
  check(sug.status === 200 && sug.data.xpEarned === 0, "suggestion saved, no XP yet", sug.data);
  const sid = sug.data?.suggestion?.id;
  check((await sugU.c.req("POST", `/api/suggestions/${sid}/vote`, { voteType: "up" })).status === 400, "cannot vote for own suggestion");
  check((await users[11].c.req("POST", `/api/suggestions/${sid}/vote`, { voteType: "up" })).status === 200, "others can vote for suggestion");
  const sList = await mod.c.req("GET", "/api/admin/suggestions");
  check(sList.status === 200 && sList.data.some((s) => s.id === sid), "moderator sees suggestion");
  const sx0 = (await sugU.c.req("GET", "/api/auth/me")).data.totalXp;
  const sApprove = await mod.c.req("POST", `/api/suggestions/${sid}/approve`);
  check(sApprove.status === 200 && sApprove.data.english === "corrected english", "approved suggestion updates the word", sApprove.data);
  await mod.c.req("POST", `/api/suggestions/${sid}/approve`);
  const sx1 = (await sugU.c.req("GET", "/api/auth/me")).data.totalXp;
  check(sx1 - sx0 === 10, `suggestion author +10 XP once (got ${sx1 - sx0})`);
  const myFix = (await sugU.c.req("GET", "/api/me/words")).data.items.find((i) => i.key === `correction-${sid}`);
  check(myFix?.status === "approved" && myFix.decidedBy === "moderator", "approved correction shows in my words", myFix);
  const badSug = await sugU.c.req("POST", `/api/words/${target.id}/suggest`, { latinPamiri: target.latinPamiri, english: "wrong english", russian: "неверно" });
  const badSid = badSug.data?.suggestion?.id;
  check((await users[11].c.req("POST", `/api/suggestions/${badSid}/vote`, { voteType: "down", reason: "meaning" })).status === 200, "vote against a correction with a reason");
  check((await mod.c.req("POST", `/api/suggestions/${badSid}/reject`, { reason: "meaning", note: "Значение другое" })).status === 200, "moderator turns a correction down with a reason");
  const myBad = (await sugU.c.req("GET", "/api/me/words")).data.items.find((i) => i.key === `correction-${badSid}`);
  check(myBad?.status === "rejected" && myBad.reason === "meaning" && myBad.note === "Значение другое" && myBad.wordLatin === target.latinPamiri,
    "turned-down correction shows the reason and the word it was for", myBad);

  section("Community applies a correction by vote");
  const sug2 = await users[15].c.req("POST", `/api/words/${target.id}/suggest`, { latinPamiri: target.latinPamiri, english: "community english", russian: "решение сообщества" });
  const sid2 = sug2.data?.suggestion?.id;
  const req3 = (await anon.req("GET", "/api/community/rules")).data.requiredVotes;
  let applied = null;
  const lastFix = users[16 + ((req3 - 1) % 4)];
  await setLevel(lastFix, "native");
  for (let i = 0; i < req3 && applied === null; i++) {
    const r = await users[16 + (i % 4)].c.req("POST", `/api/suggestions/${sid2}/vote`, { voteType: "up" });
    if (r.data?.decision === "approved") applied = i + 1;
  }
  check(applied === req3, `correction applied when ${req3} votes are in (got ${applied})`);
  await setLevel(lastFix, null);
  const fixedWord = (await anon.req("GET", "/api/words")).data.find((w) => w.id === target.id);
  check(fixedWord?.english === "community english", "word now shows the community correction");
  check((await users[19].c.req("POST", `/api/suggestions/${sid2}/vote`, { voteType: "up" })).status === 409, "no voting on a closed correction");

  section("Correction to a starting word (from seed_words.json)");
  // Releases used to put seed words back as they were, wiping approved corrections
  const seedWord = (await anon.req("GET", "/api/words")).data.find((w) => w.source === "zarubin");
  const seedFix = { latinPamiri: `${seedWord.latinPamiri}-e2e`, english: `${seedWord.english} (e2e)`, russian: seedWord.russian };
  const sug3 = await users[12].c.req("POST", `/api/words/${seedWord.id}/suggest`, seedFix);
  const sApprove3 = await mod.c.req("POST", `/api/suggestions/${sug3.data?.suggestion?.id}/approve`);
  check(sApprove3.status === 200 && sApprove3.data.latinPamiri === seedFix.latinPamiri, "moderator approves a correction to a starting word", sApprove3.data);

  section("Community words page: feed, comments, about you");
  const aboutBlank = await users[12].c.req("GET", "/api/me/about");
  check(aboutBlank.status === 200 && aboutBlank.data.answered === false, "about-you not answered at first", aboutBlank.data);
  const aboutSaved = await users[12].c.req("PUT", "/api/me/about", { hometown: "Хорог", speakerLevel: "native" });
  check(aboutSaved.data?.answered === true && aboutSaved.data?.speakerLevel === "native", "about-you saved", aboutSaved.data);
  check((await users[13].c.req("PUT", "/api/me/about", { speakerLevel: "wizard" })).data?.speakerLevel === null, "unknown speaker level ignored");
  check((await anon.req("GET", "/api/me/about")).status === 401, "about-you needs sign-in");
  const aboutSum = await mod.c.req("GET", "/api/admin/about-summary");
  check(aboutSum.status === 200 && aboutSum.data.levels.native >= 1, "moderator sees community summary", aboutSum.data);
  check((await users[12].c.req("GET", "/api/admin/about-summary")).status === 403, "community summary is moderator-only");

  section("Word pictures (emoji)");
  const allW = (await anon.req("GET", "/api/words")).data;
  const bread = allW.find((w) => w.english === "bread; food");
  const justice = allW.find((w) => w.english === "justice; fairness");
  check(bread?.emoji === "🍞", "bread gets its picture", bread);
  check(justice && justice.emoji === "", "abstract word has no picture", justice);
  check((await users[12].c.req("PUT", `/api/words/${bread.id}/emoji`, { emoji: "🥖" })).status === 403, "only moderators change pictures");
  check((await mod.c.req("PUT", `/api/words/${bread.id}/emoji`, { emoji: "hello" })).status === 400, "picture must be emoji");
  const setPic = await mod.c.req("PUT", `/api/words/${bread.id}/emoji`, { emoji: "🥖" });
  check(setPic.status === 200 && setPic.data.emoji === "🥖", "moderator changes a picture", setPic.data);
  check((await anon.req("GET", "/api/words")).data.find((w) => w.id === bread.id)?.emoji === "🥖", "changed picture is served");
  check((await mod.c.req("PUT", `/api/words/${justice.id}/emoji`, { emoji: "⚖️" })).data?.emoji === "⚖️", "moderator adds a picture");
  check((await mod.c.req("PUT", `/api/words/${justice.id}/emoji`, { emoji: "" })).data?.emoji === "", "moderator removes a picture");
  const reset = await mod.c.req("PUT", `/api/words/${bread.id}/emoji`, { emoji: null });
  check(reset.status === 200 && reset.data.emoji === "🍞", "picture goes back to the default", reset.data);
  const feedAll = await users[12].c.req("GET", "/api/feed?tab=all");
  check(feedAll.status === 200 && feedAll.data.items.length > 0 && feedAll.data.total >= feedAll.data.items.length, "feed lists words", feedAll.data?.total);
  check(feedAll.data.items.every((w) => !("addedByUserId" in w) && !("email" in w)), "feed hides user ids");
  const cWord = feedAll.data.items[0];
  check((await users[12].c.req("POST", `/api/words/${cWord.id}/comments`, { body: "   " })).status === 400, "empty comment rejected");
  check((await users[12].c.req("POST", `/api/words/${cWord.id}/comments`, { body: "x".repeat(501) })).status === 400, "too long comment rejected");
  const com = await users[12].c.req("POST", `/api/words/${cWord.id}/comments`, { body: "У нас в Хороге говорят так же" });
  check(com.status === 200 && com.data.id, "comment saved");
  const comList = await users[13].c.req("GET", `/api/words/${cWord.id}/comments`);
  check(comList.data.length === 1 && comList.data[0].native === true && comList.data[0].mine === false, "comment shows native mark", comList.data);
  check(comList.data.every((c) => !("hometown" in c) && !("userId" in c)), "comment list does not leak where people are from");
  check((await users[13].c.req("DELETE", `/api/comments/${com.data.id}`)).status === 403, "cannot delete someone else's comment");
  const discuss = await users[13].c.req("GET", "/api/feed?tab=discuss");
  check(discuss.data.items.some((w) => w.id === cWord.id && w.comments === 1), "commented word shows in Обсуждают");
  check((await users[12].c.req("DELETE", `/api/comments/${com.data.id}`)).status === 200, "author deletes own comment");
  const tjFix = await users[13].c.req("POST", `/api/words/${cWord.id}/suggest`, {
    latinPamiri: cWord.latinPamiri, english: cWord.english, russian: cWord.russian, tajik: "e2e тоҷикӣ", note: "e2e source",
  });
  const tjList = await users[12].c.req("GET", `/api/words/${cWord.id}/suggestions`);
  const tjS = tjList.data.find((s) => s.id === tjFix.data?.suggestion?.id);
  check(tjS && tjS.tajik === "e2e тоҷикӣ" && tjS.note === "e2e source", "correction keeps Tajik meaning and note", tjS);
  await mod.c.req("POST", `/api/suggestions/${tjS?.id}/approve`);
  const afterTj = (await anon.req("GET", "/api/words")).data.find((w) => w.id === cWord.id);
  check(afterTj?.tajik === "e2e тоҷикӣ", "approved correction changes the Tajik meaning", afterTj?.tajik);
  const mine = await users[13].c.req("GET", "/api/feed?tab=mine");
  check(mine.data.items.some((w) => w.id === cWord.id), "corrected word shows in Мои");

  section("Dictionary word: a community vote waits for the moderator, nothing is lost");
  const dWord = (await anon.req("GET", "/api/words")).data.find((w) => w.source === "zarubin" && w.id !== seedWord.id && w.id !== cWord.id);
  const dFix = { latinPamiri: `${dWord.latinPamiri}e2e`, english: dWord.english, russian: dWord.russian, note: "так говорят у нас" };
  const sugD = await users[14].c.req("POST", `/api/words/${dWord.id}/suggest`, dFix);
  const sidD = sugD.data?.suggestion?.id;
  let dDecided = null;
  await setLevel(users[19], "native");
  for (let i = 0; i < 5 && dDecided === null; i++) {
    const r = await users[15 + i].c.req("POST", `/api/suggestions/${sidD}/vote`, { voteType: "up" });
    if (r.data?.decision === "approved") dDecided = i + 1;
  }
  check(dDecided !== null, `community agreed on the dictionary correction (after ${dDecided} votes)`);
  await setLevel(users[19], null);
  const dAfter = (await anon.req("GET", "/api/words")).data.find((w) => w.id === dWord.id);
  check(dAfter?.latinPamiri === dWord.latinPamiri, "dictionary form NOT replaced by the vote", dAfter?.latinPamiri);
  const disputed = await mod.c.req("GET", "/api/admin/disputed");
  const dRow = disputed.data?.find?.((d) => d.suggestionId === sidD);
  check(dRow && dRow.proposed.latinPamiri === dFix.latinPamiri && dRow.current.latinPamiri === dWord.latinPamiri && dRow.note === dFix.note, "moderator sees both forms in Спорные", dRow);
  check((await users[14].c.req("GET", "/api/admin/disputed")).status === 403, "Спорные is moderator-only");
  check((await mod.c.req("POST", `/api/admin/disputed/${sidD}/resolve`, { how: "maybe" })).status === 400, "unknown decision rejected");
  const dxp0 = (await users[14].c.req("GET", "/api/auth/me")).data.totalXp;
  check((await mod.c.req("POST", `/api/admin/disputed/${sidD}/resolve`, { how: "both" })).status === 200, "moderator: both are right");
  await mod.c.req("POST", `/api/admin/disputed/${sidD}/resolve`, { how: "community" });
  const dxp1 = (await users[14].c.req("GET", "/api/auth/me")).data.totalXp;
  check(dxp1 - dxp0 === 10, `author rewarded once when the form is accepted (got ${dxp1 - dxp0})`);
  const dKeep = (await anon.req("GET", "/api/words")).data.find((w) => w.id === dWord.id);
  check(dKeep?.latinPamiri === dWord.latinPamiri, "after 'both', lessons still show the dictionary form");
  const dFeed = await users[13].c.req("GET", `/api/feed?tab=all&q=${encodeURIComponent(dWord.latinPamiri)}`);
  const dItem = dFeed.data.items.find((w) => w.id === dWord.id);
  check(dItem?.alsoForms?.includes(dFix.latinPamiri) && dItem.hasHistory, "word card shows 'также говорят'", dItem);
  const vers = (await users[13].c.req("GET", `/api/words/${dWord.id}/versions`)).data;
  check(vers.length === 2 && vers.some((v) => v.origin === "dictionary" && v.status === "main") && vers.some((v) => v.origin === "community" && v.status === "also"), "history keeps dictionary and community versions", vers);
  check(vers.every((v) => !v.createdBy), "history hides user ids");
  const alsoV = vers.find((v) => v.status === "also");
  check((await users[13].c.req("POST", `/api/admin/versions/${alsoV.id}/main`)).status === 403, "only the moderator switches the shown form");
  await mod.c.req("POST", `/api/admin/versions/${alsoV.id}/main`);
  check((await anon.req("GET", "/api/words")).data.find((w) => w.id === dWord.id)?.latinPamiri === dFix.latinPamiri, "moderator shows the speakers' form");
  const dictV = vers.find((v) => v.origin === "dictionary");
  await mod.c.req("POST", `/api/admin/versions/${dictV.id}/main`);
  check((await anon.req("GET", "/api/words")).data.find((w) => w.id === dWord.id)?.latinPamiri === dWord.latinPamiri, "undo: dictionary form back");
  const dFeed2 = await users[13].c.req("GET", `/api/feed?tab=all&q=${encodeURIComponent(dWord.latinPamiri)}`);
  check(dFeed2.data.items.some((w) => w.id === dWord.id), "word still findable after undo");

  section("Word system audit (10 Dec 2026): fair votes, nothing lost or left open");
  {
    const au = [];
    for (let i = 0; i < 5; i++) { const u = await newUser("aud"); await playQuiz(u); au.push(u); }
    const [wAuthor, ex, v1, v2, v3] = au;
    await mod.c.req("POST", "/api/admin/experts", { username: ex.username });
    const mk = async (extra = {}) => (await wAuthor.c.req("POST", "/api/words", { ...newWord, latinPamiri: `aud${rand(6)}`, russian: `проверка ${rand(4)}`, ...extra })).data;

    // An expert's «пишется иначе» proposes a spelling; it does not turn the word down
    const a1 = await mk();
    const sp = await ex.c.req("POST", `/api/words/${a1.id}/vote`, { voteType: "down", reason: "spelling", fix: `audfix${rand(4)}` });
    check(sp.data?.decision === "pending", "an expert's «пишется иначе» does not turn the word down", sp.data);

    // A «пишется иначе» voter is not counted as wrong when the word is accepted
    const a2 = await mk();
    await v1.c.req("POST", `/api/words/${a2.id}/vote`, { voteType: "down", reason: "spelling", fix: `audsp${rand(4)}` });
    await ex.c.req("POST", `/api/words/${a2.id}/vote`, { voteType: "up" });
    const c1 = await v1.c.req("GET", "/api/me/checking");
    check(!c1.data.unseen.items.some((it) => it.kind === "word" && it.id === a2.id), "«пишется иначе» is not marked as a miss", c1.data);

    // Approving a meaning fix leaves another spelling open
    const a3 = await mk();
    await ex.c.req("POST", `/api/words/${a3.id}/vote`, { voteType: "up" });
    const vr = await v1.c.req("POST", `/api/words/${a3.id}/suggest`, { kind: "variant", latinPamiri: `audv${rand(4)}`, english: a3.english, russian: a3.russian });
    const fx = await v2.c.req("POST", `/api/words/${a3.id}/suggest`, { latinPamiri: a3.latinPamiri, english: a3.english, russian: "новое значение" });
    await mod.c.req("POST", `/api/suggestions/${fx.data.suggestion.id}/approve`);
    const sl = await v3.c.req("GET", `/api/words/${a3.id}/suggestions`);
    check(sl.data.find((s) => s.id === vr.data.suggestion.id)?.status === "pending", "another spelling stays open after a meaning fix", sl.data);

    // The spelling people pick changes only the spelling, never back to an older meaning
    await mod.c.req("POST", `/api/suggestions/${vr.data.suggestion.id}/approve`);
    const p3 = await v3.c.req("GET", `/api/words/${a3.id}/forms`);
    const alt3 = p3.data.forms?.find((f) => f.latinPamiri === vr.data.suggestion.latinPamiri);
    await setLevel(v3, "native");
    await v3.c.req("POST", `/api/words/${a3.id}/forms/pick`, { versionId: alt3?.id });
    await setLevel(v3, null);
    const w3now = (await anon.req("GET", "/api/words")).data.find((w) => w.id === a3.id);
    check(w3now?.latinPamiri === alt3?.latinPamiri && w3now?.russian === "новое значение", "picked spelling shown, corrected meaning kept", w3now);

    // The moderator choosing between spellings keeps both, and the choice holds
    const orig3 = p3.data.forms?.find((f) => f.id !== alt3?.id);
    check((await mod.c.req("POST", `/api/admin/versions/${orig3?.id}/main`)).status === 200, "moderator picks the spelling to show");
    const p3b = await v3.c.req("GET", `/api/words/${a3.id}/forms`);
    check(p3b.data.forms?.length === 2 && p3b.data.forms.find((f) => f.main)?.id === orig3?.id && p3b.data.settled?.id === orig3?.id,
      "both spellings stay, the moderator's one is shown and settled", p3b.data);

    // A word the moderator turns down closes its open corrections
    const a4 = await mk();
    const s4 = await v1.c.req("POST", `/api/words/${a4.id}/suggest`, { latinPamiri: `audc${rand(4)}`, english: a4.english, russian: a4.russian });
    check((await mod.c.req("POST", `/api/words/${a4.id}/reject`)).status === 200, "moderator turns a word down");
    check((await v2.c.req("POST", `/api/suggestions/${s4.data.suggestion.id}/vote`, { voteType: "up" })).status === 409, "its corrections are closed for votes");
    check(!(await mod.c.req("GET", "/api/admin/suggestions")).data.some((s) => s.id === s4.data.suggestion.id), "and leave the moderator's list");
    check((await v1.c.req("POST", `/api/words/${a4.id}/suggest`, { latinPamiri: `audd${rand(4)}`, english: "x", russian: "икс" })).status === 409, "no new corrections to a turned-down word");

    // …and the moderator can still change their mind: the word comes back and its author is rewarded
    const ax0 = (await wAuthor.c.req("GET", "/api/auth/me")).data.totalXp;
    check((await mod.c.req("POST", `/api/words/${a4.id}/approve`)).status === 200, "moderator accepts a turned-down word after all");
    check((await anon.req("GET", "/api/words")).data.some((w) => w.id === a4.id && w.source === "community"), "it is a normal community word again");
    check((await wAuthor.c.req("GET", "/api/auth/me")).data.totalXp - ax0 === 50, "its author gets the +50");

    // Dictionary points are evidence, not a voter: a 👎 alone never adds a word
    const a5 = await mk({ latinPamiri: "Joga", russian: "посуда для еды", english: "dishes for food" });
    const d5 = await v2.c.req("POST", `/api/words/${a5.id}/vote`, { voteType: "down", reason: "meaning" });
    check(d5.data?.decision === "pending", "a Karamshoev match with only a 👎 is not accepted", d5.data);
    const u5 = await v3.c.req("POST", `/api/words/${a5.id}/vote`, { voteType: "up" });
    check(u5.status === 200, "a person's 👍 can still count with the dictionary", u5.data);

    await mod.c.req("DELETE", `/api/admin/experts/${ex.id}`);
  }

  section("Leaderboard and privacy");
  const lb = await anon.req("GET", "/api/leaderboard");
  check(Array.isArray(lb.data) && lb.data.length > 0, "leaderboard has users");
  check(lb.data.every(noPrivate), "leaderboard hides email and password");
  check(lb.data.every((u, i) => i === 0 || lb.data[i - 1].totalXp >= u.totalXp), "leaderboard sorted by XP");
  check(!lb.data.some((u) => u.role === "moderator"), "moderators not on the leaderboard");
  const p1 = await anon.req("GET", "/api/leaderboard?limit=5&offset=0");
  const p2 = await anon.req("GET", "/api/leaderboard?limit=5&offset=5");
  check(p1.data.length === 5 && p2.data.length > 0, "leaderboard pages with limit/offset");
  check(!p2.data.some((u) => p1.data.some((v) => v.id === u.id)), "leaderboard pages don't repeat people");
  check(p1.data.every((u, i) => u.rank === i + 1) && p2.data.every((u, i) => u.rank === i + 6), "leaderboard ranks continue across pages");
  const big = await anon.req("GET", "/api/leaderboard?limit=100000");
  check(Array.isArray(big.data) && big.data.length <= 100, "leaderboard page size is capped");
  const summary = await alice.c.req("GET", "/api/leaderboard/summary");
  const all = await anon.req("GET", "/api/leaderboard?limit=100");
  const aliceAt = all.data.findIndex((u) => u.id === alice.id) + 1;
  check(summary.data.total >= all.data.length, "summary counts every ranked learner", summary.data);
  check(aliceAt > 0 && summary.data.me?.rank === aliceAt, `summary gives your own place (${summary.data.me?.rank} vs ${aliceAt})`);
  check(noPrivate(summary.data.me), "summary hides email and password");
  const aliceStats = await anon.req("GET", `/api/users/${alice.id}/stats`);
  check(aliceStats.data.globalRank === aliceAt, "profile rank matches the leaderboard");
  check((await mod.c.req("GET", "/api/leaderboard/summary")).data.me === null, "moderators have no place on the board");
  const pub = await anon.req("GET", `/api/users/${alice.id}`);
  check(noPrivate(pub.data), "public profile hides email and password");

  section("News");
  check((await alice.c.req("POST", "/api/news", { title: "x", content: "y" })).status === 403, "normal user cannot post news");
  const news = await mod.c.req("POST", "/api/news", { title: "Добро пожаловать", content: "Первая новость" });
  check(news.status === 200 && news.data.authorId === mod.id, "moderator posts news as themselves", news.data);
  check((await anon.req("GET", "/api/news")).data.some((n) => n.id === news.data.id), "news visible to everyone");
  check((await mod.c.req("DELETE", `/api/news/${news.data.id}`)).status === 200, "moderator deletes news");

  section("Concurrent load: 20 users at once");
  const crowd = users.slice(0, 20);
  await setLevel(users[1], "native");
  const extraWord = await users[12].c.req("POST", "/api/words", { ...newWord, latinPamiri: `crowd${rand(5)}` });
  await Promise.all(crowd.map(async (u, i) => {
    await playQuiz(u, { wrong: i % 3 });
    if (u !== users[12]) await u.c.req("POST", `/api/words/${extraWord.data.id}/vote`, { voteType: i % 10 === 0 ? "down" : "up" });
  }));
  const crowdWord = (await mod.c.req("GET", "/api/admin/words")).data.find((w) => w.id === extraWord.data.id);
  const ups = crowd.filter((u, i) => u !== users[12] && i % 10 !== 0).length;
  const downs = crowd.filter((u, i) => u !== users[12] && i % 10 === 0).length;
  check(crowdWord && crowdWord.upvotesCount === ups - downs, `vote count consistent under load (${crowdWord?.upvotesCount} = ${ups}-${downs})`);
  check(crowdWord && crowdWord.verified === true, "word auto-approved under load");
  await setLevel(users[1], null);
  await integrity(users, "after load");

  section("Daily reminders (web push)");
  const received = [];
  const fakePush = createServer((rq, rs) => { received.push({ url: rq.url, auth: rq.headers.authorization, ttl: rq.headers.ttl }); rs.statusCode = rq.url.includes("gone") ? 410 : 201; rs.end(); });
  await new Promise((r) => fakePush.listen(5099, r));
  const key = (await anon.req("GET", "/api/push/key")).data.publicKey;
  check(typeof key === "string" && Buffer.from(key, "base64url").length === 65, "VAPID public key available");
  check((await anon.req("POST", "/api/push/subscribe", { endpoint: "http://127.0.0.1:5099/x" })).status === 401, "subscribing needs login");
  check((await fresh.c.req("POST", "/api/push/subscribe", { subscription: { endpoint: "ftp://evil/x" } })).status === 400, "bad push address refused");

  // Pick a time zone where it is not yet 23:00, and remind at the current hour there
  const zones = ["Asia/Dushanbe", "Europe/Moscow", "America/New_York", "Asia/Tokyo", "Pacific/Auckland", "UTC"];
  const hourIn = (tz) => Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const tz = zones.find((z) => hourIn(z) < 23);
  const lazy = await newUser("lazy");   // has not studied today
  const busy = fresh;                   // studied, goal 10 reached if lesson gave ≥10 XP
  for (const u of [lazy, busy]) {
    const sub = await u.c.req("POST", "/api/push/subscribe", { subscription: { endpoint: `http://127.0.0.1:5099/push/${u.username}`, keys: { p256dh: "x", auth: "y" } } });
    check(sub.status === 200, `${u.username} subscribed`, sub.data);
    await u.c.req("PUT", "/api/learning", { timezone: tz, reminderHour: hourIn(tz) });
  }
  const lst = await lazy.c.req("GET", "/api/learning");
  check(lst.data.remindersEnabled === true && lst.data.pushDevices === 1, "subscribing turns reminders on");

  const test = await lazy.c.req("POST", "/api/push/test");
  check(test.status === 200 && test.data.delivered === 1, "test notification delivered");
  const hit = received.find((r) => r.url.endsWith(lazy.username));
  check(!!hit && /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/.test(hit.auth || ""), "push has a VAPID authorization");
  if (hit) {
    const [, jwt] = hit.auth.match(/t=([^,]+)/);
    const [h, p, sig] = jwt.split(".");
    const raw = Buffer.from(key, "base64url");
    const pub = createPublicKey({ key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") }, format: "jwk" });
    const okSig = verify("sha256", Buffer.from(`${h}.${p}`), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
    check(okSig, "VAPID signature is valid");
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    check(claims.aud === "http://127.0.0.1:5099" && claims.exp > Date.now() / 1000, "VAPID claims are correct");
  }
  const msg = await lazy.c.req("GET", "/api/push/message");
  check(typeof msg.data?.title === "string" && typeof msg.data?.body === "string", "reminder text for the service worker");

  received.length = 0;
  const run1 = await mod.c.req("POST", "/api/admin/run-reminders");
  check(run1.status === 200, "reminder run", run1.data);
  check(received.some((r) => r.url.endsWith(lazy.username)), "learner who has not studied gets a reminder");
  const busyGoalReached = (await busy.c.req("GET", "/api/learning")).data.goalReached;
  check(received.some((r) => r.url.endsWith(busy.username)) === !busyGoalReached, "no reminder once the daily goal is reached");
  received.length = 0;
  await mod.c.req("POST", "/api/admin/run-reminders");
  check(!received.some((r) => r.url.endsWith(lazy.username)), "only one reminder per day");

  // A subscription the push service says is gone gets removed
  await lazy.c.req("POST", "/api/push/subscribe", { subscription: { endpoint: "http://127.0.0.1:5099/gone/1" } });
  await lazy.c.req("POST", "/api/push/test");
  check((await lazy.c.req("GET", "/api/learning")).data.pushDevices === 1, "expired device removed after 410 Gone");
  fakePush.close();

  section("Delete a user");
  const victim = await newUser("todelete");
  check((await mod.c.req("DELETE", `/api/admin/users/${victim.id}`)).status === 200, "moderator deletes user");
  check((await victim.c.req("GET", "/api/auth/me")).status === 401, "deleted user's session no longer works");
  check((await client().req("POST", "/api/auth/login", { usernameOrEmail: victim.username, password: victim.password })).status === 401, "deleted user cannot log in");

  section("Speed");
  const page = await fetch(base + "/", { headers: { "Accept-Encoding": "gzip" } });
  const html = await page.text();
  check(page.headers.get("cache-control") === "no-cache", "app page is always checked for updates");
  const asset = html.match(/assets\/[\w.-]+\.js/)?.[0];
  if (check(!!asset, "page links its JavaScript")) {
    const js = await fetch(`${base}/${asset}`, { headers: { "Accept-Encoding": "gzip" } });
    check(js.headers.get("content-encoding") === "gzip", "JavaScript is sent gzipped");
    check(/immutable/.test(js.headers.get("cache-control") || ""), "JavaScript is cached by the browser");
  }
  const wordsRes = await fetch(base + "/api/words", { headers: { "Accept-Encoding": "gzip" } });
  check(wordsRes.headers.get("content-encoding") === "gzip", "dictionary data is sent gzipped");

  const timed = async (fn) => { const t = performance.now(); await fn(); return performance.now() - t; };
  const p95 = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length * 0.95) - 1];
  const loads = {
    "dictionary": () => anon.req("GET", "/api/words"),
    "leaderboard": () => anon.req("GET", "/api/leaderboard"),
    "home status": () => users[1].c.req("GET", "/api/learning"),
    "profile stats": () => users[1].c.req("GET", `/api/users/${users[1].id}/stats`),
    "new lesson": () => users[(Math.random() * 20) | 0].c.req("GET", `/api/quiz/${users[0].id}`),
  };
  for (const [name, fn] of Object.entries(loads)) {
    const times = await Promise.all(Array.from({ length: 40 }, () => timed(fn)));
    const ms = Math.round(p95(times));
    console.log(`   ${name}: 40 at once, 95% answered within ${ms} ms`);
    check(ms < 1500, `${name} stays fast under load (${ms} ms)`);
  }

  section("Errors");
  const garbage = await alice.c.req("POST", "/api/words", { nonsense: true });
  check(garbage.status === 400 && !/\.ts|at |stack/i.test(JSON.stringify(garbage.data)), "bad input gives a clean error");
  const notFound = await anon.req("GET", "/api/users/does-not-exist");
  check(notFound.status === 404, "unknown user is 404");

  section("Set up things that must survive a restart");
  // A lesson half done when the release happens
  const midLesson = await users[2].c.req("GET", `/api/quiz/${users[2].id}`);
  const midQ = midLesson.data[0];
  const midAns = await users[2].c.req("POST", "/api/progress", { wordId: midQ.wordId, correct: true, answer: midQ.correctAnswer });
  check(midAns.status === 200 && midAns.data.correct === true, "first answer of a lesson recorded before the restart", midAns.data);
  // A correction one vote short of being applied (the release script adds the last
  // vote and leaves it "applying", as if the server stopped while applying it)
  const reqI = (await anon.req("GET", "/api/community/rules")).data.requiredVotes;
  const sugI = await users[13].c.req("POST", `/api/words/${wid}/suggest`, { latinPamiri: newWord.latinPamiri, english: "e2e interrupted", russian: "прерванное исправление" });
  const sidI = sugI.data?.suggestion?.id;
  // The release script adds the last vote: it comes from a native speaker
  await setLevel(users[16 + reqI - 1], "native");
  for (let i = 0; i < reqI - 1; i++) {
    const r = await users[16 + i].c.req("POST", `/api/suggestions/${sidI}/vote`, { voteType: "up" });
    check(r.status === 200 && r.data.decision === "pending", `interrupted correction: vote ${i + 1} of ${reqI}`, r.data);
  }
  // Starting words for the release that changes seed_words.json
  const allSeed = (await anon.req("GET", "/api/words")).data.filter((w) => w.source === "zarubin");
  const taken = new Set([seedWord.id, dWord.id, cWord.id, target.id]);
  const probe = allSeed.find((w) => !taken.has(w.id) && w.english.length > 2);
  taken.add(probe.id);
  const goneProbe = allSeed.find((w) => !taken.has(w.id) && w.english.length > 2);
  const sugG = await users[14].c.req("POST", `/api/words/${goneProbe.id}/suggest`, { latinPamiri: `${goneProbe.latinPamiri}x`, english: goneProbe.english, russian: goneProbe.russian, note: "e2e pending" });
  check(sugG.status === 200, "pending correction on a word the next release removes from the seed file");
  const dVersions = (await users[13].c.req("GET", `/api/words/${dWord.id}/versions`)).data;
  const wordsNow = (await anon.req("GET", "/api/words")).data;
  const snap = (id) => { const w = wordsNow.find((x) => x.id === id); return { id, latinPamiri: w.latinPamiri, english: w.english, russian: w.russian, tajik: w.tajik }; };

  // Save state for the restart phase
  writeFileSync(stateFile, JSON.stringify({
    users: users.slice(0, 5).map((u) => ({ username: u.username, password: u.password, id: u.id, cookie: u.c.cookie, ip: u.c.ip })),
    approvedWordId: wid,
    seedCorrection: { id: seedWord.id, ...seedFix, oldEnglish: seedWord.english,
      oldCount: (await anon.req("GET", "/api/words")).data.filter((w) => w.english === seedWord.english).length },
    vapidKey: (await anon.req("GET", "/api/push/key")).data.publicKey,
    durability: {
      lessonUser: 2,
      interrupted: { suggestionId: sidI, wordId: wid, lastVoterId: users[16 + reqI - 1].id },
      communityVoted: snap(target.id),
      tajikCorrected: snap(cWord.id),
      dictionaryWord: { ...snap(dWord.id), versions: dVersions.map((v) => `${v.id}:${v.status}`).sort() },
      seedCorrected: snap(seedWord.id), seedCorrectedEnglish: seedWord.english,
      probe: { ...snap(probe.id), seedEnglish: probe.english },
      goneProbe: { ...snap(goneProbe.id), seedEnglish: goneProbe.english },
      totalWords: wordsNow.length,
    },
    totalXp: Object.fromEntries(await Promise.all(users.slice(0, 5).map(async (u) => [u.id, (await u.c.req("GET", "/api/auth/me")).data.totalXp]))),
  }));
}

// ═════════════════════════════════════════════════════════════════════════════
if (phase === "restart") {
  section("After server restart");
  const st = JSON.parse(readFileSync(stateFile, "utf8"));
  for (const s of st.users) {
    const c = client(s.ip); c.cookie = s.cookie;
    const me = await c.req("GET", "/api/auth/me");
    check(me.status === 200 && me.data.username === s.username, `${s.username} still logged in after restart`, me.status);
    check(me.data?.totalXp === st.totalXp[s.id], `${s.username} XP kept after restart`);
  }
  const words = await client().req("GET", "/api/words");
  check(words.data.some((w) => w.id === st.approvedWordId && w.verified), "approved community word kept after restart");
  const sc = words.data.find((w) => w.id === st.seedCorrection.id);
  check(sc?.latinPamiri === st.seedCorrection.latinPamiri && sc?.english === st.seedCorrection.english,
    "approved correction to a starting word kept after a release", sc);
  check(words.data.filter((w) => w.english === st.seedCorrection.oldEnglish).length === st.seedCorrection.oldCount,
    "the old version of the corrected word did not come back as a copy");
  check((await client().req("GET", "/api/push/key")).data.publicKey === st.vapidKey, "push key kept after restart (devices stay subscribed)");

  section("Accepted word changes after a release that changed seed_words.json");
  const d = st.durability;
  if (d) {
    const anonR = client();
    const all = (await anonR.req("GET", "/api/words")).data;
    const byId = (id) => all.find((w) => w.id === id);
    const same = (a, b) => a && b && a.latinPamiri === b.latinPamiri && a.english === b.english && a.russian === b.russian && a.tajik === b.tajik;
    // (when it is the same word as the interrupted correction below, that newer correction wins)
    if (d.communityVoted.id !== d.interrupted.wordId) check(same(byId(d.communityVoted.id), d.communityVoted), "correction the community voted in is kept", [byId(d.communityVoted.id), d.communityVoted]);
    check(same(byId(d.tajikCorrected.id), d.tajikCorrected), "approved Tajik meaning is kept", [byId(d.tajikCorrected.id), d.tajikCorrected]);
    check(same(byId(d.dictionaryWord.id), d.dictionaryWord), "word decided in Спорные is kept as decided", [byId(d.dictionaryWord.id), d.dictionaryWord]);
    const u0 = client(st.users[0].ip); u0.cookie = st.users[0].cookie;
    const vers = (await u0.req("GET", `/api/words/${d.dictionaryWord.id}/versions`)).data;
    check(Array.isArray(vers) && JSON.stringify(vers.map((v) => `${v.id}:${v.status}`).sort()) === JSON.stringify(d.dictionaryWord.versions), "every version in the word's history is kept", vers);
    check(same(byId(d.seedCorrected.id), d.seedCorrected), "corrected starting word keeps the correction even though the release changed it in seed_words.json", [byId(d.seedCorrected.id), d.seedCorrected]);
    const probe = byId(d.probe.id);
    check(probe && probe.russian === `${d.probe.russian} (seed fix)`, "an untouched starting word gets the release's fix", probe);
    check(!!byId(d.goneProbe.id), "a starting word with a pending correction is not deleted when the release drops it", d.goneProbe);
    const interrupted = byId(d.interrupted.wordId);
    check(interrupted?.english === "e2e interrupted", "a correction interrupted while being applied is applied after the restart", interrupted);
    check(all.length >= d.totalWords - 0, `no words lost (${all.length} now, ${d.totalWords} before)`);

    section("A lesson started before the restart can be finished after it");
    const lu = st.users[d.lessonUser];
    const lc = client(lu.ip); lc.cookie = lu.cookie;
    const fin = await lc.req("POST", "/api/quiz/complete", {});
    check(fin.status === 200 && fin.data.score >= 1, "lesson finished after the restart, score kept", fin.data);
    check((await lc.req("POST", "/api/quiz/complete", {})).status === 400, "the same lesson cannot be finished twice");
  }
}

if (phase === "reset") {
  section("Admin password reset from environment");
  const st = JSON.parse(readFileSync(stateFile, "utf8"));
  const u = st.users[0];
  const c = client();
  check((await c.req("POST", "/api/auth/login", { usernameOrEmail: u.username, password: "reset-pass-789" })).status === 200, "login with the reset password");
  check((await c.req("POST", "/api/auth/login", { usernameOrEmail: u.username, password: u.password })).status === 401, "old password no longer works");
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log("Failures:\n- " + failures.join("\n- ")); process.exit(1); }
