import test from 'node:test';
import assert from 'node:assert/strict';
import { aiImpact, AI_DEFAULTS } from '../server/stats.js';

test('impact IA : temps économisé, cumuls et moyennes évolutives', () => {
  const labels = ['2026-12-01', '2026-12-02', '2026-12-03'];
  const r = aiImpact([{ date: '2026-12-01', nouveautes: 1, ameliorations: 0, corrections: 0 }, { date: '2026-12-03', nouveautes: 0, ameliorations: 0, corrections: 2 }], ['2026-12-03'], AI_DEFAULTS, labels, '2026-12-01');
  assert.deepEqual(r.hours, [5.6, 0, 1.4 + 10 / 60].map((x) => Math.round(x * 100) / 100)); // 6−0,4 ; rien ; 2×(0,75−0,05) + déploiement
  assert.deepEqual(r.cumHours, [5.6, 5.6, 7.2]);
  assert.equal(r.avgPerDay[0], 5.6); assert.equal(r.avgPerDay[1], 2.8); assert.equal(r.avgPerDay[2], 2.39); // cumul ÷ jours depuis le début : la moyenne évolue
  assert.equal(r.totals.items, 3); assert.equal(r.totals.deploys, 1);
  assert.equal(r.totals.energyKwh, 0.05); // 40 Wh + 2×5 Wh
  assert.equal(r.totals.co2kg, Math.round(0.05 * AI_DEFAULTS.gridGPerKwh / 1000 * 100) / 100);
  assert.equal(r.totals.waterL, Math.round(0.05 * 1.8 * 10) / 10);
  assert.equal(r.totals.hoursSaved, 7.2);
});
test('impact IA : début avant la période, période vide', () => {
  const r = aiImpact([{ date: '2026-11-01', nouveautes: 1, ameliorations: 0, corrections: 0 }], [], AI_DEFAULTS, ['2026-12-01', '2026-12-02'], '2026-11-01');
  assert.equal(r.cumHours[0], 5.6); assert.equal(r.hours[0], 0); assert.equal(r.items[1], 0);
  assert.ok(r.avgPerDay[1] <= r.avgPerDay[0]); // sans nouvelle entrée la moyenne par jour baisse
});
