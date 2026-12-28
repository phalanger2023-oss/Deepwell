/**
 * Historique du serveur et fiches d'incident (administrateur).
 *  - `metrics` : un relevé par minute pendant 7 jours (processeur, mémoire, disque, réactivité, requêtes, tâches en échec).
 *  - `incidents` : chaque problème détecté par alerts.js, avec sa cause probable, ses chiffres au moment de l'apparition, son début et sa fin.
 *  - API (montée sous /api/admin/status) : relevés d'une période, liste des incidents, fiche d'un incident.
 */
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { db, DATA_DIR, BACKUP_DIR, UPLOAD_DIR, getSetting } from './db.js';
import { requireAuth, requireAdmin } from './auth.js';

db.exec(`CREATE TABLE IF NOT EXISTS metrics(at INTEGER PRIMARY KEY, cpu REAL, mem REAL, rss REAL, lag REAL, disk REAL, req INTEGER, p95 REAL, e5xx INTEGER, failed INTEGER);
CREATE TABLE IF NOT EXISTS incidents(id TEXT PRIMARY KEY, key TEXT NOT NULL, level INTEGER NOT NULL DEFAULT 1, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', cause TEXT NOT NULL DEFAULT '', started INTEGER NOT NULL, ended INTEGER, snap TEXT);
CREATE INDEX IF NOT EXISTS incidents_started ON incidents(started)`);

const KEEP_MS = 7 * 86400_000;
const SERIES = ['cpu', 'mem', 'rss', 'lag', 'disk', 'req', 'p95', 'e5xx', 'failed'];

