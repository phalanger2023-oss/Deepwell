/** Liste des raccourcis clavier (touche « ? » ou « , » hors saisie, F1). Chargée à la demande. */
import { h, modal } from './util.js';

const GROUPS = [
  ['Navigation', [['Ctrl + K', 'Rechercher une page'], ['Ctrl + \\', 'Afficher / masquer la barre latérale'], ['? ou ,', 'Cette liste des raccourcis']]],
  ['Écrire', [['/', 'Menu des blocs'], ['//', 'Insérer un terme de ta terminologie'], [':', 'Emoji (ex. :sourire)'], ['@', 'Mentionner une page, une date…'], ['#  (début de titre)', 'Monte le titre d’un niveau'], ['Ctrl + B / I / U', 'Gras, italique, souligné'], ['Ctrl + K  (texte sélectionné)', 'Ajouter un lien'], ['Ctrl + Maj + M', 'Commenter la sélection']]],
  ['Blocs', [['Ctrl + clic', 'Sélectionner un bloc'], ['Ctrl + A', 'Le texte du bloc, puis tous les blocs'], ['Ctrl + C / X / V', 'Copier, couper, coller des blocs'], ['Ctrl + D', 'Dupliquer les blocs sélectionnés'], ['Alt + ↑ / ↓', 'Déplacer les blocs sélectionnés'], ['Suppr', 'Supprimer les blocs sélectionnés'], ['Échap', 'Désélectionner']]],
  ['Historique', [['Ctrl + Z', 'Annuler'], ['Ctrl + Y  ou  Ctrl + Maj + Z', 'Rétablir']]],
];

export function openShortcuts() {
  if (document.querySelector('.sc-list')) return;
  const body = h('div', { class: 'sc-list' }, ...GROUPS.map(([t, rows]) => h('section', {}, h('h4', {}, t),
    ...rows.map(([k, d]) => h('div', { class: 'sc-row' }, h('span', { class: 'sc-keys' }, ...k.split(/(\s\+\s|\s+ou\s+)/).map((p) => (/^\s*(\+|ou)\s*$/.test(p) ? ` ${p.trim()} ` : h('kbd', {}, p.trim())))), h('span', {}, d))))));
  modal('Raccourcis clavier', body, { wide: true });
}

/** « ? » (ou « , » sur un clavier AZERTY sans Maj) ou F1, quand on n'est pas en train d'écrire. */
export function installShortcutKey() {
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (!(e.key === '?' || e.key === ',' || e.key === 'F1')) return;
    const t = e.target, typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (e.key !== 'F1' && typing) return;
    if (document.querySelector('.modal, .palette')) return;
    e.preventDefault(); openShortcuts();
  });
}
