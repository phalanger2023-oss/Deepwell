/**
 * Vues d'une base de données : Tableau, Kanban (type Trello), Calendrier, Galerie, Liste.
 * Les vues sont enregistrées avec la base (champ `views`) ; les données restent au format Notion (propriétés, options, dates).
 */
import { h, ask, modal, toast, confirmBox, safeUrl, uuid } from './util.js';
import { rtPlain, plainRt, richTitleNodes } from './richtext.js';
import { api } from './api.js';
import { redBar } from './clins.js';
import { propText, userLabel, propEditor, titleKey, sortKey, compareProps, EDITABLE } from './database.js';
import { vi, iconNode, ICON_COLORS } from './icons.js';
import { autoClose } from './menus.js';
import { toInputs, fromInputs, userTz, formatDate, todayIso, prettify } from './dates.js';
import { pinPane, pinnedRows, togglePin, cleanPins, pinSide } from './calpins.js';

const TYPES = [['table', 'Tableau', 'table'], ['board', 'Kanban', 'kanban'], ['calendar', 'Calendrier', 'calendar-days'], ['gallery', 'Galerie', 'layout-grid'], ['list', 'Liste', 'list']];
const typeInfo = (t) => TYPES.find((x) => x[0] === t) || TYPES[0];
const pad = (n) => String(n).padStart(2, '0');
const hexOf = (c) => ICON_COLORS[c] || '#9b9a97';
const chip = (opt) => h('span', { class: 'chip', style: `background:color-mix(in srgb, ${hexOf(opt?.color)} 22%, transparent)` }, opt?.name ?? '');

/** Cellule « lecture seule » compacte d'une propriété pour les cartes. */
function propBadge(def, prop) {
  if (!prop) return null;
  const v = prop[prop.type];
  if (prop.type === 'select' || prop.type === 'status') return v ? chip(v) : null;
  if (prop.type === 'multi_select') return v?.length ? h('span', { class: 'chips' }, v.map(chip)) : null;
  if (prop.type === 'checkbox') return h('span', { class: 'muted' }, v ? '☑' : '☐');
  if (prop.type === 'people' || prop.type === 'created_by' || prop.type === 'last_edited_by') { const us = prop.type === 'people' ? v || [] : v ? [v] : []; return us.length ? h('span', { class: 'chips' }, us.map((u) => h('span', { class: 'person-chip', title: userLabel(u) }, h('span', { class: 'person-dot' }, userLabel(u).slice(0, 1).toUpperCase()), userLabel(u)))) : null; }
  const t = propText(prop);
  return t ? h('span', { class: 'card-prop' }, t) : null;
}

/** Aperçu latéral d'une entrée (glisse depuis la droite) : la page complète, dans un cadre, avec « Ouvrir en plein écran ». */
let activePeek = null; // aperçu latéral actuellement ouvert (un seul à la fois)
function peekRow(r, onChange) {
  activePeek?.dispose(); // remplace l'aperçu précédent sans toucher à l'historique (son entrée est réutilisée)
  const top = window === window.top; // un aperçu dans un aperçu : pas d'entrée d'historique supplémentaire
  // Le bouton « Retour » du navigateur ferme l'aperçu : il occupe une entrée d'historique (même adresse) tant qu'il est ouvert.
  const hadEntry = !!history.state?.dwPeek;
  if (top && !hadEntry) history.pushState({ dwPeek: 1 }, '');
  const frame = h('iframe', { class: 'peek-frame', src: `/?peek=1#/page/${r.id}`, title: r.title || 'Entrée' });
  const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.modal, .ctx-menu, .palette')) close(); };
  const onPop = () => close(null, true); // « Retour » du navigateur : l'entrée est déjà quittée
  let done = false;
  const dispose = () => { done = true; document.removeEventListener('keydown', onKey, true); window.removeEventListener('popstate', onPop); if (activePeek?.dispose === dispose) activePeek = null; wrap.remove(); };
  const close = async (toHash, viaBack) => {
    if (done) return; done = true;
    document.removeEventListener('keydown', onKey, true); window.removeEventListener('popstate', onPop); if (activePeek?.dispose === dispose) activePeek = null;
    try { await frame.contentWindow?.__dwFlush?.(); } catch { /* cadre déjà fermé */ }
    wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 180);
    if (top && !viaBack && history.state?.dwPeek) { if (toHash) { location.replace(toHash); toHash = null; } else history.back(); } // on rend l'entrée d'historique (plein écran : elle est remplacée, pas empilée)
    if (toHash) location.hash = toHash;
    // la page de la base est redessinée (données à jour) : on garde la position de défilement, comme si rien n'avait bougé
    const sc = document.querySelector('.scroll') || document.scrollingElement, y = sc?.scrollTop || 0;
    const hs = [...document.querySelectorAll('.db-scroll, .kb-board')].map((e, i) => [i, e.scrollLeft]);
    const cs = [...document.querySelectorAll('.kb-cards')].map((e) => e.scrollTop); // défilement propre à chaque colonne du Kanban
    window.dispatchEvent(new Event('dw-refresh-page')); onChange?.();
    if (y || hs.some(([, x]) => x) || cs.some(Boolean)) { let n = 0; const back = () => { const c2 = [...document.querySelectorAll('.kb-cards')]; cs.forEach((t, i) => { if (c2[i] && t) c2[i].scrollTop = t; }); const s2 = document.querySelector('.scroll') || document.scrollingElement; if (s2) s2.scrollTop = y; const e2 = [...document.querySelectorAll('.db-scroll, .kb-board')]; hs.forEach(([i, x]) => { if (e2[i]) e2[i].scrollLeft = x; }); if (++n < 20 && (n < 6 || !s2 || Math.abs(s2.scrollTop - y) > 2)) setTimeout(back, 60); }; setTimeout(back, 60); }
  };
  const wrap = h('div', { class: 'peek-wrap' }, h('div', { class: 'peek-back', onclick: () => close() }),
    h('aside', { class: 'peek', role: 'dialog', 'aria-label': 'Aperçu de l’entrée' }, h('div', { class: 'peek-head' },
      h('button', { class: 'btn small', onclick: () => close(`#/page/${r.id}`) }, vi('maximize-2', 14), 'Ouvrir en plein écran'),
      h('span', { class: 'ip-spacer' }), h('button', { class: 'icon-btn', title: 'Fermer (Échap)', 'aria-label': 'Fermer', onclick: () => close() }, vi('x', 18))), frame));
  document.querySelector('.peek-wrap')?.remove();
  activePeek = { dispose };
  if (top) window.addEventListener('popstate', onPop);
  document.body.append(wrap); setTimeout(() => wrap.classList.add('in'), 20);
  document.addEventListener('keydown', onKey, true);
}

/**
 * « Attraper » le fond d'une vue avec la souris pour la faire défiler (comme une main sur une carte) : tableau, Kanban, galerie, liste, calendrier.
 * Horizontal : le tableau ou le Kanban s'il déborde ; vertical : la page. Cartes, liens, boutons et champs gardent leur comportement normal.
 */
const NO_GRAB = 'button, input, select, textarea, label, th, [contenteditable]:not([contenteditable="false"]), [draggable="true"], .kb-card, .cal-ev, .add-col, .cal-plus, .kb-track';
function grabScroll(body) {
  body.addEventListener('mousedown', (e) => {
    // Une carte du Kanban se déplace d'une colonne à l'autre : pour la saisir comme fond, clic molette ou Maj + glisser.
    const forced = !!e.target.closest('.kb-card') && (e.button === 1 || (e.button === 0 && e.shiftKey));
    if (!(e.button === 0 || forced) || (e.target.closest(NO_GRAB) && !forced)) return;
    const link = e.target.closest('a'), cardLink = forced || link?.matches('.gal-card, .lst-row'); // cartes de la galerie, lignes de la liste : on peut les attraper, un simple clic les ouvre toujours
    if (link && !cardLink) return;
    e.preventDefault(); // pas de sélection de texte, ni de « glisser le lien » / glisser-déposer de la carte pendant qu'on fait défiler
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); // le clic sur le fond sort quand même d'un champ en cours de saisie
    const hs = e.target.closest('.kb-board, .db-scroll') || body.querySelector('.kb-board, .db-scroll'), vs = body.closest('.scroll') || document.scrollingElement;
    const x0 = e.clientX, y0 = e.clientY, sx = hs ? hs.scrollLeft : 0, sy = vs ? vs.scrollTop : 0;
    let on = false;
    const move = (m) => {
      if (!on) { if (Math.abs(m.clientX - x0) + Math.abs(m.clientY - y0) < 4) return; on = true; body.classList.add('panning'); getSelection()?.removeAllRanges(); }
      if (hs && hs.scrollWidth > hs.clientWidth) hs.scrollLeft = sx - (m.clientX - x0);
      if (vs) vs.scrollTop = sy - (m.clientY - y0);
    };
    const up = () => {
      body.classList.remove('panning'); document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
      if (on && cardLink) { const kill = (ev) => { ev.stopPropagation(); ev.preventDefault(); }; window.addEventListener('click', kill, true); setTimeout(() => window.removeEventListener('click', kill, true), 0); } // un glisser n'ouvre pas la fiche
    };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  });
}

