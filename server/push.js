/**
 * Notifications push (Web Push) : DeepWell installé comme application (Android, Chromebook, ordinateur) reçoit des alertes même fermé.
 *  - clés VAPID créées une fois et gardées dans les réglages (jamais envoyées au navigateur, sauf la clé publique) ;
 *  - un appareil = un abonnement ; un abonnement refusé définitivement par le service de push (404/410) est supprimé ;
 *  - envoi réservé au serveur (ex. absences) ; chaque utilisateur gère ses propres appareils.
 */
import express from 'express';
import { createRequire } from 'node:module';
const webpush = createRequire(import.meta.url)('web-push'); // bibliothèque CommonJS
import { db, uid, now, getSetting, setSetting } from './db.js';
import { requireAuth } from './auth.js';

db.exec(`
CREATE TABLE IF NOT EXISTS push_subs(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL, last_ok INTEGER, fails INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs(user_id);
CREATE TABLE IF NOT EXISTS notifications(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, at INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', tag TEXT, url TEXT NOT NULL DEFAULT '/', seen INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, at);
CREATE TABLE IF NOT EXISTS push_held(id TEXT PRIMARY KEY, user_ids TEXT NOT NULL, payload TEXT NOT NULL, opts TEXT NOT NULL DEFAULT '{}', at INTEGER NOT NULL);
`);

export function vapid() {
  let pub = getSetting('push_vapid_pub'), priv = getSetting('push_vapid_priv');
  if (!pub || !priv) { const k = webpush.generateVAPIDKeys(); pub = k.publicKey; priv = k.privateKey; setSetting('push_vapid_pub', pub); setSetting('push_vapid_priv', priv); }
  return { pub, priv, subject: getSetting('push_subject', '') || 'mailto:deepwell@example.com' };
}

// Envoi réel (remplaçable dans les tests)
let sender = (sub, payload, opts) => { const v = vapid(); return webpush.sendNotification(sub, payload, { vapidDetails: { subject: v.subject, publicKey: v.pub, privateKey: v.priv }, ...opts }); };
export const setSender = (f) => { sender = f || ((sub, payload, opts) => { const v = vapid(); return webpush.sendNotification(sub, payload, { vapidDetails: { subject: v.subject, publicKey: v.pub, privateKey: v.priv }, ...opts }); }); };

const MAX_PER_USER = 8;
export const devicesOf = (userId) => db.prepare('SELECT id,label,created_at,last_ok FROM push_subs WHERE user_id=? ORDER BY created_at').all(userId);

// ---------- heures calmes : jamais de notification avant 7 h un jour de cours, sauf changement d'horaire (opts.bypassQuiet) ----------
export const QUIET_UNTIL = '07:00';
let clock = () => Date.now(); export const setClock = (f) => { clock = f || (() => Date.now()); };
let cal = null; const calendar = async () => (cal ||= await import('./pcms.js')); // chargé à l'usage (pcms.js dépend lui-même de ce module)
export async function isQuiet(at = clock()) {
  if (process.env.PUSH_QUIET === '0' || getSetting('push_quiet', '1') !== '1') return false;
  const { localParts, isSchoolDay } = await calendar(), { date, hm } = localParts(at);
  return isSchoolDay(date) && hm < QUIET_UNTIL;
}
/** Envoie les notifications retenues pendant la nuit (une seule par « tag » : la plus récente), dès que les heures calmes sont finies. */
export async function releaseHeld() {
  if (await isQuiet()) return 0;
  const rows = db.prepare('SELECT * FROM push_held ORDER BY at').all(); if (!rows.length) return 0;
  db.prepare('DELETE FROM push_held').run();
  const last = new Map(); for (const r of rows) { const p = JSON.parse(r.payload); last.set(p.tag || r.id, r); }
  for (const r of last.values()) { const o = JSON.parse(r.opts); await notifyUsers(JSON.parse(r.user_ids), JSON.parse(r.payload), { ...o, bypassQuiet: true, record: false, ttl: Math.min(o.ttl || 3600, 6 * 3600) }); }
  return last.size;
}
export const startPushRelease = () => { const t = setInterval(() => releaseHeld().catch((e) => console.error('[push/retenues]', e.message)), 60_000); t.unref(); return t; };

