/**
 * Formules mathématiques : rendues avec KaTeX (copié dans /vendor/katex, aucun service extérieur, chargé seulement si une page contient une formule).
 * On écrit comme sur papier (a/b, x^2, sqrt(x), alpha, <=…) : mathshort.js traduit en LaTeX, le LaTeX écrit à la main reste accepté.
 * - bloc « Équation » : formule rendue ; un clic ouvre le panneau d'écriture (aperçu en direct, suggestions, palette discrète, modèles) ;
 * - équation dans une ligne de texte ($x^2$) : rendue automatiquement, un clic dessus la modifie ;
 * - export : mathReady() attend que toutes les formules soient dessinées (impression PDF).
 */
import { h, toast } from './util.js';
import { toLatex, evalExpr, PALETTE, MODELS, SUGGEST } from './mathshort.js';

let loading = null;
function loadKatex() {
  if (window.katex) return Promise.resolve(window.katex);
  return (loading ||= new Promise((resolve, reject) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/vendor/katex/katex.min.css'; document.head.append(css);
    const js = document.createElement('script'); js.src = '/vendor/katex/katex.min.js';
    js.onload = () => resolve(window.katex); js.onerror = () => { loading = null; reject(new Error('KaTeX indisponible')); };
    document.head.append(js);
  }));
}

// Suivi des dessins en cours : l'export PDF attend qu'ils soient terminés avant d'imprimer.
const pending = new Set();
const track = (p) => { pending.add(p); const done = () => pending.delete(p); p.then(done, done); return p; };
/** Résolu quand toutes les formules de la page sont dessinées (et leurs polices chargées). */
export async function mathReady() {
  await new Promise((r) => setTimeout(r, 30)); // laisse l'observateur repérer les formules qui viennent d'apparaître
  for (let i = 0; i < 20 && pending.size; i++) await Promise.allSettled([...pending]);
  try { await document.fonts?.ready; } catch { /* sans importance */ }
}

const KOPTS = { strict: 'ignore', trust: false, output: 'htmlAndMathml', maxExpand: 2000 };
/**
 * Dessine `expr` dans `el`. En cas d'erreur de syntaxe, dessine quand même ce qui est lisible et appelle onError(message).
 * raw = true : `expr` est déjà du LaTeX (palette).
 */
export function renderMath(el, expr, display = false, onError = null, raw = false) {
  const src = String(expr || '').trim();
  if (!src) { el.textContent = ''; onError?.(null); return Promise.resolve(); }
  return track(loadKatex().then((k) => {
    const tex = raw ? src : toLatex(src);
    try { k.render(tex, el, { ...KOPTS, displayMode: display, throwOnError: true }); onError?.(null); }
    catch (e) { k.render(tex, el, { ...KOPTS, displayMode: display, throwOnError: false }); onError?.(String(e?.message || e).replace(/^KaTeX parse error:\s*/i, '').slice(0, 140)); }
  }).catch(() => { el.textContent = src; }));
}

// ———————————————————— saisie dans un champ de texte brut (contenteditable) ————————————————————
const textOf = (el) => el.textContent.replace(/\u200b/g, '');
function caretPos(el) {
  const s = getSelection(); if (!s.rangeCount || !el.contains(s.anchorNode)) return textOf(el).length;
  const r = document.createRange(); r.selectNodeContents(el); r.setEnd(s.anchorNode, s.anchorOffset); return r.toString().length;
}
function setPos(el, n) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let left = n, node = w.nextNode(), last = null;
  while (node) { last = node; if (left <= node.data.length) break; left -= node.data.length; node = w.nextNode(); }
  const r = document.createRange();
  if (last) { r.setStart(last, Math.min(left, last.data.length)); } else r.setStart(el, 0);
  r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}
/** Insère `text` au curseur (comme une frappe : l'annulation Ctrl+Z fonctionne), puis recule le curseur de `back` signes. */
function typeInto(el, text, back = 0) {
  if (document.activeElement !== el) el.focus();
  document.execCommand('insertText', false, text);
  if (back) setPos(el, Math.max(0, caretPos(el) - back));
}
const CLOSERS = { '(': ')', '[': ']', '{': '}', '"': '"' };

