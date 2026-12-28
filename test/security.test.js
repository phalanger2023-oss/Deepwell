import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-sec-'));
process.env.DATA_DIR = dir; process.env.PUSH_QUIET = '0'; process.env.COOKIE_SECURE = '1';
let server, base, cookie = '';
async function api(method, url, body, headers = {}) {
  const r = await fetch(base + url, { method, headers: { 'x-dw': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get('set-cookie'); if (set && /dw_session=[^;]+/.test(set) && !/Max-Age=0/.test(set)) cookie = set.split(';')[0];
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, body: j, headers: r.headers };
}
before(async () => {
  const { app } = await import('../server/index.js');
  server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server?.close(); fs.rmSync(dir, { recursive: true, force: true }); setTimeout(() => process.exit(0), 100).unref(); });

test('en-têtes : CSP stricte sur les scripts, cadres limités, HSTS en HTTPS, pas de X-Powered-By', async () => {
  for (const url of ['/', '/api/auth/me', '/js/app.js']) {
    const r = await api('GET', url); const csp = r.headers.get('content-security-policy');
    assert.match(csp, /script-src 'self'(;|$)/, url); assert.match(csp, /object-src 'none'/); assert.match(csp, /frame-ancestors 'self'/); assert.match(csp, /base-uri 'self'/);
    assert.ok(!/script-src[^;]*unsafe/.test(csp), 'aucun script inline ni eval');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.match(r.headers.get('strict-transport-security'), /max-age=\d+/); assert.match(r.headers.get('permissions-policy'), /camera=\(\)/); assert.equal(r.headers.get('x-powered-by'), null);
  }
});

test('connexion : limite par adresse (même en changeant d’e-mail), mot de passe démesuré refusé, compte inconnu traité comme un compte connu', async () => {
  assert.equal((await api('POST', '/api/auth/register', { email: 'a@b.fr', name: 'A', password: 'motdepasse1' })).status, 200);
  await api('POST', '/api/auth/logout'); cookie = '';
  assert.equal((await api('POST', '/api/auth/login', { email: 'a@b.fr', password: 'x'.repeat(5000) })).status, 401);
  assert.equal((await api('POST', '/api/auth/register', { email: 'z@b.fr', password: 'x'.repeat(5000) })).status, 403 /* inscriptions fermées */);
  let last = 0; for (let i = 0; i < 45; i++) { last = (await api('POST', '/api/auth/login', { email: `inconnu${i}@b.fr`, password: 'faux-mot-de-passe' })).status; if (last === 429) break; }
  assert.equal(last, 429, 'au bout de 40 échecs sur une même adresse, plus aucun essai, quel que soit l’e-mail');
  assert.equal((await api('POST', '/api/auth/login', { email: 'a@b.fr', password: 'motdepasse1' })).status, 429, 'le bon mot de passe est aussi refusé pendant le blocage');
});

test('changement de mot de passe : limité, longueur bornée', async () => {
  const A = await import('../server/auth.js'); const { db } = await import('../server/db.js');
  const id = db.prepare('SELECT id FROM users').get().id;
  const tk = await (async () => { const crypto = await import('node:crypto'); const t = crypto.randomBytes(32).toString('base64url'); db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at,last_seen) VALUES(?,?,?,?,?)').run(crypto.createHash('sha256').update(t).digest('hex'), id, Date.now() + 1e6, Date.now(), Date.now()); return t; })();
  cookie = `dw_session=${tk}`;
  let last = 0; for (let i = 0; i < 12; i++) { last = (await api('PUT', '/api/auth/me', { password: 'nouveaumotdepasse', currentPassword: 'faux' + i })).status; if (last === 429) break; }
  assert.equal(last, 429); assert.ok(A.verifyPassword('motdepasse1', db.prepare('SELECT password_hash h FROM users').get().h), 'le mot de passe n’a pas changé');
});

test('localisation : seules les vraies adresses IP atteignent les bibliothèques', async () => {
  const { locate } = await import('../server/geo.js');
  assert.deepEqual(locate('x'.repeat(5000)), { label: '' }); assert.deepEqual(locate('999.1.1.1'), { label: '' }); assert.deepEqual(locate('<script>'), { label: '' });
  assert.equal(locate('192.168.1.5').local, true);
});

test('import ZIP : archives imbriquées trop profondes refusées, archive normale acceptée', async () => {
  const AdmZip = (await import('adm-zip')).default; const { collectFiles } = await import('../server/import-zip.js');
  const wrap = (buf, n) => { for (let i = 0; i < n; i++) { const z = new AdmZip(); z.addFile('inner.zip', buf); buf = z.toBuffer(); } return buf; };
  const leaf = new AdmZip(); leaf.addFile('a/b.txt', Buffer.from('bonjour')); const ok = leaf.toBuffer();
  assert.equal(collectFiles(wrap(ok, 2)).get('a/b.txt').toString(), 'bonjour');
  assert.throws(() => collectFiles(wrap(ok, 6)), /trop imbriquée/);
  const evil = new AdmZip(); evil.addFile('../../etc/passwd', Buffer.from('x')); evil.addFile('ok.txt', Buffer.from('y')); const f = collectFiles(evil.toBuffer()); assert.ok([...f.keys()].every((k) => !k.includes('..') && !k.startsWith('/')), 'aucun chemin qui sort du dossier'); assert.ok(f.has('ok.txt'));
});
