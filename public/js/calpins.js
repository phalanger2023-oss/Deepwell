/**
 * Éléments épinglés d'une vue Calendrier : un volet à côté de la grille (à gauche ou à droite selon le réglage de l'utilisateur, repliable),
 * avec épinglage à la main et épinglage automatique par règles sur les propriétés (« et » / « ou »).
 * Réglages enregistrés avec la vue : v.pins = { ids: [], excluded: [], rules: [{ prop, op, value, join }] }.
 * Un élément épinglé reste aussi à sa date dans la grille ; il quitte le volet quand on le retire, quand sa date est passée,
 * ou quand ses valeurs ne correspondent plus à la règle.
 */
import { h, modal, toast } from './util.js';
import { propText } from './database.js';
import { vi, iconNode } from './icons.js';
import { toInputs, todayIso } from './dates.js';

export const OPS = [['is', 'est'], ['isnot', 'n’est pas'], ['contains', 'contient'], ['empty', 'est vide'], ['notempty', 'n’est pas vide']];
const NEEDS_VALUE = (op) => op !== 'empty' && op !== 'notempty';
export const pinSide = () => { try { return localStorage.getItem('dw_pin_side') === 'left' ? 'left' : 'right'; } catch { return 'right'; } };
export const setPinSide = (s) => { try { localStorage.setItem('dw_pin_side', s === 'left' ? 'left' : 'right'); } catch { /* stockage refusé */ } };
const openKey = (pageId, viewId) => `dw_pin_open_${pageId}_${viewId}`;
// Sans choix de ta part : le volet est ouvert si l'écran est assez large (zoom du navigateur : l'écran « rétrécit »), sinon il reste replié pour laisser la place au calendrier.
const isOpen = (pageId, viewId) => { try { const v = localStorage.getItem(openKey(pageId, viewId)); return v == null ? innerWidth >= 1150 : v !== '0'; } catch { return innerWidth >= 1150; } };
const setOpen = (pageId, viewId, o) => { try { localStorage.setItem(openKey(pageId, viewId), o ? '1' : '0'); } catch { /* ignoré */ } };

/** Les valeurs d'une propriété sous forme de liste de textes comparables. */
export function valuesOf(prop) {
  if (!prop) return [];
  const v = prop[prop.type];
  if (prop.type === 'multi_select') return (v || []).map((o) => o.name);
  if (prop.type === 'select' || prop.type === 'status') return v?.name ? [v.name] : [];
  if (prop.type === 'checkbox') return [v ? 'Oui' : 'Non'];
  const t = propText(prop); return t ? [t] : [];
}
const norm = (s) => String(s ?? '').trim().toLowerCase();
export function condMatches(row, c) {
  const vals = valuesOf(row.props?.[c.prop]).map(norm), want = norm(c.value);
  switch (c.op) {
    case 'is': return vals.includes(want);
    case 'isnot': return !vals.includes(want);
    case 'contains': return vals.some((x) => x.includes(want));
    case 'empty': return !vals.length;
    case 'notempty': return vals.length > 0;
    default: return false;
  }
}
/** « et » lie plus fort que « ou » : A et B ou C = (A et B) ou C. Une règle sans condition ne correspond à rien. */
export function rulesMatch(row, rules) {
  const conds = (rules || []).filter((c) => c && c.prop);
  if (!conds.length) return false;
  let any = false, run = true;
  conds.forEach((c, i) => { if (i > 0 && c.join === 'or') { any = any || run; run = true; } run = run && condMatches(row, c); });
  return any || run;
}
/** La date est passée : la fin si elle existe, sinon le début, comparée à aujourd'hui (jour entier). Sans date : jamais passée. */
export function datePassed(row, dp, today = todayIso()) {
  const d = row.props?.[dp]?.date, last = toInputs(d?.end || d?.start || '').date;
  return !!last && last < today;
}
/** Ce que le volet doit montrer, dans l'ordre : d'abord les dates les plus proches, les sans-date à la fin. */
export function pinnedRows(rows, v, dp, today = todayIso()) {
  const p = v.pins || {}, ids = new Set(p.ids || []), ex = new Set(p.excluded || []), out = [];
  for (const r of rows) {
    if (datePassed(r, dp, today)) continue;
    const manual = ids.has(r.id), auto = !ex.has(r.id) && rulesMatch(r, p.rules);
    if (manual || auto) out.push({ row: r, manual, auto: auto && !manual });
  }
  const start = (x) => toInputs(x.row.props?.[dp]?.date?.start || '').date || '9999';
  return out.sort((a, b) => start(a).localeCompare(start(b)) || String(a.row.title).localeCompare(String(b.row.title), 'fr'));
}
export const isPinned = (r, v, dp, today) => pinnedRows([r], v, dp, today).length > 0;

