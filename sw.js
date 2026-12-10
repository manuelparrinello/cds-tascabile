// Service worker: app shell in cache, dati aggiornati in background (stale-while-revalidate)
const V = 'cds-v10';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'data/cds.json', 'data/prontuario.json', 'data/sinonimi.json', 'data/ordinanze.json', 'data/auto.json', 'data/altre-norme.json', 'data/procedure.json'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(V).then(async c => {
    const key = u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname;
    const cached = await c.match(e.request, { ignoreSearch: true }) || await c.match(key);
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => cached);
    return cached || net;
  }));
});
