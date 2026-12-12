// Cache hors ligne. Changer VERSION à chaque mise à jour du code pour que l'iPhone la récupère.
const VERSION = "sillon-7";
const IMAGES = "sillon-images";
const FICHIERS = ["./", "index.html", "style.css", "app.js", "data.json", "manifest.webmanifest", "icone-180.png", "icone-192.png", "icone-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FICHIERS))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== IMAGES).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = e.request.url;
  // Pochettes et photos : elles ne changent pas, cache d'abord.
  if (url.includes("/pochettes/") || url.includes("dzcdn.net") || url.includes("mzstatic.com")) {
    e.respondWith(caches.open(IMAGES).then((c) => c.match(e.request).then((r) => r || fetch(e.request).then((rep) => { c.put(e.request, rep.clone()); return rep; }))));
    return;
  }
  // Le reste : réseau d'abord (données fraîches), cache si pas de réseau.
  e.respondWith(
    fetch(e.request).then((r) => { const copie = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copie)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
