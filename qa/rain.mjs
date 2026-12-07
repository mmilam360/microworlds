// Stage 6 Regression Gate: depth-layered volumetric rain, occlusion against depth.png, town reaction
// (ground splashes + crowns registered to street, eave runoff, wetness/puddle hysteresis, lamp catch-light,
// stall shelter), variability & seed repeatability, adaptive step-down, and zero overlays.
//   node qa/rain.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-rain-'));

const b = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_FAILED|net::/.test(m.text())) errs.push(m.text().slice(0, 200)); });

// Open in product mode first to check zero overlays & zero DOM additions, then use ?dev=1&rainseed=101 for deterministic checks
await p.goto(`${BASE}?theme=victorian&sensors=0&live=0&post=0&stage=0&happen=0`, { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });

const productCheck = await p.evaluate(() => {
  const w = window.__mw.world;
  w.setTimeMode('day'); w.settleHour(); w.director.nextEventIn = 1e9;
  w.setWeather({ precip: 'rain', intensity: 0.8, thunder: false, fog: 0.05, clouds: 0.9, wind: 0.4 });
  for (let i = 0; i < 60; i++) w.update(0.05);
  return {
    filter: w.renderer.domElement.style.filter,
    panel: !!document.querySelector('#panel'),
    domNodes: document.body.children.length,
  };
});
assert.equal(productCheck.filter, '', 'rain must never use canvas CSS filter');
assert.equal(productCheck.panel, false, 'product mode must have no dev panel');
assert.ok(productCheck.domNodes <= 2, 'product mode must not add DOM overlays for rain');

