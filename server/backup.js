import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import { db, BACKUP_DIR, UPLOAD_DIR, getSetting, setSetting } from './db.js';

const KEEP = Number(process.env.BACKUP_KEEP || 14);
const INTERVAL_H = Number(process.env.BACKUP_INTERVAL_HOURS || 24);
const FILES_MIRROR = path.join(BACKUP_DIR, 'uploads');
const KEEP_PREDEPLOY = 3; // sauvegardes « avant déploiement » conservées en local (les plus anciennes sont supprimées)

// Suivi des sauvegardes déjà envoyées sur Drive : une sauvegarde locale n'est jamais supprimée tant qu'elle n'y est pas (si l'envoi Drive est activé).
db.exec('CREATE TABLE IF NOT EXISTS backup_drive(name TEXT PRIMARY KEY, drive_id TEXT, at INTEGER NOT NULL)');
export const markOnDrive = (name, driveId) => db.prepare('INSERT OR REPLACE INTO backup_drive(name,drive_id,at) VALUES(?,?,?)').run(name, driveId || null, Date.now());
const onDrive = (name) => !!db.prepare('SELECT 1 FROM backup_drive WHERE name=?').get(name);
/** Nombre de sauvegardes régulières gardées en local (réglage « backup_keep_local », défaut = 14, minimum 2). */
const keepLocal = () => Math.max(2, Math.min(60, Number(getSetting('backup_keep_local', String(KEEP))) || KEEP));

export function listBackups() {
  return fs.readdirSync(BACKUP_DIR).filter((f) => /^deepwell-.*\.db\.gz$/.test(f)).sort().reverse()
    .map((name) => { const st = fs.statSync(path.join(BACKUP_DIR, name)); return { name, size: st.size, created_at: st.mtimeMs, predeploy: name.startsWith('deepwell-predeploy-'), on_drive: onDrive(name) }; });
}

/** La sauvegarde la PLUS RÉCENTE (par date), quel que soit son type. listBackups() trie par nom : « deepwell-predeploy-… » passe avant les régulières, donc [0] n'est pas forcément la dernière. */
export const lastBackup = () => listBackups().reduce((a, b) => (!a || b.created_at > a.created_at ? b : a), null);

/**
 * Sauvegarde cohérente à chaud : instantané SQLite (VACUUM INTO) compressé en .gz,
 * + copie incrémentale du dossier uploads vers backups/uploads (jamais d'écrasement : les fichiers sont immuables).
 */
export async function createBackup(opts = {}) { // retient la cause d'un échec (sauvegarde manuelle, planifiée ou avant déploiement) pour l'alerte et l'état du serveur
  try {
    const r = await runBackup(opts);
    // contrôle automatique de la sauvegarde qui vient d'être faite : un fichier illisible est signalé tout de suite, pas le jour où on en aurait besoin
    let verified = true, msg = '';
    try { await verifyBackup(r.name, { strictPages: false }); } catch (e) { verified = false; msg = String(e.message).slice(0, 200); }
    setSetting('backup_last_check', JSON.stringify({ name: r.name, at: Date.now(), ok: verified, msg }));
    setSetting('backup_last_error', verified ? '' : JSON.stringify({ at: Date.now(), msg: `Sauvegarde créée mais non conforme : ${msg}` }));
    return { ...r, verified };
  }
  catch (e) { try { setSetting('backup_last_error', JSON.stringify({ at: Date.now(), msg: String(e.code ? `${e.code} : ${e.message}` : e.message).slice(0, 240) })); } catch { /* ignoré */ } throw e; }
}
async function runBackup({ tag = '' } = {}) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const tmp = path.join(BACKUP_DIR, `tmp-${stamp}.db`);
  const out = path.join(BACKUP_DIR, `deepwell-${tag ? tag + '-' : ''}${stamp}.db.gz`);
  db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  await pipeline(fs.createReadStream(tmp), zlib.createGzip({ level: 6 }), fs.createWriteStream(out));
  fs.rmSync(tmp);
  let copied = 0, failed = 0;
  if (getSetting('backup_mirror_uploads', '1') === '1') { // copie des fichiers téléversés (désactivable pour gagner de la place : voir Réglages → Mises à jour)
    fs.mkdirSync(FILES_MIRROR, { recursive: true });
    for (const e of fs.readdirSync(UPLOAD_DIR, { withFileTypes: true })) {
      if (!e.isFile()) continue; // un sous-dossier ne doit pas faire échouer toute la sauvegarde
      const dest = path.join(FILES_MIRROR, e.name);
      if (fs.existsSync(dest)) continue;
      try { fs.copyFileSync(path.join(UPLOAD_DIR, e.name), dest); copied++; } catch (err) { failed++; if (err.code === 'ENOSPC') throw err; } // disque plein : on le signale ; un fichier illisible n'empêche pas le reste
    }
  }
  pruneBackups();
  return { name: path.basename(out), size: fs.statSync(out).size, filesCopied: copied, filesFailed: failed };
}