/** Pastille jaune : ancienne page du recueil pas encore mise à jour (ouvrir la page pour la mettre à jour). */
/** Titre d'une ligne : barre noire « expurgée » si la ligne est verrouillée. */
const ttl = (r) => {
  if (r.locked) return h('span', { class: 'red-title' }, redBar(r.id), h('span', { class: 'red-tag' }, 'REDACTED'));
  const rt = Object.values(r.props || {}).find((x) => x?.type === 'title')?.title; // titre riche : garde les mentions (@date, @page) si elles sont encore à jour
  const nodes = rt && rtPlain(rt) === r.title ? richTitleNodes(rt) : null;
  return nodes ? h('span', { class: 'rt-title' }, ...nodes) : (prettify(r.title) || 'Sans titre');
};
const legacyDot = (r) => (r.legacy ? h('span', { class: 'arch-dot', title: 'À mettre à jour : ouvre la page pour la moderniser', 'aria-label': 'À mettre à jour' }) : null);
/** Champs « propriétés à choisir avant la création » (titre exclu) : remplit vals au fil des choix ; skip = propriétés déjà imposées. */
function createPropFields(c, vals, skip = []) {
  const out = [], no = new Set([c.tk, ...skip]);
  for (const k of c.allProps.filter((p) => !no.has(p) && c.schema[p] && EDITABLE.includes(c.schema[p].type) && c.schema[p].type !== 'unique_id')) {
    const ed = propEditor(c.schema[k], null, true, (np) => { vals[k] = np; });
    out.push(h('div', { class: 'create-field' }, h('span', { class: 'muted small' }, k), ed));
  }
  out.forEach((f) => f.querySelectorAll('input:not([type=checkbox]):not([type=number]):not([type=date]), textarea, [contenteditable="true"]').forEach((el) => { el.setAttribute('spellcheck', 'true'); el.setAttribute('lang', 'fr'); }));
  return out;
}

/** Fenêtre « nouvel élément » : titre, modèle et propriétés au choix (Kanban : colonne imposée ; calendrier : jour imposé). */
async function newItemDialog(c, heading, forced) {
  let tpls = [];
  try { tpls = await api.get(`/api/pages/${c.page.id}/templates`); } catch { /* sans modèle : création simple */ }
  const vals = {}, defId = c.page.props?.dw_default_template, input = h('input', { class: 'input', placeholder: 'Titre (facultatif avec un modèle)', autofocus: true });
  const propBox = h('div', { class: 'create-form' }, createPropFields(c, vals, Object.keys(forced || {})));
  const sel = h('select', { class: 'input' }, h('option', { value: '' }, 'Aucun modèle (carte vide)'), tpls.map((t) => h('option', { value: t.id, selected: t.id === defId ? true : null }, t.title || 'Sans titre')));
  if (defId && tpls.some((t) => t.id === defId)) sel.value = defId;
  const go = async (btn) => {
    btn.disabled = true;
    try {
      const t = tpls.find((x) => x.id === sel.value), title = input.value.trim();
      const props = { ...vals, ...(forced || {}) }; // la colonne où l'on crée la carte l'emporte sur les propriétés choisies
      if (t) await c.createFromTemplate(t, { title, props, stay: true });
      else { const r = await c.createRow(title, props); if (c.schoolDrive()) api.post(`/api/school/pages/${r.id}/folder`).catch(() => {}); }
      m.close(); c.redraw();
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  };
  const ok = h('button', { class: 'btn primary', onclick: (e) => go(e.currentTarget) }, 'Créer');
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok.click(); } });
  const m = modal(heading, h('div', {}, h('label', { class: 'btn-field' }, h('span', { class: 'btn-fl' }, 'Titre'), input),
    tpls.length ? h('label', { class: 'btn-field' }, h('span', { class: 'btn-fl' }, 'Modèle'), sel) : h('p', { class: 'muted small' }, 'Aucun modèle dans cette base pour l’instant.'),
    propBox.children.length ? h('div', {}, h('p', { class: 'muted small' }, 'Propriétés (facultatif)'), propBox) : '',
    h('div', { class: 'row-end' }, ok)));
  setTimeout(() => input.focus(), 30);
}

