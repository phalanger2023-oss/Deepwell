import test from 'node:test';
import assert from 'node:assert/strict';
import { locate } from '../server/geo.js';

test('adresse privée : réseau local', () => assert.equal(locate('192.168.1.5').label, 'Réseau local'));
test('adresse invalide : vide, sans erreur', () => { const l = locate('999.1.1.1'); assert.equal(l.label, ''); });
test('ville et fournisseur d’accès renseignés pour une adresse publique', () => {
  const l = locate('109.88.10.10');
  assert.ok(l.city && /Belgique/.test(l.label), JSON.stringify(l));
  assert.ok(l.isp, 'fournisseur d’accès attendu');
});
test('serveur / VPN repéré (le lieu est celui du centre de données)', () => assert.ok(locate('8.8.8.8').kind));
test('IPv6 et ::ffff: acceptés', () => { assert.ok(locate('::ffff:94.224.5.5').label); assert.ok(locate('2a01:e0a:1:1::1').label); });
