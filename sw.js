// Service worker di CdS Tascabile.
// IMPORTANTE: a ogni rilascio cambia V, così i telefoni scaricano la nuova versione e mostrano il banner "Aggiorna".
const V = 'cds-v29';
const SHELL = ['./', 'index.html', 'styles.css?v=29', 'app.js?v=29', 'servizio.js?v=29', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'fonts/titillium-web-latin-400-normal.woff2', 'fonts/titillium-web-latin-600-normal.woff2', 'fonts/titillium-web-latin-700-normal.woff2', 'lib/pdfjs/pdf.min.mjs', 'lib/pdfjs/pdf.worker.min.mjs'];
const DATI = ['data/prontuario.json', 'data/sinonimi.json', 'data/procedure.json', 'data/frasi.json', 'data/config.json', 'data/altre-norme.json', 'data/cds.json', 'data/auto.json', 'data/ordinanze.json', 'data/ordinanze-sintesi.json', 'data/ordinanze-geo.json', 'data/regole-marsala.json', 'data/regole-geo.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => Promise.all([...SHELL, ...DATI].map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => { })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== 'cds-condivisi').map(k => caches.delete(k)))).then(() => self.clients.claim()));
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
// "Condividi" da WhatsApp (Android): i file restano sul telefono, in una cache locale, finché l'app non li importa.
async function riceviCondivisi(req) {
  try {
    const fd = await req.formData();
    const c = await caches.open('cds-condivisi');
    let i = 0;
    for (const f of fd.getAll('file')) {
      if (!f || !f.size) continue;
      await c.put(new Request('condiviso-' + Date.now() + '-' + (i++)), new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-Nome': encodeURIComponent(f.name || 'foglio') } }));
    }
  } catch (_) { }
  return Response.redirect('./#/servizio?condiviso=1', 303);
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method === 'POST' && u.pathname.endsWith('/condividi')) { e.respondWith(riceviCondivisi(e.request)); return; }
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(u.pathname.includes('/data/') ? networkFirst(e.request) : staleWhileRevalidate(e.request));
});