export function renderDatabase(host, { page, rows, role, onChange }) {
  const editable = role === 'edit' || role === 'owner';
  const schema = page.schema || { Name: { id: 'title', name: 'Name', type: 'title', title: {} } };
  const tk = titleKey(schema);
  const allProps = [tk, ...Object.keys(schema).filter((k) => k !== tk)];
  let views = page.views?.length ? page.views : [{ id: 'v-table', name: 'Tableau', type: 'table' }];
  const memoKey = `dw_view_${page.id}`;
  let activeId = (() => { try { return localStorage.getItem(memoKey); } catch { return null; } })();
  if (!views.some((v) => v.id === activeId)) activeId = views[0].id;
  let filter = '', calMonth = null;
  const view = () => views.find((v) => v.id === activeId);
  if (editable && !host._dwDrop) { // glisser une page depuis la barre latérale sur la base : elle devient une ligne
    host._dwDrop = true;
    host.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('text/dw-page')) { e.preventDefault(); host.classList.add('db-drop'); } });
    host.addEventListener('dragleave', (e) => { if (!host.contains(e.relatedTarget)) host.classList.remove('db-drop'); });
    host.addEventListener('drop', async (e) => {
      host.classList.remove('db-drop'); const id = e.dataTransfer.getData('text/dw-page'); if (!id || id === page.id) return; e.preventDefault();
      try { await api.patch(`/api/pages/${id}`, { parent_id: page.id }); toast('Ajouté à la base'); window.dispatchEvent(new Event('dw-refresh-tree')); window.dispatchEvent(new Event('dw-refresh-page')); } catch (x) { toast(x.message, 'error'); }
    });
  }

  const saveSchema = () => api.patch(`/api/pages/${page.id}`, { schema }).catch((e) => toast(e.message, 'error'));
  const saveViews = () => api.patch(`/api/pages/${page.id}`, { views }).catch((e) => toast(e.message, 'error'));
  const visibleProps = (v) => (v.props ? [tk, ...v.props.filter((p) => p !== tk && schema[p])] : allProps); // l'ordre de v.props est l'ordre d'affichage choisi (le titre reste en tête)
  const cardProps = (v) => (v.props ? v.props.filter((p) => p !== tk && schema[p]) : allProps.filter((p) => p !== tk && p !== v.group_by && (v.type === 'calendar' ? p !== v.date_prop : true) && ['select', 'status', 'multi_select', 'date', 'number', 'checkbox', 'people', 'url'].includes(schema[p].type)).slice(0, 3));
  const firstOf = (types) => allProps.find((p) => types.includes(schema[p].type));

  async function commitRow(r, col, np) {
    if (r.locked) { toast('Page verrouillée : ouvre-la et saisis le code avant de la modifier', 'error'); return; }
    r.props = { ...(r.props || {}), [col]: np };
    const patch = { props: r.props };
    if (col === tk) { r.title = rtPlain(np.title); patch.title = r.title; }
    try { const res = await api.patch(`/api/pages/${r.id}`, patch); if (res?.title && col !== tk) { r.title = res.title; r.props = { ...r.props, [tk]: { type: 'title', title: plainRt(res.title) } }; draw(); onChange?.(); } else if (col === tk) onChange?.(); } catch (e) { toast(e.message, 'error'); }
  }
  async function createRow(title = '', extra = {}) {
    const created = await api.post('/api/pages', { parent_id: page.id, title });
    const row = { id: created.id, title, icon: null, cover: null, props: { ...(created.props || {}), [tk]: { type: 'title', title: plainRt(title) }, ...extra } };
    rows.push(row);
    await api.patch(`/api/pages/${row.id}`, { props: row.props });
    onChange?.();
    return row;
  }
  /** Écran de création : titre + propriétés choisies avant de créer la ligne, avec correcteur orthographique. */
  function openCreate() {
    const vals = {}, fields = h('div', { class: 'create-form' });
    const title = h('textarea', { class: 'input create-title', rows: 2, placeholder: 'Titre', spellcheck: 'true', lang: 'fr', 'aria-label': 'Titre' });
    fields.append(h('label', { class: 'create-field' }, h('span', { class: 'muted small' }, 'Titre'), title));
    let tplSel = null; // modèle choisi (propriétés et contenu copiés, vos valeurs ci-dessous restent prioritaires)
    const tplBox = h('div', { class: 'create-field', hidden: true }, h('span', { class: 'muted small' }, 'Modèle'));
    api.get(`/api/pages/${page.id}/templates`).then((tpls) => {
      if (!tpls.length) return;
      const sel = h('select', { class: 'input', 'aria-label': 'Modèle', onchange: (e) => { tplSel = tpls.find((t) => t.id === e.target.value) || null; } }, h('option', { value: '' }, 'Aucun (ligne vide)'), tpls.map((t) => h('option', { value: t.id, selected: page.props?.dw_default_template === t.id && !tplSel && (tplSel = t) }, t.title || 'Sans titre')));
      tplBox.append(sel); tplBox.hidden = false;
    }).catch(() => {});
    fields.append(tplBox);
    fields.append(...createPropFields({ schema, allProps, tk }, vals));
    const go = h('button', { class: 'btn primary', onclick: async () => {
      go.disabled = true;
      try { const r = tplSel ? await createFromTemplate(tplSel, { title: title.value.trim() || undefined, props: { ...vals }, stay: true }) : await createRow(title.value.trim(), { ...vals }); m.close(); if (view().type === 'table') draw(); else open(r); }
      catch (e) { toast(e.message, 'error'); go.disabled = false; }
    } }, 'Créer');
    const m = modal('Nouvelle ligne avec propriétés', h('div', {}, fields, h('div', { class: 'row-end' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Annuler'), go)), { wide: true });
    setTimeout(() => title.focus(), 30);
  }
  // clic sur une entrée : aperçu latéral (par défaut) ou page complète (option de la base)
  const fullDefault = () => !!page.props?.dw_open_full;
  const schoolOn = () => !!page.props?.dw_school?.enabled;
  const schoolDrive = () => !!(page.props?.dw_school?.enabled && page.props?.dw_school?.options?.drive);
  const newChapter = async () => {
    try {
      const r = await createRow('', {});
      try { const f = await api.post(`/api/school/pages/${r.id}/folder`); if (f?.pending) toast('Chapitre créé. Google ne répond pas : le dossier Drive sera créé automatiquement dès que possible.'); }
      catch (e) { toast(e.message, 'error'); }
      if (view().type === 'table') { draw(); host.querySelector('tbody tr:last-child .title-cell .cell-input')?.focus(); } else open(r);
    } catch (e) { toast(e.message, 'error'); }
  };
  // Nouvelle ligne depuis un modèle (propriétés + contenu copiés, mentions « @Today » remplacées par la date du jour)
  async function createFromTemplate(t, { title, props: forced, stay } = {}) {
    const created = await api.post(`/api/pages/${page.id}/from-template/${t.id}`, { today: todayIso(), ...(title ? { title } : {}), ...(forced ? { props: forced } : {}) });
    const row = { id: created.id, title: created.title || '', icon: created.icon, cover: null, props: created.props || {} };
    rows.push(row); onChange?.();
    if (schoolDrive()) {
      try { const f = await api.post(`/api/school/pages/${row.id}/folder`); if (f?.pending) toast('Chapitre créé. Google ne répond pas : le dossier Drive sera créé automatiquement dès que possible.'); }
      catch (e) { toast(e.message, 'error'); }
    }
    if (stay) return row;
    draw(); open(row);
  }
  const openTemplates = async (anchor) => { try { (await import('./templates.js')).openTemplateMenu(anchor, { page, rows, onPick: (t) => createFromTemplate(t).catch((e) => toast(e.message, 'error')) }); } catch (e) { toast(e.message, 'error'); } };
  // Valeurs par défaut : chaque nouvelle ligne (bouton, Kanban, calendrier, bouton d'automatisation) les reçoit ; une colonne du Kanban ou un modèle les remplace.
  const DEF_TYPES = ['select', 'status', 'multi_select', 'checkbox', 'number', 'rich_text', 'url', 'email', 'phone_number'];
  const defCandidates = () => allProps.filter((p) => p !== tk && DEF_TYPES.includes(schema[p].type));
  const defCount = () => Object.keys(page.props?.dw_defaults || {}).filter((k) => schema[k]).length;
  const emptyFor = (t) => ({ type: t, [t]: t === 'multi_select' || t === 'rich_text' ? [] : t === 'checkbox' ? false : null });
  const openDefaults = () => {
    const defs = { ...(page.props?.dw_defaults || {}) };
    const persist = async () => {
      const props = { ...(page.props || {}), dw_defaults: defs };
      if (!Object.keys(defs).length) delete props.dw_defaults;
      try { await api.patch(`/api/pages/${page.id}`, { props }); page.props = props; } catch (e) { toast(e.message, 'error'); }
    };
    const box = h('div', { class: 'defs' });
    const redraw = () => {
      const used = Object.keys(defs).filter((k) => schema[k]), free = defCandidates().filter((p) => !used.includes(p));
      const adder = free.length ? h('select', { class: 'input', onchange: async (e) => { const k = e.target.value; if (!k) return; defs[k] = emptyFor(schema[k].type); await persist(); redraw(); } },
        h('option', { value: '' }, 'Ajouter une valeur par défaut…'), free.map((p) => h('option', { value: p }, p))) : null;
      box.replaceChildren(...[
        used.length ? null : h('p', { class: 'muted small' }, 'Aucune valeur par défaut. Exemple : « Statut » = « À faire » pour que chaque nouvelle ligne arrive dans cette colonne du Kanban.'),
        ...used.map((k) => h('div', { class: 'defs-row' }, h('span', { class: 'defs-name' }, k),
          h('span', { class: 'defs-val' }, propEditor(schema[k], defs[k], true, async (np) => { defs[k] = np; await persist(); }, saveSchema)),
          h('button', { class: 'icon-btn', title: 'Retirer cette valeur par défaut', onclick: async () => { delete defs[k]; await persist(); redraw(); } }, vi('x', 15)))),
        adder].filter(Boolean));
    };
    redraw();
    modal('Valeurs par défaut des nouvelles lignes', h('div', {}, box,
      h('p', { class: 'muted small' }, 'Elles s’appliquent aux nouvelles lignes (bouton « Nouvelle ligne », modèles, boutons d’automatisation). Une colonne du Kanban ou un modèle qui indique déjà une valeur garde la sienne.')));
  };
  const openSchoolSettings = async () => { try { (await import('./school.js')).openDatabaseSettings(page, { onSaved: () => draw() }); } catch (e) { toast(e.message, 'error'); } };
  const open = (r, forceFull) => { if (forceFull || fullDefault()) location.hash = `#/page/${r.id}`; else peekRow(r, onChange); };
  host.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="/#/page/"]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    const r = rows.find((x) => a.getAttribute('href') === `/#/page/${x.id}`);
    if (r) { e.preventDefault(); open(r); }
  });
  const matches = (r) => !filter || (r.title + ' ' + allProps.map((c) => propText(r.props?.[c])).join(' ')).toLowerCase().includes(filter.toLowerCase());
  // Les lignes verrouillées (valeurs masquées) reprennent la place que leur donne le serveur (rang de tri), au lieu de tomber en bas.
  const sorted = (list, v) => {
    if (!(v.sort?.prop && schema[v.sort.prop])) return list;
    const pr = v.sort.prop, desc = v.sort.dir === 'desc', open = list.filter((r) => !r.locked), shut = list.filter((r) => r.locked);
    open.sort((a, b) => compareProps(a.props?.[pr], b.props?.[pr], v.sort.dir));
    shut.map((r) => ({ r, i: r.srank?.[pr] == null ? Infinity : desc ? (r.total || list.length) - 1 - r.srank[pr] : r.srank[pr] })).sort((a, b) => a.i - b.i).forEach(({ r, i }) => open.splice(Math.min(i, open.length), 0, r));
    return open;
  };
  let exProm = null; const excerpts = () => (exProm ||= api.get(`/api/pages/${page.id}/excerpts`).catch(() => ({})));
  const cal = {}; // état de navigation du calendrier (non enregistré)
  /** Menu clic droit d'une ligne (liste, galerie, tableau) : ouvrir, renommer, verrouiller avec un code, supprimer. */
  async function rowMenu(e, r, extra) {
    e.preventDefault(); e.stopPropagation();
    const x = e.clientX, y = e.clientY;
    const { popMenu } = await import('./menus.js');
    let own = false;
    if (!r.locked) { try { own = !!(await api.get(`/api/pages/${r.id}/lock`)).own; } catch { /* pas propriétaire : pas d'entrée de verrou */ } }
    const lock = (mode) => window.dispatchEvent(new CustomEvent('dw-row-lock', { detail: { id: r.id, mode, done: () => window.dispatchEvent(new Event('dw-refresh-page')) } }));
    popMenu(x, y, [
      { label: 'Ouvrir', icon: 'file-text', fn: () => open(r) },
      { label: 'Ouvrir en plein écran', icon: 'maximize-2', fn: () => { location.hash = `#/page/${r.id}`; } },
      editable && !r.locked ? { label: 'Renommer…', icon: 'pencil', fn: async () => {
        const n = await ask('Renommer', 'Titre', r.title || ''); if (n === null || !n.trim() || n.trim() === r.title) return;
        await commitRow(r, tk, { type: 'title', title: plainRt(n.trim()) }); draw();
      } } : null,
      ...(extra || []),
      { label: 'Copier le lien', icon: 'link-2', fn: async () => { try { await navigator.clipboard.writeText(`${location.origin}/#/page/${r.id}`); toast('Lien copié'); } catch { toast('Copie impossible', 'error'); } } },
      editable ? { label: 'Dupliquer la ligne', icon: 'copy', fn: async () => { try { await api.post(`/api/pages/${r.id}/duplicate`); toast('Ligne dupliquée'); window.dispatchEvent(new Event('dw-refresh-page')); } catch (err) { toast(err.message, 'error'); } } } : null,
      editable ? { label: 'Enregistrer comme modèle', icon: 'copy', fn: async () => { try { await (await import('./templates.js')).templateFromRow(page, r); } catch (err) { toast(err.message, 'error'); } } } : null,
      editable && !r.locked ? { label: 'Déplacer vers…', icon: 'arrow-right', fn: () => window.dispatchEvent(new CustomEvent('dw-row-move', { detail: { id: r.id } })) } : null,
      editable ? 'sep' : null,
      editable && !r.locked ? (own ? { label: 'Modifier le code, la durée ou la note…', icon: 'lock', fn: () => lock('edit') } : { label: 'Rendre privée (verrouiller avec un code)…', icon: 'lock', fn: () => lock('set') }) : null,
      editable && !r.locked && own ? { label: 'Reverrouiller maintenant', icon: 'lock', fn: () => lock('now') } : null,
      editable && !r.locked && own ? { label: 'Retirer le verrou…', icon: 'lock-open', fn: () => lock('remove') } : null,
      editable ? 'sep' : null,
      editable ? { label: 'Supprimer', icon: 'trash-2', danger: true, fn: async () => {
        if (!await confirmBox(`Supprimer « ${r.title || 'Sans titre'} » ? La page part à la corbeille.`)) return;
        await api.del(`/api/pages/${r.id}`); rows.splice(rows.indexOf(r), 1); draw();
      } } : null,
    ]);
  }
  const ctx = { page, schema, tk, allProps, editable, rows, rowMenu, commitRow, createRow, createFromTemplate, schoolDrive, open, saveSchema, saveViews, cal, badge: propBadge, formatDate, redraw: () => draw(), matches, sorted, cardProps, visibleProps, excerpts };

  // ---------- onglets de vues + barre d'outils ----------
  const body = h('div', { class: 'dbv-body' });
  grabScroll(body);
  function draw() {
    const v = view();
    const tabs = h('div', { class: 'dbv-tabs' }, views.map((x) => h('button', { class: `dbv-tab ${x.id === activeId ? 'on' : ''}`, onclick: () => { activeId = x.id; try { localStorage.setItem(memoKey, activeId); } catch {} draw(); },
      oncontextmenu: (e) => { if (editable) { e.preventDefault(); viewMenu(e.currentTarget, x); } } }, vi(typeInfo(x.type)[2], 15), x.name,
      editable && x.id === activeId ? h('span', { class: 'dbv-more', title: 'Options de la vue', onclick: (e) => { e.stopPropagation(); viewMenu(e.currentTarget, x); } }, vi('ellipsis', 15)) : null)),
    editable ? h('button', { class: 'dbv-add', title: 'Ajouter une vue', onclick: (e) => addViewMenu(e.currentTarget) }, vi('plus', 15), 'Vue') : null);
    const tools = h('div', { class: 'dbv-tools' }, h('input', { class: 'input dbv-filter', placeholder: 'Filtrer…', value: filter, oninput: (e) => { filter = e.target.value; clearTimeout(draw.t); draw.t = setTimeout(() => drawBody(), 120); } }), ...toolControls(v),
      editable && schoolDrive() ? h('button', { class: 'btn small', title: 'Crée la page du chapitre et son dossier sur Google Drive', onclick: newChapter }, vi('folder', 14), 'Nouveau chapitre') : null,
      editable && defCandidates().length ? h('button', { class: 'btn small', title: 'Valeurs par défaut des nouvelles lignes', onclick: openDefaults }, vi('sliders-horizontal', 14), 'Par défaut', defCount() ? h('span', { class: 'rel-tag' }, defCount()) : null) : null,
      editable ? h('button', { class: 'btn small', title: 'Réglages de la base', onclick: openSchoolSettings }, vi('settings', 14), 'Réglages', schoolOn() ? h('span', { class: 'rel-tag' }, 'Scolaire') : null) : null,
      editable ? h('span', { class: 'btn-split' },
        h('button', { class: 'btn primary small', title: 'Nouvelle ligne (clic droit : choisir un modèle)', oncontextmenu: (e) => { e.preventDefault(); openTemplates(e.currentTarget); }, onclick: async () => {
          const defId = page.props?.dw_default_template; // modèle par défaut : la page est créée et ouverte directement
          if (defId) { try { await createFromTemplate({ id: defId }); return; } catch (e) { if (!/introuvable/i.test(e.message || '')) { toast(e.message, 'error'); return; } } }
          try { const r = await createRow('', {}); if (v.type === 'table') { draw(); host.querySelector('tbody tr:last-child .title-cell .cell-input')?.focus(); } else open(r); } catch (e) { toast(e.message, 'error'); }
        } }, vi('plus', 14), 'Nouvelle ligne'),
        h('button', { class: 'btn primary small btn-split-arrow', title: 'Nouvelle ligne avec propriétés', 'aria-label': 'Nouvelle ligne avec propriétés', onclick: openCreate }, vi('pencil', 14)),
        h('button', { class: 'btn primary small btn-split-arrow', title: 'Nouvelle ligne depuis un modèle', 'aria-label': 'Choisir un modèle', onclick: (e) => openTemplates(e.currentTarget) }, vi('chevron-down', 14))) : null);
    host.replaceChildren(tabs, tools, body);
    drawBody();
  }
  function drawBody() {
    const v = view(); body.replaceChildren();
    ({ table: drawTable, board: drawBoard, calendar: drawCalendar, gallery: drawGallery, list: drawList }[v.type] || drawTable)(body, v, ctx);
    if (restoredFor !== activeId) { restoredFor = activeId; restorePos(); } // 1re fois qu'on affiche cette vue : on retrouve où on en était
  }

  // ---------- position dans la vue (défilement) : retenue par base et par vue, retrouvée après avoir changé de page ----------
  let restoredFor = null, restoring = false, saveT = 0, scrollHooked = false;
  const posKey = () => `dw_pos_${page.id}_${activeId}`;
  const pageSc = () => host.closest('.scroll') || document.scrollingElement;
  function savePos() {
    if (restoring || !host.isConnected) return;
    const x = [...host.querySelectorAll('.kb-board, .db-scroll')].map((e) => Math.round(e.scrollLeft)), cols = [...host.querySelectorAll('.kb-cards')].map((e) => Math.round(e.scrollTop)), y = Math.round(pageSc()?.scrollTop || 0);
    try { if (x.some(Boolean) || cols.some(Boolean) || y) localStorage.setItem(posKey(), JSON.stringify({ x, cols, y })); else localStorage.removeItem(posKey()); } catch { /* stockage plein ou refusé */ }
  }
  function restorePos() {
    let p = null; try { p = JSON.parse(localStorage.getItem(posKey()) || 'null'); } catch { /* ignoré */ }
    if (!scrollHooked) { // un seul jeu d'écouteurs par affichage de la base
      scrollHooked = true; const later = () => { clearTimeout(saveT); saveT = setTimeout(savePos, 150); };
      host.addEventListener('scroll', later, true); pageSc()?.addEventListener('scroll', later, { passive: true });
    }
    if (!p) return;
    restoring = true; let n = 0;
    const apply = () => {
      [...host.querySelectorAll('.kb-board, .db-scroll')].forEach((e, i) => { if (p.x?.[i]) e.scrollLeft = p.x[i]; });
      [...host.querySelectorAll('.kb-cards')].forEach((e, i) => { if (p.cols?.[i]) e.scrollTop = p.cols[i]; });
      if (p.y && pageSc()) pageSc().scrollTop = p.y;
      if (++n < 8) requestAnimationFrame(apply); else restoring = false; // les cartes et images arrivent en plusieurs temps : quelques tentatives
    };
    requestAnimationFrame(apply);
  }

  // contrôles propres à chaque vue (regroupement, propriété date, tri, propriétés visibles)
  function toolControls(v) {
    const out = [];
    const sel = (label, options, cur, onPick) => {
      const s = h('select', { class: 'input dbv-sel', title: label, disabled: !editable }, options.map(([val, l]) => h('option', { value: val, selected: val === cur }, l)));
      s.onchange = () => onPick(s.value);
      return h('label', { class: 'dbv-ctl' }, h('span', {}, label), s);
    };
    if (v.type === 'board') out.push(sel('Regrouper par', allProps.filter((p) => ['select', 'status'].includes(schema[p].type)).map((p) => [p, p]), v.group_by || firstOf(['select', 'status']) || '', (p) => { v.group_by = p; saveViews(); draw(); }));
    if (v.type === 'calendar') out.push(sel('Date', allProps.filter((p) => schema[p].type === 'date').map((p) => [p, p]), v.date_prop || firstOf(['date']) || '', (p) => { v.date_prop = p; saveViews(); draw(); }));
    {
      out.push(sel('Trier', [['', '—'], ...allProps.map((p) => [p, p])], v.sort?.prop || '', (p) => { v.sort = p ? { prop: p, dir: v.sort?.dir || 'asc' } : null; saveViews(); draw(); }));
      if (v.sort?.prop) out.push(sel('Ordre', [['asc', 'Croissant ▲'], ['desc', 'Décroissant ▼']], v.sort.dir === 'desc' ? 'desc' : 'asc', (d) => { v.sort.dir = d; saveViews(); draw(); }));
    }
    out.push(h('button', { class: 'btn small', onclick: (e) => propsMenu(e.currentTarget, v) }, vi('sliders-horizontal', 14), 'Propriétés'));
    return out;
  }
  function propsMenu(anchor, v) {
    document.querySelector('.ctx-menu')?.remove();
    const card = v.type === 'board' || v.type === 'gallery' || v.type === 'list' || v.type === 'calendar';
    let order = (card ? cardProps(v) : visibleProps(v)).filter((p) => p !== tk); // propriétés affichées, dans l'ordre d'affichage
    const list = h('div', { class: 'ctx-menu db-props' });
    const commit = () => { v.props = [tk, ...order]; saveViews(); draw(); drawMenu(); };
    const move = (p, d) => { const i = order.indexOf(p), j = i + d; if (j < 0 || j >= order.length) return; [order[i], order[j]] = [order[j], order[i]]; commit(); };
    const row = (p, shown) => h('div', { class: 'bm-color prop-row' },
      h('label', { class: 'prop-lab' }, h('input', { type: 'checkbox', checked: shown, disabled: !editable, onchange: (e) => { order = e.target.checked ? [...order, p] : order.filter((x) => x !== p); commit(); } }), p),
      shown && editable ? h('span', { class: 'prop-move' },
        h('button', { class: 'icon-btn', title: 'Monter', 'aria-label': `Monter ${p}`, disabled: order.indexOf(p) === 0, onclick: () => move(p, -1) }, vi('chevron-up', 14)),
        h('button', { class: 'icon-btn', title: 'Descendre', 'aria-label': `Descendre ${p}`, disabled: order.indexOf(p) === order.length - 1, onclick: () => move(p, 1) }, vi('chevron-down', 14))) : null);
    function drawMenu() {
      const hidden = allProps.filter((p) => p !== tk && !order.includes(p));
      list.replaceChildren(h('div', { class: 'bm-title' }, 'Propriétés affichées'), ...order.map((p) => row(p, true)), ...(hidden.length ? [h('div', { class: 'bm-title prop-sub' }, 'Masquées'), ...hidden.map((p) => row(p, false))] : []));
    }
    drawMenu();
    const r = anchor.getBoundingClientRect(); list.style.left = `${r.left}px`; list.style.top = `${r.bottom + 4}px`; document.body.append(list);
    autoClose(list);
  }
  function addViewMenu(anchor) {
    document.querySelector('.ctx-menu')?.remove();
    const m = h('div', { class: 'ctx-menu' }, h('div', { class: 'bm-title' }, 'Nouvelle vue'), TYPES.map(([t, l, ico]) => h('button', { onclick: async () => {
      m.remove();
      const v = { id: uuid(), name: l, type: t };
      if (t === 'board') v.group_by = firstOf(['select', 'status']); if (t === 'calendar') v.date_prop = firstOf(['date']);
      views = [...views, v]; activeId = v.id; await saveViews(); draw();
    } }, vi(ico, 16), l)));
    const r = anchor.getBoundingClientRect(); m.style.left = `${r.left}px`; m.style.top = `${r.bottom + 4}px`; document.body.append(m);
    autoClose(m);
  }
  function viewMenu(anchor, v) {
    document.querySelector('.ctx-menu')?.remove();
    const items = [['Renommer', 'pencil', async () => { const n = (await ask('Nom de la vue', 'Nom', v.name))?.trim(); if (n) { v.name = n; await saveViews(); draw(); } }],
      ['Dupliquer', 'copy', async () => { const c = { ...JSON.parse(JSON.stringify(v)), id: uuid(), name: `${v.name} (copie)` }; views = [...views, c]; activeId = c.id; await saveViews(); draw(); }]];
    items.push([fullDefault() ? 'Ouvrir les entrées dans un aperçu latéral' : 'Ouvrir les entrées en plein écran par défaut', fullDefault() ? 'panel-right' : 'maximize-2', async () => {
      page.props = { ...(page.props || {}), dw_open_full: !fullDefault() }; await api.patch(`/api/pages/${page.id}`, { props: page.props }); toast(fullDefault() ? 'Les entrées s’ouvrent en plein écran' : 'Les entrées s’ouvrent dans un aperçu latéral');
    }]);
    if (views.length > 1) items.push(['Supprimer la vue', 'trash-2', async () => { if (await confirmBox(`Supprimer la vue « ${v.name} » ? Les données ne sont pas supprimées.`)) { views = views.filter((x) => x.id !== v.id); activeId = views[0].id; await saveViews(); draw(); } }, true]);
    const m = h('div', { class: 'ctx-menu' }, items.map(([l, ico, fn, danger]) => h('button', { class: danger ? 'danger' : '', onclick: () => { m.remove(); Promise.resolve().then(fn).catch((e) => toast(e.message, 'error')); } }, vi(ico, 16), l)));
    const r = anchor.getBoundingClientRect(); m.style.left = `${r.left}px`; m.style.top = `${r.bottom + 4}px`; document.body.append(m);
    autoClose(m);
  }

  draw();
}

