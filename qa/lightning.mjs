// Stage 6 Regression Gate: world-space lightning bolts (depth-occluded behind town), sky/cloud flash,
// photosensitivity hard limits (<= 3 flashes/s, bounded full-frame luma peak <= +35%, no red strobing),
// distance-scaled delayed thunder + staggered villager reactions, stateful cadence, and disaster happenings.
//   node qa/lightning.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-lightning-'));

const b = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_FAILED|net::/.test(m.text())) errs.push(m.text().slice(0, 200)); });

await p.goto(`${BASE}?theme=victorian&sensors=0&live=0&post=2&stage=0&happen=0&dev=1&rainseed=77`, { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
await p.evaluate(() => {
  document.body.classList.add('nopanel');
  const w = window.__mw.world;
  window.__origUp = w.update.bind(w);
  w.update = () => {};
  w.director.nextEventIn = 1e9;
});

// Sound must be OFF by default
const soundOff = await p.evaluate(() => typeof window.__sound === 'undefined');
assert.equal(soundOff, true, 'sound must be OFF by default');

// ---- 1. Render pre-strike, sheet, mid-bolt, and near-bolt frames at night to measure rendered luma envelope & bolt visibility
async function prepStormNight() {
  return p.evaluate(() => {
    const w = window.__mw.world;
    w.setTimeMode('night'); w.settleHour();
    w.lightning.setEnabled(false);
    w.setRainRegime('downpour', { lock: true });
    w.setWeather({ precip: 'rain', intensity: 0.9, thunder: true, fog: 0.1, clouds: 1.0, wind: 0.55 });
    for (let i = 0; i < 100; i++) window.__origUp(0.05);
    w.lightning.active = null; w.lightning.skyFlash = 0; w.lightning.groundFlash = 0; w.lightning.boltIntensity = 0;
    w.boltFx.sync(w.lightning);
    window.__origUp(0.05);
    w.render();
    return { filter: w.renderer.domElement.style.filter, boltDepthTest: w.boltFx.mat.depthTest, boltDepthWrite: w.boltFx.mat.depthWrite };
  });
}

const stormMeta = await prepStormNight();
assert.equal(stormMeta.filter, '', 'lightning must never use canvas CSS filter');
assert.equal(stormMeta.boltDepthTest, true, 'lightning bolt must be depth-tested against depth.png');
assert.equal(stormMeta.boltDepthWrite, false, 'lightning bolt must not write depth');
await p.screenshot({ path: path.join(TMP, 'pre.png') });

// Sheet strike: sky glow, NO bolt
const sheetInfo = await p.evaluate(() => {
  const w = window.__mw.world;
  w.lightning.setEnabled(true);
  const s = w.triggerLightning('sheet');
  window.__origUp(0.015);
  w.render();
  return { kind: s?.kind, hasBolt: s?.hasBolt, boltVisible: w.boltFx.mesh.visible, delay: s?.delay };
});
await p.screenshot({ path: path.join(TMP, 'sheet.png') });
assert.equal(sheetInfo.hasBolt, false);
assert.equal(sheetInfo.boltVisible, false, 'sheet lightning must not draw a bolt mesh');

// Mid forked bolt: bolt visible + envelope across 0, 40, 80, 160, 320 ms
await prepStormNight();
const midTimes = [0, 40, 80, 160, 320];
let prevMs = 0;
let midBoltSeen = false;
for (const ms of midTimes) {
  const stepMs = ms - prevMs; prevMs = ms;
  const st = await p.evaluate(({ ms, stepMs }) => {
    const w = window.__mw.world;
    if (ms === 0) {
      w.lightning.setEnabled(true);
      w.triggerLightning('mid');
      window.__origUp(0.015);
    } else {
      const n = Math.max(1, Math.round(stepMs / 10));
      for (let k = 0; k < n; k++) window.__origUp(stepMs / 1000 / n);
    }
    w.render();
    return { boltVis: w.boltFx.mesh.visible, flash: w.env.flash, filter: w.renderer.domElement.style.filter };
  }, { ms, stepMs });
  if (st.boltVis) midBoltSeen = true;
  assert.equal(st.filter, '', 'no CSS filter during mid lightning flash');
  await p.screenshot({ path: path.join(TMP, `mid-${ms}.png`) });
}
assert.equal(midBoltSeen, true, 'mid strike must render a visible world-space bolt');

// Near strike peak (worst-case photosensitivity brightness test!)
await prepStormNight();
const nearInfo = await p.evaluate(() => {
  const w = window.__mw.world;
  w.lightning.setEnabled(true);
  const s = w.triggerLightning('near');
  window.__origUp(0.015);
  w.render();
  return { boltVis: w.boltFx.mesh.visible, delay: s?.delay };
});
await p.screenshot({ path: path.join(TMP, 'near-peak.png') });
assert.equal(nearInfo.boltVis, true, 'near strike must render a visible bolt');

// ---- 2. Photosensitivity rate cap, thunder-only gating, irregular cadence, delayed thunder & staggered reactions
const simChecks = await p.evaluate(() => {
  const w = window.__mw.world;
  // A) Photosensitivity <= 3 flashes in any 1 s window under spam
  w.setRainSeed(555);
  w.lightning.setEnabled(true);
  let maxIn1s = 0, accepted = 0;
  for (let i = 0; i < 12; i++) {
    if (w.triggerLightning('near')) accepted++;
    window.__origUp(0.05);
    maxIn1s = Math.max(maxIn1s, w.lightning.flashesInLastSecond());
  }
  const suppressed = w.lightning.suppressedCount;
  // Clear 1s window
  for (let i = 0; i < 30; i++) window.__origUp(0.05);

  // B) Non-thunder rain: zero spontaneous strikes over 4 simulated minutes
  w.setWeather({ precip: 'rain', intensity: 0.7, thunder: false, fog: 0, clouds: 0.9, wind: 0.3 });
  const prevOn = w.onEvent;
  const evs = [];
  w.onEvent = (e) => { if (e.type === 'lightning' || e.type === 'thunder') evs.push({ ...e, at: +w.t.toFixed(2) }); prevOn?.(e); };
  for (let i = 0; i < 4800; i++) window.__origUp(0.05);
  const nonThunderStrikes = evs.filter((e) => e.type === 'lightning').length;

  // C) Thunderstorm over 10 simulated minutes -> irregular gaps + distance-scaled thunder delays
  evs.length = 0;
  w.setWeather({ precip: 'rain', intensity: 0.9, thunder: true, fog: 0.08, clouds: 1.0, wind: 0.6 });
  for (let i = 0; i < 12000; i++) window.__origUp(0.05);
  const ltEvs = evs.filter((e) => e.type === 'lightning');
  const thEvs = evs.filter((e) => e.type === 'thunder');
  const gaps = [];
  for (let i = 1; i < ltEvs.length; i++) gaps.push(ltEvs[i].at - ltEvs[i - 1].at);

  // D) Delayed thunder & staggered varied villager reactions on a controlled near strike
  w.setWeather({ precip: 'rain', intensity: 0.6, thunder: false, fog: 0, clouds: 0.8, wind: 0.2 });
  w.setTimeMode('day'); w.settleHour();
  for (let i = 0; i < 100; i++) window.__origUp(0.05);
  for (const c of w.characters) { if (c.hidden) c.brain.exitHome(); c.brain.react = null; if (c.brain.state === 'react') c.brain.state = 'idle'; }
  evs.length = 0;
  const sNear = w.triggerLightning('near');
  const reactsBeforeThunder = w.characters.filter((c) => c.brain.state === 'react').length;
  // Advance past thunder delay + stagger window
  const reactTimes = new Set();
  let startles = 0, notices = 0;
  const seenCh = new Set();
  for (let i = 0; i < Math.ceil((sNear.delay + 0.9) / 0.05); i++) {
    window.__origUp(0.05);
    for (const c of w.characters) {
      if (!seenCh.has(c) && c.brain.state === 'react' && c.brain.react) {
        seenCh.add(c);
        reactTimes.add(+w.t.toFixed(2));
        if (c.brain.react.type === 'startle') startles++;
        else notices++;
      }
    }
  }
  const thunderFired = evs.find((e) => e.type === 'thunder' && e.id === sNear.id);
  const actualDelay = thunderFired ? +(thunderFired.at - (sNear.firedAt ?? 0)).toFixed(2) : null;
  const outdoorCount = w.characters.filter((c) => !c.hidden).length;

  w.onEvent = prevOn;
  return {
    maxIn1s, accepted, suppressed, nonThunderStrikes,
    stormStrikes: ltEvs.length, stormThunders: thEvs.length,
    gapSpread: gaps.length >= 2 ? +(Math.max(...gaps) - Math.min(...gaps)).toFixed(1) : 0,
    reactsBeforeThunder, reacted: seenCh.size, outdoorCount, distinctReactTicks: reactTimes.size,
    startles, notices, thunderReceived: !!thunderFired, expectedDelay: sNear.delay,
  };
});
console.log('lightning sim checks:', JSON.stringify(simChecks));
assert.ok(simChecks.maxIn1s <= 3, `photosensitivity cap violated: ${simChecks.maxIn1s} flashes in 1s`);
assert.ok(simChecks.suppressed > 0, 'rapid spam strikes must be suppressed');
assert.equal(simChecks.nonThunderStrikes, 0, 'no spontaneous strikes without thunder');
assert.ok(simChecks.stormStrikes >= 5 && simChecks.stormThunders >= 4, `expected >= 5 storm strikes (${simChecks.stormStrikes})`);
assert.ok(simChecks.gapSpread > 10, `cadence must not be periodic (spread ${simChecks.gapSpread}s)`);
assert.equal(simChecks.thunderReceived, true, 'delayed thunder event must fire');
assert.equal(simChecks.reactsBeforeThunder, 0, 'villagers must not all flinch before thunder arrives');
assert.ok(simChecks.reacted >= 2 && simChecks.reacted < simChecks.outdoorCount, `reactions must be varied subset (${simChecks.reacted}/${simChecks.outdoorCount})`);
assert.ok(simChecks.distinctReactTicks >= 2, `reactions must be staggered in time (${simChecks.distinctReactTicks} distinct ticks)`);

// ---- 3. Happenings integration: thunderRain & lightningStrike still work and trigger real lightning + damage
const hapRes = await p.evaluate(() => {
  const mw = window.__mw, w = mw.world, H = mw.happenings;
  w.setTimeMode('day'); w.settleHour();
  w.setWeather({ precip: 'rain', intensity: 0.7, thunder: true, fog: 0.05, clouds: 0.9, wind: 0.4 });
  for (let i = 0; i < 40; i++) window.__origUp(0.05);
  H.ledger.clear();
  const prevOn = w.onEvent;
  const ltLog = [];
  w.onEvent = (e) => { if (e.type === 'lightning') ltLog.push(e); prevOn?.(e); };

  const out = {};
  for (const id of ['thunderRain', 'lightningStrike']) {
    const beforeLt = ltLog.length;
    const beforeDmg = H.ledger.damage.length;
    const ok = H.force(id);
    for (let i = 0; i < 1600; i++) {
      window.__origUp(0.05);
      if (H.active().every((r) => r.id !== id)) break;
    }
    const stillRunning = H.active().some((r) => r.id === id);
    out[id] = {
      started: !!ok,
      finished: !stillRunning,
      lightningTriggered: ltLog.length - beforeLt,
      damageAdded: H.ledger.damage.length - beforeDmg,
      errors: H.errors.slice(),
    };
  }
  w.onEvent = prevOn;
  return out;
});
console.log('lightning happenings:', JSON.stringify(hapRes));
assert.ok(hapRes.thunderRain.started && hapRes.thunderRain.finished, 'thunderRain must start and finish cleanly');
assert.ok(hapRes.thunderRain.lightningTriggered >= 1, 'thunderRain must trigger real lightning');
assert.ok(hapRes.thunderRain.damageAdded >= 1, 'thunderRain must still leave puddle damage');
assert.ok(hapRes.lightningStrike.started && hapRes.lightningStrike.finished, 'lightningStrike must start and finish cleanly');
assert.ok(hapRes.lightningStrike.lightningTriggered >= 1, 'lightningStrike must trigger real near bolt');
assert.ok(hapRes.lightningStrike.damageAdded >= 1, 'lightningStrike must still leave fallen branch damage');
assert.equal(hapRes.lightningStrike.errors.length, 0, 'zero happening errors');

await b.close();

// ---- 4. Rendered frame envelope & photosensitivity pixel check
const py = `
import json, sys
import numpy as np
from PIL import Image

TMP = sys.argv[1]
def rgb(fn): return np.asarray(Image.open(f'{TMP}/{fn}').convert('RGB'), dtype=float)
def luma(a): return a[:,:,0]*0.2126 + a[:,:,1]*0.7152 + a[:,:,2]*0.0722

pre_rgb = rgb('pre.png')
pre_l = luma(pre_rgb)
pre_mean = float(pre_l.mean())
pre_sky = pre_rgb[10:140, :, :]
pre_sky_l = float(luma(pre_sky).mean())
pre_sky_p999 = float(np.percentile(luma(pre_rgb[10:180, :, :]), 99.9))

out = {'pre_mean': round(pre_mean, 2), 'pre_sky': round(pre_sky_l, 2), 'frames': {}}
for name in ['sheet', 'mid-0', 'mid-40', 'mid-80', 'mid-160', 'mid-320', 'near-peak']:
    a = rgb(f'{name}.png')
    l = luma(a)
    m = float(l.mean())
    sky = a[10:140, :, :]
    sky_delta_rgb = (sky - pre_sky).mean(axis=(0, 1))
    out['frames'][name] = {
        'mean_luma': round(m, 2),
        'delta_pct_255': round((m - pre_mean) / 255.0 * 100.0, 2),
        'delta_pct_rel': round((m - pre_mean) / max(1.0, pre_mean) * 100.0, 2),
        'sky_delta_luma': round(float(luma(sky).mean()) - pre_sky_l, 2),
        'sky_p999': round(float(np.percentile(luma(a[10:180, :, :]), 99.9)), 2),
        'sky_r_minus_b_delta': round(float(sky_delta_rgb[0] - sky_delta_rgb[2]), 2),
    }
out['pre_sky_p999'] = round(pre_sky_p999, 2)
print(json.dumps(out, indent=2))
`;
const envRes = JSON.parse(execFileSync('python3', ['-I', '-c', py, TMP], { encoding: 'utf8' }));
fs.rmSync(TMP, { recursive: true, force: true });
console.log('lightning pixel envelope:', JSON.stringify(envRes));

const nearF = envRes.frames['near-peak'];
const mid0 = envRes.frames['mid-0'];
const mid320 = envRes.frames['mid-320'];
const sheetF = envRes.frames['sheet'];

// Hard photosensitivity ceilings on rendered frames: <= +35% peak mean luma delta (both of full scale 255 and relative!)
assert.ok(nearF.delta_pct_255 <= 35 && nearF.delta_pct_rel <= 35, `near strike exceeds +35% luma ceiling: ${JSON.stringify(nearF)}`);
assert.ok(mid0.delta_pct_255 <= 25 && mid0.delta_pct_rel <= 30, `mid strike exceeds ceiling: ${JSON.stringify(mid0)}`);
assert.ok(sheetF.delta_pct_rel < nearF.delta_pct_rel, 'sheet flash must be softer than near strike');
assert.ok(mid0.sky_p999 > envRes.pre_sky_p999 + 45, `mid bolt must produce bright sky spike (${mid0.sky_p999} vs pre ${envRes.pre_sky_p999})`);
assert.ok(nearF.sky_r_minus_b_delta <= 2.0, `lightning must be cool blue-white, never red strobing (R-B delta=${nearF.sky_r_minus_b_delta})`);
assert.ok(Math.abs(mid320.delta_pct_255) < 3.0, `mid strike must decay back near baseline by 320 ms (delta=${mid320.delta_pct_255}%)`);
assert.equal(errs.length, 0, 'page errors: ' + errs.slice(0, 3).join(' | '));
console.log('LIGHTNING_PASS');