/** Ménage : retire des listes les éléments disparus, passés, ou qui ne correspondent plus. Renvoie true si la vue a changé. */
export function cleanPins(rows, v, dp, today = todayIso()) {
  const p = v.pins; if (!p) return false;
  const byId = new Map(rows.map((r) => [r.id, r])); let changed = false;
  const keepIds = (p.ids || []).filter((id) => { const r = byId.get(id); return r && !datePassed(r, dp, today); });
  if (keepIds.length !== (p.ids || []).length) { p.ids = keepIds; changed = true; }
  // « retiré à la main » n'a de sens que tant que la règle le sélectionnerait : sinon on l'oublie (il reviendra si la règle le reprend plus tard)
  const keepEx = (p.excluded || []).filter((id) => { const r = byId.get(id); return r && !datePassed(r, dp, today) && rulesMatch(r, p.rules); });
  if (keepEx.length !== (p.excluded || []).length) { p.excluded = keepEx; changed = true; }
  return changed;
}

export function togglePin(v, row, on) {
  const p = (v.pins = v.pins || { ids: [], excluded: [], rules: [] });
  p.ids = (p.ids || []).filter((x) => x !== row.id); p.excluded = (p.excluded || []).filter((x) => x !== row.id);
  if (on) p.ids.push(row.id);
  else if (rulesMatch(row, p.rules)) p.excluded.push(row.id); // épinglé par la règle : on le retire du volet sans toucher à la règle
}

/** Le volet. c = contexte de la base ; onChange() enregistre la vue puis redessine. */
export function pinPane(c, v, dp, onChange) {
  const list = pinnedRows(c.rows, v, dp), open = isOpen(c.page.id, v.id), side = pinSide();
  const toggle = h('button', { class: 'btn small pin-toggle', title: open ? 'Replier les épinglés' : 'Déplier les épinglés', 'aria-expanded': String(open), 'aria-label': 'Épinglés',
    onclick: () => { setOpen(c.page.id, v.id, !open); c.redraw(); } }, vi('pin', 14), open ? 'Épinglés' : '', h('span', { class: 'rel-tag' }, String(list.length)),
    vi(open === (side === 'right') ? 'chevron-right' : 'chevron-left', 14));
  const pane = h('aside', { class: `pin-pane ${open ? '' : 'closed'} side-${side}`, 'aria-label': 'Éléments épinglés' });
  if (!open) { pane.append(toggle); return pane; }
  const head = h('div', { class: 'pin-head' }, toggle, h('span', { class: 'ip-spacer' }),
    c.editable ? h('button', { class: 'btn small', title: 'Règles d’épinglage automatique', onclick: () => rulesDialog(c, v, onChange) }, vi('sliders-horizontal', 14), 'Règles', (v.pins?.rules || []).some((x) => x.prop) ? h('span', { class: 'rel-tag' }, String((v.pins.rules).filter((x) => x.prop).length)) : null) : null);
  const body = h('div', { class: 'pin-list' }, list.length ? list.map(({ row: r, auto }) => {
    const badges = c.cardProps(v).filter((p) => p !== dp).map((p) => c.badge(c.schema[p], r.props?.[p])).filter(Boolean);
    const d = r.props?.[dp]?.date, when = d?.start ? c.formatDate(d) : '';
    return h('div', { class: 'pin-item', title: r.title },
      h('a', { class: 'pin-link', href: `/#/page/${r.id}`, onclick: (e) => { e.preventDefault(); c.open(r); } },
        h('div', { class: 'pin-t' }, iconNode(r.icon, 14, 'file-text'), h('span', {}, r.title || 'Sans titre')),
        when ? h('div', { class: 'pin-d muted small' }, vi('calendar', 12), when) : null,
        badges.length ? h('div', { class: 'cal-props' }, badges) : null),
      c.editable && !r.locked ? h('button', { class: 'icon-btn pin-off', title: auto ? 'Retirer des épinglés (règle automatique)' : 'Désépingler', 'aria-label': `Désépingler ${r.title || ''}`,
        onclick: () => { togglePin(v, r, false); onChange(); } }, vi('pin-off', 16)) : null,
      auto ? h('span', { class: 'pin-auto muted small', title: 'Épinglé par une règle' }, vi('zap', 12)) : null);
  }) : h('div', { class: 'muted small pad' }, 'Rien d’épinglé. Épinglez un élément du calendrier (icône punaise) ou créez une règle.'));
  pane.append(head, body);
  return pane;
}

