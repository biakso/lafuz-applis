// Toujours la version en ligne ; la copie gardée ne sert que sans réseau.
const COPIE = "lafuz-1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(clients.claim()));
// Notifications envoyées par lafuz-notifs (Cloudflare).
self.addEventListener("push", e => {
  const n = e.data?.json() || {}, appli = n.appli === "ftb" ? "ftb" : "nhl", ici = new URL(appli + "/", registration.scope).href;
  e.waitUntil(registration.showNotification(n.titre || "LAFUZ", { body: n.corps || "", tag: appli + n.tag, icon: ici + "icone3-192.png", lang: "fr", data: ici }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window" }).then(l => { const f = l.find(c => c.url.startsWith(e.notification.data)); return f ? f.focus() : clients.openWindow(e.notification.data); }));
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(COPIE).then(k => k.put(u.pathname, c))); } return r; })
    .catch(async () => await caches.match(u.pathname) || Response.error()));
});