// Switch to deterministic seeded session for visual/pixel probes & variability
await p.goto(`${BASE}?theme=victorian&sensors=0&live=0&post=0&stage=0&happen=0&dev=1&rainseed=101`, { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
await p.evaluate(() => {
  document.body.classList.add('nopanel');
  const w = window.__mw.world;
  window.__origUp = w.update.bind(w);
  w.update = () => {};
  w.director.nextEventIn = 1e9;
  w.lightning.setEnabled(false);
});

// ---- 1. Depth-layered volume & non-vacuous same-frame A/B/C pixel occlusion probes:
// Tests BOTH layers independently on the exact same frozen frame, each with an explicit depthTest=false positive control
// AND a same-Y adjacent open-corridor control:
//   (a) rainMid ONLY (z in [-14, -2], depth 58..70m): behind sq_w1 wall (depth 55.7m), in front of open plaza (depth 64..71m) at exact same Y
//   (b) rainFar ONLY (untouched z in [-112, -44], depth 100..168m): behind clock tower (depth 94.2m), in front of open corridor (depth 124..192m) at exact same Y
const occData = await p.evaluate(() => {
  const mw = window.__mw, w = mw.world, fx = w.fx;
  w.setTimeMode('night'); w.settleHour();
  w.setRainRegime('downpour', { lock: true });
  w.setWeather({ precip: 'rain', intensity: 0.95, thunder: false, fog: 0, clouds: 0.2, wind: 0.2 });
  for (let i = 0; i < 60; i++) window.__origUp(0.05);
  for (const c of w.characters) c.root.visible = false;

  // Baseline frame: ALL rain, splashes, drips, puffs hidden
  fx.rainNear.visible = false;
  fx.rain.visible = false;
  fx.rainFar.visible = false;
  fx.splashRings.visible = false;
  fx.splashCrowns.visible = false;
  fx.eaveDrips.visible = false;
  for (const q of fx.puffs) q.m.visible = false;
  w.render();
  return {
    sqWallPt: mw.screenOf({ x: -13.3, y: 2.4, z: 0.6 }),
    sqOpenPt: mw.screenOf({ x: 0.0, y: 2.4, z: 0.6 }),
    towerWallPt: mw.screenOf({ x: -9.8, y: 5.8, z: -38.3 }),
    towerOpenPt: { x: 585, y: Math.round(mw.screenOf({ x: -9.8, y: 5.8, z: -38.3 }).y) },
  };
});
await p.screenshot({ path: path.join(TMP, 'occ-base.png') });

// Pass 1: rainFar ONLY (strictly behind clock tower z = -38.3: z in [-105, -46]) vs same-Y adjacent open corridor
const layerStats = await p.evaluate(() => {
  const w = window.__mw.world, fx = w.fx;
  window.__savedMidOp = fx._rainMid.mat.uniforms.uOpacity.value;
  window.__savedFarOp = fx._rainFar.mat.uniforms.uOpacity.value;
  window.__savedFarCol = fx._rainFar.mat.uniforms.uColor.value.clone();
  window.__savedMidCol = fx._rainMid.mat.uniforms.uColor.value.clone();
  // Ensure rainFar particles densely populate behind the clock-tower + adjacent open corridor depth band (z in [-95, -48], strictly behind tower at z = -38.3)
  const farArr = fx.rainFar.instanceMatrix.array;
  for (let i = 0; i < fx.rainFar.count; i++) {
    farArr[i * 16 + 12] = -26 + ((i * 1.97) % 52);
    farArr[i * 16 + 13] = 0.5 + ((i * 5.31) % 16.0);
    farArr[i * 16 + 14] = -48.0 - ((i * 2.71) % 42.0);
  }
  fx.rainFar.instanceMatrix.needsUpdate = true;
  fx._rainFar.mat.uniforms.uColor.value.set('#ffffff');
  fx._rainFar.mat.uniforms.uOpacity.value = 0.95;
  fx.rain.visible = false;
  fx.rainFar.visible = true;
  w.render();
  return {
    nearEdgePow: fx._rainNear.mat.uniforms.uEdgePow.value,
    midEdgePow: fx._rainMid.mat.uniforms.uEdgePow.value,
    farFadeNear: fx._rainNear.mat.uniforms.uFarFade.value,
    farFadeFar: fx._rainFar.mat.uniforms.uFarFade.value,
    midCount: fx.rain.count,
    farCount: fx.rainFar.count,
    farDepthTest: fx._rainFar.mat.depthTest,
    midDepthTest: fx._rainMid.mat.depthTest,
    nearDepthTest: fx._rainNear.mat.depthTest,
    nearZ: [fx._rainNear.bounds.z0, fx._rainNear.bounds.z1],
    midZ: [fx._rainMid.bounds.z0, fx._rainMid.bounds.z1],
    farZ: [fx._rainFar.bounds.z0, fx._rainFar.bounds.z1],
  };
});
await p.screenshot({ path: path.join(TMP, 'occ-far-on.png') });

// Pass 1 positive control: rainFar with depthTest=false on exact same frozen particles
await p.evaluate(() => {
  const w = window.__mw.world, fx = w.fx;
  fx._rainFar.mat.depthTest = false;
  w.render();
});
await p.screenshot({ path: path.join(TMP, 'occ-far-off.png') });

// Pass 2: rainMid ONLY positioned strictly behind sq_w1 wall (z in [-10, -2], depth 58..66m vs sq_w1 55.7m & open plaza 64..71m)
await p.evaluate(() => {
  const w = window.__mw.world, fx = w.fx;
  fx._rainFar.mat.depthTest = true;
  fx.rainFar.visible = false;
  // Place rainMid drops strictly behind sq_w1 (z < -1.5, depth > 57.5m) across the lower street band so overlap is dense & unambiguous
  const arr = fx.rain.instanceMatrix.array;
  for (let i = 0; i < fx.rain.count; i++) {
    arr[i * 16 + 13] = 0.4 + ((i * 7.13) % 8.5);
    arr[i * 16 + 14] = -2.2 - ((i * 3.17) % 6.5);
  }
  fx.rain.instanceMatrix.needsUpdate = true;
  fx._rainMid.mat.uniforms.uOpacity.value = 0.92;
  fx._rainMid.mat.depthTest = true;
  fx.rain.visible = true;
  w.render();
});
await p.screenshot({ path: path.join(TMP, 'occ-mid-on.png') });

// Pass 2 positive control: rainMid with depthTest=false on exact same frozen particles
await p.evaluate(() => {
  const w = window.__mw.world, fx = w.fx;
  fx._rainMid.mat.depthTest = false;
  w.render();
});
await p.screenshot({ path: path.join(TMP, 'occ-mid-off.png') });

// Restore production depthTest, colors & opacities cleanly
await p.evaluate(() => {
  const fx = window.__mw.world.fx;
  fx._rainMid.mat.depthTest = true;
  fx._rainFar.mat.depthTest = true;
  fx._rainMid.mat.uniforms.uOpacity.value = window.__savedMidOp;
  fx._rainFar.mat.uniforms.uOpacity.value = window.__savedFarOp;
  fx._rainMid.mat.uniforms.uColor.value.copy(window.__savedMidCol);
  fx._rainFar.mat.uniforms.uColor.value.copy(window.__savedFarCol);
});

assert.ok(layerStats.farDepthTest && layerStats.midDepthTest && layerStats.nearDepthTest, 'all 3 rain layers must be depth-tested against depth.png');
assert.ok(layerStats.nearEdgePow > layerStats.midEdgePow, 'near rain must be optically softer than mid rain');
assert.ok(layerStats.farFadeFar > layerStats.farFadeNear, 'far rain must attenuate more strongly with aerial haze');
assert.ok(layerStats.nearZ[0] >= 0 && layerStats.midZ[0] < -30 && layerStats.farZ[0] < -90, 'depth layers must span near, mid, and far world z');

// ---- 2. Wet ground pixel delta + ground splashes + eave runoff + night catch-light
await p.evaluate(() => {
  const w = window.__mw.world;
  w.setTimeMode('day'); w.settleHour();
  w.setWetness(0);
  w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.88, wind: 0.2 });
  for (let i = 0; i < 60; i++) window.__origUp(0.05);
  w.render();
});
await p.screenshot({ path: path.join(TMP, 'dry-overcast.png') });

