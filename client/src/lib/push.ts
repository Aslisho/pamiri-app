import { apiRequest } from "@/lib/queryClient";

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** iPhone/iPad only allow notifications for apps added to the Home Screen */
export function needsHomeScreenInstall(): boolean {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true;
  return ios && !standalone;
}

/**
 * Register the service worker (offline use and reminders) once the page has loaded.
 * Some browsers refuse it, such as the Instagram, Facebook or Telegram in-app browsers
 * and private windows: their promise rejects with just "Rejected". The app works
 * without it, so a refusal is ignored instead of reaching the crash alerts.
 */
export function registerOfflineSupport(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const register = () => {
    try {
      navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch((e) => {
        console.warn("[sw] registration refused:", e?.message || e);
      });
    } catch (e: any) {
      console.warn("[sw] registration refused:", e?.message || e);
    }
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}

/** Get the service worker registration, registering it if needed */
export async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register("./sw.js"));
  } catch {
    return null;
  }
}

function keyToBytes(base64url: string): Uint8Array {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Ask permission, subscribe this device and turn reminders on. Returns an error text or null. */
export async function enableReminders(): Promise<string | null> {
  if (!pushSupported()) {
    return needsHomeScreenInstall()
      ? "На iPhone добавьте Deve на экран «Домой» (Поделиться → На экран «Домой») и включите напоминания оттуда."
      : "Этот браузер не поддерживает уведомления.";
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return "Уведомления запрещены в настройках браузера.";
  const reg = (await navigator.serviceWorker.getRegistration()) || (await registerServiceWorker());
  if (!reg) return "Не удалось включить уведомления.";
  await navigator.serviceWorker.ready;
  const { publicKey } = await (await apiRequest("GET", "/api/push/key")).json();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) });
  }
  await apiRequest("POST", "/api/push/subscribe", { subscription: sub.toJSON() });
  return null;
}

export async function disableReminders() {
  await apiRequest("PUT", "/api/learning", { remindersEnabled: false });
  const reg = await navigator.serviceWorker?.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await apiRequest("DELETE", "/api/push/subscribe", { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
}
