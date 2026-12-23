/**
 * Zones de censure (surlignage noir) : le texte caché est CHIFFRÉ côté serveur (AES-256-GCM) et lié à son créateur.
 *  - la page ne contient que le texte chiffré : l'API, l'historique, la recherche, les exports et les liens publics ne montrent jamais le texte ;
 *  - seul le créateur de la zone peut la déchiffrer (double-clic) : l'identifiant du créateur sert de donnée authentifiée, personne d'autre ne peut se faire passer pour lui ;
 *  - la clé du serveur est dans « secret.key » (hors base de données : une sauvegarde de la base seule ne permet pas de lire les zones).
 * Limite honnête : quelqu'un qui contrôle le serveur (donc avec accès à secret.key ET à la base) pourrait les déchiffrer ; c'est une protection entre utilisateurs, pas contre l'hébergeur.
 * Migration : les anciens REDACTED (texte coloré « redacted » / « expunged », zones vides) deviennent des zones de censure ; leur créateur = propriétaire de la page.
 */
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import express from 'express';
import { db, now, parse, textOf, getSetting, setSetting, secretKey } from './db.js';
import { requireAuth } from './auth.js';

const key = () => Buffer.from(crypto.hkdfSync('sha256', secretKey(), Buffer.alloc(0), 'deepwell-censure-v1', 32));
const MAX = 20_000;

/** Chiffre `text` pour le créateur `by` → { by, i, c } (base64). */
export function seal(by, text) {
  const iv = crypto.randomBytes(12), ci = crypto.createCipheriv('aes-256-gcm', key(), iv);
  ci.setAAD(Buffer.from(String(by)));
  const ct = Buffer.concat([ci.update(String(text).slice(0, MAX), 'utf8'), ci.final(), ci.getAuthTag()]);
  return { by: String(by), i: iv.toString('base64'), c: ct.toString('base64') };
}
/** Déchiffre pour l'utilisateur `userId` : refusé (null) s'il n'est pas le créateur ou si les données ont été modifiées. */
export function open(userId, z) {
  try {
    if (!z || String(z.by) !== String(userId)) return null;
    const ct = Buffer.from(String(z.c), 'base64'), iv = Buffer.from(String(z.i), 'base64');
    if (ct.length < 16 || iv.length !== 12) return null;
    const de = crypto.createDecipheriv('aes-256-gcm', key(), iv); de.setAAD(Buffer.from(String(z.by))); de.setAuthTag(ct.subarray(ct.length - 16));
    return Buffer.concat([de.update(ct.subarray(0, ct.length - 16)), de.final()]).toString('utf8');
  } catch { return null; }
}

const ANN = { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: 'default' };
/** Atome de texte riche d'une zone de censure. */
export const censureItem = (by, text) => ({ type: 'mention', mention: { type: 'dw_censure', dw_censure: seal(by, text) }, annotations: { ...ANN }, plain_text: '[censuré]', href: null });

