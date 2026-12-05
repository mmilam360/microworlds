// Snow that answers to the weather: the melt rate is a pure function of the live temperature, and a figure placed by hand
// melts faster in a thaw than in a cold snap. With no live weather (tempC null, sensors off) everything is exactly as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { meltRateFor, makeBuildableSnowman, STAGE_COUNT } from '../src/snowbuild.js';

test('meltRateFor: no live weather is the neutral rate', () => {
  assert.equal(meltRateFor(null), 1);
  assert.equal(meltRateFor(undefined), 1);
  assert.equal(meltRateFor(NaN), 1);
});

test('meltRateFor: a hard frost barely melts', () => {
  for (const t of [-40, -20, -5.1, -5]) assert.equal(meltRateFor(t), 0.6, `at ${t} C`);
});

test('meltRateFor: a real thaw is four times as fast, and it clamps', () => {
  for (const t of [6, 6.5, 12, 35]) assert.equal(meltRateFor(t), 4, `at ${t} C`);
});

test('meltRateFor: freezing sits between the two ends', () => {
  const mid = meltRateFor(0);
  assert.ok(Math.abs(mid - 1.57) < 0.02, `0 C should sit at about 1.57, got ${mid}`);
  assert.ok(mid > meltRateFor(-5) && mid < meltRateFor(6));
});

test('meltRateFor: monotonic across the whole range', () => {
  let prev = meltRateFor(-30);
  for (let t = -30; t <= 12; t += 0.25) {
    const v = meltRateFor(t);
    assert.ok(v >= prev - 1e-9, `melt rate fell from ${prev} to ${v} at ${t} C`);
    prev = v;
  }
  // and it genuinely ramps through the thawing band rather than stepping
  assert.ok(meltRateFor(3) > meltRateFor(1) && meltRateFor(1) > meltRateFor(-2));
});

test('a placed figure melts faster in a thaw than in a frost', () => {
  const run = (tempC, seconds) => {
    const sm = makeBuildableSnowman();
    sm.rate = meltRateFor(tempC);
    sm.setStage(1);                                        // one ball on the ground
    sm.melt();
    for (let t = 0; t < seconds * 20; t++) sm.update(0.05);
    return sm.parts[0].grow;
  };
  const cold = run(-10, 4), warm = run(6, 4);
  assert.ok(warm < cold * 0.6, `the thaw must take it noticeably faster (cold ${cold.toFixed(2)} vs warm ${warm.toFixed(2)})`);
  assert.ok(warm < 0.01, 'four seconds at +6 C should have taken a lone ball away');
});

test('place / melt with no live temperature cannot crash', () => {
  const sm = makeBuildableSnowman();
  sm.rate = meltRateFor(null);
  assert.doesNotThrow(() => {
    for (let s = 0; s < STAGE_COUNT; s++) { sm.place(s); for (let t = 0; t < 30; t++) sm.update(0.05); }
  });
  assert.equal(sm.stage, STAGE_COUNT);
  assert.doesNotThrow(() => { sm.melt(); for (let t = 0; t < 1200; t++) sm.update(0.05); });
  assert.equal(sm.stage, 0);
  assert.equal(sm.visible, false);
});
