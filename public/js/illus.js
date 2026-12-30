/**
 * Illustrations vectorielles (SVG en ligne, sans image à charger) : marque, espace vide, corbeille vide, aucune notification, page introuvable.
 * Les couleurs viennent de classes CSS (.il-*) : elles suivent le thème clair/sombre et la couleur d'accent.
 */
const SVG = {
  welcome: '<ellipse class="il-sh" cx="80" cy="108" rx="44" ry="5"/><rect class="il-card" x="34" y="34" width="60" height="68" rx="10" transform="rotate(-9 64 68)"/><rect class="il-card" x="58" y="20" width="64" height="78" rx="11"/><rect class="il-acc" x="70" y="34" width="28" height="7" rx="3.5"/><rect class="il-line" x="70" y="49" width="40" height="5" rx="2.5"/><rect class="il-line" x="70" y="60" width="34" height="5" rx="2.5"/><rect class="il-line" x="70" y="71" width="38" height="5" rx="2.5"/><circle class="il-dot" cx="124" cy="26" r="8"/><path class="il-spark" d="M124 18v16M116 26h16"/><circle class="il-dot2" cx="40" cy="30" r="4"/>',
  trash: '<ellipse class="il-sh" cx="80" cy="108" rx="38" ry="5"/><path class="il-card" d="M50 44h60l-5 56a8 8 0 0 1-8 7H63a8 8 0 0 1-8-7z"/><rect class="il-acc" x="44" y="34" width="72" height="10" rx="5"/><path class="il-lid" d="M68 34v-4a5 5 0 0 1 5-5h14a5 5 0 0 1 5 5v4"/><path class="il-spark" d="M68 58v34M80 58v34M92 58v34" opacity=".5"/>',
  bell: '<ellipse class="il-sh" cx="80" cy="108" rx="34" ry="5"/><path class="il-card" d="M52 82c4-5 6-12 6-24a22 22 0 0 1 44 0c0 12 2 19 6 24a3 3 0 0 1-2 5H54a3 3 0 0 1-2-5z"/><path class="il-lid" d="M72 94a8 8 0 0 0 16 0"/><circle class="il-dot" cx="106" cy="34" r="9"/><path class="il-check" d="m101.5 34 3.2 3.2 5.8-6"/>',
  search: '<ellipse class="il-sh" cx="80" cy="108" rx="40" ry="5"/><circle class="il-card" cx="72" cy="56" r="28"/><circle class="il-acc-s" cx="72" cy="56" r="21"/><path class="il-handle" d="m94 78 20 22"/><path class="il-spark" d="M63 56h18" opacity=".6"/>',
  mark: '<rect class="il-mk" x="2" y="2" width="44" height="44" rx="13"/><circle class="il-mk-r" cx="24" cy="24" r="15"/><circle class="il-mk-r" cx="24" cy="24" r="9"/><circle class="il-mk-c" cx="24" cy="24" r="3.5"/>',
};

/** Élément <span class="illus-box"> contenant l'illustration `name` (welcome, trash, bell, search) ; `mark` renvoie le logo carré. */
export function illustration(name, size = 150) {
  const box = document.createElement('span');
  box.className = name === 'mark' ? 'brand-mark' : `illus illus-${name}`;
  box.setAttribute('aria-hidden', 'true');
  const vb = name === 'mark' ? '0 0 48 48' : '0 0 160 120';
  box.innerHTML = `<svg viewBox="${vb}" width="${size}" height="${name === 'mark' ? size : Math.round(size * 0.75)}" focusable="false">${SVG[name] || ''}</svg>`;
  return box;
}
