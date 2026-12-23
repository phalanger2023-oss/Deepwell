/**
 * Absences des professeurs : DeepWell lit le tableau « Informations du jour » de l'école et te prévient de ce qui concerne ta classe.
 *
 * Principe (économe et sans surprise) :
 *  - une seule lecture toutes les 15 min, seulement les jours d'école (calendrier FWB) entre 6 h 30 et 18 h 30 ;
 *  - rien n'est enregistré tant que le texte de la page ne change pas (une copie par changement, 80 copies gardées) ;
 *  - la page est lue sans connaître son format exact : on garde les lignes qui mentionnent la classe (réglage, « 5A6 » au départ)
 *    avec la ligne avant et après, et on les compare à la lecture précédente ;
 *  - si le site est injoignable ou change de forme, une alerte « problème » est créée (une seule, jusqu'au retour à la normale).
 * Réservé aux administrateurs (le réglage d'adresse fait faire des requêtes au serveur).
 */
import express from 'express';
import crypto from 'node:crypto';
import { db, uid, now, getSetting, setSetting, parse } from './db.js';
import { requireAuth, requireAdmin } from './auth.js';
import { isSchoolDay } from './pcms.js';
import { accessFor, can } from './access.js';
import { notifyAdmins, markInboxSeen } from './push.js';

db.exec(`
CREATE TABLE IF NOT EXISTS absence_snaps(id TEXT PRIMARY KEY, at INTEGER NOT NULL, hash TEXT NOT NULL, text TEXT NOT NULL, matches TEXT NOT NULL DEFAULT '[]', html TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS absence_alerts(id TEXT PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL, section TEXT, text TEXT NOT NULL, ctx TEXT, key TEXT, seen INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS absence_alerts_at ON absence_alerts(at);
CREATE TABLE IF NOT EXISTS absence_days(day TEXT NOT NULL, key TEXT NOT NULL, line TEXT NOT NULL, first_at INTEGER NOT NULL, mine INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day,key));
`);

