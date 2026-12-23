import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.PUSH_QUIET = '0'; // les tests ne dépendent pas de l'heure réelle
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-test-alerts-'));
const X = await import('../server/alerts.js');
const P = await import('../server/push.js');
let DB;
before(async () => { DB = await import('../server/db.js'); });
after(() => setTimeout(() => process.exit(0), 100).unref());

const ok = { disk_free_pct: 60, req_n: 50, req_5xx: 0, p95_ms: 80, lag_ms: 2, lag_max_ms: 10, rss_pct: 12, failed_jobs: 0 };
const T = Date.parse('2026-12-18T10:00:00Z'), H = 3600_000;
const keys = (s, o) => X.evaluate(s, { lastBackupAt: T - H, at: T, ...o }).map((a) => a.key);

test('évaluation : rien d’anormal = aucune alerte ; chaque problème déclenche la sienne', () => {
  assert.deepEqual(keys(ok), []);
  assert.deepEqual(keys({ ...ok, disk_free_pct: 12 }), ['disk']); assert.equal(X.evaluate({ ...ok, disk_free_pct: 3 })[0].level, 3);
  assert.deepEqual(keys({ ...ok, req_5xx: 5 }), ['errors']); assert.deepEqual(keys({ ...ok, req_5xx: 4 }), []);
  assert.deepEqual(keys({ ...ok, p95_ms: 2500 }), ['slow']); assert.deepEqual(keys({ ...ok, p95_ms: 2500, req_n: 5 }), [], 'trop peu de requêtes pour juger');
  assert.deepEqual(keys({ ...ok, lag_ms: 400 }), ['slow']);
  assert.deepEqual(keys(ok, { lastBackupAt: T - 40 * H }), ['backup']); assert.deepEqual(keys(ok, { lastBackupAt: null }), ['backup']); assert.deepEqual(keys(ok, { lastBackupAt: null, backupOn: false }), []);
  assert.deepEqual(keys({ ...ok, rss_pct: 75 }), ['memory']); assert.deepEqual(keys({ ...ok, failed_jobs: 5 }), ['jobs']); assert.deepEqual(keys(ok, { failedLogins: 10 }), ['logins']);
});

test('balayage : une notification à l’apparition, rien tant que ça dure, un rappel après 24 h, un message au rétablissement', async () => {
  const admin = DB.db.prepare("SELECT id FROM users LIMIT 1").get()?.id || (() => { DB.db.prepare("INSERT INTO users(id,email,name,role,password_hash,created_at) VALUES('adm','a@x.fr','A','admin','x',?)").run(Date.now()); return 'adm'; })();
  DB.db.prepare("INSERT INTO push_subs(id,user_id,endpoint,p256dh,auth,label,created_at) VALUES('s1',?,'https://push.test/1','k','a','Tél',?)").run(admin, Date.now());
  const out = []; P.setSender(async (sub, body) => { out.push(JSON.parse(body)); });
  const run = (snapshot, at) => X.healthSweep({ snapshot, at, lastBackupAt: at - H, backupOn: true, failedLogins: 0 });
  assert.deepEqual((await run(ok, T)).sent, []);
  assert.deepEqual((await run({ ...ok, disk_free_pct: 10 }, T + H)).sent, ['disk']); assert.equal(out.length, 1); assert.match(out[0].title, /Disque presque plein : 10 %/);
  assert.deepEqual((await run({ ...ok, disk_free_pct: 9 }, T + 2 * H)).sent, [], 'pas de répétition'); assert.equal(out.length, 1);
  assert.deepEqual((await run({ ...ok, disk_free_pct: 9 }, T + 26 * H)).sent, ['disk'], 'rappel après 24 h'); assert.match(out[1].title, /toujours/);
  assert.deepEqual((await run(ok, T + 27 * H)).sent, ['disk-ok']); assert.match(out[2].title, /Rétabli/);
  assert.deepEqual((await run(ok, T + 28 * H)).sent, []);
  // les tâches en échec : prévenu à l'apparition, pas de message de retour
  await run({ ...ok, failed_jobs: 6 }, T + 29 * H); const n = out.length; assert.deepEqual((await run(ok, T + 30 * H)).sent, []); assert.equal(out.length, n);
});

test('redémarrage inattendu : détecté seulement sans arrêt propre et avec un battement récent', async () => {
  const out = []; P.setSender(async (sub, body) => { out.push(JSON.parse(body)); });
  assert.equal(await X.bootCheck({ at: T }), false, 'premier démarrage');
  assert.equal(await X.bootCheck({ at: T + 5 * 60_000 }), true, 'pas d’arrêt propre entre les deux : plantage'); assert.match(out.at(-1).title, /Redémarrage inattendu/);
  DB.setSetting('srv_clean_exit', '1'); assert.equal(await X.bootCheck({ at: T + 10 * 60_000 }), false, 'arrêt propre (mise à jour) : rien');
  assert.equal(await X.bootCheck({ at: T + 5 * H }), false, 'battement trop ancien : serveur resté éteint, pas un plantage');
});
