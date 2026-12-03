/* Mode hors ligne : coquille de l'application + dernières pages lues gardées sur l'appareil (réseau d'abord, copie en secours). */
const SHELL = 'dw-shell-v1', DATA = 'dw-data-v1';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/style.css', '/js/app.js']).catch(() => {}))); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => { if (e.data === 'clear') e.waitUntil(Promise.all([caches.delete(SHELL), caches.delete(DATA)])); });
const CACHED_API = /^\/api\/(pages(\/[0-9a-f-]{36})?|settings|auth\/me|school)(\?|$)/i;
self.addEventListener('fetch', (e) => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin) return;
  const api = u.pathname.startsWith('/api/');
  if (api && !CACHED_API.test(u.pathname + u.search)) return;
  const bucket = api ? DATA : SHELL;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) { const c = await caches.open(bucket); c.put(req, res.clone()); }
      return res;
    } catch {
      const hit = await caches.match(req, { ignoreSearch: false }) || (!api && await caches.match('/'));
      if (hit) return hit;
      return new Response(api ? JSON.stringify({ error: 'Hors ligne' }) : 'Hors ligne', { status: api ? 503 : 503, headers: { 'Content-Type': api ? 'application/json' : 'text/plain' } });
    }
  })());
});
