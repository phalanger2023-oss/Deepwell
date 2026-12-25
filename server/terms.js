/**
 * Terminologie (menu « // ») : catégories et termes personnalisables, partagés par tout l'espace de travail.
 * - Stockée dans le réglage `dw_terms` (absent = liste d'origine, qui vit dans le client : public/js/dwclasses.js).
 * - Lecture : tout utilisateur connecté (les définitions s'affichent au survol pour tout le monde) ; écriture : administrateur.
 * - Les pages stockent seulement la CLÉ du terme (jamais son texte) : renommer, recolorer ou redéfinir un terme met à jour toutes les pages.
 * - Supprimer un terme déjà utilisé passe par /migrate : remplacé par un autre terme, ou converti en texte simple.
 */
import express from 'express';
import { db, getSetting, setSetting, tx } from './db.js';
import { requireAuth, requireAdmin } from './auth.js';
import { DEFAULT_CATEGORIES, DEFAULT_TERMS } from '../public/js/dwclasses.js';

const SETTING = 'dw_terms';
const HEX = /^#[0-9a-f]{6}$/i, KEY = /^[a-z0-9][a-z0-9_\-/]{0,39}$/, CAT = /^[a-z0-9][a-z0-9_-]{0,23}$/;
const MAX_TERMS = 500, MAX_CATS = 30;
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const line = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const text = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });

/** Valide et normalise une terminologie ; lève une erreur 400 lisible sinon. */
export function cleanTerms(b) {
  if (!b || !Array.isArray(b.categories) || !Array.isArray(b.terms)) throw bad('Terminologie invalide');
  if (!b.categories.length || b.categories.length > MAX_CATS) throw bad(`Entre 1 et ${MAX_CATS} catégories`);
  if (b.terms.length > MAX_TERMS) throw bad(`${MAX_TERMS} termes au maximum`);
  const cats = [], catIds = new Set();
  for (const c of b.categories) {
    const id = String(c?.id ?? '').toLowerCase(), name = line(c?.name, 30), color = String(c?.color ?? '');
    if (!CAT.test(id)) throw bad(`Identifiant de catégorie invalide : « ${line(id, 30)} »`);
    if (catIds.has(id)) throw bad(`Catégorie en double : « ${id} »`);
    if (!name) throw bad('Chaque catégorie a besoin d’un nom');
    if (!HEX.test(color)) throw bad(`Couleur invalide pour « ${name} » (format #rrggbb)`);
    catIds.add(id); cats.push({ id, name, color: color.toLowerCase(), ...(c.dashed ? { dashed: true } : {}) });
  }
  const terms = [], keys = new Set(), words = new Map();
  for (const t of b.terms) {
    const key = String(t?.key ?? '').toLowerCase(), label = line(t?.label, 40), cat = String(t?.cat ?? '').toLowerCase();
    if (!KEY.test(key)) throw bad(`Identifiant de terme invalide : « ${line(key, 30)} »`);
    if (keys.has(key)) throw bad(`Terme en double : « ${key} »`);
    if (!label) throw bad('Chaque terme a besoin d’un nom');
    if (!catIds.has(cat)) throw bad(`« ${label} » : catégorie inconnue`);
    const aliases = [...new Set((Array.isArray(t.aliases) ? t.aliases : []).map((a) => line(a, 40)).filter(Boolean))].slice(0, 8);
    for (const w of [label, ...aliases]) { // un même mot ne peut pas désigner deux termes (remplacement automatique ambigu)
      const f = fold(w); if (words.has(f) && words.get(f) !== key) throw bad(`« ${w} » désigne déjà un autre terme`); words.set(f, key);
    }
    keys.add(key); terms.push({ key, label, cat, def: text(t.def, 1500), aliases, ...(t.prefix ? { prefix: true } : {}), ...(t.noauto ? { noauto: true } : {}) });
  }
  const out = { v: 1, categories: cats, terms };
  if (JSON.stringify(out).length > 250_000) throw bad('Terminologie trop volumineuse');
  return out;
}
const stored = () => { try { const v = JSON.parse(getSetting(SETTING, '') || 'null'); return v && Array.isArray(v.terms) ? v : null; } catch { return null; } };

