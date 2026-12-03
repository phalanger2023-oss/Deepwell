/**
 * Hors ligne : l'enregistrement d'une page (PUT …/blocks) qui échoue faute de réseau est gardé sur l'appareil (dernière version par page)
 * et renvoyé tout seul au retour de la connexion.
 */
const QKEY = 'dw_offline_queue';
const readQ = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '{}'); } catch { return {}; } };
const writeQ = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch {} };
export const pendingCount = () => Object.keys(readQ()).length;
let flushing = false;
export async function flushOffline() {
  if (flushing) return 0; flushing = true; let n = 0;
  try {
    const q = readQ();
    for (const [url, body] of Object.entries(q)) {
      try { await call('PUT', url, body, { noQueue: true }); delete q[url]; n++; writeQ(q); }
      catch (e) { if (e.status === 0) break; delete q[url]; writeQ(q); } // refusée (page supprimée, droits…) : on ne bloque pas la file
    }
  } finally { flushing = false; }
  if (n) window.dispatchEvent(new CustomEvent('dw-synced', { detail: { n } }));
  return n;
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => flushOffline());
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
    const e = new Error('Liaison perdue (squawk 7600) : vérifiez votre connexion.'); e.status = 0; throw e;
  }
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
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
