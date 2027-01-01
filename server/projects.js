/**
 * Projets : une page « projet » se crée d'un coup depuis un descriptif (objectif, jalons datés, sections, liens, notes),
 * avec une mise en page en blocs (encadré d'objectif, trois cartes en colonnes, jalons à cocher, sections repliables).
 * Les jalons sont de simples cases à cocher avec une date (mention de date) : on les modifie, déplace ou coche dans la page comme n'importe quel bloc,
 * et les rappels suivent. Rien n'est stocké en double : la page est la seule source de vérité.
 *
 * Rappels : un balayage toutes les 5 min regarde les cases NON cochées d'un projet suivi qui portent une date.
 * Pour chaque délai (par défaut 7 jours avant, la veille, le jour même) une notification part à l'heure choisie (8 h par défaut, heure de Bruxelles),
 * une seule fois (table project_fired), avec une tolérance de 24 h si le serveur était arrêté ; un jalon déjà passé n'est jamais rappelé.
 */
import express from 'express';
import { db, uid, now, tx, parse, getSetting, setSetting } from './db.js';
import { requireAuth } from './auth.js';
import { accessFor, can } from './access.js';
import { notifyUsers } from './push.js';
import { writeBlocks, snapshot, autoProps, defaultProps } from './pages.js';

db.exec(`
CREATE TABLE IF NOT EXISTS projects(
  page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE, user_id TEXT NOT NULL,
  notify TEXT NOT NULL DEFAULT '[7,1,0]', time TEXT NOT NULL DEFAULT '08:00', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS project_fired(
  block_id TEXT NOT NULL, off INTEGER NOT NULL, day TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(block_id, off, day));
`);

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const TZ = 'Europe/Brussels', DAY = 86400_000;
export const DEFAULT_NOTIFY = [7, 1, 0], DEFAULT_TIME = '08:00';

/* ───────── dates (heure de Bruxelles) ───────── */
const zfmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const zparts = (ms) => Object.fromEntries(zfmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
export const zdate = (ms) => { const p = zparts(ms); return `${p.year}-${p.month}-${p.day}`; };
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
/** « 2027-03-04 » + « 08:00 » (heure de Bruxelles) → instant en ms. */
export function zonedMs(date, hm = DEFAULT_TIME) {
  const [y, m, d] = date.split('-').map(Number), [H, M] = hm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, H, M);
  const off = (t) => { const p = zparts(t); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t; };
  let t = guess - off(guess);
  t = guess - off(t); // 2ᵉ passage : autour du changement d'heure
  return t;
}
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const frDate = (date) => new Intl.DateTimeFormat('fr-BE', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));

/* ───────── texte riche (**gras**, *italique*, `code`, [lien](url)) ───────── */
const ann = (o = {}) => ({ bold: false, italic: false, strikethrough: false, underline: false, code: false, color: 'default', ...o });
const run = (text, o = {}, link = null) => ({ type: 'text', text: { content: text, link: link ? { url: link } : null }, annotations: ann(o), plain_text: text, href: link });
export function rich(src) {
  const s = String(src ?? ''), out = [], re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*([^*\s][^*]*)\*/g;
  let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(run(s.slice(last, m.index)));
    if (m[1] != null) out.push(run(m[1], { bold: true })); else if (m[2] != null) out.push(run(m[2], { code: true }));
    else if (m[3] != null) out.push(run(m[3], {}, m[4])); else out.push(run(m[5], { italic: true }));
    last = re.lastIndex;
  }
  if (last < s.length) out.push(run(s.slice(last)));
  return out;
}
const dateMention = (date, time) => { const start = time ? `${date}T${time}:00` : date; return { type: 'mention', mention: { type: 'date', date: { start, end: null, time_zone: null } }, annotations: ann(), plain_text: start, href: null }; };

