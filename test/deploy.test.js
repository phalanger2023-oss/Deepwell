import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-deploy-'));
process.env.PUSH_QUIET = '0'; // les tests ne dépendent pas de l'heure réelle
process.env.DATA_DIR = dir;
let server, base, cookie = '';
async function api(method, url, body, headers = {}, useCookie = true) {
  const r = await fetch(base + url, { method, headers: { 'x-dw': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(useCookie && cookie ? { Cookie: cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get('set-cookie'); if (set && useCookie) cookie = set.split(';')[0];
  const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json };
}
before(async () => {
  const { app } = await import('../server/index.js');
  server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await api('POST', '/api/auth/register', { email: 'o@b.fr', name: 'Owner', password: 'motdepasse1' })).status, 200);
});
after(() => { server?.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('déploiement à distance : sauvegarde vérifiée, file, jeton, réservé au propriétaire', async () => {
  // anonyme : refusé
  assert.equal((await api('GET', '/api/deploy/status', null, {}, false)).status, 401);
  assert.equal((await api('POST', '/api/deploy/agent/poll', {}, {}, false)).status, 401);
  // propriétaire : pas de script serveur tant qu'aucun jeton ni poll
  let r = await api('POST', '/api/deploy/request', { app: 'deepwell', action: 'deploy' });
  assert.equal(r.status, 503, 'sans script serveur : rien n’est lancé');
  const tok = (await api('POST', '/api/deploy/token')).body.token; assert.ok(tok && tok.length > 30);
  const auth = { Authorization: `Bearer ${tok}` };
  assert.equal((await api('POST', '/api/deploy/agent/poll', {}, { Authorization: 'Bearer mauvais' }, false)).status, 401);
  const sha = 'a'.repeat(40);
  let p = await api('POST', '/api/deploy/agent/poll', { heads: { deepwell: sha, pdm: 'b'.repeat(40) } }, auth, false); assert.equal(p.status, 200); assert.equal(p.body.job, null);
  // demandes invalides
  assert.equal((await api('POST', '/api/deploy/request', { app: 'grimoire', action: 'deploy' })).status, 400);
  assert.equal((await api('POST', '/api/deploy/request', { app: 'deepwell', action: 'rm -rf /' })).status, 400);
  assert.equal((await api('POST', '/api/deploy/request', { app: 'deepwell', action: 'rollback' })).status, 409, 'pas de version précédente');
  // vraie demande : sauvegarde « predeploy » faite et vérifiée
  r = await api('POST', '/api/deploy/request', { app: 'deepwell', action: 'deploy' }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.backup, /^deepwell-predeploy-/); assert.match(r.body.note, /intégrité OK/);
  assert.ok(fs.existsSync(path.join(dir, 'backups', r.body.backup)));
  assert.equal((await api('POST', '/api/deploy/request', { app: 'pdm', action: 'deploy' })).status, 409, 'un seul déploiement à la fois');
  // le script prend la demande, rend compte, termine
  p = await api('POST', '/api/deploy/agent/poll', { heads: { deepwell: sha } }, auth, false); assert.deepEqual(p.body.job, { id: r.body.id, app: 'deepwell', action: 'deploy' });
  assert.equal((await api('POST', '/api/deploy/agent/poll', {}, auth, false)).body.job, null, 'une demande n’est livrée qu’une fois');
  await api('POST', '/api/deploy/agent/report', { id: r.body.id, chunk: '== Récupération\n' }, auth, false);
  await api('POST', '/api/deploy/agent/report', { id: r.body.id, chunk: '\u001b[32mOK\u001b[0m\n', done: true, exit_code: 0, sha: 'c'.repeat(40) }, auth, false);
  const j = (await api('GET', `/api/deploy/jobs/${r.body.id}`)).body;
  assert.equal(j.status, 'done'); assert.equal(j.from_sha, sha); assert.equal(j.to_sha, 'c'.repeat(40)); assert.equal(j.log, '== Récupération\nOK\n');
  // après un déploiement réussi, le retour arrière est proposé
  r = await api('POST', '/api/deploy/request', { app: 'deepwell', action: 'rollback' }); assert.equal(r.status, 200);
  await api('POST', '/api/deploy/jobs/' + r.body.id + '/cancel'); // annulable tant qu'elle n'est pas prise
});

test('espace : tailles, rotation « avant déploiement » (3 max), réglages bornés', async () => {
  for (let i = 0; i < 4; i++) await api('POST', '/api/deploy/token'); // sans effet sur les sauvegardes
  const { createBackup, listBackups } = await import('../server/backup.js');
  for (let i = 0; i < 5; i++) { await createBackup({ tag: 'predeploy' }); await new Promise((r) => setTimeout(r, 15)); }
  assert.ok(listBackups().filter((b) => b.predeploy).length <= 3, 'jamais plus de 3 sauvegardes avant déploiement');
  const s = (await api('GET', '/api/deploy/space')).body; assert.ok(s.db > 0 && s.backups.count >= 1);
  assert.equal((await api('PUT', '/api/deploy/space', { keep_local: 1 })).status, 400);
  assert.equal((await api('PUT', '/api/deploy/space', { keep_local: 5, mirror_uploads: '0' })).body.settings.keep_local, 5);
});

test('via la console de PDM : clé d’intégration + propriétaire, seulement 3 routes', async () => {
  const { setSetting, db } = await import('../server/db.js'); const { enc } = await import('../server/drive.js');
  const prevUrl = db.prepare("SELECT value FROM settings WHERE key='pdm_url'").get(), prevKey = db.prepare("SELECT value FROM settings WHERE key='pdm_key'").get();
  setSetting('pdm_url', 'http://pdm.test'); setSetting('pdm_key', enc('cle-pdm'));
  try {
    const owner = db.prepare("SELECT id FROM users WHERE role='admin' ORDER BY created_at, id LIMIT 1").get().id;
    const K = { 'X-PDM-Key': 'cle-pdm' };
    assert.equal((await api('GET', `/api/integration/deploy/status?user_id=${owner}`, null, {}, false)).status, 401, 'sans clé');
    assert.equal((await api('GET', `/api/integration/deploy/status?user_id=${owner}`, null, { 'X-PDM-Key': 'faux' }, false)).status, 401);
    assert.equal((await api('GET', '/api/integration/deploy/status?user_id=autre', null, K, false)).status, 403, 'pas le propriétaire');
    assert.equal((await api('GET', '/api/integration/deploy/status', null, K, false)).status, 403, 'sans identifiant');
    const st = await api('GET', `/api/integration/deploy/status?user_id=${owner}`, null, K, false); assert.equal(st.status, 200); assert.ok(st.body.apps.pdm);
    assert.equal((await api('GET', `/api/integration/deploy/space?user_id=${owner}`, null, K, false)).status, 404, 'route non ouverte');
    assert.equal((await api('POST', `/api/integration/deploy/token?user_id=${owner}`, {}, K, false)).status, 404, 'le jeton du script reste hors de portée');
    assert.equal((await api('POST', `/api/integration/deploy/request?user_id=${owner}`, { app: 'grimoire', action: 'auto' }, K, false)).status, 400);
    assert.equal((await api('POST', '/api/integration/deploy/request?user_id=autre', { app: 'pdm', action: 'auto' }, K, false)).status, 403);
  } finally {
    for (const [k, v] of [['pdm_url', prevUrl], ['pdm_key', prevKey]]) v ? setSetting(k, v.value) : db.prepare('DELETE FROM settings WHERE key=?').run(k);
  }
});
