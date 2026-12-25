// Terminologie (menu « // ») : termes avec une courte définition, insérés comme petites intégrations (pastille colorée + infobulle au survol).
// La liste d'origine ci-dessous sert tant que rien n'est personnalisé ; une fois personnalisée (Réglages › Terminologie), la liste du serveur la remplace.
// Une page ne retient que la CLÉ du terme : renommer, recolorer ou redéfinir un terme met donc à jour toutes les pages.
export const DEFAULT_CATEGORIES = [
  { id: 'neutre', name: 'Neutre', color: '#8a8f98' },
  { id: 'situation', name: 'Situation', color: '#3b82f6' },
  { id: 'positif', name: 'Positif', color: '#d99a00' },
  { id: 'danger', name: 'Danger', color: '#e5484d' },
  { id: 'fait', name: 'Fait', color: '#14a58a' },
  { id: 'valeur', name: 'Valeur', color: '#a05bd8' },
  { id: 'prefixe', name: 'Préfixe', color: '#8a8f98', dashed: true },
];
export const DEFAULT_TERMS = [
  ['neutra', 'Neutra', 'neutre', 'n’affecte en rien l’auteur'],
  ['neutralise', 'Neutralisé', 'neutre', 'n’affecte plus l’auteur suite à un événement passé'],
  ['perista', 'Perista', 'situation', 'affecte situationnellement l’auteur'],
  ['polaris', 'Polaris', 'situation', 'régit une façon de faire / des règles pour l’auteur'],
  ['thaumiel', 'Thaumiel', 'positif', 'possède une valeur importante / un impact positif important voire nécessaire sur la vie de l’auteur'],
  ['mi-thaumiel', 'Mi-thaumiel', 'positif', 'possède une valeur positive relative voire paradoxale sur la vie de l’auteur'],
  ['apollion', 'Apollion', 'danger', 'a de fortes chances de provoquer un scénario de classe -D / -K'],
  ['megiddo', 'Mégiddo', 'danger', 'a provoqué un événement de classe -D / -K'],
  ['archon', 'Archon', 'danger', 'quelque chose de nuisible vis-à-vis de l’auteur qui, pour une raison ou une autre, est toujours dans la vie de ce dernier'],
  ['facts', 'Facts', 'fait', 'décrit un fait ne pouvant pas être relié directement à l’auteur'],
  ['n/a', 'N/A', 'neutre', 'l’impact de l’objet sur l’auteur ne peut pas être clairement identifié'],
  ['tbd', 'TBD', 'neutre', 'voir to be determined'],
  ['factis', 'Factis', 'fait', 'décrit un constat / un fait en lien avec l’auteur'],
  ['variabilis', 'Variabilis', 'fait', 'a un lien relatif / paradoxal / changeant avec l’auteur'],
  ['trima', 'Trima', 'valeur', 'n’a pas grande importance aux yeux de l’auteur'],
  ['prima', 'Prima', 'valeur', 'a une grande valeur aux yeux de l’auteur'],
  ['sima', 'Sima', 'valeur', 'a une valeur moyenne aux yeux de l’auteur'],
  ['hypota', 'Hypota', 'prefixe', 'préfixe décrivant la classe comme plus hypothétique que concrète', true],
].map(([key, label, cat, def, prefix]) => ({ key, label, cat, def, aliases: [], ...(prefix ? { prefix: true } : {}) }));

const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const clone = (x) => JSON.parse(JSON.stringify(x));

