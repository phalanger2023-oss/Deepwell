/**
 * Statistiques diverses (Réglages → Administration → Statistiques) : réservé aux administrateurs.
 * Tout est calculé à partir de ce que DeepWell enregistre déjà (visites, connexions, pages, versions, commentaires, fichiers,
 * déploiements) + de petits compteurs envoyés par PDM (jamais de nom de document ni de contenu : seulement un code court irréversible
 * par document, le type d'événement et un nombre). Aucune information supplémentaire n'est collectée sur les personnes.
 */
import crypto from 'node:crypto';
import express from 'express';
import { db, now, uid, getSetting, setSetting } from './db.js';
import { RELEASES } from './releases.js';
import { requireAuth, requireAdmin } from './auth.js';
import { deviceName } from './connlog.js';
import { pdmConfig } from './pdm.js';
import { spaceInfo, rawNotes } from './deploy.js';

db.exec(`
CREATE TABLE IF NOT EXISTS pdm_events(id TEXT PRIMARY KEY, at INTEGER NOT NULL, user_id TEXT, kind TEXT NOT NULL, doc TEXT NOT NULL DEFAULT '', n INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS pdm_events_at ON pdm_events(at);`);

const DAY = 86400_000, KINDS = new Set(['open', 'save', 'add', 'download', 'text']);
const clampInt = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/** Contexte d'une période : jours « AAAA-MM-JJ » (heure locale du navigateur), expression SQL de regroupement par jour. */
function ctx(q) {
  const tz = clampInt(q.tz, -840, 840, 0), nowMs = now();
  let days = clampInt(q.days, 1, 365, 30);
  if (q.days === 'all') { // « depuis le début » : du premier enregistrement connu à aujourd'hui (5 ans au plus)
    const first = Math.min(...[`SELECT MIN(started_at) m FROM visits`, `SELECT MIN(created_at) m FROM pages`, `SELECT MIN(requested_at) m FROM deploy_jobs`, `SELECT MIN(at) m FROM connection_log`, `SELECT MIN(at) m FROM pdm_events`]
      .map((x) => { try { return db.prepare(x).get()?.m; } catch { return null; } }).filter((v) => Number.isFinite(v) && v > 0), nowMs);
    days = clampInt(Math.ceil((nowMs - first) / DAY) + 1, 7, 1830, 30);
  }
  const labels = []; for (let i = days - 1; i >= 0; i--) labels.push(new Date(nowMs + tz * 60_000 - i * DAY).toISOString().slice(0, 10));
  const since = Date.parse(`${labels[0]}T00:00:00Z`) - tz * 60_000; // début du premier jour, en heure locale
  const dayOf = (col) => `strftime('%Y-%m-%d', (${col}/1000) + ${tz * 60}, 'unixepoch')`;
  const hourOf = (col) => `CAST(strftime('%H', (${col}/1000) + ${tz * 60}, 'unixepoch') AS INTEGER)`;
  const dowOf = (col) => `CAST(strftime('%w', (${col}/1000) + ${tz * 60}, 'unixepoch') AS INTEGER)`;
  const perDay = (sql, ...args) => { const m = new Map(db.prepare(sql).all(...args).map((r) => [r.d, Number(r.v) || 0])); return labels.map((d) => m.get(d) || 0); };
  return { days, tz, labels, since, dayOf, hourOf, dowOf, perDay };
}
const sum = (a) => a.reduce((x, y) => x + y, 0);
const one = (sql, ...a) => db.prepare(sql).get(...a) || {};
const WD = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
const hist = (rows, size, keyOf) => { const out = new Array(size).fill(0); for (const r of rows) out[keyOf(r)] += Number(r.v) || 0; return out; };

/** Plus longue série de jours consécutifs / série en cours, à partir d'une liste de jours « AAAA-MM-JJ » (triés). */
export function streaks(days, today) {
  const set = new Set(days), toD = (s) => Date.parse(`${s}T12:00:00Z`);
  let best = 0, run = 0, prev = null;
  for (const d of [...set].sort()) { run = prev !== null && toD(d) - prev === DAY ? run + 1 : 1; prev = toD(d); best = Math.max(best, run); }
  let cur = 0, t = toD(today); if (!set.has(today)) t -= DAY; // aujourd'hui pas encore compté : la série d'hier compte
  while (set.has(new Date(t).toISOString().slice(0, 10))) { cur++; t -= DAY; }
  return { best, current: cur };
}

