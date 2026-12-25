import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-terms-'));
process.env.DATA_DIR = dir; process.env.PUSH_QUIET = '0';
let server, base, cookie = '', DB;
async function api(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'x-dw': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, body: j };
}
before(async () => {
  const { app } = await import('../server/index.js'); DB = (await import('../server/db.js')).db;
  server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await api('POST', '/api/auth/register', { email: 'a@b.fr', name: 'A', password: 'motdepasse1' })).status, 200);
});
after(() => { server?.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const atom = (key, prefix = null, plain = key) => ({ type: 'mention', mention: { type: 'dw_class', dw_class: { key, ...(prefix ? { prefix } : {}) } }, annotations: { bold: false }, plain_text: plain, href: null });
const base1 = () => ({
  categories: [{ id: 'a', name: 'Alpha', color: '#112233' }, { id: 'b', name: 'Beta', color: '#445566', dashed: true }],
  terms: [{ key: 'un', label: 'Un', cat: 'a', def: 'premier', aliases: ['uno'] }, { key: 'deux', label: 'Deux', cat: 'b', def: '', aliases: [] }, { key: 'pre', label: 'Pré', cat: 'b', def: 'préfixe', prefix: true }],
});

test('lecture : rien de personnalisé au départ ; écriture réservée à l’administrateur ; validation', async () => {
  const g = await api('GET', '/api/terms'); assert.equal(g.status, 200); assert.ok(g.body.custom.terms.some((x) => x.key === 'archon') && g.body.custom.terms.some((x) => x.key === 'pac'), 'termes d’origine + ajouts livrés'); assert.equal(g.body.editable, true);
  const put = (patch) => api('PUT', '/api/terms', { ...base1(), ...patch });
  assert.equal((await put({ categories: [] })).status, 400, 'au moins une catégorie');
  assert.equal((await put({ categories: [{ id: 'a', name: 'A', color: 'rouge' }] })).status, 400, 'couleur invalide');
  assert.equal((await put({ terms: [{ key: 'x', label: 'X', cat: 'zzz' }] })).status, 400, 'catégorie inconnue');
  assert.equal((await put({ terms: [{ key: 'x', label: 'Mot', cat: 'a' }, { key: 'y', label: 'mot', cat: 'a' }] })).status, 400, 'même mot pour deux termes');
  assert.equal((await put({ terms: [{ key: 'x', label: 'X', cat: 'a', aliases: ['Y'] }, { key: 'y', label: 'y', cat: 'a' }] })).status, 400, 'synonyme déjà pris');
  assert.equal((await put({ terms: [{ key: 'BAD KEY!', label: 'X', cat: 'a' }] })).status, 400);
  const ok = await put({}); assert.equal(ok.status, 200);
  assert.deepEqual((await api('GET', '/api/terms')).body.custom.terms.map((t) => t.key), ['un', 'deux', 'pre']);
  assert.equal((await api('GET', '/api/terms')).body.custom.categories[1].dashed, true);
});

test('usage, renommage (texte conservé mis à jour), remplacement et conversion en texte', async () => {
  const uidv = DB.prepare('SELECT id FROM users').get().id, page = (await api('POST', '/api/pages', { title: 'Mots' })).body;
  const mkBlock = (id, content, text) => DB.prepare('INSERT INTO blocks(id,page_id,parent_id,type,content,text,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id, page.id, null, 'paragraph', JSON.stringify(content), text, 1, 1, 1);
  mkBlock('b1', { rich_text: [{ type: 'text', text: { content: 'Statut : ' }, plain_text: 'Statut : ' }, atom('un', null, 'Un')] }, 'Statut : Un');
  mkBlock('b2', { rich_text: [atom('deux', 'pre', 'Pré-Deux'), atom('un', null, 'Un')] }, 'Pré-Deux Un');
  DB.prepare('UPDATE pages SET props=? WHERE id=?').run(JSON.stringify({ Note: { type: 'rich_text', rich_text: [atom('un', null, 'Un')] } }), page.id);
  void uidv;
  const u = (await api('GET', '/api/terms/usage')).body.counts; assert.deepEqual([u.un, u.deux, u.pre], [3, 1, 1]);
  // renommer « Un » en « Premier » : le texte conservé (recherche) suit
  const t = base1(); t.terms[0].label = 'Premier';
  const r = await api('PUT', '/api/terms', { ...t, renamed: ['un'] }); assert.equal(r.status, 200); assert.ok(r.body.refreshed >= 3);
  const b1 = DB.prepare("SELECT content,text FROM blocks WHERE id='b1'").get(); assert.equal(b1.text, 'Statut : Premier'); assert.equal(JSON.parse(b1.content).rich_text[1].plain_text, 'Premier');
  assert.equal(JSON.parse(DB.prepare("SELECT content FROM blocks WHERE id='b2'").get().content).rich_text[0].plain_text, 'Pré-Deux', 'les autres atomes ne bougent pas');
  // remplacer « Deux » par « Premier » (et le préfixe reste)
  const m1 = await api('POST', '/api/terms/migrate', { from: 'deux', to: 'un', labels: { un: 'Premier', deux: 'Deux', pre: 'Pré' } }); assert.equal(m1.body.changed, 1);
  const b2 = JSON.parse(DB.prepare("SELECT content FROM blocks WHERE id='b2'").get().content).rich_text[0]; assert.equal(b2.mention.dw_class.key, 'un'); assert.equal(b2.mention.dw_class.prefix, 'pre'); assert.equal(b2.plain_text, 'Pré-Premier');
  // supprimer le préfixe : retiré des atomes, le terme principal reste
  const m2 = await api('POST', '/api/terms/migrate', { from: 'pre', to: null, labels: { un: 'Premier' } }); assert.equal(m2.body.changed, 1);
  const b2b = JSON.parse(DB.prepare("SELECT content FROM blocks WHERE id='b2'").get().content).rich_text[0]; assert.equal(b2b.mention.dw_class.prefix, undefined); assert.equal(b2b.plain_text, 'Premier');
  // convertir « Premier » (clé un) en texte simple partout, y compris dans les propriétés
  const m3 = await api('POST', '/api/terms/migrate', { from: 'un', to: null, labels: { un: 'Premier' } }); assert.equal(m3.body.changed, 4);
  const b1t = JSON.parse(DB.prepare("SELECT content FROM blocks WHERE id='b1'").get().content).rich_text[1]; assert.equal(b1t.type, 'text'); assert.equal(b1t.text.content, 'Premier'); assert.equal(b1t.annotations.bold, false);
  assert.equal(JSON.parse(DB.prepare('SELECT props FROM pages WHERE id=?').get(page.id).props).Note.rich_text[0].type, 'text');
  assert.deepEqual((await api('GET', '/api/terms/usage')).body.counts, {}, 'plus aucune utilisation');
  assert.equal((await api('POST', '/api/terms/migrate', { from: 'un', to: 'un' })).status, 400);
});

test('remise à zéro : retour à la liste d’origine', async () => {
  assert.equal((await api('DELETE', '/api/terms')).status, 200); assert.equal((await api('GET', '/api/terms')).body.custom, null);
});

test('ajouts livrés : fusion sans écraser, idempotente, liens et option sans remplacement automatique', async () => {
  const T = await import('../server/terms.js');
  const seed = { categories: [{ id: 'a', name: 'Alpha', color: '#ffffff' }, { id: 'n', name: 'Nouvelle', color: '#010203' }], terms: [
    { key: 'un', label: 'Un', cat: 'a', def: 'ECRASE', aliases: [] },
    { key: 'nv', label: 'Nouveau', cat: 'n', def: 'x — [intro](/#/page/1dce8a00-b982-4cdf-991a-fe342aa67f1a)', aliases: ['uno', 'Nouv'], noauto: true },
    { key: 'zz', label: 'UNO', cat: 'a', def: 'collision de nom', aliases: [] }] };
  const b = base1(), { out, added } = T.mergeSeed(seed, b);
  assert.equal(out.categories.find((c) => c.id === 'a').color, '#112233', 'catégorie existante intacte');
  assert.equal(out.terms.find((x) => x.key === 'un').def, 'premier', 'terme existant intact');
  assert.ok(!out.terms.some((x) => x.key === 'zz'), 'nom déjà pris par un synonyme : ignoré');
  const nv = out.terms.find((x) => x.key === 'nv'); assert.deepEqual(nv.aliases, ['Nouv']); assert.equal(nv.noauto, true);
  assert.equal(added.terms, 1); assert.equal(added.categories, 1);
  const again = T.mergeSeed(seed, out); assert.equal(again.added.terms, 0); assert.equal(again.added.categories, 0);
  const put = await api('PUT', '/api/terms', out); assert.equal(put.status, 200);
  const g = await api('GET', '/api/terms'); const k = g.body.custom.terms.find((x) => x.key === 'nv'); assert.equal(k.noauto, true); assert.match(k.def, /\/#\/page\//);
  const m = await api('POST', '/api/terms/merge', seed); assert.equal(m.status, 200); assert.equal(m.body.terms, 0);
});

test('mise à jour : les ajouts livrés sont appliqués une seule fois et une suppression ultérieure est respectée', async () => {
  const T = await import('../server/terms.js'); const { getSetting, setSetting } = await import('../server/db.js');
  await api('DELETE', '/api/terms'); setSetting('dw_terms_seeds', '[]');
  assert.equal(T.applySeeds(), true);
  const c = JSON.parse(getSetting('dw_terms', '')); const pac = c.terms.find((x) => x.key === 'pac');
  assert.ok(pac && /\/#\/page\/1dce8a00/.test(pac.def)); assert.equal(c.terms.find((x) => x.key === 'sites').noauto, true);
  assert.ok(c.terms.some((x) => x.key === 'archon'), 'termes d’origine conservés');
  c.terms = c.terms.filter((x) => x.key !== 'pac'); setSetting('dw_terms', JSON.stringify(c));
  assert.equal(T.applySeeds(), false); assert.ok(!JSON.parse(getSetting('dw_terms', '')).terms.some((x) => x.key === 'pac'));
});
