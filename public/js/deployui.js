/* Réglages → Mises à jour : déployer DeepWell et PDM depuis l'application (réservé au propriétaire), retour arrière, espace disque. */
import { h, toast, confirmBox, fmtDate, fmtSize } from './util.js';
import { api } from './api.js';

const short = (s) => (s ? s.slice(0, 7) : '—');
const STATUS = { pending: 'en attente du serveur…', running: 'en cours…', done: 'terminé ✔', failed: 'échec ✘', cancelled: 'annulé' };
const ACTION = { deploy: 'Déploiement', rebuild: 'Reconstruction sans cache', rollback: 'Retour arrière' };
const dur = (j) => (j.started_at && j.finished_at ? `${Math.max(1, Math.round((j.finished_at - j.started_at) / 1000))} s` : '');

export async function tabDeploy(p, { section }) {
  let timer = 0, watching = null;
  const root = h('div', {}); p.append(root);
  const stop = () => { clearTimeout(timer); timer = 0; };
  const gone = () => !root.isConnected;

  async function load() {
    let st;
    try { st = await api.get('/api/deploy/status'); }
    catch (e) { root.replaceChildren(h('p', { class: 'muted' }, e.status === 403 ? 'Réservé au propriétaire de l’instance (le premier compte administrateur).' : e.message)); return; }
    draw(st);
    const live = st.jobs.find((j) => j.status === 'pending' || j.status === 'running');
    if (live && !watching) watch(live.id);
  }

  /** Aperçu des notes de version de la mise à jour disponible (lues sur GitHub, jamais exécutées). */
  const PSEC = [['nouveautes', 'Nouveautés'], ['ameliorations', 'Améliorations'], ['corrections', 'Corrections']];
  const pvOpen = new Set(); // aperçus dépliés par l'utilisateur (repliés par défaut ; l'état survit au rafraîchissement de la page)
  const preview = (a, key) => h('details', { class: 'dp-preview', open: pvOpen.has(key), ontoggle: (e) => { e.target.open ? pvOpen.add(key) : pvOpen.delete(key); } },
    h('summary', {}, `Ce que contient la mise à jour : ${a.preview.map((r) => `${a.label === 'PDM' ? 'Alpha ' : ''}${r.version}`).join(', ')}`),
    ...a.preview.map((r) => h('div', { class: 'dp-pv' },
      h('b', {}, `${a.label === 'PDM' ? 'Alpha' : 'Version'} ${r.version}`), r.date ? h('span', { class: 'muted small' }, ` · ${new Date(`${r.date}T12:00:00`).toLocaleDateString('fr-FR', { dateStyle: 'long' })}`) : null,
      ...PSEC.filter(([k]) => r[k]?.length).map(([k, l]) => h('div', {}, h('div', { class: 'dp-pv-h' }, l), h('ul', {}, r[k].map((t) => h('li', {}, t))))))));

  function card(key, a, st) {
    const state = !a.deployed || !a.remote ? ['inconnu', 'muted'] : a.up_to_date ? ['à jour', 'ok'] : ['mise à jour disponible', 'warn'];
    const can = st.agent.online && !st.busy;
    const run = async (action, title, text) => {
      if (!(await confirmBox(`${title}\n\n${text}`))) return;
      try {
        const r = await api.post('/api/deploy/request', { app: key, action });
        toast('Demande envoyée. ' + (r.note || ''), 'info'); watch(r.id); load();
      } catch (e) { toast(e.message, 'error'); }
    };
    return h('div', { class: 'dp-card' },
      h('div', { class: 'dp-head' }, h('b', {}, a.label), h('span', { class: `dp-badge ${state[1]}` }, state[0])),
      h('div', { class: 'muted small' }, `En ligne : ${short(a.deployed)} · Sur GitHub : ${short(a.remote?.sha)}`),
      !a.up_to_date && a.plan && a.deployed && a.remote ? h('div', { class: 'small muted' }, `Mise à jour prévue : ${a.plan.action === 'rebuild' ? 'reconstruction sans cache' : 'déploiement simple'} — ${a.plan.reason}`) : null,
      !a.up_to_date && a.preview?.length ? preview(a, key) : null,
      a.remote?.message ? h('div', { class: 'small dp-msg' }, `Dernière modification : ${a.remote.message}`) : null,
      h('div', { class: 'dp-actions' },
        h('button', { class: 'btn primary', disabled: !can || a.up_to_date, title: a.up_to_date ? 'Déjà à jour' : 'DeepWell choisit tout seul entre un déploiement simple et une reconstruction sans cache', onclick: () => run('auto', `Mettre à jour ${a.label} ?`,
          `${a.plan && !a.up_to_date ? `Type de mise à jour prévu : ${a.plan.action === 'rebuild' ? 'reconstruction sans cache' : 'déploiement simple'} (${a.plan.reason}). Le choix est refait au moment du clic.\n\n` : ''}1. Sauvegarde complète de la base de DeepWell, vérifiée${key === 'pdm' ? ' (les documents de PDM ne sont pas inclus : volume séparé)' : ''} et envoyée sur Drive si connecté.\n2. Récupération du code sur GitHub, construction, redémarrage.\n3. Vérification que le service tourne.\n\nSi la sauvegarde échoue, rien n’est lancé.${key === 'deepwell' ? '\n\nDeepWell redémarre pendant l’opération : la page se reconnecte toute seule.' : ''}`) }, 'Mettre à jour'),
        h('button', { class: 'btn small', disabled: !can, title: 'Normalement inutile : « Mettre à jour » choisit tout seul. À utiliser pour forcer une reconstruction complète (plus long)', onclick: () => run('rebuild', `Forcer une reconstruction de ${a.label} ?`, 'Même chose qu’une mise à jour, mais toute l’image est reconstruite sans cache (plus long), même si rien n’a changé côté dépendances.') }, 'Forcer une reconstruction'),
        h('button', { class: 'btn small', disabled: !can, onclick: () => run('rollback', `Revenir à la version précédente de ${a.label} ?`, 'Le code précédent est reconstruit et redémarré. La base n’est pas modifiée (une sauvegarde est faite avant, par précaution).') }, 'Revenir en arrière')));
  }

  function draw(st) {
    const agent = h('p', { class: 'small' }, h('span', { class: `dp-dot ${st.agent.online ? 'on' : 'off'}` }), st.agent.online ? ' Script du serveur : connecté' : (st.agent.configured ? ' Script du serveur : hors ligne (installé ? voir « Installation » ci-dessous)' : ' Script du serveur : pas encore installé (voir « Installation » ci-dessous)'));
    const hist = h('table', { class: 'plain' }, h('tbody', {}, st.jobs.length ? st.jobs.map((j) => h('tr', { class: 'dp-row', onclick: () => watch(j.id, true) },
      h('td', {}, fmtDate(j.requested_at)), h('td', {}, `${j.app === 'pdm' ? 'PDM' : 'DeepWell'} — ${ACTION[j.action] || j.action}`), h('td', { class: `dp-st ${j.status}` }, STATUS[j.status] || j.status), h('td', { class: 'muted' }, dur(j)))) : h('tr', {}, h('td', { class: 'muted' }, 'Aucun déploiement pour l’instant.'))));
    root.replaceChildren(
      section('Mises à jour', 'Tu me donnes tes demandes, je les teste et je les pousse sur GitHub ; ici, tu déclenches toi-même la mise en ligne. Rien ne part automatiquement. Seul le propriétaire (premier compte administrateur) voit cette page.', agent,
        h('div', { class: 'dp-cards' }, Object.entries(st.apps).map(([k, a]) => card(k, a, st))), logBox),
      section('Historique', 'Clique sur une ligne pour revoir son journal.', hist),
      installSection(), spaceSection());
  }

  const logBox = h('div', { class: 'dp-log', hidden: true });
  function showLog(j, note) {
    logBox.hidden = false;
    logBox.replaceChildren(h('div', { class: 'dp-loghead' }, h('b', {}, `${j.app === 'pdm' ? 'PDM' : 'DeepWell'} — ${ACTION[j.action] || j.action}`), h('span', { class: `dp-st ${j.status}` }, ' ' + (STATUS[j.status] || j.status)), note ? h('span', { class: 'muted small' }, ' · ' + note) : null),
      j.backup_note ? h('div', { class: 'small muted' }, j.backup_note) : null,
      h('pre', { class: 'log' }, j.log || '(en attente du serveur…)'));
    const pre = logBox.querySelector('pre'); if (pre) pre.scrollTop = pre.scrollHeight;
    if (j.status === 'done' && j.app === 'deepwell') logBox.append(h('button', { class: 'btn', onclick: () => location.reload() }, 'Recharger la page (nouvelle version)'));
  }
  function watch(id, once = false) {
    stop(); watching = id;
    const tick = async () => {
      if (gone()) { stop(); watching = null; return; }
      let j; try { j = await api.get(`/api/deploy/jobs/${id}`); }
      catch { logBox.hidden = false; logBox.querySelector('.dp-loghead')?.append(h('span', { class: 'muted small' }, ' · reconnexion…')); timer = setTimeout(tick, 3000); return; } // DeepWell redémarre
      showLog(j);
      if (!once && (j.status === 'pending' || j.status === 'running')) timer = setTimeout(tick, 2000);
      else { watching = null; if (!once) load(); }
    };
    tick();
  }

  function installSection() {
    const out = h('pre', { class: 'log', hidden: true });
    return section('Installation (une seule fois, sur le serveur)', 'Le script du serveur interroge DeepWell et lance la commande déjà autorisée pour le compte julien. Il faut un accès au serveur une seule fois (par exemple Olivier avec son compte ubuntu) ; la procédure complète est dans le dossier serveur/ du dépôt (INSTALLATION-MISES-A-JOUR.md).',
      h('button', { class: 'btn', onclick: async () => {
        if (!(await confirmBox('Générer un nouveau jeton ? L’ancien ne fonctionnera plus. Le jeton n’est affiché qu’une seule fois.'))) return;
        try { const r = await api.post('/api/deploy/token', {}); out.hidden = false; out.textContent = r.token; toast('Jeton généré : copie-le maintenant', 'info'); } catch (e) { toast(e.message, 'error'); }
      } }, 'Générer le jeton du script'), out);
  }

  function spaceSection() {
    const box = h('div', {});
    const drawSpace = async () => {
      let s; try { s = await api.get('/api/deploy/space'); } catch { return; }
      const pct = s.disk ? Math.round(100 * (1 - s.disk.free / s.disk.total)) : null;
      box.replaceChildren(
        h('table', { class: 'plain' }, h('tbody', {},
          s.disk ? h('tr', {}, h('td', {}, 'Disque des données'), h('td', {}, `${fmtSize(s.disk.total - s.disk.free)} utilisés sur ${fmtSize(s.disk.total)} (${pct} %)`)) : null,
          h('tr', {}, h('td', {}, 'Base de données'), h('td', {}, fmtSize(s.db))),
          h('tr', {}, h('td', {}, 'Fichiers téléversés'), h('td', {}, fmtSize(s.uploads))),
          h('tr', {}, h('td', {}, 'Copie des fichiers (dans les sauvegardes)'), h('td', {}, fmtSize(s.mirror))),
          h('tr', {}, h('td', {}, 'Sauvegardes de la base'), h('td', {}, `${s.backups.count} fichiers · ${fmtSize(s.backups.size)} · ${s.backups.predeploy} avant déploiement`)))),
        s.settings.to_drive === '1' && s.backups.not_on_drive > 0 ? h('p', { class: 'muted small' }, `${s.backups.not_on_drive} sauvegarde(s) pas encore sur Drive : elles sont conservées en local tant qu’elles n’y sont pas.`) : null,
        h('label', { class: 'btn-field' }, h('span', { class: 'btn-fl' }, 'Sauvegardes régulières gardées en local'),
          h('input', { class: 'input', type: 'number', min: 2, max: 60, value: s.settings.keep_local, onchange: async (e) => { try { await api.put('/api/deploy/space', { keep_local: Number(e.target.value) }); toast('Enregistré'); drawSpace(); } catch (x) { toast(x.message, 'error'); } } })),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.settings.mirror_uploads === '1', onchange: async (e) => { try { await api.put('/api/deploy/space', { mirror_uploads: e.target.checked ? '1' : '0' }); toast(e.target.checked ? 'Copie des fichiers activée' : 'Copie des fichiers désactivée (la copie existante n’est pas supprimée)'); } catch (x) { e.target.checked = !e.target.checked; toast(x.message, 'error'); } } }),
          h('span', {}, 'Copier aussi les fichiers téléversés dans les sauvegardes (double l’espace utilisé par les fichiers)')));
    };
    drawSpace();
    return section('Espace disque', 'Avec l’envoi vers Drive activé, une sauvegarde locale n’est supprimée que si elle est déjà sur Drive. Les 3 dernières sauvegardes « avant déploiement » sont gardées. Rien n’est supprimé sans ces garde-fous, et jamais de volume Docker.', box);
  }

  await load();
}
