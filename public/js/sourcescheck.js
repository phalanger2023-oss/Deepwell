// Outils de révision (sans IA) : vérification des sources (Ctrl+Alt+S), correcteur orthographique (Ctrl+Alt+C / X), liste des raccourcis (Ctrl+Alt+H)
import { h, modal, toast, esc } from './util.js';

// texte d'un bloc sous forme de « runs » {t, i, u}, pour vérifier l'italique / le souligné du titre
function runsOf(root) {
  const out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    if (!n.data || n.parentElement?.closest('[contenteditable="false"]')) continue;
    const p = n.parentElement;
    out.push({ t: n.data, i: !!p.closest('i, em') || getComputedStyle(p).fontStyle === 'italic', u: !!p.closest('u') || /underline/.test(getComputedStyle(p).textDecorationLine) });
  }
  return out;
}

function openSources() {
  const S = window.PDMSources, host = document.querySelector('.editor');
  if (!S || !host) return;
  const sel = getSelection(), picked = sel && !sel.isCollapsed && host.contains(sel.anchorNode);
  const txts = [...host.querySelectorAll('.txt')].filter((el) => !picked || sel.containsNode(el, true));
  const found = [];
  for (const el of txts) { const runs = runsOf(el), s = runs.map((r) => r.t).join(''); if (s.trim() && S.looksLikeSource(s)) found.push({ s: s.trim(), r: S.checkSource(runs), runs, el }); }
  const bad = found.filter((f) => !f.r.ok).length;
  const body = h('div', { class: 'srcpanel' });
  if (!found.length) body.append(h('p', {}, picked ? 'Aucune ligne de la sélection ne ressemble à « Nom, I. (Année). … ».' : 'Aucune source détectée dans la page. Une source commence par « Nom, I. (Année) … ».'));
  for (const f of found) {
    const it = h('div', { class: 'srcitem ' + (f.r.ok ? 'ok' : 'ko') }, h('div', { class: 'srcline' }, h('span', { class: 'srcmark' }, f.r.ok ? '✔' : '✖'), h('strong', {}, ' ' + f.r.label + ' '), h('span', { class: 'srctxt' }, f.s.length > 90 ? f.s.slice(0, 88) + '…' : f.s)));
    if (f.r.ok && !f.r.problems.length) it.append(h('div', { class: 'srcmsg ok' }, 'Conforme au modèle.'));
    for (const p of f.r.problems) it.append(h('div', { class: 'srcmsg ' + p.lvl }, (p.lvl === 'err' ? '• ' : '⚠ ') + p.msg));
    if (!f.r.ok) {
      it.append(h('div', { class: 'srcmodel' }, 'Modèle : ' + f.r.modele));
      it.append(S.fixUI(f.runs, { onReplace: (parts) => { // réécrit le texte du bloc : l'éditeur enregistre la modification tout seul
        f.el.innerHTML = parts.map((p) => (p.i ? `<i>${esc(p.t)}</i>` : esc(p.t))).join('');
        f.el.dispatchEvent(new InputEvent('input', { bubbles: true }));
      } }));
    }
    body.append(it);
  }
  modal(found.length ? `Sources : ${found.length - bad} conforme(s), ${bad} à corriger` : 'Vérification des sources', body, { wide: true });
}

let spell = true;
function setSpell(on) {
  spell = on;
  document.querySelectorAll('.editor[contenteditable]').forEach((e) => { e.spellcheck = on; e.lang = 'fr'; });
  const a = document.activeElement;
  if (a?.classList?.contains('editor')) { const s = getSelection(), r = s.rangeCount ? s.getRangeAt(0).cloneRange() : null; a.blur(); a.focus(); if (r) { s.removeAllRanges(); s.addRange(r); } }
  toast(on ? 'Correcteur orthographique activé' : 'Correcteur orthographique désactivé');
}
document.addEventListener('focusin', (e) => { if (!spell && e.target.classList?.contains('editor')) e.target.spellcheck = false; }, true);

const KEYS = [
  ['Ctrl + K', 'Rechercher une page'], ['Ctrl + \\', 'Afficher / masquer le menu latéral'],
  ['/', 'Menu des blocs (dans une page)'], ['Ctrl + B / I / U', 'Gras, italique, souligné'], ['Ctrl + Maj + S', 'Barré'],
  ['Ctrl + Z / Ctrl + Y', 'Annuler / rétablir (Ctrl + Maj + Z aussi)'], ['Ctrl + D', 'Dupliquer le bloc sélectionné'],
  ['Ctrl + Maj + ↑ / ↓', 'Déplacer le bloc'], ['Ctrl + Maj + M', 'Commenter le texte sélectionné'], ['Tab', 'Indenter (listes)'],
  ['# , ## , - , 1. , [] , >', 'Raccourcis Markdown en début de ligne, suivis d\'une espace'],
  ['Ctrl + Alt + S', 'Vérifier les sources (sélection, sinon toute la page) : livre, article imprimé, article d\'internet, vidéo'],
  ['Ctrl + Alt + P', 'Pense-bête des sources : les 4 modèles, des exemples, les astuces du cours (rappuyer : fermer / rouvrir)'],
  ['Ctrl + Alt + C / X', 'Correcteur orthographique : activé / désactivé'], ['Ctrl + Alt + H', 'Cette liste'], ['Échap', 'Fermer'],
];
function openKeys() {
  const dl = h('dl', { class: 'keys' });
  for (const [k, d] of KEYS) dl.append(h('dt', {}, k), h('dd', {}, d));
  modal('Raccourcis clavier', dl, { wide: true });
}

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.altKey && !e.metaKey) {
    const m = { KeyS: openSources, KeyC: () => setSpell(true), KeyX: () => setSpell(false), KeyH: openKeys, KeyP: () => window.PDMSources?.penseBete() }[e.code];
    if (m) { e.preventDefault(); e.stopPropagation(); if (e.code === 'KeyP' || !document.querySelector('.modal')) m(); }
    return;
  }
}, true);
