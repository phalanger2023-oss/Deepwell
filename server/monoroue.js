/**
 * Page « Monoroue » : tableau d'évaluation des conditions de route pour aller à l'école (Herve) en Inmotion V10.
 * La commande cachée « /monoroue » de la console transforme une page en ce tableau ; réglage rangé dans `props.dw_monoroue`.
 *
 *  - Météo : Open-Meteo (gratuit, sans clé), mise en cache 20 min. L'évaluation est un conseil, pas une garantie : en cas de doute, le bus.
 *  - Horaire : le journal de classe de PDM (cours de chaque jour → première et dernière période), heures de périodes modifiables.
 *  - Vacances : calendrier de la Fédération Wallonie-Bruxelles (en dehors des cours : seulement le jour même).
 *  - Code couleur : 🟢 favorable · 🟡 prudence · 🟠 risqué · 🔴 déconseillé, écrit dans l'icône de la page (aussi quand elle n'est pas ouverte).
 */
import express from 'express';
import { db, now, parse } from './db.js';
import { requireAuth } from './auth.js';
import { accessFor, can } from './access.js';
import { pdmDays } from './pdm.js';
import { enqueueJob, registerJob, runDueJobs } from './jobs.js';

/** Ce qui compte pour la V10 (fiche constructeur) : pneu route 16″ × 2,5, 1800 W, 650 Wh, ~21 kg, IP55 (jets d'eau, pas d'immersion),
 *  garde au sol des pédales 172 mm, limite de fonctionnement −10 °C. */
export const V10 = { tire: '16×2,5 route', ip: 'IP55', weightKg: 20.6, minTempC: -10, pedalClearanceMm: 172, defaultKmh: 25 };

export const HERVE = { name: 'Herve', lat: 50.6376, lon: 5.7938 };
export const COLORS = ['🟢', '🟡', '🟠', '🔴'];
export const LABELS = ['Conditions favorables', 'Prudence', 'Risqué : lent, ou prends le bus', 'Déconseillé : prends le bus'];

/** Congés de la Fédération Wallonie-Bruxelles (début, fin inclus). Les week-ends sont gérés à part. */
export const HOLIDAYS = [
  ['2026-11-11', '2026-11-11'], ['2026-12-21', '2027-01-03'], ['2027-02-22', '2027-03-07'], ['2027-03-29', '2027-03-29'], ['2027-04-26', '2027-05-09'],
  ['2027-05-17', '2027-05-17'], ['2027-07-03', '2027-08-29'], ['2027-09-27', '2027-09-27'], ['2027-10-25', '2027-11-05'], ['2027-11-11', '2027-11-11'],
];
export const DEFAULT_PERIODS = {
  1: ['08:20', '09:10'], 2: ['09:10', '10:00'], 3: ['10:15', '11:05'], 4: ['11:05', '11:55'], 5: ['12:45', '13:35'],
  6: ['13:35', '14:25'], 7: ['14:40', '15:30'], 8: ['15:30', '16:20'], 9: ['16:20', '17:10'], 10: ['17:10', '18:00'],
};
export const DEFAULT_SETTINGS = { trip_min: 30, periods: DEFAULT_PERIODS, days: 5 };

// ---------- dates (tout en heure locale belge, sans dépendre du fuseau du serveur) ----------
const TZ = 'Europe/Brussels';
const fmtParts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function localParts(ms) { const o = {}; for (const p of fmtParts.formatToParts(new Date(ms))) o[p.type] = p.value; return { date: `${o.year}-${o.month}-${o.day}`, hm: `${o.hour}:${o.minute}` }; }
/** Instant local « AAAA-MM-JJ » + « HH:MM » → minutes depuis une origine commune (assez pour comparer et additionner, jamais pour afficher). */
const minutesOf = (date, hm) => Math.round(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 60000) + (+hm.slice(0, 2)) * 60 + (+hm.slice(3, 5));
const addDays = (date, n) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10) + n)).toISOString().slice(0, 10);
const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = dimanche
export const DAY_NAMES = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export const isHoliday = (date) => HOLIDAYS.some(([a, b]) => date >= a && date <= b);
export const isWeekend = (date) => [0, 6].includes(weekday(date));
export const isSchoolDay = (date) => !isWeekend(date) && !isHoliday(date);