// ====================================================================== TABLEAU
function drawTable(root, v, c) {
  const { schema, tk, editable } = c, cols = c.visibleProps(v);
  const list = c.sorted(c.rows.filter(c.matches), v);
  let sortBy = v.sort?.prop || null, sortDir = v.sort?.dir === 'desc' ? -1 : 1;
  const table = h('table', { class: 'db-table' });
  /** Numérote (1, 2, 3…) les lignes qui n'ont pas encore de valeur dans la colonne, à la suite de la plus grande valeur existante. */
  const numberRows = async (col) => {
    let m = 0; for (const r of c.rows) { const n = r.props?.[col]?.number; if (Number.isFinite(n) && n > m) m = n; }
    for (const r of c.rows) if (!Number.isFinite(r.props?.[col]?.number)) await c.commitRow(r, col, { type: 'number', number: ++m });
  };
  const toggleAuto = async (col) => {
    const d = schema[col], on = !d.number?.auto_increment;
    if (on && !(await confirmBox(`Activer la numérotation automatique de « ${col} » ? Les nouvelles lignes recevront automatiquement le numéro suivant, et les lignes sans numéro seront numérotées maintenant.`))) return;
    d.number = { ...(d.number || {}), auto_increment: on }; await c.saveSchema();
    if (on) await numberRows(col);
    c.redraw();
  };
  const addColumn = async () => {
    const name = (await ask('Nouvelle colonne', 'Nom de la propriété'))?.trim();
    if (!name || schema[name]) return;
    const types = [['rich_text', 'Texte'], ['number', 'Nombre'], ['auto_number', 'Numéro automatique'], ['select', 'Sélection'], ['multi_select', 'Multi-sélection'], ['date', 'Date'], ['checkbox', 'Case à cocher'], ['url', 'URL'], ['email', 'E-mail'], ['phone_number', 'Téléphone']];
    const sel = h('select', { class: 'input' }, types.map(([t, l]) => h('option', { value: t }, l)));
    const m = modal('Type de propriété', h('div', {}, sel, h('div', { class: 'row-end' }, h('button', { class: 'btn primary', onclick: async () => {
      const auto = sel.value === 'auto_number', t = auto ? 'number' : sel.value;
      schema[name] = { id: `c${Date.now().toString(36)}`, name, type: t, [t]: ['select', 'multi_select'].includes(t) ? { options: [] } : auto ? { format: 'number', auto_increment: true } : {} };
      m.close(); await c.saveSchema();
      if (auto) await numberRows(name);
      c.redraw();
    } }, 'Ajouter'))));
  };
  const head = h('tr', {}, cols.map((col) => h('th', { onclick: () => { sortDir = sortBy === col ? -sortDir : 1; sortBy = col; v.sort = { prop: col, dir: sortDir > 0 ? 'asc' : 'desc' }; c.redraw(); }, title: 'Trier' },
    h('span', { class: 'th-type' }, schema[col].type === 'title' ? 'Aa' : '·'), ` ${col}`, v.sort?.prop === col ? (v.sort.dir === 'desc' ? ' ▼' : ' ▲') : '',
    editable && schema[col].type === 'number' ? h('button', { class: `th-auto ${schema[col].number?.auto_increment ? 'on' : ''}`, title: schema[col].number?.auto_increment ? 'Numérotation automatique activée (cliquer pour désactiver)' : 'Activer la numérotation automatique', onclick: (e) => { e.stopPropagation(); toggleAuto(col); } }, '#') : null,
    editable && col !== tk ? h('button', { class: 'th-x', title: 'Supprimer la colonne', onclick: async (e) => { e.stopPropagation(); if (await confirmBox(`Supprimer la colonne « ${col} » ? Les valeurs restent dans les lignes mais ne seront plus affichées.`)) { delete schema[col]; await c.saveSchema(); c.redraw(); } } }, '✕') : null)),
  editable ? h('th', { class: 'add-col', onclick: addColumn, title: 'Ajouter une propriété' }, '＋') : null);
  const body = list.map((r) => r.locked ? h('tr', { class: 'row-locked' }, cols.map((col, i) => h('td', { class: col === tk ? 'title-cell' : '' },
      col === tk ? h('div', { class: 'title-wrap' }, h('a', { href: `/#/page/${r.id}`, class: 'open-row', title: 'Page verrouillée : ouvrir pour saisir le code' }, vi('lock', 15)), ttl(r)) : redBar(r.id, i + 1))),
    editable ? h('td', { class: 'row-x' }) : null)
    : h('tr', { onmousedown: (e) => { e.currentTarget._prevFocus = document.activeElement; }, oncontextmenu: (e) => { const t = e.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'); if (!t || e.currentTarget._prevFocus !== t) c.rowMenu(e, r); } }, cols.map((col) => h('td', { class: col === tk ? 'title-cell' : '' },
    col === tk ? h('div', { class: 'title-wrap' }, h('a', { href: `/#/page/${r.id}`, class: 'open-row', title: 'Ouvrir' }, iconNode(r.icon, 16, 'file-text')), legacyDot(r),
      propEditor(schema[col], r.props?.[col] || { type: 'title', title: plainRt(r.title) }, editable, (np) => c.commitRow(r, col, np), c.saveSchema))
      : propEditor(schema[col], r.props?.[col], editable, (np) => c.commitRow(r, col, np), c.saveSchema))),
  editable ? h('td', { class: 'row-x' }, h('button', { class: 'icon-btn', title: 'Supprimer la ligne', onclick: async () => { await api.del(`/api/pages/${r.id}`); c.rows.splice(c.rows.indexOf(r), 1); c.redraw(); } }, vi('trash-2', 15))) : null));
  table.replaceChildren(h('thead', {}, head), h('tbody', {}, body));
  root.replaceChildren(h('div', { class: 'db-scroll' }, table), h('div', { class: 'muted small dbv-count' }, `${list.length} ligne${list.length > 1 ? 's' : ''}`));
}