const townReaction = await p.evaluate(() => {
  const mw = window.__mw, w = mw.world, fx = w.fx;
  w.setRainRegime('downpour', { lock: true });
  w.setWeather({ precip: 'rain', intensity: 0.92, thunder: false, fog: 0.04, clouds: 0.88, wind: 0.4 });
  for (let i = 0; i < 5200; i++) window.__origUp(0.05); // 260 s -> wet cobbles + puddles + splashes + eave drips
  w.render();
  const rainStats = fx.getRainStats();
  const splashes = fx.getSplashStats();
  const groundY = mw.groundAt(0, 6).y;
  const maxYErr = splashes.samples.reduce((m, s) => Math.max(m, Math.abs(s.y - (groundY + 0.015))), 0);
  // Check stall shelter: zero splash samples inside stall rects
  const stalls = [[15.0, 18.2, -8.9, -7.1], [20.0, 23.2, -8.9, -7.1], [25.0, 28.2, -8.9, -7.1], [15.0, 18.2, -15.9, -14.1], [20.0, 23.2, -15.9, -14.1], [25.0, 28.2, -15.9, -14.1]];
  const underStall = splashes.samples.filter((s) => stalls.some(([x0, x1, z0, z1]) => s.x > x0 && s.x < x1 && s.z > z0 && s.z < z1)).length;
  // Also measure light drizzle splash count for comparison
  const heavySplashes = splashes.activeRings;
  const heavyWet = w.env.wetness;
  const heavyPud = w.env.puddles;
  const eaveDuringRain = rainStats.eaveDripCount;

  // Hide rain streaks for the dry-vs-wet cobble luma measurement so streaks don't skew cobble mean
  fx.rainNear.visible = false; fx.rain.visible = false; fx.rainFar.visible = false;
  fx.splashRings.visible = false; fx.splashCrowns.visible = false; fx.eaveDrips.visible = false;
  w.render();
  return {
    rainStats, splashesCount: heavySplashes, crownsCount: splashes.activeCrowns,
    maxYErr: +maxYErr.toFixed(4), underStall, heavyWet: +heavyWet.toFixed(3), heavyPud: +heavyPud.toFixed(3),
    eaveDuringRain,
    streetPt: mw.screenOf({ x: 0, y: 0.05, z: 10 }),
    wallPt: mw.screenOf({ x: -13.3, y: 2.2, z: 0.6 }),
  };
});
await p.screenshot({ path: path.join(TMP, 'wet-overcast.png') });

