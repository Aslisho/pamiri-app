// Screenshots of the main screens for visual review:
//   node script/screenshots.mjs http://localhost:5055 out/ [--print]
// With --print, each image is also written to the log as base64 between markers.
import { chromium } from "playwright";
import { mkdirSync, readFileSync, readdirSync } from "fs";

const base = process.argv[2] || "http://localhost:5055";
const out = process.argv[3] || "screenshots";
const print = process.argv.includes("--print");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();

async function session(theme) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.addInitScript((t) => {
    localStorage.setItem("deve-theme-v3", t);
    localStorage.setItem("deve-onboarded", "true");
  }, theme);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${theme}] page error:`, e.message));
  const snap = async (name) => {
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/${theme}-${name}.jpg`, type: "jpeg", quality: 72 });
  };
  const go = async (hash, wait = 1300) => { await page.goto(`${base}/#${hash}`); await page.reload(); await page.waitForTimeout(wait); };
  return { ctx, page, snap, go };
}

async function signUp(page, prefix) {
  const name = `${prefix}${Date.now().toString(36)}`;
  await page.goto(`${base}/#/`);
  await page.evaluate(async (n) => {
    await fetch("/api/auth/register", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: n, displayName: "Асли", password: "demo12345" }),
    });
  }, name);
  if (prefix === "day") {
    // First sign-in asks "Расскажите о себе"
    await page.reload();
    await page.waitForTimeout(1500);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/dark-09-about-you.jpg`, type: "jpeg", quality: 72 }).catch(() => {});
  }
  await page.evaluate(async () => {
    await fetch("/api/me/about", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hometown: "Хорог", speakerLevel: "learner" }),
    });
  });
  await page.reload();
  await page.waitForTimeout(1500);
}

async function playLesson(page, snap, theme) {
  await page.click('[data-testid="button-path-lesson"]', { timeout: 10000 });
  // A path lesson mixes new-word cards, warm-ups and questions: answer whatever comes
  let shotQ = false, answered = 0;
  for (let i = 0; i < 60; i++) {
    if (await page.locator('[data-testid="text-results-title"]').count()) break;
    const has = async (sel) => (await page.locator(sel).count()) > 0;
    if (await has('[data-testid="button-next-question"]')) { await page.click('[data-testid="button-next-question"]').catch(() => {}); }
    else if (await has('[data-testid="button-warmup-next"]')) { await page.click('[data-testid="button-warmup-next"]').catch(() => {}); }
    else if (await has('[data-testid="button-meet-next"]')) { await page.click('[data-testid="button-meet-next"]').catch(() => {}); }
    else if (await has('[data-testid="button-intro-next"]')) { await page.click('[data-testid="button-intro-next"]').catch(() => {}); }
    else if (await has('[data-testid="warmup-option-0"]')) { await page.click('[data-testid="warmup-option-0"]').catch(() => {}); }
    else if (await has('[data-testid="option-0"]')) {
      if (!shotQ) { await snap("12-quiz-question"); shotQ = true; }
      await page.click(`[data-testid="option-${answered % 2}"]`).catch(() => {});
      if (answered === 0) await snap("13-quiz-feedback-a");
      if (answered === 1) await snap("14-quiz-feedback-b");
      answered++;
    }
    await page.waitForTimeout(350);
  }
  await page.waitForSelector('[data-testid="text-results-title"]', { timeout: 8000 });
  await page.waitForTimeout(900);
  await snap("15-results");
  if (theme === "light-flow") {
    await page.click('[data-testid="button-continue"]');
    await page.waitForTimeout(1200);
    await snap("16-trail-after-lesson");
  }
}

const attempt = async (label, fn) => { try { await fn(); } catch (e) { console.log(`[${label}] failed:`, e.message.split("\n")[0]); } };

// ── Night theme (default): the whole journey ──
await attempt("night-full", async () => {
  const { ctx, page, snap, go } = await session("dark");
  await go("/", 2000); await snap("01-landing");
  await go("/login"); await snap("02-login");
  await go("/dictionary"); await snap("03-dictionary-guest");
  await go("/new", 1500); await snap("03b-whats-new");
  await go("/games", 1500); await snap("04-games-locked");
  await signUp(page, "day");
  await go("/games", 1500); await snap("05-games");
  await go("/balloons", 1500);
  await page.click('[data-testid="button-balloons-start"]').catch(() => {});
  await page.waitForTimeout(2500); await snap("06-balloons-play");
  await go("/challenge", 1500);
  await page.click('[data-testid="button-challenge-start"]').catch(() => {});
  await page.waitForTimeout(800); await snap("07-challenge-play");
  await go("/learn", 1800); await snap("10-trail");
  await page.click('[data-testid="camp-0"]').catch(() => {});
  await snap("11-camp-sheet");
  await page.click('[data-testid="button-learn-topic"]').catch(() => {});
  await page.waitForTimeout(900);
  await snap("11b-intro-card");
  await page.click('[data-testid="button-intro-next"]').catch(() => {});
  await snap("11c-intro-revealed");
  await go("/learn", 1500);
  await attempt("night-lesson", () => playLesson(page, snap, "light-flow"));
  await go("/dictionary"); await snap("20-dictionary");
  await go("/words", 1800); await snap("20-words");
  await go("/add"); await snap("21-add");
  await go("/ranks"); await snap("22-ranks");
  await go("/profile"); await snap("23-profile");
  await ctx.close();
});

// ── English, signed in ──
await attempt("english", async () => {
  const { ctx, page, snap, go } = await session("dark");
  await ctx.addInitScript(() => localStorage.setItem("deve-ui-lang", "en"));
  await signUp(page, "en");
  await go("/learn", 1800); await snap("30-en-trail");
  await go("/games", 1500); await snap("31-en-games");
  await go("/new", 1500); await snap("32-en-whats-new");
  await go("/dictionary"); await snap("33-en-dictionary");
  await go("/ranks"); await snap("34-en-ranks");
  await go("/profile"); await snap("35-en-profile");
  await ctx.close();
});

// ── Day theme ──
await attempt("day", async () => {
  const { ctx, page, snap, go } = await session("light");
  await go("/", 2000); await snap("01-landing");
  await signUp(page, "night");
  await go("/learn", 1800); await snap("10-trail");
  await playLesson(page, snap, "light");
  await ctx.close();
});

// ── Bad connection: these are checks, so a failure fails the job ──
{
  const fail = (msg) => { console.log(`[network] FAILED: ${msg}`); process.exitCode = 1; };
  // Requests made by the service worker can't be intercepted, so block it here
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: "block" });
  await ctx.addInitScript(() => { localStorage.setItem("deve-theme-v3", "dark"); localStorage.setItem("deve-onboarded", "true"); });
  const page = await ctx.newPage();
  const snap = async (name) => { await page.waitForTimeout(500); await page.screenshot({ path: `${out}/dark-${name}.jpg`, type: "jpeg", quality: 72 }); };
  try {
    await signUp(page, "net");

    // 1. No connection when the app opens: a signed-in person must not see the sign-up page
    await page.route("**/api/auth/me", (r) => r.abort("internetdisconnected"));
    await page.goto(`${base}/#/learn`);
    await page.reload();
    const lost = await page.waitForSelector('[data-testid="connection-lost"]', { timeout: 20000 }).catch(() => null);
    if (!lost) fail("no 'no connection' screen when the app can't reach the server");
    if (await page.locator('[data-testid="button-start"], [data-testid="link-login"]').count()) fail("signed-in person was shown the sign-up page while offline");
    await snap("40-connection-lost");
    await page.unroute("**/api/auth/me");
    await page.click('[data-testid="button-retry-connection"]').catch(() => {});
    const back = await page.waitForSelector('[data-testid="button-path-lesson"]', { timeout: 20000 }).catch(() => null);
    if (!back) fail("the app did not come back signed in when the connection returned");
    else console.log("[network] ok: offline start shows a retry screen, then the person is still signed in");

    // 2. The server is away for a moment (a deploy): the app waits and opens signed in
    let away = 2;
    await page.route("**/api/auth/me", (r) => (away-- > 0 ? r.fulfill({ status: 503, body: "" }) : r.continue()));
    await page.reload();
    const after = await page.waitForSelector('[data-testid="button-path-lesson"]', { timeout: 25000 }).catch(() => null);
    if (!after) fail("the app did not open signed in after the server was away for a moment");
    else console.log("[network] ok: a short server outage is retried and the person stays signed in");
    await page.unroute("**/api/auth/me");

    // 3. A dropped request is tried again instead of showing an error
    let drop = 1;
    await page.route("**/api/words*", (r) => (drop-- > 0 ? r.abort("connectionreset") : r.continue()));
    await page.goto(`${base}/#/balloons`);
    await page.waitForTimeout(4000);
    if (drop > 0) console.log("[network] note: the games page did not ask for words, so the retry wasn't exercised");
    if (await page.getByText(/Загрузить слова ещё раз|Load the words again/).count()) fail("one dropped request showed an error instead of trying again");
    else console.log("[network] ok: a dropped request is tried again");
    await page.unroute("**/api/words*");

    // 4. Offline bar
    await page.goto(`${base}/#/learn`);
    await page.waitForTimeout(1500);
    await ctx.setOffline(true);
    const bar = await page.waitForSelector('[data-testid="offline-bar"]', { timeout: 5000 }).catch(() => null);
    if (!bar) fail("no offline bar when the phone goes offline");
    await snap("41-offline-bar");
    await ctx.setOffline(false);
    await page.waitForTimeout(800);
    if (await page.locator('[data-testid="offline-bar"]').count()) fail("the offline bar stayed after the connection came back");
    else if (bar) console.log("[network] ok: offline bar shows and goes away");
  } catch (e) {
    fail(e.message.split("\n")[0]);
  }
  await ctx.close();
}

await browser.close();
console.log("screenshots saved to", out);

if (print) {
  for (const f of readdirSync(out).sort()) {
    console.log(`===IMG ${f}===`);
    console.log(readFileSync(`${out}/${f}`).toString("base64"));
    console.log(`===END ${f}===`);
  }
}
