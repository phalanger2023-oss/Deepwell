/**
 * P.CM.S. — Plateforme d'estimation de Condition Météorologique Situationnelle : tableau d'évaluation des conditions de route (verglas, pluie, vent…)
 * pour un trajet, ici Soumagne → Herve en Inmotion V10. La commande cachée « /p.cm.s » (ou « /pcms ») de la console transforme une page en ce tableau ;
 * réglage rangé dans `props.dw_pcms` (l'ancienne clé `dw_monoroue` est lue puis migrée).
 *
 *  - Météo : Open-Meteo (gratuit, sans clé), mise en cache 20 min. L'évaluation est un conseil, pas une garantie : en cas de doute, le bus.
 *  - Horaire : le journal de classe de PDM (cours de chaque jour → première et dernière période), heures de périodes modifiables.
 *  - Vacances : calendrier de la Fédération Wallonie-Bruxelles (en dehors des cours : seulement le jour même).
 *  - Code couleur : 🟢 favorable · 🟡 prudence · 🟠 risqué · 🔴 déconseillé, écrit dans l'icône de la page (aussi quand elle n'est pas ouverte).
 */
import express from 'express';
import { db, now, parse, uid, getSetting, setSetting } from './db.js';
import { requireAuth } from './auth.js';
import { accessFor, can } from './access.js';
import { pdmDays } from './pdm.js';
import { enqueueJob, registerJob, runDueJobs } from './jobs.js';
import { notifyUsers } from './push.js';

/** Ce qui compte pour la V10 (fiche constructeur) : pneu route 16″ × 2,5, 1800 W, 650 Wh, ~21 kg, IP55 (jets d'eau, pas d'immersion),
 *  garde au sol des pédales 172 mm, limite de fonctionnement −10 °C. */
export const V10 = { tire: '16×2,5 route', ip: 'IP55', weightKg: 20.6, minTempC: -10, pedalClearanceMm: 172, defaultKmh: 25 };

export const HERVE = { name: 'Herve', lat: 50.6376, lon: 5.7938 };
export const SOUMAGNE = { name: 'Soumagne', lat: 50.6122, lon: 5.7467 };
/** Lieux proposés d'office (région de Herve) ; n'importe quel autre lieu se cherche par son nom (géocodage Open-Meteo). */
export const PLACES = [SOUMAGNE, HERVE,
  { name: 'Battice', lat: 50.6469, lon: 5.8211 }, { name: 'Fléron', lat: 50.6119, lon: 5.6853 }, { name: 'Liège', lat: 50.6326, lon: 5.5797 },
  { name: 'Verviers', lat: 50.5896, lon: 5.8636 }, { name: 'Dison', lat: 50.6105, lon: 5.8586 }, { name: 'Thimister-Clermont', lat: 50.6358, lon: 5.8757 },
  { name: 'Blegny', lat: 50.6736, lon: 5.7292 }, { name: 'Visé', lat: 50.7333, lon: 5.6999 }, { name: 'Welkenraedt', lat: 50.6586, lon: 6.0286 },
  { name: 'Chaudfontaine', lat: 50.5894, lon: 5.6486 }];
export function normalizePlace(v) {
  const lat = Number(v?.lat), lon = Number(v?.lon), name = String(v?.name ?? '').trim().slice(0, 60);
  return name && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { name, lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4 } : null;
}
const samePlace = (a, b) => Math.abs(a.lat - b.lat) < 0.01 && Math.abs(a.lon - b.lon) < 0.01;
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
/** Horaire fixe de la semaine (1 = lundi … 5 = vendredi) : début et fin des cours. Source par défaut ; le journal de classe PDM reste possible (`source: 'journal'`). */
export const DEFAULT_WEEK = { 1: ['08:25', '14:40'], 2: ['08:25', '15:40'], 3: ['08:25', '11:40'], 4: ['08:25', '16:25'], 5: ['08:25', '16:25'] };
export const DEFAULT_SETTINGS = { trip_min: 30, periods: DEFAULT_PERIODS, days: 5, origin: SOUMAGNE, dest: HERVE, source: 'week', week: DEFAULT_WEEK };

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
export const setFetcher = (f) => { fetcher = f; cache.clear(); };
const cache = new Map(); // « lat,lon » → { at, hours }