function rulesDialog(c, v, onChange) {
  const p = (v.pins = v.pins || { ids: [], excluded: [], rules: [] });
  let rules = (p.rules || []).map((r) => ({ ...r }));
  const props = c.allProps;
  const optionsOf = (name) => { const d = c.schema[name], t = d?.type; return ['select', 'status', 'multi_select'].includes(t) ? (d[t]?.options || []).map((o) => o.name) : t === 'checkbox' ? ['Oui', 'Non'] : null; };
  const box = h('div', { class: 'pin-rules' });
  const redraw = () => {
    box.replaceChildren(h('p', { class: 'muted small' }, 'Un élément qui correspond est épinglé automatiquement, tant que sa date n’est pas passée. « Et » prime sur « ou ».'),
      ...rules.map((r, i) => {
        const opts = r.prop ? optionsOf(r.prop) : null;
        const valEl = !NEEDS_VALUE(r.op) ? null : opts
          ? h('select', { class: 'input', 'aria-label': 'Valeur', onchange: (e) => { r.value = e.target.value; } }, h('option', { value: '' }, '—'), opts.map((o) => h('option', { value: o, selected: o === r.value }, o)))
          : h('input', { class: 'input', placeholder: 'Valeur', 'aria-label': 'Valeur', value: r.value || '', oninput: (e) => { r.value = e.target.value; } });
        return h('div', { class: 'pin-rule' },
          i === 0 ? h('span', { class: 'pin-join muted small' }, 'Si') : h('select', { class: 'input pin-join', 'aria-label': 'Lien avec la règle précédente', onchange: (e) => { r.join = e.target.value; } },
            h('option', { value: 'and', selected: r.join !== 'or' }, 'et'), h('option', { value: 'or', selected: r.join === 'or' }, 'ou')),
          h('select', { class: 'input', 'aria-label': 'Propriété', onchange: (e) => { r.prop = e.target.value; r.value = ''; redraw(); } }, h('option', { value: '' }, 'Propriété…'), props.map((x) => h('option', { value: x, selected: x === r.prop }, x))),
          h('select', { class: 'input', 'aria-label': 'Comparaison', onchange: (e) => { r.op = e.target.value; redraw(); } }, OPS.map(([k, l]) => h('option', { value: k, selected: k === (r.op || 'is') }, l))),
          valEl, h('button', { class: 'icon-btn', title: 'Supprimer la condition', 'aria-label': 'Supprimer la condition', onclick: () => { rules.splice(i, 1); redraw(); } }, vi('x', 16)));
      }),
      h('button', { class: 'btn small', onclick: () => { rules.push({ prop: '', op: 'is', value: '', join: 'and' }); redraw(); } }, vi('plus', 14), 'Ajouter une condition'));
  };
  rules.forEach((r) => { r.op = r.op || 'is'; });
  redraw();
  const m = modal('Épinglage automatique', h('div', {}, box, h('div', { class: 'pin-rules-foot' },
    h('button', { class: 'btn', onclick: () => m.close() }, 'Annuler'),
    h('button', { class: 'btn primary', onclick: () => {
      p.rules = rules.filter((r) => r.prop).map((r) => ({ prop: r.prop, op: r.op || 'is', value: NEEDS_VALUE(r.op || 'is') ? String(r.value || '') : '', join: r.join === 'or' ? 'or' : 'and' }));
      m.close(); toast('Règles enregistrées'); onChange();
    } }, 'Enregistrer'))), { wide: true });
}