// ---------- migration des anciens REDACTED ----------
const LEGACY = new Set(['redacted', 'expunged']);
const isRt = (a) => Array.isArray(a) && a.length > 0 && a.every((x) => x && typeof x === 'object' && typeof x.type === 'string' && ('annotations' in x || 'plain_text' in x));
const itemText = (x) => x.text?.content ?? x.plain_text ?? '';
/** Remplace, dans un tableau de texte riche, les passages REDACTED (consécutifs fusionnés) et les zones vides. Renvoie [tableau, nombre de zones créées]. */
function convertRt(arr, owner) {
  const out = []; let n = 0, run = null;
  const flush = () => { if (run) { out.push(censureItem(owner, run.join(''))); n++; run = null; } };
  for (const x of arr) {
    if (x.type === 'text' && LEGACY.has(x.annotations?.color)) { (run ||= []).push(itemText(x)); continue; }
    flush();
    if (x.type === 'mention' && x.mention?.type === 'dw_redacted' && !x.mention.dw_redacted?.c) { out.push(censureItem(owner, '')); n++; continue; } // ancienne zone vide
    out.push(x);
  }
  flush(); return [out, n];
}
export function convertTree(node, owner) {
  let n = 0;
  const walk = (v) => {
    if (isRt(v)) { const [o, k] = convertRt(v, owner); n += k; return k ? o : v; }
    if (Array.isArray(v)) { let ch = false; const o = v.map((x) => { const y = walk(x); if (y !== x) ch = true; return y; }); return ch ? o : v; }
    if (v && typeof v === 'object') { let ch = false; const o = {}; for (const [k, x] of Object.entries(v)) { const y = walk(x); if (y !== x) ch = true; o[k] = y; } return ch ? o : v; }
    return v;
  };
  return { value: walk(node), n };
}
/** Reste-t-il d'anciens REDACTED à convertir ? (sert à faire une sauvegarde juste avant la conversion) */
export const needsMigration = () => getSetting('censure_migrated', '') !== '1' && !!db.prepare("SELECT 1 FROM blocks WHERE content LIKE '%redacted%' OR content LIKE '%expunged%' LIMIT 1").get();
/** Une seule fois : blocs, propriétés de pages et historique des versions. Renvoie le nombre de zones créées. */
export function migrateCensure({ force = false } = {}) {
  if (!force && getSetting('censure_migrated', '') === '1') return 0;
  let total = 0;
  const owners = new Map(db.prepare('SELECT id, owner_id FROM pages').all().map((p) => [p.id, p.owner_id]));
  db.exec('BEGIN');
  try {
    for (const b of db.prepare("SELECT id, page_id, content FROM blocks WHERE content LIKE '%redacted%' OR content LIKE '%expunged%'").all()) {
      const c = parse(b.content, null); if (!c) continue;
      const r = convertTree(c, owners.get(b.page_id)); if (!r.n) continue;
      db.prepare('UPDATE blocks SET content=?, text=? WHERE id=?').run(JSON.stringify(r.value), textOf(r.value), b.id); total += r.n;
    }
    for (const p of db.prepare("SELECT id, owner_id, props FROM pages WHERE props LIKE '%redacted%' OR props LIKE '%expunged%'").all()) {
      const c = parse(p.props, null); if (!c) continue;
      const r = convertTree(c, p.owner_id); if (!r.n) continue;
      db.prepare('UPDATE pages SET props=? WHERE id=?').run(JSON.stringify(r.value), p.id); total += r.n;
    }
    for (const v of db.prepare('SELECT id, page_id, data FROM page_versions').all()) { // l'historique garde sinon le texte en clair
      let blocks; try { blocks = parse(zlib.inflateSync(Buffer.from(v.data)).toString('utf8'), null); } catch { continue; }
      if (!blocks) continue; const r = convertTree(blocks, owners.get(v.page_id)); if (!r.n) continue;
      db.prepare('UPDATE page_versions SET data=?, preview=? WHERE id=?').run(zlib.deflateSync(JSON.stringify(r.value)), r.value.map((b) => textOf(b.content)).filter(Boolean).join(' · ').slice(0, 160), v.id); total += r.n;
    }
    setSetting('censure_migrated', '1'); setSetting('censure_migrated_at', String(now()));
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* déjà annulé */ } throw e; }
  return total;
}

// ---------- API ----------
export const censureRouter = express.Router();
censureRouter.use(requireAuth);
/** Crée une zone : le texte est chiffré pour l'utilisateur connecté. */
censureRouter.post('/seal', (req, res) => {
  const t = req.body?.text; if (typeof t !== 'string' || t.length > MAX) return res.status(400).json({ error: 'Texte invalide (20 000 caractères au maximum)' });
  res.json(censureItem(req.user.id, t).mention.dw_censure);
});
/** Lit une zone : réservé à son créateur. */
censureRouter.post('/reveal', (req, res) => {
  const text = open(req.user.id, req.body);
  if (text == null) return res.status(403).json({ error: 'Zone de censure : réservée à son créateur' });
  res.json({ text });
});