/* ───────── lecture des jalons d'une page ───────── */
const mentionDate = (r) => (r?.type === 'mention' && r.mention?.type === 'date' ? r.mention.date : null);
/** Jalons d'une page : cases à cocher qui portent une date. */
export function eventsOf(pageId) {
  const out = [];
  for (const b of db.prepare("SELECT id, content, position FROM blocks WHERE page_id=? AND type='to_do' ORDER BY position").all(pageId)) {
    const c = parse(b.content, {}) || {}, rts = Array.isArray(c.rich_text) ? c.rich_text : [];
    const d = rts.map(mentionDate).find(Boolean);
    if (!d?.start) continue;
    const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?(.*)$/.exec(String(d.start));
    if (!m || !isDate(m[1])) continue;
    let date = m[1], time = m[2] || null;
    if (m[3] && /(Z|[+-]\d{2}:?\d{2})$/.test(m[3]) && time) { const ms = Date.parse(d.start); if (!Number.isNaN(ms)) { date = zdate(ms); const p = zparts(ms); time = `${p.hour}:${p.minute}`; } } // instant absolu → heure de Bruxelles
    const title = rts.filter((r) => !mentionDate(r) && r.annotations?.color !== 'gray').map((r) => r.plain_text ?? r.text?.content ?? '').join('').replace(/\s*[—–-]\s*$/, '').trim() || 'Jalon';
    out.push({ block_id: b.id, title, date, time, done: !!c.checked, notify: Array.isArray(c.dw_notify) ? c.dw_notify : null });
  }
  return out.sort((a, b) => `${a.date}${a.time || ''}`.localeCompare(`${b.date}${b.time || ''}`));
}

/* ───────── mise en page ───────── */
const SECTION_COLORS = ['blue_background', 'green_background', 'yellow_background', 'purple_background', 'pink_background', 'orange_background'];
const STATUS_COLOR = { 'en cours': 'blue_background', 'terminé': 'green_background', 'termine': 'green_background', 'en pause': 'yellow_background', 'idée': 'purple_background', 'idee': 'purple_background', 'bloqué': 'red_background', 'bloque': 'red_background' };

function cleanNotify(v, fallback = null) {
  if (v == null) return fallback;
  if (!Array.isArray(v) || v.length > 6) throw err('« notify » : jusqu’à 6 délais en jours (ex. [7, 1, 0])');
  const out = [...new Set(v.map(Number))];
  if (out.some((n) => !Number.isInteger(n) || n < 0 || n > 365)) throw err('« notify » : des entiers de 0 à 365 (jours avant la date)');
  return out.sort((a, b) => b - a);
}
const txt = (v, max, what) => { if (v == null || v === '') return ''; if (typeof v !== 'string' || v.length > max) throw err(`${what} : texte de ${max} caractères au plus`); return v; };

function cleanMilestones(list, projNotify) {
  if (list == null) return [];
  if (!Array.isArray(list) || list.length > 200) throw err('« milestones » : liste de 200 jalons au plus');
  return list.map((m, i) => {
    if (!m || typeof m !== 'object') throw err(`Jalon ${i + 1} invalide`);
    const title = txt(m.title, 300, `Jalon ${i + 1}`).trim();
    if (!title) throw err(`Jalon ${i + 1} : titre manquant`);
    if (!isDate(m.date)) throw err(`Jalon « ${title} » : date au format AAAA-MM-JJ`);
    if (m.time != null && !isTime(m.time)) throw err(`Jalon « ${title} » : heure au format HH:MM`);
    return { title, date: m.date, time: m.time || null, notes: txt(m.notes, 600, `Jalon « ${title} »`), notify: cleanNotify(m.notify, null), done: !!m.done, _projNotify: projNotify };
  }).sort((a, b) => `${a.date}${a.time || ''}`.localeCompare(`${b.date}${b.time || ''}`));
}

