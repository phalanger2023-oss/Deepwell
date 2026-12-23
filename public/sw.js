/* Mode hors ligne : toute l'application (scripts, styles, bibliothèques) + les pages lues, gardées sur l'appareil.
   Réseau d'abord ; si le réseau est absent ou trop lent (5 s) et qu'une copie existe, on l'utilise. */
const SHELL = 'dw-shell-v2', DATA = 'dw-data-v2', SLOW = 5000;
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    let files = ['/', '/style.css', '/js/app.js'];
    try { const r = await fetch('/offline-manifest.json', { cache: 'no-cache' }); if (r.ok) files = (await r.json()).files || files; } catch { /* hors ligne à l'installation : le minimum */ }
    await Promise.all(files.map((u) => fetch(u, { cache: 'reload' }).then((r) => r.ok && c.put(u, r)).catch(() => {})));
  })());
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== SHELL && k !== DATA && /^dw-(shell|data)-/.test(k)) await caches.delete(k); // anciennes versions
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => { if (e.data === 'clear') e.waitUntil(Promise.all([caches.delete(SHELL), caches.delete(DATA)])); });
/** Ce qui est gardé : pages et lignes de bases, arbre, favoris, modèles, commentaires, réglages, compte, utilisateurs, scolaire. Jamais les codes de verrouillage ni l'administration. */
const CACHED_API = /^\/api\/(pages\/(tree|favorites)|pages\/[0-9a-f-]{36}(\/(templates|comments|excerpts))?|pages|settings|auth\/me|users|school)(\?|$)/i;
const fromCache = async (req, api) => (await caches.match(req)) || (!api && req.mode === 'navigate' ? await caches.match('/') : null);
self.addEventListener('fetch', (e) => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin) return;
  const api = u.pathname.startsWith('/api/');
  if (api && !CACHED_API.test(u.pathname + u.search)) return;
  const bucket = api ? DATA : SHELL;
  e.respondWith((async () => {
    const net = fetch(req).then(async (res) => { if (res.ok) { const c = await caches.open(bucket); c.put(req, res.clone()); } return res; });
    try {
      const hit = await caches.match(req);
      if (!hit) return await net; // rien en réserve : on attend le réseau
      net.catch(() => {}); // réponse tardive ignorée sans bruit
      return await Promise.race([net, new Promise((_, rej) => setTimeout(rej, SLOW))]); // réseau lent : la copie
    } catch {
      const hit = await fromCache(req, api);
      if (hit) return hit;
      return new Response(api ? JSON.stringify({ error: 'Hors ligne' }) : 'Hors ligne', { status: 503, headers: { 'Content-Type': api ? 'application/json' : 'text/plain' } });
    }
  })());
});

/* Notifications push (absences, etc.) : le serveur envoie { title, body, tag, url } ; un clic ouvre (ou ramène) DeepWell sur l'adresse indiquée. */
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'DeepWell', { body: d.body || '', tag: d.tag, renotify: !!d.tag, icon: '/app-icon-192.png', badge: '/app-badge-96.png', data: { url: d.url || '/' }, requireInteraction: false }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) if (new URL(c.url).origin === self.location.origin) { await c.focus(); c.postMessage({ type: 'open', url }); return; }
    await self.clients.openWindow(url);
  })());
});