// ---------- météo ----------
let fetcher = (url) => fetch(url, { signal: AbortSignal.timeout(15_000) });
export const setFetcher = (f) => { fetcher = f; cache = null; };
let cache = null; // { at, hours, daily }

const HOURLY = 'temperature_2m,dew_point_2m,precipitation,snowfall,snow_depth,weather_code,visibility,wind_speed_10m,wind_gusts_10m,soil_temperature_0cm,is_day';
/** Prévisions horaires (heures locales « AAAA-MM-JJTHH:MM »), 3 h de passé pour savoir si la route est mouillée. */
export async function forecast() {
  if (cache && Date.now() - cache.at < 20 * 60_000) return cache;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${HERVE.lat}&longitude=${HERVE.lon}&hourly=${HOURLY}&timezone=${encodeURIComponent(TZ)}&forecast_days=10&past_hours=6`;
  const r = await fetcher(url).catch(() => { throw Object.assign(new Error('Météo indisponible (pas de connexion au service météo)'), { status: 502 }); });
  if (!r.ok) throw Object.assign(new Error(`Météo indisponible (${r.status})`), { status: 502 });
  cache = { at: Date.now(), hours: parseHourly(await r.json()) };
  return cache;
}
export function parseHourly(j) {
  const h = j?.hourly; if (!h?.time) throw Object.assign(new Error('Réponse météo inattendue'), { status: 502 });
  return h.time.map((t, i) => ({
    t, date: t.slice(0, 10), hm: t.slice(11, 16), temp: h.temperature_2m?.[i], dew: h.dew_point_2m?.[i], rain: h.precipitation?.[i] ?? 0, snow: h.snowfall?.[i] ?? 0,
    snowDepth: h.snow_depth?.[i] ?? 0, code: h.weather_code?.[i] ?? 0, vis: h.visibility?.[i], wind: h.wind_speed_10m?.[i] ?? 0, gust: h.wind_gusts_10m?.[i] ?? 0,
    ground: h.soil_temperature_0cm?.[i], day: h.is_day?.[i] !== 0,
  }));
}

// ---------- évaluation ----------
const FREEZING_RAIN = new Set([56, 57, 66, 67]);
const lvl = (n, why) => ({ n, why });

/** Évalue une heure ; `prev` = les heures qui précèdent (la route est-elle mouillée ?). Renvoie { level, reasons: [{level, text}] }. */
export function assessHour(h, prev = []) {
  const out = [];
  const add = (n, text) => out.push({ level: n, text });
  const T = h.temp ?? 5, surface = h.ground ?? T, wetBefore = prev.slice(-3).some((x) => x.rain >= 0.1 || x.snow > 0);
  const wet = h.rain >= 0.1 || wetBefore || (h.dew != null && T - h.dew <= 1.5);
  const damp = h.rain >= 0.1 || wetBefore;
  // gel et verglas : le plus dangereux (pneu 16″ sur route : aucune adhérence sur la glace)
  if (FREEZING_RAIN.has(h.code)) add(3, 'pluie verglaçante');
  else if (surface <= 0.5 && (damp || h.snow > 0 || h.snowDepth > 0)) add(3, 'verglas probable (sol ≤ 0 °C et humide)');
  else if (surface <= 1.5 && wet) add(2, 'risque de givre ou de verglas');
  else if (surface <= 0.5) add(1, 'gel : routes sèches, mais plaques possibles à l’ombre et sur les ponts');
  if (T <= V10.minTempC) add(3, `sous la limite de la V10 (${V10.minTempC} °C)`);
  else if (T <= -5) add(2, 'très froid : batterie nettement moins performante, risque de coupure');
  else if (T <= 3) add(1, 'froid : autonomie réduite (charge-la au chaud, pneus à contrôler : ~2,8 bar)');
  if (T >= 35) add(1, 'forte chaleur : surveille la température du moteur');
  // neige
  if (h.snow > 0.1) add(3, 'neige qui tombe');
  else if (h.snowDepth >= 0.01) add(3, 'neige au sol');
  else if (h.snow > 0) add(2, 'flocons');
  // pluie (la V10 est IP55 : la pluie ne l'abîme pas, mais l'adhérence et la visibilité baissent ; jamais de flaque profonde : pédales à 17 cm)
  if (h.code >= 95) add(3, 'orage');
  else if (h.rain >= 3) add(3, `forte pluie (${h.rain.toFixed(1)} mm/h) : flaques et freinage long`);
  else if (h.rain >= 1) add(2, `pluie (${h.rain.toFixed(1)} mm/h) : adhérence réduite, évite les flaques`);
  else if (h.rain >= 0.1) add(1, `faible pluie (${h.rain.toFixed(1)} mm/h) : route mouillée, freine plus tôt`);
  // vent (≈ 21 kg, haute silhouette : les rafales déportent ; vent de face = batterie)
  if (h.gust >= 55) add(3, `rafales à ${Math.round(h.gust)} km/h`);
  else if (h.gust >= 40) add(2, `rafales à ${Math.round(h.gust)} km/h : la roue est déportée`);
  else if (h.gust >= 28) add(1, `vent à ${Math.round(h.gust)} km/h en rafales`);
  if (h.wind >= 35 && h.gust < 55) add(2, `vent soutenu ${Math.round(h.wind)} km/h : consommation en hausse`);
  // visibilité et nuit
  if (h.vis != null) {
    if (h.vis < 200) add(3, 'brouillard épais');
    else if (h.vis < 500) add(2, 'brouillard');
    else if (h.vis < 1000) add(1, 'visibilité réduite');
  }
  if (!h.day) add(damp || h.rain > 0 ? 2 : 1, damp || h.rain > 0 ? 'nuit + route mouillée : sois bien visible' : 'nuit : phares et catadioptres');
  const twos = out.filter((r) => r.level === 2).length;
  let level = out.reduce((m, r) => Math.max(m, r.level), 0);
  if (level === 2 && twos >= 2) { level = 3; out.push({ level: 3, text: 'plusieurs risques cumulés' }); }
  return { level, reasons: out };
}

/** Évalue une fenêtre [début, fin] (« HH:MM », même jour) : pire heure, chiffres clés, raisons (les plus graves d'abord). */
export function assessWindow(hours, date, from, to) {
  const m0 = minutesOf(date, from), m1 = minutesOf(date, to);
  const idx = []; hours.forEach((h, i) => { const s = minutesOf(h.date, h.hm); if (s + 60 > m0 && s < m1) idx.push(i); });
  if (!idx.length) return null;
  const ev = idx.map((i) => ({ h: hours[i], a: assessHour(hours[i], hours.slice(Math.max(0, i - 6), i)) }));
  let level = 0; const seen = new Map();
  for (const { a } of ev) { level = Math.max(level, a.level); for (const r of a.reasons) if (!seen.has(r.text) || seen.get(r.text) < r.level) seen.set(r.text, r.level); }
  const reasons = [...seen].map(([text, l]) => ({ level: l, text })).sort((a, b) => b.level - a.level).slice(0, 5);
  const hs = ev.map((e) => e.h), nums = (f) => hs.map(f).filter((x) => typeof x === 'number');
  return {
    date, from, to, level, color: COLORS[level], label: LABELS[level], reasons,
    temp: [Math.min(...nums((h) => h.temp)), Math.max(...nums((h) => h.temp))].map((x) => Math.round(x)),
    rain: Math.round(Math.max(0, ...nums((h) => h.rain)) * 10) / 10, gust: Math.round(Math.max(0, ...nums((h) => h.gust))),
    ice: hs.some((h) => (h.ground ?? h.temp) <= 1.5), dark: hs.some((h) => !h.day),
  };
}

// ---------- horaire ----------
const toMin = (hm) => +hm.slice(0, 2) * 60 + +hm.slice(3, 5);
const toHM = (m) => `${String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`;

/** { start, end, assumed } pour un jour de cours, d'après les périodes du journal (null s'il n'y a pas cours ce jour-là). */
export function dayTimes(courses, settings) {
  const periods = settings.periods || DEFAULT_PERIODS;
  if (courses === 'none') return null;
  if (!courses) { // journal indisponible : horaire habituel
    return { start: periods[1][0], end: periods[8]?.[1] || '16:20', assumed: true };
  }
  const ps = courses.flatMap((c) => c.periods || []).filter((p) => periods[p]);
  if (!ps.length) return null;
  return { start: periods[Math.min(...ps)][0], end: periods[Math.max(...ps)][1], assumed: false };
}

/** Rapport complet pour `today` (AAAA-MM-JJ) à `nowHM` : une entrée par jour, avec trajet aller et retour. `sched` : date → cours ('none' = pas de cours). */
export function buildReport({ hours, today, nowHM = '00:00', sched = {}, settings = DEFAULT_SETTINGS, extraDays = 0 }) {
  const trip = Math.max(5, Math.min(120, Number(settings.trip_min) || 30)), margin = 10;
  const schoolPeriod = isSchoolDay(today) || (isWeekend(today) && isSchoolDay(addDays(today, weekday(today) === 6 ? 2 : 1)));
  const days = []; const want = schoolPeriod ? Math.max(1, Math.min(9, Number(settings.days) || 5)) : 1 + Math.max(0, Math.min(8, extraDays));
  for (let i = 0; days.length < want && i < 10; i++) {
    const date = addDays(today, i);
    if (schoolPeriod && !isSchoolDay(date)) continue;
    const times = schoolPeriod ? dayTimes(sched[date], settings) : { start: '09:00', end: '17:00', assumed: true, free: true };
    if (!times) { if (i === 0 || isSchoolDay(date)) days.push({ date, name: DAY_NAMES[weekday(date)], noClass: true }); continue; }
    const mk = (kind, a, b) => { const w = assessWindow(hours, date, a, b); return w ? { kind, ...w } : null; };
    const trips = times.free
      ? [mk('sortie', '09:00', '17:00')]
      : [mk('aller', toHM(toMin(times.start) - trip - margin), times.start), mk('retour', times.end, toHM(toMin(times.end) + trip + margin))];
    const list = trips.filter(Boolean);
    days.push({ date, name: DAY_NAMES[weekday(date)], today: i === 0, start: times.free ? null : times.start, end: times.free ? null : times.end, assumed: !!times.assumed, free: !!times.free, trips: list, level: list.reduce((m, t) => Math.max(m, t.level), 0) });
  }
  // couleur de l'icône : le prochain trajet pas encore terminé
  let next = null;
  for (const d of days) for (const t of d.trips || []) if (!next && (d.date > today || (d.date === today && t.to > nowHM))) next = t;
  next = next || (days.find((d) => d.trips?.length)?.trips.at(-1) ?? null);
  return { today, schoolPeriod, days, level: next ? next.level : null, color: next ? COLORS[next.level] : '⚪', next: next && { kind: next.kind, date: next.date, from: next.from, to: next.to, level: next.level } };
}

// ---------- page ----------
const getCfg = (pageId) => { const p = db.prepare('SELECT props FROM pages WHERE id=?').get(pageId); return p ? parse(p.props, {})?.dw_monoroue || null : null; };
export function cleanSettings(v) {
  const out = { trip_min: Math.max(5, Math.min(120, Math.round(Number(v?.trip_min) || DEFAULT_SETTINGS.trip_min))), days: Math.max(1, Math.min(9, Math.round(Number(v?.days) || DEFAULT_SETTINGS.days))), periods: {} };
  for (let p = 1; p <= 10; p++) {
    const r = v?.periods?.[p], d = DEFAULT_PERIODS[p];
    out.periods[p] = Array.isArray(r) && /^([01]\d|2[0-3]):[0-5]\d$/.test(r[0]) && /^([01]\d|2[0-3]):[0-5]\d$/.test(r[1]) && r[0] < r[1] ? [r[0], r[1]] : d;
  }
  return out;
}
const setCfg = (pageId, cfg) => {
  const row = db.prepare('SELECT props FROM pages WHERE id=?').get(pageId); const props = parse(row?.props, {}) || {};
  props.dw_monoroue = cfg; db.prepare('UPDATE pages SET props=?, updated_at=? WHERE id=?').run(JSON.stringify(props), now(), pageId);
};
const setIcon = (pageId, icon) => { if (db.prepare('SELECT icon FROM pages WHERE id=?').get(pageId)?.icon !== icon) db.prepare('UPDATE pages SET icon=?, updated_at=? WHERE id=?').run(icon, now(), pageId); };

const schedCache = new Map(); // pageId → { at, sched }
async function schedule(user, today, dates) {
  const have = schedCache.get(user.id);
  if (have && Date.now() - have.at < 30 * 60_000 && dates.every((d) => d in have.sched)) return have.sched;
  const days = await pdmDays(user, dates, today); const sched = { ...(have?.sched || {}) };
  if (days) for (const d of days) if (d.date) sched[d.date] = d.courses?.length ? d.courses : null; // pas de page de journal : horaire habituel, signalé « supposé »
  schedCache.set(user.id, { at: Date.now(), sched }); return sched;
}

export async function reportFor(user, cfg, { extraDays = 0, at = Date.now() } = {}) {
  const { hours } = await forecast();
  const { date: today, hm } = localParts(at), settings = cleanSettings(cfg);
  const need = []; for (let i = 0; i < 10; i++) { const d = addDays(today, i); if (isSchoolDay(d)) need.push(d); }
  const sched = user ? await schedule(user, today, need.slice(0, 10)).catch(() => ({})) : (schedCache.get('')?.sched || {});
  return { ...buildReport({ hours, today, nowHM: hm, sched, settings, extraDays }), settings, updated: at, place: HERVE.name, wheel: V10 };
}

// Mise à jour de l'icône toutes les 30 min (la page n'a pas besoin d'être ouverte)
registerJob('monoroue.icon', async ({ page_id, user_id }) => {
  const cfg = getCfg(page_id); if (!cfg?.enabled) return;
  const u = user_id ? db.prepare('SELECT id,role FROM users WHERE id=?').get(user_id) : null;
  const r = await reportFor(u, cfg); setIcon(page_id, r.color);
});
export function startMonoroueSweep() {
  const sweep = () => {
    for (const p of db.prepare("SELECT id,owner_id,props FROM pages WHERE props LIKE '%dw_monoroue%' AND archived=0").all())
      if (parse(p.props, {})?.dw_monoroue?.enabled) enqueueJob('monoroue.icon', { page_id: p.id, user_id: p.owner_id }, { maxAttempts: 2, dedupeKey: `mono:${p.id}` });
    setTimeout(() => runDueJobs().catch(() => {}), 50).unref();
  };
  setTimeout(sweep, 90_000).unref(); return setInterval(sweep, 30 * 60_000).unref();
}

export const monoroueRouter = express.Router();
const own = (req, res) => {
  const p = db.prepare('SELECT id,kind FROM pages WHERE id=?').get(req.params.id);
  if (!p || p.kind === 'database') { res.status(404).json({ error: 'Page introuvable' }); return null; }
  if (!can(accessFor(req.user, p.id), 'edit')) { res.status(403).json({ error: 'Droits insuffisants' }); return null; }
  return p;
};
/** Transforme la page en tableau Monoroue (commande « /monoroue »). */
monoroueRouter.post('/:id/enable', requireAuth, async (req, res, next) => {
  try {
    const p = own(req, res); if (!p) return;
    const cfg = { enabled: true, ...cleanSettings(getCfg(p.id) || DEFAULT_SETTINGS) };
    setCfg(p.id, cfg);
    const r = await reportFor(req.user, cfg).catch(() => null); setIcon(p.id, r?.color || '⚪');
    res.json({ ok: true, report: r });
  } catch (e) { next(e); }
});
monoroueRouter.post('/:id/disable', requireAuth, (req, res) => {
  const p = own(req, res); if (!p) return; const cfg = getCfg(p.id); if (cfg) setCfg(p.id, { ...cfg, enabled: false }); res.json({ ok: true });
});
monoroueRouter.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const p = own(req, res); if (!p) return; const cfg = getCfg(p.id);
    if (!cfg?.enabled) return res.json({ enabled: false });
    const r = await reportFor(req.user, cfg, { extraDays: Math.max(0, Math.min(8, Number(req.query.extra) || 0)) });
    setIcon(p.id, r.color); res.json({ enabled: true, ...r });
  } catch (e) { next(e); }
});
monoroueRouter.put('/:id/settings', requireAuth, (req, res) => {
  const p = own(req, res); if (!p) return; const cfg = getCfg(p.id) || { enabled: true };
  setCfg(p.id, { ...cfg, ...cleanSettings(req.body) }); res.json({ ok: true });
});
