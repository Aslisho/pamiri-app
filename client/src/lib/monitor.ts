import { isNetworkError } from "@/lib/net";
/**
 * Sends errors that happen on a user's phone to the server (/api/client-error),
 * so the owner hears about them at once. Never throws.
 */

const MAX_REPORTS_PER_PAGE_LOAD = 10;
let sent = 0;
const seen = new Set<string>();

// Errors from browser extensions or harmless browser quirks, not from Deve
const IGNORE = [
  /ResizeObserver loop/i,
  /^Script error\.?$/i,
  /chrome-extension:|moz-extension:|safari-extension:/i,
  /Non-Error promise rejection captured/i,
  // Instagram / Facebook in-app browsers: their own injected code, not Deve's
  /Java object is gone/i,
  /_META\.IABInnerFrame/i,
];

export function currentPage(): string {
  try {
    return window.location.hash || window.location.pathname || "/";
  } catch {
    return "";
  }
}

export function reportClientError(message: string, stack?: string): void {
  try {
    const msg = String(message || "").slice(0, 1000);
    if (!msg || IGNORE.some((r) => r.test(msg) || (stack ? r.test(stack) : false))) return;
    // A lost connection on the person's phone is not a bug in Deve, and these
    // alerts flooded the owner's Telegram. The app now retries and says so.
    if (isNetworkError({ message: msg })) return;
    const key = msg.slice(0, 200);
    if (seen.has(key) || sent >= MAX_REPORTS_PER_PAGE_LOAD) return;
    seen.add(key);
    sent++;
    void fetch("/api/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      keepalive: true,
      body: JSON.stringify({ message: msg, stack: String(stack || "").slice(0, 4000), page: currentPage() }),
    }).catch(() => {});
  } catch {
    // reporting must never break the app
  }
}

/** After a new deploy, an open tab asks for old page files that no longer exist */
export function isStaleChunkError(err: unknown): boolean {
  const m = String((err as any)?.message || err || "");
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading chunk .* failed|Unable to preload CSS|is not a valid JavaScript MIME type/i.test(m);
}

const RELOAD_KEY = "deve-stale-reload-at";
const DEEP_RELOAD_KEY = "deve-stale-deep-reload-at";

/** True if `key` was not used in the last `windowMs`; then marks it used. */
function claim(key: string, windowMs: number): boolean {
  try {
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last < windowMs) return false;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    // no storage: allow it
  }
  return true;
}

/**
 * Throw away the files the service worker saved (index.html and old page
 * files), then reload, so the phone has to fetch the newest version. The
 * service worker itself stays, so daily reminders keep working.
 */
async function deepReload(): Promise<void> {
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // nothing to clear
  }
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
  } catch {
    // no service worker, or offline
  }
  window.location.reload();
}

/**
 * A new version went live while this tab was open, so the page files it asks
 * for are gone. Step 1: reload. Step 2, if a reload a moment ago did not help
 * (an old copy is still saved on the phone): clear the saved copy and reload.
 * Answers false when both were just tried, so there is never a reload loop.
 */
export function recoverFromStaleVersion(): boolean {
  if (claim(RELOAD_KEY, 60_000)) {
    window.location.reload();
    return true;
  }
  if (claim(DEEP_RELOAD_KEY, 10 * 60_000)) {
    void deepReload();
    return true;
  }
  return false;
}

/** The "Обновить" button on the error screen: always get the newest version */
export function hardRefresh(): void {
  void deepReload();
}

export function installGlobalErrorHandlers(): void {
  // Do NOT listen to "vite:preloadError" and call preventDefault() on it:
  // Vite then resolves the page import with `undefined`, and React crashes
  // with "Cannot read properties of undefined (reading 'default')". Failed
  // page loads are handled where pages are loaded, in lib/lazyPage.ts.
  window.addEventListener("error", (e) => {
    if (isStaleChunkError(e.error || e.message) && recoverFromStaleVersion()) return;
    reportClientError(e.message || String(e.error), e.error?.stack);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r: any = e.reason;
    if (isStaleChunkError(r) && recoverFromStaleVersion()) return;
    reportClientError(r?.message || String(r), r?.stack);
  });
}
