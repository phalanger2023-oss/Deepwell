/**
 * Option « Fichiers » d'une base de données (désactivée par défaut, réglage base par base : `props.dw_files = { enabled: true }`).
 * Chaque ligne d'une base qui l'a activée peut recevoir des fichiers, rangés sur Google Drive : DeepWell Fichiers / <Base> / <Ligne>.
 * Comme pour le mode scolaire, les fichiers vont directement du navigateur vers Drive (jeton temporaire) ; le serveur ne garde que
 * les informations (identifiant Drive, nom, type, taille, date). Désactiver l'option ne supprime rien : les fichiers restent sur Drive.
 */
import express from 'express';
import { db, uid, now, parse } from './db.js';
import { requireAuth } from './auth.js';
import { accessFor, can } from './access.js';
import { accessToken, hasDrive } from './drive.js';
import { enqueueJob } from './jobs.js';
import { dcall, sharedFolder, createFolder, once, cleanName, attempt, API, FOLDER } from './school-drive.js';

db.exec(`
CREATE TABLE IF NOT EXISTS page_file_dirs(page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE, user_id TEXT NOT NULL, drive_id TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS page_files(
  id TEXT PRIMARY KEY, page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE, drive_id TEXT NOT NULL,
  name TEXT NOT NULL, mime TEXT NOT NULL DEFAULT '', size INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, UNIQUE(page_id, drive_id));
`);

const err = (msg, status = 400) => Object.assign(new Error(msg), { status });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const row = (f) => ({ id: f.id, page_id: f.page_id, drive_id: f.drive_id, name: f.name, mime: f.mime, size: f.size, created_at: f.created_at });

/** La page est-elle une ligne d'une base qui a activé l'option « Fichiers » ? (un modèle ou une base elle-même : non) */
export function filesContext(pageId) {
  const p = db.prepare('SELECT id,parent_id,kind,title FROM pages WHERE id=?').get(pageId);
  if (!p || p.kind === 'template' || p.kind === 'database' || !p.parent_id) return null;
  const par = db.prepare('SELECT id,kind,title,props FROM pages WHERE id=?').get(p.parent_id);
  if (par?.kind !== 'database' || parse(par.props, {})?.dw_files?.enabled !== true) return null;
  return { db: par, page: p };
}

/** Dossier Drive de la ligne (créé au premier envoi ; recréé s'il a été supprimé sur Drive). */
const ensureFolder = (userId, ctx, token) => once(`pfolder:${ctx.page.id}`, async () => {
  token = token || await accessToken(userId);
  const have = db.prepare('SELECT * FROM page_file_dirs WHERE page_id=?').get(ctx.page.id);
  if (have) {
    if (have.user_id !== userId) throw err('Les fichiers de cette ligne sont sur le Google Drive d’un autre compte.', 403);
    try { const f = await dcall(token, 'GET', `${API}/files/${have.drive_id}?fields=id,trashed`); if (!f.trashed) return have; }
    catch (e) { if (e.drive !== 404) throw e; }
    db.prepare('DELETE FROM page_file_dirs WHERE page_id=?').run(ctx.page.id);
  }
  const root = await sharedFolder(token, userId, 'pf-root', 'DeepWell Fichiers', null);
  const base = await sharedFolder(token, userId, `pf-db:${ctx.db.id}`, cleanName(ctx.db.title, 'Base'), root);
  const id = await createFolder(token, cleanName(ctx.page.title, 'Sans titre'), base);
  db.prepare('INSERT INTO page_file_dirs(page_id,user_id,drive_id,created_at) VALUES(?,?,?,?)').run(ctx.page.id, userId, id, now());
  return db.prepare('SELECT * FROM page_file_dirs WHERE page_id=?').get(ctx.page.id);
});

/** Avant une suppression définitive : les dossiers Drive des lignes partent à la corbeille de Drive (récupérable). */
export function pageFilesDeleting(pageId) {
  const ids = db.prepare(`WITH RECURSIVE d(id,depth) AS (SELECT ?1,0 UNION ALL SELECT p.id,d.depth+1 FROM pages p JOIN d ON p.parent_id=d.id WHERE d.depth<8) SELECT id FROM d`).all(pageId).map((r) => r.id);
  for (const id of ids) { const r = db.prepare('SELECT user_id,drive_id FROM page_file_dirs WHERE page_id=?').get(id); if (r) enqueueJob('school.trash', { user_id: r.user_id, drive_id: r.drive_id }); }
}

