/**
 * Alertes serveur par notification (administrateur) : disque, lenteur/erreurs, sauvegarde, redémarrage inattendu, tâches en échec,
 * tentatives de connexion répétées. Une notification à l'apparition du problème, une au retour à la normale, un rappel après 24 h s'il dure.
 */
import { db, now, getSetting, setSetting } from './db.js';
import { notifyAdmins } from './push.js';
import { healthSnapshot } from './status.js';
import { lastBackup } from './backup.js';
import { syncReport } from './report.js';
import { causeOf, openIncident, closeIncident, startSampler } from './incidents.js';

const H = 3600_000;
/** Problèmes actifs pour un instantané donné (fonction pure, testée). */
/** Dernière erreur de sauvegarde connue (cause probable : disque plein, droits…). */
const backupErr = () => { try { const e = JSON.parse(getSetting('backup_last_error', '') || 'null'); return e?.msg ? ` Dernière erreur : ${e.msg}` : ''; } catch { return ''; } };
export function evaluate(s, { lastBackupAt = null, backupOn = true, failedLogins = 0, at = Date.now() } = {}) {
  const out = [];
  const add = (key, level, title, body) => out.push({ key, level, title, body });
  if (s.disk_free_pct != null && s.disk_free_pct < 15) add('disk', s.disk_free_pct < 5 ? 3 : 2, `💾 Disque presque plein : ${s.disk_free_pct} % libre`, 'Les sauvegardes, les fichiers et la base risquent de ne plus pouvoir s’écrire. Libère de la place (anciennes sauvegardes, fichiers inutiles).');
  if (s.req_5xx >= 5) add('errors', 3, `⚠️ Le serveur répond par des erreurs (${s.req_5xx} en 10 min)`, 'Plusieurs requêtes échouent côté serveur. Regarde la page Statut des réglages.');
  if ((s.req_n >= 20 && s.p95_ms > 2000) || s.lag_ms > 300) add('slow', 2, '🐌 Serveur lent', s.lag_ms > 300 ? `Le serveur est saturé (retard de ${s.lag_ms} ms).` : `95 % des requêtes mettent moins de ${s.p95_ms} ms, c’est anormalement long.`);
  if (backupOn && (lastBackupAt == null || at - lastBackupAt > 36 * H)) add('backup', 3, '🗄️ Sauvegarde trop ancienne', lastBackupAt == null ? 'Aucune sauvegarde n’existe.' : `La dernière a ${Math.round((at - lastBackupAt) / H)} h. Elle devrait se faire chaque jour.${backupErr()}`);
  if (s.rss_pct > 70) add('memory', 2, `🧠 Mémoire presque saturée (${s.rss_pct} %)`, 'DeepWell utilise beaucoup de mémoire : un redémarrage peut aider.');
  if (s.failed_jobs >= 5) add('jobs', 1, `🔁 ${s.failed_jobs} tâches en échec aujourd’hui`, `Les plus fréquentes : ${(s.failed_top || []).slice(0, 3).map((x) => `${x.type} ×${x.n}${x.error ? ` (${String(x.error).slice(0, 80)})` : ''}`).join(' ; ') || 'voir la page Statut'}.`);
  if (failedLogins >= 10) add('logins', 2, `🔐 ${failedLogins} connexions échouées en 1 h`, 'Quelqu’un essaie peut-être de deviner un mot de passe.');
  return out;
}

