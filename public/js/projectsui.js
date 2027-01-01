// Réglages › Projets : page des projets, création d'un projet depuis un descriptif, liste des projets et de leurs prochains rappels.
import { h, toast } from './util.js';
import { api } from './api.js';

const EXAMPLE = JSON.stringify({ title: 'Mon projet', icon: '🚀', summary: 'Ce que je veux obtenir', status: 'En cours', start: '2027-01-05', end: '2027-06-30', notify: [7, 1, 0], time: '08:00',
  milestones: [{ title: 'Première étape', date: '2027-01-20', notes: 'détail facultatif' }, { title: 'Rendez-vous', date: '2027-02-03', time: '14:30', notify: [1, 0] }],
  cahier: ['Point important'], todo: ['Première chose à faire'], sections: [{ title: 'Idées', items: ['une idée'] }], links: [{ label: 'Site', url: 'https://example.com' }], notes: 'Texte libre' }, null, 2);
const dfr = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const pageId = (v) => (String(v).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [String(v).trim()])[0];

export async function tabProjects(p, { section }) {
  const hubBox = h('div', {}), listBox = h('div', {});
  const draw = async () => {
    const r = await api.get('/api/projects');
    hubBox.replaceChildren(h('p', {}, 'Les projets sont créés dans : ', r.hub ? h('a', { href: `#/page/${r.hub.id}` }, r.hub.title || 'Sans titre') : h('em', {}, 'page « PA projet » créée au premier projet')));
    listBox.replaceChildren(...(r.projects.length ? r.projects.map((pr) => {
      const next = pr.events.filter((e) => !e.done).slice(0, 3);
      return h('div', { class: 'proj-row' }, h('a', { href: pr.url.replace('/#', '#') }, `${pr.icon || '📁'} ${pr.title}`),
        h('div', { class: 'muted small' }, `Rappels : ${pr.notify.map((n) => (n === 0 ? 'jour J' : `J-${n}`)).join(' · ') || 'aucun'} à ${pr.time.replace(':', ' h ')}`),
        next.length ? h('ul', { class: 'small' }, next.map((e) => h('li', {}, `${dfr(e.date)}${e.time ? ` ${e.time.replace(':', ' h ')}` : ''} — ${e.title}`))) : h('div', { class: 'muted small' }, 'Aucun jalon à venir'));
    }) : [h('p', { class: 'muted' }, 'Aucun projet pour l’instant.')]));
  };
  const hubIn = h('input', { class: 'input', placeholder: 'Lien ou identifiant de la page (ex. « P.A. 0005 : Projets »)' });
  const hubBtn = h('button', { class: 'btn', onclick: async () => { try { await api.put('/api/projects/hub', { page_id: pageId(hubIn.value) }); hubIn.value = ''; toast('Page des projets enregistrée'); await draw(); } catch (e) { toast(e.message, 'error'); } } }, 'Choisir cette page');
  const src = h('textarea', { class: 'input', rows: 14, spellcheck: 'false', placeholder: EXAMPLE, style: 'font-family:monospace;font-size:12px;width:100%' });
  const rep = h('input', { type: 'checkbox' }), out = h('div', {});
  const go = h('button', { class: 'btn', onclick: async () => {
    let spec; try { spec = JSON.parse(src.value); } catch (e) { return toast('Descriptif illisible : ' + e.message, 'error'); }
    try { const r = await api.post('/api/projects', { ...spec, replace: rep.checked || spec.replace === true }); out.replaceChildren(h('p', {}, r.replaced ? 'Projet réécrit : ' : 'Projet créé : ', h('a', { href: `#/page/${r.id}` }, 'ouvrir la page'), ` — ${r.milestones.length} jalon(s) avec rappels.`)); await draw(); }
    catch (e) { toast(e.message, 'error'); out.replaceChildren(h('div', { class: 'form-err' }, e.message)); }
  } }, 'Créer le projet');
  p.append(
    section('Page des projets', 'Les nouveaux projets sont rangés ici, comme sous-pages. Par défaut : la page « P.A. … : Projets » (ou « PA projet »).', hubBox, h('div', { class: 'row', style: 'display:flex;gap:8px' }, hubIn, hubBtn)),
    section('Nouveau projet', 'Colle un descriptif (Claude peut le préparer). Les jalons avec une date reçoivent des rappels par notification.', src, h('label', { class: 'row', style: 'display:flex;gap:8px;align-items:center;margin:8px 0' }, rep, 'Remplacer le projet s’il existe déjà'), go, out),
    section('Mes projets', 'Les rappels viennent des cases à cocher datées de la page : coche un jalon pour l’arrêter, change sa date pour le déplacer.', listBox));
  await draw();
}
