/**
 * Absences des professeurs (administrateur) : cloche + fenêtre avec les alertes de la classe, l'état de la lecture et le contenu actuel de la page de l'école.
 * Le serveur lit la page tout seul (voir server/absences.js) ; ici on affiche et on règle.
 */
import { h, modal, toast } from './util.js';
import { api } from './api.js';
import { pushState, enablePush, disablePush, removeDevice, testPush, installApp, canInstall } from './push.js';

const when = (ms) => (ms ? new Date(ms).toLocaleString('fr-BE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const ago = (ms) => { if (!ms) return 'jamais'; const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`; };

/** Nombre d'alertes non lues (pour la pastille de la cloche). */
export async function absencesBadge() { try { return await api.get('/api/absences/badge'); } catch { return { unseen: 0, problem: false }; } }

const ICON = { new: '🔔', removed: '↩️', problem: '⚠️', info: '✅' };
const TITLE = { new: 'Nouveau', removed: 'N’apparaît plus', problem: 'Problème de lecture', info: 'Information' };

function alertRow(a, fresh) {
  const lines = a.ctx?.lines || [], conseq = a.ctx?.conseq || [];
  return h('div', { class: `abs-alert ${a.kind} ${fresh ? 'fresh' : ''}` },
    h('div', { class: 'abs-top' }, h('span', { class: 'abs-ico' }, ICON[a.kind] || '•'), h('b', {}, TITLE[a.kind] || a.kind), a.section ? h('span', { class: 'abs-sec' }, a.section) : null, h('span', { class: 'abs-when' }, when(a.at))),
    h('div', { class: 'abs-text' }, a.text),
    conseq.length ? h('div', { class: 'abs-chips' }, h('span', { class: 'muted' }, 'Mentionné : '), conseq.map((c) => h('span', { class: 'abs-chip' }, c))) : null,
    lines.length > 1 ? h('div', { class: 'abs-ctx muted' }, lines.filter((l) => l !== a.text).join('  ·  ')) : null);
}

/** Bloc « Notifications sur cet appareil » : installer l'application, autoriser, essayer, retirer. */
function pushBox() {
  const box = h('div', { class: 'abs-push' });
  const run = (fn, ok) => async (e) => { const b = e.currentTarget; b.disabled = true; try { await fn(); if (ok) toast(ok); } catch (x) { toast(x.message || String(x), 'error'); } await draw(); };
  async function draw() {
    const st = await pushState(), kids = [h('h4', {}, 'Notifications sur cet appareil')];
    if (!st.supported) kids.push(h('div', { class: 'muted' }, 'Ce navigateur ne sait pas recevoir de notifications. Sur Android ou Chromebook, utilise Chrome.'));
    else {
      kids.push(h('div', { class: 'abs-status' + (st.permission === 'denied' ? ' bad' : '') }, st.subscribed ? '✅ Activées sur cet appareil : tu seras prévenu même quand DeepWell est fermé.' : st.permission === 'denied' ? '⛔ Refusées par ce navigateur : autorise-les dans les réglages du site (cadenas à côté de l’adresse).' : 'Pas encore activées sur cet appareil.',
        !st.installed ? h('div', { class: 'muted' }, 'Conseil : installe d’abord DeepWell comme application (menu ⋮ de Chrome → « Installer DeepWell » ou « Ajouter à l’écran d’accueil »). Les notifications sont plus fiables ainsi.') : null));
      kids.push(h('div', { class: 'abs-actions' },
        !st.installed && canInstall() ? h('button', { class: 'btn', onclick: run(async () => { await installApp(); }) }, 'Installer l’application') : null,
        st.subscribed ? [h('button', { class: 'btn', onclick: run(async () => { const r = await testPush(); if (!r.sent) throw new Error('Rien n’a pu être envoyé : réactive les notifications'); }, 'Notification d’essai envoyée') }, 'Envoyer un essai'), h('button', { class: 'btn', onclick: run(disablePush, 'Notifications désactivées ici') }, 'Désactiver sur cet appareil')]
          : h('button', { class: 'btn primary', onclick: run(enablePush, 'Notifications activées') }, 'Activer sur cet appareil')));
      if (st.devices.length) kids.push(h('div', { class: 'muted abs-devs' }, 'Appareils enregistrés : ', st.devices.map((d) => h('span', { class: 'abs-dev' }, d.label || 'Appareil', h('button', { class: 'icon-btn', title: 'Retirer cet appareil', 'aria-label': 'Retirer cet appareil', onclick: run(() => removeDevice(d.id), 'Appareil retiré') }, '✕')))));
    }
    box.replaceChildren(...kids);
  }
  draw(); return box;
}

/** Ouvre la fenêtre des absences. `onChange(unseen)` est appelé quand le nombre d'alertes non lues change. */
export async function openAbsences(onChange = () => {}) {
  let d; try { d = await api.get('/api/absences'); } catch (e) { toast(e.message || 'Absences indisponibles', 'error'); return; }
  const body = h('div', { class: 'abs' });
  const m = modal('Absences des professeurs', body, { wide: true });
  await mountAbsences(body, { onChange, data: d });
  return m;
}

/** Page « Absences des professeurs » (commande « /absences ») : même contenu que la fenêtre, directement dans la page. */
export async function mountAbsencesPage(host, page, { onChange = () => {} } = {}) {
  const body = h('div', { class: 'abs abs-page' }); host.append(body);
  try { await mountAbsences(body, { onChange }); } catch (e) { body.replaceChildren(h('div', { class: 'form-err' }, e.message || 'Absences indisponibles')); }
}

/** Dessine tout le contenu dans `body` (fenêtre ou page) ; `data` : lecture déjà faite (sinon chargée ici). */
async function mountAbsences(body, { onChange = () => {}, data = null } = {}) {
  let d = data || await api.get('/api/absences');
  const fresh = new Set(d.alerts.filter((a) => !a.seen && a.kind !== 'info').map((a) => a.id)); // alertes nouvelles : surlignées pendant cette ouverture
  const draw = () => {
    const status = d.problem ? h('div', { class: 'abs-status bad' }, `⚠️ Lecture impossible : ${d.last_error || 'erreur inconnue'}`)
      : h('div', { class: 'abs-status' }, `Dernière lecture ${ago(d.last_ok)} · page ${d.snapshot_at ? 'modifiée ' + ago(d.snapshot_at) : 'jamais lue'} · classe ${d.klass}${d.enabled ? '' : ' · lecture automatique désactivée'}`,
        h('div', { class: 'muted' }, 'Lecture automatique : jours d’école, de 6 h 30 à 18 h 30, toutes les 15 minutes (et seulement si la page change).'));
    const actions = h('div', { class: 'abs-actions' },
      h('button', { class: 'btn primary', onclick: async (e) => { e.currentTarget.disabled = true; try { const r = await api.post('/api/absences/check'); toast(r.ok ? (r.changed ? 'Page lue : du nouveau' : 'Page lue : rien de nouveau') : `Lecture impossible : ${r.error}`, r.ok ? undefined : 'error'); } catch (x) { toast(x.message, 'error'); } await reload(); } }, 'Vérifier maintenant'),
      h('button', { class: 'btn', onclick: async () => { await api.post('/api/absences/seen'); await reload(true); } }, 'Tout marquer comme lu'));
    const list = d.alerts.length ? d.alerts.map((a) => alertRow(a, fresh.has(a.id))) : [h('div', { class: 'muted abs-none' }, `Aucune alerte pour la ${d.klass} pour l’instant.`)];
    const cur = d.sections.length ? d.sections.map((s) => h('div', { class: 'abs-section' }, h('b', {}, s.name || 'Page'),
      s.empty ? h('div', { class: 'muted' }, 'Aucune information disponible') : null,
      s.lines.map((l) => h('div', { class: `abs-line ${l.mine ? 'mine' : ''}` }, l.line)))) : [h('div', { class: 'muted' }, 'Pas encore de lecture de la page.')];
    const url = h('input', { class: 'input', value: d.url, 'aria-label': 'Adresse de la page' }), klass = h('input', { class: 'input', value: d.klass, 'aria-label': 'Classe', style: 'max-width:140px' });
    const on = h('input', { type: 'checkbox' }); on.checked = d.enabled;
    const sets = h('details', { class: 'abs-sets' }, h('summary', {}, 'Réglages'),
      h('label', {}, 'Adresse de la page', url), h('label', {}, 'Classe (plusieurs : 5A6, 6B2)', klass), h('label', { class: 'abs-check' }, on, ' Lecture automatique'),
      h('div', { class: 'row-end' }, h('button', { class: 'btn', onclick: async () => { try { const r = await api.put('/api/absences/settings', { url: url.value, klass: klass.value, enabled: on.checked }); Object.assign(d, r); toast('Réglages enregistrés'); await reload(); } catch (x) { toast(x.message, 'error'); } } }, 'Enregistrer')));
    const hist = h('details', { class: 'abs-hist' }, h('summary', {}, 'Historique de toutes les absences (60 derniers jours)'), h('div', { class: 'muted' }, 'Ouvre pour charger…'));
    hist.addEventListener('toggle', async () => {
      if (!hist.open || hist.dataset.ok) return;
      try {
        const hi = await api.get('/api/absences/history?days=60'); hist.dataset.ok = '1';
        const fmt = (d) => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
        hist.replaceChildren(h('summary', {}, `Historique de toutes les absences (60 derniers jours) · ${hi.total} absence${hi.total > 1 ? 's' : ''}`),
          hi.total ? h('div', {}, h('h5', {}, 'Par professeur'), hi.profs.map((p) => h('div', { class: 'abs-line' }, `${p.key} : ${p.n} jour${p.n > 1 ? 's' : ''} d’absence${p.mine ? ` (dont ${p.mine} avec ta classe)` : ''}`)),
            h('h5', {}, 'Jour par jour'), hi.days.map((x) => h('div', { class: 'abs-section' }, h('b', {}, `${fmt(x.day)} (${x.list.length})`), x.list.map((l) => h('div', { class: `abs-line ${l.mine ? 'mine' : ''}` }, l.line)))))
            : h('div', { class: 'muted' }, 'Rien d’enregistré pour l’instant : l’historique se remplit à chaque lecture de la page de l’école.'));
      } catch (e) { toast(e.message || 'Historique indisponible', 'error'); }
    });
    body.replaceChildren(status, actions, pushBox(), h('h4', {}, 'Alertes'), h('div', { class: 'abs-list' }, list), h('h4', {}, 'La page de l’école en ce moment'), h('div', { class: 'abs-now' }, cur,
      h('div', { class: 'muted abs-hint' }, 'Les lignes qui mentionnent ta classe sont surlignées.')), hist, sets);
  };
  async function reload(read = false) {
    try { d = await api.get('/api/absences'); } catch (e) { toast(e.message, 'error'); }
    for (const a of d.alerts) if (!a.seen && a.kind !== 'info') fresh.add(a.id); // ce qui vient d'arriver reste surligné pendant cette ouverture
    if (read) fresh.clear();
    draw();
    if (d.unseen) { try { await api.post('/api/absences/seen'); d.unseen = 0; } catch { /* corrigé à la prochaine ouverture */ } }
    onChange(d.unseen);
  }
  draw();
  if (d.unseen) { try { await api.post('/api/absences/seen'); onChange(0); } catch { /* le nombre se corrigera à la prochaine ouverture */ } }
}
