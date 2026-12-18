import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-test-mono-'));
const M = await import('../server/pcms.js');

const mkDay = (date, f = () => ({})) => {
  const o = { time: [], temperature_2m: [], dew_point_2m: [], precipitation: [], snowfall: [], snow_depth: [], weather_code: [], visibility: [], wind_speed_10m: [], wind_gusts_10m: [], soil_temperature_0cm: [], is_day: [] };
  for (let h = 0; h < 24; h++) {
    const v = { temperature_2m: 8, dew_point_2m: 3, precipitation: 0, snowfall: 0, snow_depth: 0, weather_code: 1, visibility: 20000, wind_speed_10m: 10, wind_gusts_10m: 18, soil_temperature_0cm: 8, is_day: h >= 8 && h < 17 ? 1 : 0, ...f(h) };
    o.time.push(`${date}T${String(h).padStart(2, '0')}:00`); for (const k in v) o[k].push(v[k]);
  }
  return o;
};
const merge = (...ds) => ({ hourly: ds.reduce((a, d) => { for (const k in d) a[k] = (a[k] || []).concat(d[k]); return a; }, {}) });

test('calendrier : week-ends et congés FWB ne sont pas des jours de cours', () => {
  assert.equal(M.isSchoolDay('2026-12-18'), true);
  assert.equal(M.isSchoolDay('2026-12-19'), false);
  assert.equal(M.isSchoolDay('2026-12-22'), false);
  assert.equal(M.isSchoolDay('2027-01-04'), true);
  assert.equal(M.isSchoolDay('2027-05-06'), false); assert.equal(M.isSchoolDay('2027-05-10'), true); // Pâques : 26/04 → 09/05
});

test('évaluation : sec = vert, verglas = rouge, vent et pluie montent le niveau', () => {
  const ok = { temp: 10, dew: 4, rain: 0, snow: 0, snowDepth: 0, code: 1, vis: 20000, wind: 8, gust: 15, ground: 10, day: true };
  assert.equal(M.assessHour(ok).level, 0);
  assert.equal(M.assessHour({ ...ok, temp: 0, ground: -0.5, rain: 0.3, code: 61 }).level, 3);
  assert.equal(M.assessHour({ ...ok, code: 66 }).level, 3);
  assert.equal(M.assessHour({ ...ok, rain: 1.5 }).level, 2);
  assert.equal(M.assessHour({ ...ok, rain: 0.2 }).level, 1);
  assert.equal(M.assessHour({ ...ok, gust: 36 }).level, 0, 'rafales à 36 km/h : rien à signaler');
  assert.equal(M.assessHour({ ...ok, gust: 45 }).level, 1); assert.equal(M.assessHour({ ...ok, gust: 60 }).level, 2); assert.equal(M.assessHour({ ...ok, gust: 75 }).level, 3);
  assert.equal(M.assessHour({ ...ok, wind: 42, gust: 50 }).level, 1, 'vent soutenu : jamais plus que « prudence »');
  assert.equal(M.assessHour({ ...ok, vis: 300 }).level, 2);
  assert.equal(M.assessHour({ ...ok, temp: -12, ground: -12 }).level, 3);
  assert.equal(M.assessHour({ ...ok, rain: 1.5, gust: 58 }).level, 3, 'deux risques « orange » = rouge');
  // la veille : pluie dans les 12 h puis gel = verglas ; routes détrempées après une grosse pluie
  const rainy = Array.from({ length: 6 }, () => ({ rain: 1, snow: 0, ground: 3, temp: 3 })), dryFrost = { ...ok, temp: -1, ground: -1, dew: -3 };
  assert.equal(M.assessHour(dryFrost, [{ rain: 0, snow: 0 }]).level, 1, 'gel sec sans eau récente : prudence seulement');
  assert.equal(M.assessHour(dryFrost, rainy.concat(Array.from({ length: 6 }, () => ({ rain: 0, snow: 0 })))).level, 3, 'eau de la veille gelée : rouge');
  assert.ok(M.assessHour({ ...ok, temp: 2, ground: 2.5, dew: 1.5 }, [{ rain: 0, snow: 0, ground: -1, temp: -1 }]).reasons.some((r) => /plaques/.test(r.text)));
  assert.ok(M.assessHour(ok, Array.from({ length: 24 }, () => ({ rain: 0.5, snow: 0 }))).reasons.some((r) => /détrempées/.test(r.text)));
  assert.equal(M.assessHour({ ...ok, day: false }).level, 1);
});

