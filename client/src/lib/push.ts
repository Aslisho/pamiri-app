import { apiRequest } from "@/lib/queryClient";
import { tr } from "@/lib/translations";

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** iPhone/iPad only allow notifications for apps added to the Home Screen */
export function needsHomeScreenInstall(): boolean {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true;
  return ios && !standalone;
}

/** The service worker is registered by vite-plugin-pwa; wait for it */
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
      ? tr("На iPhone добавьте Deve на экран «Домой» (Поделиться → На экран «Домой») и включите напоминания оттуда.", "On iPhone, add Deve to your Home Screen (Share → Add to Home Screen) and turn reminders on from there.")
      : tr("Этот браузер не поддерживает уведомления.", "This browser doesn't support notifications.");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return tr("Уведомления запрещены в настройках браузера.", "Notifications are blocked in your browser settings.");
  const reg = (await navigator.serviceWorker.getRegistration()) || (await registerServiceWorker());
  if (!reg) return tr("Не удалось включить уведомления.", "Couldn't turn notifications on.");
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
