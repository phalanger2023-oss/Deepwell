// Commande cachée de la console (Ctrl+Alt+K), jamais listée dans l'aide : « /update all » met à jour les applications qui en ont besoin
// (PDM puis DeepWell, une à la fois). Réservé à l'administrateur ; le serveur n'accepte de toute façon que le PROPRIÉTAIRE, fait une
// sauvegarde vérifiée avant chaque mise à jour, et il faut confirmer en retapant « /update all oui ».
import { api } from './api.js';

const ORDER = ['pdm', 'deepwell']; // DeepWell en dernier : son redémarrage coupe cette page
const short = (s) => String(s || '').slice(0, 7) || '?';

/** Les applications à mettre à jour d'après /api/deploy/status, dans l'ordre sûr. */
export function appsToUpdate(status) {
  const apps = status?.apps || {};
  return Object.keys(apps).filter((k) => !apps[k].up_to_date && apps[k].remote?.sha)
    .sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99))
    .map((k) => ({ app: k, label: apps[k].label || k, from: apps[k].deployed, to: apps[k].remote.sha, message: apps[k].remote.message || '', plan: apps[k].plan || null }));
}

let running = false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ACTION = { rebuild: 'reconstruction sans cache', deploy: 'déploiement simple' };

async function waitJob(id, say) {
  const t0 = Date.now(); let last = '';
  while (Date.now() - t0 < 50 * 60_000) {
    await wait(4000);
    let j; try { j = await api.get(`/api/deploy/jobs/${id}`); } catch { continue; } // le serveur peut redémarrer : on réessaie
    if (j.status !== last) { last = j.status; if (j.status === 'running') say('  … en cours'); }
    if (j.status === 'done') return true;
    if (j.status === 'failed' || j.status === 'cancelled') return false;
  }
  return false;
}

export async function consoleUpdate(arg, say, me) {
  if (me?.role !== 'admin') { say('commande inconnue.'); return true; }
  const a = String(arg || '').trim().toLowerCase().split(/\s+/);
  if (a[0] !== 'all' || a.length > 2) { say('Usage : /update all'); return true; }
  const confirm = /^(oui|o|yes|y|go)$/.test(a[1] || '');
  if (a[1] && !confirm) { say('Usage : /update all'); return true; }
  if (running) { say('Une mise à jour est déjà en cours dans cette console.'); return true; }
  running = true;
  try {
    let st; try { st = await api.get('/api/deploy/status'); } catch (e) { say(`Impossible : ${e.message}`, '#e08f8f'); return true; }
    const todo = appsToUpdate(st);
    if (!todo.length) { say('Tout est à jour : rien à faire.'); return true; }
    if (st.busy) { say('Un déploiement est déjà en cours : réessaie après.', '#e08f8f'); return true; }
    if (!st.agent?.online) { say('Le script du serveur ne répond pas : rien n’a été lancé.', '#e08f8f'); return true; }
    if (!confirm) {
      say(`À mettre à jour (${todo.length}) :`);
      for (const t of todo) say(`  ${t.label} : ${short(t.from)} → ${short(t.to)}${t.message ? ' — ' + t.message : ''}${t.plan?.action ? ' [' + (ACTION[t.plan.action] || t.plan.action) + ']' : ''}`);
      say('Une sauvegarde vérifiée est faite avant chaque mise à jour. Pour lancer : /update all oui', '#b8793a'); return true;
    }
    for (const t of todo) {
      say(`${t.label} : demande envoyée…`);
      let r; try { r = await api.post('/api/deploy/request', { app: t.app, action: 'auto' }); } catch (e) { say(`${t.label} : refusé — ${e.message}. Arrêt.`, '#e08f8f'); return true; }
      say(`  ${r.note || 'sauvegarde vérifiée'} (${ACTION[r.action] || r.action})`);
      const ok = await waitJob(r.id, say);
      say(ok ? `${t.label} : mis à jour.` : `${t.label} : échec ou abandon (voir Réglages → Mises à jour). Arrêt.`, ok ? '#7bc47f' : '#e08f8f');
      if (!ok) return true;
    }
    say('Tout est à jour.', '#7bc47f');
  } finally { running = false; }
  return true;
}