test('rapport : horaire du journal, aller/retour, verglas le matin, icône = prochain trajet', () => {
  const hours = M.parseHourly(merge(mkDay('2026-12-17'), mkDay('2026-12-18', (h) => (h >= 7 && h <= 9 ? { temperature_2m: -1, soil_temperature_0cm: -1.5, precipitation: 0.3, weather_code: 61 } : {})), mkDay('2026-12-19'), mkDay('2026-12-20'), mkDay('2026-12-21')));
  const sched = { '2026-12-17': [{ key: 'MATH', periods: [2, 3] }], '2026-12-18': [{ key: 'FR', periods: [1, 2, 3, 4, 5, 6, 7] }] };
  const r = M.buildReport({ hours, today: '2026-12-17', nowHM: '12:00', sched, settings: { ...M.DEFAULT_SETTINGS, source: 'journal' } });
  assert.equal(r.schoolPeriod, true);
  const d17 = r.days[0], d18 = r.days[1];
  assert.equal(d17.start, '09:10'); assert.equal(d17.end, '11:05');
  assert.deepEqual(d17.trips.map((t) => t.kind), ['aller', 'retour']);
  assert.equal(d18.trips[0].level, 3); assert.equal(d18.trips[0].color, '🔴');
  assert.equal(d18.trips[1].level, 0);
  assert.equal(r.next.date, '2026-12-18', 'les trajets du 17 sont passés ; le prochain est l’aller du 18');
  assert.equal(r.color, '🔴');
  assert.equal(r.days.length >= 2 && r.days.every((d) => M.isSchoolDay(d.date)), true);
});

test('horaire fixe de la semaine : 8h25 chaque jour, fin selon le jour (lun 14h40, mar 15h40, mer 11h40, jeu/ven 16h25)', () => {
  const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
  const hours = M.parseHourly(merge(...days.map((d) => mkDay(d))));
  const r = M.buildReport({ hours, today: '2026-12-14', nowHM: '00:00', settings: { ...M.DEFAULT_SETTINGS, days: 5 } });
  assert.deepEqual(r.days.map((d) => [d.name, d.start, d.end, d.assumed]), [['lundi', '08:25', '14:40', false], ['mardi', '08:25', '15:40', false], ['mercredi', '08:25', '11:40', false], ['jeudi', '08:25', '16:25', false], ['vendredi', '08:25', '16:25', false]]);
  assert.equal(r.days[0].trips[0].from, '07:45'); assert.equal(r.days[2].trips[1].to, '12:20');
  assert.equal(M.cleanSettings({ source: 'x', week: { 1: ['9h', '10'] } }).week[1].join(), M.DEFAULT_WEEK[1].join());
});

test('hors période de cours : seulement le jour même, puis « voir plus »', () => {
  const hours = M.parseHourly(merge(...['21', '22', '23', '24', '25'].map((d) => mkDay(`2026-12-${d}`))));
  const r = M.buildReport({ hours, today: '2026-12-22', nowHM: '10:00' });
  assert.equal(r.schoolPeriod, false); assert.equal(r.days.length, 1); assert.equal(r.days[0].free, true); assert.equal(r.days[0].trips[0].kind, 'journee'); assert.equal(r.days[0].trips[0].from, '06:00');
  const we = M.buildReport({ hours: M.parseHourly(merge(...['19', '20', '21'].map((d) => mkDay(`2026-12-${d}`)))), today: '2026-12-19', nowHM: '10:00' });
  assert.equal(we.schoolPeriod, false); assert.equal(we.days.length, 1, 'week-end : seulement la journée'); assert.equal(we.days[0].trips[0].kind, 'journee');
  assert.equal(M.buildReport({ hours, today: '2026-12-22', nowHM: '10:00', extraDays: 2 }).days.length, 3);
});

