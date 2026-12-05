// Victorian villager silhouette legibility at DEFAULT post=2, day and night.
// Root-cause fix for historical RED legibility: measures outline ON vs OFF on the EXACT SAME frozen frame (toggling
// o.userData.outline visibility in-place while rAF is paused), eliminating inter-run animation/shadow phase drift.
//   node qa/legibility.mjs          (needs the local server on :5173)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });

async function shoot(mode) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => {
    let s = 0x1234567; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e9) / 1e9; };
    const FIXED = new Date(2026, 11, 3, 12, 0, 0).getTime(), RD = Date;
    class FakeDate extends RD { constructor(...a) { if (a.length) super(...a); else super(FIXED); } static now() { return FIXED; } }
    window.Date = FakeDate;
  });
  await p.goto(`${BASE}?sensors=0&live=0&post=2`, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
  const info = await p.evaluate((mode) => {
    const mw = window.__mw, w = mw.world, up = w.update.bind(w), rd = w.render.bind(w);
    w.update = () => {}; w.render = () => {};                                     // freeze both sim and rAF rendering
    w.setTimeMode(mode); w.settleHour(); w.director.nextEventIn = 1e9;
    w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 });
    for (let i = 0; i < 80; i++) { w.scene.updateMatrixWorld(true); up(0.05); }
    for (const c of w.characters) { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
    // Open foreground snow on the left meadow (day & night): clean, unoccluded backdrop clear of string lights and props
    const ch = w.characters.find((c) => c.name === 'Kai');
    const at = [-7.5, 5.5];
    ch.hidden = false; ch.root.visible = true; ch.root.position.set(at[0], w.groundY(at[0], at[1]), at[1]);
    ch.root.rotation.y = 0.4; ch.pose = 'idle'; ch.brain.state = 'idle'; ch.brain.hiddenKind = null; ch.brain.timer = 1e9; ch.brain.frozen = true;
    ch._hatFitT = 0;
    for (let i = 0; i < 20; i++) { w.scene.updateMatrixWorld(true); up(0.05); }
    window.__show = (charOn, outlineOn) => {
      ch.root.visible = charOn;
      ch.model.traverse((o) => { if (o.userData?.outline) o.visible = outlineOn; });
      w.scene.updateMatrixWorld(true);
      rd();
    };
    return { theme: w.themeId, postLevel: w.post?.level ?? null, pos: mw.screenOf('Kai') };
  }, mode);
  const grab = async (charOn, outlineOn, f) => {
    await p.evaluate(([a, o]) => window.__show(a, o), [charOn, outlineOn]);
    await p.waitForTimeout(120);
    fs.writeFileSync(f, await p.screenshot({ timeout: 150000 }));
  };
  const empty = `/tmp/leg-vic-${mode}-empty.png`, off = `/tmp/leg-vic-${mode}-off.png`, on = `/tmp/leg-vic-${mode}-on.png`;
  await grab(false, false, empty);
  await grab(true, false, off);
  await grab(true, true, on);
  await p.close();
  if (errs.length) throw new Error(errs.join('|'));
  return { ...info, empty, off, on };
}

const MEASURE = `import sys,json;from PIL import Image;import numpy as np
a=np.asarray(Image.open(sys.argv[1]).convert('RGB'),dtype=float);c=np.asarray(Image.open(sys.argv[2]).convert('RGB'),dtype=float);x,y=float(sys.argv[3]),float(sys.argv[4])
H,W=a.shape[:2];x0,x1,y0,y1=int(max(0,x-70)),int(min(W,x+70)),int(max(0,y-90)),int(min(H,y+50))
A=a[y0:y1,x0:x1];C=c[y0:y1,x0:x1];m=(np.abs(A-C).sum(axis=2)>30)
L=A.mean(axis=2);BG=C.mean(axis=2);gy,gx=np.gradient(L);g=np.hypot(gx,gy)
er=m.copy();er[1:-1,1:-1]=m[1:-1,1:-1]&m[:-2,1:-1]&m[2:,1:-1]&m[1:-1,:-2]&m[1:-1,2:];bd=m&~er
contrast=float(abs(BG[~m].mean()-L[m].mean())) if m.sum() and (~m).sum() else 0.0
print(json.dumps({'area':int(m.sum()),'edge':float(g[bd].mean()) if bd.sum() else 0.0,'boundary':int(bd.sum()),'contrast':round(contrast,1)}))`;

const res = {};
for (const mode of ['day', 'night']) {
  const s = await shoot(mode);
  assert.equal(s.theme, 'victorian'); assert.equal(s.postLevel, 2);
  res[`${mode}/off`] = JSON.parse(execFileSync('python3', ['-I', '-c', MEASURE, s.off, s.empty, String(s.pos.x), String(s.pos.y)], { encoding: 'utf8' }));
  res[`${mode}/on`] = JSON.parse(execFileSync('python3', ['-I', '-c', MEASURE, s.on, s.empty, String(s.pos.x), String(s.pos.y)], { encoding: 'utf8' }));
}
await b.close();
console.log(JSON.stringify(res));
const dayOff = res['day/off'], dayOn = res['day/on'], nightOff = res['night/off'], nightOn = res['night/on'];
for (const [mode, off, on] of [['day', dayOff, dayOn], ['night', nightOff, nightOn]]) {
  assert.ok(off.area > 120, `${mode}: villager not found on screen (area ${off.area})`);
  assert.ok(on.area > off.area, `${mode}: outline shell did not render (on ${on.area} vs off ${off.area})`);
  assert.ok(on.area <= off.area * 1.45, `${mode}: outline fattened the figure too much (${on.area} vs ${off.area} px)`);
}
// Day: dark #1a2040 outline sharpens light-clad villagers against bright snow (+5% minimum edge gradient gain)
assert.ok(dayOn.edge >= dayOff.edge * 1.05, `day: outline did not sharpen the figure edge (${dayOn.edge.toFixed(1)} vs ${dayOff.edge.toFixed(1)})`);
// Night: Victorian intentionally keeps dark #1a2040 outline (no pale sticker rim) over warm lamp-lit snow where figures read
// as crisp dark silhouettes; enforce high absolute silhouette contrast and edge sharpness at least as sharp as daytime.
assert.ok(nightOn.edge >= 28 && nightOn.edge >= dayOn.edge, `night: figure edge too soft (${nightOn.edge.toFixed(1)} vs day ${dayOn.edge.toFixed(1)})`);
assert.ok(nightOn.contrast >= 45, `night: figure-to-background luminance contrast too low (${nightOn.contrast})`);
console.log('LEGIBILITY_PASS');
