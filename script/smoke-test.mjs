// End-to-end checks against a running server: node script/smoke-test.mjs http://localhost:5055
const base = process.argv[2] || "http://localhost:5055";
let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) failed++; };

function client() {
  let cookie = "";
  return async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    let data = null;
    try { data = await res.json(); } catch {}
    return { status: res.status, data };
  };
}

const noPrivate = (u) => u && !("password" in u) && !("email" in u);

const a = client(), b = client();
const suffix = Date.now().toString(36);
const ra = await a("POST", "/api/auth/register", { username: "alice" + suffix, displayName: "Alice", password: "secret123", email: `alice${suffix}@example.com` });
ok(ra.status === 200 && ra.data && !("password" in ra.data), "register returns user without password hash");
const rb = await b("POST", "/api/auth/register", { username: "bob" + suffix, displayName: "Bob", password: "secret123", email: `bob${suffix}@example.com` });
ok(rb.status === 200, "second user registers");

const dup = await client()("POST", "/api/auth/register", { username: "alice" + suffix, displayName: "X", password: "whatever1" });
ok(dup.status === 409, "taken username cannot be re-registered");

const pub = await b("GET", `/api/users/${ra.data.id}`);
ok(pub.status === 200 && noPrivate(pub.data), "public profile hides email and password");
const stats = await b("GET", `/api/users/${ra.data.id}/stats`);
ok(stats.status === 200 && noPrivate(stats.data), "public stats hide email and password");
const lb = await b("GET", "/api/leaderboard");
ok(Array.isArray(lb.data) && lb.data.every(noPrivate), "leaderboard hides email and password");

const word = await a("POST", "/api/words", { latinPamiri: "testword" + suffix, cyrillicPamiri: "", english: "test", russian: "тест", tajik: "санҷиш", category: "Greetings and Basics" });
ok(word.status === 200 && word.data && word.data.id, "word can be submitted");
const me1 = await a("GET", "/api/auth/me");
ok(me1.data && me1.data.totalXp === 0, "no XP before the word is approved");
const dupWord = await b("POST", "/api/words", { latinPamiri: "testword" + suffix, cyrillicPamiri: "", english: "test", russian: "тест", tajik: "", category: "Greetings and Basics" });
ok(dupWord.status === 409, "duplicate word is rejected");
const selfVote = await a("POST", `/api/words/${word.data.id}/vote`, { voteType: "up" });
ok(selfVote.status === 400, "cannot vote for own word");
const earlyVote = await b("POST", `/api/words/${word.data.id}/vote`, { voteType: "up" });
ok(earlyVote.status === 403, "voting needs at least one finished lesson");

const fake = await a("POST", "/api/quiz/complete", { score: 10, totalQuestions: 10 });
ok(fake.status === 400, "quiz result without a server-tracked game is refused");
const me2 = await a("GET", "/api/auth/me");
ok(me2.data && me2.data.totalXp === 0, "no XP from a made-up quiz score");

// A real quiz still works and is graded by the server
const quiz = await b("GET", `/api/quiz/${rb.data.id}`);
ok(quiz.status === 200 && Array.isArray(quiz.data) && quiz.data.length >= 4, "quiz is generated");
if (Array.isArray(quiz.data)) {
  const qs = quiz.data;
  // answer the first question wrongly but claim it was correct; answer the rest correctly
  const wrong = qs[0].options.find((o) => o !== qs[0].correctAnswer);
  await b("POST", "/api/progress", { wordId: qs[0].wordId, correct: true, answer: wrong });
  for (const q of qs.slice(1)) await b("POST", "/api/progress", { wordId: q.wordId, correct: true, answer: q.correctAnswer });
  const done = await b("POST", "/api/quiz/complete", { score: qs.length, totalQuestions: qs.length });
  ok(done.status === 200 && done.data.score === qs.length - 1, `server counts ${qs.length - 1}/${qs.length}, ignoring the false claim`);
  ok(done.data.xpEarned === (qs.length - 1) * 2, "XP matches the real score");
  ok(noPrivate({ ...done.data.user, email: undefined }) || !("password" in (done.data.user || {})), "quiz result hides password hash");
  const again = await b("POST", "/api/quiz/complete", { score: 10, totalQuestions: 10 });
  ok(again.status === 400, "the same quiz cannot be submitted twice");
  const otherVote = await b("POST", `/api/words/${word.data.id}/vote`, { voteType: "up" });
  ok(otherVote.status === 200, "after a lesson, another user can vote");
}

const mod = await a("GET", "/api/admin/users");
ok(mod.status === 403, "normal user cannot open moderator endpoints");

const err = await a("POST", "/api/words", { nonsense: true });
ok(err.status === 400 && typeof err.data?.error === "string" && !/at |\.ts|stack/i.test(err.data.error), "errors do not leak internals");

// Support system: feedback and crash reports are accepted, the inbox is moderator-only
const fb = await b("POST", "/api/feedback", { type: "problem", message: "smoke test feedback", page: "#/learn" });
ok(fb.status === 200 && fb.data?.ok === true, "user can send a problem report");
const fbEmpty = await b("POST", "/api/feedback", { message: "" });
ok(fbEmpty.status === 400, "empty feedback is refused");
const ce = await client()("POST", "/api/client-error", { message: "smoke test client error", page: "#/learn" });
ok(ce.status === 204, "app crash reports are accepted");
const inbox = await a("GET", "/api/admin/events");
ok(inbox.status === 403, "normal user cannot read the reports inbox");

// Leaderboard shows a learner right after they earn XP
const lbAfter = await b("GET", "/api/leaderboard/summary");
ok(lbAfter.status === 200 && lbAfter.data?.me && lbAfter.data.me.id === rb.data.id, "learner sees their own place on the leaderboard");

// Security: headers, other websites, private data, password change
const home = await fetch(base + "/");
ok(/default-src 'self'/.test(home.headers.get("content-security-policy") || ""), "page has a Content Security Policy");
ok(!home.headers.get("x-powered-by"), "server software is not announced");
const forged = await fetch(base + "/api/auth/logout", { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" });
ok(forged.status === 403, "another website cannot post to the API");
ok((await b("GET", `/api/xp-log/${ra.data.id}`)).status === 403, "a user cannot read another user's activity log");
ok((await b("GET", `/api/progress/${ra.data.id}`)).status === 403, "a user cannot read another user's progress");
ok((await a("GET", `/api/xp-log/${ra.data.id}`)).status === 200, "a user can read their own activity log");
const a2 = client();
await a2("POST", "/api/auth/login", { usernameOrEmail: "alice" + suffix, password: "secret123" });
ok((await a2("GET", "/api/auth/me")).status === 200, "second device signs in");
const cp = await a("POST", "/api/auth/change-password", { currentPassword: "secret123", newPassword: "secret456" });
ok(cp.status === 200, "password change works");
ok((await a("GET", "/api/auth/me")).status === 200, "the device that changed the password stays signed in");
ok((await a2("GET", "/api/auth/me")).status === 401, "other devices are signed out after a password change");

console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