/**
 * « Impact de l'IA » : ESTIMATIONS, pas des mesures. Chaque entrée des notes de version (DeepWell et PDM) est un travail réalisé avec l'IA ;
 * on lui applique des hypothèses modifiables : temps qu'un développeur seul y aurait passé, temps réellement passé avec l'IA, énergie
 * consommée par l'IA, puis facteurs de conversion (CO₂ par kWh, eau par kWh). Les mises à jour lancées depuis DeepWell font gagner
 * le temps d'un déploiement à la main.
 */
export const AI_DEFAULTS = {
  humanH: { nouveautes: 6, ameliorations: 2, corrections: 0.75 }, // heures d'un développeur seul, par entrée
  aiH: { nouveautes: 0.4, ameliorations: 0.15, corrections: 0.05 }, // heures réellement passées avec l'IA, par entrée
  energyWh: { nouveautes: 40, ameliorations: 15, corrections: 5 }, // énergie de l'IA, par entrée (Wh)
  gridGPerKwh: 150, // g de CO₂ par kWh (Belgique : 153 g en 2024 selon Electricity Maps, 138 g en 2023 selon Ember)
  waterLPerKwh: 1.8, // litres d'eau par kWh (refroidissement + production d'électricité)
  deployMin: 10, // minutes économisées par mise à jour lancée depuis DeepWell
};
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
export function aiCoeffs() {
  let saved = {}; try { saved = JSON.parse(getSetting('ai_impact', '') || '{}'); } catch { /* réglages invalides : valeurs par défaut */ }
  const out = JSON.parse(JSON.stringify(AI_DEFAULTS));
  for (const g of ['humanH', 'aiH', 'energyWh']) for (const k of Object.keys(out[g])) out[g][k] = num(saved[g]?.[k], 0, 1000, out[g][k]);
  out.gridGPerKwh = num(saved.gridGPerKwh, 0, 2000, out.gridGPerKwh); out.waterLPerKwh = num(saved.waterLPerKwh, 0, 50, out.waterLPerKwh); out.deployMin = num(saved.deployMin, 0, 600, out.deployMin);
  return out;
}
const TYPES = ['nouveautes', 'ameliorations', 'corrections'];
/** Calcul pur (testable) : entrées = [{date:'AAAA-MM-JJ', app, nouveautes:n, ameliorations:n, corrections:n}], déploiements = ['AAAA-MM-JJ'…]. */
export function aiImpact(entries, deploys, c, labels, startDay) {
  const perDay = new Map(), add = (d, o) => { const x = perDay.get(d) || { items: 0, human: 0, ai: 0, wh: 0, dep: 0 }; for (const k of Object.keys(o)) x[k] += o[k]; perDay.set(d, x); };
  for (const e of entries) { let o = { items: 0, human: 0, ai: 0, wh: 0, dep: 0 }; for (const t of TYPES) { const n = e[t] || 0; o.items += n; o.human += n * c.humanH[t]; o.ai += n * c.aiH[t]; o.wh += n * c.energyWh[t]; } add(e.date, o); }
  for (const d of deploys) add(d, { items: 0, human: 0, ai: 0, wh: 0, dep: 1 });
  const saved = (x) => x.human - x.ai + (x.dep * c.deployMin) / 60;
  const days = [...perDay.keys()].sort(), first = startDay && startDay < (days[0] || '9999') ? startDay : days[0] || labels[0];
  const day0 = Date.parse(`${first}T12:00:00Z`), DAYMS = 86400_000;
  // cumuls depuis le début jusqu'à chaque jour de la période
  let cumSaved = 0, cumItems = 0, cumWh = 0, cumHuman = 0, cumAi = 0, cumDep = 0, di = 0;
  const out = { hours: [], cumHours: [], avgPerDay: [], avgPerItem: [], rolling7: [], energyWh: [], co2g: [], waterL: [], items: [] };
  const sorted = days;
  const dayKeys = labels, perDaySaved = [];
  for (const L of labels) {
    while (di < sorted.length && sorted[di] < L) { const x = perDay.get(sorted[di]); cumSaved += saved(x); cumItems += x.items; cumWh += x.wh; cumHuman += x.human; cumAi += x.ai; cumDep += x.dep; di++; }
    const x = perDay.get(L) || { items: 0, human: 0, ai: 0, wh: 0, dep: 0 }, s = saved(x);
    cumSaved += 0; // le jour courant est ajouté ci-dessous
    const cs = cumSaved + s, ci = cumItems + x.items, nDays = Math.max(1, Math.round((Date.parse(`${L}T12:00:00Z`) - day0) / DAYMS) + 1);
    perDaySaved.push(s);
    out.hours.push(Math.round(s * 100) / 100); out.cumHours.push(Math.round(cs * 10) / 10);
    out.avgPerDay.push(Math.round((cs / nDays) * 100) / 100); out.avgPerItem.push(ci ? Math.round((cs / ci) * 100) / 100 : 0);
    const w = perDaySaved.slice(-7); out.rolling7.push(Math.round((w.reduce((a, b) => a + b, 0) / 7) * 100) / 100);
    out.items.push(x.items); out.energyWh.push(Math.round(x.wh * 10) / 10);
    out.co2g.push(Math.round(((x.wh / 1000) * c.gridGPerKwh) * 10) / 10); out.waterL.push(Math.round(((x.wh / 1000) * c.waterLPerKwh) * 100) / 100);
    if (L === labels[labels.length - 1]) { /* les cumuls à la fin servent aux totaux ci-dessous */ }
  }
  // totaux depuis le début
  const T = { items: 0, human: 0, ai: 0, wh: 0, dep: 0 }; for (const x of perDay.values()) for (const k of Object.keys(T)) T[k] += x[k];
  const nTot = Math.max(1, Math.round((Date.parse(`${labels[labels.length - 1]}T12:00:00Z`) - day0) / DAYMS) + 1), hoursSaved = saved(T), kwh = T.wh / 1000;
  const byType = TYPES.map((t) => [t, entries.reduce((a, e) => a + (e[t] || 0), 0)]);
  return { ...out, start: first, daysSinceStart: nTot,
    totals: { items: T.items, deploys: T.dep, humanHours: Math.round(T.human * 10) / 10, aiHours: Math.round(T.ai * 10) / 10, deployHours: Math.round((T.dep * c.deployMin) / 6) / 10, hoursSaved: Math.round(hoursSaved * 10) / 10,
      perDay: Math.round((hoursSaved / nTot) * 100) / 100, perItem: T.items ? Math.round((hoursSaved / T.items) * 100) / 100 : 0, energyKwh: Math.round(kwh * 100) / 100, co2kg: Math.round(((kwh * c.gridGPerKwh) / 1000) * 100) / 100, waterL: Math.round(kwh * c.waterLPerKwh * 10) / 10,
      hoursPerKwh: kwh ? Math.round((hoursSaved / kwh) * 10) / 10 : null }, byType };
}

