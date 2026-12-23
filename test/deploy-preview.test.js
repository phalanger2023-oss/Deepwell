import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.PUSH_QUIET = '0'; // les tests ne dépendent pas de l'heure réelle
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-prev-'));
const { parseReleases, previewNotes } = await import('../server/deploy.js');

test('lecture de releases.js (les vraies notes de DeepWell)', () => {
  const r = parseReleases(fs.readFileSync(new URL('../server/releases.js', import.meta.url), 'utf8'), false);
  assert.ok(r.length > 10); assert.equal(r[0].version, '3.2.2'); assert.equal(r[0].date, '2026-12-23');
  assert.ok(r[0].nouveautes.some((x) => /Absences des professeurs/.test(x)));
  assert.equal(r[1].version, '3.2.1'); assert.equal(r[1].date, '2026-12-18'); assert.ok(r[1].nouveautes.some((x) => /P\.CM\.S\./.test(x)));
  assert.equal(r[2].version, '3.2.0'); assert.ok(r[2].nouveautes.length >= 2 && r[2].nouveautes.some((x) => /Mettre à jour/.test(x)) && r[2].nouveautes.some((x) => /Alt\+J/.test(x))); assert.ok(r[2].corrections.length >= 1);
  assert.ok(r.every((x) => x.version && ['nouveautes', 'ameliorations', 'corrections'].every((k) => Array.isArray(x[k]))));
});
test('lecture de releases.py (format Python, guillemets doubles, échappements)', () => {
  const src = `"""doc"""\nRELEASES = [\n    {\n        "version": "2.0.0", "date": "2026-12-13",\n        "nouveautes": [\n            "Une \\"citation\\" et un ] crochet.",  # commentaire\n            "Deux",\n        ],\n        "ameliorations": [],\n        "corrections": ["Corrigé"],\n    },\n    {\n        "version": "1.9.1", "date": None,\n        "nouveautes": ["Ancien"], "ameliorations": [], "corrections": [],\n    },\n]\nVERSION = RELEASES[0]["version"]\n`;
  const r = parseReleases(src, true);
  assert.deepEqual(r.map((x) => x.version), ['2.0.0', '1.9.1']); assert.deepEqual(r[0].nouveautes, ['Une "citation" et un ] crochet.', 'Deux']);
  assert.deepEqual(r[0].corrections, ['Corrigé']); assert.equal(r[1].date, null); assert.deepEqual(r[1].nouveautes, ['Ancien']);
});
test('aperçu : seulement ce qui est nouveau par rapport à la version en ligne', async () => {
  const mk = (...v) => `export const RELEASES = [\n${v.map(([n, d, t]) => `  {\n    version: '${n}', date: '${d}',\n    nouveautes: ['${t}'],\n    ameliorations: [],\n    corrections: [],\n  },`).join('\n')}\n];`;
  const A = 'a'.repeat(40), B = 'b'.repeat(40), srcs = { [A]: mk(['3.1.0', '2026-12-01', 'vieux']), [B]: mk(['3.2.0', '2026-12-13', 'nouveau'], ['3.1.0', '2026-12-01', 'vieux']) };
  const f = async (url) => ({ ok: true, text: async () => srcs[url.split('/')[5]] });
  const p = await previewNotes('deepwell', { from: A, to: B, fetchImpl: f });
  assert.deepEqual(p.map((x) => x.version), ['3.2.0']); assert.deepEqual(p[0].nouveautes, ['nouveau']);
  assert.equal(await previewNotes('deepwell', { from: B, to: B, fetchImpl: f }), null, 'déjà à jour : pas d’aperçu');
  assert.equal(await previewNotes('deepwell', { from: 'c'.repeat(40), to: 'd'.repeat(40), fetchImpl: async () => ({ ok: false }) }), null, 'GitHub indisponible : pas d’aperçu, pas d’erreur');
});