export const DEFAULT_URL = 'https://crmt-herve.be/professeur/InformationsTv2/';
export const DEFAULT_CLASS = '5A6';
const KEEP_SNAPS = 80, KEEP_ALERTS = 300, MAX_BYTES = 1_500_000;
const TZ = 'Europe/Brussels';
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function brussels(ms = Date.now()) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` };
}
/** Lecture automatique : jour d'école, de 6 h 30 à 18 h 30 (heure de Bruxelles). */
export const inWindow = (ms = Date.now()) => { const b = brussels(ms); return isSchoolDay(b.date) && b.hm >= '06:30' && b.hm <= '18:30'; };

// ---------- réglages ----------
export const settings = () => ({
  enabled: getSetting('absences_on', '1') !== '0',
  url: getSetting('absences_url', DEFAULT_URL) || DEFAULT_URL,
  klass: getSetting('absences_class', DEFAULT_CLASS) || DEFAULT_CLASS,
});
/** Adresse autorisée : http(s) vers un nom de site public (pas d'adresse locale ou privée). */
export function safeUrl(u) {
  let x; try { x = new URL(String(u).trim()); } catch { return null; }
  if (!/^https?:$/.test(x.protocol) || x.username || x.password) return null;
  const host = x.hostname.toLowerCase();
  if (!host.includes('.') || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || /^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return null;
  return x.toString();
}

// ---------- lecture de la page ----------
const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ocirc: 'ô', ucirc: 'û', icirc: 'î', euml: 'ë', iuml: 'ï', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»', hellip: '…', ndash: '–', mdash: '—', deg: '°' };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
  return ENT[e.toLowerCase()] ?? m;
});
/** HTML → lignes de texte (une par bloc ou par rangée de tableau). `found` dit si le bloc « informationsContent » existe. */
export function htmlToLines(html) {
  let s = String(html || '');
  const i = s.search(/id\s*=\s*["']informationsContent["']/i);
  const found = i >= 0;
  if (found) s = s.slice(s.lastIndexOf('<', i));
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(td|th)\s*>/gi, ' | ').replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|tr|li|ul|ol|table|h[1-6]|section|article|header|footer)\s*>/gi, '\n').replace(/<(div|p|tr|li|h[1-6]|section|article)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  const lines = decode(s).replace(/[\u200b-\u200d\ufeff]/g, '').split('\n')
    .map((l) => l.replace(/\s+/g, ' ').replace(/(\s*\|\s*)+$/, '').replace(/^(\s*\|\s*)+/, '').trim()).filter(Boolean);
  return { lines, found };
}
const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const SECTION = [[/^aujourd.{0,3}hui$/, 'Aujourd’hui'], [/^jours? suivants?$/, 'Jours suivants']];
const EMPTY = /^aucune (information|absence|donnee)/;
/** Découpe les lignes en sections (Aujourd'hui / Jours suivants) ; les lignes « Aucune information disponible » ne comptent pas. */
export function sectionsOf(lines) {
  const out = []; let cur = null;
  for (const l of lines) {
    const f = fold(l).trim(), sec = SECTION.find(([re]) => re.test(f));
    if (sec) { cur = { name: sec[1], lines: [], empty: false }; out.push(cur); continue; }
    if (!cur) { cur = { name: '', lines: [], empty: false }; out.push(cur); }
    if (EMPTY.test(f)) { cur.empty = true; continue; }
    cur.lines.push(l);
  }
  return out;
}
/** Expression qui reconnaît la classe dans une ligne : « 5A6 », « 5 A 6 », « 5-A-6 »… mais pas « 15A6 » ni « 5A60 ». Plusieurs classes : séparées par des virgules. */
export function classRegex(klass) {
  const parts = String(klass || '').split(/[,;/]+/).map((x) => fold(x).replace(/[^a-z0-9]/g, '')).filter(Boolean);
  if (!parts.length) return null;
  return new RegExp(parts.map((p) => `(?<![a-z0-9])${[...p].join('[\\s.\\-/]*')}(?![a-z0-9])`).join('|'));
}
/** Conséquences notées sur le site (RA, AT, étude…), repérées telles qu'elles sont écrites : leur sens exact sera précisé avec de vraies lignes. */
export const CONSEQ = /(?<![a-z0-9])(ra|at|etude|etudes|libre|supprime|supprimes|remplace|remplacement|cours supprime)(?![a-z0-9])/g;
export const consequencesOf = (...lines) => [...new Set(lines.flatMap((l) => (fold(l).match(CONSEQ) || []).map((x) => x.toUpperCase())))];
/** Lignes qui concernent la classe : { section, line, ctx:[avant, ligne, après] }. */
export function matchesOf(sections, klass) {
  const re = classRegex(klass), out = []; if (!re) return out;
  for (const sec of sections) sec.lines.forEach((line, i) => {
    if (re.test(fold(line))) out.push({ section: sec.name, line, ctx: [sec.lines[i - 1], line, sec.lines[i + 1]].filter((x) => x != null), conseq: consequencesOf(line), key: fold(line).replace(/[^a-z0-9]+/g, ' ').trim() });
  });
  return out;
}

// ---------- toutes les absences de l'école (statistiques) : un professeur absent un jour = UNE absence, quel que soit le nombre de classes touchées ----------
const CLASS_CELL = /^(\d\s?-?\s?[a-z]\s?-?\s?\d{1,2}[\s,;/et&+-]*)+$/;
const NOISE_CELL = /^(\d{1,2}([:h.]\d{2})?|p[ée]riodes?\s*\d+.*|\d+\s*(h|e|eme|ème)\b.*|toute la journee|journee|matin|apres-?midi)$/;
/** Clé du professeur d'une ligne : la première cellule qui n'est ni une classe, ni une heure/période, ni une conséquence (RA, AT, étude…). null s'il n'y en a pas. */
export function profKeyOf(line) {
  for (const cell of String(line).split('|').map((c) => c.trim()).filter(Boolean)) {
    const f = fold(cell).replace(/\s+/g, ' ').trim();
    if (CLASS_CELL.test(f) || NOISE_CELL.test(f) || !/[a-z]{2}/.test(f)) continue;
    const rest = f.replace(CONSEQ, ' ').replace(/[^a-z0-9]+/g, ' ').trim(); if (!rest) continue;
    return rest;
  }
  return null;
}
/** Enregistre les absences du jour (zone « Aujourd'hui », toute l'école) : le même professeur n'est compté qu'une fois dans la journée, même s'il apparaît sur plusieurs lignes ou plusieurs lectures. */
function recordDay(sections, klass, at = now()) {
  const day = brussels(at).date, re = classRegex(klass);
  for (const sec of sections) {
    if (!/aujourd/.test(fold(sec.name))) continue;
    for (const line of sec.lines) {
      const key = profKeyOf(line); if (!key) continue;
      const mine = re && re.test(fold(line)) ? 1 : 0;
      db.prepare('INSERT INTO absence_days(day,key,line,first_at,mine) VALUES(?,?,?,?,?) ON CONFLICT(day,key) DO UPDATE SET mine=MAX(mine,excluded.mine)').run(day, key, line.slice(0, 300), at, mine);
    }
  }
}
export { recordDay };
/** Chiffres pour les statistiques : absences par jour (professeurs distincts), dont celles qui touchent ta classe. */
export function absenceStats(days = 60, at = now()) {
  const from = brussels(at - days * 86400_000).date;
  const per = db.prepare('SELECT day, COUNT(*) n, SUM(mine) mine FROM absence_days WHERE day>=? GROUP BY day ORDER BY day').all(from).map((r) => ({ day: r.day, n: r.n, mine: r.mine || 0 }));
  const sum = (a) => a.reduce((t, r) => t + r.n, 0);
  return { since: from, days: per, total: sum(per), mine: per.reduce((t, r) => t + r.mine, 0), school_days_seen: per.length, avg: per.length ? Math.round((sum(per) / per.length) * 10) / 10 : 0, max: per.reduce((m, r) => (r.n > (m?.n || 0) ? r : m), null) };
}

// ---------- lecture réseau ----------
let fetcher = (url, opts) => fetch(url, opts);
/** Pour les tests : remplace la lecture réseau. */
export const setFetcher = (f) => { fetcher = f || ((url, opts) => fetch(url, opts)); };
async function download(url) {
  const r = await fetcher(url, { headers: { 'User-Agent': 'DeepWell-absences/1 (usage personnel, 1 lecture / 15 min)', Accept: 'text/html' }, signal: AbortSignal.timeout(15_000), redirect: 'follow' });
  if (!r.ok) throw new Error(`le site répond « ${r.status} »`);
  const t = await r.text(); if (t.length > MAX_BYTES) throw new Error('page trop volumineuse');
  return t;
}

const addAlert = (kind, text, { section = null, ctx = null, key = null, seen = 0 } = {}) => {
  db.prepare('INSERT INTO absence_alerts(id,at,kind,section,text,ctx,key,seen) VALUES(?,?,?,?,?,?,?,?)').run(uid(), now(), kind, section, text, ctx ? JSON.stringify(ctx) : null, key, seen);
  db.prepare('DELETE FROM absence_alerts WHERE id NOT IN (SELECT id FROM absence_alerts ORDER BY at DESC LIMIT ?)').run(KEEP_ALERTS);
};
/** Enregistre un échec de lecture ; à partir du 2e échec de suite, une alerte « problème » (une seule). Renvoie son texte si elle vient d'être créée. */
const problem = (msg) => {
  setSetting('absences_last_error', msg); const n = Number(getSetting('absences_fails', '0')) + 1; setSetting('absences_fails', String(n));
  if (n >= 2 && getSetting('absences_problem', '0') !== '1') { setSetting('absences_problem', '1'); const t = `Lecture impossible depuis ${n} essais : ${msg}`; addAlert('problem', t); return t; }
  return null;
};
/** Lien d'une notification d'absence : la page des absences (commande « /absences ») si elle existe, sinon la fenêtre. */
const alertsUrl = () => { const r = db.prepare("SELECT id FROM pages WHERE props LIKE '%\"dw_absences\"%' AND archived=0 ORDER BY updated_at DESC LIMIT 1").get(); return r ? `/#/page/${r.id}` : '/#/absences'; };
/** Notifications push (téléphone, Chromebook…) : une par catégorie, jamais bloquantes. */
async function pushAbsences(klass, { added = [], removed = [], problemText = null } = {}) {
  const lineOf = (m) => m.line + (m.conseq?.length ? ` (${m.conseq.join(', ')})` : '');
  const many = (title1, titleN, list, tag) => list.length ? notifyAdmins({ title: list.length === 1 ? title1 : `${titleN} (${list.length})`, body: list.slice(0, 4).map(lineOf).join('\n') + (list.length > 4 ? `\n… et ${list.length - 4} autre(s)` : ''), tag, url: alertsUrl() }, { bypassQuiet: true }) : null; // un changement d'horaire pour ta classe passe même avant 7 h
  try {
    await many(`Absence · ${klass}`, `Absences · ${klass}`, added, 'abs-new');
    await many(`Absence retirée · ${klass}`, `Absences retirées · ${klass}`, removed, 'abs-removed');
    if (problemText) await notifyAdmins({ title: 'Absences : lecture impossible', body: problemText, tag: 'abs-problem', url: alertsUrl() });
  } catch (e) { console.error('[absences/push]', e.message); }
}