function todoBlock(m, pid = null) {
  const parts = [dateMention(m.date, m.time), run(' ')];
  parts.push(...rich(`**${m.title}**`));
  if (m.notes) parts.push(run(' — '), ...rich(m.notes).map((r) => ({ ...r, annotations: { ...r.annotations, color: 'gray' } }))); // les notes en gris : elles ne font pas partie du titre du rappel
  const content = { rich_text: parts, checked: !!m.done, color: 'default', dw_ms: true };
  if (m.notify) content.dw_notify = m.notify;
  return { id: uid(), parent_id: pid, type: 'to_do', content };
}

/** Un item de section : « texte » (puce) ou { t, text, checked, emoji, date, time }. */
function itemBlock(it, pid) {
  const B = (type, content) => ({ id: uid(), parent_id: pid, type, content });
  if (typeof it === 'string') return B('bulleted_list_item', { rich_text: rich(it), color: 'default' });
  if (!it || typeof it !== 'object') throw err('Élément de section invalide');
  const text = txt(it.text ?? it.todo, 2000, 'Élément'), t = it.t || (it.todo != null ? 'todo' : 'bullet');
  const base = { rich_text: rich(text), color: 'default' };
  switch (t) {
    case 'todo': return B('to_do', { ...base, checked: !!it.checked });
    case 'num': return B('numbered_list_item', base);
    case 'p': return B('paragraph', base);
    case 'quote': return B('quote', base);
    case 'code': return B('code', { rich_text: [run(text)], language: 'plain text' });
    case 'callout': return B('callout', { ...base, icon: { type: 'emoji', emoji: String(it.emoji || '💡').slice(0, 8) }, color: 'gray_background' });
    case 'bullet': return B('bulleted_list_item', base);
    default: throw err(`Type d’élément inconnu : « ${t} » (todo, bullet, num, p, quote, code, callout)`);
  }
}

/**
 * Construit la page : objectif, trois cartes (statut / période / rappels), jalons, sections repliables, liens, notes.
 * Renvoie la liste plate de blocs (parent_id) et les jalons nettoyés.
 */