let glyphCache = new Map();
/** Petit aperçu LaTeX d'un symbole (mis en cache). */
function glyph(tex) {
  const span = h('span', { class: 'eq-g' });
  if (glyphCache.has(tex)) { span.innerHTML = glyphCache.get(tex); return span; }
  loadKatex().then((k) => { let html = ''; try { html = k.renderToString(tex, { ...KOPTS, throwOnError: false }); } catch { html = tex; } glyphCache.set(tex, html); span.innerHTML = html; }).catch(() => { span.textContent = tex; });
  return span;
}

const HELP = [
  ['a/b', 'fraction'], ['x^2  x_i  x^(n+1)', 'puissance, indice'], ['sqrt(x)  sqrt[3](x)', 'racine'], ['alpha beta pi Delta', 'lettres grecques'],
  ['<=  >=  !=  ~=  +-', '≤ ≥ ≠ ≈ ±'], ['->  =>  <=>', 'flèches'], ['sum_(i=1)^n   int_0^1   lim_(x->0)', 'somme, intégrale, limite'],
  ['mat(1,2;3,4)', 'matrice'], ['cases(x, x>0; -x, x<0)', 'système'], ['vec(v)  bar(x)  hat(x)', 'vecteur, moyenne'], ['"du texte"', 'texte dans la formule'],
  ['Tab', 'sortir de la parenthèse · accepter la suggestion'], ['Entrée', 'ligne suivante · Maj+Entrée : nouvelle équation'], ['Alt+M', 'palette de symboles'],
  ['$x^2$ dans un texte', 'formule dans la ligne'], ['$$ + espace', 'bloc équation'],
  ['align(a=b; =c; =d)', 'étapes alignées sur le « = »'], ['12*(3+4)=', 'calcul instantané : Tab insère le résultat'],
];

