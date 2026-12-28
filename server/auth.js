import crypto from 'node:crypto';
import express from 'express';
import { db, uid, now, getSetting } from './db.js';
import { logConn, clientInfo } from './connlog.js';

const DAY = 24 * 3600 * 1000;
const SESSION_MS = 30 * DAY, LONG_SESSION_MS = 90 * DAY; // connexion normale 30 j ; « rester connecté » 90 j (durée glissante : chaque visite la renouvelle)
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export const sessionId = (req) => { const t = cookies(req).dw_session; return t ? sha(t).slice(0, 16) : null; };

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [, s, h] = String(stored).split('$');
  if (!s || !h) return false;
  const a = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setCookie(res, req, token, ttl) {
  const secure = req.secure || process.env.COOKIE_SECURE === '1';
  res.append('Set-Cookie', `dw_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(ttl / 1000)}${secure ? '; Secure' : ''}`);
}
export function createSession(res, req, userId, remember = true) {
  const token = crypto.randomBytes(32).toString('base64url'), ttl = remember ? LONG_SESSION_MS : SESSION_MS, { ip, ua } = clientInfo(req), t = now();
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at,last_seen,ip,ua,ttl_ms) VALUES(?,?,?,?,?,?,?,?)').run(sha(token), userId, t + ttl, t, t, ip, ua, ttl);
  setCookie(res, req, token, ttl);
}
const touched = new Map(); // dernier renouvellement par session (au plus 1 écriture / 10 min)

/** Middleware : renseigne req.user si une session valide existe. */
export function sessionMiddleware(req, res, next) {
  req.user = null;
  const t = cookies(req).dw_session;
  if (t) {
    const h = sha(t);
    const row = db.prepare(`SELECT u.id,u.email,u.name,u.role,s.expires_at,s.ttl_ms FROM sessions s
      JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`).get(h);
    if (row && row.expires_at > now()) {
      req.user = { id: row.id, email: row.email, name: row.name, role: row.role };
      if (now() - (touched.get(h) || 0) > 10 * 60_000) { // dernière activité + durée glissante (cookie renouvelé avec)
        touched.set(h, now()); if (touched.size > 5000) touched.clear();
        const ttl = row.ttl_ms || SESSION_MS, { ip, ua } = clientInfo(req);
        db.prepare('UPDATE sessions SET last_seen=?, expires_at=?, ip=?, ua=? WHERE token_hash=?').run(now(), now() + ttl, ip, ua, h);
        if (req.path.startsWith('/api')) setCookie(res, req, t, ttl);
      }
    }
  }
  next();
}

export const requireAuth = (req, res, next) => req.user ? next() : res.status(401).json({ error: 'Non connecté' });
export const requireAdmin = (req, res, next) =>
  req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Réservé aux administrateurs' });

const attempts = new Map();
/** Trop d'échecs récents pour cette clé ? (fenêtre de 15 min) */
function throttled(key, max = 10) {
  const a = (attempts.get(key) || []).filter((t) => t > now() - 15 * 60 * 1000);
  attempts.set(key, a);
  return a.length >= max;
}
const fail = (key) => { if (!attempts.has(key)) attempts.set(key, []); attempts.get(key).push(now()); };
setInterval(() => { const lim = now() - 15 * 60 * 1000; for (const [k, a] of attempts) if (!a.some((t) => t > lim)) attempts.delete(k); }, 5 * 60 * 1000).unref(); // la table ne grossit pas indéfiniment
const MAX_PW = 1024; // au-delà, le calcul du hachage est un moyen d'user le serveur
const IP_FAILS = 40; // échecs de connexion par adresse, tous comptes confondus (un attaquant qui change d'e-mail à chaque essai est arrêté aussi)
let DUMMY; // hachage factice : un e-mail inconnu coûte autant de temps qu'un e-mail connu (pas de test d'existence par le chronomètre)

const validEmail = (e) => typeof e === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length < 200;
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role });

export const authRouter = express.Router();

authRouter.get('/me', (req, res) => {
  const first = db.prepare('SELECT COUNT(*) c FROM users').get().c === 0;
  res.json({ user: req.user, needsSetup: first, allowSignup: first || getSetting('allow_signup') === '1' });
});

