// Screenshots of the main screens for visual review: node script/screenshots.mjs http://localhost:5055 out/
import { chromium } from "playwright";
import { mkdirSync } from "fs";

const base = process.argv[2] || "http://localhost:5055";
const out = process.argv[3] || "screenshots";
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
for (const theme of ["dark", "light"]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((t) => {
    localStorage.setItem("deve-theme", t);
    localStorage.setItem("deve-onboarded", "true");
  }, theme);
  const page = await ctx.newPage();
  const shot = async (name, hash, wait = 1200) => {
    await page.goto(`${base}/#${hash}`);
    await page.reload();
    await page.waitForTimeout(wait);
    await page.screenshot({ path: `${out}/${theme}-${name}.png` });
  };
  if (theme === "dark") {
    await shot("01-landing", "/", 2500);
    await shot("02-dictionary-guest", "/dictionary");
    await page.fill('[data-testid="input-search"]', "сердце").catch(() => {});
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/${theme}-03-dictionary-search.png` });
    await shot("04-login", "/login");
  }
  if (theme === "light") {
    await shot("01-landing", "/", 1500);
    await shot("04-login", "/login");
  }
  // sign up a demo user through the API (cookie lands in this browser context)
  const name = `demo${theme}${Date.now().toString(36)}`;
  await page.goto(`${base}/#/`);
  await page.evaluate(async (n) => {
    await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: n, displayName: "Demo", password: "demo12345" }),
    });
  }, name);
  await page.reload();
  await page.waitForTimeout(1500);
  await shot("05-learn", "/learn", 1800);
  await shot("06-dictionary", "/dictionary");
  await shot("07-add", "/add");
  await shot("08-ranks", "/ranks");
  await shot("09-profile", "/profile");
  // start a quiz if a start button exists
  await page.goto(`${base}/#/learn`);
  await page.waitForTimeout(1500);
  const btn = page.locator("button", { hasText: /Тест|Quiz|Викторин/i }).first();
  if (await btn.count()) {
    await btn.click().catch(() => {});
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/${theme}-10-after-quiz-click.png` });
  }
  await ctx.close();
}
await browser.close();
console.log("screenshots saved to", out);
