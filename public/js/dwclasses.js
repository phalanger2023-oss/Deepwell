// Classes (menu « // ») : mots-clés avec une courte définition, insérés comme petites intégrations (pastille + infobulle au survol).
// `cat` colore la pastille : neutre, situation, positif, danger, fait, valeur, prefixe.
export const DW_CLASSES = [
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
  ['hypota', 'Hypota', 'prefixe', 'préfixe décrivant la classe comme plus hypothétique que concrète'],
].map(([key, label, cat, def]) => ({ key, label, cat, def }));

const BY_KEY = new Map(DW_CLASSES.map((c) => [c.key, c]));
export const classOf = (key) => BY_KEY.get(String(key || '').toLowerCase()) || null;
const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Définition complète d'une intégration (avec son préfixe « Hypota » éventuel). */
export function classDef(m) {
  const c = classOf(m?.key); if (!c) return '';
  const pre = m.prefix ? classOf(m.prefix) : null;
  return pre ? `${pre.label} : ${pre.def}. ${c.label} : ${c.def}.` : `${c.label} : ${c.def}.`;
}
/** Texte affiché de l'intégration. */
export const classLabel = (m) => { const c = classOf(m?.key); if (!c) return ''; const pre = m.prefix ? classOf(m.prefix) : null; return pre ? `${pre.label}-${c.label}` : c.label; };
/** Atome de texte riche pour une classe (avec préfixe Hypota optionnel). */
export const classItem = (key, prefix = null, ann = {}) => ({
  type: 'mention', mention: { type: 'dw_class', dw_class: { key, ...(prefix ? { prefix } : {}) } },
  annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: 'default', ...ann }, plain_text: classLabel({ key, prefix }), href: null,
});

// ---- remplacement automatique des mots de la liste (paramètre du mode développeur) ----
let AUTO = false;
export const setClassAuto = (on) => { AUTO = !!on; };
export const classAuto = () => AUTO;
const words = DW_CLASSES.filter((c) => c.key !== 'hypota').map((c) => c.label.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&')).sort((a, b) => b.length - a.length);
const RE = new RegExp(`(?<![\\p{L}\\p{N}_/])(?:(Hypota)[\\s-]?)?(${words.join('|')})(?![\\p{L}\\p{N}_/])|(?<![\\p{L}\\p{N}_/])(Hypota)(?![\\p{L}\\p{N}_])`, 'giu');
/** Découpe un texte brut : [{ text }, { cls:{key,prefix} }, …] (aucun appel si le réglage est désactivé). */
export function splitClasses(text) {
  if (!AUTO || !text) return null;
  const out = []; let last = 0, m, hit = false;
  RE.lastIndex = 0;
  while ((m = RE.exec(text))) {
    const pre = m[1] || null, word = m[2] || m[3];
    const c = DW_CLASSES.find((x) => fold(x.label) === fold(word)); if (!c) continue;
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ cls: { key: c.key === 'hypota' ? 'hypota' : c.key, ...(pre ? { prefix: 'hypota' } : {}) } }); last = m.index + m[0].length; hit = true;
  }
  if (!hit) return null;
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
