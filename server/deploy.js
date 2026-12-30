/**
 * Mises à jour à distance (DeepWell + PDM) depuis l'application, sans console serveur.
 *
 * Principe : l'application ne lance JAMAIS de commande. Elle enregistre une « demande » ; un petit script sur le VPS (dw-deploy-agent, compte `julien`)
 * l'interroge en sortie (HTTPS, aucun port ouvert) et exécute l'unique commande déjà autorisée : `sudo deploy-julien <appli> <deploy|rebuild|rollback>`.
 *
 * Garanties :
 *  - seul le PROPRIÉTAIRE (premier administrateur créé) peut demander un déploiement ; un clic manuel à chaque fois ;
 *  - avant un déploiement : sauvegarde complète de la base, VÉRIFIÉE (intégrité SQLite + nombre de pages) ; si elle échoue, rien n'est lancé ;
 *  - le script du serveur s'authentifie par un jeton (seule son empreinte est stockée) ; il ne peut ni lire ni écrire autre chose que cette file.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { db, getSetting, setSetting, DATA_DIR, UPLOAD_DIR, BACKUP_DIR } from './db.js';
import { requireAuth as requireAuthSession } from './auth.js';
const requireAuth = (req, res, next) => (req.viaPdm ? next() : requireAuthSession(req, res, next)); // via PDM : déjà vérifié par pdmOwnerAuth ci-dessous
import { createBackup, verifyBackup, listBackups, pruneBackups } from './backup.js';
import { uploadBackupToDrive, hasDrive } from './drive.js';
import { pdmConfig } from './pdm.js';

db.exec(`CREATE TABLE IF NOT EXISTS deploy_jobs(
  id INTEGER PRIMARY KEY AUTOINCREMENT, app TEXT NOT NULL, action TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  requested_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER, log TEXT NOT NULL DEFAULT '',
  backup_name TEXT, backup_note TEXT, from_sha TEXT, to_sha TEXT, exit_code INTEGER)`);

const APPS = { deepwell: { label: 'DeepWell', repo: 'phalanger2023-oss/Deepwell', notes: 'server/releases.js', py: false }, pdm: { label: 'PDM', repo: 'phalanger2023-oss/PDM', notes: 'releases.py', py: true } };
const ACTIONS = ['auto', 'deploy', 'rebuild', 'rollback']; // « auto » : l'application choisit entre deploy et rebuild (voir planUpdate)
const MAX_LOG = 200_000, STALE_MS = 45 * 60_000;
const sha256 = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

/** Le propriétaire : le premier administrateur créé. Lui seul déclenche les déploiements. */
export const ownerId = () => db.prepare("SELECT id FROM users WHERE role='admin' ORDER BY created_at, id LIMIT 1").get()?.id || null;
const requireOwner = (req, res, next) => (req.user && req.user.id === ownerId() ? next() : res.status(403).json({ error: 'Réservé au propriétaire de l’instance' }));

const heads = {}; let agentSeen = 0; // dernier état connu transmis par le script du serveur (en mémoire : se remet à jour en quelques secondes)
const row = (j) => j && { ...j, log: undefined, has_log: !!j.log };
const cleanStale = () => db.prepare("UPDATE deploy_jobs SET status='failed', finished_at=?, log=log||? WHERE status IN ('running','pending') AND requested_at<?")
  .run(Date.now(), '\n[abandonné : aucune réponse du serveur depuis plus de 45 min]\n', Date.now() - STALE_MS);

// --- état distant (GitHub, dépôts publics) : dernier commit de main, mis en cache 60 s ---
const ghCache = new Map();
async function remoteHead(app) {
  const c = ghCache.get(app); if (c && Date.now() - c.at < 120_000) return c.v;
  let v = null;
  try {
    const r = await fetch(`https://api.github.com/repos/${APPS[app].repo}/commits/main`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'deepwell' }, signal: AbortSignal.timeout(6000) });
    if (r.ok) { const j = await r.json(); v = { sha: j.sha, message: String(j.commit?.message || '').split('\n')[0].slice(0, 160), date: j.commit?.committer?.date || null }; }
  } catch { /* GitHub injoignable : on affiche simplement « inconnu » */ }
  ghCache.set(app, { at: Date.now(), v }); return v;
}

