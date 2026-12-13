import { Suspense, useState, useEffect, type ComponentType } from "react";
import { lazyPage } from "@/lib/lazyPage";
import { Switch, Route, Router, Redirect } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UserProvider, useUser } from "@/contexts/UserContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { UpdateBanner } from "@/components/UpdateBanner";
import { TopBar } from "@/components/TopBar";
import { BottomNav } from "@/components/BottomNav";
import { Onboarding, hasCompletedOnboarding } from "@/components/Onboarding";
import { NightSky } from "@/components/NightSky";
import { AboutYouDialog, useAbout } from "@/components/AboutYouDialog";
import NotFound from "@/pages/not-found";
import LoginPage from "@/pages/login";
import ResetPasswordPage from "@/pages/reset-password";
import { tr } from "@/lib/translations";

// lazyPage, not React.lazy: after a new release it reloads instead of crashing
const LandingPage = lazyPage(() => import("@/pages/landing"));
const LearnPage = lazyPage(() => import("@/pages/learn"));
const AddPage = lazyPage(() => import("@/pages/add"));
const DictionaryPage = lazyPage(() => import("@/pages/dictionary"));
const WordPage = lazyPage(() => import("@/pages/word"));
const SettingsPage = lazyPage(() => import("@/pages/settings"));
const RanksPage = lazyPage(() => import("@/pages/ranks"));
const ProfilePage = lazyPage(() => import("@/pages/profile"));
const ModPage = lazyPage(() => import("@/pages/mod"));
const WordsPage = lazyPage(() => import("@/pages/words"));
const GamesPage = lazyPage(() => import("@/pages/games"));
const BalloonsPage = lazyPage(() => import("@/pages/balloons"));
const ChallengePage = lazyPage(() => import("@/pages/challenge"));
const SnakePage = lazyPage(() => import("@/pages/snake"));
const WhatsNewPage = lazyPage(() => import("@/pages/whats-new"));
const GamesLockedPage = lazyPage(() => import("@/pages/games-locked"));

function PageFallback() {
  return (
    <div className="pt-16 pb-20 px-4 max-w-lg mx-auto">
      <div className="pt-4 text-sm text-muted-foreground">{tr("Загрузка…", "Loading…")}</div>
    </div>
  );
}

function lazyWrap(C: ComponentType) {
  return function LazyWrapped() {
    return (
      <Suspense fallback={<PageFallback />}>
        <C />
      </Suspense>
    );
  };
}

// Wrap once: wrapping inside render would remount pages on every re-render
const Landing = lazyWrap(LandingPage);
const Learn = lazyWrap(LearnPage);
const Add = lazyWrap(AddPage);
const Dictionary = lazyWrap(DictionaryPage);
const WordView = lazyWrap(WordPage);
const Settings = lazyWrap(SettingsPage);
const Ranks = lazyWrap(RanksPage);
const Profile = lazyWrap(ProfilePage);
const Mod = lazyWrap(ModPage);
const Words = lazyWrap(WordsPage);
const Games = lazyWrap(GamesPage);
const Balloons = lazyWrap(BalloonsPage);
const Challenge = lazyWrap(ChallengePage);
const Snake = lazyWrap(SnakePage);
const WhatsNew = lazyWrap(WhatsNewPage);
const GamesLocked = lazyWrap(GamesLockedPage);

function AppRouter() {
  const { isLoggedIn, isLoading } = useUser();
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [aboutClosed, setAboutClosed] = useState(false);
  const { data: about } = useAbout(isLoggedIn);

  useEffect(() => {
    if (isLoggedIn && !hasCompletedOnboarding()) {
      setShowOnboarding(true);
    }
  }, [isLoggedIn]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center" aria-label={tr("Загрузка", "Loading")}>
        <div className="w-10 h-10 border-[5px] border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <Switch>
        <Route path="/" component={Landing} />
        <Route path="/login">{() => <LoginPage />}</Route>
        <Route path="/signup">{() => <LoginPage startMode="register" />}</Route>
        <Route path="/reset/:token" component={ResetPasswordPage} />
        <Route path="/dictionary" component={Dictionary} />
        <Route path="/word/:id" component={WordView} />
        {/* Games open only after sign-up */}
        <Route path="/games" component={GamesLocked} />
        <Route path="/balloons" component={GamesLocked} />
        <Route path="/challenge" component={GamesLocked} />
        <Route path="/snake" component={GamesLocked} />
        <Route path="/new" component={WhatsNew} />
        <Route><Redirect to="/" /></Route>
      </Switch>
    );
  }

  return (
    <>
      <TopBar />
      <Switch>
        <Route path="/"><Redirect to="/learn" /></Route>
        <Route path="/home"><Redirect to="/learn" /></Route>
        <Route path="/learn" component={Learn} />
        <Route path="/add" component={Add} />
        <Route path="/words" component={Words} />
        <Route path="/dictionary" component={Dictionary} />
        <Route path="/word/:id" component={WordView} />
        <Route path="/ranks" component={Ranks} />
        <Route path="/profile" component={Profile} />
        <Route path="/settings" component={Settings} />
        <Route path="/mod" component={Mod} />
        <Route path="/games" component={Games} />
        <Route path="/balloons" component={Balloons} />
        <Route path="/challenge" component={Challenge} />
        <Route path="/snake" component={Snake} />
        <Route path="/new" component={WhatsNew} />
        <Route component={NotFound} />
      </Switch>
      <BottomNav />
      {showOnboarding && <Onboarding onDone={() => setShowOnboarding(false)} />}
      {!showOnboarding && about && !about.answered && !aboutClosed && (
        <AboutYouDialog initial={about} onDone={() => setAboutClosed(true)} />
      )}
    </>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <UserProvider>
          <LanguageProvider>
            <TooltipProvider>
              <NightSky />
              <Toaster />
              <UpdateBanner />
              <Router hook={useHashLocation}>
                <AppRouter />
              </Router>
            </TooltipProvider>
          </LanguageProvider>
        </UserProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
