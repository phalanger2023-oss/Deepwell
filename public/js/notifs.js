/** Page « Notifications » (la cloche) : tout ce que DeepWell a envoyé (absences, P.CM.S., alertes serveur, infos), avec un clic qui ouvre la page à l'origine de la notification. */
import { toast, confirmBox } from './util.js';
import { vi } from './icons.js';
import { illustration } from './illus.js';

const KINDS = [[/^abs-/, 'users', 'Absences', '#3b82f6'], [/^pcms/, 'cloud-rain', 'P.CM.S.', '#0ea5e9'], [/^srv-/, 'server', 'Serveur', '#f59e0b'], [/^fun-/, 'chart-column', 'Statistiques', '#8b5cf6']];
const kindOf = (tag) => { const k = KINDS.find(([re]) => re.test(tag || '')); return k ? { icon: k[1], label: k[2], color: k[3] } : { icon: 'bell', label: 'DeepWell', color: '#64748b' }; };
const hashOf = (url) => { try { return new URL(url || '/', location.origin).hash; } catch { return ''; } };
const dayName = (at) => {
  const d = new Date(at), t = new Date(), y = new Date(Date.now() - 86400_000), same = (a, b) => a.toDateString() === b.toDateString();
  return same(d, t) ? 'Aujourd’hui' : same(d, y) ? 'Hier' : d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());
};
const hour = (at) => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

export async function showNotifications({ S, mainEl, topbar, drawSidebar, h, api }) {
  S.current = null; drawSidebar();
  let data; try { data = await api.get('/api/push/inbox'); } catch (e) { toast(e.message || 'Notifications indisponibles', 'error'); return; }
  let filter = 'all'; // all | unseen | libellé de catégorie
  const list = h('div', { class: 'nt-list' }), chips = h('div', { class: 'nt-chips', role: 'tablist' }), sub = h('div', { class: 'nt-sub' });
  const setUnseen = (n) => { S.absUnseen = n; data.unseen = n; drawSidebar(); };
  async function open(it) {
    if (!it.seen) { it.seen = 1; try { setUnseen((await api.post('/api/push/inbox/seen', { id: it.id })).unseen); } catch { /* sera corrigé au prochain rechargement */ } }
    const hash = hashOf(it.url); if (hash && hash !== '#/' && hash !== '#') location.hash = hash; else draw();
  }
  async function remove(it) {
    try { const r = await api.del(`/api/push/inbox/${it.id}`); data.items = data.items.filter((x) => x.id !== it.id); setUnseen(r.unseen ?? data.items.filter((x) => !x.seen).length); draw(); } catch (e) { toast(e.message, 'error'); }
  }
  function row(it) {
    const k = kindOf(it.tag), go = () => open(it);
    return h('div', { class: 'nt-card' + (it.seen ? '' : ' unseen'), style: `--k:${k.color}` },
      h('div', { class: 'nt-hit', role: 'button', tabindex: '0', title: 'Ouvrir la page concernée', onclick: go, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } } },
        h('span', { class: 'nt-ico' }, vi(k.icon, 20)),
        h('span', { class: 'nt-main' },
          h('span', { class: 'nt-title' }, it.seen ? null : h('span', { class: 'nt-dot', 'aria-label': 'Non lue' }), it.title),
          it.body ? h('span', { class: 'nt-body' }, it.body) : null,
          h('span', { class: 'nt-meta' }, `${k.label} · ${hour(it.at)}`, h('span', { class: 'nt-open' }, 'Ouvrir ', vi('chevron-right', 13))))),
      h('button', { class: 'nt-x', type: 'button', title: 'Supprimer cette notification', 'aria-label': 'Supprimer cette notification', onclick: () => remove(it) }, vi('x', 18)));
  }
  const visible = () => data.items.filter((it) => filter === 'all' ? true : filter === 'unseen' ? !it.seen : kindOf(it.tag).label === filter);
  function draw() {
    const un = data.items.filter((i) => !i.seen).length, labels = [...new Set(data.items.map((i) => kindOf(i.tag).label))];
    if (filter !== 'all' && filter !== 'unseen' && !labels.includes(filter)) filter = 'all';
    sub.textContent = un ? `${un} non lue${un > 1 ? 's' : ''}` : (data.items.length ? 'Tout est lu' : '');
    const chip = (key, text) => h('button', { class: 'nt-chip' + (filter === key ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(filter === key), onclick: () => { filter = key; draw(); } }, text);
    chips.replaceChildren(...(data.items.length ? [chip('all', 'Toutes'), chip('unseen', `Non lues${un ? ` (${un})` : ''}`), ...labels.map((l) => chip(l, l))] : []));
    const kids = []; let last = '';
    for (const it of visible()) { const d = dayName(it.at); if (d !== last) { kids.push(h('h3', { class: 'nt-day' }, d)); last = d; } kids.push(row(it)); }
    list.replaceChildren(...(kids.length ? kids : [h('div', { class: 'empty-state' }, illustration('bell', 130), h('p', { class: 'nt-empty muted' }, data.items.length ? 'Aucune notification dans ce filtre.' : 'Aucune notification pour l’instant. Elles apparaissent ici dès que DeepWell t’en envoie (absences, trajet du matin, alertes du serveur…).'))]));
  }
  draw();
  const markAll = async () => { try { setUnseen((await api.post('/api/push/inbox/seen', {})).unseen); data.items.forEach((i) => { i.seen = 1; }); draw(); } catch (e) { toast(e.message, 'error'); } };
  const clearAll = async () => { if (!(await confirmBox('Vider toutes les notifications ?'))) return; try { await api.del('/api/push/inbox'); data.items = []; setUnseen(0); draw(); } catch (e) { toast(e.message, 'error'); } };
  mainEl.replaceChildren(topbar([{ title: 'Notifications' }]), h('div', { class: 'scroll' }, h('div', { class: 'page nt-page' },
    h('div', { class: 'nt-head' }, h('div', {}, h('h1', { class: 'title static' }, vi('bell', 24), ' Notifications'), sub), h('a', { class: 'nt-gear', href: '#/settings/appearance', title: 'Réglages des notifications', 'aria-label': 'Réglages des notifications' }, vi('settings', 20))),
    chips, list,
    h('div', { class: 'nt-bar' },
      h('button', { class: 'btn', type: 'button', onclick: markAll }, vi('check-check', 16), ' Tout lu'),
      h('button', { class: 'btn danger', type: 'button', onclick: clearAll }, vi('trash-2', 16), ' Tout effacer')))));
}
