// Unit tests for variable rain state machine (src/rainstate.js) and world-space lightning storm + photosensitivity cap (src/lightning.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RainStorm, REGIMES } from '../src/rainstate.js';
import { LightningStorm } from '../src/lightning.js';

function simulateRain(storm, seconds, baseI = 0.65, wind = 0.35, thunder = false) {
  const samples = [];
  const steps = Math.round(seconds / 0.1);
  for (let i = 0; i < steps; i++) {
    const s = storm.update(0.1, { precipKind: 'rain', baseI, wind, windDir: 1, thunder, daylight: 0.8, gustVal: 0 });
    if (i % 10 === 0) samples.push({ t: i / 10, regime: s.regime, intensity: s.intensity, slant: s.slant, density: s.density, haze: s.haze });
  }
  return samples;
}

test('RainStorm: 12-minute rain storm varies continuously across multiple regimes with high CV and short flat runs', () => {
  const storm = new RainStorm({ seed: 12345 });
  const samples = simulateRain(storm, 720, 0.65, 0.38, false);
  const ints = samples.map((s) => s.intensity);
  const slants = samples.map((s) => s.slant);
  const meanI = ints.reduce((a, b) => a + b, 0) / ints.length;
  const stdI = Math.sqrt(ints.reduce((a, b) => a + (b - meanI) ** 2, 0) / ints.length);
  const cvI = stdI / meanI;
  const meanS = slants.reduce((a, b) => a + b, 0) / slants.length;
  const stdS = Math.sqrt(slants.reduce((a, b) => a + (b - meanS) ** 2, 0) / slants.length);
  const regimesSeen = new Set(samples.map((s) => s.regime));

  // Longest run of near-constant intensity (within +-0.025)
  let maxFlat = 1, curFlat = 1;
  for (let i = 1; i < ints.length; i++) {
    if (Math.abs(ints[i] - ints[i - 1]) < 0.008) { curFlat++; maxFlat = Math.max(maxFlat, curFlat); }
    else curFlat = 1;
  }

  assert.ok(cvI >= 0.22, `rain intensity CV too flat: ${cvI.toFixed(3)}`);
  assert.ok(stdS >= 0.35, `rain wind slant std too flat: ${stdS.toFixed(3)}`);
  assert.ok(regimesSeen.size >= 4, `expected >= 4 distinct regimes in 12 min, saw ${Array.from(regimesSeen).join(',')}`);
  assert.ok(maxFlat <= 20, `longest near-constant run too long: ${maxFlat}s`);
});

test('RainStorm: deterministic replay with same seed, distinct storms with different seeds', () => {
  const a1 = simulateRain(new RainStorm({ seed: 777 }), 300);
  const a2 = simulateRain(new RainStorm({ seed: 777 }), 300);
  const b1 = simulateRain(new RainStorm({ seed: 999 }), 300);

  let maxSameDiff = 0, meanOtherDiff = 0;
  for (let i = 0; i < a1.length; i++) {
    maxSameDiff = Math.max(maxSameDiff, Math.abs(a1[i].intensity - a2[i].intensity));
    meanOtherDiff += Math.abs(a1[i].intensity - b1[i].intensity);
  }
  meanOtherDiff /= a1.length;

  assert.equal(maxSameDiff, 0, 'identical seed must replay bit-identically');
  assert.ok(meanOtherDiff > 0.08, `different seeds must diverge meaningfully (mean diff ${meanOtherDiff.toFixed(4)})`);
});

test('RainStorm: wetness & puddles build over ~3-5 sim min of rain, dry over ~6-10 min after rain, and reload decay never sticks wet', () => {
  const storm = new RainStorm({ seed: 42 });
  assert.equal(storm.wetness, 0);
  assert.equal(storm.puddles, 0);

  // 4 minutes of steady rain
  for (let i = 0; i < 2400; i++) storm.update(0.1, { precipKind: 'rain', baseI: 0.7, wind: 0.3, windDir: 1, daylight: 0.8 });
  assert.ok(storm.wetness > 0.72, `wetness should build strongly after 4 min rain (got ${storm.wetness.toFixed(3)})`);
  assert.ok(storm.puddles > 0.45, `puddles should form after 4 min rain (got ${storm.puddles.toFixed(3)})`);

  // Save & restore 3 minutes later: damp, not stuck at 1.0
  const blob = storm.encode(1_000_000);
  const restored = new RainStorm({ seed: 42 });
  restored.decode(blob, 1_000_000 + 180_000);
  assert.ok(restored.wetness > 0.15 && restored.wetness < storm.wetness - 0.25, `reload after 3 min should decay smoothly (${restored.wetness.toFixed(3)} vs ${storm.wetness.toFixed(3)})`);

  // Save & restore 20 minutes later: completely dry
  const dryRestored = new RainStorm({ seed: 42 });
  dryRestored.decode(blob, 1_000_000 + 1_200_000);
  assert.equal(dryRestored.wetness, 0, 'street must never be stuck wet after 20 min away');
  assert.equal(dryRestored.puddles, 0);

  // Live drying hysteresis after rain stops: still damp at 2 min, fully dry by 10 min
  for (let i = 0; i < 1200; i++) storm.update(0.1, { precipKind: 'none', baseI: 0, wind: 0.2, windDir: 1, daylight: 0.8 });
  assert.ok(storm.wetness > 0.25, `hysteresis: should still be damp 2 min after rain stops (${storm.wetness.toFixed(3)})`);
  for (let i = 0; i < 4800; i++) storm.update(0.1, { precipKind: 'none', baseI: 0, wind: 0.2, windDir: 1, daylight: 0.8 });
  assert.equal(storm.wetness, 0, 'must finish drying within 10 simulated minutes');
  assert.equal(storm.puddles, 0);
});