// ====================================================================== KANBAN
function drawBoard(root, v, c) {
  const { schema, tk, editable } = c, gp = v.group_by || c.allProps.find((p) => ['select', 'status'].includes(schema[p].type));
  if (!gp || !schema[gp]) {
    root.replaceChildren(h('div', { class: 'dbv-empty' }, h('p', {}, 'Un Kanban a besoin d’une propriété de type Sélection ou Statut pour former ses colonnes.'),
      editable ? h('button', { class: 'btn primary', onclick: async () => {
        schema.Statut = { id: `c${Date.now().toString(36)}`, name: 'Statut', type: 'select', select: { options: [{ name: 'À faire', color: 'gray' }, { name: 'En cours', color: 'blue' }, { name: 'Terminé', color: 'green' }] } };
        v.group_by = 'Statut'; await c.saveSchema(); await c.saveViews(); c.redraw();
      } }, 'Créer une propriété « Statut »') : null));
    return;
  }
  const def = schema[gp], type = def.type, options = def[type]?.options || [];
  const list = c.rows.filter(c.matches);
  const valueOf = (r) => r.props?.[gp]?.[type]?.name ?? null;
  const groups = [...options.map((o) => ({ key: o.name, opt: o })), { key: null, opt: null }];
  const moveTo = async (rowId, key) => {
    const r = c.rows.find((x) => x.id === rowId); if (!r || valueOf(r) === key) return;
    const opt = options.find((o) => o.name === key);
    await c.commitRow(r, gp, { type, [type]: key == null ? null : opt || { name: key, color: 'default' } }); c.redraw();
  };
  // Nouvelle carte : titre + modèle (celui par défaut de la base est présélectionné). La colonne où l'on crée la carte l'emporte sur le modèle.
  const newCardDialog = (key, forced) => newItemDialog(c, key ? `Nouvelle carte — ${key}` : 'Nouvelle carte', forced);
  // Clic droit (ou appui long) sur une carte : ouvrir, renommer, déplacer vers une colonne, supprimer.
  async function cardMenu(e, r) {
    e.preventDefault();
    const [{ popMenu }] = [await import('./menus.js')];
    popMenu(e.clientX, e.clientY, [
      { label: 'Ouvrir', icon: 'file-text', fn: () => c.open(r) },
      editable && !r.locked ? { label: 'Renommer…', icon: 'pencil', fn: async () => {
        const n = await ask('Renommer', 'Titre', r.title || ''); if (n === null || !n.trim() || n.trim() === r.title) return;
        await c.commitRow(r, tk, { type: 'title', title: plainRt(n.trim()) }); c.redraw();
      } } : null,
      editable && !r.locked ? { header: 'Déplacer vers' } : null,
      ...(editable && !r.locked ? groups.filter((g) => g.key !== valueOf(r) && !(g.key == null && !options.length)).map((g) => ({ label: g.key ?? 'Sans valeur', icon: 'arrow-right', fn: () => moveTo(r.id, g.key).then(() => c.redraw()) })) : []),
      editable && !r.locked ? 'sep' : null,
      editable && !r.locked ? { label: 'Rendre privée (code)…', icon: 'lock', fn: () => window.dispatchEvent(new CustomEvent('dw-row-lock', { detail: { id: r.id, mode: 'auto', done: () => window.dispatchEvent(new Event('dw-refresh-page')) } })) } : null,
      editable ? 'sep' : null,
      editable ? { label: 'Supprimer', icon: 'trash-2', danger: true, fn: async () => {
        if (!await confirmBox(`Supprimer « ${r.title || 'Sans titre'} » ? La page part à la corbeille.`)) return;
        await api.del(`/api/pages/${r.id}`); c.rows.splice(c.rows.indexOf(r), 1); c.redraw();
      } } : null,
    ]);
  }
  const cols = groups.map(({ key, opt }) => {
    const cards = list.filter((r) => valueOf(r) === key);
    if (key == null && !cards.length && options.length) return null; // « Sans valeur » masquée quand elle est vide
    const col = h('div', { class: 'kb-col', 'data-key': key ?? '' });
    col.addEventListener('dragover', (e) => { if (editable && e.dataTransfer.types.includes('text/dw-row')) { e.preventDefault(); col.classList.add('over'); } });
    col.addEventListener('dragleave', (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); });
    col.addEventListener('drop', (e) => { col.classList.remove('over'); const id = e.dataTransfer.getData('text/dw-row'); if (id) { e.preventDefault(); moveTo(id, key); } });
    const addBtn = editable ? h('button', { class: 'kb-add', onclick: () => newCardDialog(key, { [gp]: { type, [type]: key == null ? null : opt } }) }, vi('plus', 14), 'Nouvelle carte') : null;
    col.append(h('div', { class: 'kb-head' }, opt ? chip(opt) : h('span', { class: 'chip' }, 'Sans valeur'), h('span', { class: 'muted small' }, cards.length)),
      h('div', { class: 'kb-cards' }, c.sorted(cards, v).map((r) => card(r))), addBtn);
    return col;
  }).filter(Boolean);
  // Écran tactile (Chromebook…) : le glisser-déposer du navigateur ne marche pas au doigt. Appui long sur la carte (~0,3 s), puis on la glisse vers une colonne ;
  // un simple glissement du doigt fait défiler le tableau comme d'habitude, un appui court ouvre la fiche.
  function touchDrag(el, r) {
    el.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      const t0 = e.touches[0]; let x = t0.clientX, y = t0.clientY, on = false, ghost = null, raf = 0, colEl = null;
      el.draggable = false; // sinon Chrome lance son propre glisser-déposer (qui ne finit jamais au doigt)
      const timer = setTimeout(() => {
        on = true; navigator.vibrate?.(15); el.classList.add('dragging');
        const b = el.getBoundingClientRect(); ghost = el.cloneNode(true); ghost.classList.add('kb-ghost'); ghost.style.cssText = `position:fixed;left:${b.left}px;top:${b.top}px;width:${b.width}px;z-index:300;pointer-events:none;opacity:.9;transform:rotate(2deg);box-shadow:0 8px 24px rgba(0,0,0,.25)`;
        document.body.append(ghost); frame();
      }, 300);
      const frame = () => {
        if (!on) return;
        const b = el.getBoundingClientRect(); void b;
        ghost.style.left = `${x - ghost.offsetWidth / 2}px`; ghost.style.top = `${y - 20}px`;
        const rb = board.getBoundingClientRect(), edge = 70, sc = pageScroller().getBoundingClientRect();
        const dx = x < rb.left + edge ? -speed(rb.left + edge - x, edge) : x > rb.right - edge ? speed(x - (rb.right - edge), edge) : 0;
        const top = Math.max(sc.top, 0), bottom = Math.min(sc.bottom, innerHeight);
        const dy = y < top + edge ? -speed(top + edge - y, edge) : y > bottom - edge ? speed(y - (bottom - edge), edge) : 0;
        if (dx) board.scrollLeft += dx; if (dy) pageScroller().scrollTop += dy;
        const under = document.elementFromPoint(x, y)?.closest('.kb-col') || null;
        if (under !== colEl) { colEl?.classList.remove('over'); colEl = under; colEl?.classList.add('over'); }
        raf = requestAnimationFrame(frame);
      };
      const move = (m) => {
        const t = m.touches[0]; x = t.clientX; y = t.clientY;
        if (!on) { if (Math.abs(x - t0.clientX) + Math.abs(y - t0.clientY) > 10) { clearTimeout(timer); end(false); } return; } // le doigt bouge avant l'appui long : c'est un défilement
        if (m.cancelable) m.preventDefault();
      };
      const end = (drop, ev) => {
        clearTimeout(timer); cancelAnimationFrame(raf);
        el.removeEventListener('touchmove', move); el.removeEventListener('touchend', up); el.removeEventListener('touchcancel', cancel);
        el.draggable = true; el.classList.remove('dragging'); ghost?.remove(); colEl?.classList.remove('over');
        if (on && ev?.cancelable) ev.preventDefault(); // pas de « clic » après un glisser
        if (on && drop && colEl) moveTo(r.id, colEl.dataset.key === '' ? null : colEl.dataset.key);
      };
      const up = (u) => end(true, u), cancel = (u) => end(false, u);
      el.addEventListener('touchmove', move, { passive: false }); el.addEventListener('touchend', up); el.addEventListener('touchcancel', cancel);
    }, { passive: true });
    el.addEventListener('contextmenu', (e) => { if (e.sourceCapabilities?.firesTouchEvents || el.classList.contains('dragging')) e.preventDefault(); }); // l'appui long ne doit pas ouvrir le menu du navigateur
  }
  function card(r) {
    const props = c.cardProps(v).filter((p) => p !== gp).map((p) => propBadge(schema[p], r.props?.[p])).filter(Boolean);
    const el = h('div', { class: `kb-card${r.locked ? ' card-locked' : ''}`, draggable: editable && !r.locked ? 'true' : null, onclick: () => c.open(r) },
      h('div', { class: 'kb-title' }, iconNode(r.icon, 16, 'file-text'), ttl(r), legacyDot(r)), props.length ? h('div', { class: 'kb-props' }, props) : null);
    el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/dw-row', r.id); e.dataTransfer.effectAllowed = 'move'; el.classList.add('dragging'); });
    el.addEventListener('dragend', () => el.classList.remove('dragging'));
    el.addEventListener('contextmenu', (e) => { if (!e.sourceCapabilities?.firesTouchEvents && !el.classList.contains('dragging')) cardMenu(e, r); });
    if (editable) touchDrag(el, r);
    return el;
  }
  const addGroup = editable ? h('button', { class: 'kb-newcol', onclick: async () => {
    const n = (await ask('Nouveau groupe', 'Nom de la colonne'))?.trim(); if (!n || options.some((o) => o.name === n)) return;
    def[type] = { ...def[type], options: [...options, { name: n, color: 'default' }] }; await c.saveSchema(); c.redraw();
  } }, vi('plus', 14), 'Groupe') : null;
  const board = h('div', { class: 'kb-board' }, ...cols, addGroup);
  // Barre de navigation en haut : toujours visible quand le Kanban déborde ; on tire le curseur, ou on clique pour sauter.
  const thumb = h('div', { class: 'kb-thumb' }), track = h('div', { class: 'kb-track', title: 'Faire défiler les colonnes' }, thumb);
  thumb.addEventListener('mousedown', (e) => {
    e.preventDefault(); e.stopPropagation();
    const x0 = e.clientX, s0 = board.scrollLeft, k = board.scrollWidth / track.clientWidth;
    const move = (m) => { board.scrollLeft = s0 + (m.clientX - x0) * k; };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); thumb.classList.remove('drag'); };
    thumb.classList.add('drag'); document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  });
  track.addEventListener('mousedown', (e) => { if (e.target === thumb) return; e.preventDefault(); const r = track.getBoundingClientRect(); board.scrollLeft = ((e.clientX - r.left) / r.width) * board.scrollWidth - board.clientWidth / 2; });
  const wrap = h('div', { class: 'kb-wrap' }, track, board,
    h('button', { class: 'kb-nav prev', title: 'Colonnes précédentes', 'aria-label': 'Colonnes précédentes', onclick: () => board.scrollBy({ left: -Math.max(240, board.clientWidth * 0.8), behavior: 'smooth' }) }, vi('chevron-left', 18)),
    h('button', { class: 'kb-nav next', title: 'Colonnes suivantes', 'aria-label': 'Colonnes suivantes', onclick: () => board.scrollBy({ left: Math.max(240, board.clientWidth * 0.8), behavior: 'smooth' }) }, vi('chevron-right', 18)));
  const sync = () => {
    const max = board.scrollWidth - board.clientWidth; wrap.classList.toggle('can-prev', board.scrollLeft > 2); wrap.classList.toggle('can-next', board.scrollLeft < max - 2); wrap.classList.toggle('can-scroll', max > 2);
    if (max > 2) { thumb.style.width = `${(board.clientWidth / board.scrollWidth) * 100}%`; thumb.style.left = `${(board.scrollLeft / board.scrollWidth) * 100}%`; }
  };
  board.addEventListener('scroll', sync, { passive: true });
  // Molette : sur le fond ou l'en-tête d'une colonne, elle fait défiler le Kanban de gauche à droite (dans une colonne, elle reste verticale).
  board.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.target.closest('.kb-cards') || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || board.scrollWidth <= board.clientWidth) return;
    e.preventDefault(); board.scrollLeft += e.deltaY;
  }, { passive: false });
  // Carte glissée vers un bord : le tableau (et la page, vers le haut / le bas de l'écran) défile tout seul.
  let raf = 0, vx = 0, vy = 0, lastOver = 0;
  const pageScroller = () => board.closest('.scroll') || document.scrollingElement;
  // plus de survol (carte lâchée ailleurs) pendant 0,4 s : on s'arrête
  const loop = () => { if ((!vx && !vy) || performance.now() - lastOver > 400) { vx = vy = 0; raf = 0; return; } board.scrollLeft += vx; if (vy) pageScroller().scrollTop += vy; raf = requestAnimationFrame(loop); };
  const speed = (d, edge) => Math.min(26, 4 + Math.round((Math.min(d, edge) / edge) * 22));
  board.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes('text/dw-row')) return;
    lastOver = performance.now();
    const r = board.getBoundingClientRect(), sc = pageScroller().getBoundingClientRect(), edge = 80;
    vx = e.clientX < r.left + edge ? -speed(r.left + edge - e.clientX, edge) : e.clientX > r.right - edge ? speed(e.clientX - (r.right - edge), edge) : 0;
    const top = Math.max(sc.top, 0), bottom = Math.min(sc.bottom, innerHeight);
    vy = e.clientY < top + edge ? -speed(top + edge - e.clientY, edge) : e.clientY > bottom - edge ? speed(e.clientY - (bottom - edge), edge) : 0;
    if ((vx || vy) && !raf) raf = requestAnimationFrame(loop);
  });
  const stopAuto = () => { vx = vy = 0; };
  board.addEventListener('dragleave', (e) => { const r = board.getBoundingClientRect(); if (e.clientX <= r.left || e.clientX >= r.right || e.clientY <= r.top || e.clientY >= r.bottom) stopAuto(); }); // (relatedTarget n'est pas fiable pendant un glisser)
  board.addEventListener('drop', stopAuto); board.addEventListener('dragend', stopAuto);
  root.replaceChildren(wrap);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(sync).observe(board);
  requestAnimationFrame(sync);
}

