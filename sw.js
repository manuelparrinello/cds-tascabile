// Service worker di CdS Tascabile.
// IMPORTANTE: a ogni rilascio cambia V, così i telefoni scaricano la nuova versione e mostrano il banner "Aggiorna".
const V = 'cds-v26';
const SHELL = ['./', 'index.html', 'styles.css?v=26', 'app.js?v=26', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'fonts/titillium-web-latin-400-normal.woff2', 'fonts/titillium-web-latin-600-normal.woff2', 'fonts/titillium-web-latin-700-normal.woff2'];
const DATI = ['data/prontuario.json', 'data/sinonimi.json', 'data/procedure.json', 'data/frasi.json', 'data/config.json', 'data/altre-norme.json', 'data/cds.json', 'data/auto.json', 'data/ordinanze.json', 'data/ordinanze-sintesi.json', 'data/ordinanze-geo.json', 'data/regole-marsala.json', 'data/regole-geo.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => Promise.all([...SHELL, ...DATI].map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => { })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Dati: prima la rete (contenuti sempre aggiornati), con ripiego sulla copia salvata se la rete è lenta o assente.
async function networkFirst(req) {
  const c = await caches.open(V);
  const net = fetch(req, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(req, r.clone()); return r; });
  const timeout = new Promise(res => setTimeout(res, 3500));
  try {
    const r = await Promise.race([net, timeout]);
    if (r) return r;
  } catch (_) { }
  const cached = await c.match(req, { ignoreSearch: true });
  return cached || net;
}
// App: copia salvata subito, aggiornata in background.
async function staleWhileRevalidate(req) {
  const c = await caches.open(V);
  const u = new URL(req.url);
  const cached = await c.match(req, { ignoreSearch: true }) || (u.pathname.endsWith('/') ? await c.match('index.html') : null);
  const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => cached);
  return cached || net;
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(u.pathname.includes('/data/') ? networkFirst(e.request) : staleWhileRevalidate(e.request));
});
