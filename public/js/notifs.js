/** Page « Notifications » (la cloche) : tout ce que DeepWell a envoyé (absences, P.CM.S., alertes serveur, infos), avec un clic qui ouvre la page à l'origine de la notification. */
import { toast, confirmBox } from './util.js';
import { vi } from './icons.js';

const KINDS = [[/^abs-/, 'users', 'Absences'], [/^pcms/, 'cloud-rain', 'P.CM.S.'], [/^srv-/, 'server', 'Serveur'], [/^fun-/, 'chart-column', 'Statistiques']];
const kindOf = (tag) => { const k = KINDS.find(([re]) => re.test(tag || '')); return k ? { icon: k[1], label: k[2] } : { icon: 'bell', label: 'DeepWell' }; };
const hashOf = (url) => { try { return new URL(url || '/', location.origin).hash; } catch { return ''; } };
const dayName = (at) => {
  const d = new Date(at), t = new Date(), y = new Date(Date.now() - 86400_000), same = (a, b) => a.toDateString() === b.toDateString();
  return same(d, t) ? 'Aujourd’hui' : same(d, y) ? 'Hier' : d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());
};
const hour = (at) => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

export async function showNotifications({ S, mainEl, topbar, drawSidebar, h, api }) {
  S.current = null; drawSidebar();
  let data; try { data = await api.get('/api/push/inbox'); } catch (e) { toast(e.message || 'Notifications indisponibles', 'error'); return; }
  const list = h('div', { class: 'nt-list' });
  const setUnseen = (n) => { S.absUnseen = n; data.unseen = n; drawSidebar(); };
  async function open(it) {
    if (!it.seen) { it.seen = 1; try { setUnseen((await api.post('/api/push/inbox/seen', { id: it.id })).unseen); } catch { /* sera corrigé au prochain rechargement */ } draw(); }
    const hash = hashOf(it.url); if (hash && hash !== '#/' && hash !== '#') location.hash = hash;
  }
  function row(it) {
    const k = kindOf(it.tag);
    return h('button', { class: 'nt-item' + (it.seen ? '' : ' unseen'), type: 'button', onclick: () => open(it), title: 'Ouvrir la page concernée' },
      h('span', { class: 'nt-ico' }, vi(k.icon, 18)),
      h('span', { class: 'nt-main' }, h('span', { class: 'nt-top' }, h('b', {}, it.title), h('span', { class: 'nt-kind' }, k.label), h('span', { class: 'muted small nt-time' }, hour(it.at))),
        it.body ? h('span', { class: 'nt-body' }, it.body) : null),
      it.seen ? null : h('span', { class: 'nt-dot', 'aria-label': 'Non lue' }),
      vi('chevron-right', 14));
  }
  function draw() {
    const kids = []; let last = '';
    for (const it of data.items) { const d = dayName(it.at); if (d !== last) { kids.push(h('h3', { class: 'nt-day' }, d)); last = d; } kids.push(row(it)); }
    list.replaceChildren(...(kids.length ? kids : [h('p', { class: 'muted' }, 'Aucune notification pour l’instant. Elles apparaissent ici dès que DeepWell t’en envoie (absences, trajet du matin, alertes du serveur…).')]));
  }
  draw();
  mainEl.replaceChildren(topbar([{ title: 'Notifications' }]), h('div', { class: 'scroll' }, h('div', { class: 'page' },
    h('h1', { class: 'title static' }, '🔔 Notifications'),
    h('div', { class: 'share-row' },
      h('button', { class: 'btn', onclick: async () => { try { setUnseen((await api.post('/api/push/inbox/seen', {})).unseen); data.items.forEach((i) => { i.seen = 1; }); draw(); } catch (e) { toast(e.message, 'error'); } } }, 'Tout marquer comme lu'),
      h('button', { class: 'btn danger', onclick: async () => { if (!(await confirmBox('Vider toutes les notifications ?'))) return; try { await api.del('/api/push/inbox'); data.items = []; setUnseen(0); draw(); } catch (e) { toast(e.message, 'error'); } } }, 'Tout effacer'),
      h('a', { class: 'btn', href: '#/settings/appearance' }, 'Réglages')),
    list)));
}