// ====================================================================== CALENDRIER
function drawCalendar(root, v, c) {
  const { schema, editable } = c, dp = v.date_prop || c.allProps.find((p) => schema[p].type === 'date');
  if (!dp || !schema[dp]) {
    root.replaceChildren(h('div', { class: 'dbv-empty' }, h('p', {}, 'Un calendrier a besoin d’une propriété de type Date.'),
      editable ? h('button', { class: 'btn primary', onclick: async () => { schema.Date = { id: `c${Date.now().toString(36)}`, name: 'Date', type: 'date', date: {} }; v.date_prop = 'Date'; await c.saveSchema(); await c.saveViews(); c.redraw(); } }, 'Créer une propriété « Date »') : null));
    return;
  }
  const today = todayIso(), t0 = new Date(today + 'T12:00:00Z');
  if (editable && cleanPins(c.rows, v, dp, today)) c.saveViews(); // retire des listes ce qui a disparu, est passé ou ne correspond plus
  const pinNow = new Set(pinnedRows(c.rows, v, dp, today).map((x) => x.row.id));
  const setPin = (r, on) => { togglePin(v, r, on); c.saveViews(); c.redraw(); };
  const cal = c.cal; if (cal.y === undefined) { cal.y = t0.getUTCFullYear(); cal.m = t0.getUTCMonth(); }
  const first = new Date(Date.UTC(cal.y, cal.m, 1)), startOffset = (first.getUTCDay() + 6) % 7; // semaine commençant le lundi
  const gridStart = new Date(Date.UTC(cal.y, cal.m, 1 - startOffset)), daysInGrid = Math.ceil((startOffset + new Date(Date.UTC(cal.y, cal.m + 1, 0)).getUTCDate()) / 7) * 7;
  const key = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const dayOf = (iso) => (iso ? toInputs(iso).date : null);
  const byDay = new Map(), undated = [];
  for (const r of c.sorted(c.rows.filter(c.matches), v)) {
    const d = r.props?.[dp]?.date, s = dayOf(d?.start);
    if (!s) { undated.push(r); continue; }
    const e = dayOf(d.end) || s;
    for (let t = new Date(`${s}T12:00:00Z`), n = 0; key(t) <= e && n < 62; t = new Date(t.getTime() + 86400000), n++) { const k = key(t); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(r); }
  }
  const moveDate = async (rowId, newDay) => {
    const r = c.rows.find((x) => x.id === rowId), d = r?.props?.[dp]?.date; if (!r) return;
    const s = toInputs(d?.start), delta = Math.round((new Date(`${newDay}T12:00:00Z`) - new Date(`${s.date || newDay}T12:00:00Z`)) / 86400000);
    const shift = (iso) => { if (!iso) return null; const i = toInputs(iso), nd = new Date(new Date(`${i.date}T12:00:00Z`).getTime() + delta * 86400000); return fromInputs(key(nd), i.time); };
    await c.commitRow(r, dp, { type: 'date', date: { start: d?.start ? shift(d.start) : newDay, end: shift(d?.end), time_zone: null } }); c.redraw();
  };
  const monthName = new Intl.DateTimeFormat(navigator.language || 'fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  const dow = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(navigator.language || 'fr-FR', { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + i))));
  const nav = (dm) => { const d = new Date(Date.UTC(cal.y, cal.m + dm, 1)); cal.y = d.getUTCFullYear(); cal.m = d.getUTCMonth(); c.redraw(); };
  const cells = Array.from({ length: daysInGrid }, (_, i) => {
    const d = new Date(gridStart.getTime() + i * 86400000), k = key(d), items = byDay.get(k) || [];
    const cell = h('div', { class: `cal-cell ${d.getUTCMonth() !== cal.m ? 'other' : ''} ${k === today ? 'today' : ''}`, 'data-day': k },
      h('div', { class: 'cal-num' }, h('span', {}, d.getUTCDate()), editable ? h('button', { class: 'cal-plus', title: 'Ajouter', onclick: () => newItemDialog(c, `Nouvel élément — ${formatDate(k)}`, { [dp]: { type: 'date', date: { start: k, end: null, time_zone: null } } }) }, vi('plus', 13)) : null),
      ...items.slice(0, 3).map((r) => { const el = h('div', { class: 'cal-item', draggable: editable && !r.locked ? 'true' : null, title: r.locked ? 'Page verrouillée' : r.title, onclick: () => c.open(r) }, iconNode(r.icon, 13, 'file-text'), h('span', {}, ttl(r)), legacyDot(r),
          editable && !r.locked ? h('button', { class: `cal-pin ${pinNow.has(r.id) ? 'on' : ''}`, type: 'button', title: pinNow.has(r.id) ? 'Désépingler' : 'Épingler', 'aria-label': pinNow.has(r.id) ? 'Désépingler' : 'Épingler', 'aria-pressed': String(pinNow.has(r.id)),
            draggable: 'false', onclick: (e) => { e.stopPropagation(); setPin(r, !pinNow.has(r.id)); } }, vi('pin', 12))
            : pinNow.has(r.id) ? h('span', { class: 'cal-pin on', title: 'Épinglé' }, vi('pin', 12)) : null);
        const pb = c.cardProps(v).filter((p) => p !== dp).map((p) => propBadge(schema[p], r.props?.[p])).filter(Boolean); if (pb.length) el.append(h('div', { class: 'cal-props' }, pb));
        const ex = h('div', { class: 'cal-ex muted' }); ex.hidden = true; el.append(ex); c.excerpts().then((m) => { if (m[r.id]) { ex.textContent = m[r.id]; ex.hidden = false; } });
        el.addEventListener('contextmenu', (e) => { if (e.sourceCapabilities?.firesTouchEvents || el.classList.contains('dragging')) { e.preventDefault(); return; }
          c.rowMenu(e, r, editable && !r.locked ? [{ label: pinNow.has(r.id) ? 'Désépingler' : 'Épingler', icon: pinNow.has(r.id) ? 'pin-off' : 'pin', fn: () => setPin(r, !pinNow.has(r.id)) }, { label: 'Changer la date…', icon: 'calendar', fn: async () => {
            const cur = dayOf(r.props?.[dp]?.date?.start) || k, n = await ask('Changer la date', 'Nouvelle date (AAAA-MM-JJ)', cur);
            if (n === null) return; const v = n.trim(); if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T12:00:00Z`))) { toast('Date invalide : utilisez AAAA-MM-JJ', 'error'); return; }
            await moveDate(r.id, v); toast('Date modifiée'); } }] : null); });
        el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/dw-row', r.id); e.dataTransfer.effectAllowed = 'move'; }); return el; }),
      items.length > 3 ? h('div', { class: 'cal-more muted small' }, `+ ${items.length - 3} autre${items.length - 3 > 1 ? 's' : ''}`) : null);
    cell.addEventListener('dragover', (e) => { if (editable && e.dataTransfer.types.includes('text/dw-row')) { e.preventDefault(); cell.classList.add('over'); } });
    cell.addEventListener('dragleave', () => cell.classList.remove('over'));
    cell.addEventListener('drop', (e) => { cell.classList.remove('over'); const id = e.dataTransfer.getData('text/dw-row'); if (id) { e.preventDefault(); moveDate(id, k); } });
    return cell;
  });
  const main = h('div', { class: 'cal-main' },
    h('div', { class: 'cal-bar' }, h('strong', { class: 'cal-title' }, monthName),
      h('button', { class: 'icon-btn', onclick: () => nav(-1), title: 'Mois précédent' }, vi('chevron-left', 16)), h('button', { class: 'btn small', onclick: () => { cal.y = undefined; c.redraw(); } }, 'Aujourd’hui'), h('button', { class: 'icon-btn', onclick: () => nav(1), title: 'Mois suivant' }, vi('chevron-right', 16))),
    h('div', { class: 'cal-grid' }, dow.map((d) => h('div', { class: 'cal-dow' }, d)), cells),
    undated.length ? h('details', { class: 'cal-undated' }, h('summary', {}, `Sans date (${undated.length})`), undated.map((r) => h('a', { class: 'cal-item', href: `/#/page/${r.id}` }, iconNode(r.icon, 13, 'file-text'), ttl(r), legacyDot(r)))) : null);
  root.replaceChildren(h('div', { class: `cal-wrap side-${pinSide()}` }, main, pinPane(c, v, dp, () => { c.saveViews(); c.redraw(); })));
}

// ====================================================================== GALERIE
function drawGallery(root, v, c) {
  const { schema } = c, list = c.sorted(c.rows.filter(c.matches), v);
  root.replaceChildren(h('div', { class: 'gal-grid' }, list.map((r) => {
    const props = c.cardProps(v).map((p) => propBadge(schema[p], r.props?.[p])).filter(Boolean);
    const cover = r.cover && safeUrl(r.cover);
    return h('a', { class: 'gal-card', href: `/#/page/${r.id}`, oncontextmenu: (e) => c.rowMenu(e, r) },
      h('div', { class: 'gal-cover', style: cover ? `background-image:url("${cover.replace(/["\\]/g, '')}")` : '' }, cover ? null : iconNode(r.icon, 32, 'file-text')),
      h('div', { class: 'gal-info' }, h('div', { class: 'kb-title' }, iconNode(r.icon, 16, 'file-text'), ttl(r), legacyDot(r)), props.length ? h('div', { class: 'kb-props' }, props) : null));
  }), list.length ? null : h('div', { class: 'muted pad' }, 'Aucune ligne')));
}

// ====================================================================== LISTE
function drawList(root, v, c) {
  const { schema } = c, list = c.sorted(c.rows.filter(c.matches), v);
  root.replaceChildren(h('div', { class: 'lst' }, list.map((r) => {
    const props = c.cardProps(v).map((p) => propBadge(schema[p], r.props?.[p])).filter(Boolean);
    return h('a', { class: 'lst-row', href: `/#/page/${r.id}`, oncontextmenu: (e) => c.rowMenu(e, r) }, iconNode(r.icon, 18, 'file-text'), h('span', { class: 'lst-title' }, ttl(r), legacyDot(r)), props.length ? h('span', { class: 'lst-props' }, props) : null);
  }), list.length ? null : h('div', { class: 'muted pad' }, 'Aucune ligne')));
}