export const pageFilesRouter = express.Router();
pageFilesRouter.use(requireAuth);

function need(req, pageId, level) {
  if (!can(accessFor(req.user, pageId), level)) throw err('Page introuvable', 404);
  const ctx = filesContext(pageId);
  if (!ctx) throw err('L’option « Fichiers » n’est pas activée pour cette base (Réglages de la base).', 409);
  return ctx;
}
const needDrive = (req) => { if (!hasDrive(req.user.id)) throw err('Connectez Google Drive dans Réglages → Google Drive.', 400); };

pageFilesRouter.get('/pages/:id', wrap(async (req, res) => {
  const role = accessFor(req.user, req.params.id);
  if (!role) return res.status(404).json({ error: 'Page introuvable' });
  if (!filesContext(req.params.id)) return res.json({ applicable: false });
  const dir = db.prepare('SELECT drive_id FROM page_file_dirs WHERE page_id=?').get(req.params.id);
  res.json({ applicable: true, drive_connected: hasDrive(req.user.id), folder: !!dir, editable: can(role, 'edit'),
    files: db.prepare('SELECT * FROM page_files WHERE page_id=? ORDER BY created_at').all(req.params.id).map(row) });
}));

pageFilesRouter.post('/pages/:id/upload-session', wrap(async (req, res) => {
  const ctx = need(req, req.params.id, 'edit'); needDrive(req);
  const token = await accessToken(req.user.id), dir = await ensureFolder(req.user.id, ctx, token);
  res.json({ token, expires_in: 3000, folder_id: dir.drive_id });
}));

/** Le navigateur annonce un fichier qu'il vient d'envoyer : le serveur vérifie auprès de Drive avant d'enregistrer. */
pageFilesRouter.post('/pages/:id/files', wrap(async (req, res) => {
  const ctx = need(req, req.params.id, 'edit'); needDrive(req);
  const driveId = String(req.body?.drive_id || '');
  if (!/^[\w-]{10,}$/.test(driveId)) throw err('Identifiant Drive invalide');
  const token = await accessToken(req.user.id), dir = await ensureFolder(req.user.id, ctx, token);
  const f = await dcall(token, 'GET', `${API}/files/${driveId}?fields=id,name,mimeType,size,parents,trashed`);
  if (f.trashed || !f.parents?.includes(dir.drive_id)) throw err('Ce fichier n’est pas dans le dossier de la ligne.', 409);
  db.prepare('INSERT INTO page_files(id,page_id,drive_id,name,mime,size,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(page_id,drive_id) DO NOTHING')
    .run(uid(), req.params.id, f.id, String(f.name || 'Document').slice(0, 255), f.mimeType || '', Number(f.size) || 0, now());
  res.json(row(db.prepare('SELECT * FROM page_files WHERE page_id=? AND drive_id=?').get(req.params.id, f.id)));
}));

pageFilesRouter.patch('/files/:fid', wrap(async (req, res) => {
  const f = db.prepare('SELECT * FROM page_files WHERE id=?').get(req.params.fid);
  if (!f) throw err('Fichier introuvable', 404);
  need(req, f.page_id, 'edit');
  const name = cleanName(req.body?.name, '');
  if (!name) throw err('Nom invalide');
  db.prepare('UPDATE page_files SET name=? WHERE id=?').run(name, f.id);
  res.json({ ok: true, name, synced: await attempt('school.rename_file', { user_id: req.user.id, drive_id: f.drive_id, name }) });
}));

pageFilesRouter.delete('/files/:fid', wrap(async (req, res) => {
  const f = db.prepare('SELECT * FROM page_files WHERE id=?').get(req.params.fid);
  if (!f) throw err('Fichier introuvable', 404);
  need(req, f.page_id, 'edit');
  db.prepare('DELETE FROM page_files WHERE id=?').run(f.id);
  res.json({ ok: true, synced: await attempt('school.trash', { user_id: req.user.id, drive_id: f.drive_id }) }); // corbeille de Drive : récupérable
}));
