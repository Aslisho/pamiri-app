// Keeps the installed app (home-screen icon) on the newest version.
//
// An app opened from the home screen is often only woken up, not reloaded,
// so the browser never looks for a new version by itself. Here the app asks
// for one when it starts, every time it comes back to the screen, when the
// connection returns, and every 30 minutes while open.
//
// The service worker (vite-plugin-pwa, skipWaiting + clientsClaim) takes over
// as soon as a new version is downloaded. Then:
//  - if the app was opened or brought back in the last 20 seconds, it reloads
//    at once: the person has not started anything yet;
//  - otherwise it shows a small "Обновить" bar, so a lesson or a game in
//    progress is never cut off; the reload also happens by itself the next
//    time the app comes back to the screen.

const FRESH_MS = 20_000;
const CHECK_EVERY_MS = 30 * 60_000;
const MIN_GAP_MS = 60_000;
const RELOAD_KEY = "deve-update-reload-at";

let shownAt = Date.now(); // app start, or last time it came back to the screen
let lastCheck = 0;
let ready = false;
const listeners = new Set<(ready: boolean) => void>();

export function onUpdateReady(fn: (ready: boolean) => void): () => void {
  listeners.add(fn);
  fn(ready);
  return () => { listeners.delete(fn); };
}

export function applyUpdate(): void {
  try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* no storage */ }
  window.location.reload();
}

/** Never reload twice within a minute (no loop if something goes wrong). */
function reloadedJustNow(): boolean {
  try { return Date.now() - Number(sessionStorage.getItem(RELOAD_KEY) || 0) < MIN_GAP_MS; } catch { return false; }
}

function updateReady(): void {
  if (Date.now() - shownAt < FRESH_MS && !reloadedJustNow()) { applyUpdate(); return; }
  ready = true;
  listeners.forEach((fn) => fn(true));
}

async function check(reg: ServiceWorkerRegistration, force = false): Promise<void> {
  if (!force && Date.now() - lastCheck < MIN_GAP_MS) return;
  lastCheck = Date.now();
  try { await reg.update(); } catch { /* offline: try again later */ }
}

export function startAppUpdates(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  // A page that was already controlled when it loaded: any later controller
  // change is a new version taking over (the very first install is not).
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController) updateReady();
    hadController = true;
  });

  const register = async () => {
    let reg: ServiceWorkerRegistration | undefined;
    try {
      reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register("./sw.js", { scope: "./" }));
    } catch {
      return;
    }
    if (!reg) return;
    const r = reg;
    // A version that is downloaded but waiting (the service worker of an older
    // release waits until every copy of the app is closed): let it take over now.
    const skipWaiting = (w: ServiceWorker | null) => { try { w?.postMessage({ type: "SKIP_WAITING" }); } catch { /* ignore */ } };
    skipWaiting(r.waiting);
    r.addEventListener("updatefound", () => {
      const w = r.installing;
      w?.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) skipWaiting(w); });
    });
    void check(r, true);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      shownAt = Date.now();
      if (ready && !reloadedJustNow()) { applyUpdate(); return; }
      void check(r);
    });
    window.addEventListener("pageshow", (e) => {
      if ((e as PageTransitionEvent).persisted) { shownAt = Date.now(); void check(r); }
    });
    window.addEventListener("online", () => { void check(r); });
    setInterval(() => { if (document.visibilityState === "visible") void check(r); }, CHECK_EVERY_MS);
  };
  if (document.readyState === "complete") void register();
  else window.addEventListener("load", () => { void register(); }, { once: true });
}
