/**
 * « Aide-Mémoire Parfaitement Légal » (AMPL) : petites notes de texte par compte, communes à DeepWell et à PDM.
 * DeepWell est la référence : le terminal caché de DeepWell lit/écrit ici (session), celui de PDM passe par la clé d'intégration
 * (serveur à serveur, le même secret que pour déposer des documents). Aucune entrée dans les menus : on n'y accède que par le raccourci.
 */
import crypto from 'node:crypto';
import express from 'express';
import { db } from './db.js';
import { requireAuth } from './auth.js';
import { pdmConfig } from './pdm.js';

db.exec(`CREATE TABLE IF NOT EXISTS copions(user_id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL)`);
const MAX_ITEMS = 100, MAX_TEXT = 20000;

/** Liste propre : { id, name, text } bornés, texte brut. */
export function cleanCopions(items) {
  const out = [], seen = new Set();
  for (const x of Array.isArray(items) ? items : []) {
    const text = typeof x?.text === 'string' ? x.text.slice(0, MAX_TEXT) : '';
    let id = typeof x?.id === 'string' && /^[\w-]{1,40}$/.test(x.id) ? x.id : crypto.randomUUID().slice(0, 8);
    if (seen.has(id)) id = crypto.randomUUID().slice(0, 8); seen.add(id);
    // emplacement libre (numéros choisis sans restriction) : on garde la place pour que les numéros ne bougent pas
    if (!text.trim()) out.push({ id, name: '', text: '', empty: true });
    else out.push({ id, name: (typeof x?.name === 'string' ? x.name : '').trim().slice(0, 60) || `copion ${out.length + 1}`, text });
    if (out.length >= MAX_ITEMS) break;
  }
  while (out.length && out[out.length - 1].empty) out.pop();
  return out;
}
export const readCopions = (uid) => { const r = db.prepare('SELECT data FROM copions WHERE user_id=?').get(uid); try { return cleanCopions(JSON.parse(r?.data || '[]')); } catch { return []; } };
export const writeCopions = (uid, items) => {
  const clean = cleanCopions(items);
  db.prepare('INSERT INTO copions(user_id,data,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at').run(uid, JSON.stringify(clean), Date.now());
  return clean;
};

export const copionRouter = express.Router();
copionRouter.get('/', requireAuth, (req, res) => res.json({ items: readCopions(req.user.id) }));
copionRouter.put('/', requireAuth, (req, res) => res.json({ items: writeCopions(req.user.id, req.body?.items) }));

/** Côté PDM (serveur à serveur) : même contenu, authentifié par la clé d'intégration ; le compte est donné par user_id. */
export const copionIntegration = express.Router();
copionIntegration.use((req, res, next) => {
  const cfg = pdmConfig(), got = Buffer.from(String(req.get('X-PDM-Key') || '')), want = Buffer.from(cfg?.key || '');
  if (!cfg || got.length !== want.length || !crypto.timingSafeEqual(got, want)) return res.status(401).json({ error: 'Clé refusée' });
  const uid = String(req.query.user_id || req.body?.user_id || '');
  if (!/^[\w-]{1,80}$/.test(uid) || !db.prepare('SELECT 1 FROM users WHERE id=?').get(uid)) return res.status(404).json({ error: 'Compte inconnu' });
  req.uid = uid; next();
});
copionIntegration.get('/', (req, res) => res.json({ items: readCopions(req.uid) }));
copionIntegration.put('/', (req, res) => res.json({ items: writeCopions(req.uid, req.body?.items) }));
