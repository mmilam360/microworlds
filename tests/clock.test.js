import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameClock, substeps, clampFrameDt, MAX_FRAME_S, MAX_STEP_S } from '../src/clock.js';

test('clampFrameDt bounds frames to 250 ms and rejects invalid/backwards deltas', () => {
  assert.equal(clampFrameDt(0.0167), 0.0167);
  assert.equal(clampFrameDt(0.2), 0.2);
  assert.equal(clampFrameDt(0.25), 0.25);
  assert.equal(clampFrameDt(0.5), 0.25);
  assert.equal(clampFrameDt(10), 0.25);
  assert.equal(clampFrameDt(0), 0);
  assert.equal(clampFrameDt(-0.1), 0);
  assert.equal(clampFrameDt(NaN), 0);
  assert.equal(clampFrameDt(Infinity), 0);
});

test('substeps splits dt into equal steps <= 0.05 s whose sum is the full dt', () => {
  for (const dt of [0.0167, 0.0333, 0.05, 0.1, 0.2, 0.25, 0.5]) {
    const parts = substeps(dt);
    assert.ok(parts.length >= 1);
    for (const p of parts) assert.ok(p > 0 && p <= MAX_STEP_S + 1e-12, `step ${p} exceeds ${MAX_STEP_S}`);
    const sum = parts.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - dt) < 1e-9, `sum ${sum} !== ${dt}`);
  }
  assert.deepEqual(substeps(0), []);
  assert.deepEqual(substeps(-1), []);
  assert.deepEqual(substeps(NaN), []);
  assert.equal(substeps(0.2).length, 4);
  assert.equal(substeps(0.1).length, 2);
  assert.equal(substeps(0.5, 0.05).length, 10);
});

test('FrameClock preserves full elapsed time from 60 fps down to 5 fps', () => {
  for (const fps of [60, 30, 20, 15, 10, 6, 5]) {
    const frameMs = 1000 / fps;
    const clock = new FrameClock();
    let updated = 0;
    let steps = 0;
    let maxStep = 0;
    let t = 1000;
    clock.reset(t);
    const frames = Math.round(fps * 2);                       // two seconds of wall time
    for (let i = 0; i < frames; i++) {
      t += frameMs;
      const r = clock.frame(t, (step) => {
        updated += step;
        steps++;
        maxStep = Math.max(maxStep, step);
      });
      assert.ok(r.dt > 0 && r.dt <= MAX_FRAME_S + 1e-12, `${fps} fps frame dt ${r.dt}`);
      assert.ok(r.dt <= frameMs / 1000 + 1e-9, `${fps} fps must not advance more than real time`);
    }
    const expected = frames * frameMs / 1000;
    assert.ok(Math.abs(updated - expected) < 1e-6, `${fps} fps simulated ${updated}s, expected ${expected}s`);
    assert.ok(maxStep <= MAX_STEP_S + 1e-12, `${fps} fps max step ${maxStep}`);
    assert.ok(Math.abs(updated - 2) < 0.05, `${fps} fps two seconds of wall time advanced ${updated}s`);
    assert.ok(steps >= Math.ceil(updated / MAX_STEP_S) - 1);
  }
});

test('5 fps frames (200 ms) advance four 50 ms steps instead of losing half the time', () => {
  const clock = new FrameClock();
  const calls = [];
  clock.reset(0);
  const { dt, steps } = clock.frame(200, (s) => calls.push(s));
  assert.equal(dt, 0.2);
  assert.equal(steps, 4);
  assert.deepEqual(calls, [0.05, 0.05, 0.05, 0.05]);
});

test('stalls clamp to 250 ms and never carry catch-up debt into the next frame', () => {
  const clock = new FrameClock();
  let updated = 0;
  let steps = 0;
  clock.reset(0);
  const stalled = clock.frame(5000, (s) => { updated += s; steps++; });
  assert.equal(stalled.dt, MAX_FRAME_S);
  assert.equal(steps, 5);
  assert.ok(Math.abs(updated - 0.25) < 1e-9);

  const next = clock.frame(5016.7, (s) => { updated += s; steps++; });
  assert.ok(next.dt > 0.016 && next.dt < 0.017);
  assert.equal(next.steps, 1);
  assert.ok(Math.abs(updated - (0.25 + next.dt)) < 1e-9, 'no leftover stall debt may replay');

  // A long background-style gap is also just one bounded frame.
  const hiddenGap = clock.frame(5016.7 + 3600_000, () => {});
  assert.equal(hiddenGap.dt, MAX_FRAME_S);
  assert.equal(hiddenGap.steps, 5);
});

test('reset drops the hidden gap; zero/backwards/invalid timestamps advance nothing', () => {
  const clock = new FrameClock();
  let updates = 0;
  clock.reset(1000);
  let r = clock.frame(1000, () => updates++);
  assert.equal(r.dt, 0); assert.equal(r.steps, 0);
  r = clock.frame(900, () => updates++);                     // backwards timestamp resyncs, no negative step
  assert.equal(r.dt, 0); assert.equal(updates, 0);
  r = clock.frame(NaN, () => updates++);
  assert.equal(r.dt, 0); assert.equal(updates, 0);

  r = clock.frame(916.7, () => updates++);
  assert.ok(r.dt > 0 && r.steps === 1);

  // Render loop restart after a long hidden period calls reset with the new "now".
  clock.reset(60_000);
  r = clock.frame(60_016.7, () => updates++);
  assert.ok(r.dt > 0.016 && r.dt < 0.017, `resume frame must be a normal frame, got ${r.dt}`);
  assert.equal(r.steps, 1);
});

test('step() advances exactly the clamped total across its substeps', () => {
  const clock = new FrameClock();
  let sum = 0, count = 0;
  const out = clock.step(0.37, (s) => { sum += s; count++; });
  assert.equal(out.dt, 0.25);
  assert.equal(out.steps, 5);
  assert.equal(count, 5);
  assert.ok(Math.abs(sum - 0.25) < 1e-9);
});