const CATS = {
  /** Absences des professeurs de toute l'école (lues sur la page « Informations du jour ») : un professeur absent un jour = une absence, même s'il touche plusieurs classes. */
  absences(c) {
    const from = c.labels[0], rows = db.prepare('SELECT day, key, line, mine FROM absence_days WHERE day>=?').all(from);
    const perDay = c.perDay('SELECT day d, COUNT(*) v FROM absence_days WHERE day>=? GROUP BY day', from), mine = c.perDay('SELECT day d, SUM(mine) v FROM absence_days WHERE day>=? GROUP BY day', from);
    const seen = perDay.filter((n, i) => n > 0 || mine[i] > 0).length, total = sum(perDay), byProf = new Map();
    for (const r of rows) { const o = byProf.get(r.key) || { name: r.key, n: 0, mine: 0 }; o.n++; o.mine += r.mine; byProf.set(r.key, o); }
    const wd = new Array(7).fill(0), wdN = new Array(7).fill(0); c.labels.forEach((d, i) => { if (perDay[i] > 0) { const w = new Date(`${d}T12:00:00Z`).getUTCDay(); wd[w] += perDay[i]; wdN[w]++; } });
    const first = one('SELECT MIN(day) d FROM absence_days').d || null, rec = perDay.reduce((m, n, i) => (n > m.n ? { n, day: c.labels[i] } : m), { n: 0, day: null });
    return { labels: c.labels, perDay, mine, kpis: { total, mine: sum(mine), daysWithAbsences: seen, avg: seen ? Math.round((total / seen) * 10) / 10 : 0, record: rec.n ? rec : null, since: first },
      weekdays: WD.map((n, i) => n), weekdayAvg: wd.map((v, i) => (wdN[i] ? Math.round((v / wdN[i]) * 10) / 10 : 0)),
      profs: [...byProf.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 10) };
  },
  usage(c) {
    const vis = `FROM visits WHERE started_at>=?`, hours = c.perDay(`SELECT ${c.dayOf('started_at')} d, SUM(seconds)/3600.0 v ${vis} GROUP BY d`, c.since).map((x) => Math.round(x * 100) / 100);
    const visits = c.perDay(`SELECT ${c.dayOf('started_at')} d, COUNT(*) v ${vis} GROUP BY d`, c.since);
    const logins = c.perDay(`SELECT ${c.dayOf('at')} d, COUNT(*) v FROM connection_log WHERE kind='login' AND at>=? GROUP BY d`, c.since);
    const people = c.perDay(`SELECT ${c.dayOf('started_at')} d, COUNT(DISTINCT COALESCE(user_id, actor_key)) v ${vis} GROUP BY d`, c.since);
    const byHour = hist(db.prepare(`SELECT ${c.hourOf('started_at')} h, SUM(seconds)/3600.0 v ${vis} GROUP BY h`).all(c.since), 24, (r) => r.h);
    const byDow = hist(db.prepare(`SELECT ${c.dowOf('started_at')} w, SUM(seconds)/3600.0 v ${vis} GROUP BY w`).all(c.since), 7, (r) => r.w);
    const users = db.prepare(`SELECT COALESCE(u.name, u.email, 'Visiteur du lien') name, SUM(v.seconds)/3600.0 hours, COUNT(*) visits FROM visits v LEFT JOIN users u ON u.id=v.user_id WHERE v.started_at>=? GROUP BY v.user_id ORDER BY hours DESC LIMIT 8`).all(c.since)
      .map((r) => ({ name: r.name || 'Visiteur du lien', hours: Math.round(r.hours * 10) / 10, visits: r.visits }));
    const dev = new Map(); for (const r of db.prepare(`SELECT ua, COUNT(*) n ${vis} GROUP BY ua`).all(c.since)) { const k = deviceName(r.ua); dev.set(k, (dev.get(k) || 0) + r.n); }
    const devices = [...dev].sort((a, b) => b[1] - a[1]).slice(0, 8);
    const pages = db.prepare(`SELECT p.title, p.icon, SUM(v.seconds)/3600.0 hours, COUNT(*) visits FROM visits v JOIN pages p ON p.id=v.page_id WHERE v.started_at>=? GROUP BY v.page_id ORDER BY hours DESC LIMIT 8`).all(c.since)
      .map((r) => ({ title: r.title || 'Sans titre', icon: r.icon, hours: Math.round(r.hours * 10) / 10, visits: r.visits }));
    const split = db.prepare(`SELECT actor, COUNT(*) n, SUM(seconds)/3600.0 h ${vis} GROUP BY actor`).all(c.since);
    const active = db.prepare(`SELECT DISTINCT ${c.dayOf('started_at')} d FROM visits WHERE user_id IS NOT NULL`).all().map((r) => r.d), st = streaks(active, c.labels[c.labels.length - 1]);
    const total = sum(hours), activeDays = hours.filter((x) => x > 0).length, best = hours.indexOf(Math.max(...hours));
    const nightSec = sum(byHour.slice(0, 5)), allSec = sum(byHour) || 1;
    return { labels: c.labels, hours, visits, logins, people, byHour: byHour.map((x) => Math.round(x * 100) / 100), byDow: byDow.map((x) => Math.round(x * 100) / 100), weekdays: WD, users, devices, pages, split,
      kpis: { hours: Math.round(total * 10) / 10, visits: sum(visits), logins: sum(logins), activeDays, avgPerActiveDay: activeDays ? Math.round((total / activeDays) * 100) / 100 : 0, streak: st, record: total > 0 ? { day: c.labels[best], hours: hours[best] } : null,
        nightShare: Math.round((nightSec / allSec) * 100), failedLogins: one(`SELECT COUNT(*) n FROM connection_log WHERE kind='login_fail' AND at>=?`, c.since).n || 0 } };
  },
  content(c) {
    const created = c.perDay(`SELECT ${c.dayOf('created_at')} d, COUNT(*) v FROM pages WHERE kind='page' AND created_at>=? GROUP BY d`, c.since);
    const databases = c.perDay(`SELECT ${c.dayOf('created_at')} d, COUNT(*) v FROM pages WHERE kind='database' AND created_at>=? GROUP BY d`, c.since);
    const edits = c.perDay(`SELECT ${c.dayOf('created_at')} d, COUNT(*) v FROM page_versions WHERE created_at>=? GROUP BY d`, c.since);
    const comments = c.perDay(`SELECT ${c.dayOf('created_at')} d, COUNT(*) v FROM comments WHERE created_at>=? GROUP BY d`, c.since);
    const files = c.perDay(`SELECT ${c.dayOf('created_at')} d, COUNT(*) v FROM files WHERE created_at>=? GROUP BY d`, c.since);
    const mb = c.perDay(`SELECT ${c.dayOf('created_at')} d, SUM(size)/1048576.0 v FROM files WHERE created_at>=? GROUP BY d`, c.since).map((x) => Math.round(x * 10) / 10);
    const base = one(`SELECT COUNT(*) n FROM pages WHERE kind='page' AND created_at<?`, c.since).n || 0;
    let acc = base; const growth = created.map((n) => (acc += n));
    const blocks = db.prepare(`SELECT type, COUNT(*) n FROM blocks GROUP BY type ORDER BY n DESC LIMIT 10`).all();
    const edited = db.prepare(`SELECT p.title, p.icon, COUNT(*) n FROM page_versions v JOIN pages p ON p.id=v.page_id WHERE v.created_at>=? GROUP BY v.page_id ORDER BY n DESC LIMIT 8`).all(c.since).map((r) => ({ title: r.title || 'Sans titre', icon: r.icon, n: r.n }));
    const t = one(`SELECT (SELECT COUNT(*) FROM pages WHERE kind='page') pages, (SELECT COUNT(*) FROM pages WHERE kind='database') dbs, (SELECT COUNT(*) FROM blocks) blocks,
      (SELECT COALESCE(SUM(LENGTH(text)),0) FROM blocks) chars, (SELECT COUNT(*) FROM comments) comments, (SELECT COUNT(*) FROM files) files, (SELECT COALESCE(SUM(size),0) FROM files) bytes,
      (SELECT COUNT(*) FROM pages WHERE archived=1) archived, (SELECT COUNT(*) FROM bug_reports) bugs`);
    return { labels: c.labels, created, databases, edits, comments, files, mb, growth, blocks: blocks.map((b) => [b.type, b.n]), edited,
      kpis: { pagesCreated: sum(created), databasesCreated: sum(databases), edits: sum(edits), comments: sum(comments), files: sum(files), mb: Math.round(sum(mb) * 10) / 10 },
      totals: { pages: t.pages, databases: t.dbs, blocks: t.blocks, words: Math.round((t.chars || 0) / 6), comments: t.comments, files: t.files, bytes: t.bytes, archived: t.archived, bugs: t.bugs } };
  },
  updates(c) {
    const rows = db.prepare(`SELECT * FROM deploy_jobs WHERE requested_at>=? ORDER BY requested_at`).all(c.since);
    const ok = c.perDay(`SELECT ${c.dayOf('requested_at')} d, COUNT(*) v FROM deploy_jobs WHERE status='done' AND requested_at>=? GROUP BY d`, c.since);
    const ko = c.perDay(`SELECT ${c.dayOf('requested_at')} d, COUNT(*) v FROM deploy_jobs WHERE status='failed' AND requested_at>=? GROUP BY d`, c.since);
    const durs = rows.filter((r) => r.status === 'done' && r.started_at && r.finished_at).map((r) => (r.finished_at - r.started_at) / 1000);
    const count = (f) => rows.filter(f).length, all = one(`SELECT COUNT(*) n, MIN(requested_at) first FROM deploy_jobs`), last = one(`SELECT requested_at, app, action, status FROM deploy_jobs ORDER BY id DESC LIMIT 1`);
    const finished = count((r) => r.status === 'done' || r.status === 'failed');
    return { labels: c.labels, ok, ko, byAction: [['Déploiement simple', count((r) => r.action === 'deploy')], ['Reconstruction', count((r) => r.action === 'rebuild')], ['Retour arrière', count((r) => r.action === 'rollback')]],
      byApp: [['DeepWell', count((r) => r.app === 'deepwell')], ['PDM', count((r) => r.app === 'pdm')]],
      kpis: { total: rows.length, ok: count((r) => r.status === 'done'), failed: count((r) => r.status === 'failed'), successRate: finished ? Math.round((count((r) => r.status === 'done') / finished) * 100) : null,
        avgSeconds: durs.length ? Math.round(sum(durs) / durs.length) : null, fastest: durs.length ? Math.round(Math.min(...durs)) : null, slowest: durs.length ? Math.round(Math.max(...durs)) : null, totalSeconds: Math.round(sum(durs)), allTime: all.n || 0, since: all.first || null, last: last.requested_at ? last : null } };
  },
  pdm(c) {
    const ev = `FROM pdm_events WHERE at>=?`, per = (kind) => c.perDay(`SELECT ${c.dayOf('at')} d, COUNT(*) v ${ev} AND kind=? GROUP BY d`, c.since, kind);
    const annotated = c.perDay(`SELECT ${c.dayOf('at')} d, COUNT(DISTINCT doc) v ${ev} AND kind='save' AND n>0 GROUP BY d`, c.since);
    const t = one(`SELECT (SELECT COUNT(DISTINCT doc) FROM pdm_events WHERE kind='save' AND n>0) annotated, (SELECT COUNT(DISTINCT doc) FROM pdm_events WHERE kind IN ('open','save','add','download')) docs,
      (SELECT COALESCE(SUM(m),0) FROM (SELECT MAX(n) m FROM pdm_events WHERE kind='save' GROUP BY doc)) annotations, (SELECT COUNT(*) FROM pdm_events WHERE kind='download') downloads,
      (SELECT COUNT(*) FROM pdm_events WHERE kind='text') texts, (SELECT MIN(at) FROM pdm_events) since`);
    const top = db.prepare(`SELECT doc, MAX(n) n FROM pdm_events WHERE kind='save' AND at>=? GROUP BY doc ORDER BY n DESC LIMIT 5`).all(c.since).map((r, i) => ({ label: `Document ${i + 1}`, n: r.n }));
    return { labels: c.labels, opens: per('open'), saves: per('save'), adds: per('add'), downloads: per('download'), annotated, top, linked: !!pdmConfig(),
      kpis: { annotatedPeriod: one(`SELECT COUNT(DISTINCT doc) n ${ev} AND kind='save' AND n>0`, c.since).n || 0, opens: sum(per('open')), adds: sum(per('add')), downloads: sum(per('download')) },
      totals: { annotated: t.annotated || 0, docs: t.docs || 0, annotations: t.annotations || 0, downloads: t.downloads || 0, texts: t.texts || 0, since: t.since || null } };
  },
  async ai(c) {
    const co = aiCoeffs(), cnt = (r) => ({ nouveautes: r.nouveautes?.length || 0, ameliorations: r.ameliorations?.length || 0, corrections: r.corrections?.length || 0 });
    const entries = RELEASES.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date || '')).map((r) => ({ date: r.date, app: 'deepwell', ...cnt(r) }));
    let pdm = null; try { pdm = await rawNotes('pdm', 'main'); } catch { /* GitHub injoignable : DeepWell seul */ }
    for (const r of pdm || []) if (/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) entries.push({ date: r.date, app: 'pdm', ...cnt(r) });
    const tz = c.tz * 60_000, dayOf = (ms) => new Date(ms + tz).toISOString().slice(0, 10);
    const deploys = db.prepare(`SELECT requested_at t FROM deploy_jobs WHERE status='done'`).all().map((r) => dayOf(r.t));
    const firstPage = db.prepare('SELECT MIN(created_at) m FROM pages').get()?.m;
    const r = aiImpact(entries, deploys, co, c.labels, firstPage ? dayOf(firstPage) : null);
    return { labels: c.labels, ...r, coeffs: co, defaults: AI_DEFAULTS, pdmIncluded: !!pdm, byApp: [['DeepWell', entries.filter((e) => e.app === 'deepwell').reduce((a, e) => a + TYPES.reduce((b, t) => b + e[t], 0), 0)], ['PDM', entries.filter((e) => e.app === 'pdm').reduce((a, e) => a + TYPES.reduce((b, t) => b + e[t], 0), 0)]] };
  },
  system() {
    const sp = spaceInfo(), u = one(`SELECT (SELECT COUNT(*) FROM users) users, (SELECT COUNT(*) FROM sessions WHERE expires_at>?) sessions, (SELECT COUNT(*) FROM shares WHERE public_token IS NOT NULL) links, (SELECT COUNT(*) FROM tracked_links) tracked, (SELECT COUNT(*) FROM link_clicks) clicks`, now());
    return { sizes: [['Base de données', sp.db], ['Fichiers envoyés', sp.uploads], ['Sauvegardes', sp.backups.size], ['Copie des fichiers', sp.mirror]], disk: sp.disk, backups: sp.backups, counts: u,
      uptimeSeconds: Math.round(process.uptime()), node: process.version };
  },
};