assert.ok(townReaction.rainStats.nearCount > 20 && townReaction.rainStats.midCount > 200 && townReaction.rainStats.farCount > 200, 'all 3 rain layers must populate in downpour');
assert.ok(townReaction.splashesCount >= 12 && townReaction.crownsCount >= 6, `ground splashes & crowns must be active (${townReaction.splashesCount} rings, ${townReaction.crownsCount} crowns)`);
assert.ok(townReaction.maxYErr < 0.02, `splashes must sit on registered street surface (err=${townReaction.maxYErr})`);
assert.equal(townReaction.underStall, 0, 'splashes must not spawn inside sheltered market stalls');
assert.ok(townReaction.eaveDuringRain >= 4, `eave drips must be active during rain (${townReaction.eaveDuringRain})`);
assert.ok(townReaction.heavyWet > 0.70 && townReaction.heavyPud > 0.45, `wetness & puddles must build (${townReaction.heavyWet}, ${townReaction.heavyPud})`);

// Verify post-rain eave runoff + drying hysteresis + night warm catch-light + adaptive step-down
const postRain = await p.evaluate(() => {
  const w = window.__mw.world, fx = w.fx;
  // Night catch-light check
  w.setTimeMode('night'); w.settleHour();
  window.__origUp(0.05);
  const nightWarmStrength = fx._rainMid.mat.uniforms.uWarmStrength.value;
  const warmLights = fx._warmLightCount;
  w.setTimeMode('day'); w.settleHour();
  window.__origUp(0.05);
  const dayWarmStrength = fx._rainMid.mat.uniforms.uWarmStrength.value;

  // Adaptive step-down check
  w.post.setLevel(2, true); window.__origUp(0.05);
  const countHi = fx.getRainStats().totalCount;
  w.post.setLevel(0, true); window.__origUp(0.05);
  const countLo = fx.getRainStats().totalCount;
  w.post.setLevel(2, true);

  // Stop rain -> still dripping briefly from wet eaves, still damp at 2 min, dry by 10 min
  w.setRainRegime(null, { lock: false });
  w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.2 });
  for (let i = 0; i < 60; i++) window.__origUp(0.05); // 3s after rain stops
  const postDrips = fx.getRainStats().eaveDripCount;
  for (let i = 0; i < 2400; i++) window.__origUp(0.05); // +120s
  const wetAt2m = w.env.wetness;
  for (let i = 0; i < 9600; i++) window.__origUp(0.05); // +480s (total 10 min)
  const wetAt10m = w.env.wetness;

  return { nightWarmStrength: +nightWarmStrength.toFixed(2), dayWarmStrength: +dayWarmStrength.toFixed(2), warmLights, countHi, countLo, postDrips, wetAt2m: +wetAt2m.toFixed(3), wetAt10m: +wetAt10m.toFixed(3) };
});
assert.ok(postRain.warmLights >= 12, 'warm lights must be registered for night catch-light');
assert.ok(postRain.nightWarmStrength > 0.8 && postRain.dayWarmStrength < 0.1, `catch-light must engage at night (${postRain.nightWarmStrength}) and stay off by day (${postRain.dayWarmStrength})`);
assert.ok(postRain.countLo < postRain.countHi * 0.65, `adaptive step-down must thin rain (${postRain.countLo} vs ${postRain.countHi})`);
assert.ok(postRain.wetAt2m > 0.25 && postRain.wetAt10m < 0.02, `wetness must show real drying hysteresis (2m=${postRain.wetAt2m}, 10m=${postRain.wetAt10m})`);

