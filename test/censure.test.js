import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-test-cens-'));
const C = await import('../server/censure.js');

let server, base, DB, cookieA = '', cookieB = '', idA, idB;
async function api(method, url, body, ck = cookieA) {
  const r = await fetch(base + url, { method, headers: { 'x-dw': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(ck ? { Cookie: ck } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get('set-cookie'); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j, cookie: set ? set.split(';')[0] : null };
}
before(async () => {
  const { app } = await import('../server/index.js'); DB = await import('../server/db.js');
  server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`;
  const a = await api('POST', '/api/auth/register', { email: 'a@x.fr', password: 'motdepasse1', name: 'A' }); cookieA = a.cookie; idA = a.body.user.id;
  DB.db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('allow_signup', '1');
  const b = await api('POST', '/api/auth/register', { email: 'b@x.fr', password: 'motdepasse1', name: 'B' }, ''); cookieB = b.cookie; idB = b.body.user?.id;
});
after(() => { server?.close(); setTimeout(() => process.exit(0), 100).unref(); });

const rt = (t, color = 'default') => ({ type: 'text', text: { content: t, link: null }, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color }, plain_text: t, href: null });

test('chiffrement : seul le créateur déchiffre, toute modification est détectée', () => {
  const z = C.seal('user-1', 'Secret défense');
  assert.ok(!JSON.stringify(z).includes('Secret'));
  assert.equal(C.open('user-1', z), 'Secret défense');
  assert.equal(C.open('user-2', z), null, 'un autre utilisateur');
  assert.equal(C.open('user-2', { ...z, by: 'user-2' }), null, 'se faire passer pour le créateur échoue (le créateur est authentifié)');
  const tampered = Buffer.from(z.c, 'base64'); tampered[0] ^= 1; assert.equal(C.open('user-1', { ...z, c: tampered.toString('base64') }), null);
  assert.equal(C.open('user-1', null), null); assert.equal(C.open('user-1', { by: 'user-1', i: 'x', c: 'y' }), null);
  assert.notEqual(C.seal('user-1', 'Secret défense').c, z.c, 'chaque zone a son propre vecteur');
});

test('API : sceller puis lire ; un autre utilisateur est refusé', async () => {
  assert.equal((await api('POST', '/api/censure/seal', { text: 'x' }, '')).status, 401);
  const s = await api('POST', '/api/censure/seal', { text: 'Mot de passe : 1234' }); assert.equal(s.status, 200); assert.equal(s.body.by, idA); assert.ok(!JSON.stringify(s.body).includes('1234'));
  assert.equal((await api('POST', '/api/censure/reveal', s.body)).body.text, 'Mot de passe : 1234');
  assert.equal((await api('POST', '/api/censure/reveal', s.body, cookieB)).status, 403, 'pas le créateur');
  assert.equal((await api('POST', '/api/censure/reveal', { ...s.body, by: idB }, cookieB)).status, 403, 'faux créateur');
  assert.equal((await api('POST', '/api/censure/seal', { text: 5 })).status, 400);
});

test('conversion : anciens REDACTED → zones de censure (blocs, recherche, historique), codes et zones d’autres types intacts', async () => {
  const page = (await api('POST', '/api/pages', { title: 'Dossier' })).body;
  const locked = { type: 'mention', mention: { type: 'dw_redacted', dw_redacted: { style: 'label', s: 'a', i: 'b', c: 'c' } }, annotations: {}, plain_text: '[REDACTED]' };
  const empty = { type: 'mention', mention: { type: 'dw_redacted', dw_redacted: { style: 'label' } }, annotations: {}, plain_text: '[REDACTED]' };
  const blocks = [
    { id: 'b1', parent_id: null, type: 'paragraph', content: { rich_text: [rt('Sujet '), rt('SCP-173', 'expunged'), rt(' et '), rt('Alpha ', 'redacted'), rt('Beta', 'redacted'), rt(' fin')] } },
    { id: 'b2', parent_id: null, type: 'paragraph', content: { rich_text: [locked, rt(' '), empty] } },
    { id: 'b3', parent_id: null, type: 'table_row', content: { cells: [[rt('Cellule secrète', 'redacted')], [rt('normal', 'red')]] } },
  ];
  // on place directement les données anciennes en base (l'enregistrement par l'API les convertit déjà, voir le test suivant)
  const t = Date.now();
  for (const [i, b] of blocks.entries()) DB.db.prepare('INSERT INTO blocks(id,page_id,parent_id,type,content,text,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(b.id, page.id, null, b.type, JSON.stringify(b.content), DB.textOf(b.content), i + 1, t, t);
  const old = zlib.deflateSync(JSON.stringify(blocks));
  DB.db.prepare('INSERT INTO page_versions(id,page_id,user_id,user_name,title,icon,data,n,preview,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run('v1', page.id, idA, 'A', 'Dossier', null, old, 3, 'Sujet SCP-173', '', t);
  assert.ok(C.needsMigration()); DB.db.prepare('DELETE FROM settings WHERE key=?').run('censure_migrated');
  const n = C.migrateCensure({ force: true }); assert.equal(n, 2 + 1 + 1 + 2 + 1 + 1, 'blocs : 2 passages + zone vide ; tableau : 1 ; historique : idem'); // b1:2, b2:1 (vide), b3:1 = 4 ; historique : 4 → 8
  const rows = DB.db.prepare('SELECT id,content,text FROM blocks WHERE page_id=? ORDER BY position').all(page.id);
  const all = rows.map((r) => r.content + r.text).join('|');
  for (const s of ['SCP-173', 'Alpha', 'Beta', 'secrète']) assert.ok(!all.includes(s), `« ${s} » ne doit plus apparaître en clair`);
  const b1 = JSON.parse(rows[0].content).rich_text; assert.deepEqual(b1.map((x) => x.mention?.type || x.plain_text), ['Sujet ', 'dw_censure', ' et ', 'dw_censure', ' fin'], 'passages consécutifs fusionnés');
  assert.equal(C.open(idA, b1[3].mention.dw_censure), 'Alpha Beta', 'créateur = propriétaire de la page');
  assert.equal(C.open(idA, b1[1].mention.dw_censure), 'SCP-173'); assert.equal(rows[0].text.trim(), 'Sujet [censuré] et [censuré] fin');
  const b2 = JSON.parse(rows[1].content).rich_text; assert.equal(b2[0].mention.type, 'dw_redacted', 'zone verrouillée par code : inchangée'); assert.equal(b2[2].mention.type, 'dw_censure'); assert.equal(C.open(idA, b2[2].mention.dw_censure), '');
  assert.equal(JSON.parse(rows[2].content).cells[1][0].annotations.color, 'red', 'les autres couleurs restent');
  const v = DB.db.prepare('SELECT data,preview FROM page_versions WHERE id=?').get('v1'); assert.ok(!zlib.inflateSync(Buffer.from(v.data)).toString().includes('SCP-173'), 'l’historique est nettoyé aussi'); assert.ok(!v.preview.includes('SCP'));
  assert.equal(C.migrateCensure(), 0, 'une seule fois'); assert.equal(C.migrateCensure({ force: true }), 0, 'rien de plus à convertir');
});

test('enregistrement : un ancien REDACTED envoyé par un onglet resté ouvert est converti, jamais gardé en clair', async () => {
  const page = (await api('POST', '/api/pages', { title: 'P2' })).body;
  const put = await api('PUT', `/api/pages/${page.id}/blocks`, { blocks: [{ id: 'z1', parent_id: null, type: 'paragraph', content: { rich_text: [rt('Public '), rt('Très secret', 'redacted')] } }] }); assert.equal(put.status, 200);
  const got = await api('GET', `/api/pages/${page.id}`); const blob = JSON.stringify(got.body); assert.ok(!blob.includes('Très secret'));
  const z = got.body.blocks[0].content.rich_text[1].mention.dw_censure; assert.equal(C.open(idA, z), 'Très secret');
  const found = await api('GET', '/api/search?q=secret'); assert.ok(!JSON.stringify(found.body).includes('Très secret'), 'la recherche ne le trouve pas');
});
