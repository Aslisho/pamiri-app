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
  await page.waitForSelector('[data-testid="text-quiz-prompt"]', { timeout: 8000 });
  await snap("12-quiz-question");
  for (let i = 0; i < 12; i++) {
    if (await page.locator('[data-testid="text-results-title"]').count()) break;
    const opt = page.locator('[data-testid^="option-"]').first();
    if (!(await opt.count())) { await page.waitForTimeout(500); continue; }
    await page.locator(`[data-testid="option-${i % 2}"]`).click();
    if (i === 0) await snap("13-quiz-feedback-a");
    if (i === 1) await snap("14-quiz-feedback-b");
    await page.click('[data-testid="button-next-question"]');
    await page.waitForTimeout(350);
  }
  await page.waitForSelector('[data-testid="text-results-title"]', { timeout: 8000 }).catch(() => {});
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
  await go("/game", 2000); await snap("04-game-help");
  await page.click('[data-testid="button-game-help-close"]').catch(() => {});
  // Two guesses so the colours show, then a finished game
  const puzzle = await page.evaluate(async () => (await fetch("/api/game/daily")).json());
  const wrong = puzzle.tiles.filter((l) => !puzzle.letters.includes(l));
  for (const guess of [[...puzzle.letters].reverse(), puzzle.letters.map((l, i) => (i % 2 ? wrong[i] : l))]) {
    for (const l of guess) await page.click(`[data-testid="game-tile-${l}"]`).catch(() => {});
    await page.click('[data-testid="button-game-check"]').catch(() => {});
    await page.waitForTimeout(2200);
  }
  await snap("05-game-board");
  for (const l of puzzle.letters) await page.click(`[data-testid="game-tile-${l}"]`).catch(() => {});
  await page.click('[data-testid="button-game-check"]').catch(() => {});
  await page.waitForTimeout(3000);
  await snap("06-game-won");
  await signUp(page, "day");
  await go("/learn", 1800); await snap("10-trail");
  await page.click('[data-testid="camp-0"]').catch(() => {});
  await snap("11-camp-sheet");
  await page.click('[data-testid="button-learn-topic"]').catch(() => {});
  await page.waitForTimeout(900);
  await snap("11b-intro-card");
  await page.click('[data-testid="button-intro-next"]').catch(() => {});
  await snap("11c-intro-revealed");
  await go("/learn", 1500);
  await playLesson(page, snap, "light-flow");
  await go("/dictionary"); await snap("20-dictionary");
  await go("/words", 1800); await snap("20-words");
  await go("/add"); await snap("21-add");
  await go("/ranks"); await snap("22-ranks");
  await go("/profile"); await snap("23-profile");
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

await browser.close();
console.log("screenshots saved to", out);

if (print) {
  for (const f of readdirSync(out).sort()) {
    console.log(`===IMG ${f}===`);
    console.log(readFileSync(`${out}/${f}`).toString("base64"));
    console.log(`===END ${f}===`);
  }
}