const HOURLY = 'temperature_2m,apparent_temperature,dew_point_2m,precipitation,snowfall,snow_depth,weather_code,visibility,wind_speed_10m,wind_gusts_10m,soil_temperature_0cm,is_day,uv_index,cloud_cover';
const DAILY = 'sunrise,sunset,uv_index_max';
/** Prévisions horaires (heures locales « AAAA-MM-JJTHH:MM »), 3 h de passé pour savoir si la route est mouillée. */
export async function forecast(place = HERVE) {
  const key = `${place.lat},${place.lon}`, hit = cache.get(key);
  if (hit && Date.now() - hit.at < 20 * 60_000) return hit;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&hourly=${HOURLY}&daily=${DAILY}&timezone=${encodeURIComponent(TZ)}&forecast_days=10&past_days=1`; // la veille compte : route encore mouillée, eau gelée pendant la nuit, flaques
  const r = await fetcher(url).catch(() => { throw Object.assign(new Error('Météo indisponible (pas de connexion au service météo)'), { status: 502 }); });
  if (!r.ok) throw Object.assign(new Error(`Météo indisponible (${r.status})`), { status: 502 });
  const j = await r.json(), fresh = { at: Date.now(), hours: parseHourly(j), daily: parseDaily(j) }; cache.set(key, fresh);
  return fresh;
}
export function parseHourly(j) {
  const h = j?.hourly; if (!h?.time) throw Object.assign(new Error('Réponse météo inattendue'), { status: 502 });
  return h.time.map((t, i) => ({
    t, date: t.slice(0, 10), hm: t.slice(11, 16), temp: h.temperature_2m?.[i], dew: h.dew_point_2m?.[i], rain: h.precipitation?.[i] ?? 0, snow: h.snowfall?.[i] ?? 0,
    snowDepth: h.snow_depth?.[i] ?? 0, code: h.weather_code?.[i] ?? 0, vis: h.visibility?.[i], wind: h.wind_speed_10m?.[i] ?? 0, gust: h.wind_gusts_10m?.[i] ?? 0,
    ground: h.soil_temperature_0cm?.[i], day: h.is_day?.[i] !== 0, feel: h.apparent_temperature?.[i], uv: h.uv_index?.[i], cloud: h.cloud_cover?.[i],
  }));
}
/** Lever et coucher du soleil par jour : { 'AAAA-MM-JJ': { sunrise: 'HH:MM', sunset: 'HH:MM', uv } } (vide si le service ne les donne pas : on les déduit alors des heures de jour). */
export function parseDaily(j) {
  const d = j?.daily, out = {}; if (!d?.time) return out;
  d.time.forEach((date, i) => { const sr = d.sunrise?.[i], ss = d.sunset?.[i]; if (sr && ss) out[date] = { sunrise: String(sr).slice(11, 16), sunset: String(ss).slice(11, 16), uv: d.uv_index_max?.[i] ?? null }; });
  return out;
}

// ---------- évaluation ----------
const FREEZING_RAIN = new Set([56, 57, 66, 67]);
const lvl = (n, why) => ({ n, why });

/** Évalue une heure ; `prev` = les heures qui précèdent (la route est-elle mouillée ?). Renvoie { level, reasons: [{level, text}] }. */
const KIND_LABEL = { rain: 'pluie', ice: 'gel', snow: 'neige', wind: 'vent', fog: 'brouillard', cold: 'froid', night: 'nuit', heat: 'chaleur' };
export function assessHour(h, prev = []) {
  const out = [];
  const add = (n, text, k) => out.push({ level: n, text, k });
  const T = h.temp ?? 5, surface = h.ground ?? T, wetBefore = prev.slice(-3).some((x) => x.rain >= 0.1 || x.snow > 0);
  // la veille et la nuit comptent : de l'eau tombée ces dernières heures peut avoir gelé ou laissé la route détrempée
  const last12 = prev.slice(-12), rain12 = last12.reduce((a, x) => a + (x.rain || 0), 0), rain24 = prev.slice(-24).reduce((a, x) => a + (x.rain || 0), 0);
  const recentWater = rain12 >= 0.5 || last12.some((x) => x.snow > 0);
  const wet = h.rain >= 0.1 || wetBefore || (h.dew != null && T - h.dew <= 1.5);
  const damp = h.rain >= 0.1 || wetBefore;
  const frostBefore = prev.slice(-8).some((x) => (x.ground ?? x.temp ?? 9) <= 0), spreadSmall = h.dew != null && T - h.dew <= 1.5;
  // gel et verglas : le plus dangereux (pneu 16″ sur route : aucune adhérence sur la glace)
  if (FREEZING_RAIN.has(h.code)) add(3, 'pluie verglaçante', 'ice');
  else if (surface <= 0.5 && (damp || h.snow > 0 || h.snowDepth > 0)) add(3, 'verglas probable (sol ≤ 0 °C et humide)', 'ice');
  else if (surface <= 0.5 && recentWater) add(3, 'verglas probable : l’eau tombée ces dernières heures a gelé', 'ice');
  else if (surface <= 1.5 && (wet || recentWater)) add(2, 'risque de givre ou de verglas', 'ice');
  else if (surface <= 0.5) add(1, 'gel : routes sèches, plaques possibles à l’ombre', 'ice');
  if (surface > 1.5 && surface <= 4 && frostBefore && (recentWater || spreadSmall)) add(1, 'plaques de verglas possibles à l’ombre (il a gelé cette nuit)', 'ice');
  if (T <= V10.minTempC) add(3, `sous la limite de la V10 (${V10.minTempC} °C)`, 'cold');
  else if (T <= -5) add(2, 'très froid : batterie nettement moins performante, risque de coupure', 'cold');
  else if (T <= 3) add(1, 'froid : autonomie réduite (charge-la au chaud, pneus à contrôler : ~2,8 bar)', 'cold');
  if (T >= 35) add(1, 'forte chaleur : surveille la température du moteur', 'heat');
  // neige
  if (h.snow > 0.1) add(3, 'neige qui tombe', 'snow');
  else if (h.snowDepth >= 0.01) add(3, 'neige au sol', 'snow');
  else if (h.snow > 0) add(2, 'flocons', 'snow');
  // pluie (la V10 est IP55 : la pluie ne l'abîme pas, mais l'adhérence et la visibilité baissent ; jamais de flaque profonde : pédales à 17 cm)
  if (h.code >= 95) add(3, 'orage', 'rain');
  else if (h.rain < 0.1 && rain24 >= 8) add(1, 'routes détrempées et flaques (forte pluie ces dernières 24 h)', 'rain');
  else if (h.rain >= 3) add(3, `forte pluie (${h.rain.toFixed(1)} mm/h) : flaques et freinage long`, 'rain');
  else if (h.rain >= 1) add(2, `pluie (${h.rain.toFixed(1)} mm/h) : adhérence réduite, évite les flaques`, 'rain');
  else if (h.rain >= 0.1) add(1, `faible pluie (${h.rain.toFixed(1)} mm/h) : route mouillée, freine plus tôt`, 'rain');
  // vent : la V10 (≈ 21 kg, 25 km/h) le supporte bien jusqu'à des rafales assez fortes ; seul un vent vraiment fort déporte la roue. Le vent de face use surtout la batterie.
  if (h.gust >= 80) add(3, `rafales à ${Math.round(h.gust)} km/h : trop dangereux`, 'wind');
  else if (h.gust >= 65) add(2, `rafales à ${Math.round(h.gust)} km/h : la roue est déportée`, 'wind');
  else if (h.gust >= 50) add(1, `vent fort, rafales à ${Math.round(h.gust)} km/h`, 'wind');
  else if (h.wind >= 45) add(1, `vent soutenu ${Math.round(h.wind)} km/h : consommation en hausse`, 'wind');
  // visibilité et nuit
  if (h.vis != null) {
    const d = `visibilité ${Math.round(h.vis / 10) * 10} m`;
    if (h.vis < 100) add(3, `brouillard très épais (${d})`, 'fog');
    else if (h.vis < 300) add(2, `brouillard épais (${d}) : allume tes feux`, 'fog');
    else if (h.vis < 600) add(1, `brouillard léger (${d})`, 'fog');
  }
  if (!h.day) add(1, damp || h.rain > 0 ? 'nuit, route mouillée : sois bien visible' : 'nuit : phares et catadioptres', 'night');
  // un seul message par type de risque (le plus grave) : plus de doublons
  const byKind = new Map();
  for (const r of out) if (!byKind.has(r.k) || byKind.get(r.k).level < r.level) byKind.set(r.k, r);
  const reasons = [...byKind.values()].sort((a, b) => b.level - a.level);
  let level = reasons.reduce((m, r) => Math.max(m, r.level), 0);
  // cumul : seulement si la pluie ou le gel s'en mêle, ou à partir de 3 risques moyens ; on nomme les risques
  const twos = reasons.filter((r) => r.level === 2);
  if (level === 2 && (twos.length >= 3 || (twos.length >= 2 && twos.some((r) => r.k === 'rain' || r.k === 'ice')))) {
    level = 3; reasons.unshift({ level: 3, text: `${twos.map((r) => KIND_LABEL[r.k] || r.k).join(' + ')} en même temps`, k: 'combo' });
  }
  return { level, reasons };
}

/** Évalue une fenêtre [début, fin] (« HH:MM », même jour) : pire heure, chiffres clés, raisons (les plus graves d'abord). */
export function assessWindow(hours, date, from, to) {
  const m0 = minutesOf(date, from), m1 = minutesOf(date, to);
  const idx = []; hours.forEach((h, i) => { const s = minutesOf(h.date, h.hm); if (s + 60 > m0 && s < m1) idx.push(i); });
  if (!idx.length) return null;
  const ev = idx.map((i) => ({ h: hours[i], a: assessHour(hours[i], hours.slice(Math.max(0, i - 24), i)) }));
  let level = 0; const seen = new Map();
  for (const { a } of ev) { level = Math.max(level, a.level); for (const r of a.reasons) if (!seen.has(r.k) || seen.get(r.k).level < r.level) seen.set(r.k, r); }
  const reasons = [...seen.values()].sort((a, b) => b.level - a.level).slice(0, 6);
  const hs = ev.map((e) => e.h), nums = (f) => hs.map(f).filter((x) => typeof x === 'number');
  return {
    date, from, to, level, color: COLORS[level], label: LABELS[level], reasons,
    temp: [Math.min(...nums((h) => h.temp)), Math.max(...nums((h) => h.temp))].map((x) => Math.round(x)),
    rain: Math.round(Math.max(0, ...nums((h) => h.rain)) * 10) / 10, gust: Math.round(Math.max(0, ...nums((h) => h.gust))),
    ice: hs.some((h) => (h.ground ?? h.temp) <= 1.5), dark: hs.some((h) => !h.day),
  };
}

/** Un trajet relie plusieurs lieux : on prend le pire des lieux, et on précise de quel lieu vient chaque raison quand ils ne sont pas d'accord. */
export function assessRoute(sets, date, from, to) {
  const ws = sets.map((s) => ({ name: s.name, w: assessWindow(s.hours, date, from, to) })).filter((x) => x.w);
  if (!ws.length) return null;
  if (ws.length === 1) return { ...ws[0].w, places: [{ name: ws[0].name, level: ws[0].w.level, temp: ws[0].w.temp, rain: ws[0].w.rain, gust: ws[0].w.gust }] };
  const top = ws.reduce((a, b) => (b.w.level > a.w.level ? b : a));
  const kinds = new Map(); // type de risque -> pire message + lieux concernés
  for (const { name, w } of ws) for (const r of w.reasons) {
    const e = kinds.get(r.k) || { worst: r, names: [] };
    if (r.level > e.worst.level) e.worst = r;
    e.names.push(name); kinds.set(r.k, e);
  }
  const merged = [...kinds.values()].map((e) => ({ level: e.worst.level, k: e.worst.k, text: e.names.length === ws.length ? e.worst.text : `${e.worst.text} (${e.names.join(', ')})` }));
  const tmp = ws.flatMap((x) => x.w.temp);
  return { ...top.w, reasons: merged.sort((a, b) => b.level - a.level).slice(0, 6),
    temp: [Math.min(...tmp), Math.max(...tmp)], rain: Math.max(...ws.map((x) => x.w.rain)), gust: Math.max(...ws.map((x) => x.w.gust)), ice: ws.some((x) => x.w.ice), dark: ws.some((x) => x.w.dark),
    places: ws.map((x) => ({ name: x.name, level: x.w.level, temp: x.w.temp, rain: x.w.rain, gust: x.w.gust })) };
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
/** Hors cours (congés, week-ends) : la journée est découpée en périodes, chacune évaluée séparément. */
const DAY_FROM = '06:00', DAY_TO = '22:00';
export const FREE_PERIODS = [['Matin', '06:00', '10:00'], ['Midi', '10:00', '14:00'], ['Après-midi', '14:00', '18:00'], ['Soirée', '18:00', '22:00']];
const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);
const hmPlus = (hm, h = 1) => toHM(toMin(hm) + h * 60);
const round1 = (x) => Math.round(x * 10) / 10;

/** Heures de la journée [6 h, 22 h[ : niveau par heure (le pire des lieux), température, pluie, rafales, jour/nuit. */
export function hourStrip(sets, date) {
  const m = new Map();
  for (const st of sets) st.hours.forEach((h, i) => {
    if (h.date !== date || h.hm < DAY_FROM || h.hm >= DAY_TO) return;
    const a = assessHour(h, st.hours.slice(Math.max(0, i - 24), i)), c = m.get(h.hm);
    const cur = { hm: h.hm, level: a.level, top: a.reasons.filter((r) => !/cumulés/.test(r.text)).sort((x, y) => y.level - x.level)[0]?.text || '', temps: [h.temp], feel: [h.feel], rain: h.rain, snow: h.snow, gust: h.gust, wind: h.wind, code: h.code, vis: h.vis, ground: h.ground, day: h.day, uv: h.uv, cloud: [h.cloud] };
    if (!c) m.set(h.hm, cur);
    else { c.level = Math.max(c.level, cur.level); if (cur.level >= c.level && cur.top) c.top = cur.top; c.temps.push(h.temp); c.feel.push(h.feel); c.cloud.push(h.cloud); c.rain = Math.max(c.rain, cur.rain); c.snow = Math.max(c.snow, cur.snow); c.gust = Math.max(c.gust, cur.gust); c.wind = Math.max(c.wind, cur.wind); c.code = Math.max(c.code, cur.code); if (cur.vis != null) c.vis = c.vis == null ? cur.vis : Math.min(c.vis, cur.vis); if (cur.ground != null) c.ground = c.ground == null ? cur.ground : Math.min(c.ground, cur.ground); }
  });
  const avg = (xs) => { const v = xs.filter((x) => typeof x === 'number'); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  return [...m.values()].sort((a, b) => (a.hm < b.hm ? -1 : 1)).map((x) => ({ hm: x.hm, level: x.level, top: x.top, temp: avg(x.temps) == null ? null : Math.round(avg(x.temps)), feel: avg(x.feel) == null ? null : Math.round(avg(x.feel)), rain: round1(x.rain), snow: round1(x.snow), gust: Math.round(x.gust), wind: Math.round(x.wind), code: x.code, vis: x.vis, ground: x.ground, day: x.day, uv: x.uv, cloud: avg(x.cloud) == null ? null : Math.round(avg(x.cloud)) }));
}
/** Plages d'heures consécutives où `pred` est vrai : [{ from, to, hours: [...] }] (`to` = fin de la dernière heure). */
function runs(hrs, pred) {
  const out = []; let cur = null;
  for (const h of hrs) {
    if (pred(h) && (!cur || cur.to === h.hm)) { if (!cur) { cur = { from: h.hm, to: hmPlus(h.hm), hours: [] }; out.push(cur); } cur.hours.push(h); cur.to = hmPlus(h.hm); }
    else if (pred(h)) { cur = { from: h.hm, to: hmPlus(h.hm), hours: [h] }; out.push(cur); }
    else cur = null;
  }
  return out;
}
/** Faits utiles d'une journée hors cours : soleil, températures, pluie (quand et combien), vent, UV, brouillard, gel, meilleur créneau. */
export function dayFacts(sets, date, strip = hourStrip(sets, date)) {
  const first = sets[0]?.daily?.[date];
  let sunrise = first?.sunrise || null, sunset = first?.sunset || null, approx = false;
  if (!sunrise || !sunset) { // déduit des heures de jour : à l'heure près
    const all = sets[0]?.hours.filter((h) => h.date === date) || [], d = all.filter((h) => h.day);
    if (d.length) { sunrise = d[0].hm; sunset = hmPlus(d.at(-1).hm); approx = true; }
  }
  const daylightMin = sunrise && sunset ? toMin(sunset) - toMin(sunrise) : null;
  const temps = strip.map((h) => h.temp).filter((x) => x != null), feels = strip.map((h) => h.feel).filter((x) => x != null);
  const at = (pred, key) => { let best = null; for (const h of strip) if (h[key] != null && (!best || pred(h[key], best[key]))) best = h; return best; };
  const tmax = at((a, b) => a > b, 'temp'), tmin = at((a, b) => a < b, 'temp'), gmax = at((a, b) => a > b, 'gust'), uvmax = at((a, b) => a > b, 'uv');
  const wet = (h) => h.rain >= 0.1 || h.snow > 0;
  const precip = runs(strip, wet).map((r) => {
    const snowy = r.hours.some((h) => h.snow > 0 || SNOW_CODES.has(h.code)), storm = r.hours.some((h) => h.code >= 95);
    const total = round1(r.hours.reduce((a, h) => a + (h.rain || 0), 0)), peak = round1(Math.max(...r.hours.map((h) => h.rain || 0)));
    return { from: r.from, to: r.to, kind: storm ? 'orage' : snowy ? 'neige' : 'pluie', total, peak, strong: peak >= 1 };
  });
  const fog = runs(strip, (h) => h.vis != null && h.vis < 1000).map((r) => ({ from: r.from, to: r.to, dense: r.hours.some((h) => h.vis < 200) }));
  const frost = runs(strip, (h) => (h.ground ?? h.temp) <= 0.5).map((r) => ({ from: r.from, to: r.to }));
  const windy = runs(strip, (h) => h.gust >= 42).map((r) => ({ from: r.from, to: r.to, max: Math.max(...r.hours.map((h) => h.gust)) }));
  // meilleur créneau : la plus longue plage (≥ 2 h) au plus bas niveau de la journée
  let best = null;
  if (strip.length) {
    const low = Math.min(...strip.map((h) => h.level)), rs = runs(strip, (h) => h.level === low).filter((r) => r.hours.length >= 2).sort((a, b) => b.hours.length - a.hours.length || (a.from < b.from ? -1 : 1));
    if (rs.length) best = { from: rs[0].from, to: rs[0].to, level: low, color: COLORS[low] };
  }
  const clouds = strip.filter((h) => h.day && h.cloud != null).map((h) => h.cloud), cloud = clouds.length ? Math.round(clouds.reduce((a, b) => a + b, 0) / clouds.length) : null;
  return {
    sunrise, sunset, sunApprox: approx, daylightMin,
    tmin: tmin && { v: tmin.temp, at: tmin.hm }, tmax: tmax && { v: tmax.temp, at: tmax.hm }, feel: feels.length ? [Math.min(...feels), Math.max(...feels)] : null,
    rainTotal: round1(strip.reduce((a, h) => a + (h.rain || 0), 0)), precip, fog, frost, windy, gust: gmax && { v: gmax.gust, at: gmax.hm },
    uv: uvmax && uvmax.uv >= 3 ? { v: Math.round(uvmax.uv * 10) / 10, at: uvmax.hm } : null, uvMax: uvmax?.uv != null ? Math.round(uvmax.uv * 10) / 10 : null,
    cloud, sky: cloud == null ? null : cloud < 25 ? 'dégagé' : cloud < 60 ? 'éclaircies' : cloud < 85 ? 'nuageux' : 'couvert', best,
  };
}
export function buildReport({ hours, sets, today, nowHM = '00:00', sched = {}, settings = DEFAULT_SETTINGS, extraDays = 0 }) {
  const trip = Math.max(5, Math.min(120, Number(settings.trip_min) || 30)), margin = 10;
  sets = sets || [{ name: '', hours }];
  const schoolPeriod = isSchoolDay(today); // jour de cours : les prochains jours de cours ; congé ou week-end : la journée dans son ensemble (plus d'autres jours à la demande)
  const days = []; const want = schoolPeriod ? Math.max(1, Math.min(9, Number(settings.days) || 5)) : 1 + Math.max(0, Math.min(8, extraDays));
  for (let i = 0; days.length < want && i < 10; i++) {
    const date = addDays(today, i);
    const school = isSchoolDay(date);
    if (schoolPeriod && !school) continue;
    const wk = settings.source === 'journal' ? null : (settings.week || DEFAULT_WEEK)[weekday(date)];
    const times = school ? (settings.source === 'journal' ? dayTimes(sched[date], settings) : wk ? { start: wk[0], end: wk[1], assumed: false } : null) : { start: DAY_FROM, end: DAY_TO, assumed: false, free: true };
    if (!times) { if (i === 0 || isSchoolDay(date)) days.push({ date, name: DAY_NAMES[weekday(date)], noClass: true }); continue; }
    const mk = (kind, a, b, label) => { const w = assessRoute(sets, date, a, b); return w ? { kind, ...w, ...(label ? { period: label } : {}) } : null; };
    const trips = times.free
      ? FREE_PERIODS.map(([label, a, b]) => mk('periode', a, b, label))
      : [mk('aller', toHM(toMin(times.start) - trip - margin), times.start), mk('retour', times.end, toHM(toMin(times.end) + trip + margin))];
    const list = trips.filter(Boolean);
    const strip = times.free ? hourStrip(sets, date) : null;
    days.push({ date, name: DAY_NAMES[weekday(date)], today: i === 0, start: times.free ? null : times.start, end: times.free ? null : times.end, assumed: !!times.assumed, free: !!times.free, trips: list, level: list.reduce((m, t) => Math.max(m, t.level), 0), ...(strip ? { hourly: strip, facts: dayFacts(sets, date, strip) } : {}) });
  }
  // couleur de l'icône : le prochain trajet pas encore terminé
  let next = null;
  for (const d of days) for (const t of d.trips || []) if (!next && (d.date > today || (d.date === today && t.to > nowHM))) next = t;
  next = next || (days.find((d) => d.trips?.length)?.trips.at(-1) ?? null);
  return { today, schoolPeriod, days, level: next ? next.level : null, color: next ? COLORS[next.level] : '⚪', next: next && { kind: next.kind, ...(next.period ? { period: next.period } : {}), date: next.date, from: next.from, to: next.to, level: next.level } };
}

// ---------- trajet personnalisé (A → B) et trajets épinglés ----------
const rad = (x) => (x * Math.PI) / 180;
export function distanceKm(a, b) { // à vol d'oiseau ×1,3 : ordre de grandeur de la route
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon), q = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(q)) * 1.3 * 10) / 10;
}
/** Durée estimée à ~20 km/h de moyenne (V10 : 25 km/h par défaut, moins en côte, au froid ou avec du trafic). */
export const estimateMinutes = (km) => Math.max(5, Math.round((km / 20) * 60));
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/, DATE = /^\d{4}-\d{2}-\d{2}$/;
export function cleanPin(v) {
  const from = normalizePlace(v?.from), to = normalizePlace(v?.to), date = String(v?.date || ''), time = String(v?.time || ''), dur = Math.round(Number(v?.dur));
  if (!from || !to || !DATE.test(date) || !TIME.test(time) || !Number.isFinite(dur)) return null;
  return { id: String(v?.id || '').replace(/[^\w-]/g, '').slice(0, 40) || uid(), from, to, date, time, dur: Math.max(5, Math.min(600, dur)) };
}
const endHM = (time, dur) => { const m = toMin(time) + dur; return m >= 1440 ? '23:59' : toHM(m); };
const pinEnd = (p) => minutesOf(p.date, p.time) + p.dur;
/** Un trajet épinglé n'existe que pour UNE date : il disparaît quand il est passé. */
export const pinExpired = (p, at = Date.now()) => { const { date, hm } = localParts(at); return pinEnd(p) < minutesOf(date, hm); };

/** Estimation d'un trajet A → B à une date et une heure précises (météo de A, de B et du milieu si le trajet est long). */
export async function routeReport({ from, to, date, time, dur }) {
  const A = normalizePlace(from), B = normalizePlace(to);
  if (!A || !B) throw Object.assign(new Error('Départ ou arrivée invalide'), { status: 400 });
  if (!DATE.test(String(date)) || !TIME.test(String(time))) throw Object.assign(new Error('Date ou heure invalide'), { status: 400 });
  const km = distanceKm(A, B), minutes = Math.max(5, Math.min(600, Math.round(Number(dur)) || estimateMinutes(km)));
  const pts = [A]; if (km > 8) pts.push({ name: 'milieu du trajet', lat: (A.lat + B.lat) / 2, lon: (A.lon + B.lon) / 2 }); if (!samePlace(A, B)) pts.push(B);
  const sets = await Promise.all(pts.map(async (pl) => ({ name: pl.name, hours: (await forecast(pl)).hours })));
  const w = assessRoute(sets, date, time, endHM(time, minutes));
  if (!w) throw Object.assign(new Error('Pas de prévision pour cette date (9 jours maximum, et pas dans le passé)'), { status: 400 });
  const extra = km > 60 ? [3, 'très long pour la V10 (autonomie ~70 km, moins par temps froid ou venteux)'] : km > 40 ? [1, 'long trajet : surveille la batterie (autonomie ~70 km, moins par temps froid)'] : null;
  if (extra) { w.reasons = [...w.reasons, { level: extra[0], text: extra[1] }].sort((a, b) => b.level - a.level).slice(0, 6); w.level = Math.max(w.level, extra[0]); w.color = COLORS[w.level]; w.label = LABELS[w.level]; }
  return { ...w, kind: 'perso', from: time, to: endHM(time, minutes), date, name: DAY_NAMES[weekday(date)], A, B, km, dur: minutes, estimated: !Number(dur) };
}

// ---------- page ----------
const getCfg = (pageId) => { const p = db.prepare('SELECT props FROM pages WHERE id=?').get(pageId); if (!p) return null; const pr = parse(p.props, {}) || {}; return pr.dw_pcms || pr.dw_monoroue || null; };
export function cleanSettings(v) {
  const seen = new Set(), places = (Array.isArray(v?.places) ? v.places : []).map(normalizePlace).filter((x) => x && !seen.has(x.name.toLowerCase()) && seen.add(x.name.toLowerCase())).slice(0, 40);
  const TM = /^([01]\d|2[0-3]):[0-5]\d$/, week = {};
  for (let d = 1; d <= 5; d++) { const r = v?.week?.[d]; week[d] = Array.isArray(r) && TM.test(r[0]) && TM.test(r[1]) && r[0] < r[1] ? [r[0], r[1]] : DEFAULT_WEEK[d]; }
  const pins = (Array.isArray(v?.pins) ? v.pins : []).map(cleanPin).filter(Boolean).slice(0, 20);
  const out = { pins, source: v?.source === 'journal' ? 'journal' : 'week', week, places: places.length ? places : PLACES, origin: normalizePlace(v?.origin) || SOUMAGNE, dest: normalizePlace(v?.dest) || HERVE, trip_min: Math.max(5, Math.min(120, Math.round(Number(v?.trip_min) || DEFAULT_SETTINGS.trip_min))), days: Math.max(1, Math.min(9, Math.round(Number(v?.days) || DEFAULT_SETTINGS.days))), periods: {}, notify_morning: v?.notify_morning !== false };
  for (let p = 1; p <= 10; p++) {
    const r = v?.periods?.[p], d = DEFAULT_PERIODS[p];
    out.periods[p] = Array.isArray(r) && /^([01]\d|2[0-3]):[0-5]\d$/.test(r[0]) && /^([01]\d|2[0-3]):[0-5]\d$/.test(r[1]) && r[0] < r[1] ? [r[0], r[1]] : d;
  }
  return out;
}
const setCfg = (pageId, cfg) => {
  const row = db.prepare('SELECT props FROM pages WHERE id=?').get(pageId); const props = parse(row?.props, {}) || {};
  props.dw_pcms = cfg; delete props.dw_monoroue; db.prepare('UPDATE pages SET props=?, updated_at=? WHERE id=?').run(JSON.stringify(props), now(), pageId);
};
const AUTO_TITLE = /^\s*(p\.?cm\.?s\.?|monoroue|🛴\s*monoroue)\s*(·.*)?$/i;
/** Le titre de la page indique le trajet par défaut (« P.CM.S. · Soumagne → Herve ») tant qu'il n'a pas été personnalisé. */
const syncTitle = (pageId, cfg) => {
  const p = db.prepare('SELECT title FROM pages WHERE id=?').get(pageId); const s = cleanSettings(cfg), t = `P.CM.S. · ${s.origin.name} → ${s.dest.name}`;
  if (p && p.title !== t && (!p.title || AUTO_TITLE.test(p.title) || /^(P\.?CM\.?S\.?|Monoroue) · .+ → .+$/i.test(p.title))) db.prepare('UPDATE pages SET title=?, updated_at=? WHERE id=?').run(t, now(), pageId);
};
/** Retire les trajets épinglés dont la date est dépassée. */
const prunePins = (pageId) => { const cfg = getCfg(pageId); if (!cfg?.pins?.length) return; const keep = cfg.pins.filter((p) => !pinExpired(p)); if (keep.length !== cfg.pins.length) setCfg(pageId, { ...cfg, pins: keep }); };
const setIcon = (pageId, icon) => { if (db.prepare('SELECT icon FROM pages WHERE id=?').get(pageId)?.icon !== icon) db.prepare('UPDATE pages SET icon=?, updated_at=? WHERE id=?').run(icon, now(), pageId); };

const schedCache = new Map(); // pageId → { at, sched }
async function schedule(user, today, dates) {
  const have = schedCache.get(user.id);
  if (have && Date.now() - have.at < 30 * 60_000 && dates.every((d) => d in have.sched)) return have.sched;
  const days = await pdmDays(user, dates, today); const sched = { ...(have?.sched || {}) };
  if (days) for (const d of days) if (d.date) sched[d.date] = d.courses?.length ? d.courses : null; // pas de page de journal : horaire habituel, signalé « supposé »
  schedCache.set(user.id, { at: Date.now(), sched }); return sched;
}

export async function reportFor(user, cfg, { extraDays = 0, at = Date.now(), dest = null } = {}) {
  const { date: today, hm } = localParts(at), settings = cleanSettings(cfg), to = normalizePlace(dest) || settings.dest;
  const places = samePlace(settings.origin, to) ? [settings.origin] : [settings.origin, to];
  const sets = await Promise.all(places.map(async (pl) => { const f = await forecast(pl); return { name: pl.name, hours: f.hours, daily: f.daily }; }));
  const need = []; for (let i = 0; i < 10; i++) { const d = addDays(today, i); if (isSchoolDay(d)) need.push(d); }
  const sched = user && settings.source === 'journal' ? await schedule(user, today, need.slice(0, 10)).catch(() => ({})) : (schedCache.get('')?.sched || {});
  return { ...buildReport({ sets, today, nowHM: hm, sched, settings, extraDays }), settings, dest: to, isDefaultDest: samePlace(to, settings.dest), updated: at, place: to.name, route: `${settings.origin.name} → ${to.name}`, defaultRoute: `${settings.origin.name} → ${settings.dest.name}`, wheel: V10 };
}

// Mise à jour de l'icône toutes les 30 min (la page n'a pas besoin d'être ouverte)
const iconJob = async ({ page_id, user_id }) => {
  const cfg = getCfg(page_id); if (!cfg?.enabled) return; prunePins(page_id);
  const u = user_id ? db.prepare('SELECT id,role FROM users WHERE id=?').get(user_id) : null;
  const r = await reportFor(u, cfg); setIcon(page_id, r.color);
};
registerJob('pcms.icon', iconJob); registerJob('monoroue.icon', iconJob); // l'ancien nom reste accepté pour les tâches déjà en attente
export function startPcmsSweep() {
  const sweep = () => {
    for (const p of db.prepare("SELECT id,owner_id,props FROM pages WHERE (props LIKE '%dw_pcms%' OR props LIKE '%dw_monoroue%') AND archived=0").all())
      if ((parse(p.props, {})?.dw_pcms || parse(p.props, {})?.dw_monoroue)?.enabled) enqueueJob('pcms.icon', { page_id: p.id, user_id: p.owner_id }, { maxAttempts: 2, dedupeKey: `pcms:${p.id}` });
    setTimeout(() => runDueJobs().catch(() => {}), 50).unref();
  };
  setTimeout(sweep, 90_000).unref(); return setInterval(sweep, 30 * 60_000).unref();
}

// ---------- notification du matin (7 h, jours de cours) ----------
export const MORNING_AT = '07:00', MORNING_UNTIL = '08:00'; // au-delà, l'aller est déjà parti : inutile
const short = (t) => `${t.kind === 'aller' ? 'Aller' : t.kind === 'retour' ? 'Retour' : t.period || 'Trajet'} ${t.from}–${t.to} ${COLORS[t.level]}`;
/** Texte de la notification pour la journée `day` d'un rapport (null s'il n'y a rien à annoncer). */
export function morningMessage(report, route = '') {
  const day = report?.days?.find((d) => d.today && d.trips?.length); if (!day) return null;
  const worst = day.trips.reduce((a, b) => (b.level > a.level ? b : a));
  const lines = day.trips.map((t) => {
    const bits = [`${t.temp[0] === t.temp[1] ? t.temp[0] : `${t.temp[0]} à ${t.temp[1]}`} °C`];
    if (t.rain >= 0.1) bits.push(`pluie ${t.rain} mm/h`); if (t.gust >= 42) bits.push(`rafales ${t.gust} km/h`); if (t.ice) bits.push('gel possible');
    return `${short(t)} · ${bits.join(', ')}`;
  });
  const top = worst.reasons?.find((r) => !/cumulés/.test(r.text)) || worst.reasons?.[0], why = worst.level > 0 && top ? ` — ${top.text}` : '';
  return { title: `🛴 ${COLORS[worst.level]} ${LABELS[worst.level]}${route ? ` · ${route}` : ''}`, body: `${lines.join('\n')}${why}`.slice(0, 290), level: worst.level };
}
const morningKey = (pageId) => `pcms_morning_${pageId}`;
/** Envoie la notification du matin pour chaque page P.CM.S. activée (une fois par jour de cours, entre 7 h et 8 h ; retente tant que la météo n'a pas pu être lue). */
export async function morningSweep({ at = Date.now(), force = false } = {}) {
  const { date, hm } = localParts(at), out = [];
  if (!force && (!isSchoolDay(date) || hm < MORNING_AT || hm >= MORNING_UNTIL)) return out;
  for (const p of db.prepare("SELECT id,owner_id,props FROM pages WHERE (props LIKE '%dw_pcms%') AND archived=0").all()) {
    const cfg = parse(p.props, {})?.dw_pcms; if (!cfg?.enabled || cfg.notify_morning === false) continue;
    if (!force && getSetting(morningKey(p.id), '') === date) continue;
    try {
      const u = db.prepare('SELECT id,role FROM users WHERE id=?').get(p.owner_id); if (!u) continue;
      const r = await reportFor(u, cfg, { at }), msg = morningMessage(r, `${r.settings.origin.name} → ${r.settings.dest.name}`);
      if (!force) setSetting(morningKey(p.id), date); // même sans cours ce jour-là : on ne réessaie pas
      if (!force && msg) setSetting(`fun_mono_${date}`, String(msg.level)); // mémorisé pour le récap du vendredi et les infos fun
      if (!msg) { out.push({ page: p.id, sent: 0, none: true }); continue; }
      const res = await notifyUsers([u.id], { ...msg, tag: 'pcms-matin', url: `/#/page/${p.id}` }, { ttl: 3600, urgency: 'high' });
      out.push({ page: p.id, level: msg.level, ...res, title: msg.title, body: msg.body });
    } catch (e) { out.push({ page: p.id, error: e.message }); } // météo injoignable : retentera au prochain passage
  }
  return out;
}
export function startMorningSweep() { const t = setInterval(() => morningSweep().catch(() => {}), 5 * 60_000); t.unref(); setTimeout(() => morningSweep().catch(() => {}), 60_000).unref(); return t; }

