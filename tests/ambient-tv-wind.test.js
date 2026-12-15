import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AmbientMapper } from '../src/ambient.js';

// Normalized sensor traces, not recorded camera footage. Exercise the actual mapper
// at both the hub's usual 55 ms cadence and slower camera sampling rates.
function pass(mapper, { start = 0, speed = 0.8, dt = 55, dir = 1, energy = 0.12, cover = 0.25 } = {}) {
  const events = [];
  let peakBreeze = 0;
  for (let elapsed = 0; elapsed <= 0.8 / speed * 1000; elapsed += dt) {
    const cx = dir > 0 ? 0.1 + speed * elapsed / 1000 : 0.9 - speed * elapsed / 1000;
    events.push(...mapper.pushMotion(start + elapsed, { energy, cx, cover }));
    peakBreeze = Math.max(peakBreeze, mapper.breeze);
  }
  return { events, peakBreeze };
}

for (const dt of [55, 80, 120]) {
  for (const dir of [-1, 1]) {
    test(`ordinary TV walk-by stays a faint breeze (${dt} ms, direction ${dir})`, () => {
      const { events, peakBreeze } = pass(new AmbientMapper(), { dt, dir });
      assert.deepEqual(events, [], 'an ordinary crossing must not cause a gust');
      assert.ok(peakBreeze > 0 && peakBreeze <= 0.08, `breeze ${peakBreeze}`);
    });

    test(`fast TV crossing gives one directional gust (${dt} ms, direction ${dir})`, () => {
      const { events } = pass(new AmbientMapper(), { speed: 1.2, dt, dir });
      assert.equal(events.length, 1);
      assert.equal(events[0].type, 'gust');
      assert.equal(events[0].dir, dir);
      assert.ok(Number.isFinite(events[0].level) && events[0].level > 0);
    });
  }
}

test('high-energy ordinary movement still cannot become a gust', () => {
  const { events, peakBreeze } = pass(new AmbientMapper(), { energy: 0.5, cover: 0.6 });
  assert.deepEqual(events, []);
  assert.ok(peakBreeze <= 0.15, `breeze ${peakBreeze}`);
});

test('a fast but short shoulder shift is not a crossing', () => {
  const mapper = new AmbientMapper(), events = [];
  for (let i = 0; i < 7; i++) events.push(...mapper.pushMotion(i * 55, { energy: 0.12, cover: 0.25, cx: 0.25 + i * 0.065 }));
  assert.deepEqual(events, []);
});

test('directional sensor noise cannot cause wind even at fast crossing speed', () => {
  const mapper = new AmbientMapper();
  const { events, peakBreeze } = pass(mapper, { speed: 1.2, energy: 0.004 });
  assert.deepEqual(events, []);
  assert.equal(peakBreeze, 0);
});

test('camera movement is rejected even at fast crossing speed', () => {
  const { events, peakBreeze } = pass(new AmbientMapper(), { speed: 1.2, energy: 0.4, cover: 0.95 });
  assert.deepEqual(events, []);
  assert.equal(peakBreeze, 0);
});

test('fast passes are suppressed during cooldown and recover after quiet', () => {
  const mapper = new AmbientMapper();
  assert.equal(pass(mapper, { speed: 1.2 }).events.length, 1);
  assert.deepEqual(pass(mapper, { start: 900, speed: 1.2, dir: -1 }).events, []);
  for (let t = 1600; t <= 3000; t += 55) mapper.pushMotion(t, { energy: 0, cx: null, cover: 0 });
  const { events } = pass(mapper, { start: 3100, speed: 1.2, dir: -1 });
  assert.equal(events.length, 1);
  assert.equal(events[0].dir, -1);
});

test('gust cooldown rejects immediately before its boundary and permits the boundary', () => {
  const mapper = new AmbientMapper();
  assert.equal(pass(mapper, { speed: 1.2 }).events.length, 1);
  const boundary = mapper.lastGust + mapper.o.gustCooldownMs;
  assert.deepEqual(pass(mapper, { start: boundary - 700, speed: 1.2 }).events, []);
  assert.deepEqual(mapper.pushMotion(boundary - 1, { energy: 0.12, cx: 0.89, cover: 0.25 }), []);
  const events = mapper.pushMotion(boundary, { energy: 0.12, cx: 0.9, cover: 0.25 });
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'gust');
});

test('audio startles remain separate from an ordinary walk-by', () => {
  const mapper = new AmbientMapper(), events = [];
  for (let t = 0; t < 4000; t += 50) mapper.pushAudio(t, { level: 0.004, low: 0.1 });
  for (let elapsed = 0; elapsed <= 1000; elapsed += 55) {
    events.push(...mapper.pushMotion(4000 + elapsed, { energy: 0.12, cx: 0.1 + 0.8 * elapsed / 1000, cover: 0.25 }));
    events.push(...mapper.pushAudio(4000 + elapsed, { level: elapsed === 275 ? 0.15 : 0.004, low: 0.1 }));
  }
  assert.deepEqual(events.map((event) => event.type), ['noise']);
});