/** Envoie une notification à tous les appareils d'une liste d'utilisateurs. payload : { title, body, tag, url }. Renvoie { sent, removed, failed }. */
const KEEP_INBOX = 200, KEEP_DAYS = 90;
/** Garde la notification dans la boîte (page « Notifications », cloche) : un message envoyé aux appareils y figure toujours, même sans appareil enregistré. */
function record(userIds, payload) {
  if (payload.tag === 'dw-test') return;
  const at = now(), ins = db.prepare('INSERT INTO notifications(id,user_id,at,title,body,tag,url) VALUES(?,?,?,?,?,?,?)');
  for (const u of userIds) {
    ins.run(uid(), u, at, String(payload.title || 'DeepWell').slice(0, 120), String(payload.body || '').slice(0, 600), payload.tag || null, String(payload.url || '/').slice(0, 300));
    db.prepare('DELETE FROM notifications WHERE user_id=? AND (at<? OR id NOT IN (SELECT id FROM notifications WHERE user_id=? ORDER BY at DESC LIMIT ?))').run(u, at - KEEP_DAYS * 86400_000, u, KEEP_INBOX);
  }
}
/** Marque comme lues les notifications dont l'étiquette commence par `prefix` (ex. « abs- » quand on ouvre les absences). */
export const markInboxSeen = (prefix, userId = null) => db.prepare(`UPDATE notifications SET seen=1 WHERE seen=0 AND tag LIKE ? ${userId ? 'AND user_id=?' : ''}`).run(...[prefix + '%', userId].filter((x) => x != null));
export async function notifyUsers(userIds, payload, { ttl = 6 * 3600, urgency = 'high', bypassQuiet = false, record: rec = true } = {}) {
  const record_off = !rec;
  const out = { sent: 0, removed: 0, failed: 0 };
  if (!userIds.length) return out;
  if (!record_off) record(userIds, payload);
  if (!bypassQuiet && await isQuiet()) { // nuit d'un jour de cours : on garde pour 7 h
    db.prepare('INSERT INTO push_held(id,user_ids,payload,opts,at) VALUES(?,?,?,?,?)').run(uid(), JSON.stringify(userIds), JSON.stringify(payload), JSON.stringify({ ttl, urgency }), now());
    return { ...out, held: 1 };
  }
  const subs = db.prepare(`SELECT * FROM push_subs WHERE user_id IN (${userIds.map(() => '?').join(',')})`).all(...userIds);
  const body = JSON.stringify({ title: String(payload.title || 'DeepWell').slice(0, 80), body: String(payload.body || '').slice(0, 300), tag: payload.tag || undefined, url: payload.url || '/' });
  for (const s of subs) {
    try {
      await sender({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: ttl, urgency });
      db.prepare('UPDATE push_subs SET last_ok=?, fails=0 WHERE id=?').run(now(), s.id); out.sent++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) { db.prepare('DELETE FROM push_subs WHERE id=?').run(s.id); out.removed++; } // l'appareil a retiré l'autorisation ou désinstallé l'application
      else { db.prepare('UPDATE push_subs SET fails=fails+1 WHERE id=?').run(s.id); out.failed++; }
    }
  }
  return out;
}
export const notifyAdmins = (payload, opts) => notifyUsers(db.prepare("SELECT id FROM users WHERE role='admin'").all().map((u) => u.id), payload, opts);