export const pcmsRouter = express.Router();
const own = (req, res) => {
  const p = db.prepare('SELECT id,kind FROM pages WHERE id=?').get(req.params.id);
  if (!p || p.kind === 'database') { res.status(404).json({ error: 'Page introuvable' }); return null; }
  if (!can(accessFor(req.user, p.id), 'edit')) { res.status(403).json({ error: 'Droits insuffisants' }); return null; }
  return p;
};
/** Transforme la page en tableau P.CM.S. (commande « /p.cm.s »). */
pcmsRouter.post('/:id/enable', requireAuth, async (req, res, next) => {
  try {
    const p = own(req, res); if (!p) return;
    const cfg = { enabled: true, ...cleanSettings(getCfg(p.id) || DEFAULT_SETTINGS) };
    setCfg(p.id, cfg); syncTitle(p.id, cfg);
    const r = await reportFor(req.user, cfg).catch(() => null); setIcon(p.id, r?.color || '⚪');
    res.json({ ok: true, report: r });
  } catch (e) { next(e); }
});
/** Estimation d'un trajet personnalisé (rien n'est enregistré). */
/** Envoie tout de suite la notification du matin (essai), sur les appareils du propriétaire de la page. */
pcmsRouter.post('/:id/morning-test', requireAuth, async (req, res, next) => {
  try {
    const p = own(req, res); if (!p) return; const cfg = getCfg(p.id); if (!cfg?.enabled) return res.status(400).json({ error: 'Page P.CM.S. non activée' });
    const r = await reportFor(req.user, cfg, {}), msg = morningMessage(r, `${r.settings.origin.name} → ${r.settings.dest.name}`) || { title: '🛴 Pas de trajet aujourd’hui', body: 'Aucun cours prévu : rien à annoncer.', level: 0 };
    const sent = await notifyUsers([req.user.id], { ...msg, tag: 'pcms-matin', url: `/#/page/${p.id}` }, { ttl: 600 });
    res.json({ ok: true, ...sent, title: msg.title, body: msg.body });
  } catch (e) { next(e); }
});
pcmsRouter.post('/:id/route', requireAuth, async (req, res, next) => { try { if (!own(req, res)) return; res.json(await routeReport(req.body || {})); } catch (e) { next(e); } });
/** Épingle UN trajet précis (date et heure) ; il est supprimé tout seul une fois passé. */
pcmsRouter.post('/:id/pins', requireAuth, (req, res) => {
  const p = own(req, res); if (!p) return; const cfg = getCfg(p.id); if (!cfg?.enabled) return res.status(409).json({ error: 'Page non activée' });
  const pin = cleanPin({ ...req.body, id: uid() }); if (!pin) return res.status(400).json({ error: 'Trajet invalide' });
  if (pinExpired(pin)) return res.status(400).json({ error: 'Ce trajet est déjà passé' });
  const pins = cleanSettings(cfg).pins; if (pins.length >= 20) return res.status(400).json({ error: '20 trajets épinglés au maximum' });
  setCfg(p.id, { ...cfg, pins: [...pins, pin] }); res.json({ ok: true, id: pin.id });
});
pcmsRouter.delete('/:id/pins/:pid', requireAuth, (req, res) => {
  const p = own(req, res); if (!p) return; const cfg = getCfg(p.id); if (cfg) setCfg(p.id, { ...cfg, pins: cleanSettings(cfg).pins.filter((x) => x.id !== req.params.pid) }); res.json({ ok: true });
});
pcmsRouter.post('/:id/disable', requireAuth, (req, res) => {
  const p = own(req, res); if (!p) return; const cfg = getCfg(p.id); if (cfg) setCfg(p.id, { ...cfg, enabled: false }); res.json({ ok: true });
});
/** Recherche d'un lieu par son nom (Belgique d'abord). */
pcmsRouter.get('/geocode', requireAuth, async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 60); if (q.length < 2) return res.json({ results: [] });
    const r = await fetcher(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=fr&format=json`).catch(() => { throw Object.assign(new Error('Recherche de lieu indisponible'), { status: 502 }); });
    if (!r.ok) throw Object.assign(new Error('Recherche de lieu indisponible'), { status: 502 });
    const j = await r.json(); const out = (j.results || []).map((x) => ({ ...normalizePlace({ name: x.name, lat: x.latitude, lon: x.longitude }), detail: [x.admin2 || x.admin1, x.country].filter(Boolean).join(', ') })).filter((x) => x.name);
    res.json({ results: out.sort((a, b) => (/Belgi/.test(b.detail) ? 1 : 0) - (/Belgi/.test(a.detail) ? 1 : 0)) });
  } catch (e) { next(e); }
});
pcmsRouter.get('/places', requireAuth, (req, res) => res.json({ places: PLACES }));
pcmsRouter.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const p = own(req, res); if (!p) return; const cfg = getCfg(p.id);
    if (!cfg?.enabled) return res.json({ enabled: false });
    prunePins(p.id);
    if (parse(db.prepare('SELECT props FROM pages WHERE id=?').get(p.id)?.props, {})?.dw_monoroue) { setCfg(p.id, cfg); syncTitle(p.id, cfg); } // page créée sous l'ancien nom : migration au passage
    const dest = req.query.dlat ? { name: req.query.dname, lat: req.query.dlat, lon: req.query.dlon } : null; // destination choisie pour cette visite seulement
    const r = await reportFor(req.user, cfg, { extraDays: Math.max(0, Math.min(8, Number(req.query.extra) || 0)), dest });
    if (r.isDefaultDest) setIcon(p.id, r.color); // l'icône reste celle du trajet par défaut
    const pins = []; for (const pin of cleanSettings(getCfg(p.id)).pins) pins.push({ id: pin.id, ...(await routeReport(pin).catch((e) => ({ error: e.message, A: pin.from, B: pin.to, date: pin.date, from: pin.time }))), pinId: pin.id });
    res.json({ enabled: true, ...r, pins });
  } catch (e) { next(e); }
});
pcmsRouter.put('/:id/settings', requireAuth, (req, res) => {
  const p = own(req, res); if (!p) return; const cfg = getCfg(p.id) || { enabled: true };
  const body = { ...req.body }; delete body.pins; // les trajets épinglés se gèrent par leurs propres routes
  const next = { ...cfg, ...cleanSettings({ ...cfg, ...body }) }; setCfg(p.id, next); syncTitle(p.id, next); res.json({ ok: true });
});