// ---------- parcours des atomes « terme » dans les pages ----------
const isAtom = (n) => n && typeof n === 'object' && n.type === 'mention' && n.mention?.type === 'dw_class';
/** Parcourt un JSON, remplace chaque atome par fn(atome) (ou le garde si fn renvoie undefined). Renvoie [valeur, nombre de remplacements]. */
function walk(node, fn) {
  if (Array.isArray(node)) { let n = 0; const out = node.map((x) => { const [v, c] = walk(x, fn); n += c; return v; }); return [out, n]; }
  if (node && typeof node === 'object') {
    if (isAtom(node)) { const r = fn(node); return r === undefined ? [node, 0] : [r, 1]; }
    let n = 0; const out = {};
    for (const [k, v] of Object.entries(node)) { const [x, c] = walk(v, fn); out[k] = x; n += c; }
    return [out, n];
  }
  return [node, 0];
}
const SOURCES = [['blocks', 'content', 'id'], ['pages', 'props', 'id']];
/** Applique fn à chaque atome terme de toutes les pages ; `after(table,row,changedCount)` permet de mettre à jour une colonne liée. Renvoie le nombre d'atomes modifiés. */
function rewrite(fn, after = null) {
  let total = 0;
  tx(() => {
    for (const [table, col, id] of SOURCES) {
      const rows = db.prepare(`SELECT ${id} AS id, ${col} AS v${table === 'blocks' ? ', text' : ''} FROM ${table} WHERE ${col} LIKE '%dw_class%'`).all();
      for (const r of rows) {
        let json; try { json = JSON.parse(r.v); } catch { continue; }
        const [next, n] = walk(json, fn); if (!n) continue;
        total += n;
        if (table === 'blocks') db.prepare('UPDATE blocks SET content=?, text=? WHERE id=?').run(JSON.stringify(next), after ? after(r.text, json, next) : r.text, r.id);
        else db.prepare(`UPDATE ${table} SET ${col}=? WHERE ${id}=?`).run(JSON.stringify(next), r.id);
      }
    }
  });
  return total;
}
/** Atomes dont la valeur change réellement (pour ne compter que les vrais remplacements). */
const plainOf = (a, labels) => { const m = a.mention.dw_class, l = labels[m.key]; if (!l) return a.plain_text || ''; const p = m.prefix && labels[m.prefix]; return p ? `${p}-${l}` : l; };
const atoms = (json, out = []) => { if (Array.isArray(json)) json.forEach((x) => atoms(x, out)); else if (json && typeof json === 'object') { if (isAtom(json)) out.push(json); else Object.values(json).forEach((x) => atoms(x, out)); } return out; };
/** Met à jour le texte brut conservé avec chaque atome (recherche, exports) après un renommage. */
export function refreshPlain(labels, keys) {
  const hit = (a) => keys.has(a.mention.dw_class.key) || (a.mention.dw_class.prefix && keys.has(a.mention.dw_class.prefix));
  return rewrite((a) => { if (!hit(a)) return undefined; const p = plainOf(a, labels); return p === a.plain_text ? undefined : { ...a, plain_text: p }; },
    (oldText, before, after) => { // le texte de recherche du bloc suit
      const b = atoms(before), a = atoms(after); let t = oldText || '';
      b.forEach((x, i) => { if (a[i] && x.plain_text && x.plain_text !== a[i].plain_text) t = t.split(x.plain_text).join(a[i].plain_text); });
      return t;
    });
}
export function usage() {
  const counts = {};
  for (const [table, col] of SOURCES) for (const r of db.prepare(`SELECT ${col} AS v FROM ${table} WHERE ${col} LIKE '%dw_class%'`).all()) {
    let json; try { json = JSON.parse(r.v); } catch { continue; }
    for (const a of atoms(json)) { const m = a.mention.dw_class; counts[m.key] = (counts[m.key] || 0) + 1; if (m.prefix) counts[m.prefix] = (counts[m.prefix] || 0) + 1; }
  }
  return counts;
}
/** Remplace (to) ou convertit en texte simple (to = null) toutes les utilisations d'un terme. */
export function migrate(from, to, labels = {}) {
  return rewrite((a) => {
    const m = a.mention.dw_class;
    if (m.key !== from && m.prefix !== from) return undefined;
    if (m.prefix === from && m.key !== from) { // le terme supprimé servait de préfixe
      const nm = { ...m }; if (to) nm.prefix = to; else delete nm.prefix;
      const next = { ...a, mention: { ...a.mention, dw_class: nm } }; return { ...next, plain_text: plainOf(next, labels) };
    }
    if (to) { const nm = { ...m, key: to }, next = { ...a, mention: { ...a.mention, dw_class: nm } }; return { ...next, plain_text: plainOf(next, labels) }; }
    const plain = plainOf(a, labels) || a.plain_text || m.key;
    return { type: 'text', text: { content: plain, link: null }, annotations: a.annotations, plain_text: plain, href: null };
  });
}

