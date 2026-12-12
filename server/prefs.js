/**
 * Préférences d'affichage rattachées au COMPTE (thème, taille du texte, barre latérale, dates…) : elles suivent l'utilisateur
 * d'un appareil à l'autre. Le navigateur garde une copie locale (affichage immédiat) ; le serveur fait foi après connexion.
 */
import express from 'express';
import { db, now } from './db.js';
import { requireAuth } from './auth.js';

db.exec('CREATE TABLE IF NOT EXISTS user_prefs(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL, updated_at INTEGER NOT NULL)');

export const prefsRouter = express.Router();
const KEY_OK = /^dw_[a-z0-9_]{1,60}$/;
const DEVICE_ONLY = new Set(['dw_seen_version', 'dw_phone', 'dw_remember']); // propres à l'appareil : jamais synchronisés

export function cleanPrefs(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!KEY_OK.test(k) || DEVICE_ONLY.has(k) || typeof v !== 'string' || v.length > 20_000) continue;
    try { JSON.parse(v); } catch { continue; }
    out[k] = v;
  }
  return out;
}

prefsRouter.get('/', requireAuth, (req, res) => {
  const row = db.prepare('SELECT data,updated_at FROM user_prefs WHERE user_id=?').get(req.user.id);
  res.json({ data: row ? JSON.parse(row.data) : null, updated_at: row?.updated_at || 0 });
});

prefsRouter.put('/', requireAuth, (req, res) => {
  const data = cleanPrefs(req.body?.data), json = JSON.stringify(data);
  if (json.length > 100_000) return res.status(413).json({ error: 'Préférences trop volumineuses' });
  db.prepare('INSERT INTO user_prefs(user_id,data,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at').run(req.user.id, json, now());
  res.json({ ok: true, keys: Object.keys(data).length });
});
