import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from "react";
import type { User } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { netFetch, isTemporaryStatus } from "@/lib/net";

interface UserContextType {
  user: User | null;
  setUser: (user: User | null) => void;
  isLoggedIn: boolean;
  isLoading: boolean;
  /** Could not ask the server who is signed in yet (no connection); still trying */
  connectionLost: boolean;
  retryConnection: () => void;
  logout: () => Promise<void>;
}

const UserContext = createContext<UserContextType>({
  user: null,
  setUser: () => {},
  isLoggedIn: false,
  isLoading: true,
  connectionLost: false,
  retryConnection: () => {},
  logout: async () => {},
});

export function UserProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const setUser = useCallback((u: User | null) => {
    setUserState(u);
  }, []);

  const [connectionLost, setConnectionLost] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retryConnection = useCallback(() => setAttempt((n) => n + 1), []);

  // Restore session on app load. Only a 401 means "not signed in". A lost
  // connection or a server that is away (during a deploy) used to look the
  // same, so a signed-in person saw the sign-up page and some signed up again.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    netFetch("/api/auth/me", { credentials: "include" })
      .then(async (res) => {
        if (cancelled) return;
        if (res.ok) {
          setUserState(await res.json());
        } else if (isTemporaryStatus(res.status)) {
          throw new Error(String(res.status)); // the server is away: wait for it
        }
        setConnectionLost(false);
        setIsLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        // Keep waiting and try again: every few seconds, and at once when the
        // phone says it is back online
        setConnectionLost(true);
        timer = setTimeout(() => setAttempt((n) => n + 1), Math.min(15_000, 3_000 * (attempt + 1)));
      });
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [attempt]);

  useEffect(() => {
    if (!connectionLost) return;
    const onOnline = () => setAttempt((n) => n + 1);
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [connectionLost]);

  const logout = useCallback(async () => {
    try {
      await apiRequest("POST", "/api/auth/logout");
    } catch {
      // Ignore errors on logout
    }
    setUserState(null);
    queryClient.clear();
  }, []);

  return (
    <UserContext.Provider value={{ user, setUser, isLoggedIn: !!user, isLoading, connectionLost, retryConnection, logout }}>
      {children}
    </UserContext.Provider>
  );
}

export function useUser() {
  return useContext(UserContext);
}