// ---------- fusion sans écrasement (import « Fusionner sans écraser ») ----------
// ---------- ajouts livrés avec une mise à jour : fusionnés UNE fois, sans jamais toucher à ce que l'administrateur a modifié ----------
const SEEDS = [{
  id: '2026-12-25-lexique',
  categories: [{ id: 'procedes', name: 'Procédés', color: '#6366f1' }, { id: 'abreviations', name: 'Abréviations', color: '#06b6d4' }, { id: 'structure-deepwell', name: 'Structure de Deepwell', color: '#f97316' }],
  terms: [
    { key: 'pac', label: 'P.A.C.', cat: 'procedes', def: 'procédé d’analyse complet — [document d’introduction](/#/page/1dce8a00-b982-4cdf-991a-fe342aa67f1a)', aliases: ['PAC'] },
    { key: 'psa', label: 'P.S.A.', cat: 'procedes', def: 'procédé scolaire admonitionnel — [document d’introduction](/#/page/ebe8e29b-c48f-4129-b0d8-13a7e1559e55)', aliases: ['PSA'] },
    { key: 'pcs', label: 'P.C.S.', cat: 'procedes', def: 'procédures de confinement spéciales — [document d’introduction](/#/page/43c252d5-059e-4237-b038-f165947f04fc)', aliases: ['PCS'] },
    { key: 'poi', label: 'POI', cat: 'abreviations', def: 'person of interest', aliases: [] },
    { key: 'ae', label: 'AE', cat: 'abreviations', def: 'abréviation de auto-explicatif', aliases: [] },
    { key: 'wip', label: 'WIP', cat: 'abreviations', def: 'acronyme de Work in progress, travail en cours en français', aliases: [] },
    { key: 'sites', label: 'Sites', cat: 'structure-deepwell', def: 'termes s’appliquant à mes différents domiciles à travers la narration admonitionnelle', aliases: [], noauto: true }, // mot courant : jamais remplacé automatiquement
    { key: 'deepwell', label: 'Deepwell', cat: 'structure-deepwell', def: 'ma base de données personnelle, donc mon espace Notion et Google', aliases: [] },
    { key: 'tmd', label: 'T.M.D.', cat: 'structure-deepwell', def: 'acronyme de Temporary Minor Deepwell — [document d’introduction](/#/page/2ef9b31c-52b9-4c84-ac66-6d4eff4b903d)', aliases: ['TMD'] },
    { key: 'md', label: 'M.D.', cat: 'structure-deepwell', def: 'acronyme de Minor Deepwell — [document d’introduction](/#/page/c3cfb717-0f97-40a0-8616-f01b1469a8a0)', aliases: [] },
    { key: 'rra', label: 'R.R.A.', cat: 'structure-deepwell', def: 'acronyme de Registre des réflexions archivées — [document d’introduction](/#/page/c3cfb717-0f97-40a0-8616-f01b1469a8a0)', aliases: [] },
    { key: 'rgr', label: 'R.G.R.', cat: 'structure-deepwell', def: 'acronyme de Registre Global des Rapports — [document d’introduction](/#/page/c3cfb717-0f97-40a0-8616-f01b1469a8a0)', aliases: [] },
    { key: 'rin', label: 'R.I.N.', cat: 'structure-deepwell', def: 'acronyme de Registre des Informations Notables — [document d’introduction](/#/page/c3cfb717-0f97-40a0-8616-f01b1469a8a0)', aliases: [] },
    { key: 'ado', label: 'A.D.O.', cat: 'structure-deepwell', def: 'acronyme de Archive des Documents Obsolètes — [document d’introduction](/#/page/c3cfb717-0f97-40a0-8616-f01b1469a8a0)', aliases: [] },
  ],
}];
export function applySeeds() {
  let done; try { done = JSON.parse(getSetting('dw_terms_seeds', '[]')); } catch { done = []; }
  if (!Array.isArray(done)) done = [];
  let changed = false;
  for (const seed of SEEDS) {
    if (done.includes(seed.id)) continue;
    const base = stored() || { categories: DEFAULT_CATEGORIES, terms: DEFAULT_TERMS };
    try { const { out } = mergeSeed(seed, base); setSetting(SETTING, JSON.stringify(cleanTerms(out))); done.push(seed.id); changed = true; }
    catch (e) { console.error('[terminologie] ajouts non appliqués :', e.message); }
  }
  if (changed) setSetting('dw_terms_seeds', JSON.stringify(done));
  return changed;
}