// ---- 3. Variability & seed repeatability over 12 simulated minutes in-browser
const variability = await p.evaluate(() => {
  const w = window.__mw.world;
  function runSeed(seed) {
    w.baseDir = 1; w.baseDirT = 99999; w.env.windDir = 1; w.gustVal = 0; w.gustDirT = 0; w.breeze = 0;
    w.setRainSeed(seed);
    w.setRainRegime(null, { lock: false });
    const wx = { precip: 'rain', intensity: 0.65, thunder: false, fog: 0.04, clouds: 0.88, wind: 0.35 };
    Object.assign(w.weather, wx);
    w.setWeather(wx);
    const rows = [];
    for (let s = 0; s < 720; s++) {
      for (let k = 0; k < 20; k++) window.__origUp(0.05);
      const rs = w.env.rainState;
      rows.push({ i: rs.intensity, sl: rs.slant, d: rs.density, r: rs.regime });
    }
    return rows;
  }
  const a1 = runSeed(101), a2 = runSeed(101), b1 = runSeed(202);
  const ints = a1.map((x) => x.i);
  const meanI = ints.reduce((a, b) => a + b, 0) / ints.length;
  const stdI = Math.sqrt(ints.reduce((a, b) => a + (b - meanI) ** 2, 0) / ints.length);
  const cvI = stdI / meanI;
  const regimes = Array.from(new Set(a1.map((x) => x.r)));
  let maxFlat = 1, cur = 1;
  for (let i = 1; i < ints.length; i++) {
    if (Math.abs(ints[i] - ints[i - 1]) < 0.008) { cur++; maxFlat = Math.max(maxFlat, cur); } else cur = 1;
  }
  let maxReplayDiff = 0, meanSeedDiff = 0;
  for (let i = 0; i < a1.length; i++) {
    maxReplayDiff = Math.max(maxReplayDiff, Math.abs(a1[i].i - a2[i].i));
    meanSeedDiff += Math.abs(a1[i].i - b1[i].i);
  }
  meanSeedDiff /= a1.length;
  return { cvI: +cvI.toFixed(3), regimes, maxFlat, maxReplayDiff: +maxReplayDiff.toFixed(6), meanSeedDiff: +meanSeedDiff.toFixed(3) };
});
console.log('rain variability:', JSON.stringify(variability));
assert.ok(variability.cvI >= 0.20, `rain CV too low: ${variability.cvI}`);
assert.ok(variability.regimes.length >= 4, `expected >= 4 regimes in 12 min: ${variability.regimes.join(',')}`);
assert.ok(variability.maxFlat <= 22, `longest flat run too long: ${variability.maxFlat}s`);
assert.equal(variability.maxReplayDiff, 0, 'forced ?rainseed replay must be deterministic');
assert.ok(variability.meanSeedDiff > 0.06, `two different seeds must diverge (${variability.meanSeedDiff})`);

await b.close();

