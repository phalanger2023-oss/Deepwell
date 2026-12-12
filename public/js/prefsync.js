/**
 * Réglages liés au compte DeepWell : les clés « dw_* » du navigateur (thème, taille du texte, barre latérale, dates…)
 * sont copiées sur le serveur, rattachées au compte, et rechargées à la connexion sur n'importe quel appareil.
 */
import { api } from './api.js';

const DEVICE_ONLY = new Set(['dw_seen_version', 'dw_phone', 'dw_remember']);
const isSynced = (k) => typeof k === 'string' && /^dw_[a-z0-9_]{1,60}$/.test(k) && !DEVICE_ONLY.has(k);
let muted = false, timer = 0, active = false;

const snapshot = () => {
  const out = {};
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (isSynced(k)) out[k] = localStorage.getItem(k); } } catch { /* stockage indisponible */ }
  return out;
};
const push = () => { timer = 0; if (!active) return; api.put('/api/prefs', { data: snapshot() }).catch(() => {}); };
const schedule = () => { if (!active || muted) return; clearTimeout(timer); timer = setTimeout(push, 800); };

let installed = false;
function install() {
  if (installed) return; installed = true;
  const P = Storage.prototype, set = P.setItem, del = P.removeItem;
  P.setItem = function (k, v) { set.call(this, k, v); if (this === localStorage && isSynced(k)) schedule(); };
  P.removeItem = function (k) { del.call(this, k); if (this === localStorage && isSynced(k)) schedule(); };
}

/** À appeler une fois connecté. Renvoie true si des réglages du serveur ont changé ceux de cet appareil. */
export async function syncPrefs() {
  install();
  let r; try { r = await api.get('/api/prefs'); } catch { return false; }
  active = true;
  if (!r || !r.data) { push(); return false; } // premier passage avec ce compte : les réglages de cet appareil deviennent ceux du compte
  muted = true; let changed = false;
  try {
    const local = snapshot();
    for (const [k, v] of Object.entries(r.data)) if (isSynced(k) && local[k] !== v) { localStorage.setItem(k, v); changed = true; }
    for (const k of Object.keys(local)) if (!(k in r.data)) { localStorage.removeItem(k); changed = true; }
  } catch { /* stockage indisponible */ }
  muted = false;
  return changed;
}
export const stopPrefSync = () => { active = false; clearTimeout(timer); };
