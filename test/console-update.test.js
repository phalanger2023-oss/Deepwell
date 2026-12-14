import test from 'node:test';
import assert from 'node:assert/strict';
import { appsToUpdate, consoleUpdate } from '../public/js/consoleupdate.js';

const st = (o) => ({ apps: { deepwell: { label: 'DeepWell', deployed: 'a', remote: { sha: 'b' }, up_to_date: false, ...o.deepwell }, pdm: { label: 'PDM', deployed: 'c', remote: { sha: 'd' }, up_to_date: false, ...o.pdm } } });

test('/update all : seules les applis en retard, PDM avant DeepWell', () => {
  assert.deepEqual(appsToUpdate(st({})).map((x) => x.app), ['pdm', 'deepwell']);
  assert.deepEqual(appsToUpdate(st({ pdm: { up_to_date: true } })).map((x) => x.app), ['deepwell']);
  assert.deepEqual(appsToUpdate(st({ pdm: { up_to_date: true }, deepwell: { up_to_date: true } })), []);
  assert.deepEqual(appsToUpdate(st({ deepwell: { remote: null } })).map((x) => x.app), ['pdm']); // GitHub injoignable : on ne touche pas
});
test('/update all : réservé à l’administrateur (sinon la commande « n’existe pas »)', async () => {
  const said = [];
  assert.equal(await consoleUpdate('all oui', (t) => said.push(t), { role: 'user' }), true);
  assert.deepEqual(said, ['commande inconnue.']);
  const none = []; await consoleUpdate('all', (t) => none.push(t), null); assert.deepEqual(none, ['commande inconnue.']);
});