authRouter.post('/register', (req, res) => {
  const { email, name = '', password } = req.body || {};
  if (throttled(`reg|${req.ip}`, 20)) return res.status(429).json({ error: 'Trop de tentatives, réessayez dans 15 minutes' });
  fail(`reg|${req.ip}`);
  const count = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (count > 0 && getSetting('allow_signup') !== '1') return res.status(403).json({ error: "Les inscriptions sont fermées. Demandez un compte à l'administrateur." });
  if (!validEmail(email)) return res.status(400).json({ error: 'E-mail invalide' });
  if (typeof password !== 'string' || password.length < 8 || password.length > MAX_PW) return res.status(400).json({ error: `Mot de passe : entre 8 et ${MAX_PW} caractères` });
  const mail = email.trim().toLowerCase();
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(mail)) return res.status(409).json({ error: 'Cet e-mail est déjà utilisé' });
  const id = uid();
  db.prepare('INSERT INTO users(id,email,name,password_hash,role,created_at) VALUES(?,?,?,?,?,?)')
    .run(id, mail, String(name).slice(0, 100), hashPassword(password), count === 0 ? 'admin' : 'member', now());
  createSession(res, req, id, true);
  logConn(req, 'register', { userId: id, email: mail });
  res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id)) });
});

authRouter.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  const key = `${req.ip}|${String(email).toLowerCase()}`;
  if (throttled(key) || throttled(`ip|${req.ip}`, IP_FAILS)) return res.status(429).json({ error: 'Trop de tentatives, réessayez dans 15 minutes' });
  const u = validEmail(email) && db.prepare('SELECT * FROM users WHERE email=?').get(email.trim().toLowerCase());
  const pw = typeof password === 'string' && password.length <= MAX_PW ? password : null;
  if (!u && pw != null) verifyPassword(pw, (DUMMY ||= hashPassword('mot-de-passe-factice')));
  if (!u || pw == null || !verifyPassword(pw, u.password_hash)) {
    fail(key); fail(`ip|${req.ip}`);
    logConn(req, 'login_fail', { email: validEmail(email) ? email.trim().toLowerCase() : null });
    return res.status(401).json({ error: 'E-mail ou mot de passe incorrect' });
  }
  createSession(res, req, u.id, req.body?.remember !== false);
  logConn(req, 'login', { userId: u.id, email: u.email });
  res.json({ user: publicUser(u) });
});

authRouter.post('/logout', (req, res) => {
  const t = cookies(req).dw_session;
  if (t) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(t));
  if (req.user) logConn(req, 'logout', { userId: req.user.id, email: req.user.email });
  res.append('Set-Cookie', 'dw_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  res.json({ ok: true });
});

authRouter.put('/me', requireAuth, (req, res) => {
  const { name, password, currentPassword } = req.body || {};
  if (typeof name === 'string') db.prepare('UPDATE users SET name=? WHERE id=?').run(name.slice(0, 100), req.user.id);
  if (password) {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id), tk = `pw|${req.user.id}`;
    if (throttled(tk)) return res.status(429).json({ error: 'Trop de tentatives, réessayez dans 15 minutes' });
    if (String(currentPassword || '').length > MAX_PW || !verifyPassword(String(currentPassword || ''), u.password_hash)) { fail(tk); return res.status(403).json({ error: 'Mot de passe actuel incorrect' }); }
    if (String(password).length < 8 || String(password).length > MAX_PW) return res.status(400).json({ error: `Mot de passe : entre 8 et ${MAX_PW} caractères` });
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(password), req.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.user.id);
    createSession(res, req, req.user.id, true);
  }
  res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id)) });
});

// --- Administration des utilisateurs ---
export const adminUsersRouter = express.Router();
adminUsersRouter.get('/', (_req, res) =>
  res.json(db.prepare('SELECT id,email,name,role,created_at FROM users ORDER BY created_at').all()));
adminUsersRouter.post('/', (req, res) => {
  const { email, name = '', password, role = 'member' } = req.body || {};
  if (!validEmail(email) || String(password || '').length < 8) return res.status(400).json({ error: 'E-mail valide et mot de passe de 8 caractères minimum requis' });
  const mail = email.trim().toLowerCase();
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(mail)) return res.status(409).json({ error: 'E-mail déjà utilisé' });
  const id = uid();
  db.prepare('INSERT INTO users(id,email,name,password_hash,role,created_at) VALUES(?,?,?,?,?,?)')
    .run(id, mail, String(name).slice(0, 100), hashPassword(password), role === 'admin' ? 'admin' : 'member', now());
  res.json({ id });
});
adminUsersRouter.delete('/:id', (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'Vous ne pouvez pas supprimer votre propre compte' });
  db.prepare('DELETE FROM users WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});