/** Panneau d'écriture : zone de saisie, suggestions, palette (symboles, modèles, aide). */
function buildPanel(src, wrap, redraw) {
  const hint = h('div', { class: 'eq-hint' }, 'a/b · x^2 · sqrt(x) · alpha — Entrée : ligne suivante');
  const chips = h('div', { class: 'eq-chips' });
  const err = h('div', { class: 'eq-err', role: 'status' });
  const pal = h('div', { class: 'eq-pal', hidden: true });
  const bPal = h('button', { type: 'button', class: 'eq-btn', title: 'Symboles et modèles (Alt+M)', 'aria-label': 'Symboles et modèles' }, 'Σ');
  const bCopy = h('button', { type: 'button', class: 'eq-btn', title: 'Copier le LaTeX', 'aria-label': 'Copier le LaTeX' }, '⧉');
  const tools = h('div', { class: 'eq-tools' }, hint, chips, h('span', { class: 'eq-btns' }, bCopy, bPal));
  const panel = h('div', { class: 'eq-panel' }, src, tools, err);
  // les boutons ne volent jamais le curseur à la zone de saisie
  const keepFocus = (el) => { el.addEventListener('mousedown', (e) => e.preventDefault()); return el; };
  keepFocus(tools); keepFocus(pal);

  // ——— suggestions pendant la frappe
  let sugg = [], si = 0;
  const wordBefore = () => { const t = textOf(src), p = caretPos(src), m = /(?<![\\A-Za-z])([A-Za-z]{2,})$/.exec(t.slice(0, p)); return m ? m[1] : ''; };
  function drawChips() {
    const w = document.activeElement === src ? wordBefore() : '';
    const next = textOf(src)[caretPos(src)];
    sugg = w ? SUGGEST.filter((s) => s.k.startsWith(w) && (s.k !== w || (/\(/.test(s.ins) && next !== '('))).sort((a, b) => a.k.length - b.k.length).slice(0, 6) : [];
    // calcul instantané : « 12*(3+4)= » propose « 84 » (Tab ou clic pour l'insérer)
    if (!w && document.activeElement === src) {
      const before = textOf(src).slice(0, caretPos(src));
      if (/=\s*$/.test(before)) { const res = evalExpr(before.replace(/=\s*$/, '').split(/[=;]/).pop()); if (res != null) sugg = [{ k: 'Tab', ins: res, tex: '=' + res.replace(',', '{,}'), c: 0, calc: true }]; }
    }
    if (si >= sugg.length) si = 0;
    chips.replaceChildren(...sugg.map((s, i) => { const b = h('button', { type: 'button', class: `eq-chip${i === si ? ' on' : ''}` }, glyph(s.tex), h('span', {}, s.k)); b.addEventListener('click', () => accept(i)); return b; }));
    wrap.classList.toggle('has-sugg', sugg.length > 0);
  }
  function accept(i = si) {
    const s = sugg[i]; if (!s) return false;
    const w = wordBefore(), p = caretPos(src); setSel(p - w.length, p);
    typeInto(src, s.ins, s.c); sugg = []; drawChips(); return true;
  }
  function setSel(a, b) {
    const nodes = []; const w = document.createTreeWalker(src, NodeFilter.SHOW_TEXT); let nd; while ((nd = w.nextNode())) nodes.push(nd);
    const at = (n) => { for (const x of nodes) { if (n <= x.data.length) return [x, n]; n -= x.data.length; } const l = nodes[nodes.length - 1]; return l ? [l, l.data.length] : [src, 0]; };
    const [n1, o1] = at(a), [n2, o2] = at(b), r = document.createRange(); r.setStart(n1, o1); r.setEnd(n2, o2); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r);
  }

  // ——— palette
  let tab = 'base', open = false;
  const tabs = h('div', { class: 'eq-tabs' }), body = h('div', { class: 'eq-pal-body' });
  pal.append(tabs, body);
  const allTabs = [...PALETTE.map((t) => ({ id: t.id, label: t.label })), { id: 'models', label: 'Modèles', quiet: true }, { id: 'help', label: 'Aide', quiet: true }];
  /** Insère un mot-clé ; une espace est ajoutée devant s'il touche une lettre (« alpha » + « rho » ne doit pas devenir « alpharho »). */
  const spaced = (ins) => (/^[A-Za-z]/.test(ins) && /[A-Za-z0-9]$/.test(textOf(src).slice(0, caretPos(src))) ? ' ' + ins : ins);
  function insertShort(ins, back = 0) { typeInto(src, spaced(ins), back); drawChips(); }
  function drawPal() {
    tabs.replaceChildren(...allTabs.map((t) => { const b = h('button', { type: 'button', class: `eq-tab${t.id === tab ? ' on' : ''}${t.quiet ? ' quiet' : ''}` }, t.label); b.addEventListener('click', () => { tab = t.id; drawPal(); }); return b; }));
    if (tab === 'help') {
      body.replaceChildren(h('div', { class: 'eq-help' }, ...HELP.flatMap(([k, v]) => [h('code', {}, k), h('span', {}, v)])));
    } else if (tab === 'models') {
      body.replaceChildren(h('div', { class: 'eq-models' }, ...MODELS.flatMap((g) => [h('div', { class: 'eq-mg' }, g.g), ...g.items.map(([name, ins]) => {
        const prev = h('span', { class: 'eq-mp' }); renderMath(prev, ins, false);
        const b = h('button', { type: 'button', class: 'eq-model', title: ins }, h('span', { class: 'eq-mn' }, name), prev);
        b.addEventListener('click', () => { if (!textOf(src).trim()) { src.focus(); document.execCommand('selectAll'); } typeInto(src, ins); togglePal(false); }); return b;
      })])));
    } else {
      const t = PALETTE.find((x) => x.id === tab);
      body.replaceChildren(h('div', { class: 'eq-grid' }, ...t.items.map((it) => {
        const b = h('button', { type: 'button', class: 'eq-sym', title: `${it.ins.trim()}${it.k ? ' — ' + it.k.split(' ')[0] : ''}` }, glyph(it.t));
        b.addEventListener('click', () => insertShort(it.ins, it.c)); return b;
      })));
    }
  }
  function togglePal(on = !open) {
    open = on; pal.hidden = !on; wrap.classList.toggle('pal-open', on); bPal.classList.toggle('on', on);
    if (on) drawPal();
    if (on || document.activeElement !== src) src.focus();
  }
  bPal.addEventListener('click', () => togglePal());
  bCopy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(toLatex(textOf(src))); toast('LaTeX copié'); } catch { toast('Copie impossible', 'error'); } });

  // ——— clavier
  src.addEventListener('keydown', (e) => {
    const k = e.key, plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'm' || k === 'M' || e.code === 'KeyM')) { e.preventDefault(); e.stopPropagation(); togglePal(); return; }
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); if (open) togglePal(false); else if (sugg.length) { sugg = []; drawChips(); } else src.blur(); return; }
    if (sugg.length && plain && !e.shiftKey) {
      if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); si = (si + (k === 'ArrowDown' ? 1 : sugg.length - 1)) % sugg.length; drawChips(); return; }
      if (k === 'Tab' || k === 'Enter') { e.preventDefault(); e.stopPropagation(); accept(); return; }
    }
    if (k === 'Tab' && plain) { // sortir de la parenthèse ou de l'accolade en cours
      e.preventDefault(); e.stopPropagation();
      const t = textOf(src), p = caretPos(src), m = /[)\]}"]/.exec(t.slice(p));
      if (m) setPos(src, p + m.index + 1); else setPos(src, t.length);
      drawChips(); return;
    }
    if (k === 'Enter' && plain) { e.preventDefault(); e.stopPropagation(); src.dispatchEvent(new CustomEvent('eq-next', { bubbles: true, detail: { mode: e.shiftKey ? 'equation' : 'paragraph' } })); return; }
    if (k === 'Backspace' && plain && !textOf(src).length) { e.preventDefault(); e.stopPropagation(); src.dispatchEvent(new CustomEvent('eq-del', { bubbles: true })); return; }
    // parenthèses automatiques
    if (plain && k.length === 1 || (k === '(' || k === '[' || k === '{')) {
      const t = textOf(src), p = caretPos(src), sel = getSelection(), collapsed = sel.isCollapsed;
      if (CLOSERS[k] && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!collapsed) { const chosen = sel.toString(); typeInto(src, k + chosen + CLOSERS[k]); return; }
        if (k === '"' && t[p] === '"') { setPos(src, p + 1); return; }
        typeInto(src, k + CLOSERS[k], 1); return;
      }
      if ((k === ')' || k === ']' || k === '}') && t[p] === k && collapsed) { e.preventDefault(); setPos(src, p + 1); return; }
    }
    if (k === 'Backspace' && plain && getSelection().isCollapsed) { // efface les deux signes d'une paire vide : ()
      const t = textOf(src), p = caretPos(src);
      if (p > 0 && CLOSERS[t[p - 1]] && t[p] === CLOSERS[t[p - 1]]) { e.preventDefault(); setSel(p - 1, p + 1); document.execCommand('delete'); }
    }
  });
  const refresh = () => { clearTimeout(refresh.t); refresh.t = setTimeout(drawChips, 0); };
  src.addEventListener('input', () => { si = 0; refresh(); });
  src.addEventListener('keyup', (e) => { if (!['Tab', 'Enter', 'ArrowUp', 'ArrowDown'].includes(e.key)) refresh(); });
  src.addEventListener('click', refresh);
  src.addEventListener('blur', () => { setTimeout(() => { if (!wrap.contains(document.activeElement)) { sugg = []; chips.replaceChildren(); wrap.classList.remove('has-sugg'); if (open) togglePal(false); } }, 120); });
  // coller : du texte brut seulement (pas de mise en forme venue d'ailleurs)
  src.addEventListener('paste', (e) => { e.preventDefault(); typeInto(src, (e.clipboardData?.getData('text/plain') || '').replace(/\r?\n+/g, ' ')); });
  src.addEventListener('drop', (e) => e.preventDefault());
  wrap.append(panel, pal);
  return { err, redraw };
}

