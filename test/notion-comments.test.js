import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-nc-'));
process.env.PUSH_QUIET = '0'; // les tests ne dépendent pas de l'heure réelle
process.env.DATA_DIR = dir; process.env.NOTION_MIN_GAP_MS = '0';

let server, base, cookie = '', notion, nbase, denyAll = false;
async function api(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'x-dw': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, body: j };
}
const cm = (id, disc, text, who = 'Alice') => ({ id, discussion_id: disc, created_time: '2026-05-01T10:00:00.000Z', last_edited_time: '2026-05-01T10:00:00.000Z', created_by: { name: who }, rich_text: [{ plain_text: text }] });
const DATA = { 'page-n1': [cm('c1', 'd1', 'Premier'), cm('c2', 'd1', 'Réponse', 'Bob'), cm('c3', 'd2', 'Autre fil')], 'blk-n1': [cm('c4', 'd3', 'Sur le bloc')], 'blk-n2': [cm('c5', 'd4', 'Bloc modifié')] };
const NP = (id, title) => ({ object: 'page', id, properties: { Name: { type: 'title', title: [{ plain_text: title }] } } });
const PAGES = [NP('page-n1', 'IMPORTÉE'), NP('page-n2', 'Doublon'), NP('page-n3', 'Absente de DeepWell')];
const BLOCKS = { 'page-n1': [{ id: 'blk-n1', type: 'paragraph', paragraph: { rich_text: [{ plain_text: 'Du texte' }] } }, { id: 'blk-n2', type: 'paragraph', paragraph: { rich_text: [{ plain_text: 'Texte qui a changé' }] } }] };

before(async () => {
  notion = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    res.setHeader('content-type', 'application/json');
    if (denyAll && u.pathname.endsWith('/comments')) { res.statusCode = 403; return res.end(JSON.stringify({ message: 'Insufficient permissions for this endpoint: comment read' })); }
    if (u.pathname.endsWith('/search')) return res.end(JSON.stringify({ results: PAGES, has_more: false }));
    const kids = u.pathname.match(/blocks\/([^/]+)\/children/); if (kids) return res.end(JSON.stringify({ results: BLOCKS[kids[1]] || [], has_more: false }));
    const md = u.pathname.match(/pages\/([^/]+)\/markdown/); if (md) return res.end(JSON.stringify({ object: 'page_markdown', markdown: md[1] === 'page-n1' ? 'Du <span discussion-urls="discussion://page-n1/blk-n1/d3">texte</span>\n\nAutre' : '' }));
    const id = u.searchParams.get('block_id');
    res.end(JSON.stringify({ results: DATA[id] || [], has_more: false }));
  });
  await new Promise((r) => notion.listen(0, '127.0.0.1', r));
  process.env.NOTION_API_URL = `http://127.0.0.1:${notion.address().port}/v1`;
  const { app } = await import('../server/index.js');
  server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await api('POST', '/api/auth/register', { email: 'a@b.fr', name: 'A', password: 'motdepasse1' })).status, 200);
});
after(() => { server?.close(); notion?.close(); fs.rmSync(dir, { recursive: true, force: true }); });

async function waitJob(id) { for (let i = 0; i < 100; i++) { const j = (await api('GET', '/api/import/' + id)).body; if (j.status !== 'running') return j; await new Promise((r) => setTimeout(r, 50)); } throw new Error('délai'); }

