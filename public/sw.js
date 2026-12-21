// Service worker : le site s'ouvre aussi hors connexion, avec les dernières données vues.
// Stratégie « réseau d'abord » : en ligne on a toujours la dernière version, hors ligne la copie.
const CACHE = 'circus-agenda-v1';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'img/icon-192.png', 'img/namur.jpg', 'img/spa.jpg'];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  ev.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) {
        const copy = res.clone();
        // les données sont demandées avec ?t=… (anti-cache) : on les range sous leur adresse sans ce paramètre
        const url = new URL(req.url); url.searchParams.delete('t');
        caches.open(CACHE).then((c) => c.put(url.href, copy));
      }
      return res;
    } catch {
      const url = new URL(req.url); url.searchParams.delete('t');
      return (await caches.match(url.href)) || (await caches.match(req, { ignoreSearch: true })) || Response.error();
    }
  })());
});
