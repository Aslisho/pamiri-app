import { Suspense, lazy, useState, useEffect, type ComponentType } from "react";
import { Switch, Route, Router, Redirect } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UserProvider, useUser } from "@/contexts/UserContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { TopBar } from "@/components/TopBar";
import { BottomNav } from "@/components/BottomNav";
import { Onboarding, hasCompletedOnboarding } from "@/components/Onboarding";
import { NightSky } from "@/components/NightSky";
import { AboutYouDialog, useAbout } from "@/components/AboutYouDialog";
import NotFound from "@/pages/not-found";
import LoginPage from "@/pages/login";
import ResetPasswordPage from "@/pages/reset-password";

const LandingPage = lazy(() => import("@/pages/landing"));
const LearnPage = lazy(() => import("@/pages/learn"));
const AddPage = lazy(() => import("@/pages/add"));
const DictionaryPage = lazy(() => import("@/pages/dictionary"));
const RanksPage = lazy(() => import("@/pages/ranks"));
const ProfilePage = lazy(() => import("@/pages/profile"));
const ModPage = lazy(() => import("@/pages/mod"));
const WordsPage = lazy(() => import("@/pages/words"));
const ClimbPage = lazy(() => import("@/pages/climb"));
const FlightPage = lazy(() => import("@/pages/flight"));
const GamesPage = lazy(() => import("@/pages/games"));

function PageFallback() {
  return (
    <div className="pt-16 pb-20 px-4 max-w-lg mx-auto">
      <div className="pt-4 text-sm text-muted-foreground">Загрузка…</div>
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
const Ranks = lazyWrap(RanksPage);
const Profile = lazyWrap(ProfilePage);
const Mod = lazyWrap(ModPage);
const Words = lazyWrap(WordsPage);
const Climb = lazyWrap(ClimbPage);
const Flight = lazyWrap(FlightPage);
const Games = lazyWrap(GamesPage);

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
      <div className="min-h-screen flex items-center justify-center" aria-label="Загрузка">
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
        <Route path="/signup"><Redirect to="/learn" /></Route>
        <Route path="/login"><Redirect to="/learn" /></Route>
        <Route path="/learn" component={Learn} />
        <Route path="/add" component={Add} />
        <Route path="/words" component={Words} />
        <Route path="/climb" component={Climb} />
        <Route path="/climb/:topic" component={Climb} />
        <Route path="/flight" component={Flight} />
        <Route path="/flight/:topic" component={Flight} />
        <Route path="/games" component={Games} />
        <Route path="/games/:topic" component={Games} />
        <Route path="/dictionary" component={Dictionary} />
        <Route path="/ranks" component={Ranks} />
        <Route path="/profile" component={Profile} />
        <Route path="/mod" component={Mod} />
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