/** Bloc « Équation » : formule rendue + panneau d'écriture (affiché au clic, ou quand le bloc est vide). */
export function equationBlock(expression, editable) {
  const src = h('div', { class: 'txt eq-block', 'data-field': 'expression', 'data-ph': 'Formule : a/b, x^2, sqrt(x)…', contenteditable: editable ? 'true' : null, spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }, expression || '');
  const view = h('div', { class: 'eq-render', contenteditable: 'false', title: editable ? 'Cliquer pour modifier' : null });
  const wrap = h('div', { class: 'eq-wrap' }, view);
  let errBox = null;
  const draw = () => {
    wrap.classList.toggle('empty', !src.textContent.trim());
    renderMath(view, src.textContent, true, (m) => { wrap.classList.toggle('bad', !!m); if (errBox) errBox.textContent = m ? `Syntaxe à vérifier : ${m}` : ''; });
  };
  if (editable) {
    const p = buildPanel(src, wrap, draw); errBox = p.err;
    src.addEventListener('input', () => { clearTimeout(draw.t); draw.t = setTimeout(draw, 90); });
    view.addEventListener('click', () => { wrap.classList.add('editing'); src.focus(); const s = getSelection(); const r = document.createRange(); r.selectNodeContents(src); r.collapse(false); s.removeAllRanges(); s.addRange(r); });
    src.addEventListener('blur', () => { setTimeout(() => { if (!wrap.contains(document.activeElement)) { wrap.classList.remove('editing'); draw(); } }, 130); });
  } else wrap.append(src);
  draw();
  return wrap;
}

