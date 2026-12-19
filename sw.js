// WeBook service worker: rende l'app installabile e la apre anche con rete scarsa.
// Le prenotazioni (api/) NON vengono mai prese dalla cache: sono sempre quelle vere.
const CACHE = 'webook-v5';
const SHELL = ['./', 'index.html', 'assets/style.css', 'assets/app.js', 'config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'favicon.svg', 'favicon.ico'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/') || url.search.includes('action=')) return;
  // prima la rete (così gli aggiornamenti arrivano subito), se manca la rete usa la copia salvata
  e.respondWith(fetch(e.request).then((r) => {
    const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))));
});