// ---------- API ----------
export const pushRouter = express.Router();
pushRouter.use(requireAuth);
pushRouter.get('/key', (req, res) => res.json({ key: vapid().pub }));
pushRouter.get('/', (req, res) => res.json({ devices: devicesOf(req.user.id) }));
const label = (ua) => { ua = String(ua || ''); const dev = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone/iPad' : /CrOS/i.test(ua) ? 'Chromebook' : /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Appareil'; const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''; return br ? `${dev} · ${br}` : dev; };
pushRouter.post('/subscribe', (req, res) => {
  const s = req.body?.subscription || {}, ep = String(s.endpoint || ''), k = s.keys || {};
  if (!/^https:\/\/.{8,}/.test(ep) || ep.length > 1000 || !k.p256dh || !k.auth || String(k.p256dh).length > 200 || String(k.auth).length > 100) return res.status(400).json({ error: 'Abonnement invalide' });
  const ex = db.prepare('SELECT id,user_id FROM push_subs WHERE endpoint=?').get(ep);
  if (ex) db.prepare('UPDATE push_subs SET user_id=?, p256dh=?, auth=?, label=?, fails=0 WHERE id=?').run(req.user.id, k.p256dh, k.auth, label(req.headers['user-agent']), ex.id);
  else {
    if (db.prepare('SELECT COUNT(*) n FROM push_subs WHERE user_id=?').get(req.user.id).n >= MAX_PER_USER) return res.status(400).json({ error: `${MAX_PER_USER} appareils au maximum : retire-en un d’abord` });
    db.prepare('INSERT INTO push_subs(id,user_id,endpoint,p256dh,auth,label,created_at) VALUES(?,?,?,?,?,?,?)').run(uid(), req.user.id, ep, k.p256dh, k.auth, label(req.headers['user-agent']), now());
  }
  if (!getSetting('push_subject', '') && req.protocol === 'https') setSetting('push_subject', `${req.protocol}://${req.get('host')}`); // identifie ce serveur auprès du service de push
  res.json({ ok: true, devices: devicesOf(req.user.id) });
});
pushRouter.post('/unsubscribe', (req, res) => {
  const ep = String(req.body?.endpoint || ''), id = String(req.body?.id || '');
  db.prepare('DELETE FROM push_subs WHERE user_id=? AND (endpoint=? OR id=?)').run(req.user.id, ep, id);
  res.json({ ok: true, devices: devicesOf(req.user.id) });
});
/** Boîte de notifications (cloche) : liste, nombre de non lues (`?limit=0` pour le seul nombre), marquer comme lu, vider. */
pushRouter.get('/inbox', (req, res) => {
  const limit = Math.max(0, Math.min(200, req.query.limit === undefined ? 100 : Number(req.query.limit) || 0));
  const unseen = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND seen=0').get(req.user.id).n;
  res.json({ unseen, problem: getSetting('absences_problem', '0') === '1', items: limit ? db.prepare('SELECT id,at,title,body,tag,url,seen FROM notifications WHERE user_id=? ORDER BY at DESC LIMIT ?').all(req.user.id, limit) : [] });
});
pushRouter.post('/inbox/seen', (req, res) => {
  const id = String(req.body?.id || '');
  db.prepare(`UPDATE notifications SET seen=1 WHERE user_id=?${id ? ' AND id=?' : ''}`).run(...(id ? [req.user.id, id] : [req.user.id]));
  res.json({ ok: true, unseen: db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND seen=0').get(req.user.id).n });
});
pushRouter.delete('/inbox/:id', (req, res) => { db.prepare('DELETE FROM notifications WHERE user_id=? AND id=?').run(req.user.id, req.params.id); res.json({ ok: true, unseen: db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND seen=0').get(req.user.id).n }); });
pushRouter.delete('/inbox', (req, res) => { db.prepare('DELETE FROM notifications WHERE user_id=?').run(req.user.id); res.json({ ok: true }); });
/** Notification d'essai vers TES appareils. */
pushRouter.post('/test', async (req, res, next) => {
  try {
    if (!devicesOf(req.user.id).length) return res.status(409).json({ error: 'Aucun appareil enregistré' });
    res.json(await notifyUsers([req.user.id], { title: 'DeepWell', body: 'Test : les notifications fonctionnent sur cet appareil.', tag: 'dw-test', url: '/' }, { ttl: 300 }));
  } catch (e) { next(e); }
});
