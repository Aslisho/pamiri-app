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

/** Reload once to pick up the new version; answers false if we just did (avoid loops) */
export function reloadForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // no storage: still reload once
  }
  window.location.reload();
  return true;
}

export function installGlobalErrorHandlers(): void {
  // Vite's own signal that a page file of an older version could not be loaded
  window.addEventListener("vite:preloadError", (e) => {
    if (reloadForNewVersion()) e.preventDefault();
  });
  window.addEventListener("error", (e) => {
    if (isStaleChunkError(e.error || e.message) && reloadForNewVersion()) return;
    reportClientError(e.message || String(e.error), e.error?.stack);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r: any = e.reason;
    if (isStaleChunkError(r) && reloadForNewVersion()) return;
    reportClientError(r?.message || String(r), r?.stack);
  });
}
