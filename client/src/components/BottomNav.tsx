import { Link, useLocation } from "wouter";
import { Mountain, BookOpenText, Plus, UserRound } from "lucide-react";
import { useUser } from "@/contexts/UserContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { TranslationKey } from "@/lib/translations";

// Four tabs (owner, 13 Dec 2026: "minimal, clean and calm"). Games are the
// Play row in Learn, the leaderboard and settings live in Profile.
const tabs: { path: string; icon: typeof Mountain; labelKey: TranslationKey; center?: boolean }[] = [
  { path: "/learn", icon: Mountain, labelKey: "nav.learn" },
  { path: "/dictionary", icon: BookOpenText, labelKey: "nav.dictionary" },
  { path: "/words", icon: Plus, labelKey: "nav.contribute", center: true },
  { path: "/profile", icon: UserRound, labelKey: "nav.profile" },
];

/** Pages reached from a tab keep that tab lit */
const ACTIVE_ALSO: Record<string, string[]> = {
  "/learn": ["/games", "/balloons", "/challenge", "/snake"],
  "/dictionary": ["/word"],
  "/words": ["/add"],
  "/profile": ["/ranks", "/settings", "/mod"],
};

export function BottomNav() {
  const [location] = useLocation();
  const { user } = useUser();
  const { t } = useLanguage();

  if (!user) return null;

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 bg-card/85 dark:bg-[#100d17]/85 backdrop-blur-xl border-t border-border pb-[env(safe-area-inset-bottom)]"
      data-testid="bottom-nav"
    >
      <div className="grid grid-cols-4 h-16 max-w-lg mx-auto px-0.5">
        {tabs.map((tab) => {
          const isActive = location === tab.path || (ACTIVE_ALSO[tab.path] || []).some((p) => location === p || location.startsWith(p + "/"));
          const Icon = tab.icon;
          return (
            <Link key={tab.path} href={tab.path}>
              <button
                data-testid={`nav-${tab.labelKey}`}
                aria-current={isActive ? "page" : undefined}
                className="w-full h-full flex flex-col items-center justify-center gap-0.5"
              >
                {tab.center ? (
                  <span className="btn-3d btn-apricot w-12 h-10 flex items-center justify-center !rounded-xl" aria-hidden="true">
                    <Icon size={24} strokeWidth={3} />
                  </span>
                ) : (
                  <span
                    className={`w-12 h-9 rounded-xl flex items-center justify-center transition-colors ${
                      isActive ? "bg-primary/15 text-primary shadow-[0_0_18px_rgba(249,115,22,.25)]" : "text-muted-foreground"
                    }`}
                  >
                    <Icon size={23} strokeWidth={isActive ? 2.6 : 2} />
                  </span>
                )}
                <span className={`text-[13px] leading-none max-w-full truncate px-0.5 ${isActive ? "font-extrabold text-foreground" : "font-semibold text-muted-foreground"}`}>
                  {t(tab.labelKey)}
                </span>
              </button>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
