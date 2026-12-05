// Deve service worker: shows the daily reminder.
// Reminders arrive without a payload; the text comes from the server.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let msg = { title: "Deve", body: "Время для урока шугнанского!" };
    try {
      const res = await fetch("/api/push/message", { credentials: "include" });
      if (res.ok) msg = await res.json();
    } catch (_) { /* offline: use the default text */ }
    await self.registration.showNotification(msg.title, {
      body: msg.body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: "deve-daily",
      renotify: true,
      data: { url: "/#/learn" },
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if ("focus" in w) { w.navigate(url).catch(() => {}); return w.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});
