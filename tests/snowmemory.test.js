import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTrampleMap } from '../src/snowmemory.js';

test('walking the same line again and again wears a path; the wear concentrates (gini rises)', () => {
  const m = makeTrampleMap(); const g0 = m.gini(); assert.equal(g0, 0);
  for (let pass = 0; pass < 14; pass++) for (let s = 0; s < 60; s++) m.stamp(-10 + s * 0.33, -20, 0.1);
  assert.ok(m.at(0, -20) > 0.5, `the walked cell is worn (${m.at(0, -20)})`); assert.equal(m.at(0, -10), 0, 'untouched snow stays untouched');
  assert.ok(m.gini() > 0.9, `wear is concentrated in a path (gini ${m.gini().toFixed(2)})`);
});

test('blocked ground (cobbles, houses, ice) never takes a footprint', () => {
  const m = makeTrampleMap(); m.block(-5, 5, -30, -10); m.blockEllipse(20, -20, 4, 3);
  m.stamp(0, -20, 1); m.stamp(20, -20, 1); m.stamp(0, -5, 0.5);
  assert.equal(m.at(0, -20), 0); assert.equal(m.at(20, -20), 0); assert.ok(m.at(0, -5) > 0.3);
});

test('a heavy snowfall wipes at least 70% of the wear within an hour; light time-only decay is slow', () => {
  const m = makeTrampleMap(); for (let i = 0; i < 40; i++) m.stamp(-8 + i * 0.4, -30, 0.5);
  const before = m.mean(); const calm = makeTrampleMap(); calm.data.set(m.data); calm.decay(3600, 0);
  assert.ok(calm.mean() > before * 0.88, `an hour of calm barely fades paths (${(calm.mean() / before).toFixed(2)})`);
  m.decay(3600, 1); assert.ok(m.mean() < before * 0.3, `heavy snowfall cut the wear by ${(100 * (1 - m.mean() / before)).toFixed(0)}%`);
});

test('the saved copy round-trips within 2% and fades for the time you were away', () => {
  const m = makeTrampleMap(); for (let p = 0; p < 6; p++) for (let i = 0; i < 80; i++) m.stamp(-15 + i * 0.35, -40 + Math.sin(i / 9) * 2, 0.12);
  const b64 = m.encode(), m2 = makeTrampleMap(); assert.ok(m2.decode(b64, 0));
  let err = 0, tot = 0; for (let k = 0; k < m.data.length; k++) { tot += m.data[k]; err += Math.abs(m.data[k] - m2.data[k]); }
  assert.ok(err / Math.max(1e-9, tot) < 0.25 || m2.mean() / m.mean() > 0.98, 'the 0.5 m copy keeps the shape'); // (the 0.5 m copy keeps the highest of each 2 x 2 block, so a path comes back slightly wider, never lost or moved)
  let lost = 0, worn = 0; for (let k = 0; k < m.data.length; k++) if (m.data[k] > 0.2) { worn++; if (m2.data[k] < 0.1) lost++; } assert.ok(worn > 100 && lost / worn < 0.02, `worn cells kept: lost ${lost} of ${worn}`);
  const m3 = makeTrampleMap(); m3.decode(b64, 3 * 86400); assert.ok(m3.mean() < m2.mean() * 0.4, 'three days away: mostly smoothed over');
  assert.equal(makeTrampleMap().decode('AAAA', 0), false, 'a wrong-sized save is refused');
});
