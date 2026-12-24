const CACHE_NAME = "birthdays-shell-v3";
const APP_SHELL = ["/", "/manifest.webmanifest"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || event.request.url.includes("/api/")) return;
  event.respondWith(
    fetch(event.request)
      .then(response => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request).then(response => response || caches.match("/")))
  );
});

// ── Push: звонок и новые сообщения ─────────────────────────────────────────────
// iPhone и Chrome требуют показывать уведомление на каждый push, поэтому показываем всегда.
// Текст сообщений в push не передаётся: только «кто» и «что произошло».
self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (error) { data = {}; }
  const isCall = data.type === "call";
  const options = {
    body: data.body || "",
    icon: "/icons/cake-192.png",
    badge: "/icons/cake-192.png",
    tag: isCall ? "call-" + (data.callId || "now") : "chat-message",
    renotify: true,
    requireInteraction: isCall,
    vibrate: isCall ? [400, 200, 400, 200, 400, 200, 400] : [160],
    data: { url: "/?view=chat" },
  };
  event.waitUntil(self.registration.showNotification(data.title || "Дні народження", options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/?view=chat", self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) {
        await client.focus();
        if ("navigate" in client && !client.url.includes("view=chat")) {
          try { await client.navigate(target); } catch (error) { /* оставляем текущую страницу */ }
        }
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
