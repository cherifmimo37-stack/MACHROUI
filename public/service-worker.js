"use strict";
self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) {}
  const title = String(data.title || "مشروعي").slice(0, 80);
  const options = {
    body: String(data.body || "لديك تحديث جديد في حسابك").slice(0, 220),
    icon: "/favicon.svg",
    badge: "/favicon.svg",
    dir: "rtl",
    lang: "ar",
    tag: String(data.tag || "machroui-update").slice(0, 100),
    renotify: true,
    requireInteraction: true,
    silent: data.soundEnabled === false,
    vibrate: data.vibrationEnabled === false ? [] : [250, 120, 250],
    data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/login.html" }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = event.notification.data && event.notification.data.url || "/login.html";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type:"window", includeUncontrolled:true });
    for (const client of windows) {
      if ("focus" in client) {
        await client.navigate(target);
        return client.focus();
      }
    }
    if (self.clients.openWindow) return self.clients.openWindow(target);
  })());
});

self.addEventListener("pushsubscriptionchange", event => {
  // Browsers may rotate subscriptions. The next dashboard visit safely re-registers it.
  event.waitUntil(Promise.resolve());
});
