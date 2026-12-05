// Numbers behind the Victorian picture's LOOK at DEFAULT post=2:
//   1. miniature tilt-shift: far hills/pines are measurably softer with post=2 than post=0; foreground street band stays sharp
//   2. no hard horizontal seam across the bonfire glow at night (post=2 and post=0)
//   3. post quality levels 0, 1, 2 are all honoured
//   4. Victorian night lamps glow at night (dim by day), and offline (live=0) villagers emit cold-breath puffs
//   node qa/look-check.mjs          (needs the local server on :5173)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const errs = [];

async function shot(post, mode, fireOff = false) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => { let s = 0x2545f491; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e9) / 1e9; }; });
  await p.goto(`${BASE}?sensors=0&live=0&post=${post}`, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
  const meta = await p.evaluate(({ mode, fireOff }) => {
    const mw = window.__mw, w = mw.world, up = w.update.bind(w); w.update = () => {};
    w.setTimeMode(mode); w.settleHour(); w.director.nextEventIn = 1e9; w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 });
    for (let i = 0; i < 80; i++) up(0.05);
    for (const c of w.characters) c.root.visible = false;
    if (fireOff && w.theme.props?.fire?.group) w.theme.props.fire.group.visible = false;
    w._light(); w.render();
    return { theme: w.themeId, level: w.post?.level ?? null };
  }, { mode, fireOff });
  await p.waitForTimeout(200);
  const file = `/tmp/look-vic-${post}-${mode}${fireOff ? '-nofire' : ''}.png`;
  fs.writeFileSync(file, await p.screenshot({ timeout: 150000, clip: { x: 0, y: 0, width: 1280, height: 720 } }));
  await p.close();
  return { file, ...meta };
}

const py = (code, ...args) => JSON.parse(execFileSync('python3', ['-I', '-c', code, ...args], { encoding: 'utf8' }));
const SHARP = `import sys,json;from PIL import Image;import numpy as np
def sharp(path,y0,y1,x0=0.05,x1=0.95):
    a=np.asarray(Image.open(path).convert('L'),dtype=float);h,w=a.shape;a=a[int(h*y0):int(h*y1),int(w*x0):int(w*x1)];return float(np.abs(a[1:-1,1:-1]*4-a[:-2,1:-1]-a[2:,1:-1]-a[1:-1,:-2]-a[1:-1,2:]).mean())
p0,p2=sys.argv[1],sys.argv[2];print(json.dumps({'far':sharp(p2,.14,.28)/sharp(p0,.14,.28),'band':sharp(p2,.54,.72)/sharp(p0,.54,.72)}))`;
const SEAM = `import sys,json;from PIL import Image;import numpy as np
a=np.asarray(Image.open(sys.argv[1]).convert('L'),dtype=float);b=np.asarray(Image.open(sys.argv[2]).convert('L'),dtype=float);h,w=a.shape
# measure ONLY the live firelight glow contribution (fireOn - fireOff) across the square so static benches/curbs are excluded
diff=np.clip(a-b,0,255)[int(h*.44):int(h*.72),int(w*.38):int(w*.62)]
d=np.median(np.abs(diff[1:]-diff[:-1]),axis=1);y=int(np.argmax(d));print(json.dumps({'step':round(float(d[y]),2),'y':y,'peak':round(float(diff.max()),1)}))`;

const plain = await shot(0, 'day'), mini = await shot(2, 'day');
assert.equal(plain.theme, 'victorian'); assert.equal(mini.theme, 'victorian');
const r = py(SHARP, plain.file, mini.file);
console.log('tilt-shift:', JSON.stringify({ farHillsSharpness: +r.far.toFixed(2), walkingBandSharpness: +r.band.toFixed(2) }));
assert.ok(r.far < 0.85, `the far hills/pines are not measurably softer with post=2 (ratio ${r.far.toFixed(2)} >= 0.85)`);
assert.ok(r.band > 0.90, `the walking band got blurred (ratio ${r.band.toFixed(2)} <= 0.90)`);

const fire = await shot(2, 'night', false), fireBg = await shot(2, 'night', true);
const fire0 = await shot(0, 'night', false), fire0Bg = await shot(0, 'night', true);
for (const [f, bg] of [[fire, fireBg], [fire0, fire0Bg]]) {
  const s = py(SEAM, f.file, bg.file);
  console.log(`fire seam (post=${f.level}):`, JSON.stringify(s));
  assert.ok(s.peak > 30, `live bonfire is not visible at night (peak ${s.peak})`);
  assert.ok(s.step < 6, `a hard horizontal seam crosses the firelight: row step ${s.step.toFixed(1)} at y=${s.y}`);
}
assert.deepEqual([plain.level, mini.level], [0, 2], 'forced quality levels 0 and 2 were not honoured');

// Victorian night lights & offline cold breath
{
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }); p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${BASE}?sensors=0&live=0&post=0`, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
  const o = await p.evaluate(() => {
    const w = window.__mw.world, up = w.update.bind(w); w.update = () => {}; w.render = () => {}; w.director.nextEventIn = 1e9;
    const lights = () => { const xs = []; w.theme.group.traverse((m) => { if (m.isPointLight) xs.push(m.intensity); }); return xs; };
    w.setTimeMode('night'); w.settleHour(); for (let i = 0; i < 80; i++) up(0.05);
    const nightMax = Math.max(...lights());
    w.setTimeMode('day'); w.settleHour(); for (let i = 0; i < 80; i++) up(0.05);
    const dayMax = Math.max(...lights());
    const b0 = w.breaths || 0; for (let i = 0; i < 20 * 60; i++) up(0.05);
    return { theme: w.themeId, lightCount: lights().length, nightMax: +nightMax.toFixed(2), dayMax: +dayMax.toFixed(2), breathsPerMin: (w.breaths || 0) - b0 };
  });
  await p.close();
  console.log('lighting+breath:', JSON.stringify(o));
  assert.equal(o.theme, 'victorian');
  assert.ok(o.lightCount >= 8 && o.nightMax > o.dayMax, 'Victorian night lights must brighten at night: ' + JSON.stringify(o));
  assert.ok(o.breathsPerMin >= 20, 'offline Victorian villagers must breathe visible clouds in the cold: ' + JSON.stringify(o));
}

const lv = await shot(1, 'day');
assert.equal(lv.level, 1, 'quality level 1 not honoured');
assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
await b.close();
console.log('LOOK_CHECK_PASS');
