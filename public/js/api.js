/**
 * Hors ligne : l'enregistrement d'une page (PUT …/blocks) et la modification d'une entrée de base (PATCH : titre, icône, couverture,
 * propriétés) qui échouent faute de réseau sont gardés sur l'appareil (dernière version par page) et renvoyés tout seul au retour de
 * la connexion. La copie locale (cache du service worker) est mise à jour tout de suite pour que l'entrée reste cohérente hors ligne.
 * Les entrées d'une base sont préchargées dès que la base est ouverte en ligne.
 */
const QKEY = 'dw_offline_queue';
const readQ = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '{}'); } catch { return {}; } };
const writeQ = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch {} };
export const pendingCount = () => Object.keys(readQ()).length;
const PATCH_OK = new Set(['title', 'icon', 'cover', 'props', 'views', 'position']); // modifications simples : le reste (déplacement, schéma, archivage) exige le réseau
const PAGE_URL = /^\/api\/pages\/[0-9a-f-]{36}$/i;
let flushing = false;
export async function flushOffline() {
  if (flushing) return 0; flushing = true; let n = 0;
  try {
    const q = readQ();
    for (const [key, body] of Object.entries(q)) {
      const patch = key.startsWith('PATCH '), url = patch ? key.slice(6) : key;
      try { await call(patch ? 'PATCH' : 'PUT', url, body, { noQueue: true }); delete q[key]; n++; writeQ(q); }
      catch (e) { if (e.status === 0) break; delete q[key]; writeQ(q); } // refusée (page supprimée, droits…) : on ne bloque pas la file
    }
  } finally { flushing = false; }
  if (n) window.dispatchEvent(new CustomEvent('dw-synced', { detail: { n } }));
  return n;
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => flushOffline());
  window.addEventListener('online', () => window.dispatchEvent(new CustomEvent('dw-net')));
  window.addEventListener('offline', () => window.dispatchEvent(new CustomEvent('dw-net')));
  setInterval(() => { if (pendingCount()) flushOffline(); }, 20000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
export async function clearOffline() { writeQ({}); try { (await navigator.serviceWorker?.ready)?.active?.postMessage('clear'); } catch {} }

async function call(method, url, body, opts = {}) {
  const raw = body instanceof Blob || body instanceof ArrayBuffer;
  let res;
  try { res = await fetch(url, {
    method,
    credentials: 'same-origin',
    keepalive: opts.keepalive,
    headers: { 'X-DW': '1', ...(body && !raw ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
    body: body == null ? undefined : raw ? body : JSON.stringify(body),
  }); } catch {
    if (method === 'PUT' && /^\/api\/pages\/[0-9a-f-]{36}\/blocks$/i.test(url) && !opts.noQueue) {
      const q = readQ(); q[url] = body; writeQ(q); window.dispatchEvent(new CustomEvent('dw-queued'));
      return { ok: true, queued: true };
    }
    if (method === 'PATCH' && PAGE_URL.test(url) && !opts.noQueue && body && typeof body === 'object' && Object.keys(body).every((k) => PATCH_OK.has(k))) {
      const q = readQ(), key = `PATCH ${url}`; q[key] = { ...(q[key] || {}), ...body }; writeQ(q);
      await patchCached(url, body); window.dispatchEvent(new CustomEvent('dw-queued'));
      return { ok: true, queued: true };
    }
    const e = new Error('Liaison perdue (squawk 7600) : vérifiez votre connexion.'); e.status = 0; throw e;
  }
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (method === 'GET' && res.ok && data?.page?.kind === 'database' && Array.isArray(data.children) && !url.includes('token=')) prefetchRows(data.page.id, data.children);
  if (!res.ok) {
    const err = new Error(data?.error || `Erreur ${res.status}`);
    err.status = res.status; err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  get: (u) => call('GET', u),
  post: (u, b, o) => call('POST', u, b ?? {}, o),
  put: (u, b, o) => call('PUT', u, b, o),
  patch: (u, b) => call('PATCH', u, b),
  del: (u) => call('DELETE', u),
  async upload(file) {
    return call('POST', '/api/files', file, { headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) } });
  },
  async importZip(file) {
    return call('POST', '/api/import/zip', file, { headers: { 'Content-Type': 'application/zip' } });
  },
};

/** Met à jour la copie locale d'une page (et sa ligne dans sa base, et l'arbre) après une modification faite hors ligne. */
async function patchCached(url, body) {
  try {
    const cache = await caches.open('dw-data-v2'), id = url.split('/').pop(), fields = ['title', 'icon', 'cover'];
    const edit = async (u, fn) => { for (const req of await cache.keys(u, { ignoreSearch: true })) { const r = await cache.match(req); if (!r) continue; try { const j = await r.json(); fn(j); await cache.put(req, new Response(JSON.stringify(j), { headers: { 'Content-Type': 'application/json' } })); } catch {} } };
    const apply = (o) => { for (const k of fields) if (k in body) o[k] = body[k]; if (body.props) o.props = { ...(o.props || {}), ...body.props }; };
    let parent = null;
    await edit(url, (j) => { if (j.page) { apply(j.page); parent = j.page.parent_id; } });
    if (parent) await edit(`/api/pages/${parent}`, (j) => { const c = (j.children || []).find((x) => x.id === id); if (c) apply(c); });
    await edit('/api/pages/tree', (j) => { for (const l of [j.pages, j.shared]) { const t = (l || []).find((x) => x.id === id); if (t) for (const k of fields) if (k in body) t[k] = body[k]; } });
  } catch { /* copie locale non mise à jour : la modification reste dans la file */ }
}

/** Charge en arrière-plan chaque entrée d'une base pour qu'elle reste lisible hors ligne (le service worker garde les réponses). */
const warmed = new Map();
async function prefetchRows(dbId, children) {
  if (typeof navigator === 'undefined' || !navigator.onLine || (warmed.get(dbId) || 0) > Date.now() - 5 * 60000) return;
  warmed.set(dbId, Date.now());
  const ids = children.filter((c) => c.kind === 'page' && !c.locked).slice(0, 300).map((c) => c.id);
  let i = 0;
  const worker = async () => { while (i < ids.length) { const id = ids[i++]; try { const r = await fetch(`/api/pages/${id}`, { credentials: 'same-origin', headers: { 'X-DW': '1' } }); if (!r.ok) await r.text(); else await r.arrayBuffer(); } catch { return; } } };
  await Promise.all([worker(), worker(), worker()]);
}
/** Précharge aussi les pages récentes et les favoris (appelé une fois l'arbre chargé). */
export async function warmPages(ids) {
  if (!navigator.onLine) return;
  for (const id of [...new Set(ids)].slice(0, 30)) { try { const r = await fetch(`/api/pages/${id}`, { credentials: 'same-origin', headers: { 'X-DW': '1' } }); await r.arrayBuffer(); } catch { return; } }
}
