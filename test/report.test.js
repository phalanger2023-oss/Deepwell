import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-test-report-'));
process.env.GOOGLE_CLIENT_ID = 'id'; process.env.GOOGLE_CLIENT_SECRET = 'secret';
const R = await import('../server/report.js');
const D = await import('../server/drive.js');
const DB = await import('../server/db.js');

test('rapport : sections et contenu', () => {
  const t = R.buildReport({ snap: { load1: 1.5, cores: 2, cpu_pct: 75, mem_pct: 60, rss_mb: 100, disk_free_pct: 20, lag_ms: 3, req_n: 5, req_5xx: 1, p95_ms: 90, failed_jobs: 0 },
    active: [{ title: 'Disque presque plein', since: Date.now() - 3600_000 }], incidents: [{ level: 3, title: 'Panne | test', cause: 'cause', started: Date.now() - 7200_000, ended: null }], at: Date.now(), reason: 'test' });
  for (const s of ['## État actuel', '## Alertes en cours', '## Incidents des 7 derniers jours', '## Sauvegardes', 'Disque presque plein', 'en cours', 'grave', '1.5 sur 2 cœurs']) assert.ok(t.includes(s), s);
  assert.ok(!t.includes('Panne | test'), 'les barres verticales sont neutralisées dans le tableau');
  assert.match(R.buildReport({ snap: null }), /Aucune alerte/);
});

test('envoi vers Drive : création puis mise à jour du même fichier (Drive simulé)', async () => {
  DB.db.prepare("INSERT INTO users(id,email,name,password_hash,role,created_at) VALUES('u1','a@x.fr','A','x','admin',1)").run();
  DB.db.prepare("INSERT INTO drive_tokens(user_id,refresh_token,email) VALUES('u1',?,?)").run(D.enc('refresh'), 'a@x.fr');
  DB.setSetting('report_drive', '1'); DB.setSetting('report_drive_user', 'u1');
  const calls = []; const real = globalThis.fetch; let created = 0, patched = 0, body = '';
  globalThis.fetch = async (url, o = {}) => {
    const u = String(url); calls.push(`${o.method || 'GET'} ${u.split('?')[0]}`);
    const json = (j, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => j });
    if (u.includes('oauth2.googleapis.com')) return json({ access_token: 'tok' });
    if (u.includes('/drive/v3/files?q=')) return json({ files: [] });
    if (u.endsWith('/drive/v3/files') && o.method === 'POST') return json({ id: 'folder1' });
    if (u.includes('uploadType=multipart')) { created++; return json({ id: 'file1' }); }
    if (u.includes('/files/file1?uploadType=media')) { patched++; body = o.body; return json({ id: 'file1' }); }
    if (u.includes('/drive/v3/files/file1?fields')) return json({ id: 'file1', trashed: false });
    return json({ error: { message: 'inattendu ' + u } }, false);
  };
  try {
    const okk = await R.syncReport('test', { force: true }); assert.equal(okk, true, DB.getSetting('report_drive_last') + calls.join(';'));
    assert.equal(created, 1); assert.equal(patched, 1); assert.match(body, /# DeepWell — rapport serveur/);
    assert.equal(await R.syncReport('encore', { force: true }), true);
    assert.equal(created, 1, 'le même fichier est réutilisé'); assert.equal(patched, 2);
    assert.equal(JSON.parse(DB.getSetting('report_drive_last')).ok, true);
    DB.setSetting('report_drive', '0'); assert.equal(await R.syncReport('x', { force: true }), false, 'désactivé : aucune écriture');
  } finally { globalThis.fetch = real; }
});

test('échec Drive : jamais d’exception, l’erreur est notée', async () => {
  DB.setSetting('report_drive', '1'); const real = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('réseau coupé'); };
  try { assert.equal(await R.syncReport('x', { force: true }), false); } finally { globalThis.fetch = real; }
  const l = JSON.parse(DB.getSetting('report_drive_last')); assert.equal(l.ok, false); assert.match(l.error, /réseau/);
});
