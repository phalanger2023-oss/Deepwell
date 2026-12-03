// Mentions « @ » dans les titres de pages et de lignes de base de données : @date, @page (même menu que dans le texte, en plus léger).
import { h } from './util.js';
import { atomLabel } from './richtext.js';
import { prettify, formatDate, pickDate, todayIso } from './dates.js';
import { iconNode, kindIcon } from './icons.js';

const txt = (c) => ({ type: 'text', text: { content: c, link: null }, plain_text: c, annotations: {}, href: null });
const mention = (m, plain) => ({ type: 'mention', mention: m, plain_text: plain, annotations: {}, href: null });

/** Remplit le titre (h1 éditable ou non) à partir d'un texte riche : texte brut + atomes de mention non éditables. */
export function titleToDom(el, rt) {
  const nodes = rt.map((r) => {
    if (r.type !== 'mention') return document.createTextNode(r.plain_text ?? r.text?.content ?? '');
    const kind = r.mention?.type || 'x', a = document.createElement('span');
    a.className = `atom atom-${kind}`; a.contentEditable = 'false'; a.dataset.rt = JSON.stringify(r);
    a.textContent = kind === 'page' ? prettify(atomLabel(r)) : atomLabel(r);
    return a;
  });
  if (nodes.length && nodes[nodes.length - 1].nodeType === 1) nodes.push(document.createTextNode('\u200b')); // sans texte après une mention finale, le curseur ne peut pas se placer derrière
  el.replaceChildren(...nodes);
}

/** Relit le titre : tableau de texte riche (textes fusionnés, mentions conservées). */
export function domToRt(el) {
  const out = [];
  const push = (s) => { s = s.replace(/\u200b/g, '').replace(/\n/g, ' '); if (!s) return; const l = out[out.length - 1]; if (l?.type === 'text') { l.text.content += s; l.plain_text += s; } else out.push(txt(s)); };
  for (const n of el.childNodes) {
    if (n.nodeType === 3) push(n.textContent);
    else if (n.dataset?.rt) { try { out.push(JSON.parse(n.dataset.rt)); } catch { push(n.textContent); } }
    else if (n.nodeName !== 'BR') push(n.textContent);
  }
  return out;
}

