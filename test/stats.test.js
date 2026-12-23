import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-stats-'));
process.env.PUSH_QUIET = '0'; // les tests ne dépendent pas de l'heure réelle
process.env.DATA_DIR = dir;
let server, base, cookie = '', db, uid0;
async function api(method, url, body, headers = {}, useCookie = true) {
  const r = await fetch(base + url, { method, headers: { 'x-dw': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(useCookie && cookie ? { Cookie: cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get('set-cookie'); if (set && useCookie) cookie = set.split(';')[0];
  const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json };
}
before(async () => {
  const { app } = await import('../server/index.js'); ({ db } = await import('../server/db.js'));
  server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`;
  const r = await api('POST', '/api/auth/register', { email: 'o@b.fr', name: 'Owner', password: 'motdepasse1' }); assert.equal(r.status, 200); uid0 = r.body.id || db.prepare('SELECT id FROM users').get().id;
});
after(() => { server?.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('statistiques : réservé aux administrateurs, toutes les catégories répondent avec des séries de la bonne longueur', async () => {
  assert.equal((await api('GET', '/api/stats/usage', null, {}, false)).status, 401);
  // une visite de 2 h hier soir, une page, un commentaire
  const t = Date.now() - 3600_000;
  const pid = (await api('POST', '/api/pages', { title: 'Stat' })).body.id;
  db.prepare('INSERT INTO visits(id,actor,actor_key,user_id,page_id,started_at,last_seen,seconds,ua) VALUES(?,?,?,?,?,?,?,?,?)').run('v1', 'account', 'k', uid0, pid, t, t, 7200, 'Mozilla/5.0 (X11; CrOS x86_64) Chrome/120');
  for (const cat of ['usage', 'content', 'updates', 'pdm', 'ai', 'system']) {
    const r = await api('GET', `/api/stats/${cat}?days=14&tz=60`); assert.equal(r.status, 200, `${cat} ${JSON.stringify(r.body)}`);
    if (cat !== 'system') assert.equal(r.body.labels.length, 14, cat);
  }
  const ai = (await api('GET', '/api/stats/ai?days=14&tz=60')).body; assert.ok(ai.totals.hoursSaved >= 0 && ai.cumHours.length === 14 && ai.coeffs.gridGPerKwh === 150);
  const put = await api('PUT', '/api/stats/ai/coeffs', { gridGPerKwh: 100, humanH: { nouveautes: 10, ameliorations: 'x', corrections: -5 } }); assert.equal(put.body.gridGPerKwh, 100); assert.equal(put.body.humanH.nouveautes, 10); assert.equal(put.body.humanH.ameliorations, 2); assert.equal(put.body.humanH.corrections, 0);
  await api('PUT', '/api/stats/ai/coeffs', {});
  const u = (await api('GET', '/api/stats/usage?days=14&tz=60')).body;
  assert.equal(u.hours.length, 14); assert.ok(Math.abs(u.kpis.hours - 2) < 0.01, `heures ${u.kpis.hours}`); assert.equal(u.kpis.visits, 1); assert.equal(u.users[0].name, 'Owner'); assert.deepEqual(u.devices[0], ['Chrome · ChromeOS', 1]);
  assert.equal(u.byHour.length, 24); assert.equal(u.byDow.length, 7); assert.ok(u.kpis.streak.best >= 1);
  const c = (await api('GET', '/api/stats/content?days=7')).body; assert.equal(c.kpis.pagesCreated, 1); assert.ok(c.totals.pages >= 1); assert.equal(c.growth.length, 7);
  assert.equal((await api('GET', '/api/stats/nimporte')).status, 404);
  // bornes : période trop grande ou invalide → ramenée dans les limites, jamais d'erreur
  assert.equal((await api('GET', '/api/stats/usage?days=99999&tz=abc')).body.labels.length, 365);
  const all = (await api('GET', '/api/stats/usage?days=all&tz=60')).body; assert.ok(all.labels.length >= 7 && all.labels.length <= 1830, all.labels.length);
  assert.equal((await api('GET', "/api/stats/usage?days=7;DROP TABLE users&tz=1")).status, 200);
  // un membre simple n'a pas accès
  const m = await api('POST', '/api/auth/register', { email: 'm@b.fr', name: 'M', password: 'motdepasse1' }); // inscriptions fermées après le premier compte : sinon connecté en membre
  if (m.status === 200) assert.equal((await api('GET', '/api/stats/usage')).status, 403);
});

test('PDM : compteurs reçus seulement avec la clé, types filtrés, aucune donnée libre', async () => {
  const { setSetting } = await import('../server/db.js'); const { enc } = await import('../server/drive.js');
  setSetting('pdm_url', 'http://pdm.test'); setSetting('pdm_key', enc('cle-secrete'));
  const ev = { user_id: db.prepare('SELECT id FROM users ORDER BY created_at LIMIT 1').get().id, events: [{ kind: 'save', doc: 'abcdef123456', n: 7 }, { kind: 'open', doc: 'abcdef123456' }, { kind: 'save', doc: 'abcdef999999', n: 3 }, { kind: 'rm -rf', doc: 'x' }, { kind: 'save', doc: 'Mon Cours.pdf', n: 1 }] };
  assert.equal((await api('POST', '/api/integration/pdm-stats', ev, {}, false)).status, 401);
  assert.equal((await api('POST', '/api/integration/pdm-stats', ev, { 'X-PDM-Key': 'mauvaise' }, false)).status, 401);
  const ok = await api('POST', '/api/integration/pdm-stats', ev, { 'X-PDM-Key': 'cle-secrete' }, false); assert.equal(ok.status, 200); assert.equal(ok.body.saved, 3);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM pdm_events WHERE doc LIKE '% %' OR doc LIKE '%.pdf'").get().n, 0, 'un nom de document ne doit jamais être enregistré');
  const p = (await api('GET', '/api/stats/pdm?days=7')).body;
  assert.equal(p.totals.annotated, 2); assert.equal(p.totals.annotations, 10); assert.equal(p.kpis.opens, 1); assert.equal(p.linked, true);
});