export function buildProject(spec, cfg) {
  if (!spec || typeof spec !== 'object') throw err('Descriptif de projet manquant');
  const blocks = [], add = (type, content, parent = null) => { const b = { id: uid(), parent_id: parent, type, content }; blocks.push(b); return b; };
  const heading = (n, text, extra = {}) => add(`heading_${n}`, { rich_text: rich(text), is_toggleable: false, color: 'default', ...extra });
  const callout = (emoji, text, color, parent = null) => add('callout', { rich_text: rich(text), icon: { type: 'emoji', emoji }, color }, parent);
  const summary = txt(spec.summary, 3000, '« summary »').trim(), status = txt(spec.status, 40, '« status »').trim() || 'En cours';
  const start = spec.start ? (isDate(spec.start) ? spec.start : (() => { throw err('« start » : date AAAA-MM-JJ'); })()) : '', end = spec.end ? (isDate(spec.end) ? spec.end : (() => { throw err('« end » : date AAAA-MM-JJ'); })()) : '';
  const ms = cleanMilestones(spec.milestones, cfg.notify);

  add('callout', { rich_text: [dateMention(zdate(now()), null), run(' ')], icon: { type: 'emoji', emoji: '⌛' }, color: 'gray_background' }); // date de création, comme sur tes pages
  add('divider', {});
  if (summary) callout('🎯', `**Objectif**\n${summary}`, 'blue_background');
  const row = add('column_list', {});
  const card = (emoji, label, value, color) => { const col = add('column', {}, row.id); callout(emoji, `**${label}**\n${value}`, color, col.id); };
  card('📍', 'Statut', status, STATUS_COLOR[status.toLowerCase()] || 'gray_background');
  card('🗓️', 'Période', start || end ? `${start ? frDate(start) : '…'}\n→ ${end ? frDate(end) : '…'}` : 'À définir', 'gray_background');
  card('🔔', 'Rappels', `${cfg.notify.length ? cfg.notify.map((n) => (n === 0 ? 'jour J' : `J-${n}`)).join(' · ') : 'aucun'}\nà ${cfg.time.replace(':', ' h ')}`, 'gray_background');
  add('divider', {});

  heading(1, '🧭 Jalons');
  if (ms.length) for (const m of ms) blocks.push(todoBlock(m));
  else add('paragraph', { rich_text: rich('Aucun jalon pour l’instant : ajoute une case à cocher, puis une date (@) pour recevoir un rappel.'), color: 'gray' });

  const listOf = (v, what) => { if (v == null) return []; if (!Array.isArray(v) || v.length > 200) throw err(`« ${what} » : liste de 200 éléments au plus`); return v; };
  const flat = (title, items, checked = null) => { // sections visibles en permanence (sans repli), à ta façon : titre puis éléments
    if (!items.length) return;
    heading(2, title);
    for (const it of items) { const b = typeof it === 'string' && checked != null ? itemBlock({ todo: it, checked }, null) : itemBlock(it, null); blocks.push(b); }
  };
  flat('📋 Cahier des charges', listOf(spec.cahier, 'cahier'));
  flat('🛠️ À faire', listOf(spec.todo, 'todo'), false);
  flat('✅ Faits', listOf(spec.done, 'done'), true);
  const sections = spec.sections == null ? [] : spec.sections;
  if (!Array.isArray(sections) || sections.length > 50) throw err('« sections » : 50 sections au plus');
  sections.forEach((s, i) => {
    if (!s || typeof s !== 'object') throw err(`Section ${i + 1} invalide`);
    const title = txt(s.title, 200, `Section ${i + 1}`).trim();
    if (!title) throw err(`Section ${i + 1} : titre manquant`);
    const fold = s.fold === true; // repliable seulement si demandé : sinon le contenu reste visible
    const h = heading(2, `${s.icon ? `${String(s.icon).slice(0, 8)} ` : ''}${title}`, { is_toggleable: fold }), par = fold ? h.id : null;
    if (s.text) callout(s.emoji || '📌', txt(s.text, 3000, `Section « ${title} »`), SECTION_COLORS[i % SECTION_COLORS.length], par);
    const items = s.items == null ? [] : s.items;
    if (!Array.isArray(items) || items.length > 200) throw err(`Section « ${title} » : 200 éléments au plus`);
    for (const it of items) blocks.push(itemBlock(it, par));
  });

  const links = spec.links == null ? [] : spec.links;
  if (!Array.isArray(links) || links.length > 50) throw err('« links » : 50 liens au plus');
  if (links.length) {
    heading(2, '🔗 Liens');
    for (const l of links) {
      const label = txt(l?.label, 200, 'Lien'), url = String(l?.url || '');
      if (!/^https?:\/\/\S+$/.test(url) || url.length > 1000) throw err(`Lien « ${label || url} » : adresse http(s) invalide`);
      add('bulleted_list_item', { rich_text: [run(label || url, {}, url)], color: 'default' });
    }
  }
  const notes = txt(spec.notes, 20000, '« notes »');
  if (notes.trim()) { heading(2, '📝 Notes'); for (const line of notes.split(/\n+/).filter((x) => x.trim())) add('paragraph', { rich_text: rich(line), color: 'default' }); }
  return { blocks, milestones: ms };
}

