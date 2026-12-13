import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { isEnglish } from "@/lib/translations";
import { netFetch, isNetworkError, isTemporaryStatus } from "@/lib/net";

/** Ask the server for English messages when the screen is in English */
function langHeaders(): Record<string, string> {
  return isEnglish() ? { "X-Deve-Lang": "en" } : {};
}

const API_BASE = "__PORT_5000__".startsWith("__") ? "" : "__PORT_5000__";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const contentType = res.headers.get("content-type") || "";
    // Read the body once: the old code threw inside its own try, caught that,
    // then read the body a second time, so the server's message was lost.
    const text = await res.text().catch(() => "");
    let msg = text || res.statusText;
    if (contentType.includes("application/json")) {
      try {
        const data = JSON.parse(text);
        msg =
          (typeof data?.error === "string" && data.error) ||
          (typeof data?.message === "string" && data.message) ||
          text;
      } catch {
        // not JSON after all: keep the text
      }
    }
    throw new Error(`${res.status}: ${msg}`);
  }
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  const res = await netFetch(`${API_BASE}${url}`, {
    method,
    headers: { ...(data ? { "Content-Type": "application/json" } : {}), ...langHeaders() },
    body: data ? JSON.stringify(data) : undefined,
    credentials: "include",
  });

  await throwIfResNotOk(res);
  return res;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey, signal }) => {
    const res = await netFetch(`${API_BASE}${queryKey.join("/")}`, {
      credentials: "include",
      headers: langHeaders(),
      signal,
    });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

/** Errors worth another try: no answer at all, or the server was away */
function shouldRetry(error: unknown): boolean {
  if (isNetworkError(error)) return true;
  const status = Number(String((error as any)?.message || "").split(":")[0]);
  return isTemporaryStatus(status);
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      // netFetch already tries a few times; after that, try the whole query
      // again only when the connection or the server was the problem
      retry: (failures, error) => failures < 2 && shouldRetry(error),
      retryDelay: (n) => Math.min(10_000, 1_500 * 2 ** n),
      // when the phone is back online, load what failed
      refetchOnReconnect: true,
    },
    mutations: {
      retry: false,
    },
  },
});
