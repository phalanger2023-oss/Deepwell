import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.PUSH_QUIET = '0'; // les tests ne dépendent pas de l'heure réelle
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-test-fun-'));
const F = await import('../server/funstats.js');
const P = await import('../server/push.js');
let DB;
before(async () => { DB = await import('../server/db.js'); });
after(() => setTimeout(() => process.exit(0), 100).unref());

const flat = (v, n = 28) => Array(n).fill(v);
const base = { time: flat(40), pages: flat(1), abs: flat(3) };
const today = { time: 40, pages: 1, abs: 3 };

test('infos notables : rien quand c’est normal, une phrase quand l’écart vaut la peine', () => {
  assert.equal(F.pickNotable({ today, base }), null);
  const t = F.pickNotable({ today: { ...today, time: 130 }, base: { ...base, time: [...flat(40, 20), ...flat(50, 8)] } }); assert.match(t.title, /Grosse journée/); assert.match(t.body, /2 h 10/);
  assert.equal(F.pickNotable({ today: { ...today, time: 60 }, base }), null, '60 min : pas assez au-dessus de l’habitude');
  assert.equal(F.pickNotable({ today: { ...today, time: 130 }, base: { ...base, time: flat(0, 5).concat(flat(40, 3), flat(0, 20)) } }), null, 'trop peu d’historique pour juger');
  assert.match(F.pickNotable({ today: { ...today, pages: 6 }, base }).title, /création/);
  assert.match(F.pickNotable({ today, base, streak: 14 }).title, /Série/); assert.equal(F.pickNotable({ today, base, streak: 8 }), null);
  assert.match(F.pickNotable({ today: { ...today, abs: 9 }, base: { ...base, abs: [...flat(3, 10), ...flat(0, 18)] } }).body, /9 professeurs absents/);
  assert.equal(F.pickNotable({ today: { ...today, abs: 4 }, base }), null);
  assert.match(F.pickNotable({ today, base, redsWeek: 3, prevReds: 2 }).title, /monoroue/); assert.equal(F.pickNotable({ today, base, redsWeek: 4, prevReds: 3 }), null, 'une seule fois');
  const best = F.pickNotable({ today: { ...today, time: 200, pages: 4 }, base: { ...base, time: [...flat(40, 20), ...flat(50, 8)] } }); assert.match(best.title, /DeepWell/, 'la plus forte info passe en premier');
});

test('récap du vendredi : seulement ce qui a quelque chose à dire', () => {
  const prev = Array(8).fill({ time: 120, pages: 2, edits: 10 });
  const r = F.buildRecap({ week: { time: 200, pages: 5, edits: 80 }, prevWeeks: prev, mono: [0, 0, 1, 3, null], absSchool: 7, absMine: 2, bestDay: 'mardi' });
  assert.match(r.title, /semaine/); assert.match(r.body, /3 h 20 \(\+67 % par rapport à d’habitude\), jour le plus actif : mardi/); assert.match(r.body, /5 pages créées, 80 blocs modifiés/);
  assert.match(r.body, /2 🟢, 1 🟡, 1 🔴/); assert.match(r.body, /7 absences de profs dans l’école, dont 2 pour ta classe/);
  assert.ok(!/%/.test(F.buildRecap({ week: { time: 125, pages: 0, edits: 0 }, prevWeeks: prev, mono: [], absSchool: 0, absMine: 0 }).body), 'écart faible : pas de pourcentage');
  assert.equal(F.buildRecap({ week: { time: 0, pages: 0, edits: 0 }, prevWeeks: prev, mono: [null], absSchool: 0, absMine: 0 }), null, 'semaine vide : pas de notification');
});

test('balayage : récap le vendredi dès 17 h (une fois), infos le soir hors vendredi, pas plus de 2 par semaine', async () => {
  const admin = DB.db.prepare('SELECT id FROM users LIMIT 1').get()?.id || (() => { DB.db.prepare("INSERT INTO users(id,email,name,role,password_hash,created_at) VALUES('adm','a@x.fr','A','admin','x',?)").run(Date.now()); return 'adm'; })();
  DB.db.prepare("INSERT INTO push_subs(id,user_id,endpoint,p256dh,auth,label,created_at) VALUES('s1',?,'https://push.test/1','k','a','Tél',?)").run(admin, Date.now());
  const out = []; P.setSender(async (sub, body) => { out.push(JSON.parse(body)); });
  // une semaine d'activité : lundi 14 → vendredi 18/12/2026
  const ins = (day, min) => DB.db.prepare('INSERT INTO visits(id,actor,actor_key,user_id,page_id,started_at,last_seen,seconds,pings) VALUES(?,?,?,?,?,?,?,?,1)').run(`v${Math.random()}`, 'u', 'k', admin, 'p', Date.parse(`${day}T10:00:00+01:00`), Date.parse(`${day}T11:00:00+01:00`), min * 60);
  ins('2026-12-14', 30); ins('2026-12-15', 90); ins('2026-12-16', 20);
  DB.setSetting('fun_mono_2026-12-14', '0'); DB.setSetting('fun_mono_2026-12-15', '2');
  const fri = (hm) => Date.parse(`2026-12-18T${hm}:00+01:00`);
  assert.deepEqual(await F.funSweep({ at: fri('16:30') }), {}, 'avant 17 h'); assert.equal(out.length, 0);
  const r = await F.funSweep({ at: fri('17:05') }); assert.ok(r.recap, 'récap envoyé'); assert.equal(out.length, 1); assert.match(out[0].body, /2 h 20/); assert.match(out[0].body, /mardi/); assert.match(out[0].body, /1 🟢, 1 🟠/);
  assert.deepEqual(await F.funSweep({ at: fri('17:20') }), {}, 'une seule fois'); assert.equal(out.length, 1);
  assert.deepEqual(await F.funSweep({ at: fri('19:30') }), {}, 'pas d’info « notable » le vendredi');
  // jours suivants : rien de notable → silence
  assert.deepEqual(await F.funSweep({ at: Date.parse('2026-12-19T19:30:00+01:00') }), {}); assert.equal(out.length, 1);
});