test('LightningStorm: only fires in thunderstorms, randomized irregular cadence (clusters + gaps), distance-scaled thunder delay', () => {
  const lt = new LightningStorm({ seed: 2026 });
  // No thunder -> zero strikes over 10 minutes
  for (let i = 0; i < 6000; i++) {
    const f = lt.update(0.1, { thunder: false, intensity: 0.8 });
    assert.equal(f, null, 'must never strike when thunder is false');
  }

  // Thunderstorm over 20 simulated minutes -> irregular gaps + all three strike types represented
  const strikes = [];
  for (let i = 0; i < 12000; i++) {
    const f = lt.update(0.05, { thunder: true, intensity: 0.9 });
    if (f) strikes.push({ ...f, t: lt.t });
  }
  assert.ok(strikes.length >= 6, `expected >= 6 strikes in 10 min storm, got ${strikes.length}`);
  const gaps = [];
  for (let i = 1; i < strikes.length; i++) gaps.push(strikes[i].t - strikes[i - 1].t);
  const gapMin = Math.min(...gaps), gapMax = Math.max(...gaps);
  assert.ok(gapMax - gapMin > 15, `cadence must not be periodic (gaps ${gapMin.toFixed(1)}s..${gapMax.toFixed(1)}s)`);

  // Distance scales thunder delay monotonically by strike tier
  const sheet = lt.trigger('sheet');
  lt.update(2.0, { thunder: false, intensity: 0 });
  const mid = lt.trigger('mid');
  lt.update(2.0, { thunder: false, intensity: 0 });
  const near = lt.trigger('near');
  assert.ok(sheet && mid && near);
  assert.equal(sheet.hasBolt, false);
  assert.equal(mid.hasBolt, true);
  assert.equal(near.hasBolt, true);
  assert.ok(near.delay < mid.delay && mid.delay < sheet.delay, `thunder delay must scale with distance: near=${near.delay} mid=${mid.delay} sheet=${sheet.delay}`);
});

test('LightningStorm: hard photosensitivity guardrail enforces <= 3 flash peaks in any 1.0-second window', () => {
  const lt = new LightningStorm({ seed: 9001 });
  // Spam 12 forced strikes within 0.6 seconds
  let accepted = 0;
  for (let i = 0; i < 12; i++) {
    const s = lt.trigger('near');
    if (s) accepted++;
    lt.update(0.05, { thunder: true, intensity: 0.9 });
    assert.ok(lt.flashesInLastSecond() <= 3, `photosensitivity violation: ${lt.flashesInLastSecond()} flashes in 1s`);
  }
  assert.ok(lt.suppressedCount > 0, 'excess rapid flashes must be actively suppressed');
  assert.ok(accepted <= 3, `at most 3 strikes may start in 0.6s (got ${accepted})`);
  // After waiting 1.1s, a new strike is allowed again
  for (let i = 0; i < 24; i++) lt.update(0.05, { thunder: true, intensity: 0.9 });
  assert.ok(lt.trigger('mid') !== null, 'strikes must resume once 1s window clears');
});

test('LightningStorm: 1,000-seed snow->thunderstorm transition (exact qa/weather-live.mjs timing) achieves 0/1000 plate-tint failures', () => {
  const damp = (a, b, lam, dt) => a + (b - a) * (1 - Math.exp(-lam * dt));
  let failures = 0;
  let minPeak = Infinity;
  for (let seed = 1; seed <= 1000; seed++) {
    const lt = new LightningStorm({ seed });
    const w = { precip: 'snow', intensity: 0.6, clouds: 0.95, thunder: false };
    const tg = { precip: 'rain', intensity: 0.8, clouds: 1.0, thunder: true };
    const step = () => {
      if (w.precip !== tg.precip) { w.intensity = damp(w.intensity, 0, 2.2, 0.05); if (w.intensity < 0.03) w.precip = tg.precip; }
      else w.intensity = damp(w.intensity, tg.intensity, 1.5, 0.05);
      w.clouds = damp(w.clouds, tg.clouds, 1.6, 0.05);
      w.thunder = tg.thunder;
      const thunderOn = !!w.thunder && w.intensity > 0.25;
      lt.update(0.05, { thunder: thunderOn, intensity: w.intensity });
      const dark = Math.min(0.34, Math.max(0, w.clouds * 0.19 + w.intensity * (w.precip !== 'none' ? 0.15 : 0)));
      return 1 - dark + lt.groundFlash * 1.44;
    };
    for (let i = 0; i < 200; i++) step(); // sim(10)
    let peak = 0;
    for (let i = 0; i < 400; i++) peak = Math.max(peak, step()); // 20s probe
    if (peak <= 1.05) failures++;
    if (peak < minPeak) minPeak = peak;
  }
  assert.equal(failures, 0, `thunderstorm onset failed qa/weather-live.mjs tint > 1.05 on ${failures}/1000 seeds (minPeak=${minPeak.toFixed(3)})`);
});