/** Enregistre un relevé à partir d'un instantané (healthSnapshot). */
export function sampleMetrics(s, at = Date.now()) {
  const at1 = Math.floor(at / 60_000) * 60_000;
  db.prepare('INSERT OR REPLACE INTO metrics(at,cpu,mem,rss,lag,disk,req,p95,e5xx,failed) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(at1, s.cpu_pct ?? null, s.mem_pct ?? null, s.rss_mb ?? null, s.lag_ms ?? null, s.disk_free_pct == null ? null : Math.round((100 - s.disk_free_pct) * 10) / 10, s.req_n ?? null, s.p95_ms ?? null, s.req_5xx ?? null, s.failed_jobs ?? null);
}
export const pruneMetrics = (at = Date.now()) => db.prepare('DELETE FROM metrics WHERE at<?').run(at - KEEP_MS).changes;

/** Lance le relevé (1 / min) et le nettoyage (1 / h). `snap` = healthSnapshot. */
export function startSampler(snap) {
  const go = () => { try { sampleMetrics(snap()); } catch (e) { console.error('[relevés]', e.message); } };
  setTimeout(go, 20_000).unref(); setInterval(go, 60_000).unref();
  setInterval(() => { try { pruneMetrics(); db.exec('PRAGMA optimize'); db.exec('PRAGMA wal_checkpoint(PASSIVE)'); } catch { /* ignoré */ } }, 3600_000).unref(); // entretien horaire : statistiques des index à jour, journal WAL ramené à une taille raisonnable
}

/** Relevés d'une période, réduits à `max` points (le maximum de chaque tranche : on voit les pics). */
export function history(from, to, max = 200) {
  const rows = db.prepare('SELECT * FROM metrics WHERE at>=? AND at<=? ORDER BY at').all(from, to);
  if (rows.length <= max) return rows;
  const step = Math.ceil(rows.length / max), out = [];
  for (let i = 0; i < rows.length; i += step) {
    const g = rows.slice(i, i + step), o = { at: g[0].at };
    for (const k of SERIES) { const v = g.map((r) => r[k]).filter((x) => x != null); o[k] = v.length ? Math.max(...v) : null; }
    out.push(o);
  }
  return out;
}

// ---------- cause probable ----------
const dirSize = (d) => { let n = 0; try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); n += e.isDirectory() ? dirSize(f) : (fs.statSync(f, { throwIfNoEntry: false })?.size || 0); } } catch { /* absent */ } return n; };
const mo = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} Go` : `${Math.round(n / 1e6)} Mo`);
const routes = (l, f) => (l || []).map(f).join(' ; ');

/** Explication lisible d'un problème (fonction pure sauf pour les tailles de dossiers et le journal de connexion). */
export function causeOf(key, s, { at = Date.now(), lastBackupAt = null } = {}) {
  const machine = s.cores ? `Charge de la machine : ${s.load1} pour ${s.cores} cœur${s.cores > 1 ? 's' : ''} (${s.cpu_pct} %).` : '';
  switch (key) {
    case 'disk': {
      const dbf = process.env.DB_PATH || path.join(DATA_DIR, 'deepwell.db');
      const sz = { sauvegardes: dirSize(BACKUP_DIR), 'fichiers téléversés': dirSize(UPLOAD_DIR), base: (fs.statSync(dbf, { throwIfNoEntry: false })?.size || 0) };
      let tot = 0, free = 0; try { const f = fs.statfsSync(DATA_DIR); tot = f.blocks * f.bsize; free = f.bavail * f.bsize; } catch { /* ignoré */ }
      const mine = Object.values(sz).reduce((a, b) => a + b, 0), other = tot ? Math.max(0, tot - free - mine) : 0;
      return `Disque : ${mo(free)} libres sur ${mo(tot)}. DeepWell occupe ${Object.entries(sz).map(([k, v]) => `${k} ${mo(v)}`).join(', ')}.${other > mine ? ` Le reste (${mo(other)}) n’est pas à DeepWell : système, images Docker, autres applications.` : ''}`;
    }
    case 'errors': return `${s.req_5xx} requêtes en erreur en 10 min. Routes en cause : ${routes(s.err_top, (r) => `${r.url} ×${r.n}`) || 'inconnues'}.`;
    case 'slow': {
      const own = s.lag_ms > 100 ? 'DeepWell lui-même est saturé.' : (s.cpu_pct >= 100 ? 'DeepWell est peu chargé : un autre programme de la machine consomme le processeur.' : '');
      return `${own} ${machine} Retard de Node ${s.lag_ms} ms, 95 % des requêtes sous ${s.p95_ms} ms.${s.slow_top?.length ? ` Les plus lentes : ${routes(s.slow_top, (r) => `${r.url} ${r.max_ms} ms`)}.` : ''}`.trim();
    }
    case 'backup': {
      let err = ''; try { const e = JSON.parse(getSetting('backup_last_error', '') || 'null'); if (e?.msg) err = ` Dernière erreur : ${e.msg}.`; } catch { /* ignoré */ }
      return `${lastBackupAt ? `Dernière sauvegarde il y a ${Math.round((at - lastBackupAt) / 3600_000)} h.` : 'Aucune sauvegarde.'}${err || ' Aucune erreur enregistrée : la sauvegarde automatique ne s’est peut-être pas lancée (serveur redémarré ou arrêté).'} Disque libre : ${s.disk_free_pct ?? '?'} %.`;
    }
    case 'memory': return `DeepWell utilise ${s.rss_mb} Mo (${s.rss_pct} % de la mémoire). Mémoire de la machine utilisée : ${s.mem_pct} %.`;
    case 'jobs': return `Tâches en échec sur 24 h : ${routes(s.failed_top, (x) => `${x.type} ×${x.n}${x.error ? ` (${String(x.error).slice(0, 80)})` : ''}`) || 'voir la page Serveur'}.`;
    case 'logins': {
      const top = db.prepare("SELECT ip, COUNT(*) n FROM connection_log WHERE kind='login_fail' AND at>? GROUP BY ip ORDER BY n DESC LIMIT 3").all(at - 3600_000);
      return `Connexions échouées sur 1 h, par adresse : ${top.map((r) => `${r.ip || '?'} ×${r.n}`).join(' ; ') || 'inconnues'}.`;
    }
    default: return '';
  }
}

export function openIncident({ key, level, title, body }, snap, cause, at = Date.now()) {
  const id = `${at.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  db.prepare('INSERT INTO incidents(id,key,level,title,body,cause,started,snap) VALUES(?,?,?,?,?,?,?,?)').run(id, key, level, title, body || '', cause || '', at, JSON.stringify(snap || {}));
  return id;
}
export const closeIncident = (id, at = Date.now()) => { if (id) db.prepare('UPDATE incidents SET ended=? WHERE id=? AND ended IS NULL').run(at, id); };

export const incidentsRouter = express.Router();
incidentsRouter.use(requireAuth, requireAdmin);
const num = (v, d) => (Number.isFinite(Number(v)) && v !== undefined && v !== '' ? Number(v) : d);
incidentsRouter.get('/history', (req, res) => {
  const to = num(req.query.to, Date.now()), from = Math.max(to - KEEP_MS, num(req.query.from, to - 6 * 3600_000));
  res.json({ from, to, points: history(from, to), since: db.prepare('SELECT MIN(at) m FROM metrics').get().m });
});
incidentsRouter.get('/incidents', (_req, res) => res.json(db.prepare('SELECT id,key,level,title,started,ended FROM incidents ORDER BY started DESC LIMIT 30').all()));
incidentsRouter.get('/incidents/:id', (req, res) => {
  const i = db.prepare('SELECT * FROM incidents WHERE id=?').get(String(req.params.id));
  if (!i) return res.status(404).json({ error: 'Incident introuvable' });
  let snap = {}; try { snap = JSON.parse(i.snap || '{}'); } catch { /* ignoré */ }
  res.json({ ...i, snap });
});
