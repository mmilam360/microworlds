// Numbers behind the picture's LOOK, so a later change cannot quietly undo it:
//   1. the miniature tilt-shift: far hills are measurably softer than with the effect off, the walking band is not blurred
//   2. no hard horizontal seam through the firelight (a sprite sunk into the snow once drew a ruler-straight line across the glow)
//   3. the post chain survives: forced quality levels 0/1/2 all render, and the step-down is one-way
//   node qa/look-check.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const errs = [];

async function shot(post, mode, close = false) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => { let s = 0x2545f491; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e9) / 1e9; }; });
  await p.goto(`${BASE}?sensors=0&live=0&post=${post}`, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 90000 });
  await p.evaluate(({ mode, close }) => {
    const mw = window.__mw, w = mw.world, up = w.update.bind(w); w.update = () => {};
    w.setTimeMode(mode); w.settleHour(); w.director.nextEventIn = 1e9; w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 });
    for (let i = 0; i < 160; i++) up(0.05);
    for (const c of w.characters) c.root.visible = false;
    if (close) { const cam = w.camera; w._camera = () => {}; const X = -3.2, Z = 2.6, el = 38 * Math.PI / 180, D = 9; cam.position.set(X, Math.sin(el) * D + 0.4, Z + Math.cos(el) * D); cam.quaternion.identity(); cam.fov = 30; cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); cam.lookAt(X, 0.3, Z); cam.updateMatrixWorld(true); }
    w._light(); w.render();
  }, { mode, close });
  await p.waitForTimeout(250);
  const level = await p.evaluate(() => window.__mw.world.post.level);
  const file = `/tmp/look-${post}-${mode}${close ? '-fire' : ''}.png`; fs.writeFileSync(file, await p.screenshot({ timeout: 150000, clip: { x: 0, y: 0, width: 1280, height: 720 } })); await p.close();
  return { file, level };
}
const py = (code, ...args) => JSON.parse(execFileSync('python3', ['-I', '-c', code, ...args], { encoding: 'utf8' }));
const SHARP = `import sys,json;from PIL import Image;import numpy as np
def sharp(path,y0,y1,x0=0.05,x1=0.95):
    a=np.asarray(Image.open(path).convert('L'),dtype=float);h,w=a.shape;a=a[int(h*y0):int(h*y1),int(w*x0):int(w*x1)];return float(np.abs(a[1:-1,1:-1]*4-a[:-2,1:-1]-a[2:,1:-1]-a[1:-1,:-2]-a[1:-1,2:]).mean())
p0,p2=sys.argv[1],sys.argv[2];print(json.dumps({'far':sharp(p2,.22,.34)/sharp(p0,.22,.34),'band':sharp(p2,.55,.72)/sharp(p0,.55,.72)}))`;
const SEAM = `import sys,json;from PIL import Image;import numpy as np
a=np.asarray(Image.open(sys.argv[1]).convert('L'),dtype=float);h,w=a.shape;s=a[:,int(w*.1):int(w*.75)];d=np.median(np.abs(s[1:]-s[:-1]),axis=1);y=int(np.argmax(d));print(json.dumps({'step':float(d[y]),'y':y}))`;

const plain = await shot(0, 'day'), mini = await shot(2, 'day');
const r = py(SHARP, plain.file, mini.file);
console.log('tilt-shift:', JSON.stringify({ farHillsSharpness: +r.far.toFixed(2), walkingBandSharpness: +r.band.toFixed(2) }));
assert.ok(r.far < 0.7, `the far hills are not clearly soft (ratio ${r.far.toFixed(2)} >= 0.70)`);
assert.ok(r.band > 0.92, `the walking band got blurred (ratio ${r.band.toFixed(2)} <= 0.92)`);

const fire = await shot(2, 'night', true), fire0 = await shot(0, 'night', true);
for (const f of [fire, fire0]) { const s = py(SEAM, f.file); console.log(`fire seam (${f === fire ? 'miniature' : 'plain'}):`, JSON.stringify(s)); assert.ok(s.step < 6, `a hard horizontal seam crosses the firelight: row step ${s.step.toFixed(1)} at y=${s.y}`); }