/** Branche le menu « @ » sur un titre éditable. hooks : { searchPages(q), recentPages(), onChange() }. */
export function attachTitleMentions(el, hooks) {
  let menu = null, items = [], sel = 0, seq = 0, ctx = null; // ctx : { node, start, end }
  const close = () => { seq++; menu?.remove(); menu = null; items = []; ctx = null; };
  const caretCtx = () => {
    const s = getSelection(); if (!s.rangeCount || !s.isCollapsed) return null;
    const r = s.getRangeAt(0), n = r.startContainer; if (n.nodeType !== 3 || !el.contains(n)) return null;
    const m = /@([^\s@]*)$/.exec(n.textContent.slice(0, r.startOffset)); if (!m) return null;
    return { node: n, start: r.startOffset - m[0].length, end: r.startOffset, q: m[1] };
  };
  const insert = (rt) => {
    const c = ctx; close(); el.focus(); if (!c?.node.isConnected) return;
    const r = document.createRange(); r.setStart(c.node, c.start); r.setEnd(c.node, c.end); r.deleteContents();
    const tmp = document.createElement('div'); titleToDom(tmp, [rt]);
    const space = document.createTextNode(' '); r.insertNode(space); r.insertNode(tmp.firstChild);
    const nr = document.createRange(); nr.setStart(space, 1); nr.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(nr);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const draw = () => {
    if (!items.length) { menu?.remove(); menu = null; return; }
    const first = !menu; menu ||= h('div', { class: 'ctx-menu title-mention', role: 'listbox' }); // pas de focus volé : le curseur reste dans le titre
    menu.replaceChildren(...items.map((it, i) => h('button', { class: i === sel ? 'sel' : '', role: 'option', onmousedown: (e) => { e.preventDefault(); it.run(); } },
      it.icon ? (typeof it.icon === 'string' ? h('span', { class: 'mi-gap' }, it.icon) : it.icon) : null, h('span', { class: 'mi-label' }, it.label), it.sub ? h('span', { class: 'mi-hint' }, it.sub) : null)));
    if (first) document.body.append(menu);
    const rr = getSelection().rangeCount ? getSelection().getRangeAt(0).getBoundingClientRect() : el.getBoundingClientRect(), b = rr.height ? rr : el.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(b.left, innerWidth - menu.offsetWidth - 8))}px`; menu.style.top = `${Math.min(b.bottom + 6, innerHeight - menu.offsetHeight - 8)}px`;
  };
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const rank = (nq, ...fields) => { let best = 9; for (const f of fields) { const w = norm(f); if (!w) continue; if (w === nq) return 0; if (w.startsWith(nq)) best = Math.min(best, 1); else if (w.split(/[\s_-]+/).some((x) => x.startsWith(nq))) best = Math.min(best, 2); else if (w.includes(nq)) best = Math.min(best, 3); } return best; };
  async function open(c) {
    const my = ++seq, nq = norm(c.q); ctx = c;
    const tpl = !!hooks.isTemplate?.(); // dans un modèle : « Aujourd'hui » / « Maintenant » sont des repères, remplacés à la création de la page
    const tm = (kind, label) => mention({ type: 'template_mention', template_mention: { type: 'template_mention_date', template_mention_date: kind } }, label);
    const nowIso = () => new Date().toISOString();
    const dates = [
      tpl ? { icon: '📌', label: 'Maintenant', sub: 'remplacé à la création de la page', kw: 'maintenant now heure', run: () => insert(tm('now', '@Maintenant')) }
        : { icon: '🕒', label: 'Maintenant', sub: formatDate(nowIso()) + ' (date et heure)', kw: 'maintenant now heure', run: () => { const n = nowIso(); insert(mention({ type: 'date', date: { start: n, end: null, time_zone: null } }, n)); } },
      tpl ? { icon: '📌', label: 'Aujourd’hui', sub: 'remplacé à la création de la page', kw: 'aujourd hui today', run: () => insert(tm('today', '@Aujourd’hui')) }
        : { icon: '📅', label: 'Aujourd’hui', sub: formatDate(todayIso(0)), kw: 'aujourd hui today', run: () => insert(mention({ type: 'date', date: { start: todayIso(0), end: null, time_zone: null } }, todayIso(0))) },
      { icon: '📅', label: 'Demain', sub: formatDate(todayIso(1)), kw: 'tomorrow', run: () => insert(mention({ type: 'date', date: { start: todayIso(1), end: null, time_zone: null } }, todayIso(1))) },
      { icon: '📅', label: 'Hier', sub: formatDate(todayIso(-1)), kw: 'yesterday', run: () => insert(mention({ type: 'date', date: { start: todayIso(-1), end: null, time_zone: null } }, todayIso(-1))) },
    ].filter((d) => !nq || rank(nq, d.label, d.kw) < 9 || 'date'.startsWith(nq));
    if (!nq || nq.startsWith('dat') || 'choisir une date calendrier'.includes(nq)) dates.push({ icon: '🗓', label: 'Choisir une date…', run: async () => {
      const c2 = ctx; seq++; menu?.remove(); menu = null;
      const d = await pickDate({}); ctx = c2; if (d && !d.remove) insert(mention({ type: 'date', date: d }, d.start)); else { ctx = null; el.focus(); }
    } });
    const rows = (list) => list.slice(0, 8).map((p) => ({ icon: iconNode(p.icon, 18, kindIcon(p.kind)), label: prettify(p.title) || 'Sans titre', sub: p.parent_title ? prettify(p.parent_title) : '', run: () => insert(mention({ type: 'page', page: { id: p.id } }, p.title || 'Sans titre')) }));
    // classement par pertinence : les dates (Maintenant, Aujourd'hui…) passent avant les pages qui ne les égalent pas
    const show = (pages, final) => {
      if (my !== seq) return;
      const base = [...dates, ...pages];
      items = base.map((it, i) => [!nq ? (dates.includes(it) ? 0 : 1) : rank(nq, it.label, it.kw || ''), i, it]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
      sel = Math.min(sel, Math.max(0, items.length - 1)); if (!items.length && !final) return; draw();
    };
    show(rows(nq ? [] : (hooks.recentPages?.() || [])), !nq);
    if (nq) { try { show(rows(await hooks.searchPages(c.q)), true); } catch { show([], true); } }
  }
  // clic sur une date du titre : la modifier (et y ajouter une heure)
  el.addEventListener('click', async (e) => {
    const a = e.target.closest?.('.atom-date'); if (!a || !el.isContentEditable) return;
    e.preventDefault(); let item; try { item = JSON.parse(a.dataset.rt); } catch { return; }
    const d = await pickDate(item.mention?.date || {}); if (!d) return;
    if (d.remove) a.remove(); else { item.mention.date = d; item.plain_text = d.start; a.dataset.rt = JSON.stringify(item); a.textContent = formatDate(d); }
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  el.addEventListener('input', () => { const c = caretCtx(); if (c) { sel = 0; open(c); } else close(); });
  el.addEventListener('keydown', (e) => {
    if (!menu) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; draw(); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); items[sel]?.run(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  }, true);
  el.addEventListener('blur', () => setTimeout(() => { if (menu && document.activeElement !== el) close(); }, 150));
}