/** Rotation : « avant déploiement » = les 3 dernières ; régulières = le réglage ; avec l'envoi Drive activé, on ne supprime que ce qui est déjà sur Drive. */
export function pruneBackups() {
  const all = listBackups(), viaDrive = getSetting('backup_to_drive', '0') === '1';
  const drop = [...all.filter((b) => b.predeploy).slice(KEEP_PREDEPLOY), ...all.filter((b) => !b.predeploy).slice(keepLocal())];
  for (const b of drop) { if (viaDrive && !b.on_drive) continue; fs.rmSync(path.join(BACKUP_DIR, b.name), { force: true }); }
}

/** Vérifie qu'une sauvegarde est lisible : décompression, ouverture SQLite en lecture seule, PRAGMA integrity_check = ok, tables présentes. */
export async function verifyBackup(name, { strictPages = true } = {}) {
  const p = backupPath(name); if (!p) throw new Error('Sauvegarde introuvable');
  const tmp = path.join(BACKUP_DIR, `verify-${Date.now()}.db`);
  try {
    await pipeline(fs.createReadStream(p), zlib.createGunzip(), fs.createWriteStream(tmp));
    const v = new DatabaseSync(tmp, { readOnly: true });
    try {
      const res = v.prepare('PRAGMA integrity_check').all().map((r) => Object.values(r)[0]);
      if (res.length !== 1 || res[0] !== 'ok') throw new Error(`Contrôle d’intégrité échoué : ${res.slice(0, 3).join(' ; ')}`);
      const n = v.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get().n;
      const pages = v.prepare("SELECT count(*) AS n FROM pages").get().n, pagesNow = db.prepare('SELECT count(*) AS n FROM pages').get().n;
      if (n < 5 || (strictPages ? pages !== pagesNow : (pages === 0 && pagesNow > 0))) throw new Error(`Contenu incohérent (tables : ${n}, pages : ${pages} au lieu de ${pagesNow})`);
      return { ok: true, tables: n, pages };
    } finally { v.close(); }
  } finally { fs.rmSync(tmp, { force: true }); }
}

export function backupPath(name) {
  if (!/^deepwell-[\w.-]+\.db\.gz$/.test(name)) return null;
  const p = path.join(BACKUP_DIR, name);
  return fs.existsSync(p) ? p : null;
}

export function startScheduler(onDone = () => {}) {
  const tick = async () => {
    if (getSetting('backup_enabled', '1') !== '1') return;
    const last = lastBackup()?.created_at || 0;
    if (Date.now() - last < INTERVAL_H * 3600 * 1000) return;
    try { const r = await createBackup(); console.log(`[backup] ${r.name} (${r.size} octets)`); await onDone(r); }
    catch (e) { console.error('[backup] échec :', e.message); }
  };
  setTimeout(tick, 15_000).unref();
  setInterval(tick, 30 * 60 * 1000).unref();
}