// ———————————————————— équations dans une ligne de texte ————————————————————
function renderInline(root) {
  const list = root.matches?.('.atom.eq:not([data-m])') ? [root] : root.querySelectorAll ? [...root.querySelectorAll('.atom.eq:not([data-m])')] : [];
  for (const el of list) {
    el.dataset.m = '1';
    let expr = ''; try { expr = JSON.parse(el.dataset.rt || '{}').equation?.expression || ''; } catch { /* on garde le texte */ }
    if (expr) renderMath(el, expr, false).then(() => el.classList.add('eq-done'));
  }
}

let inlinePop = null;
/** Fenêtre flottante pour modifier une formule d'une ligne de texte. */
function editInline(atom) {
  inlinePop?.close();
  const txt = atom.closest('.txt'); if (!txt) return;
  let rt = {}; try { rt = JSON.parse(atom.dataset.rt || '{}'); } catch { return; }
  const start = rt.equation?.expression || '';
  const input = h('input', { type: 'text', class: 'eq-in', value: start, spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off', 'aria-label': 'Formule' });
  const prev = h('div', { class: 'eq-in-prev' }), msg = h('div', { class: 'eq-err on' });
  const pop = h('div', { class: 'eq-inline-pop' }, input, prev, msg, h('div', { class: 'eq-hint' }, 'Entrée : valider · Échap : annuler · vider : supprimer'));
  document.body.append(pop);
  const r = atom.getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8))}px`;
  pop.style.top = `${Math.min(r.bottom + 6, innerHeight - pop.offsetHeight - 8)}px`;
  const draw = () => renderMath(prev, input.value, false, (m) => { msg.textContent = m ? `Syntaxe à vérifier : ${m}` : ''; });
  draw(); input.addEventListener('input', draw);
  let closed = false;
  const close = () => { if (closed) return; closed = true; pop.remove(); inlinePop = null; document.removeEventListener('mousedown', outside, true); };
  const apply = () => {
    const v = input.value.trim(); close();
    if (v === start) return;
    if (!v) atom.remove();
    else { rt.equation = { ...(rt.equation || {}), expression: v }; rt.plain_text = v; atom.dataset.rt = JSON.stringify(rt); atom.removeAttribute('data-m'); atom.classList.remove('eq-done'); atom.textContent = v; renderInline(atom); }
    txt.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const outside = (e) => { if (!pop.contains(e.target)) apply(); };
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); apply(); txt.focus(); } else if (e.key === 'Escape') { e.preventDefault(); close(); txt.focus(); } });
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  inlinePop = { close }; input.focus(); input.select();
}
document.addEventListener('click', (e) => {
  const atom = e.target.closest?.('.atom.eq'); if (!atom || !atom.closest('.editor:not(.readonly)') || atom.closest('#print-root')) return;
  e.preventDefault(); editInline(atom);
});

function start() {
  renderInline(document.body);
  new MutationObserver((muts) => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) renderInline(n); }).observe(document.body, { childList: true, subtree: true });
}
if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