/** Une lecture : télécharge, compare, enregistre une copie si le texte a changé, crée les alertes. Renvoie un résumé. */
export async function checkNow({ notify = true } = {}) {
  const cfg = settings(), url = safeUrl(cfg.url);
  setSetting('absences_last_check', String(now()));
  const fail = async (m) => { const t = problem(m); if (t && notify) await pushAbsences(cfg.klass, { problemText: t }); return { ok: false, error: m }; };
  if (!url) return fail('adresse non autorisée');
  let html;
  try { html = await download(url); } catch (e) { return fail(String(e.message || e)); }
  const { lines, found } = htmlToLines(html), sections = sectionsOf(lines);
  if (!found || !sections.some((s) => s.name)) return fail('la page a changé de forme (zones « Aujourd’hui » / « Jours suivants » introuvables)');
  // lecture correcte : fin d'un éventuel problème
  if (getSetting('absences_problem', '0') === '1') addAlert('info', 'La lecture du tableau fonctionne de nouveau.');
  setSetting('absences_problem', '0'); setSetting('absences_fails', '0'); setSetting('absences_last_error', ''); setSetting('absences_last_ok', String(now()));
  try { recordDay(sections, cfg.klass); } catch (e) { console.error('[absences/jour]', e.message); } // statistiques de l'école, même si le tableau n'a pas changé
  const text = lines.join('\n'), hash = crypto.createHash('sha256').update(text).digest('hex');
  const last = db.prepare('SELECT id,hash,at,matches FROM absence_snaps ORDER BY at DESC LIMIT 1').get();
  if (last && last.hash === hash) return { ok: true, changed: false, matches: parse(last.matches, []).length };
  const matches = matchesOf(sections, cfg.klass), prev = last ? parse(last.matches, []) : [];
  const prevKeys = new Set(prev.map((m) => m.key)), nowKeys = new Set(matches.map((m) => m.key));
  const added = matches.filter((m) => !prevKeys.has(m.key)), removed = prev.filter((m) => !nowKeys.has(m.key));
  const sameDay = last && brussels(last.at).date === brussels().date; // changement dans la journée = vrai retrait ; au changement de jour, les lignes d'hier disparaissent normalement
  db.prepare('INSERT INTO absence_snaps(id,at,hash,text,matches,html) VALUES(?,?,?,?,?,?)').run(uid(), now(), hash, text, JSON.stringify(matches), html.slice(0, 200_000));
  db.prepare('DELETE FROM absence_snaps WHERE id NOT IN (SELECT id FROM absence_snaps ORDER BY at DESC LIMIT ?)').run(KEEP_SNAPS);
  for (const m of added) addAlert('new', m.line, { section: m.section, ctx: { lines: m.ctx, conseq: m.conseq }, key: m.key });
  for (const m of removed) addAlert('removed', m.line, { section: m.section, ctx: { lines: m.ctx, conseq: m.conseq }, key: m.key, seen: sameDay ? 0 : 1 });
  if (notify) await pushAbsences(cfg.klass, { added, removed: sameDay ? removed : [] });
  return { ok: true, changed: true, added: added.length, removed: removed.length, matches: matches.length };
}