// ---- 4. Pixel verification (non-vacuous depth occlusion probe with depthTest=false positive controls + wet-ground darkening)
const py = `
import json, sys
import numpy as np
from PIL import Image

TMP = sys.argv[1]
occ_pts = json.loads(sys.argv[2])
wet_pts = json.loads(sys.argv[3])

def luma(fn):
    a = np.asarray(Image.open(f'{TMP}/{fn}').convert('RGB'), dtype=float)
    return a[:,:,0]*0.2126 + a[:,:,1]*0.7152 + a[:,:,2]*0.0722

base = luma('occ-base.png')
far_on = np.abs(luma('occ-far-on.png') - base)
far_off = np.abs(luma('occ-far-off.png') - base)
mid_on = np.abs(luma('occ-mid-on.png') - base)
mid_off = np.abs(luma('occ-mid-off.png') - base)
H, W = base.shape

def roi(arr, pt, rx, ry):
    x, y = int(pt['x']), int(pt['y'])
    return arr[max(0, y - ry):min(H, y + ry), max(0, x - rx):min(W, x + rx)]

# (a) rainMid strictly behind foreground house sq_w1 wall vs adjacent open plaza at exact same Y band
sq_wall_on = float((roi(mid_on, occ_pts['sqWallPt'], 24, 24) > 0.5).mean() * 100.0)
sq_wall_off = float((roi(mid_off, occ_pts['sqWallPt'], 24, 24) > 1.5).mean() * 100.0)
sq_open_on = float((roi(mid_on, occ_pts['sqOpenPt'], 90, 28) > 1.5).mean() * 100.0)

# (b) rainFar strictly behind clock tower face/masonry vs adjacent open corridor at exact same Y band
tw_wall_on = float((roi(far_on, occ_pts['towerWallPt'], 12, 16) > 0.5).mean() * 100.0)
tw_wall_off = float((roi(far_off, occ_pts['towerWallPt'], 12, 16) > 1.5).mean() * 100.0)
tw_open_on = float((roi(far_on, occ_pts['towerOpenPt'], 48, 22) > 1.5).mean() * 100.0)

dry = luma('dry-overcast.png')
wet = luma('wet-overcast.png')
sx, sy = int(wet_pts['streetPt']['x']), int(wet_pts['streetPt']['y'])
wx, wy = int(wet_pts['wallPt']['x']), int(wet_pts['wallPt']['y'])
st_dry = float(dry[max(0,sy-40):min(H,sy+40), max(0,sx-60):min(W,sx+60)].mean())
st_wet = float(wet[max(0,sy-40):min(H,sy+40), max(0,sx-60):min(W,sx+60)].mean())
wl_dry = float(dry[max(0,wy-24):min(H,wy+24), max(0,wx-24):min(W,wx+24)].mean())
wl_wet = float(wet[max(0,wy-24):min(H,wy+24), max(0,wx-24):min(W,wx+24)].mean())

extra_dark = (1.0 - (st_wet / max(1e-3, st_dry)) / (wl_wet / max(1e-3, wl_dry))) * 100.0
print(json.dumps({
    'sq_wall_depth_on_pct': round(sq_wall_on, 4),
    'sq_wall_depth_off_pct': round(sq_wall_off, 4),
    'sq_open_same_y_pct': round(sq_open_on, 4),
    'tower_wall_depth_on_pct': round(tw_wall_on, 4),
    'tower_wall_depth_off_pct': round(tw_wall_off, 4),
    'tower_open_same_y_pct': round(tw_open_on, 4),
    'st_dry': round(st_dry, 2), 'st_wet': round(st_wet, 2),
    'extra_cobble_darkening_pct': round(extra_dark, 2),
}))
`;
const pxRes = JSON.parse(execFileSync('python3', ['-I', '-c', py, TMP, JSON.stringify(occData), JSON.stringify(townReaction)], { encoding: 'utf8' }));
fs.rmSync(TMP, { recursive: true, force: true });
console.log('rain pixel checks:', JSON.stringify(pxRes));
// Non-vacuous occlusion proof on sq_w1 (rainMid strictly behind wall):
assert.equal(pxRes.sq_wall_depth_on_pct, 0, `rainMid behind sq_w1 wall must be occluded (got ${pxRes.sq_wall_depth_on_pct}% active)`);
assert.ok(pxRes.sq_wall_depth_off_pct >= 1.0, `positive control failed: rainMid must overlap sq_w1 wall when depthTest=false (got ${pxRes.sq_wall_depth_off_pct}%)`);
assert.ok(pxRes.sq_open_same_y_pct >= 0.5, `adjacent open plaza at same Y must show rainMid streaks (got ${pxRes.sq_open_same_y_pct}%)`);
// Non-vacuous occlusion proof on clock tower (rainFar strictly behind clock tower):
assert.equal(pxRes.tower_wall_depth_on_pct, 0, `rainFar behind clock tower must be occluded (got ${pxRes.tower_wall_depth_on_pct}% active)`);
assert.ok(pxRes.tower_wall_depth_off_pct >= 1.0, `positive control failed: rainFar must overlap clock tower when depthTest=false (got ${pxRes.tower_wall_depth_off_pct}%)`);
assert.ok(pxRes.tower_open_same_y_pct >= 0.5, `adjacent open corridor at clock-tower Y must show rainFar streaks (got ${pxRes.tower_open_same_y_pct}%)`);
assert.ok(pxRes.extra_cobble_darkening_pct >= 5.0, `wet cobbles must darken measurably relative to dry overcast (${pxRes.extra_cobble_darkening_pct}%)`);
assert.equal(errs.length, 0, 'page errors: ' + errs.slice(0, 3).join(' | '));
console.log('RAIN_PASS');