// ---- état courant (liste d'origine ou liste personnalisée) ----
export let CATEGORIES = clone(DEFAULT_CATEGORIES);
export let DW_CLASSES = clone(DEFAULT_TERMS); // nom conservé : le menu « // » et l'éditeur l'importent
let custom = false, BY_KEY = new Map(), RE = null, BY_WORD = new Map();
function rebuild() {
  BY_KEY = new Map(DW_CLASSES.map((c) => [c.key, c])); BY_WORD = new Map();
  const mains = [], pres = [];
  for (const c of DW_CLASSES) { if (c.noauto) continue; for (const w of [c.label, ...(c.aliases || [])]) { if (!w) continue; BY_WORD.set(fold(w), c); (c.prefix ? pres : mains).push(esc(w)); } } // `noauto` : reste dans le menu « // », jamais remplacé tout seul
  const long = (a) => [...new Set(a)].sort((x, y) => y.length - x.length).join('|'), P = long(pres) || '(?!)', W = long(mains) || '(?!)';
  const edge = '(?<![\\p{L}\\p{N}_/])', tail = '(?![\\p{L}\\p{N}_/])';
  RE = !mains.length && !pres.length ? null : new RegExp(`${edge}(?:(${P})[\\s-]?)?(${W})${tail}|${edge}(${P})(?![\\p{L}\\p{N}_])`, 'giu');
}
/** Applique la terminologie du serveur (`null` ou absente = liste d'origine). */
export function setTerms(c) {
  if (c && Array.isArray(c.terms) && Array.isArray(c.categories) && c.categories.length) { CATEGORIES = clone(c.categories); DW_CLASSES = clone(c.terms).map((t) => ({ aliases: [], def: '', ...t })); custom = true; }
  else { CATEGORIES = clone(DEFAULT_CATEGORIES); DW_CLASSES = clone(DEFAULT_TERMS); custom = false; }
  rebuild();
}
export const isCustom = () => custom;
export const termsSnapshot = () => ({ categories: clone(CATEGORIES), terms: clone(DW_CLASSES) });
export const catOf = (id) => CATEGORIES.find((c) => c.id === id) || null;
export const classOf = (key) => BY_KEY.get(String(key || '').toLowerCase()) || null;
/** Couleur et style de pastille d'un terme. */
export const classStyle = (key) => { const t = classOf(key), c = t && catOf(t.cat); return c ? { color: c.color, dashed: !!c.dashed } : null; };
rebuild();

/** Une définition peut contenir des liens : [texte](adresse). → [{ text }, { title, href }, …] */
export function parseDef(def) {
  const out = []; let last = 0, m; const re = /\[([^\]\n]+)\]\(([^)\s]+)\)/g, s = String(def ?? '');
  while ((m = re.exec(s))) { if (m.index > last) out.push({ text: s.slice(last, m.index) }); out.push({ title: m[1], href: m[2] }); last = m.index + m[0].length; }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}
/** La définition sans la syntaxe des liens (menu, listes) : « Intro (P.A.C.) » au lieu de [Intro (P.A.C.)](adresse). */
export const plainDef = (def) => parseDef(def).map((x) => x.text ?? x.title).join('');
/** Définition complète d'une intégration (avec son préfixe éventuel). */
export function classDef(m) {
  const c = classOf(m?.key); if (!c) return '';
  const pre = m.prefix ? classOf(m.prefix) : null;
  const d = (x) => { const t = plainDef(x.def).trim(); return t ? `${x.label} : ${/[.!?…)]$/.test(t) ? t : `${t}.`}` : x.label; };
  return pre ? `${d(pre)} ${d(c)}` : d(c);
}
/** Texte affiché de l'intégration. */
export const classLabel = (m) => { const c = classOf(m?.key); if (!c) return ''; const pre = m.prefix ? classOf(m.prefix) : null; return pre ? `${pre.label}-${c.label}` : c.label; };
/** Atome de texte riche pour un terme (avec préfixe optionnel). */
export const classItem = (key, prefix = null, ann = {}) => ({
  type: 'mention', mention: { type: 'dw_class', dw_class: { key, ...(prefix ? { prefix } : {}) } },
  annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: 'default', ...ann }, plain_text: classLabel({ key, prefix }), href: null,
});

// ---- remplacement automatique des mots de la liste (réglage « Remplacer automatiquement ») ----
let AUTO = false;
export const setClassAuto = (on) => { AUTO = !!on; };
export const classAuto = () => AUTO;
/** Découpe un texte brut : [{ text }, { cls:{key,prefix} }, …] (aucun appel si le réglage est désactivé). */
export function splitClasses(text) {
  if (!AUTO || !text || !RE) return null;
  const out = []; let last = 0, m, hit = false;
  RE.lastIndex = 0;
  while ((m = RE.exec(text))) {
    const pre = m[1] || null, word = m[2] || m[3];
    const c = word && BY_WORD.get(fold(word)); if (!c) continue;
    const pc = pre && BY_WORD.get(fold(pre));
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ cls: { key: c.key, ...(pc?.prefix ? { prefix: pc.key } : {}) } }); last = m.index + m[0].length; hit = true;
  }
  if (!hit) return null;
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** Texte d'aide : « Hypota-Archon » → { prefix, term } si le début de la saisie est un préfixe suivi d'un tiret ou d'un espace. */
export function splitPrefixQuery(q) {
  const f = fold(q);
  for (const p of DW_CLASSES.filter((c) => c.prefix)) for (const w of [p.label, ...(p.aliases || [])]) { const fw = fold(w); if (f.startsWith(fw) && /^[\s-]/.test(f.slice(fw.length))) return { prefix: p, rest: f.slice(fw.length).replace(/^[\s-]+/, '') }; }
  return null;
}