export const statsRouter = express.Router();
statsRouter.get('/:cat', requireAuth, requireAdmin, (req, res) => {
  const f = CATS[req.params.cat]; if (!f) return res.status(404).json({ error: 'Catégorie inconnue' });
  Promise.resolve().then(() => f(ctx(req.query))).then((d) => res.json(d)).catch((e) => { console.error('[stats]', e.message); res.status(500).json({ error: 'Calcul impossible pour le moment' }); });
});
/** Hypothèses de l'onglet « Impact de l'IA » (modifiables par un administrateur ; {} = retour aux valeurs par défaut). */
statsRouter.put('/ai/coeffs', requireAuth, requireAdmin, (req, res) => {
  const b = req.body && typeof req.body === 'object' ? req.body : {}, out = {};
  for (const g of ['humanH', 'aiH', 'energyWh']) if (b[g] && typeof b[g] === 'object') out[g] = Object.fromEntries(TYPES.map((k) => [k, num(b[g][k], 0, 1000, AI_DEFAULTS[g][k])]));
  if ('gridGPerKwh' in b) out.gridGPerKwh = num(b.gridGPerKwh, 0, 2000, AI_DEFAULTS.gridGPerKwh);
  if ('waterLPerKwh' in b) out.waterLPerKwh = num(b.waterLPerKwh, 0, 50, AI_DEFAULTS.waterLPerKwh);
  if ('deployMin' in b) out.deployMin = num(b.deployMin, 0, 600, AI_DEFAULTS.deployMin);
  setSetting('ai_impact', JSON.stringify(out)); res.json(aiCoeffs());
});

