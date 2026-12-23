import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-test-abs-'));
const A = await import('../server/absences.js');
const VIDE = fs.readFileSync(new URL('./fixtures/crmt-vide.html', import.meta.url), 'utf8'); // vraie page de l'école (copie du 23/12/2026, aucune information)

// ATTENTION : le format d'une vraie absence n'est pas encore connu. Cette page est INVENTÉE pour tester la logique générale (lignes, classe, comparaison) ;
// la lecture précise (prof, heure, conséquence) sera vérifiée avec de vraies copies enregistrées par le collecteur.
const rows = (a) => (a.length ? `<table>${a.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>` : '<div class="divNoInfo">Aucune information disponible</div>');
const page = (today = [], next = []) => `<html><body><div id="header">CRMT</div><div id="informationsContent"><div class="divDay"><div class="divDayInfo">AUJOURD'HUI</div>${rows(today)}</div><div class="divDay"><div class="divDayInfo">JOURS SUIVANTS</div>${rows(next)}</div></div></body></html>`;
const mock = (...answers) => { let i = 0; A.setFetcher(async () => { const a = answers[Math.min(i++, answers.length - 1)]; return typeof a === 'number' ? new Response('err', { status: a }) : new Response(a, { status: 200 }); }); };

test('la vraie page vide : deux zones, aucune information', () => {
  const { lines, found } = A.htmlToLines(VIDE); assert.equal(found, true);
  const s = A.sectionsOf(lines);
  assert.deepEqual(s.map((x) => x.name), ['Aujourd’hui', 'Jours suivants']);
  assert.ok(s.every((x) => x.empty && x.lines.length === 0));
  assert.deepEqual(A.matchesOf(s, '5A6'), []);
});

test('reconnaissance de la classe : variantes acceptées, faux amis refusés', () => {
  const re = A.classRegex('5A6'), ok = (t) => re.test(t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase());
  for (const t of ['5A6', 'Classe 5a6 : M. Dupont', '5 A 6', '5-A-6', '(5A6)', '3A1, 5A6, 6B2']) assert.ok(ok(t), t);
  for (const t of ['15A6', '5A60', '5A', 'A6', '25A62', 'extra5a6x']) assert.ok(!ok(t), t);
  assert.equal(A.classRegex(''), null);
  assert.ok(A.classRegex('5A6, 6B2').test('6b2'));
});

test('conséquences repérées telles qu’écrites', () => {
  assert.deepEqual(A.consequencesOf('5A6 | M. Dupont | 10h05 | RA'), ['RA']);
  assert.deepEqual(A.consequencesOf('5A6 | Mme X | étude', 'cours supprimé'), ['ETUDE', 'COURS SUPPRIME']);
  assert.deepEqual(A.consequencesOf('5A6 | M. Y | AT'), ['AT']);
  assert.deepEqual(A.consequencesOf('SATURNE'), [], 'pas de faux positif au milieu d’un mot');
});

test('adresses : seules les adresses publiques sont acceptées', () => {
  assert.ok(A.safeUrl('https://crmt-herve.be/professeur/InformationsTv2/'));
  for (const u of ['http://localhost/x', 'https://127.0.0.1/', 'https://192.168.1.2/', 'ftp://crmt-herve.be/', 'https://user:pw@crmt-herve.be/', 'javascript:alert(1)', 'https://intranet/', 'https://x.local/', 'n’importe quoi']) assert.equal(A.safeUrl(u), null, u);
});

test('plage de lecture : jours d’école, 6 h 30 – 18 h 30', () => {
  assert.equal(A.inWindow(Date.parse('2027-01-13T10:00:00+01:00')), true);
  assert.equal(A.inWindow(Date.parse('2027-01-13T06:15:00+01:00')), false);
  assert.equal(A.inWindow(Date.parse('2027-01-13T19:00:00+01:00')), false);
  assert.equal(A.inWindow(Date.parse('2027-01-16T10:00:00+01:00')), false, 'samedi');
  assert.equal(A.inWindow(Date.parse('2026-12-23T10:00:00+01:00')), false, 'vacances de Noël');
});

let server, base, cookie = '', DB;
async function api(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'x-dw': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
}
before(async () => {
  const { app } = await import('../server/index.js'); DB = await import('../server/db.js');
  server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server?.close(); setTimeout(() => process.exit(0), 100).unref(); });
const reset = () => { DB.db.exec('DELETE FROM absence_snaps; DELETE FROM absence_alerts'); for (const k of ['absences_problem', 'absences_fails', 'absences_last_error', 'absences_class', 'absences_url', 'absences_on']) DB.db.prepare('DELETE FROM settings WHERE key=?').run(k); };
const alerts = () => DB.db.prepare('SELECT kind,text,seen,ctx FROM absence_alerts ORDER BY at, rowid').all();
const snaps = () => DB.db.prepare('SELECT COUNT(*) n FROM absence_snaps').get().n;