test('commentaires Notion rattachés par nom aux pages existantes', async () => {
  const { db, now } = await import('../server/db.js');
  const u = db.prepare('SELECT id FROM users').get(), t = now();
  const P = db.prepare("INSERT INTO pages(id,owner_id,kind,title,created_at,updated_at) VALUES(?,?,'page',?,?,?)");
  P.run('p1', u.id, 'Importée', t, t); P.run('d1', u.id, 'doublon', t, t); P.run('d2', u.id, 'Doublon ', t, t);
  db.prepare("INSERT INTO blocks(id,page_id,type,content,text,position,created_at,updated_at) VALUES('b1','p1','paragraph','{}','Du texte',0,?,?)").run(t, t);

  // commentaire identique déjà présent (saisi à la main / ancien import) : ne doit pas être dupliqué
  db.prepare("INSERT INTO comments(id,page_id,block_id,parent_id,author_id,author_name,body,quote,resolved,created_at,updated_at) VALUES('loc1','p1',NULL,NULL,NULL,'alice','Premier','',0,?,?)").run(t, t);
  let r = await api('POST', '/api/import/notion-comments', { token: 'secret_x' }); assert.equal(r.status, 200);
  let j = await waitJob(r.body.id); assert.equal(j.status, 'done', j.error);
  let rows = db.prepare("SELECT * FROM comments WHERE page_id='p1'").all();
  assert.equal(rows.length, 3, 'page retrouvée par son nom malgré casse et accents');
  assert.equal(j.counts.merged, 1); assert.equal(rows.find((x) => x.id === 'loc1').notion_id, 'c1', 'doublon rattaché, pas recréé');
  const c1 = rows.find((x) => x.notion_id === 'c1'), c2 = rows.find((x) => x.notion_id === 'c2');
  assert.equal(c1.parent_id, null); assert.equal(c2.parent_id, c1.id); assert.equal(c2.author_name, 'Bob');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM comments WHERE page_id IN ('d1','d2')").get().c, 0, 'nom en double : on ne devine pas');
  assert.equal(j.counts.missing, 1); assert.ok(j.log.some((l) => /plusieurs pages DeepWell/.test(l)));

  r = await api('POST', '/api/import/notion-comments', { token: 'secret_x', blocks: true }); j = await waitJob(r.body.id);
  rows = db.prepare("SELECT * FROM comments WHERE page_id='p1'").all(); assert.equal(rows.length, 5);
  assert.equal(rows.find((x) => x.notion_id === 'c4').block_id, 'b1', 'bloc retrouvé par son texte');
  const c5 = rows.find((x) => x.notion_id === 'c5'); assert.equal(c5.block_id, null); assert.equal(c5.quote, 'Texte qui a changé', 'bloc introuvable : sur la page, texte cité');
  assert.equal(j.counts.skipped, 3);
  const c4 = rows.find((x) => x.notion_id === 'c4'); assert.equal(c4.quote, 'texte', 'texte exactement commenté'); assert.equal(c4.anchor, 3, 'position du mot dans le bloc'); assert.equal(j.counts.highlighted, 1);
  // commentaire déjà importé sans plage : relancer le complète, sans rien dupliquer
  db.prepare("UPDATE comments SET anchor=NULL, quote='Du texte' WHERE notion_id='c4'").run();
  r = await api('POST', '/api/import/notion-comments', { token: 'secret_x', blocks: true }); j = await waitJob(r.body.id);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM comments WHERE page_id='p1'").get().c, 5);
  const c4b = db.prepare("SELECT * FROM comments WHERE notion_id='c4'").get(); assert.equal(c4b.anchor, 3); assert.equal(c4b.quote, 'texte'); assert.equal(j.counts.anchored, 1);

  denyAll = true; r = await api('POST', '/api/import/notion-comments', { token: 'secret_x' }); j = await waitJob(r.body.id);
  assert.equal(j.status, 'error'); assert.match(j.error, /Lire les commentaires/); denyAll = false;
  assert.equal((await api('POST', '/api/import/notion-comments', {})).status, 400);
});

test('lecture du texte commenté dans le markdown Notion', async () => {
  const { parseDiscussionSpans } = await import('../server/import-notion.js');
  const m = parseDiscussionSpans('A <span discussion-urls="discussion://p/b/AAAA-1111">un **mot**</span> et <span color="red"><span discussion-urls="discussion://p/b/c2,discussion://p/b/c3">deux [liens](http://x) \\* ok</span></span> <span color="blue">sans fil</span>');
  assert.equal(m.get('aaaa1111'), 'un mot'); assert.equal(m.get('c2'), 'deux liens * ok'); assert.equal(m.get('c3'), 'deux liens * ok'); assert.equal(m.size, 3);
  assert.equal(parseDiscussionSpans('').size, 0);
});