/** PDM (serveur à serveur, clé d'intégration) : petits compteurs, jamais de nom ni de contenu. Au plus 50 événements par appel. */
export const statsIntegration = express.Router();
statsIntegration.post('/', (req, res) => {
  const cfg = pdmConfig(), got = Buffer.from(String(req.get('X-PDM-Key') || '')), want = Buffer.from(cfg?.key || '');
  if (!cfg || got.length !== want.length || !crypto.timingSafeEqual(got, want)) return res.status(401).json({ error: 'Clé refusée' });
  const userId = /^[\w-]{1,80}$/.test(String(req.body?.user_id || '')) && db.prepare('SELECT 1 FROM users WHERE id=?').get(String(req.body.user_id)) ? String(req.body.user_id) : null;
  const ins = db.prepare('INSERT INTO pdm_events(id,at,user_id,kind,doc,n) VALUES(?,?,?,?,?,?)'); let saved = 0;
  for (const e of (Array.isArray(req.body?.events) ? req.body.events : []).slice(0, 50)) {
    if (!KINDS.has(e?.kind)) continue;
    const doc = /^[0-9a-f]{6,32}$/.test(String(e.doc || '')) ? String(e.doc) : '';
    if (!doc && e.kind !== 'text') continue; // un document sans code valide n'est pas compté (et un nom lisible n'est jamais gardé)
    ins.run(uid(), now(), userId, e.kind, doc, clampInt(e.n, 0, 100000, 0)); saved++;
  }
  res.json({ saved });
});