test('lecture : page vide, page identique (aucune copie en plus), nouvelle ligne de la classe', async () => {
  reset(); mock(VIDE, VIDE, page([['5A6', 'M. Dupont', '10h05-12h', 'RA']], [['3B2', 'Mme X', 'étude']]));
  let r = await A.checkNow(); assert.equal(r.ok, true); assert.equal(snaps(), 1); assert.equal(alerts().length, 0);
  r = await A.checkNow(); assert.equal(r.changed, false); assert.equal(snaps(), 1, 'texte identique : pas de nouvelle copie');
  r = await A.checkNow(); assert.equal(r.changed, true); assert.equal(r.added, 1, 'seule la 5A6 compte, pas la 3B2');
  const a = alerts(); assert.equal(a.length, 1); assert.equal(a[0].kind, 'new'); assert.match(a[0].text, /Dupont/); assert.deepEqual(JSON.parse(a[0].ctx).conseq, ['RA']); assert.equal(snaps(), 2);
});

test('lecture : une ligne déjà vue ne re-notifie pas ; un changement chez les autres classes non plus ; un retrait le même jour est signalé', async () => {
  reset(); const l = ['5A6', 'M. Dupont', '10h05-12h', 'RA'];
  mock(page([l]), page([l], [['3B2', 'Mme X', 'AT']]), page([], [['3B2', 'Mme X', 'AT']]));
  await A.checkNow(); assert.equal(alerts().length, 1);
  await A.checkNow(); assert.equal(alerts().length, 1, 'une autre classe change : aucune alerte');
  const r = await A.checkNow(); assert.equal(r.removed, 1);
  const a = alerts(); assert.equal(a[1].kind, 'removed'); assert.equal(a[1].seen, 0, 'retrait en cours de journée = alerte non lue');
});

test('lecture : au changement de jour, la ligne d’hier qui disparaît est classée comme lue, et passer de « Jours suivants » à « Aujourd’hui » ne re-notifie pas', async () => {
  reset(); const l = ['5A6', 'M. Dupont', '10h05', 'ÉTUDE'];
  mock(page([], [l]), page([l], []), page([], []));
  await A.checkNow(); assert.equal(alerts().length, 1);
  await A.checkNow(); assert.equal(alerts().length, 1, 'même ligne, autre zone : pas de doublon');
  DB.db.prepare('UPDATE absence_snaps SET at=at-86400000').run(); // la dernière copie date d'hier
  await A.checkNow(); const a = alerts(); assert.equal(a.length, 2); assert.equal(a[1].kind, 'removed'); assert.equal(a[1].seen, 1);
  assert.deepEqual(JSON.parse(a[0].ctx).conseq, ['ETUDE']);
});

test('problèmes : une seule alerte après 2 échecs, rien de plus ensuite, message de retour à la normale', async () => {
  reset(); mock(500, 500, 500, VIDE);
  await A.checkNow(); assert.equal(alerts().length, 0, 'un seul échec : pas d’alerte');
  await A.checkNow(); assert.equal(alerts().length, 1); assert.equal(alerts()[0].kind, 'problem');
  await A.checkNow(); assert.equal(alerts().length, 1, 'pas de répétition');
  const r = await A.checkNow(); assert.equal(r.ok, true); assert.equal(alerts().at(-1).kind, 'info');
  reset(); mock('<html><body>Maintenance</body></html>', '<html><body>Maintenance</body></html>');
  await A.checkNow(); const r2 = await A.checkNow(); assert.equal(r2.ok, false); assert.match(r2.error, /changé de forme/); assert.equal(alerts()[0].kind, 'problem');
  assert.equal(snaps(), 0, 'une page illisible ne remplace jamais la dernière bonne copie');
});

test('API : réservée à l’administrateur, lecture, marquer comme lu, réglages validés', async () => {
  reset(); assert.equal((await api('GET', '/api/absences')).status, 401);
  await api('POST', '/api/auth/register', { email: 'a@x.fr', password: 'motdepasse1', name: 'A' }); // premier compte = administrateur
  mock(page([['5A6', 'M. Dupont', '10h05', 'AT']]));
  const c = await api('POST', '/api/absences/check'); assert.equal(c.status, 200); assert.equal(c.body.added, 1);
  const g = await api('GET', '/api/absences'); assert.equal(g.status, 200);
  assert.equal(g.body.klass, '5A6'); assert.equal(g.body.unseen, 1); assert.equal(g.body.alerts.length, 1);
  assert.equal(g.body.sections[0].lines[0].mine, true); assert.equal(g.body.sections[1].empty, true);
  assert.equal((await api('GET', '/api/absences/badge')).body.unseen, 1);
  await api('POST', '/api/absences/seen'); assert.equal((await api('GET', '/api/absences/badge')).body.unseen, 0);
  assert.equal((await api('PUT', '/api/absences/settings', { url: 'http://localhost/x' })).status, 400);
  assert.equal((await api('PUT', '/api/absences/settings', { klass: '???' })).status, 400);
  const ok = await api('PUT', '/api/absences/settings', { klass: '6B2', enabled: false }); assert.equal(ok.status, 200); assert.equal(ok.body.klass, '6B2'); assert.equal(ok.body.enabled, false);
});
