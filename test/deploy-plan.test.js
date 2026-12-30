import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.PUSH_QUIET = '0'; // les tests ne dépendent pas de l'heure réelle
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-plan-'));
const { planUpdate, rebuildFiles } = await import('../server/deploy.js');
const A = 'a'.repeat(40), B = 'b'.repeat(40);
const cmp = (files, extra = {}) => async () => ({ ok: true, json: async () => ({ status: 'ahead', files: files.map((f) => (typeof f === 'string' ? { filename: f } : f)), ...extra }) });

test('quels fichiers imposent une reconstruction', () => {
  assert.deepEqual(rebuildFiles(['server/a.js', 'public/js/x.js', 'package.json', 'requirements.txt', 'Dockerfile', 'docker-compose.yml', 'sub/package-lock.json', 'README.md', 'static/style.css']),
    ['package.json', 'requirements.txt', 'Dockerfile', 'docker-compose.yml', 'sub/package-lock.json']);
  assert.deepEqual(rebuildFiles(['server/package.json.js', 'docs/Dockerfile-notes.md', 'test/requirements_test.py']), []);
});
test('choix automatique : simple déploiement quand seul le code change', async () => {
  const r = await planUpdate('deepwell', { from: A, to: B, fetchImpl: cmp(['server/deploy.js', 'public/js/app.js']) });
  assert.equal(r.action, 'deploy'); assert.match(r.reason, /2 fichier/);
});
test('choix automatique : reconstruction si dépendances ou Dockerfile changent (aussi renommés)', async () => {
  assert.equal((await planUpdate('pdm', { from: A, to: B, fetchImpl: cmp(['app.py', 'requirements.txt']) })).action, 'rebuild');
  assert.equal((await planUpdate('deepwell', { from: A, to: B, fetchImpl: cmp(['package-lock.json']) })).action, 'rebuild');
  assert.equal((await planUpdate('deepwell', { from: A, to: B, fetchImpl: cmp([{ filename: 'x/old.txt', previous_filename: 'Dockerfile' }]) })).action, 'rebuild');
});
test('choix automatique : dans le doute, reconstruction (sûre)', async () => {
  assert.equal((await planUpdate('deepwell', { from: null, to: B })).action, 'rebuild');
  assert.equal((await planUpdate('deepwell', { from: A, to: B, fetchImpl: async () => ({ ok: false, status: 404 }) })).action, 'rebuild');
  assert.equal((await planUpdate('deepwell', { from: A, to: B, fetchImpl: async () => { throw new Error('réseau'); } })).action, 'rebuild');
  assert.equal((await planUpdate('deepwell', { from: A, to: B, fetchImpl: cmp(['a.js'], { status: 'diverged' }) })).action, 'rebuild');
  assert.equal((await planUpdate('deepwell', { from: A, to: B, fetchImpl: cmp(Array.from({ length: 300 }, (_, i) => `f${i}.js`)) })).action, 'rebuild');
  const same = await planUpdate('deepwell', { from: A, to: A }); assert.equal(same.action, 'deploy'); assert.equal(same.same, true);
});
test('API GitHub refusée (limite d’appels) : comparaison des fichiers eux-mêmes, au lieu d’une reconstruction systématique', async () => {
  const files = (over = {}) => ({ 'package.json': '{"a":1}', 'package-lock.json': 'L', Dockerfile: 'FROM x', '.dockerignore': null, 'docker-compose.yml': 'c', 'requirements.txt': null, ...over });
  const mk = (a, b) => async (url) => {
    if (String(url).includes('api.github.com')) return { ok: false, status: 403 };
    const m = /\/(a{40}|b{40})\/(.+)$/.exec(String(url)); const f = (m[1][0] === 'a' ? a : b)[m[2]];
    return f == null ? { ok: false, status: 404 } : { ok: true, text: async () => f };
  };
  const same = await planUpdate('deepwell', { from: A, to: B, fetchImpl: mk(files(), files()) });
  assert.equal(same.action, 'deploy'); assert.match(same.reason, /403/);
  const dep = await planUpdate('deepwell', { from: A, to: B, fetchImpl: mk(files(), files({ 'package.json': '{"a":2}' })) });
  assert.equal(dep.action, 'rebuild'); assert.match(dep.reason, /package\.json/);
  assert.equal((await planUpdate('deepwell', { from: A, to: B, fetchImpl: mk(files({ Dockerfile: null }), files({ Dockerfile: null })) })).action, 'rebuild'); // rien de lisible : prudence
});