/** Fusionne un lot dans la terminologie : un terme ou une catégorie déjà présent (même identifiant, même nom ou même synonyme) n'est JAMAIS modifié. */
export function mergeSeed(seed, base) {
  seed = { categories: Array.isArray(seed?.categories) ? seed.categories : [], terms: Array.isArray(seed?.terms) ? seed.terms : [] };
  const cats = base.categories.map((c) => ({ ...c })), terms = base.terms.map((t) => ({ ...t })), added = { categories: 0, terms: 0, skipped: [] };
  for (const c of seed.categories) if (!cats.some((x) => x.id === c.id || fold(x.name) === fold(c.name))) { cats.push({ ...c }); added.categories++; }
  const catId = (id) => (cats.some((c) => c.id === id) ? id : cats.find((c) => fold(c.name) === fold(seed.categories.find((x) => x.id === id)?.name))?.id);
  const taken = new Map(); for (const t of terms) for (const w of [t.label, ...(t.aliases || [])]) taken.set(fold(w), t.key);
  for (const t of seed.terms) {
    const cat = catId(t.cat);
    if (!cat || terms.some((x) => x.key === t.key) || taken.has(fold(t.label))) { added.skipped.push(t.key); continue; }
    const aliases = (t.aliases || []).filter((a) => !taken.has(fold(a)));
    terms.push({ ...t, cat, aliases }); for (const w of [t.label, ...aliases]) taken.set(fold(w), t.key); added.terms++;
  }
  return { out: { v: 1, categories: cats, terms }, added };
}

applySeeds();

export const termsRouter = express.Router();
termsRouter.use(requireAuth);
termsRouter.get('/', (req, res) => res.json({ custom: stored(), editable: req.user.role === 'admin' }));
termsRouter.get('/usage', requireAdmin, (_req, res) => res.json({ counts: usage() }));
termsRouter.put('/', requireAdmin, (req, res) => {
  let out; try { out = cleanTerms(req.body); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  setSetting(SETTING, JSON.stringify(out));
  const renamed = new Set((Array.isArray(req.body.renamed) ? req.body.renamed : []).map((x) => String(x)).filter((k) => out.terms.some((t) => t.key === k)));
  let refreshed = 0; if (renamed.size) refreshed = refreshPlain(Object.fromEntries(out.terms.map((t) => [t.key, t.label])), renamed);
  res.json({ ok: true, custom: out, refreshed });
});
termsRouter.post('/merge', requireAdmin, (req, res) => { // ajoute ce qui manque, ne modifie jamais l'existant (lu côté serveur : pas d'écrasement par une copie périmée)
  const base = stored() || { categories: DEFAULT_CATEGORIES, terms: DEFAULT_TERMS };
  let r; try { r = mergeSeed(req.body, base); r.out = cleanTerms(r.out); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  setSetting(SETTING, JSON.stringify(r.out)); res.json({ ok: true, custom: r.out, ...r.added });
});
termsRouter.delete('/', requireAdmin, (_req, res) => { setSetting(SETTING, ''); res.json({ ok: true }); });
termsRouter.post('/migrate', requireAdmin, (req, res) => {
  const b = req.body || {}, from = String(b.from || ''), to = b.to ? String(b.to) : null;
  if (!from || from === to) return res.status(400).json({ error: 'Terme à remplacer invalide' });
  const labels = Object.fromEntries(Object.entries(b.labels && typeof b.labels === 'object' ? b.labels : {}).slice(0, 600).map(([k, v]) => [String(k), line(v, 40)]));
  res.json({ ok: true, changed: migrate(from, to, labels) });
});
