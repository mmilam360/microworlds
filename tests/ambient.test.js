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
  assert.deepEqual(ev, []); assert.ok(m.breeze > 0.02 && m.breeze < 0.15, `movement still stirs only a faint breeze (${m.breeze})`);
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

// realistic microphone levels (linear RMS): quiet room ~0.003-0.006, a clap/door slam ~0.08-0.2, a heavy thump ~0.25+, music ~0.03-0.08
const audio = (m, levels, dtMs = 50, low = 0, t0 = 0) => { const ev = []; levels.forEach((l, i) => ev.push(...m.pushAudio(t0 + i * dtMs, { level: l, low }))); return ev; };
const quiet = (n) => Array.from({ length: n }, (_, i) => 0.004 + 0.0008 * Math.sin(i * 0.7));

test('a quiet room never startles, however long, and digital silence never does either', () => {
  assert.deepEqual(audio(new AmbientMapper(), quiet(2000)), []);
  assert.deepEqual(audio(new AmbientMapper(), Array(500).fill(0.00002)), []);
});

test('a door slam / clap / bark is a startle, even though it is far quieter than full scale', () => {
  const lv = [...quiet(120), 0.1, 0.07, 0.03, ...quiet(30)];
  const ev = audio(new AmbientMapper(), lv); assert.equal(ev.filter((e) => e.type === 'noise').length, 1, JSON.stringify(ev));
  assert.equal(ev.filter((e) => e.type === 'thump').length, 0, 'a bang without a heavy low end is not a tremor');
  const soft = audio(new AmbientMapper(), [...quiet(120), 0.045, 0.03, ...quiet(30)]); assert.equal(soft.filter((e) => e.type === 'noise').length, 1, 'even a modest clap (about -27 dBFS) counts in a quiet room');
});

test('talking at a normal volume or a steady hum is NOT a startle', () => {
  const talk = Array.from({ length: 600 }, (_, i) => 0.012 + 0.007 * Math.abs(Math.sin(i * 0.4)) * (i % 40 < 28 ? 1 : 0.2));
  assert.deepEqual(audio(new AmbientMapper(), [...quiet(100), ...talk]), []);
  const hum = Array.from({ length: 4000 }, (_, i) => (i < 5 ? 0.004 : 0.03)); assert.equal(audio(new AmbientMapper(), hum).length, 0);
});

test('the same bang is judged against the room: a noisy kitchen needs a bigger bang than a silent flat', () => {
  const noisy = [...Array(300).fill(0.03), 0.05, 0.04, ...Array(30).fill(0.03)];
  assert.equal(audio(new AmbientMapper(), noisy).length, 0, 'a small bump in a noisy room is not a startle');
  const loud = [...Array(300).fill(0.03), 0.4, 0.2, ...Array(30).fill(0.03)];
  assert.equal(audio(new AmbientMapper(), loud).filter((e) => e.type === 'noise').length, 1);
});

test('only a heavy low thump is a rare tremor, and then not again for minutes', () => {
  const m = new AmbientMapper(); const lv = [...quiet(120), 0.3, 0.1, ...quiet(40)];
  const ev = audio(m, lv, 50, 0.9); assert.equal(ev.filter((e) => e.type === 'thump').length, 1, JSON.stringify(ev));
  const again = audio(m, lv, 50, 0.9, 30000); assert.equal(again.filter((e) => e.type === 'thump').length, 0);
});

test('a sustained loud room (music, a party) makes the world lively; silence does not', () => {
  const m = new AmbientMapper(); audio(m, [...quiet(200), ...Array.from({ length: 3000 }, (_, i) => 0.06 + 0.02 * Math.sin(i))]);
  assert.ok(m.lively > 0.6, `lively ${m.lively}`);
  const q = new AmbientMapper(); audio(q, quiet(4000)); assert.ok(q.lively < 0.05);
});

test('a clap is heard even while someone is moving in front of the camera (motion and sound keep separate histories)', () => {
  const m = new AmbientMapper(); const ev = [];
  let t = 0;
  for (let i = 0; i < 80; i++, t += 50) m.pushAudio(t, { level: 0.002, low: 0.02 });            // quiet room, settles the noise floor
  for (let i = 0; i < 6; i++, t += 40) {                                                           // a body moves across the picture...
    m.pushMotion(t, { energy: 0.08, cx: 0.3 + i * 0.02 });
    ev.push(...m.pushAudio(t, { level: i === 4 ? 0.4 : 0.002, low: 0.02 }));                        // ...and a clap lands in the middle of it
  }
  assert.ok(ev.some((e) => e.type === 'noise'), 'the clap was lost while motion was in the picture: ' + JSON.stringify(ev));
});

