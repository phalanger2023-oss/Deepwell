/** Réglages › Terminologie : les termes du menu « // » (catégories colorées, définitions, synonymes, préfixes). Tout le monde la consulte ; l'administrateur la modifie. */
import { h, toast, confirmBox, modal } from './util.js';
import { api } from './api.js';
import { vi } from './icons.js';
import { saveBlob } from './school-files.js';
import { setTerms, termsSnapshot, isCustom, catOf, setClassAuto, DEFAULT_TERMS, parseDef, plainDef } from './dwclasses.js';

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const HEX = /^#[0-9a-f]{6}$/i;
const SWATCHES = ['#8a8f98', '#3b82f6', '#14a58a', '#22a55b', '#d99a00', '#f97316', '#e5484d', '#ec4899', '#a05bd8', '#6366f1', '#06b6d4', '#78716c'];
const slug = (s, taken) => {
  const base = fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'terme';
  let k = base, i = 2; while (taken.has(k)) k = `${base}-${i++}`; return k;
};
const clone = (x) => JSON.parse(JSON.stringify(x));
const pill = (t, cat) => h('span', { class: `atom atom-dw_class${cat?.dashed ? ' dashed' : ''}`, style: `--tc:${cat?.color || '#8a8f98'}`, 'data-def': t.def ? `${t.label} : ${plainDef(t.def)}` : t.label }, t.label);

