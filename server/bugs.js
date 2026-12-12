/**
 * Signalements de bugs : n'importe quel compte peut en déposer (DeepWell ou PDM via la clé d'intégration) ; l'administrateur les lit
 * dans Réglages → Administration → Signalements, et peut copier un export Markdown structuré à coller tel quel à Claude
 * (page, version, navigateur, erreurs JavaScript récentes, étapes). Rien n'est envoyé à l'extérieur.
 */
import crypto from 'node:crypto';
import express from 'express';
import { db } from './db.js';
import { requireAuth, requireAdmin } from './auth.js';
import { pdmConfig } from './pdm.js';

db.exec(`CREATE TABLE IF NOT EXISTS bug_reports(
  id TEXT PRIMARY KEY, app TEXT NOT NULL DEFAULT 'deepwell', user_id TEXT, user_name TEXT, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '', user_agent TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '', errors TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL)`);
const cut = (v, n) => String(v ?? '').slice(0, n);
const STATUS = new Set(['open', 'fixed', 'wontfix']);

function insert(b, user, app) {
  const title = cut(b?.title, 200).trim();
  if (!title) return { error: 'Titre requis' };
  const errors = Array.isArray(b?.errors) ? b.errors.slice(-20).map((e) => cut(e, 600)) : [];
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO bug_reports(id,app,user_id,user_name,title,description,url,user_agent,version,errors,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, app, user?.id ?? null, cut(user?.name, 100), title, cut(b?.description, 8000), cut(b?.url, 500), cut(b?.user_agent, 300), cut(b?.version, 40), JSON.stringify(errors), 'open', Date.now());
  return { id };
}
const rowOut = (r) => ({ ...r, errors: (() => { try { return JSON.parse(r.errors); } catch { return []; } })() });
const list = (status) => db.prepare(`SELECT * FROM bug_reports ${status && STATUS.has(status) ? 'WHERE status=?' : ''} ORDER BY created_at DESC LIMIT 300`).all(...(status && STATUS.has(status) ? [status] : [])).map(rowOut);

/** Export Markdown lisible par Claude. */
export function bugsMarkdown(rows) {
  if (!rows.length) return '# Signalements de bugs\n\nAucun signalement ouvert.\n';
  return '# Signalements de bugs\n\n' + rows.map((r, i) => [
    `## ${i + 1}. ${r.title}  _(${r.app}, ${r.status}, ${new Date(r.created_at).toISOString().slice(0, 16).replace('T', ' ')} UTC)_`,
    r.user_name ? `- Signalé par : ${r.user_name}` : null, r.url ? `- Page : ${r.url}` : null, r.version ? `- Version : ${r.version}` : null, r.user_agent ? `- Navigateur : ${r.user_agent}` : null,
    r.description ? `\n${r.description}` : null,
    r.errors.length ? '\nErreurs récentes :\n```\n' + r.errors.join('\n') + '\n```' : null, `- id : ${r.id}`,
  ].filter(Boolean).join('\n')).join('\n\n') + '\n';
}

export const bugsRouter = express.Router();
bugsRouter.post('/', requireAuth, (req, res) => { const r = insert(req.body, req.user, 'deepwell'); r.error ? res.status(400).json(r) : res.json(r); });
bugsRouter.get('/', requireAuth, requireAdmin, (req, res) => res.json({ reports: list(req.query.status) }));
bugsRouter.get('/export.md', requireAuth, requireAdmin, (req, res) => res.type('text/markdown; charset=utf-8').send(bugsMarkdown(list(req.query.status || 'open'))));
bugsRouter.patch('/:id', requireAuth, requireAdmin, (req, res) => {
  if (!STATUS.has(req.body?.status)) return res.status(400).json({ error: 'Statut invalide' });
  db.prepare('UPDATE bug_reports SET status=? WHERE id=?').run(req.body.status, req.params.id); res.json({ ok: true });
});
/** Supprime d'un coup les signalements déjà copiés vers Claude (ids reçus du client, 200 au plus). */
bugsRouter.post('/delete-many', requireAuth, requireAdmin, (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).filter((x) => typeof x === 'string').slice(0, 200);
  const del = db.prepare('DELETE FROM bug_reports WHERE id=?'); let n = 0;
  for (const id of ids) n += Number(del.run(id).changes);
  res.json({ ok: true, deleted: n });
});
bugsRouter.delete('/:id', requireAuth, requireAdmin, (req, res) => { db.prepare('DELETE FROM bug_reports WHERE id=?').run(req.params.id); res.json({ ok: true }); });

/** Côté PDM (serveur à serveur) */
export const bugsIntegration = express.Router();
bugsIntegration.post('/', (req, res) => {
  const cfg = pdmConfig(), got = Buffer.from(String(req.get('X-PDM-Key') || '')), want = Buffer.from(cfg?.key || '');
  if (!cfg || got.length !== want.length || !crypto.timingSafeEqual(got, want)) return res.status(401).json({ error: 'Clé refusée' });
  const u = db.prepare('SELECT id,name FROM users WHERE id=?').get(String(req.body?.user_id || ''));
  const r = insert(req.body, u || null, 'pdm'); r.error ? res.status(400).json(r) : res.json(r);
});
