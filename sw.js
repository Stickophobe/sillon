// Cache hors ligne. Changer VERSION à chaque mise à jour du code pour que l'iPhone la récupère.
const VERSION = "sillon-11";
// Changer IMAGES quand des pochettes sont refaites sous le même nom (15/12/2026 : première piste).
const IMAGES = "sillon-images-2";
const FICHIERS = ["./", "index.html", "style.css", "app.js", "actualiser.js", "data.json", "manifest.webmanifest", "icone-180.png", "icone-192.png", "icone-512.png"];
// Sans cache HTTP : GitHub Pages sert tout avec « max-age=600 », et un simple fetch pouvait
// renvoyer l'ancien code pendant dix minutes, voire le remettre dans le cache hors ligne.
const frais = (url) => fetch(new Request(url, { cache: "no-cache", credentials: "same-origin" }));
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(FICHIERS.map((f) => frais(f).then((r) => r.ok && c.put(f, r))))));
  self.skipWaiting();
});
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
  if (!url.startsWith(self.location.origin)) return;
  // Le reste : réseau d'abord (code et données frais), cache si pas de réseau.
  e.respondWith(
    frais(url).then((r) => { const copie = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copie)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
