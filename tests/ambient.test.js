import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AmbientMapper } from '../src/ambient.js';

const run = (m, samples, dtMs = 55) => { const ev = []; samples.forEach((s, i) => ev.push(...m.pushMotion(i * dtMs, s))); return ev; };
const still = (n) => Array.from({ length: n }, () => ({ energy: 0, cx: null }));

test('a still room produces nothing', () => {
  assert.deepEqual(run(new AmbientMapper(), still(100)), []);
});

test('walking quickly across the sensor left-to-right is ONE gust blowing to the right', () => {
  const s = [...still(6)]; for (let i = 0; i < 14; i++) s.push({ energy: 0.12, cx: 0.1 + i * 0.065 }); s.push(...still(10));
  const ev = run(new AmbientMapper(), s);
  assert.equal(ev.length, 1, JSON.stringify(ev)); assert.equal(ev[0].type, 'gust'); assert.equal(ev[0].dir, 1); assert.ok(ev[0].level > 0.4);
});

test('walking right-to-left blows the other way', () => {
  const s = [...still(4)]; for (let i = 0; i < 14; i++) s.push({ energy: 0.1, cx: 0.9 - i * 0.06 });
  const ev = run(new AmbientMapper(), s); assert.equal(ev.length, 1); assert.equal(ev[0].dir, -1);
});

test('strolling slowly past is only a breeze, not a gust', () => {
  const s = []; for (let i = 0; i < 70; i++) s.push({ energy: 0.05, cx: 0.1 + i * 0.011 });
  const m = new AmbientMapper(); const ev = run(m, s);
  assert.deepEqual(ev, []); assert.ok(m.breeze > 0.05, 'movement still stirs a faint breeze');
});

test('waving a hand, pacing in place or jumping never gusts (no net travel)', () => {
  const wave = []; for (let i = 0; i < 80; i++) wave.push({ energy: 0.08, cx: 0.5 + 0.06 * Math.sin(i * 0.9) });
  assert.deepEqual(run(new AmbientMapper(), wave), []);
  const jump = []; for (let i = 0; i < 40; i++) jump.push({ energy: 0.15, cx: 0.5 });
  assert.deepEqual(run(new AmbientMapper(), jump), []);
});

test('sensor noise (tiny energy) is ignored even if the centroid jitters', () => {
  const s = []; for (let i = 0; i < 60; i++) s.push({ energy: 0.004, cx: 0.1 + (i % 13) * 0.07 });
  assert.deepEqual(run(new AmbientMapper(), s), []);
});

test('repeated fast passes are rate-limited by the cooldown', () => {
  const m = new AmbientMapper(), ev = []; let t = 0;
  for (let pass = 0; pass < 3; pass++) { for (let i = 0; i < 12; i++, t += 55) ev.push(...m.pushMotion(t, { energy: 0.12, cx: 0.1 + i * 0.07 })); for (let i = 0; i < 5; i++, t += 55) m.pushMotion(t, { energy: 0, cx: null }); }
  assert.ok(ev.length >= 1 && ev.length <= 2, `got ${ev.length}`);
});

const audio = (m, levels, dtMs = 50, low = 0) => { const ev = []; levels.forEach((l, i) => ev.push(...m.pushAudio(i * dtMs, { level: l, low }))); return ev; };

test('a quiet room never startles, and the floor adapts to a steady hum', () => {
  const m = new AmbientMapper(); const lv = Array.from({ length: 400 }, () => 0.03); assert.deepEqual(audio(m, lv), []);
  const hum = Array.from({ length: 800 }, () => 0.14); assert.deepEqual(audio(new AmbientMapper(), hum.map((x, i) => (i < 5 ? 0.02 : x))).filter((e) => e.type === 'noise').length > 1, false);
});

test('a sudden bang is a startle', () => {
  const lv = [...Array(40).fill(0.03), 0.7, 0.5, 0.2, ...Array(10).fill(0.03)];
  const ev = audio(new AmbientMapper(), lv); assert.equal(ev.filter((e) => e.type === 'noise').length, 1);
  assert.equal(ev.filter((e) => e.type === 'thump').length, 0, 'a bang without a heavy low end is not a tremor');
});

test('only a heavy low thump is a rare tremor, and then not again for minutes', () => {
  const m = new AmbientMapper(); const lv = [...Array(40).fill(0.03), 0.9, 0.5, ...Array(30).fill(0.03)];
  const ev = audio(m, lv, 50, 0.9); assert.equal(ev.filter((e) => e.type === 'thump').length, 1);
  const again = []; lv.forEach((l, i) => again.push(...m.pushAudio(30000 + i * 50, { level: l, low: 0.9 }))); assert.equal(again.filter((e) => e.type === 'thump').length, 0);
});

test('a sustained loud room (music, party) makes the world lively; silence does not', () => {
  const m = new AmbientMapper(); for (let i = 0; i < 6000; i++) m.pushAudio(i * 50, { level: 0.03 + (i > 400 ? 0.25 + 0.05 * Math.sin(i) : 0) });
  assert.ok(m.lively > 0.7, `lively ${m.lively}`);
  const q = new AmbientMapper(); for (let i = 0; i < 6000; i++) q.pushAudio(i * 50, { level: 0.03 }); assert.ok(q.lively < 0.05);
});
