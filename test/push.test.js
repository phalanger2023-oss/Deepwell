import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

process.env.PUSH_QUIET = '0'; // les tests ne dépendent pas de l'heure réelle
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-test-push-'));
const P = await import('../server/push.js');
const A = await import('../server/absences.js');
const I = await import('../server/appicons.js');

/** PNG minimal valide (carré uni) de la taille voulue. */
function png(n) {
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(t, 'latin1'), d])) >>> 0, 8 + d.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((n * 4 + 1) * n);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const dataUrl = (n) => `data:image/png;base64,${png(n).toString('base64')}`;

let server, base, cookie = '', cookie2 = '', DB;
async function api(method, url, body, ck = cookie) {
  const r = await fetch(base + url, { method, headers: { 'x-dw': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(ck ? { Cookie: ck } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get('set-cookie'); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j, cookie: set ? set.split(';')[0] : null, type: r.headers.get('content-type') };
}
before(async () => {
  const { app } = await import('../server/index.js'); DB = await import('../server/db.js');
  server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server?.close(); setTimeout(() => process.exit(0), 100).unref(); });

const sub = (n, host = 'fcm.googleapis.com') => ({ endpoint: `https://${host}/fcm/send/abcdefgh${n}`, keys: { p256dh: 'BPubKey' + n, auth: 'auth' + n } });

test('clés VAPID : créées une fois, gardées, publiques seulement côté navigateur', async () => {
  const a = P.vapid(), b = P.vapid(); assert.equal(a.pub, b.pub); assert.ok(a.pub.length > 60);
  assert.equal((await api('GET', '/api/push/key')).status, 401, 'connexion requise');
  const reg = await api('POST', '/api/auth/register', { email: 'a@x.fr', password: 'motdepasse1', name: 'A' }); cookie = reg.cookie;
  const k = await api('GET', '/api/push/key'); assert.equal(k.body.key, a.pub); assert.ok(!JSON.stringify(k.body).includes(a.priv));
});

test('abonnements : validation, doublon mis à jour, limite, retrait', async () => {
  assert.equal((await api('POST', '/api/push/subscribe', { subscription: { endpoint: 'http://x', keys: {} } })).status, 400);
  assert.equal((await api('POST', '/api/push/subscribe', { subscription: sub(1) })).status, 200);
  const again = await api('POST', '/api/push/subscribe', { subscription: sub(1) }); assert.equal(again.body.devices.length, 1, 'même appareil : pas de doublon');
  for (let i = 2; i <= 8; i++) assert.equal((await api('POST', '/api/push/subscribe', { subscription: sub(i) })).status, 200);
  assert.equal((await api('POST', '/api/push/subscribe', { subscription: sub(9) })).status, 400, '8 appareils au maximum');
  const rm = await api('POST', '/api/push/unsubscribe', { endpoint: sub(8).endpoint }); assert.equal(rm.body.devices.length, 7);
  DB.db.exec('DELETE FROM push_subs'); await api('POST', '/api/push/subscribe', { subscription: sub(1) });
});

test('envoi : contenu, appareil refusé (410) supprimé, panne passagère conservée', async () => {
  const calls = []; P.setSender(async (s, body, opts) => { calls.push({ s, body: JSON.parse(body), opts }); });
  const uid = DB.db.prepare('SELECT id FROM users').get().id;
  let r = await P.notifyUsers([uid], { title: 'T', body: 'B', tag: 'x', url: '/#/absences' }); assert.equal(r.sent, 1); assert.deepEqual(calls[0].body, { title: 'T', body: 'B', tag: 'x', url: '/#/absences' }); assert.equal(calls[0].opts.urgency, 'high');
  P.setSender(async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); });
  r = await P.notifyUsers([uid], { title: 'T' }); assert.equal(r.removed, 1); assert.equal(DB.db.prepare('SELECT COUNT(*) n FROM push_subs').get().n, 0);
  await api('POST', '/api/push/subscribe', { subscription: sub(1) });
  P.setSender(async () => { throw Object.assign(new Error('timeout'), { statusCode: 503 }); });
  r = await P.notifyUsers([uid], { title: 'T' }); assert.equal(r.failed, 1); assert.equal(DB.db.prepare('SELECT COUNT(*) n FROM push_subs').get().n, 1, 'panne passagère : l’appareil reste');
  assert.deepEqual(await P.notifyUsers([], { title: 'T' }), { sent: 0, removed: 0, failed: 0 });
});

test('essai : seulement vers mes appareils', async () => {
  const calls = []; P.setSender(async (s) => { calls.push(s.endpoint); });
  const t = await api('POST', '/api/push/test'); assert.equal(t.status, 200); assert.equal(t.body.sent, 1);
  DB.db.exec('DELETE FROM push_subs'); assert.equal((await api('POST', '/api/push/test')).status, 409);
  await api('POST', '/api/push/subscribe', { subscription: sub(1) });
});

const page = (rows) => `<html><body><div id="informationsContent"><div>AUJOURD'HUI</div>${rows.length ? `<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>` : '<div>Aucune information disponible</div>'}<div>JOURS SUIVANTS</div><div>Aucune information disponible</div></div></body></html>`;
test('absences → notification : une par catégorie, texte précis ; la vérification manuelle n’envoie rien', async () => {
  DB.db.exec('DELETE FROM absence_snaps; DELETE FROM absence_alerts');
  const sent = []; P.setSender(async (s, body) => { sent.push(JSON.parse(body)); });
  A.setFetcher(async () => new Response(page([['5A6', 'M. Dupont', '10h05-12h', 'RA']]), { status: 200 }));
  await A.checkNow({ notify: false }); assert.equal(sent.length, 0, 'vérification manuelle : pas de notification');
  DB.db.exec('DELETE FROM absence_snaps; DELETE FROM absence_alerts');
  await A.checkNow(); assert.equal(sent.length, 1);
  assert.equal(sent[0].title, 'Absence · 5A6'); assert.match(sent[0].body, /Dupont.*\(RA\)/); assert.equal(sent[0].url, '/#/absences'); assert.equal(sent[0].tag, 'abs-new');
  A.setFetcher(async () => new Response(page([['5A6', 'M. Dupont', '10h05-12h', 'RA'], ['5A6', 'Mme Martin', '13h-14h', 'AT'], ['5A6', 'M. Leroy', '14h', 'ÉTUDE']]), { status: 200 }));
  sent.length = 0; await A.checkNow(); assert.equal(sent.length, 1, 'deux nouvelles lignes = une seule notification'); assert.equal(sent[0].title, 'Absences · 5A6 (2)'); assert.match(sent[0].body, /Martin[\s\S]*Leroy/);
  A.setFetcher(async () => new Response(page([['5A6', 'M. Dupont', '10h05-12h', 'RA']]), { status: 200 }));
  sent.length = 0; await A.checkNow(); assert.equal(sent.length, 1); assert.equal(sent[0].tag, 'abs-removed');
  A.setFetcher(async () => new Response('x', { status: 500 }));
  sent.length = 0; await A.checkNow(); assert.equal(sent.length, 0); await A.checkNow(); assert.equal(sent.length, 1); assert.equal(sent[0].tag, 'abs-problem'); await A.checkNow(); assert.equal(sent.length, 1, 'problème signalé une seule fois');
  P.setSender(async () => { throw new Error('push en panne'); }); A.setFetcher(async () => new Response(page([['5A6', 'Nouveau', '9h', 'RA']]), { status: 200 }));
  DB.db.exec("UPDATE settings SET value='0' WHERE key='absences_problem'");
  const r = await A.checkNow(); assert.equal(r.ok, true, 'une panne des notifications ne bloque pas la lecture');
});

test('icônes de l’application : manifeste, envoi validé, fichiers servis, retour aux icônes de base', async () => {
  const m = await api('GET', '/manifest.webmanifest'); assert.equal(m.status, 200); assert.match(m.type, /manifest\+json/);
  assert.equal(m.body.display, 'standalone'); assert.equal(m.body.icons.length, 3); assert.ok(!m.body.icons[0].src.includes('?v='), 'sans icône personnalisée : pas de version');
  const def = await fetch(base + '/app-icon-192.png'); assert.equal(def.status, 200); const defBuf = Buffer.from(await def.arrayBuffer());
  const ok = { sig: 'abc123', icons: { '192': dataUrl(192), '512': dataUrl(512), 'maskable-512': dataUrl(512) } };
  assert.equal((await api('PUT', '/api/appicons', { ...ok, icons: { ...ok.icons, '192': dataUrl(512) } })).status, 400, 'mauvaise taille');
  assert.equal((await api('PUT', '/api/appicons', { ...ok, icons: { ...ok.icons, '512': 'data:image/png;base64,AAAA' } })).status, 400, 'pas un PNG');
  assert.equal((await api('PUT', '/api/appicons', { ...ok, icons: { ...ok.icons, '512': 'data:text/html;base64,AAAA' } })).status, 400);
  assert.equal(I.sig(), '', 'un envoi refusé ne change rien');
  assert.equal((await api('PUT', '/api/appicons', ok)).status, 200); assert.equal(I.sig(), 'abc123');
  const mine = Buffer.from(await (await fetch(base + '/app-icon-192.png')).arrayBuffer()); assert.deepEqual(mine, png(192)); assert.notDeepEqual(mine, defBuf);
  assert.match((await api('GET', '/manifest.webmanifest')).body.icons[1].src, /\?v=abc123/);
  assert.equal((await api('GET', '/api/appicons')).body.sig, 'abc123');
  assert.equal((await api('DELETE', '/api/appicons')).status, 200);
  assert.deepEqual(Buffer.from(await (await fetch(base + '/app-icon-192.png')).arrayBuffer()), defBuf, 'retour à l’icône de base');
});

test('icônes : réservées à l’administrateur', async () => {
  const bob = await api('POST', '/api/auth/register', { email: 'b@x.fr', password: 'motdepasse1', name: 'B' });
  if (bob.status === 200 && bob.cookie) { assert.equal((await api('PUT', '/api/appicons', { sig: 'x' }, bob.cookie)).status, 403); assert.equal((await api('GET', '/api/absences', null, bob.cookie)).status, 403); }
  assert.equal((await api('PUT', '/api/appicons', { sig: 'x' }, '')).status, 401);
});

test('heures calmes : rien avant 7 h un jour de cours (retenu puis envoyé à 7 h, la plus récente par sujet), sauf changement d’horaire ; libre le week-end et en congé', async () => {
  const admin = DB.db.prepare('SELECT id FROM users LIMIT 1').get()?.id || (() => { DB.db.prepare("INSERT INTO users(id,email,name,role,password_hash,created_at) VALUES('adm','a@x.fr','A','admin','x',?)").run(Date.now()); return 'adm'; })();
  DB.db.prepare("INSERT OR IGNORE INTO push_subs(id,user_id,endpoint,p256dh,auth,label,created_at) VALUES('sq',?,'https://push.test/quiet','k','a','Tél',?)").run(admin, Date.now());
  const out = []; P.setSender(async (sub, body) => { out.push(JSON.parse(body)); });
  process.env.PUSH_QUIET = '1';
  try {
    const at = (s) => Date.parse(s);
    P.setClock(() => at('2026-12-18T03:30:00+01:00')); // vendredi, jour de cours, 3 h 30
    assert.equal(await P.isQuiet(), true);
    const r1 = await P.notifyUsers([admin], { title: 'Disque', body: 'a', tag: 'srv-disk' }); assert.equal(r1.held, 1); assert.equal(out.length, 0);
    const nOf = (t) => out.filter((m) => m.title === t).length; // (plusieurs appareils peuvent exister dans ce fichier de test)
    await P.notifyUsers([admin], { title: 'Disque (2)', body: 'b', tag: 'srv-disk' });
    const r3 = await P.notifyUsers([admin], { title: 'Cours supprimé', body: '5A6', tag: 'abs-new' }, { bypassQuiet: true }); assert.ok(r3.sent >= 1, 'changement d’horaire : tout de suite'); assert.ok(nOf('Cours supprimé') >= 1); assert.equal(nOf('Disque') + nOf('Disque (2)'), 0);
    assert.equal(await P.releaseHeld(), 0, 'toujours la nuit : rien ne part'); assert.equal(nOf('Disque (2)'), 0);
    P.setClock(() => at('2026-12-18T07:00:00+01:00')); assert.equal(await P.isQuiet(), false);
    assert.equal(await P.releaseHeld(), 1, 'une seule notification par sujet'); assert.ok(nOf('Disque (2)') >= 1); assert.equal(nOf('Disque'), 0);
    assert.equal(await P.releaseHeld(), 0);
    // boîte de notifications (cloche) : une ligne par message à sa création (retenu ou non), pas de doublon à l'envoi différé, l'essai n'y figure pas
    const inbox = (tag) => DB.db.prepare('SELECT * FROM notifications WHERE user_id=? AND tag=?').all(admin, tag);
    assert.equal(inbox('srv-disk').length, 2, 'les deux messages retenus sont dans la boîte, une seule fois chacun'); assert.equal(inbox('abs-new').length >= 1, true);
    await P.notifyUsers([admin], { title: 'Essai', body: 'x', tag: 'dw-test', url: '/' }, { bypassQuiet: true }); assert.equal(inbox('dw-test').length, 0);
    assert.equal(inbox('srv-disk')[0].url, '/'); P.markInboxSeen('srv-', admin); assert.equal(inbox('srv-disk').every((n) => n.seen === 1), true); assert.equal(inbox('abs-new').every((n) => n.seen === 0), true);
    P.setClock(() => at('2026-12-19T03:30:00+01:00')); assert.equal(await P.isQuiet(), false, 'samedi');
    P.setClock(() => at('2026-12-23T03:30:00+01:00')); assert.equal(await P.isQuiet(), false, 'congés d’hiver');
    P.setClock(() => at('2026-12-18T22:30:00+01:00')); assert.equal(await P.isQuiet(), false, 'le soir');
  } finally { process.env.PUSH_QUIET = '0'; P.setClock(null); }
});
