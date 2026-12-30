/**
 * Rapport serveur dans Google Drive : un fichier Markdown « DeepWell - rapport serveur » tenu à jour automatiquement
 * (à chaque alerte qui apparaît ou disparaît, puis toutes les 6 h) pour pouvoir être lu sans passer par l'administrateur.
 * Rien n'est exposé sur internet : le fichier vit dans le Drive de l'administrateur qui l'active (permission « drive.file » déjà utilisée pour les sauvegardes).
 */
import express from 'express';
import crypto from 'node:crypto';
import { db, getSetting, setSetting } from './db.js';
import { requireAuth, requireAdmin } from './auth.js';
import './incidents.js'; // crée les tables metrics et incidents
import { healthSnapshot } from './status.js';
import { lastBackup } from './backup.js';
import { accessToken, hasDrive, driveConfigured } from './drive.js';

const NAME = 'DeepWell - rapport serveur.md', FOLDER = 'DeepWell Rapports', DRIVE = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
const fmt = (t) => (t ? new Intl.DateTimeFormat('fr-BE', { timeZone: 'Europe/Brussels', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(t)) : '—');
const dur = (ms) => { const m = Math.round(ms / 60_000); return m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} j`; };
const clean = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const LV = { 1: 'info', 2: 'important', 3: 'grave' };

/** Texte du rapport (fonction pure à partir des données passées, testée). */
export function buildReport({ snap, active = [], incidents = [], stats = null, backup = null, at = Date.now(), reason = '' } = {}) {
  const L = [];
  L.push('# DeepWell — rapport serveur', '', `Mis à jour : ${fmt(at)} (heure de Bruxelles)${reason ? ` — ${reason}` : ''}`, '');
  L.push('## État actuel', '');
  if (snap) {
    L.push('| Mesure | Valeur |', '|---|---|',
      `| Processeur (charge de la machine) | ${snap.load1 ?? '—'} sur ${snap.cores ?? '—'} cœurs (${snap.cpu_pct ?? '—'} %) |`,
      `| Mémoire de la machine | ${snap.mem_pct ?? '—'} % utilisée |`,
      `| Mémoire de DeepWell | ${snap.rss_mb ?? '—'} Mo |`,
      `| Disque des données libre | ${snap.disk_free_pct ?? '—'} % |`,
      `| Retard de réactivité | ${snap.lag_ms ?? '—'} ms |`,
      `| Requêtes (10 min) | ${snap.req_n ?? 0}, dont ${snap.req_5xx ?? 0} erreur(s) serveur, 95 % sous ${snap.p95_ms ?? 0} ms |`,
      `| Tâches en échec (24 h) | ${snap.failed_jobs ?? 0} |`);
  } else L.push('Aucun relevé.');
  L.push('', '## Alertes en cours', '');
  L.push(...(active.length ? active.map((a) => `- **${clean(a.title)}** — depuis ${fmt(a.since)} (${dur(at - a.since)})`) : ['Aucune alerte : tout est normal.']));
  L.push('', '## Incidents des 7 derniers jours', '');
  if (incidents.length) {
    L.push('| Début | Fin | Gravité | Problème | Cause probable |', '|---|---|---|---|---|');
    for (const i of incidents) L.push(`| ${fmt(i.started)} | ${i.ended ? fmt(i.ended) : 'en cours'} | ${LV[i.level] || i.level} | ${clean(i.title)} | ${clean(i.cause).slice(0, 220) || '—'} |`);
  } else L.push('Aucun incident.');
  if (stats && stats.n) {
    L.push('', '## Résumé des dernières 24 h', '', `Sur ${stats.n} relevés (un par minute) :`, '',
      `- Processeur : moyenne ${stats.cpu_avg} %, pic ${stats.cpu_max} %`, `- Mémoire de la machine : pic ${stats.mem_max} %`, `- Mémoire de DeepWell : pic ${stats.rss_max} Mo`,
      `- Retard de réactivité : pic ${stats.lag_max} ms`, `- Disque : ${stats.disk_last ?? '—'} % plein`, `- Erreurs serveur : ${stats.e5xx} au total`);
  }
  L.push('', '## Sauvegardes', '', backup ? `Dernière sauvegarde : ${fmt(backup.created_at)} (il y a ${dur(at - backup.created_at)}).` : 'Aucune sauvegarde.');
  return L.join('\n') + '\n';
}

const stats24 = (at) => {
  const r = db.prepare('SELECT COUNT(*) n, AVG(cpu) ca, MAX(cpu) cm, MAX(mem) mm, MAX(rss) rm, MAX(lag) lm, SUM(e5xx) e FROM metrics WHERE at>?').get(at - 86400_000);
  const d = db.prepare('SELECT disk FROM metrics ORDER BY at DESC LIMIT 1').get();
  return { n: r.n, cpu_avg: Math.round(r.ca ?? 0), cpu_max: Math.round(r.cm ?? 0), mem_max: Math.round(r.mm ?? 0), rss_max: Math.round(r.rm ?? 0), lag_max: Math.round(r.lm ?? 0), e5xx: r.e ?? 0, disk_last: d?.disk ?? null };
};
export function currentReport(reason = '', at = Date.now()) {
  let state = {}; try { state = JSON.parse(getSetting('alerts_state', '{}')) || {}; } catch { /* ignoré */ }
  return buildReport({
    snap: (() => { try { return healthSnapshot(); } catch { return null; } })(), at, reason, backup: lastBackup(), stats: stats24(at),
    active: Object.values(state).map((s) => ({ title: s.title, since: s.since })),
    incidents: db.prepare('SELECT level,title,cause,started,ended FROM incidents WHERE started>? ORDER BY started DESC LIMIT 30').all(at - 7 * 86400_000),
  });
}

let busy = false, lastAt = 0;
async function findOrCreate(H) {
  const known = getSetting('report_drive_file', '');
  if (known) { const r = await fetch(`${DRIVE}/files/${known}?fields=id,trashed`, { headers: H }); if (r.ok && !(await r.json()).trashed) return known; }
  const q = (s) => encodeURIComponent(s);
  let folder = (await (await fetch(`${DRIVE}/files?q=${q(`name='${FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`)}&fields=files(id)`, { headers: H })).json()).files?.[0]?.id;
  if (!folder) folder = (await (await fetch(`${DRIVE}/files`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder' }) })).json()).id;
  const f = (await (await fetch(`${DRIVE}/files?q=${q(`name='${NAME}' and '${folder}' in parents and trashed=false`)}&fields=files(id)`, { headers: H })).json()).files?.[0]?.id;
  if (f) return f;
  const b = `dw${crypto.randomBytes(8).toString('hex')}`;
  const r = await fetch(`${UP}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { ...H, 'Content-Type': `multipart/related; boundary=${b}` },
    body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: NAME, parents: [folder], mimeType: 'text/markdown' })}\r\n--${b}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n# DeepWell — rapport serveur\r\n\r\n(création)\r\n--${b}--` });
  const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || 'Création du fichier impossible');
  return j.id;
}
/** Met à jour le fichier dans Drive. `force` ignore la limite d'une écriture par minute. Ne lève jamais d'erreur : l'état est gardé dans les réglages. */
export async function syncReport(reason = '', { force = false } = {}) {
  if (getSetting('report_drive', '0') !== '1' || busy || (!force && Date.now() - lastAt < 60_000)) return false;
  const uid = getSetting('report_drive_user', ''); if (!uid || !hasDrive(uid)) return false;
  busy = true;
  try {
    const H = { Authorization: `Bearer ${await accessToken(uid)}` }, id = await findOrCreate(H);
    const r = await fetch(`${UP}/files/${id}?uploadType=media&fields=id`, { method: 'PATCH', headers: { ...H, 'Content-Type': 'text/markdown; charset=UTF-8' }, body: currentReport(reason) });
    if (!r.ok) throw new Error((await r.json()).error?.message || `Drive ${r.status}`);
    setSetting('report_drive_file', id); setSetting('report_drive_last', JSON.stringify({ at: Date.now(), ok: true })); lastAt = Date.now(); return true;
  } catch (e) { setSetting('report_drive_last', JSON.stringify({ at: Date.now(), ok: false, error: String(e.message).slice(0, 200) })); lastAt = Date.now(); return false; }
  finally { busy = false; }
}
/** Rafraîchit toutes les 6 h ; les alertes appellent syncReport directement. */
export function startReportSync() { return setInterval(() => syncReport('mise à jour régulière').catch(() => {}), 6 * 3600_000).unref(); }

export const reportRouter = express.Router();
reportRouter.use(requireAuth, requireAdmin);
const stateOf = (req) => { let last = null; try { last = JSON.parse(getSetting('report_drive_last', '') || 'null'); } catch { /* ignoré */ } return { enabled: getSetting('report_drive', '0') === '1', mine: getSetting('report_drive_user', '') === String(req.user.id), configured: driveConfigured(), drive: hasDrive(req.user.id), last }; };
reportRouter.get('/', (req, res) => res.json(stateOf(req)));
reportRouter.get('/preview', (_req, res) => res.type('text/markdown; charset=utf-8').send(currentReport('aperçu')));
reportRouter.post('/', async (req, res) => {
  if (req.body?.enabled) {
    if (!hasDrive(req.user.id)) return res.status(400).json({ error: 'Connecte d’abord ton Google Drive (Réglages › Sauvegardes).' });
    setSetting('report_drive', '1'); setSetting('report_drive_user', String(req.user.id)); setSetting('report_drive_file', '');
    await syncReport('activation', { force: true });
  } else setSetting('report_drive', '0');
  res.json(stateOf(req));
});
reportRouter.post('/sync', async (req, res) => { await syncReport('demandé manuellement', { force: true }); res.json(stateOf(req)); });
