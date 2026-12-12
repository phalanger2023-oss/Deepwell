import test from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateIp, parseMeta, linkMeta } from '../server/linkmeta.js';

test('adresses privées refusées', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.5', '172.16.0.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1', '100.64.0.1']) assert.ok(isPrivateIp(ip), ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700::1111']) assert.ok(!isPrivateIp(ip), ip);
});
test('extraction titre, site, description, icône', () => {
  const m = parseMeta('<head><meta property="og:title" content="Ma page &amp; test"><meta property="og:site_name" content="Site Demo"><meta name="description" content="Une description."><link rel="shortcut icon" href="/i.png"></head>', 'https://ex.org/a/b');
  assert.deepEqual(m, { title: 'Ma page & test', site: 'Site Demo', description: 'Une description.', icon: 'https://ex.org/i.png' });
  assert.equal(parseMeta('<title> Seul  titre </title>', 'https://x.y').title, 'Seul titre');
});
test('localhost et réseau interne ne sont jamais contactés', async () => {
  for (const u of ['http://127.0.0.1:1/', 'http://localhost/', 'http://169.254.169.254/latest', 'http://[::1]/']) { const d = await linkMeta(u); assert.ok(d.error, u); assert.equal(d.title, ''); }
});
