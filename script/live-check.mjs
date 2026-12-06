// Checks the live app without creating or changing anything.
// Usage: node script/live-check.mjs https://pamiri-app.fly.dev
const base = (process.argv[2] || "https://pamiri-app.fly.dev").replace(/\/$/, "");
let failed = 0;

function check(ok, label, detail) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (${detail})`}`);
  if (!ok) failed++;
}

async function req(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  let text = "";
  try { text = await res.text(); } catch {}
  return { status: res.status, text: text.slice(0, 200) };
}

async function run() {
  const health = await req("GET", "/api/health");
  check(health.status === 200, "server answers /api/health", `${health.status} ${health.text}`);

  const page = await req("GET", "/");
  check(page.status === 200 && page.text.includes("<"), "home page loads", `${page.status}`);

  // An empty sign-up must be rejected by validation (400), never by the rate
  // limiter (429) or a crash (5xx). No account is created.
  const reg = await req("POST", "/api/auth/register", {});
  check(reg.status === 400, "sign-up is open (empty form gets 400, not 429)", `${reg.status} ${reg.text}`);

  // Same for login: an empty form is a 400, the endpoint itself works.
  const login = await req("POST", "/api/auth/login", {});
  check(login.status === 400, "login answers (empty form gets 400)", `${login.status} ${login.text}`);
}

// The app may be waking up or restarting after a deploy: retry a few times.
for (let attempt = 1; attempt <= 3; attempt++) {
  failed = 0;
  try {
    await run();
  } catch (e) {
    check(false, "live app reachable", e.message);
  }
  if (!failed) break;
  if (attempt < 3) {
    console.log(`Attempt ${attempt} failed, retrying in 30s…`);
    await new Promise((r) => setTimeout(r, 30_000));
  }
}

if (failed) {
  console.log(`\n${failed} live check(s) failed for ${base}`);
  process.exit(1);
}
console.log(`\nAll live checks passed for ${base}`);