/* ───────── pages du hub ───────── */
const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const hubKey = (uidv) => `projects_hub:${uidv}`;
/** Page « PA projet » : réglage de l'utilisateur, sinon la première page nommée « PA projet(s) » (ou « Projets »), sinon on la crée. */
export function resolveHub(user, { create = true } = {}) {
  const set = getSetting(hubKey(user.id), '');
  const ok = (id) => id && db.prepare('SELECT id FROM pages WHERE id=? AND archived=0').get(id) && can(accessFor(user, id), 'edit');
  if (ok(set)) return db.prepare('SELECT id,title,kind FROM pages WHERE id=?').get(set);
  const rows = db.prepare("SELECT id,title,kind,parent_id FROM pages WHERE owner_id=? AND archived=0 AND kind IN ('page','database') ORDER BY created_at").all(user.id);
  const score = (t) => { const n = norm(t); return /^p\.?\s?a\.?\s*#?\d*\s*[:\-–]?\s*projets?$/.test(n) ? 3 : /^pa\s*projets?$/.test(n) ? 2 : /^projets?$/.test(n) ? 1 : 0; }; // « P.A. 0005 : Projets » d'abord
  const hit = rows.map((p) => ({ p, sc: score(p.title) })).filter((x) => x.sc).sort((a, b) => b.sc - a.sc)[0]?.p;
  if (hit) return hit;
  if (!create) return null;
  const id = uid(), t = now(), max = db.prepare('SELECT COALESCE(MAX(position),0) m FROM pages WHERE parent_id IS NULL AND owner_id=?').get(user.id).m;
  db.prepare("INSERT INTO pages(id,parent_id,owner_id,kind,title,icon,props,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id, null, user.id, 'page', 'PA projet', '🗂️', '{}', max + 1, t, t);
  return { id, title: 'PA projet', kind: 'page' };
}
const flatten = (rows) => rows.map((r) => ({ id: r.id, parent_id: r.parent_id, type: r.type, content: parse(r.content, {}) }));
const orderedBlocks = (pageId) => flatten(db.prepare('SELECT id,parent_id,type,content FROM blocks WHERE page_id=? ORDER BY parent_id IS NOT NULL, position').all(pageId));

function cfgOf(body) { return { notify: cleanNotify(body?.notify, DEFAULT_NOTIFY), time: body?.time == null ? DEFAULT_TIME : (isTime(body.time) ? body.time : (() => { throw err('« time » : heure au format HH:MM'); })()) }; }

/** Crée (ou remplace) un projet sous le hub. */
export function createProject(user, spec, { replace = false } = {}) {
  let title = txt(spec?.title, 200, '« title »').trim();
  if (!title) throw err('« title » : le nom du projet est obligatoire');
  if (spec.prefix !== false && !/^projet\b/i.test(title)) title = `Projet : ${title}`; // comme tes pages existantes (« Projet : X-ray »)
  const cfg = cfgOf(spec), hub = resolveHub(user), { blocks, milestones } = buildProject(spec, cfg);
  const dup = db.prepare('SELECT id FROM pages WHERE parent_id=? AND archived=0 AND kind=\'page\'').all(hub.id).find((p) => norm(db.prepare('SELECT title FROM pages WHERE id=?').get(p.id).title) === norm(title));
  const icon = spec.icon ? String(spec.icon).slice(0, 8) : '📁';
  let id, replaced = false;
  tx(() => {
    if (dup) {
      if (!replace) throw Object.assign(err(`Un projet « ${title} » existe déjà (envoie « replace »: true pour le réécrire)`, 409), { id: dup.id });
      id = dup.id; replaced = true; snapshot(id, user, 'projet réécrit', 0);
      db.prepare('UPDATE pages SET icon=?, updated_at=? WHERE id=?').run(icon, now(), id);
    } else {
      id = uid();
      const t = now(), max = db.prepare('SELECT COALESCE(MAX(position),0) m FROM pages WHERE parent_id IS ? AND owner_id=?').get(hub.id, user.id).m;
      const props = JSON.stringify({ ...defaultProps(hub.id), ...autoProps(hub.id), dw_project: true });
      db.prepare('INSERT INTO pages(id,parent_id,owner_id,kind,title,icon,props,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id, hub.id, user.id, 'page', title.slice(0, 500), icon, props, max + 1, t, t);
      if (hub.kind === 'page') { // le hub montre ses projets : lien vers la nouvelle page à la fin de son contenu
        const cur = orderedBlocks(hub.id); cur.push({ id: uid(), parent_id: null, type: 'child_page', content: { page_id: id, title } });
        writeBlocks(hub.id, cur);
      }
    }
    writeBlocks(id, blocks);
    db.prepare('INSERT INTO projects(page_id,user_id,notify,time,created_at) VALUES(?,?,?,?,?) ON CONFLICT(page_id) DO UPDATE SET notify=excluded.notify, time=excluded.time')
      .run(id, user.id, JSON.stringify(cfg.notify), cfg.time, now());
  });
  return { id, url: `/#/page/${id}`, hub: { id: hub.id, title: hub.title }, replaced, notify: cfg.notify, time: cfg.time, milestones: eventsOf(id) , count: milestones.length };
}

/** Ajoute des jalons à un projet existant (après le dernier jalon, ou sous le titre « Jalons »). */
export function addMilestones(user, pageId, list) {
  const row = db.prepare('SELECT * FROM projects WHERE page_id=?').get(pageId);
  if (!row) throw err('Cette page n’est pas un projet suivi', 404);
  if (!can(accessFor(user, pageId), 'edit')) throw err('Droits insuffisants', 403);
  const ms = cleanMilestones(list, parse(row.notify, DEFAULT_NOTIFY));
  if (!ms.length) throw err('Aucun jalon à ajouter');
  const cur = orderedBlocks(pageId);
  let at = -1;
  cur.forEach((b, i) => { if (b.parent_id == null && b.type === 'to_do' && b.content?.dw_ms) at = i; });
  if (at < 0) { const hi = cur.findIndex((b) => b.parent_id == null && /^heading_/.test(b.type) && /jalons/i.test((b.content?.rich_text || []).map((r) => r.plain_text).join(''))); at = hi; }
  const add = ms.map((m) => todoBlock(m));
  cur.splice(at + 1, 0, ...add);
  tx(() => { snapshot(pageId, user, 'jalons ajoutés', 0); writeBlocks(pageId, cur); });
  return eventsOf(pageId);
}

/* ───────── rappels ───────── */
const when = (o) => (o === 0 ? 'C’est aujourd’hui' : o === 1 ? 'C’est demain' : `Dans ${o} jours`);
/** Un passage : envoie les rappels dus. `at` et `send` sont réglables pour les tests. */
export async function projectSweep({ at = Date.now(), send = notifyUsers } = {}) {
  const sent = [], today = zdate(at);
  const projs = db.prepare('SELECT pr.*, p.title AS ptitle FROM projects pr JOIN pages p ON p.id=pr.page_id WHERE p.archived=0').all();
  const has = db.prepare('SELECT 1 FROM project_fired WHERE block_id=? AND off=? AND day=?'), put = db.prepare('INSERT OR IGNORE INTO project_fired(block_id,off,day,at) VALUES(?,?,?,?)');
  for (const pr of projs) {
    const dflt = cleanNotifySafe(parse(pr.notify, DEFAULT_NOTIFY));
    for (const ev of eventsOf(pr.page_id)) {
      if (ev.done || ev.date < today) continue; // coché ou passé : plus de rappel
      for (const o of ev.notify ?? dflt) {
        const fireAt = zonedMs(addDays(ev.date, -o), o === 0 && ev.time ? ev.time : pr.time);
        if (at < fireAt || at >= fireAt + DAY || has.get(ev.block_id, o, ev.date)) continue;
        const r = await send([pr.user_id], { title: `🏁 ${ev.title}`.slice(0, 80), body: `${when(o)}${ev.time ? ` à ${ev.time.replace(':', ' h ')}` : ''} — projet « ${pr.ptitle || 'Projet'} »`, tag: `proj-${ev.block_id}-${o}`, url: `/#/page/${pr.page_id}` }, { ttl: 12 * 3600, urgency: 'normal' });
        put.run(ev.block_id, o, ev.date, at); sent.push({ page_id: pr.page_id, block_id: ev.block_id, title: ev.title, date: ev.date, off: o, r });
      }
    }
  }
  db.prepare('DELETE FROM project_fired WHERE at<?').run(at - 400 * DAY);
  return sent;
}
const cleanNotifySafe = (v) => { try { return cleanNotify(v, DEFAULT_NOTIFY); } catch { return DEFAULT_NOTIFY; } };
export function startProjectSweep() {
  const tick = () => projectSweep().catch((e) => console.error('[projets]', e.message));
  const t = setInterval(tick, 5 * 60_000); t.unref(); setTimeout(tick, 90_000).unref(); return t;
}

/* ───────── API ───────── */
export const projectsRouter = express.Router();
const fail = (res, e) => res.status(e.status || 500).json({ error: e.message, ...(e.id ? { id: e.id } : {}) });
const summaryOf = (pr) => ({ id: pr.page_id, title: pr.title, icon: pr.icon, url: `/#/page/${pr.page_id}`, notify: parse(pr.notify, DEFAULT_NOTIFY), time: pr.time, events: eventsOf(pr.page_id) });

projectsRouter.get('/', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT pr.*, p.title, p.icon FROM projects pr JOIN pages p ON p.id=pr.page_id WHERE pr.user_id=? AND p.archived=0 ORDER BY p.created_at DESC').all(req.user.id);
  res.json({ hub: resolveHub(req.user, { create: false }), projects: rows.map(summaryOf) });
});
projectsRouter.get('/hub', requireAuth, (req, res) => res.json({ hub: resolveHub(req.user, { create: false }) }));
projectsRouter.put('/hub', requireAuth, (req, res) => {
  const id = String(req.body?.page_id || '');
  if (!db.prepare('SELECT 1 FROM pages WHERE id=? AND archived=0').get(id) || !can(accessFor(req.user, id), 'edit')) return res.status(400).json({ error: 'Page introuvable ou non modifiable' });
  setSetting(hubKey(req.user.id), id); res.json({ hub: resolveHub(req.user) });
});
projectsRouter.post('/', requireAuth, (req, res) => { try { res.json(createProject(req.user, req.body, { replace: !!req.body?.replace })); } catch (e) { fail(res, e); } });
projectsRouter.get('/:id', requireAuth, (req, res) => {
  const pr = db.prepare('SELECT pr.*, p.title, p.icon FROM projects pr JOIN pages p ON p.id=pr.page_id WHERE pr.page_id=?').get(req.params.id);
  if (!pr || !accessFor(req.user, pr.page_id)) return res.status(404).json({ error: 'Projet introuvable' });
  res.json(summaryOf(pr));
});
/** Suivre une page existante (ses cases à cocher datées déclenchent des rappels) ou régler délais et heure. */
projectsRouter.post('/:id/track', requireAuth, (req, res) => {
  try {
    const id = req.params.id;
    if (!db.prepare('SELECT 1 FROM pages WHERE id=? AND archived=0').get(id) || !can(accessFor(req.user, id), 'edit')) throw err('Page introuvable ou non modifiable', 404);
    const old = db.prepare('SELECT * FROM projects WHERE page_id=?').get(id), cfg = cfgOf({ notify: req.body?.notify ?? (old ? parse(old.notify, null) : null), time: req.body?.time ?? old?.time });
    db.prepare('INSERT INTO projects(page_id,user_id,notify,time,created_at) VALUES(?,?,?,?,?) ON CONFLICT(page_id) DO UPDATE SET notify=excluded.notify, time=excluded.time').run(id, old?.user_id || req.user.id, JSON.stringify(cfg.notify), cfg.time, now());
    res.json(summaryOf(db.prepare('SELECT pr.*, p.title, p.icon FROM projects pr JOIN pages p ON p.id=pr.page_id WHERE pr.page_id=?').get(id)));
  } catch (e) { fail(res, e); }
});
projectsRouter.delete('/:id/track', requireAuth, (req, res) => {
  const id = req.params.id;
  if (!can(accessFor(req.user, id), 'edit')) return res.status(403).json({ error: 'Droits insuffisants' });
  db.prepare('DELETE FROM projects WHERE page_id=?').run(id); res.json({ ok: true });
});
projectsRouter.post('/:id/milestones', requireAuth, (req, res) => { try { res.json({ events: addMilestones(req.user, req.params.id, req.body?.milestones) }); } catch (e) { fail(res, e); } });
