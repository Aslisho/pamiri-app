import { t, activeLanguage } from "@/lib/translations";

/**
 * Network helpers. Phones on mobile data lose the connection for a moment,
 * and while a new version of Deve is being deployed the server is away for
 * a few seconds. Without these helpers, either of those showed an error
 * screen, or made a signed-in person look signed out.
 */

/** A request that never got an answer: no connection, connection dropped, or too slow */
export class NetworkError extends Error {
  readonly isNetworkError = true;
  constructor(message = t("net.offline", activeLanguage())) {
    super(message);
    this.name = "NetworkError";
  }
}

/** The error texts browsers use when a request never got an answer */
const NETWORK_MESSAGE = /Load failed|Failed to fetch|NetworkError when attempting to fetch|Network request failed|The network connection was lost|The Internet connection appears to be offline|cancelled|The request timed out|net::ERR_|AbortError|signal is aborted|The operation was aborted/i;

export function isNetworkError(err: unknown): boolean {
  if (!err) return false;
  if ((err as any).isNetworkError) return true;
  const name = String((err as any).name || "");
  if (name === "AbortError" || name === "TimeoutError") return true;
  const msg = String((err as any).message || err);
  return NETWORK_MESSAGE.test(msg);
}

/** Answers that mean the server could not be reached right now, so trying again is safe */
export function isTemporaryStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface NetOptions {
  /** Give up on one try after this long */
  timeoutMs?: number;
  /** Extra tries after the first one */
  retries?: number;
}

/**
 * fetch with a time limit, and a few more tries when the request never got an
 * answer or the server was away (502/503/504).
 *
 * Only reading (GET) is tried again after a dropped connection, because a
 * POST may have reached the server even though the answer was lost. A POST is
 * tried again only on 502/503, which Fly sends when the request never reached
 * Deve at all.
 */
export async function netFetch(url: string, init: RequestInit = {}, opts: NetOptions = {}): Promise<Response> {
  const method = (init.method || "GET").toUpperCase();
  const reading = method === "GET" || method === "HEAD";
  const timeoutMs = opts.timeoutMs ?? (reading ? 15_000 : 25_000);
  const retries = opts.retries ?? (reading ? 3 : 2);
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(Math.min(8_000, 700 * 2 ** (attempt - 1)) + Math.random() * 300);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    // Respect a caller's own signal (TanStack Query cancels queries this way)
    const outer = init.signal;
    const onOuterAbort = () => ctrl.abort();
    if (outer) {
      if (outer.aborted) ctrl.abort();
      else outer.addEventListener("abort", onOuterAbort, { once: true });
    }
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      const canRetry = reading ? isTemporaryStatus(res.status) : res.status === 502 || res.status === 503;
      if (canRetry && attempt < retries) {
        lastError = new Error(`${res.status}`);
        continue;
      }
      return res;
    } catch (e) {
      if (outer?.aborted) throw e; // the caller cancelled: don't try again
      lastError = e;
      if (!reading || attempt >= retries) break;
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onOuterAbort);
    }
  }
  throw isNetworkError(lastError) || lastError instanceof TypeError ? new NetworkError() : lastError;
}