/** Un passage : notifie les problèmes qui apparaissent, ceux qui disparaissent, et rappelle ceux qui durent depuis plus de 24 h. */
export async function healthSweep({ snapshot = healthSnapshot(), at = Date.now(), lastBackupAt = lastBackup()?.created_at ?? null, backupOn = getSetting('backup_enabled', '1') === '1', failedLogins = null } = {}) {
  if (failedLogins == null) failedLogins = db.prepare("SELECT COUNT(*) c FROM connection_log WHERE kind='login_fail' AND at>?").get(at - H).c;
  const active = evaluate(snapshot, { lastBackupAt, backupOn, failedLogins, at }), state = (() => { try { return JSON.parse(getSetting('alerts_state', '{}')) || {}; } catch { return {}; } })();
  const sent = [];
  for (const a of active) {
    const st = state[a.key];
    if (!st) { // nouveau problème : fiche d'incident (cause probable + chiffres du moment) ; la notification y renvoie
      const cause = (() => { try { return causeOf(a.key, snapshot, { at, lastBackupAt }); } catch { return ''; } })();
      let inc = null; try { inc = openIncident(a, snapshot, cause, at); } catch (e) { console.error('[incidents]', e.message); }
      state[a.key] = { since: at, last: at, title: a.title, inc }; sent.push({ ...a, cause, inc });
    } else if (at - st.last > 24 * H) { st.last = at; sent.push({ ...a, title: `${a.title} (toujours)`, inc: st.inc }); } // rappel quotidien
  }
  for (const k of Object.keys(state)) if (!active.some((a) => a.key === k)) { // retour à la normale (silencieux pour les moins graves)
    try { closeIncident(state[k].inc, at); } catch { /* ignoré */ }
    if (!['jobs', 'logins'].includes(k)) sent.push({ key: k + '-ok', level: 0, title: `✅ Rétabli : ${String(state[k].title || k).replace(/^\S+\s/, '')}`, body: 'Le problème n’est plus détecté.', inc: state[k].inc });
    delete state[k];
  }
  setSetting('alerts_state', JSON.stringify(state));
  for (const a of sent) await notifyAdmins({ title: a.title, body: [a.cause || a.body, a.inc ? 'Touche pour voir la fiche.' : ''].filter(Boolean).join(' ').slice(0, 290), tag: `srv-${a.key}`, url: a.inc ? `/#/settings/server/${a.inc}` : '/#/settings/server' }, { urgency: a.level >= 3 ? 'high' : 'normal', ttl: 6 * 3600, bypassQuiet: a.level >= 3 }); // les graves passent même avant 7 h
  if (sent.length) syncReport(`alerte : ${sent.map((a) => a.key).join(', ')}`).catch(() => {}); // rapport Drive à jour dès qu'une alerte apparaît ou disparaît
  return { active: active.map((a) => a.key), sent: sent.map((a) => a.key) };
}

/** Redémarrage inattendu : le serveur écrit un battement chaque minute et « arrêt propre » en quittant ; au démarrage, sans arrêt propre mais avec un battement récent = plantage. */
export async function bootCheck({ at = Date.now() } = {}) {
  const beat = Number(getSetting('srv_heartbeat', '0')), clean = getSetting('srv_clean_exit', '1') === '1';
  setSetting('srv_clean_exit', '0'); setSetting('srv_heartbeat', String(at));
  if (!clean && beat && at - beat < 30 * 60_000) {
    let inc = null; try { const m = db.prepare('SELECT * FROM metrics WHERE at<=? ORDER BY at DESC LIMIT 1').get(beat); const c = `Dernier signe de vie il y a ${Math.max(1, Math.round((at - beat) / 60_000))} min.${m ? ` Juste avant : processeur ${m.cpu} %, mémoire de la machine ${m.mem} %, DeepWell ${m.rss} Mo, disque ${m.disk} % plein, retard de Node ${m.lag} ms.` : ''} Cause fréquente : mémoire saturée (le système arrête alors le programme) ou arrêt de la machine.`; inc = openIncident({ key: 'crash', level: 3, title: '🔄 Redémarrage inattendu', body: '' }, m || {}, c, beat); closeIncident(inc, at); } catch { /* ignoré */ }
    await notifyAdmins({ title: '🔄 Redémarrage inattendu', body: `Le serveur s’est arrêté sans prévenir (dernier signe de vie il y a ${Math.max(1, Math.round((at - beat) / 60_000))} min) puis a redémarré tout seul.`, tag: 'srv-crash', url: inc ? `/#/settings/server/${inc}` : '/#/settings/server' }, { ttl: 6 * 3600, bypassQuiet: true });
    return true;
  }
  return false;
}

export function startAlerts() {
  startSampler(healthSnapshot);
  bootCheck().catch(() => {});
  const goodbye = () => { try { setSetting('srv_clean_exit', '1'); } catch { /* base fermée */ } };
  process.once('SIGTERM', () => { goodbye(); process.exit(0); }); process.once('SIGINT', () => { goodbye(); process.exit(0); });
  setInterval(() => { try { setSetting('srv_heartbeat', String(Date.now())); } catch { /* ignoré */ } }, 60_000).unref();
  setTimeout(() => healthSweep().catch((e) => console.error('[alertes]', e.message)), 3 * 60_000).unref(); // laisse le serveur se stabiliser avant de juger
  return setInterval(() => healthSweep().catch((e) => console.error('[alertes]', e.message)), 5 * 60_000).unref();
}