// ---------- rappel du matin : les absences du jour, annoncées la veille (ou avant) ----------
export const MORNING_FROM = '07:00', MORNING_TO = '08:30';
/** Une fois par jour de cours, à partir de 7 h : rappelle les absences de la zone « Aujourd'hui » dont tu n'as pas déjà été prévenu aujourd'hui (celles annoncées le jour même ont leur propre notification). */
export async function morningReminder({ at = Date.now(), force = false } = {}) {
  const b = brussels(at), cfg = settings();
  if (!force && (!cfg.enabled || !isSchoolDay(b.date) || b.hm < MORNING_FROM || b.hm >= MORNING_TO || getSetting('absences_morning_date', '') === b.date)) return { sent: false, why: 'hors plage ou déjà fait' };
  if (Number(getSetting('absences_last_ok', '0')) < at - 30 * 60_000) return { sent: false, why: 'lecture récente indisponible' }; // le tableau n'a pas pu être relu : on réessaie au prochain passage
  const snap = db.prepare('SELECT matches FROM absence_snaps ORDER BY at DESC LIMIT 1').get();
  const todays = parse(snap?.matches, []).filter((m) => /aujourd/.test(fold(m.section || '')));
  const already = new Set(db.prepare("SELECT key,at FROM absence_alerts WHERE kind='new'").all().filter((a) => brussels(a.at).date === b.date).map((a) => a.key));
  const list = todays.filter((m) => !already.has(m.key));
  if (!force) setSetting('absences_morning_date', b.date);
  if (!list.length) return { sent: false, why: 'rien à rappeler', total: todays.length };
  const lineOf = (m) => m.line + (m.conseq?.length ? ` (${m.conseq.join(', ')})` : '');
  const res = await notifyAdmins({ title: list.length === 1 ? `Aujourd’hui · ${cfg.klass}` : `Aujourd’hui · ${cfg.klass} (${list.length} absences)`, body: list.slice(0, 4).map(lineOf).join('\n') + (list.length > 4 ? `\n… et ${list.length - 4} autre(s)` : ''), tag: 'abs-morning', url: alertsUrl() }, { ttl: 3600 });
  return { ...res, devices: res.sent, sent: true, count: list.length };
}

