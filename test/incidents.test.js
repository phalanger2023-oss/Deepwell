import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.PUSH_QUIET = '0';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-test-inc-'));
const I = await import('../server/incidents.js'), X = await import('../server/alerts.js'), P = await import('../server/push.js'), DB = await import('../server/db.js');
after(() => setTimeout(() => process.exit(0), 100).unref());

const ok = { disk_free_pct: 60, req_n: 50, req_5xx: 0, p95_ms: 80, lag_ms: 2, lag_max_ms: 10, rss_pct: 12, rss_mb: 120, cpu_pct: 20, mem_pct: 50, cores: 2, load1: 0.4, failed_jobs: 0 };
const T = Date.parse('2026-12-18T10:00:00Z'), M = 60_000, H = 3600_000;

test('relevés : un par minute, réduits en pics, supprimés après 7 jours', () => {
  for (let i = 0; i < 600; i++) I.sampleMetrics({ ...ok, cpu_pct: i === 300 ? 250 : 20 }, T + i * M);
  assert.equal(I.history(T, T + 600 * M, 1000).length, 600);
  const r = I.history(T, T + 600 * M, 100); assert.ok(r.length <= 100); assert.equal(Math.max(...r.map((p) => p.cpu)), 250, 'le pic reste visible après réduction');
  assert.equal(I.history(T, T + 600 * M).length <= 200, true);
  assert.equal(I.pruneMetrics(T + 8 * 86400_000) > 0, true); assert.equal(I.history(0, T + 9 * 86400_000).length, 0);
});

test('causes : lisibles et propres à chaque problème', () => {
  assert.match(I.causeOf('slow', { ...ok, lag_ms: 2, cpu_pct: 230, load1: 4.6, p95_ms: 3000, slow_top: [{ url: 'GET /api/pages', max_ms: 4000, n: 3 }] }), /autre programme.*consomme le processeur.*GET \/api\/pages 4000 ms/s);
  assert.match(I.causeOf('slow', { ...ok, lag_ms: 400 }), /DeepWell lui-même est saturé/);
  assert.match(I.causeOf('errors', { ...ok, req_5xx: 7, err_top: [{ url: 'POST /api/x', n: 7 }] }), /POST \/api\/x ×7/);
  assert.match(I.causeOf('backup', ok, { at: T, lastBackupAt: T - 40 * H }), /il y a 40 h/);
  assert.match(I.causeOf('disk', { ...ok, disk_free_pct: 10 }), /Disque : .* libres sur/);
  assert.match(I.causeOf('jobs', { ...ok, failed_top: [{ type: 'gcal.sync', n: 48, error: 'Invalid start time.' }] }), /gcal\.sync ×48 \(Invalid start time\.\)/);
});

test('incident : ouvert à l’apparition avec sa cause, la notification renvoie à la fiche, fermé au rétablissement', async () => {
  const admin = (() => { DB.db.prepare("INSERT INTO users(id,email,name,role,password_hash,created_at) VALUES('adm','a@x.fr','A','admin','x',?)").run(Date.now()); return 'adm'; })();
  DB.db.prepare("INSERT INTO push_subs(id,user_id,endpoint,p256dh,auth,label,created_at) VALUES('s1',?,'https://push.test/1','k','a','Tél',?)").run(admin, Date.now());
  const out = []; P.setSender(async (sub, body) => { out.push(JSON.parse(body)); });
  const run = (snapshot, at) => X.healthSweep({ snapshot, at, lastBackupAt: at - H, backupOn: true, failedLogins: 0 });
  await run({ ...ok, lag_ms: 500, cpu_pct: 300, load1: 6 }, T);
  const inc = DB.db.prepare('SELECT * FROM incidents').all(); assert.equal(inc.length, 1); assert.equal(inc[0].key, 'slow'); assert.equal(inc[0].ended, null);
  assert.match(inc[0].cause, /saturé/); assert.match(out[0].body, /saturé/); assert.match(out[0].body, /fiche/); assert.equal(out[0].url, `/#/settings/server/${inc[0].id}`);
  await run({ ...ok, lag_ms: 500 }, T + H); assert.equal(DB.db.prepare('SELECT COUNT(*) c FROM incidents').get().c, 1, 'pas de doublon tant que ça dure');
  await run(ok, T + 2 * H); assert.equal(DB.db.prepare('SELECT ended FROM incidents').get().ended, T + 2 * H);
  assert.equal(out.at(-1).url, `/#/settings/server/${inc[0].id}`, 'le message de rétablissement renvoie aussi à la fiche');
});