assert.deepEqual([plain.level, mini.level], [0, 2], 'forced quality levels were not honoured');

// ---- light on the snow: lamp pools at night, cloud shadows by day, sparkle, breath in the cold
{
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }); p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${BASE}?sensors=0&live=0&post=0`, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 90000 });
  const r = await p.evaluate(() => {
    const mw = window.__mw, w = mw.world, up = w.update.bind(w); w.update = () => {}; w.render = () => {}; w.director.nextEventIn = 1e9;
    const find = (tag) => { const out = []; w.theme.group.traverse((o) => { if (o.userData[tag]) out.push(o); }); return out; };
    const o = {};
    w.setTimeMode('night'); w.settleHour(); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 }); for (let i = 0; i < 100; i++) up(0.05);
    o.lampPools = find('lampPool').length; o.lampPoolNight = Math.max(...find('lampPool').map((m) => m.material.opacity));
    const sp = find('sparkle')[0]; const lit = () => { let n = 0; const c = sp.geometry.attributes.color.array; for (let i = 0; i < c.length; i += 3) if (c[i + 2] > 0.2) n++; return n; };
    let nightLit = 0; for (let i = 0; i < 60; i++) { up(0.05); nightLit = Math.max(nightLit, lit()); }
    w.setTimeMode('day'); w.settleHour(); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.7, wind: 0.2 }); for (let i = 0; i < 100; i++) up(0.05);
    o.lampPoolDay = Math.max(...find('lampPool').map((m) => m.material.opacity));
    const cs = find('cloudShadow')[0]; o.cloudShadowOpacity = +cs.material.opacity.toFixed(3); const off0 = cs.material.map.offset.x; for (let i = 0; i < 100; i++) up(0.05); o.cloudShadowDrift = +Math.abs(cs.material.map.offset.x - off0).toFixed(4);
    w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.05, wind: 0.1 }); for (let i = 0; i < 100; i++) up(0.05);
    let dayLit = 0; for (let i = 0; i < 60; i++) { up(0.05); dayLit = Math.max(dayLit, lit()); }
    { let moon = null; w.theme.group.traverse((m) => { if (m.userData.lunarPhase != null) moon = m; }); o.moonPhase = moon ? +moon.userData.lunarPhase.toFixed(3) : null; o.moonTex = !!moon?.material.map; }
    o.sparkleCount = sp.geometry.attributes.position.count; o.sparkleDay = dayLit; o.sparkleNight = nightLit;
    const b0 = w.breaths || 0; for (let i = 0; i < 20 * 60; i++) up(0.05); o.breathsPerMin = (w.breaths || 0) - b0;
    return o;
  });
  await p.close();
  console.log('ground light:', JSON.stringify(r));
  assert.ok(r.lampPools >= 4 && r.lampPoolNight > 0.25 && r.lampPoolDay < 0.05, 'lamps should throw a pool of light on the snow at night only: ' + JSON.stringify(r));
  assert.ok(r.cloudShadowOpacity > 0.05 && r.cloudShadowDrift > 0.002, 'cloud shadows should be visible under cloud and drifting: ' + JSON.stringify(r));
  assert.ok(r.sparkleCount >= 100 && r.sparkleDay >= 3 && r.sparkleNight < r.sparkleDay + 2, 'snow should sparkle in the sun: ' + JSON.stringify(r));
  assert.ok(r.moonPhase != null && r.moonPhase >= 0 && r.moonPhase < 1 && r.moonTex, 'the moon should follow the calendar: ' + JSON.stringify(r));
  assert.ok(r.breathsPerMin >= 20, 'villagers should breathe visible clouds in the cold: ' + JSON.stringify(r));
}
const lv = await shot(1, 'day'); assert.equal(lv.level, 1, 'quality level 1 not honoured');
assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
await b.close();
console.log('LOOK_CHECK_PASS');