// ---------- minuterie : 1 lecture / 15 min dans la plage utile ----------
export function startAbsencesSweep() {
  const tick = async () => { try { if (settings().enabled && inWindow()) { await checkNow(); await morningReminder(); } } catch (e) { console.error('[absences]', e.message); } };
  setTimeout(tick, 120_000).unref(); return setInterval(tick, 15 * 60_000).unref();
}

// ---------- API (administrateur) ----------
export const absencesRouter = express.Router();
absencesRouter.use(requireAuth, requireAdmin);
const unseen = () => db.prepare("SELECT COUNT(*) n FROM absence_alerts WHERE seen=0 AND kind!='info'").get().n;
absencesRouter.get('/badge', (req, res) => res.json({ unseen: unseen(), problem: getSetting('absences_problem', '0') === '1' }));
absencesRouter.get('/', (req, res) => {
  const cfg = settings(), snap = db.prepare('SELECT at,text FROM absence_snaps ORDER BY at DESC LIMIT 1').get();
  const sections = snap ? sectionsOf(snap.text.split('\n')) : [], re = classRegex(cfg.klass);
  res.json({
    ...cfg, default_url: DEFAULT_URL, unseen: unseen(), problem: getSetting('absences_problem', '0') === '1',
    last_check: Number(getSetting('absences_last_check', '0')) || null, last_ok: Number(getSetting('absences_last_ok', '0')) || null, last_error: getSetting('absences_last_error', '') || null,
    snapshot_at: snap?.at || null, window: inWindow(),
    sections: sections.map((s) => ({ name: s.name, empty: s.empty && !s.lines.length, lines: s.lines.map((line) => ({ line, mine: !!(re && re.test(fold(line))) })) })),
    alerts: db.prepare('SELECT id,at,kind,section,text,ctx,seen FROM absence_alerts ORDER BY at DESC LIMIT 60').all().map((a) => ({ ...a, ctx: parse(a.ctx, null) })),
  });
});
/** Historique : toutes les absences de profs enregistrées (un prof absent un jour = une ligne), par jour, plus le total par prof. */
export function absenceHistory(days = 60, at = now()) {
  const from = brussels(at - days * 86400_000).date;
  const rows = db.prepare('SELECT day, key, line, mine FROM absence_days WHERE day>=? ORDER BY day DESC, first_at').all(from);
  const byDay = new Map(), byProf = new Map();
  for (const r of rows) {
    if (!byDay.has(r.day)) byDay.set(r.day, []);
    byDay.get(r.day).push({ key: r.key, line: r.line, mine: !!r.mine });
    const e = byProf.get(r.key) || { key: r.key, n: 0, mine: 0, last: r.day }; e.n++; e.mine += r.mine ? 1 : 0; byProf.set(r.key, e);
  }
  return { since: from, total: rows.length, days: [...byDay].map(([day, list]) => ({ day, list })), profs: [...byProf.values()].sort((x, y) => y.n - x.n || x.key.localeCompare(y.key)) };
}
absencesRouter.get('/history', (req, res) => res.json(absenceHistory(Math.max(7, Math.min(365, Number(req.query.days) || 60)))));
/** Transforme une page en page « Absences des professeurs » (commande « /absences ») ou la remet normale. Réservé à l'administrateur (routeur). */
const pageOf = (req, res) => {
  const p = db.prepare('SELECT id,kind,title,icon,props FROM pages WHERE id=?').get(req.params.id);
  if (!p || p.kind === 'database' || p.kind === 'template') { res.status(404).json({ error: 'Page introuvable' }); return null; }
  if (!can(accessFor(req.user, p.id), 'edit')) { res.status(403).json({ error: 'Droits insuffisants' }); return null; }
  return p;
};
const setPageProps = (p, fn, extra = {}) => {
  const props = parse(p.props, {}) || {}; fn(props);
  db.prepare('UPDATE pages SET props=?, title=COALESCE(?,title), icon=COALESCE(?,icon), updated_at=? WHERE id=?').run(JSON.stringify(props), extra.title ?? null, extra.icon ?? null, now(), p.id);
};
absencesRouter.post('/page/:id/enable', (req, res) => {
  const p = pageOf(req, res); if (!p) return;
  const blank = !String(p.title || '').trim() || /^(sans titre|untitled|nouvelle page)$/i.test(String(p.title).trim());
  setPageProps(p, (pr) => { pr.dw_absences = { enabled: true }; }, { title: blank ? 'Absences des professeurs' : null, icon: p.icon ? null : 'lucide:users' });
  res.json({ ok: true });
});
absencesRouter.post('/page/:id/disable', (req, res) => {
  const p = pageOf(req, res); if (!p) return;
  setPageProps(p, (pr) => { delete pr.dw_absences; });
  res.json({ ok: true });
});
absencesRouter.get('/stats', (req, res) => res.json(absenceStats(Math.max(7, Math.min(365, Number(req.query.days) || 60)))));
absencesRouter.post('/check', async (req, res, next) => { try { res.json(await checkNow({ notify: false })); } catch (e) { next(e); } });
absencesRouter.post('/seen', (req, res) => { db.prepare('UPDATE absence_alerts SET seen=1 WHERE seen=0').run(); markInboxSeen('abs-', req.user.id); res.json({ ok: true }); });
absencesRouter.put('/settings', (req, res) => {
  const b = req.body || {};
  if (b.url != null) { const u = String(b.url).trim() ? safeUrl(b.url) : DEFAULT_URL; if (!u) return res.status(400).json({ error: 'Adresse non valide (https://… vers un site public)' }); setSetting('absences_url', u); }
  if (b.klass != null) { const k = String(b.klass).trim().slice(0, 40); if (!classRegex(k)) return res.status(400).json({ error: 'Classe non valide (exemple : 5A6)' }); setSetting('absences_class', k); }
  if (b.enabled != null) setSetting('absences_on', b.enabled ? '1' : '0');
  res.json({ ok: true, ...settings() });
});