test('horaire absent du journal : horaire habituel signalé « supposé »', () => {
  const hours = M.parseHourly(merge(mkDay('2026-12-18')));
  const r = M.buildReport({ hours, today: '2026-12-18', nowHM: '06:00', sched: {}, settings: { ...M.DEFAULT_SETTINGS, source: 'journal' } });
  assert.equal(r.days[0].assumed, true); assert.equal(r.days[0].start, '08:20');
});

test('trajet entre deux lieux : le pire des deux compte, la raison est attribuée au lieu', () => {
  const dry = M.parseHourly(merge(mkDay('2026-12-18'))), ice = M.parseHourly(merge(mkDay('2026-12-18', () => ({ temperature_2m: -1, soil_temperature_0cm: -1.5, precipitation: 0.3, weather_code: 61 }))));
  const w = M.assessRoute([{ name: 'Soumagne', hours: dry }, { name: 'Herve', hours: ice }], '2026-12-18', '09:00', '10:00');
  assert.equal(w.level, 3); assert.ok(w.reasons.some((r) => /\(Herve\)/.test(r.text))); assert.deepEqual(w.places.map((x) => x.level).sort(), [0, 3]);
});

test('trajet personnalisé : distance, durée estimée, péremption d’un trajet épinglé', () => {
  const km = M.distanceKm(M.SOUMAGNE, M.HERVE); assert.ok(km > 3 && km < 6, `km ${km}`);
  assert.equal(M.estimateMinutes(20), 60); assert.equal(M.estimateMinutes(0.2), 5);
  const pin = M.cleanPin({ from: M.SOUMAGNE, to: M.HERVE, date: '2026-12-18', time: '08:00', dur: 20 });
  assert.equal(M.pinExpired(pin, Date.parse('2026-12-18T08:10:00+01:00')), false);
  assert.equal(M.pinExpired(pin, Date.parse('2026-12-18T08:21:00+01:00')), true);
  assert.equal(M.cleanPin({ from: M.SOUMAGNE, to: M.HERVE, date: 'demain', time: '08:00', dur: 20 }), null);
});

test('réglages : valeurs invalides ramenées aux valeurs par défaut', () => {
  const s = M.cleanSettings({ trip_min: 999, days: 0, periods: { 1: ['9h', '10'], 2: ['09:30', '10:20'] } });
  assert.equal(s.trip_min, 120); assert.equal(s.days, 5); assert.deepEqual(s.periods[1], M.DEFAULT_PERIODS[1]); assert.deepEqual(s.periods[2], ['09:30', '10:20']);
});

let server, base, cookie = '', DB;
async function api(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'x-dw': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
}
before(async () => {
  const { app } = await import('../server/index.js'); DB = await import('../server/db.js');
  server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server?.close(); setTimeout(() => process.exit(0), 100).unref(); });

