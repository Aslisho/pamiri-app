// "Install Deve" support: puts the web app on the phone's home screen like a normal app.
// Android Chrome/Edge/Samsung: one tap through the browser's own install prompt.
// iPhone/iPad: the browser can't do it for us, so we show two picture steps.
// Instagram/Facebook/TikTok in-app browsers can't install at all: we help people open a real browser.

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

let deferredPrompt: InstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    // Keep the browser's mini-bar away; our own button shows the prompt when tapped
    e.preventDefault();
    deferredPrompt = e as InstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    installedNow = true;
    notify();
  });
}

export function onInstallChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export type InstallWay =
  | "installed" // already opened from the home screen
  | "prompt" // Android: one tap, the browser installs it
  | "ios" // iPhone/iPad Safari (or Chrome on iOS): Share → Add to Home Screen
  | "inapp-android" // Instagram etc. on Android: open in Chrome first
  | "inapp-ios" // Instagram etc. on iPhone: open in Safari first
  | "android-menu" // Android browser without a prompt: browser menu → Install
  | "desktop"; // computer: nothing to suggest

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    installedNow ||
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: fullscreen)").matches ||
    (navigator as any).standalone === true
  );
}

export function detectInstallWay(ua: string = navigator.userAgent): InstallWay {
  if (isStandalone()) return "installed";
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  const inApp = /Instagram|FBAN|FBAV|FB_IAB|musical_ly|BytedanceWebview|Line\/|; wv\)/i.test(ua);
  if (ios) return inApp ? "inapp-ios" : "ios";
  if (android) {
    if (inApp) return "inapp-android";
    return deferredPrompt ? "prompt" : "android-menu";
  }
  return deferredPrompt ? "prompt" : "desktop";
}

/** Shows the browser's install window. Returns true if the person said yes. */
export async function promptInstall(): Promise<boolean> {
  const p = deferredPrompt;
  if (!p) return false;
  deferredPrompt = null; // a prompt can only be used once
  await p.prompt();
  const { outcome } = await p.userChoice;
  notify();
  return outcome === "accepted";
}

/** Android only: asks the in-app browser to open this page in Chrome */
export function openInChromeUrl(): string {
  const { host, pathname, hash } = window.location;
  return `intent://${host}${pathname}${hash}#Intent;scheme=https;package=com.android.chrome;end`;
}

const HIDE_KEY = "deve-install-hidden-until";

export function installCardHidden(): boolean {
  try {
    return Number(localStorage.getItem(HIDE_KEY) || 0) > Date.now();
  } catch {
    return false;
  }
}

/** ✕: hide the «Учить» bar for two weeks (Profile still has the button) */
export function hideInstallCard(days = 14) {
  try {
    localStorage.setItem(HIDE_KEY, String(Date.now() + days * 864e5));
  } catch { /* private mode */ }
}
