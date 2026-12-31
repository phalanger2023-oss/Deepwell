import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-test-proj-'));
const P = await import('../server/projects.js');
const DB = await import('../server/db.js');
const { db } = DB;
db.prepare("INSERT INTO users(id,email,name,password_hash,role,created_at) VALUES('u1','a@x.fr','A','x','admin',1)").run();
const user = { id: 'u1', role: 'admin' };
const spec = {
  title: 'Chaîne YouTube', icon: '🎬', summary: 'Lancer **la chaîne** avec 10 vidéos', status: 'En cours', start: '2027-01-05', end: '2027-06-30',
  milestones: [{ title: 'Script vidéo 1', date: '2027-01-20', notes: 'premier jet' }, { title: 'Tournage', date: '2027-01-10', time: '14:30', notify: [0] }],
  sections: [{ title: 'Idées', text: 'Rester simple', items: ['cuisine rapide', { todo: 'acheter micro', checked: true }, { t: 'quote', text: 'citation' }] }, { title: 'Vide' }],
  links: [{ label: 'Studio', url: 'https://studio.youtube.com' }], notes: 'ligne 1\nligne 2',
};

test('création : page sous « PA projet », blocs en colonnes, jalons triés', () => {
  const r = P.createProject(user, spec);
  assert.equal(r.hub.title, 'PA projet');
  assert.deepEqual(r.milestones.map((m) => m.title), ['Tournage', 'Script vidéo 1']);
  assert.equal(r.milestones[0].time, '14:30');
  const types = db.prepare('SELECT type FROM blocks WHERE page_id=?').all(r.id).map((b) => b.type);
  for (const t of ['callout', 'column_list', 'column', 'divider', 'heading_1', 'heading_2', 'to_do', 'bulleted_list_item', 'quote']) assert.ok(types.includes(t), t);
  const hubBlocks = db.prepare("SELECT content FROM blocks WHERE page_id=? AND type='child_page'").all(r.hub.id);
  assert.equal(hubBlocks.length, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM projects').get().n, 1);
});

test('doublon refusé (409), « replace » réécrit sans recréer la page', () => {
  assert.throws(() => P.createProject(user, spec), (e) => !!(e.status === 409 && e.id));
  const first = db.prepare("SELECT id FROM pages WHERE title='Chaîne YouTube'").get().id;
  const r = P.createProject(user, { ...spec, milestones: [{ title: 'Seul', date: '2027-02-01' }] }, { replace: true });
  assert.equal(r.id, first); assert.equal(r.replaced, true); assert.equal(r.milestones.length, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM pages WHERE title='Chaîne YouTube'").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM blocks WHERE page_id=? AND type='child_page'").get(r.hub.id).n, 1);
});

test('validation : date, heure, délais', () => {
  assert.throws(() => P.createProject(user, { title: 'X', milestones: [{ title: 'a', date: '2027-02-30' }] }), /AAAA-MM-JJ/);
  assert.throws(() => P.createProject(user, { title: 'X', milestones: [{ title: 'a', date: '2027-02-10', time: '25:00' }] }), /HH:MM/);
  assert.throws(() => P.createProject(user, { title: 'X', notify: [-1] }), /notify/);
  assert.throws(() => P.createProject(user, { title: '' }), /obligatoire/);
});

test('ajout de jalons après le dernier jalon', () => {
  const id = db.prepare("SELECT id FROM pages WHERE title='Chaîne YouTube'").get().id;
  const ev = P.addMilestones(user, id, [{ title: 'Publication', date: '2027-03-01' }]);
  assert.deepEqual(ev.map((e) => e.title), ['Seul', 'Publication']);
  const kinds = db.prepare("SELECT type FROM blocks WHERE page_id=? AND parent_id IS NULL ORDER BY position").all(id).map((b) => b.type);
  const li = kinds.lastIndexOf('to_do'); assert.ok(kinds.slice(0, li).includes('heading_1')); assert.notEqual(kinds[li + 1], 'to_do');
});

test('heure de Bruxelles : été et hiver', () => {
  assert.equal(new Date(P.zonedMs('2027-01-10', '08:00')).toISOString(), '2027-01-10T07:00:00.000Z');
  assert.equal(new Date(P.zonedMs('2027-07-10', '08:00')).toISOString(), '2027-07-10T06:00:00.000Z');
});

test('rappels : 7 j, veille, jour J ; une seule fois ; coché ou passé = silence', async () => {
  const id = db.prepare("SELECT id FROM pages WHERE title='Chaîne YouTube'").get().id;
  const calls = []; const send = async (u, p) => { calls.push(p); return { sent: 1 }; };
  const at = (d, hm) => P.zonedMs(d, hm);
  // « Seul » = 2027-02-01 ; « Publication » = 2027-03-01
  assert.equal((await P.projectSweep({ at: at('2027-01-24', '07:59'), send })).length, 0);
  let s = await P.projectSweep({ at: at('2027-01-25', '08:05'), send });
  assert.equal(s.length, 1); assert.match(calls[0].body, /Dans 7 jours/); assert.equal(calls[0].url, `/#/page/${id}`);
  assert.equal((await P.projectSweep({ at: at('2027-01-25', '09:00'), send })).length, 0, 'jamais deux fois');
  s = await P.projectSweep({ at: at('2027-01-31', '08:00'), send }); assert.match(calls[1].body, /C’est demain/);
  s = await P.projectSweep({ at: at('2027-02-01', '08:00'), send }); assert.match(calls[2].body, /C’est aujourd’hui/);
  // coché → silence
  const row = db.prepare("SELECT id, content FROM blocks WHERE page_id=? AND type='to_do' AND content LIKE '%Publication%'").get(id);
  const c = JSON.parse(row.content); c.checked = true; db.prepare('UPDATE blocks SET content=? WHERE id=?').run(JSON.stringify(c), row.id);
  const n = calls.length; await P.projectSweep({ at: at('2027-02-22', '08:00'), send }); await P.projectSweep({ at: at('2027-02-28', '08:00'), send }); await P.projectSweep({ at: at('2027-03-01', '08:00'), send });
  assert.equal(calls.length, n);
  // jalon passé depuis longtemps : rien (et pas de rafale à la création)
  assert.equal((await P.projectSweep({ at: at('2027-05-01', '08:00'), send })).length, 0);
});

test('jalon avec heure : rappel du jour à l’heure dite ; délais propres au jalon', async () => {
  const id = db.prepare("SELECT id FROM pages WHERE title='Chaîne YouTube'").get().id;
  P.addMilestones(user, id, [{ title: 'Appel', date: '2028-05-10', time: '14:30', notify: [0] }]);
  const calls = []; const send = async (u, p) => { calls.push(p); return {}; };
  await P.projectSweep({ at: P.zonedMs('2028-05-10', '08:00'), send }); assert.equal(calls.length, 0);
  await P.projectSweep({ at: P.zonedMs('2028-05-10', '14:31'), send }); assert.equal(calls.length, 1); assert.match(calls[0].body, /14 h 30/);
});

test('page supprimée : plus de projet suivi', () => {
  const id = db.prepare("SELECT id FROM pages WHERE title='Chaîne YouTube'").get().id;
  db.prepare('DELETE FROM pages WHERE id=?').run(id);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM projects').get().n, 0);
});