test('a gust is still seen when loud audio frames arrive in between the motion frames', () => {
  const m = new AmbientMapper(); const ev = [];
  for (let i = 0; i < 80; i++) m.pushAudio(i * 50, { level: 0.002, low: 0.02 });
  let t = 4000;
  for (let i = 0; i < 14; i++, t += 45) { ev.push(...m.pushMotion(t, { energy: 0.12, cx: 0.1 + i * 0.05 })); m.pushAudio(t + 5, { level: 0.003, low: 0.02 }); }
  assert.ok(ev.some((e) => e.type === 'gust'), 'a fast sweep across the frame made no gust once audio frames were interleaved: ' + JSON.stringify(ev));
});

// ---- the frame's own sound must never read as a bang in the room
function runRoom({ gated, withClap }) {
  const m = new AmbientMapper(), ev = []; let t = 0;
  const C = 0.25;                                                       // speaker -> mic power coupling of this imagined room
  const rng = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  for (let i = 0; i < 1500; i++, t += 40) {                             // 60 s of 40 ms windows
    const sec = t / 1000;
    const stepBurst = (sec % 0.6) < 0.08 ? 0.05 + 0.02 * rng() : 0;     // a footstep every 0.6 s
    const chime = (sec % 30) > 10 && (sec % 30) < 10.3 ? 0.06 : 0;      // a chime
    const self = Math.hypot(stepBurst, chime, 0.004);
    const clap = withClap && Math.abs(sec - 45) < 0.04 ? 0.45 : 0;
    const room = 0.002 * (0.8 + 0.4 * rng());
    const mic = Math.sqrt(room * room + C * self * self + clap * clap);
    for (const e of m.pushAudio(t, { level: mic, low: 0.1, self: gated ? self : 0 })) ev.push({ t: sec, type: e.type });
  }
  return ev;
}
test('the frame hearing its own footsteps and chimes is a startle WITHOUT the gate (so the test means something)', () => {
  assert.ok(runRoom({ gated: false, withClap: false }).length >= 1, 'ungated, the frame should startle at itself in this room');
});
test('with the gate, its own footsteps and chimes never startle the room', () => {
  const ev = runRoom({ gated: true, withClap: false });
  assert.deepEqual(ev, [], 'the frame startled at its own sound: ' + JSON.stringify(ev.slice(0, 4)));
});
test('with the gate, a real clap in the room is still heard over the frame\'s own sound', () => {
  const ev = runRoom({ gated: true, withClap: true });
  assert.ok(ev.some((e) => e.type === 'noise' && Math.abs(e.t - 45) < 0.3), 'the clap was lost: ' + JSON.stringify(ev));
});

test('the CAMERA moving (a phone in a hand) is not wind: whole-picture change makes no gust and no breeze', () => {
  const s = []; for (let i = 0; i < 60; i++) s.push({ energy: 0.35, cx: 0.5 + 0.4 * Math.sin(i * 0.3) + i * 0.01, cover: 0.92 });
  const m = new AmbientMapper(); const ev = run(m, s);
  assert.deepEqual(ev, []); assert.equal(m.breeze, 0);
  const pan = []; for (let i = 0; i < 14; i++) pan.push({ energy: 0.4, cx: 0.1 + i * 0.065, cover: 1 });
  assert.deepEqual(run(new AmbientMapper(), pan), [], 'panning the phone must not gust');
});

test('a small movement close to the lens is not a gust and the breeze stays gentle', () => {
  const s = []; for (let i = 0; i < 40; i++) s.push({ energy: 0.12, cx: 0.4 + (i % 12) * 0.018, cover: 0.25 });   // a head/shoulder shifting, ~0.2 of the frame within the window
  const m = new AmbientMapper(); const ev = run(m, s);
  assert.deepEqual(ev, []); assert.ok(m.breeze < 0.18, `breeze ${m.breeze}`);
});

test('a real person walking across a wall-mounted frame still makes ONE gust (cover is a few cells)', () => {
  const s = [...still(6)]; for (let i = 0; i < 14; i++) s.push({ energy: 0.12, cx: 0.1 + i * 0.065, cover: 0.25 }); s.push(...still(10));
  const ev = run(new AmbientMapper(), s); assert.equal(ev.length, 1); assert.equal(ev[0].type, 'gust');
});