test('API : /pcms transforme la page, l’icône reçoit la couleur, la météo est mise en cache', async () => {
  const days = []; const d0 = new Date(); for (let i = -1; i < 11; i++) days.push(mkDay(new Date(d0.getTime() + i * 86400000).toISOString().slice(0, 10)));
  let calls = 0, lastUrl = ''; M.setFetcher(async (u) => { calls++; lastUrl = u; return new Response(JSON.stringify(merge(...days)), { status: 200 }); });
  await api('POST', '/api/auth/register', { email: 'm@x.fr', password: 'motdepasse1', name: 'M' });
  const p = (await api('POST', '/api/pages', { title: 'P.CM.S.' })).body;
  const on = await api('POST', `/api/pcms/${p.id}/enable`);
  assert.equal(on.status, 200);
  const row = DB.db.prepare('SELECT icon, props FROM pages WHERE id=?').get(p.id);
  assert.ok(['🟢', '🟡', '🟠', '🔴', '⚪'].includes(row.icon), `icône ${row.icon}`);
  assert.equal(JSON.parse(row.props).dw_pcms.enabled, true);
  const g = await api('GET', `/api/pcms/${p.id}`);
  assert.equal(g.body.enabled, true); assert.ok(g.body.days.length >= 1); assert.equal(calls, 2, 'Soumagne + Herve : une requête par lieu'); assert.match(lastUrl, /past_days=1/, 'la météo de la veille est demandée'); await api('GET', `/api/pcms/${p.id}`); assert.equal(calls, 2, 'puis cache');
  assert.equal(g.body.route, 'Soumagne → Herve'); assert.equal(g.body.isDefaultDest, true);
  assert.equal(DB.db.prepare('SELECT title FROM pages WHERE id=?').get(p.id).title, 'P.CM.S. · Soumagne → Herve');
  assert.equal((await api('PUT', `/api/pcms/${p.id}/settings`, { trip_min: 45 })).status, 200);
  assert.equal((await api('GET', `/api/pcms/${p.id}`)).body.settings.trip_min, 45);
  // trajet personnalisé A → B + épingle d'UNE date précise, supprimée une fois passée
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10), pl = { name: 'Aubel', lat: 50.7, lon: 5.85 };
  const est = await api('POST', `/api/pcms/${p.id}/route`, { from: M.SOUMAGNE, to: pl, date: tomorrow, time: '09:00' });
  assert.equal(est.status, 200); assert.equal(est.body.kind, 'perso'); assert.ok(est.body.km > 0 && est.body.dur >= 5 && est.body.estimated); assert.ok(est.body.places.length >= 2);
  assert.equal((await api('POST', `/api/pcms/${p.id}/route`, { from: M.SOUMAGNE, to: pl, date: '2020-01-01', time: '09:00' })).status, 400, 'passé : pas de prévision');
  assert.equal((await api('POST', `/api/pcms/${p.id}/pins`, { from: M.SOUMAGNE, to: pl, date: '2020-01-01', time: '09:00', dur: 30 })).status, 400, 'trajet déjà passé refusé');
  const pinned = await api('POST', `/api/pcms/${p.id}/pins`, { from: M.SOUMAGNE, to: pl, date: tomorrow, time: '09:00', dur: 30 }); assert.equal(pinned.status, 200);
  let g2 = (await api('GET', `/api/pcms/${p.id}`)).body; assert.equal(g2.pins.length, 1); assert.equal(g2.pins[0].pinId, pinned.body.id); assert.ok(g2.pins[0].color);
  await api('PUT', `/api/pcms/${p.id}/settings`, { trip_min: 40, pins: [] }); assert.equal((await api('GET', `/api/pcms/${p.id}`)).body.pins.length, 1, 'les réglages ne touchent pas aux épingles');
  await api('PUT', `/api/pcms/${p.id}/settings`, { trip_min: 45 });
  // péremption : on recule la date de l'épingle dans la base, elle disparaît à la lecture suivante
  const cfgRow = JSON.parse(DB.db.prepare('SELECT props FROM pages WHERE id=?').get(p.id).props); cfgRow.dw_pcms.pins[0].date = '2020-01-01';
  DB.db.prepare('UPDATE pages SET props=? WHERE id=?').run(JSON.stringify(cfgRow), p.id);
  assert.equal((await api('GET', `/api/pcms/${p.id}`)).body.pins.length, 0, 'épingle passée : supprimée automatiquement');
  const pinned2 = await api('POST', `/api/pcms/${p.id}/pins`, { from: M.SOUMAGNE, to: pl, date: tomorrow, time: '10:00', dur: 30 });
  assert.equal((await api('DELETE', `/api/pcms/${p.id}/pins/${pinned2.body.id}`)).status, 200); assert.equal((await api('GET', `/api/pcms/${p.id}`)).body.pins.length, 0);
  // destination changée pour une visite : l'icône et le défaut ne bougent pas
  const icon0 = DB.db.prepare('SELECT icon FROM pages WHERE id=?').get(p.id).icon;
  const o = (await api('GET', `/api/pcms/${p.id}?dname=Li%C3%A8ge&dlat=50.6326&dlon=5.5797`)).body;
  assert.equal(o.route, 'Soumagne → Liège'); assert.equal(o.isDefaultDest, false); assert.equal(o.defaultRoute, 'Soumagne → Herve'); assert.equal(o.days[0].trips[0].places.length, 2);
  assert.equal(DB.db.prepare('SELECT icon FROM pages WHERE id=?').get(p.id).icon, icon0);
  assert.equal((await api('GET', `/api/pcms/${p.id}`)).body.route, 'Soumagne → Herve', 'à la réouverture : le trajet par défaut');
  // nouveau défaut : le titre suit
  await api('PUT', `/api/pcms/${p.id}/settings`, { dest: { name: 'Verviers', lat: 50.5896, lon: 5.8636 } });
  assert.equal(DB.db.prepare('SELECT title FROM pages WHERE id=?').get(p.id).title, 'P.CM.S. · Soumagne → Verviers');
  // liste des lieux du menu : ajout, doublon ignoré, retrait
  const base = (await api('GET', `/api/pcms/${p.id}`)).body.settings.places; assert.ok(base.some((x) => x.name === 'Liège'));
  await api('PUT', `/api/pcms/${p.id}/settings`, { places: [...base, { name: 'Aubel', lat: 50.7, lon: 5.85 }, { name: 'aubel', lat: 50.7, lon: 5.85 }, { name: 'Faux', lat: 'x', lon: 1 }] });
  const after2 = (await api('GET', `/api/pcms/${p.id}`)).body.settings.places; assert.equal(after2.length, base.length + 1); assert.equal(after2.at(-1).name, 'Aubel');
  await api('PUT', `/api/pcms/${p.id}/settings`, { places: after2.filter((x) => x.name !== 'Liège') });
  assert.ok(!(await api('GET', `/api/pcms/${p.id}`)).body.settings.places.some((x) => x.name === 'Liège'));
  // recherche d'un lieu (géocodage simulé)
  M.setFetcher(async (u) => new Response(JSON.stringify({ results: [{ name: 'Aubel', latitude: 50.7, longitude: 5.85, admin2: 'Liège', country: 'Belgique' }] }), { status: 200 }));
  assert.deepEqual((await api('GET', '/api/pcms/geocode?q=Aubel')).body.results[0].name, 'Aubel');
  // page créée sous l'ancien nom (clé dw_monoroue, titre « Monoroue ») : migrée au passage
  const old = (await api('POST', '/api/pages', { title: 'Monoroue' })).body; DB.db.prepare('UPDATE pages SET props=? WHERE id=?').run(JSON.stringify({ dw_monoroue: { enabled: true } }), old.id);
  await api('GET', `/api/pcms/${old.id}`); const mrow = DB.db.prepare('SELECT title, props FROM pages WHERE id=?').get(old.id);
  assert.equal(mrow.title, 'P.CM.S. · Soumagne → Herve'); assert.equal(JSON.parse(mrow.props).dw_pcms.enabled, true); assert.equal(JSON.parse(mrow.props).dw_monoroue, undefined);
  await api('POST', `/api/pcms/${p.id}/disable`);
  assert.equal((await api('GET', `/api/pcms/${p.id}`)).body.enabled, false);
  const db = (await api('POST', '/api/pages', { title: 'Base', kind: 'database' })).body;
  assert.equal((await api('POST', `/api/pcms/${db.id}/enable`)).status, 404);
});