/** Lecture TOLÉRANTE d'un fichier de notes de version (releases.js ou releases.py) récupéré sur GitHub : on ne l'exécute jamais, on en lit seulement les textes. */
const SECTION_KEYS = ['nouveautes', 'ameliorations', 'corrections'];
export function parseReleases(text, py) {
  const q = py ? '"' : "'", vre = py ? /["']version["']\s*:\s*"([^"]+)"\s*,\s*["']date["']\s*:\s*(?:"([^"]*)"|None)/g : /version:\s*'([^']+)'\s*,\s*date:\s*(?:'([^']*)'|null)/g;
  const starts = [...String(text).matchAll(vre)].map((m) => ({ version: m[1], date: m[2] || null, at: m.index }));
  return starts.map((st, i) => {
    const part = String(text).slice(st.at, i + 1 < starts.length ? starts[i + 1].at : undefined), out = { version: st.version, date: st.date };
    for (const k of SECTION_KEYS) {
      out[k] = [];
      const m = new RegExp(`["']?${k}["']?\\s*:\\s*\\[`).exec(part); if (!m) continue;
      let j = m.index + m[0].length;
      for (; j < part.length; j++) {
        const c = part[j];
        if (c === ']') break;
        if (c === q) { let raw = ''; j++; for (; j < part.length && part[j] !== q; j++) { if (part[j] === '\\') { raw += part[j] + (part[j + 1] ?? ''); j++; } else raw += part[j]; } out[k].push(py ? (() => { try { return JSON.parse(`"${raw}"`); } catch { return raw; } })() : raw.replace(/\\(['\\])/g, '$1').replace(/\\n/g, '\n')); }
        else if (c === '#' && py) while (j < part.length && part[j] !== '\n') j++;
        else if (c === '/' && part[j + 1] === '/' && !py) while (j < part.length && part[j] !== '\n') j++;
      }
    }
    return out;
  });
}
const rawCache = new Map();
export async function rawNotes(app, ref, fetchImpl = fetch) {
  const key = `${app}@${ref}`, c = rawCache.get(key); if (c && Date.now() - c.at < 300_000) return c.v;
  let v = null;
  try { const r = await fetchImpl(`https://raw.githubusercontent.com/${APPS[app].repo}/${ref}/${APPS[app].notes}`, { headers: { 'User-Agent': 'deepwell' }, signal: AbortSignal.timeout(8000) }); if (r.ok) v = parseReleases(await r.text(), APPS[app].py); } catch { /* GitHub injoignable */ }
  rawCache.set(key, { at: Date.now(), v }); return v;
}
/** Aperçu des notes de version de la mise à jour disponible : les entrées présentes sur GitHub (main) et pas encore dans la version en ligne. */
export async function previewNotes(app, { fetchImpl = fetch, from: f0, to: t0 } = {}) {
  const from = f0 ?? heads[app], to = t0 ?? (await remoteHead(app))?.sha;
  if (!to || (from && from === to)) return null;
  const [next, cur] = await Promise.all([rawNotes(app, to, fetchImpl), from ? rawNotes(app, from, fetchImpl) : null]);
  if (!next?.length) return null;
  const have = new Set((cur || []).map((r) => `${r.version}|${r.date}`));
  const fresh = cur ? next.filter((r) => !have.has(`${r.version}|${r.date}`) || (cur.find((x) => x.version === r.version && x.date === r.date) && JSON.stringify(cur.find((x) => x.version === r.version && x.date === r.date)) !== JSON.stringify(r))) : next.slice(0, 1);
  return fresh.length ? fresh.slice(0, 5) : null;
}

/** Fichiers dont la modification impose une reconstruction SANS cache (dépendances, image Docker, compose) ; le reste = simple déploiement. */
const REBUILD_RE = /(^|\/)(package(-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|requirements[\w.-]*\.txt|Pipfile(\.lock)?|pyproject\.toml|poetry\.lock|Dockerfile(\.[\w-]+)?|\.dockerignore|docker-compose[\w.-]*\.ya?ml|compose[\w.-]*\.ya?ml)$/i;
export const rebuildFiles = (files) => files.filter((f) => REBUILD_RE.test(f));

/** Fichiers lus directement sur raw.githubusercontent.com (sans limite d'API) quand la comparaison GitHub est impossible. */
const BUILD_FILES = ['package.json', 'package-lock.json', 'Dockerfile', '.dockerignore', 'docker-compose.yml', 'requirements.txt'];
async function rawBuildFiles(app, ref, fetchImpl) {
  const out = {};
  await Promise.all(BUILD_FILES.map(async (f) => {
    const r = await fetchImpl(`https://raw.githubusercontent.com/${APPS[app].repo}/${ref}/${f}`, { headers: { 'User-Agent': 'deepwell' }, signal: AbortSignal.timeout(8000) });
    out[f] = r.ok ? await r.text() : r.status === 404 ? null : (() => { throw new Error(`HTTP ${r.status}`); })();
  }));
  return out;
}
/** Plan de secours : compare le CONTENU des fichiers de construction entre les deux versions. Renvoie null si on ne peut pas conclure. */
async function planFromRaw(app, from, to, fetchImpl) {
  try {
    const [x, y] = await Promise.all([rawBuildFiles(app, from, fetchImpl), rawBuildFiles(app, to, fetchImpl)]);
    if (!(x['Dockerfile'] != null && y['Dockerfile'] != null)) return null; // pas de Dockerfile lisible : on ne peut pas conclure
    const hit = BUILD_FILES.filter((f) => x[f] !== y[f]);
    return hit.length ? { action: 'rebuild', reason: `modifié : ${hit.join(', ')}` } : { action: 'deploy', reason: 'dépendances et Dockerfile identiques (vérifié sur les fichiers eux-mêmes)' };
  } catch { return null; }
}
const planCache = new Map(); // « appli:de:vers » → plan (réponses fiables seulement, 10 min) : l'API GitHub sans jeton n'accorde que 60 appels par heure et par adresse

/** Choisit tout seul « deploy » (simple) ou « rebuild » (sans cache) en comparant la version en ligne et la dernière sur GitHub.
 *  Si l'API GitHub refuse (limite d'appels atteinte…), on compare les fichiers eux-mêmes ; dans le doute seulement : rebuild, toujours sûr (juste plus long). */
export async function planUpdate(app, { fetchImpl = fetch, from: f0, to: t0 } = {}) { // from/to : seulement pour les tests
  const from = f0 ?? heads[app], to = t0 ?? (await remoteHead(app))?.sha;
  if (!from || !to) return { action: 'rebuild', reason: 'version en ligne ou GitHub inconnus : reconstruction par prudence' };
  if (from === to) return { action: 'deploy', reason: 'déjà à jour', same: true };
  const key = `${app}:${from}:${to}`, useCache = fetchImpl === fetch, c = useCache && planCache.get(key);
  if (c && Date.now() - c.at < 600_000) return c.v;
  const keep = (v) => { if (useCache) planCache.set(key, { at: Date.now(), v }); return v; };
  let why = '';
  try {
    const r = await fetchImpl(`https://api.github.com/repos/${APPS[app].repo}/compare/${from}...${to}`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'deepwell' }, signal: AbortSignal.timeout(8000) });
    if (r.ok) {
      const j = await r.json(), files = (j.files || []).map((f) => String(f.filename)).concat((j.files || []).map((f) => String(f.previous_filename || '')).filter(Boolean));
      if ((j.files || []).length >= 300 || j.status === 'diverged' || j.status === 'behind') return { action: 'rebuild', reason: 'trop de changements ou historique différent : reconstruction par prudence' };
      const hit = [...new Set(rebuildFiles(files))];
      return keep(hit.length ? { action: 'rebuild', reason: `modifié : ${hit.join(', ')}`, files: (j.files || []).length } : { action: 'deploy', reason: `${(j.files || []).length} fichier(s) modifié(s), aucune dépendance ni Dockerfile`, files: (j.files || []).length });
    }
    why = `comparaison GitHub impossible (HTTP ${r.status})`;
  } catch { why = 'comparaison GitHub injoignable'; }
  const raw = await planFromRaw(app, from, to, fetchImpl);
  if (raw) return keep({ ...raw, reason: `${raw.reason} — ${why}, comparaison faite sur les fichiers` });
  return { action: 'rebuild', reason: `${why} : reconstruction par prudence` };
}

/** Espace : tailles utiles pour décider quoi alléger (aucune suppression ici). */
function dirSize(p) { let n = 0; try { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); n += e.isDirectory() ? dirSize(f) : fs.statSync(f).size; } } catch { /* absent */ } return n; }
export function spaceInfo() {
  const dbFile = process.env.DB_PATH || path.join(DATA_DIR, 'deepwell.db');
  const size = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
  const mirror = dirSize(path.join(BACKUP_DIR, 'uploads')), backups = listBackups();
  let disk = null; try { const s = fs.statfsSync(DATA_DIR); disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize }; } catch { /* statfs indisponible */ }
  return {
    disk, db: size(dbFile) + size(dbFile + '-wal'), uploads: dirSize(UPLOAD_DIR), mirror,
    backups: { count: backups.length, size: backups.reduce((a, b) => a + b.size, 0), not_on_drive: backups.filter((b) => !b.on_drive).length, predeploy: backups.filter((b) => b.predeploy).length },
    settings: { keep_local: Number(getSetting('backup_keep_local', '14')), mirror_uploads: getSetting('backup_mirror_uploads', '1'), to_drive: getSetting('backup_to_drive', '0') },
  };
}

export const deployRouter = express.Router();

/** Console de PDM (« /update all ») : serveur à serveur, clé d'intégration + identifiant du PROPRIÉTAIRE obligatoire. Seules 3 routes sont ouvertes
 *  (état, suivi d'une tâche, demande) ; le script du serveur et les réglages ne passent jamais par là. */
export const deployIntegration = express.Router();
deployIntegration.use((req, res, next) => {
  const cfg = pdmConfig(), got = Buffer.from(String(req.get('X-PDM-Key') || '')), want = Buffer.from(cfg?.key || '');
  if (!cfg || got.length !== want.length || !crypto.timingSafeEqual(got, want)) return res.status(401).json({ error: 'Clé refusée' });
  if (!(req.method === 'GET' && (req.path === '/status' || /^\/jobs\/\d+$/.test(req.path))) && !(req.method === 'POST' && req.path === '/request')) return res.status(404).json({ error: 'Introuvable' });
  const uid = String(req.query.user_id || req.body?.user_id || '');
  if (!uid || uid !== ownerId()) return res.status(403).json({ error: 'Réservé au propriétaire de l’instance' });
  req.user = { id: uid }; req.viaPdm = true; next();
});
deployIntegration.use((req, res, next) => deployRouter(req, res, next));

// ---------- côté application (propriétaire) ----------
deployRouter.get('/status', requireAuth, requireOwner, async (_req, res) => {
  cleanStale();
  const remote = Object.fromEntries(await Promise.all(Object.keys(APPS).map(async (a) => [a, await remoteHead(a)])));
  const plans = Object.fromEntries(await Promise.all(Object.keys(APPS).map(async (a) => [a, await planUpdate(a)])));
  const previews = Object.fromEntries(await Promise.all(Object.keys(APPS).map(async (a) => [a, await previewNotes(a).catch(() => null)])));
  res.json({
    apps: Object.fromEntries(Object.entries(APPS).map(([k, a]) => [k, { label: a.label, deployed: heads[k] || null, remote: remote[k], up_to_date: !!(heads[k] && remote[k] && heads[k] === remote[k].sha), plan: plans[k], preview: previews[k] }])),
    agent: { seen_at: agentSeen || null, online: Date.now() - agentSeen < 60_000, configured: !!getSetting('deploy_agent_hash', '') },
    jobs: db.prepare('SELECT * FROM deploy_jobs ORDER BY id DESC LIMIT 12').all().map(row),
    busy: !!db.prepare("SELECT 1 FROM deploy_jobs WHERE status IN ('pending','running')").get(),
  });
});
deployRouter.get('/jobs/:id', requireAuth, requireOwner, (req, res) => {
  const j = db.prepare('SELECT * FROM deploy_jobs WHERE id=?').get(Number(req.params.id));
  j ? res.json(j) : res.status(404).json({ error: 'Introuvable' });
});
deployRouter.get('/space', requireAuth, requireOwner, (_req, res) => res.json(spaceInfo()));
deployRouter.put('/space', requireAuth, requireOwner, (req, res) => {
  const { keep_local, mirror_uploads } = req.body || {};
  if (keep_local !== undefined) { const n = Math.round(Number(keep_local)); if (!(n >= 2 && n <= 60)) return res.status(400).json({ error: 'Entre 2 et 60 sauvegardes' }); setSetting('backup_keep_local', n); }
  if (mirror_uploads !== undefined) setSetting('backup_mirror_uploads', mirror_uploads === '1' || mirror_uploads === true ? '1' : '0');
  pruneBackups(); res.json(spaceInfo());
});

/** Jeton du script serveur : affiché UNE fois ; seule son empreinte est conservée. Régénérer invalide l'ancien. */
deployRouter.post('/token', requireAuth, requireOwner, (_req, res) => {
  const token = crypto.randomBytes(32).toString('base64url'); setSetting('deploy_agent_hash', sha256(token)); res.json({ token });
});

deployRouter.post('/request', requireAuth, requireOwner, async (req, res) => {
  const app = String(req.body?.app || ''); let action = String(req.body?.action || 'auto');
  if (!APPS[app] || !ACTIONS.includes(action)) return res.status(400).json({ error: 'Demande invalide' });
  cleanStale();
  let plan = null;
  if (action === 'auto') { ghCache.delete(app); plan = await planUpdate(app); action = plan.action; } // décision prise ici, au moment du clic
  if (db.prepare("SELECT 1 FROM deploy_jobs WHERE status IN ('pending','running')").get()) return res.status(409).json({ error: 'Un déploiement est déjà en cours' });
  if (Date.now() - agentSeen > 60_000) return res.status(503).json({ error: 'Le script du serveur ne répond pas (voir la procédure d’installation) : rien n’a été lancé' });
  if (action === 'rollback' && !db.prepare("SELECT 1 FROM deploy_jobs WHERE app=? AND status='done' AND from_sha IS NOT NULL AND from_sha<>to_sha LIMIT 1").get(app))
    return res.status(409).json({ error: 'Aucune version précédente connue pour cette appli' });

  // 1) sauvegarde de la base, vérifiée : sans elle, pas de déploiement
  let backup, note = '';
  try {
    backup = await createBackup({ tag: 'predeploy' });
    const v = await verifyBackup(backup.name);
    note = `Sauvegarde vérifiée : intégrité OK, ${v.pages} pages, ${v.tables} tables.`;
  } catch (e) {
    console.error('[deploy] sauvegarde refusée :', e.message);
    return res.status(500).json({ error: `Déploiement annulé : la sauvegarde de sécurité a échoué (${e.message}). Rien n’a été modifié.` });
  }
  // 2) copie sur Drive si possible (n'empêche pas le déploiement : la copie locale vérifiée existe déjà, mais on le dit clairement)
  try {
    if (hasDrive(req.user.id)) { await uploadBackupToDrive(req.user.id, backup.name); note += ' Copie envoyée sur Drive.'; pruneBackups(); }
    else note += ' Drive non connecté : copie locale seulement.';
  } catch (e) { note += ` Envoi Drive impossible (${e.message}) : copie locale seulement.`; }
  if (app === 'pdm') note += ' Les documents de PDM ne sont pas inclus dans cette sauvegarde (volume séparé).';
  if (plan) note += ` Choix automatique : ${action === 'rebuild' ? 'reconstruction sans cache' : 'déploiement simple'} (${plan.reason}).`;

  const info = db.prepare('INSERT INTO deploy_jobs(app,action,requested_at,backup_name,backup_note) VALUES(?,?,?,?,?)').run(app, action, Date.now(), backup.name, note);
  res.json({ id: Number(info.lastInsertRowid), backup: backup.name, note, action });
});
deployRouter.post('/jobs/:id/cancel', requireAuth, requireOwner, (req, res) => {
  const r = db.prepare("UPDATE deploy_jobs SET status='cancelled', finished_at=? WHERE id=? AND status='pending'").run(Date.now(), Number(req.params.id));
  r.changes ? res.json({ ok: true }) : res.status(409).json({ error: 'Déjà démarré ou terminé' });
});

// ---------- côté serveur (script dw-deploy-agent) : authentifié par jeton ----------
const agentAuth = (req, res, next) => {
  const want = getSetting('deploy_agent_hash', ''), got = sha256((req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  if (!want || want.length !== got.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got))) return res.status(401).json({ error: 'Jeton invalide' });
  next();
};
const shaOk = (s) => typeof s === 'string' && /^[0-9a-f]{7,40}$/.test(s) ? s : null;

deployRouter.post('/agent/poll', agentAuth, (req, res) => {
  agentSeen = Date.now();
  for (const k of Object.keys(APPS)) if (shaOk(req.body?.heads?.[k])) heads[k] = req.body.heads[k];
  const j = db.prepare("SELECT id,app,action FROM deploy_jobs WHERE status='pending' ORDER BY id LIMIT 1").get();
  if (!j) return res.json({ job: null });
  db.prepare("UPDATE deploy_jobs SET status='running', started_at=?, from_sha=? WHERE id=?").run(Date.now(), shaOk(heads[j.app]), j.id);
  res.json({ job: j });
});
deployRouter.post('/agent/report', agentAuth, (req, res) => {
  agentSeen = Date.now();
  const { id, chunk, done, exit_code, sha } = req.body || {}, j = db.prepare('SELECT * FROM deploy_jobs WHERE id=?').get(Number(id));
  if (!j || !['running', 'pending'].includes(j.status)) return res.json({ ok: true, ignored: true });
  let log = j.log + (typeof chunk === 'string' ? chunk.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '') : '');
  if (log.length > MAX_LOG) log = '[…début tronqué]\n' + log.slice(-MAX_LOG);
  if (done) {
    const ok = Number(exit_code) === 0; if (shaOk(sha)) heads[j.app] = sha;
    db.prepare('UPDATE deploy_jobs SET log=?, status=?, finished_at=?, exit_code=?, to_sha=? WHERE id=?').run(log, ok ? 'done' : 'failed', Date.now(), Number(exit_code) || 0, shaOk(sha) || j.to_sha, j.id);
  } else db.prepare('UPDATE deploy_jobs SET log=? WHERE id=?').run(log, j.id);
  res.json({ ok: true });
});
