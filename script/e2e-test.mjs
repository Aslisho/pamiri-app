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

  section("Registration validation");
  const v = client();
  const bad = [
    [{ username: "ab", displayName: "A", password: "secret1" }, "too-short username"],
    [{ username: "имя кириллицей", displayName: "A", password: "secret1" }, "username with spaces/Cyrillic"],
    [{ username: "x".repeat(40), displayName: "A", password: "secret1" }, "too-long username"],
    [{ username: `ok_${rand()}`, displayName: "A", password: "12345" }, "too-short password"],
    [{ username: `ok_${rand()}`, displayName: "   ", password: "secret1" }, "blank display name"],
    [{ username: `ok_${rand()}`, displayName: "A", password: "secret1", email: "not-an-email" }, "invalid email"],
  ];
  for (const [body, label] of bad) {
    const r = await v.req("POST", "/api/auth/register", body);
    check(r.status === 400 && typeof r.data?.error === "string", `rejects ${label}`, r);
  }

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
  check((await author.c.req("POST", "/api/words", { ...newWord, latinPamiri: `x${rand()}`, category: "Not a category" })).status === 400, "unknown category rejected");
  check((await author.c.req("POST", "/api/words", { ...newWord, latinPamiri: "   " })).status === 400, "blank word rejected");
  check((await author.c.req("POST", "/api/words/" + wid + "/vote", { voteType: "up" })).status === 400, "author cannot vote for own word");
  const review = await users[4].c.req("GET", "/api/words/pending-review");
  check(Array.isArray(review.data) && review.data.some((w) => w.id === wid), "word appears in other users' review queue");
  let auto = null;
  for (let i = 4; i < 9; i++) {
    const r = await users[i].c.req("POST", `/api/words/${wid}/vote`, { voteType: "up" });
    check(r.status === 200, `vote ${i - 3}`, r.data);
    if (i === 4) check(r.data.xpEarned === 5, "first review earns 5 XP");
    if (r.data?.autoApproved) auto = i - 3;
  }
  check(auto === 5, `auto-approved on the 5th upvote (got ${auto})`);
  const again = await users[4].c.req("POST", `/api/words/${wid}/vote`, { voteType: "up" });
  check(again.data?.xpEarned === 0, "voting twice gives no extra XP");
  const xpAfter = (await author.c.req("GET", "/api/auth/me")).data.totalXp;
  check(xpAfter - xpBefore === 50, `author got +50 XP on approval (got ${xpAfter - xpBefore})`);
  const dict2 = await anon.req("GET", "/api/words");
  check(dict2.data.some((w) => w.id === wid && w.verified), "approved word is in the public dictionary");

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
  check((await mod.c.req("POST", `/api/words/${w3.data.id}/reject`)).status === 200, "moderator rejects");
  const dict3 = await anon.req("GET", "/api/words");
  check(!dict3.data.some((w) => w.id === w3.data.id), "rejected word is not in the dictionary");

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

  section("Leaderboard and privacy");
  const lb = await anon.req("GET", "/api/leaderboard");
  check(Array.isArray(lb.data) && lb.data.length > 0, "leaderboard has users");
  check(lb.data.every(noPrivate), "leaderboard hides email and password");
  check(lb.data.every((u, i) => i === 0 || lb.data[i - 1].totalXp >= u.totalXp), "leaderboard sorted by XP");
  check(!lb.data.some((u) => u.role === "moderator"), "moderators not on the leaderboard");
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
  const extraWord = await users[12].c.req("POST", "/api/words", { ...newWord, latinPamiri: `crowd${rand(5)}` });
  await Promise.all(crowd.map(async (u, i) => {
    await playQuiz(u, { wrong: i % 3 });
    if (u !== users[12]) await u.c.req("POST", `/api/words/${extraWord.data.id}/vote`, { voteType: i % 5 === 0 ? "down" : "up" });
  }));
  const crowdWord = (await mod.c.req("GET", "/api/admin/words")).data.find((w) => w.id === extraWord.data.id);
  const ups = crowd.filter((u, i) => u !== users[12] && i % 5 !== 0).length;
  const downs = crowd.filter((u, i) => u !== users[12] && i % 5 === 0).length;
  check(crowdWord && crowdWord.upvotesCount === ups - downs, `vote count consistent under load (${crowdWord?.upvotesCount} = ${ups}-${downs})`);
  check(crowdWord && crowdWord.verified === true, "word auto-approved under load");
  await integrity(users, "after load");

  section("Delete a user");
  const victim = await newUser("todelete");
  check((await mod.c.req("DELETE", `/api/admin/users/${victim.id}`)).status === 200, "moderator deletes user");
  check((await victim.c.req("GET", "/api/auth/me")).status === 401, "deleted user's session no longer works");
  check((await client().req("POST", "/api/auth/login", { usernameOrEmail: victim.username, password: victim.password })).status === 401, "deleted user cannot log in");

  section("Errors");
  const garbage = await alice.c.req("POST", "/api/words", { nonsense: true });
  check(garbage.status === 400 && !/\.ts|at |stack/i.test(JSON.stringify(garbage.data)), "bad input gives a clean error");
  const notFound = await anon.req("GET", "/api/users/does-not-exist");
  check(notFound.status === 404, "unknown user is 404");

  // Save state for the restart phase
  writeFileSync(stateFile, JSON.stringify({
    users: users.slice(0, 5).map((u) => ({ username: u.username, password: u.password, id: u.id, cookie: u.c.cookie, ip: u.c.ip })),
    approvedWordId: wid,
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