export async function tabTerms(p, { section, S }) {
  const admin = S.me.role === 'admin';
  let counts = null, q = '', filter = 'all';
  let cur = termsSnapshot();
  const body = h('div', { class: 'tm' });
  p.replaceChildren(section('Terminologie', 'Les termes proposés quand tu tapes « // » dans une page. Chaque terme appartient à une catégorie, qui décide de sa couleur ; sa définition s’affiche au survol. Les pages ne retiennent que le terme : si tu le renommes, le recolores ou changes sa définition, toutes les pages suivent.', body));

  // ---------- enregistrement ----------
  async function save(next, renamed = []) {
    const r = await api.put('/api/terms', { categories: next.categories, terms: next.terms, renamed });
    setTerms(r.custom); cur = termsSnapshot(); counts = null; try { localStorage.setItem('dw_terms_cache', JSON.stringify({ custom: r.custom })); } catch { /* ignoré */ }
    draw(); return r;
  }
  const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message || 'Échec', 'error'); } };
  async function loadCounts() { if (counts) return counts; counts = (await api.get('/api/terms/usage')).counts || {}; return counts; }
  const labelsOf = (terms) => Object.fromEntries(terms.map((t) => [t.key, t.label]));

  // ---------- fiche d'un terme ----------
  function editTerm(term) {
    const isNew = !term, t = term ? clone(term) : { key: '', label: '', cat: filter !== 'all' && cur.categories.some((c) => c.id === filter) ? filter : cur.categories[0].id, def: '', aliases: [] };
    const label = h('input', { class: 'input', value: t.label, maxlength: 40, placeholder: 'Ex. : Thaumiel', 'aria-label': 'Nom du terme' });
    const cat = h('select', { class: 'input', 'aria-label': 'Catégorie' }, cur.categories.map((c) => h('option', { value: c.id }, c.name)));
    const def = h('textarea', { class: 'input', rows: 3, maxlength: 1500, placeholder: 'Ce que ce terme signifie (affiché au survol). Pour un lien : [texte](adresse), par ex. [document d’introduction](/#/page/…)', 'aria-label': 'Définition' }); def.value = t.def || '';
    const aliases = h('input', { class: 'input', value: (t.aliases || []).join(', '), placeholder: 'Ex. : thaumiels, Thaum (séparés par des virgules)', 'aria-label': 'Synonymes' });
    const prefix = h('input', { type: 'checkbox' }); prefix.checked = !!t.prefix;
    const noauto = h('input', { type: 'checkbox' }); noauto.checked = !!t.noauto;
    const prev = h('div', { class: 'tm-prev' });
    cat.value = t.cat;
    const draft = () => ({ ...t, label: label.value.trim() || 'Aperçu', cat: cat.value, def: def.value.trim() });
    const redraw = () => { const d = draft(); prev.replaceChildren(...[h('span', { class: 'muted small' }, 'Aperçu : '), pill(d, catOf(d.cat) || cur.categories.find((c) => c.id === d.cat)), prefix.checked ? h('span', { class: 'muted small' }, ' (se place devant un autre terme : ', h('b', {}, `${d.label}-…`), ')') : null].filter(Boolean)); };
    [label, cat, def, prefix].forEach((el) => el.addEventListener('input', redraw)); cat.addEventListener('change', redraw); redraw();
    const m = modal(isNew ? 'Nouveau terme' : `Terme « ${term.label} »`, h('form', { class: 'tm-form', onsubmit: guard(async (e) => {
      e.preventDefault();
      const next = clone(cur), name = label.value.trim(); if (!name) { toast('Donne un nom au terme', 'error'); return; }
      const al = aliases.value.split(',').map((x) => x.trim()).filter(Boolean);
      const out = { key: isNew ? slug(name, new Set(next.terms.map((x) => x.key))) : t.key, label: name, cat: cat.value, def: def.value.trim(), aliases: al, ...(prefix.checked ? { prefix: true } : {}), ...(noauto.checked ? { noauto: true } : {}) };
      if (isNew) next.terms.push(out); else next.terms[next.terms.findIndex((x) => x.key === t.key)] = out;
      await save(next, !isNew && term.label !== name ? [t.key] : []); m.close(); toast(isNew ? 'Terme ajouté' : 'Terme enregistré');
    }) },
    h('label', { class: 'field' }, h('span', {}, 'Nom'), label),
    h('label', { class: 'field' }, h('span', {}, 'Catégorie (donne la couleur)'), cat),
    h('label', { class: 'field' }, h('span', {}, 'Définition'), def),
    h('label', { class: 'field' }, h('span', {}, 'Synonymes (optionnel)'), aliases, h('small', { class: 'muted' }, 'D’autres écritures du même terme : utilisées pour la recherche dans le menu « // » et par le remplacement automatique.')),
    h('label', { class: 'check' }, prefix, h('span', {}, ' Ce terme est un préfixe (à placer devant un autre, comme « Hypota-Archon »)')),
    h('label', { class: 'check' }, noauto, h('span', {}, ' Pas de remplacement automatique (le terme reste proposé par « // », mais n’est jamais remplacé tout seul dans le texte)')),
    prev,
    h('div', { class: 'row-end', style: 'flex-wrap:wrap' },
      !isNew ? h('button', { type: 'button', class: 'btn danger', style: 'margin-right:auto', onclick: guard(async () => { m.close(); await removeTerm(term); }) }, vi('trash-2', 14), ' Supprimer') : null,
      !isNew ? h('button', { type: 'button', class: 'btn', onclick: guard(async () => {
        const next = clone(cur), copy = { ...clone(term), key: slug(`${term.label} copie`, new Set(next.terms.map((x) => x.key))), label: `${term.label} (copie)`, aliases: [] };
        next.terms.splice(next.terms.findIndex((x) => x.key === term.key) + 1, 0, copy); await save(next); m.close(); toast('Terme dupliqué');
      }) }, 'Dupliquer') : null,
      h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, 'Annuler'), h('button', { class: 'btn primary' }, 'Enregistrer'))));
    label.focus();
  }

  // ---------- suppression d'un terme (avec ses utilisations) ----------
  async function removeTerm(term) {
    const n = (await loadCounts())[term.key] || 0, next = clone(cur); next.terms = next.terms.filter((x) => x.key !== term.key);
    if (!n) { if (!(await confirmBox(`Supprimer le terme « ${term.label} » ?`))) return; await save(next); toast('Terme supprimé'); return; }
    const others = cur.terms.filter((x) => x.key !== term.key && !!x.prefix === !!term.prefix);
    const mode = { v: others.length ? 'replace' : 'text' };
    const sel = h('select', { class: 'input', 'aria-label': 'Terme de remplacement' }, others.map((x) => h('option', { value: x.key }, x.label)));
    const radio = (v, text, extra) => h('label', { class: 'check tm-opt' }, h('input', { type: 'radio', name: 'tmdel', checked: mode.v === v ? true : null, disabled: v === 'replace' && !others.length ? true : null, onchange: () => { mode.v = v; } }), h('span', {}, text, extra || null));
    const m = modal(`Supprimer « ${term.label} »`, h('div', { class: 'tm-form' },
      h('p', {}, h('b', {}, `« ${term.label} » est utilisé ${n} fois`), ' dans tes pages. Que faire de ces utilisations ?'),
      radio('replace', ' Les remplacer par un autre terme : ', sel), radio('text', ' Les convertir en texte simple (le mot reste, sans pastille)'),
      h('div', { class: 'row-end' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Annuler'), h('button', { class: 'btn danger', onclick: guard(async () => {
        const to = mode.v === 'replace' ? sel.value : null;
        const r = await api.post('/api/terms/migrate', { from: term.key, to, labels: labelsOf(cur.terms) });
        await save(next); m.close(); toast(`Terme supprimé (${r.changed} utilisation${r.changed > 1 ? 's' : ''} ${to ? 'remplacée' : 'convertie'}${r.changed > 1 ? 's' : ''})`);
      }) }, 'Supprimer'))));
  }

  // ---------- catégories ----------
  function editCategories() {
    const work = clone(cur.categories), used = {}; cur.terms.forEach((t) => { used[t.cat] = (used[t.cat] || 0) + 1; });
    const list = h('div', { class: 'tm-cats' }), moveTo = {}; // id supprimé → catégorie qui reçoit ses termes
    const drawCats = () => list.replaceChildren(...work.map((c, i) => {
      const color = h('input', { type: 'color', value: HEX.test(c.color) ? c.color : '#8a8f98', 'aria-label': `Couleur de ${c.name}`, oninput: (e) => { c.color = e.target.value; sw.style.cssText = `--tc:${c.color}`; } });
      const name = h('input', { class: 'input', value: c.name, maxlength: 30, 'aria-label': 'Nom de la catégorie', oninput: (e) => { c.name = e.target.value; } });
      const sw = h('span', { class: 'atom atom-dw_class' + (c.dashed ? ' dashed' : ''), style: `--tc:${c.color}` }, 'Aperçu');
      const dash = h('input', { type: 'checkbox', onchange: (e) => { c.dashed = e.target.checked || undefined; sw.classList.toggle('dashed', !!c.dashed); } }); dash.checked = !!c.dashed;
      const swatches = h('div', { class: 'tm-sw' }, SWATCHES.map((x) => h('button', { type: 'button', class: 'tm-swb', style: `background:${x}`, title: x, 'aria-label': `Couleur ${x}`, onclick: () => { c.color = x; color.value = x; sw.style.cssText = `--tc:${x}`; } })));
      return h('div', { class: 'tm-cat' },
        h('div', { class: 'tm-cat-h' }, color, name, sw),
        swatches,
        h('div', { class: 'tm-cat-f' }, h('label', { class: 'check' }, dash, h('span', {}, ' Pastille en pointillés')), h('span', { class: 'muted small' }, `${used[c.id] || 0} terme${(used[c.id] || 0) > 1 ? 's' : ''}`),
          h('span', { class: 'tm-mv' },
            h('button', { type: 'button', class: 'icon-btn', title: 'Monter', 'aria-label': 'Monter', disabled: i === 0 ? true : null, onclick: () => { [work[i - 1], work[i]] = [work[i], work[i - 1]]; drawCats(); } }, '↑'),
            h('button', { type: 'button', class: 'icon-btn', title: 'Descendre', 'aria-label': 'Descendre', disabled: i === work.length - 1 ? true : null, onclick: () => { [work[i + 1], work[i]] = [work[i], work[i + 1]]; drawCats(); } }, '↓'),
            h('button', { type: 'button', class: 'icon-btn', title: 'Supprimer la catégorie', 'aria-label': 'Supprimer la catégorie', disabled: work.length === 1 ? true : null, onclick: guard(async () => {
              if (used[c.id]) { // ses termes doivent aller ailleurs
                const dest = work.filter((x) => x.id !== c.id); const s = h('select', { class: 'input' }, dest.map((x) => h('option', { value: x.id }, x.name)));
                const ok = await new Promise((res) => { const mm = modal(`Supprimer « ${c.name} »`, h('div', { class: 'tm-form' }, h('p', {}, `${used[c.id]} terme${used[c.id] > 1 ? 's' : ''} ${used[c.id] > 1 ? 'sont' : 'est'} dans cette catégorie. Les déplacer vers :`), s,
                  h('div', { class: 'row-end' }, h('button', { class: 'btn', onclick: () => { mm.close(); res(false); } }, 'Annuler'), h('button', { class: 'btn danger', onclick: () => { moveTo[c.id] = s.value; used[s.value] = (used[s.value] || 0) + used[c.id]; mm.close(); res(true); } }, 'Supprimer'))), { onClose: () => res(false) }); });
                if (!ok) return;
              }
              work.splice(i, 1); drawCats();
            }) }, vi('trash-2', 15)))));
    }));
    drawCats();
    const m = modal('Catégories', h('div', { class: 'tm-form' }, h('p', { class: 'muted small' }, 'Une catégorie regroupe des termes et leur donne leur couleur. Change une couleur ici : tous les termes de la catégorie, dans toutes les pages, suivent.'), list,
      h('div', { class: 'row-end', style: 'justify-content:flex-start' }, h('button', { type: 'button', class: 'btn', onclick: () => {
        const ids = new Set(work.map((x) => x.id)); work.push({ id: slug('categorie', ids), name: 'Nouvelle catégorie', color: '#6366f1' }); drawCats(); list.lastChild?.querySelector('input.input')?.select();
      } }, vi('plus', 14), ' Ajouter une catégorie')),
      h('div', { class: 'row-end' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, 'Annuler'), h('button', { class: 'btn primary', onclick: guard(async () => {
        const next = clone(cur); next.categories = work.map((c) => ({ ...c, name: c.name.trim() || 'Sans nom' }));
        next.terms = next.terms.map((t) => ({ ...t, cat: moveTo[t.cat] || t.cat }));
        await save(next); m.close(); toast('Catégories enregistrées');
      }) }, 'Enregistrer'))), { wide: true });
  }

  // ---------- import / export / restauration ----------
  const exportJson = () => saveBlob(new Blob([JSON.stringify({ app: 'deepwell-terminologie', v: 1, ...termsSnapshot() }, null, 2)], { type: 'application/json' }), 'terminologie-deepwell.json');
  function importJson() {
    const f = h('input', { type: 'file', accept: '.json,application/json', onchange: guard(async () => {
      const file = f.files[0]; if (!file) return;
      let j; try { j = JSON.parse(await file.text()); } catch { throw new Error('Ce fichier n’est pas une terminologie valide'); }
      if (!Array.isArray(j?.categories) || !Array.isArray(j?.terms)) throw new Error('Ce fichier n’est pas une terminologie valide');
      const m = modal('Importer une terminologie', h('div', { class: 'tm-form' }, h('p', {}, `Le fichier contient ${j.terms.length} terme${j.terms.length > 1 ? 's' : ''} et ${j.categories.length} catégorie${j.categories.length > 1 ? 's' : ''}.`),
        h('p', { class: 'muted small' }, 'Fusionner : garde tes termes et ajoute ceux du fichier (un terme qui existe déjà est mis à jour). Remplacer : ta liste devient celle du fichier ; les termes qui n’y sont plus restent dans les pages sous forme de pastille grise.'),
        h('div', { class: 'row-end' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Annuler'),
          h('button', { class: 'btn', onclick: guard(async () => { await save({ categories: j.categories, terms: j.terms }); m.close(); toast('Terminologie importée'); }) }, 'Remplacer'),
          h('button', { class: 'btn primary', onclick: guard(async () => {
            const next = clone(cur);
            for (const c of j.categories) { const i = next.categories.findIndex((x) => x.id === c.id); if (i < 0) next.categories.push(c); else next.categories[i] = c; }
            for (const t of j.terms) { const i = next.terms.findIndex((x) => x.key === t.key); if (i < 0) next.terms.push(t); else next.terms[i] = t; }
            await save(next, j.terms.map((t) => t.key)); m.close(); toast('Terminologie fusionnée');
          }) }, 'Fusionner'))));
    }) }); f.click();
  }
  const restore = guard(async () => {
    const c = await loadCounts(), defaults = new Set(DEFAULT_TERMS.map((t) => t.key)), lost = Object.entries(c).filter(([k]) => !defaults.has(k)).reduce((a, [, n]) => a + n, 0);
    if (!(await confirmBox(`Revenir à la liste d’origine ?\nTes termes et catégories personnalisés seront supprimés.${lost ? `\n${lost} utilisation${lost > 1 ? 's' : ''} de termes personnalisés dans tes pages s’afficheront alors en pastille grise.` : ''}`))) return;
    await api.del('/api/terms'); setTerms(null); cur = termsSnapshot(); counts = null; try { localStorage.removeItem('dw_terms_cache'); } catch { /* ignoré */ } draw(); toast('Liste d’origine rétablie');
  });
  const showUsage = guard(async () => { counts = null; await loadCounts(); draw(); toast('Utilisations comptées'); });

  // ---------- liste ----------
  const move = guard(async (t, dir) => {
    const next = clone(cur), same = next.terms.filter((x) => x.cat === t.cat), i = same.findIndex((x) => x.key === t.key), j = i + dir; if (j < 0 || j >= same.length) return;
    const a = next.terms.findIndex((x) => x.key === same[i].key), b = next.terms.findIndex((x) => x.key === same[j].key);
    [next.terms[a], next.terms[b]] = [next.terms[b], next.terms[a]]; await save(next);
  });
  function draw() {
    const nq = fold(q), match = (t) => !nq || [t.label, t.def, t.key, ...(t.aliases || [])].some((x) => fold(x).includes(nq));
    const chip = (id, text, color) => h('button', { type: 'button', class: 'nt-chip' + (filter === id ? ' on' : ''), onclick: () => { filter = id; draw(); } }, color ? h('span', { class: 'tm-dot', style: `background:${color}` }) : null, text);
    const groups = cur.categories.filter((c) => filter === 'all' || filter === c.id).map((c) => ({ c, items: cur.terms.filter((t) => t.cat === c.id && match(t)) }));
    const shown = groups.reduce((a, g) => a + g.items.length, 0);
    const search = h('input', { class: 'input', type: 'search', placeholder: 'Rechercher un terme, une définition…', value: q, 'aria-label': 'Rechercher', oninput: (e) => { q = e.target.value; const pos = e.target.selectionStart; draw(); const n = body.querySelector('input[type=search]'); n.focus(); n.setSelectionRange(pos, pos); } });
    const auto = admin ? h('label', { class: 'check tm-auto' }, h('input', { type: 'checkbox', checked: S.settings.dw_class_auto === '1' ? true : null, onchange: guard(async (e) => {
      const v = e.target.checked ? '1' : '0'; await api.put('/api/settings', { dw_class_auto: v }); S.settings.dw_class_auto = v; setClassAuto(v === '1'); toast(v === '1' ? 'Remplacement automatique activé' : 'Remplacement automatique désactivé');
    }) }), h('span', {}, ' Remplacer automatiquement dans les pages les mots de cette liste (et leurs synonymes) par leur pastille. Le texte d’origine n’est transformé que lorsque le bloc est modifié.')) : null;
    body.replaceChildren(
      h('div', { class: 'tm-top' }, h('span', { class: 'tm-state' }, isCustom() ? 'Liste personnalisée' : 'Liste d’origine'), h('span', { class: 'muted small' }, `${cur.terms.length} terme${cur.terms.length > 1 ? 's' : ''} · ${cur.categories.length} catégorie${cur.categories.length > 1 ? 's' : ''}`)),
      h('div', { class: 'tm-bar' }, search,
        admin ? h('button', { class: 'btn primary', onclick: () => editTerm(null) }, vi('plus', 15), ' Nouveau terme') : null,
        admin ? h('button', { class: 'btn', onclick: editCategories }, vi('tag', 15), ' Catégories') : null),
      h('div', { class: 'tm-bar tm-bar2' },
        h('button', { class: 'btn small', onclick: exportJson }, vi('download', 14), ' Exporter'),
        admin ? h('button', { class: 'btn small', onclick: importJson }, vi('upload', 14), ' Importer') : null,
        admin ? h('button', { class: 'btn small', onclick: showUsage }, vi('chart-column', 14), counts ? ' Recompter les utilisations' : ' Voir les utilisations') : null,
        admin && isCustom() ? h('button', { class: 'btn small danger', onclick: restore }, vi('rotate-ccw', 14), ' Revenir à l’origine') : null),
      auto,
      h('div', { class: 'nt-chips tm-chips' }, chip('all', 'Toutes'), ...cur.categories.map((c) => chip(c.id, c.name, c.color))),
      ...(shown ? groups.filter((g) => g.items.length).map(({ c, items }) => h('div', { class: 'tm-group', style: `--tc:${c.color}` },
        h('h4', { class: 'tm-gh' }, h('span', { class: 'tm-dot', style: `background:${c.color}` }), c.name, h('span', { class: 'muted small' }, ` ${items.length}`)),
        ...items.map((t) => h('div', { class: 'tm-row' },
          h('div', { class: 'tm-main', role: admin ? 'button' : null, tabindex: admin ? '0' : null, title: admin ? 'Modifier' : null, onclick: admin ? () => editTerm(t) : null, onkeydown: admin ? (e) => { if (e.key === 'Enter') editTerm(t); } : null },
            h('div', { class: 'tm-l' }, pill(t, c), t.prefix ? h('span', { class: 'tm-tag' }, 'préfixe') : null, counts ? h('span', { class: 'tm-use' + (counts[t.key] ? '' : ' none') }, counts[t.key] ? `${counts[t.key]} utilisation${counts[t.key] > 1 ? 's' : ''}` : 'inutilisé') : null),
            t.def ? h('div', { class: 'tm-def' }, ...parseDef(t.def).map((x) => (x.href ? h('a', { href: x.href, class: 'tm-lnk', onclick: (e) => e.stopPropagation() }, x.title) : (x.text ?? x.title)))) : h('div', { class: 'tm-def muted' }, 'Pas de définition'),
            t.aliases?.length ? h('div', { class: 'tm-al muted small' }, `Aussi : ${t.aliases.join(', ')}`) : null),
          admin ? h('div', { class: 'tm-act' },
            h('button', { class: 'icon-btn', title: 'Monter', 'aria-label': `Monter ${t.label}`, onclick: () => move(t, -1) }, '↑'), h('button', { class: 'icon-btn', title: 'Descendre', 'aria-label': `Descendre ${t.label}`, onclick: () => move(t, 1) }, '↓')) : null)))
      ) : [h('p', { class: 'muted tm-empty' }, cur.terms.length ? 'Aucun terme ne correspond.' : 'Aucun terme pour l’instant.' + (admin ? ' Ajoute-en un avec « Nouveau terme ».' : ''))]),
      !admin ? h('p', { class: 'muted small' }, 'Seul un administrateur peut modifier la terminologie.') : null);
  }
  draw();
}
