// (By day the figure stands at (12, 3): open snow with a plain snow backdrop on screen - at (6.5, 3.2) the deep woods sit behind the head, so the
// background edge is already strong there and says nothing about the outline. At night (6.5, 3.2) is the better-lit patch, where the pale rim shows.)
// Can a 20-40 px villager be told apart from the snow? Puts one villager on open snow in the middle of the walking band at the
// real product camera, renders with and without them (same frame, same light), and measures along their silhouette:
//   edge strength  = mean luminance gradient on the boundary of the figure          (more = a cleaner cut-out against the ground)
//   figure size    = pixel area of the figure                                       (an outline must not fatten the person)
// Compares the outline ON against ?outline=0, by day and by night.      node qa/legibility.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
async function shoot(outline, mode) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => {
    let s = 0x1234567; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e9) / 1e9; };
    // the date is part of the fixture too: today's outfit colours (hat, scarf) are seeded from it, and a scarf that is nearer or farther from the night
    // snow in colour moves the measured area by 5-10% without anything about the outline changing. Freeze the clock at a fixed noon.
    const FIXED = new Date(2026, 11, 3, 12, 0, 0).getTime(), RD = Date;
    class FakeDate extends RD { constructor(...a) { if (a.length) super(...a); else super(FIXED); } static now() { return FIXED; } }
    window.Date = FakeDate;
  });
  await p.goto(`${BASE}?sensors=0&live=0&post=2&outline=${outline}`, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 90000 });
  const pos = await p.evaluate((mode) => {
    const mw = window.__mw, w = mw.world, up = w.update.bind(w); w.update = () => {};
    w.setTimeMode(mode); w.settleHour(); w.director.nextEventIn = 1e9; w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 });
    for (let i = 0; i < 160; i++) up(0.05);
    for (const c of w.characters) { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
    const ch = w.characters.find((c) => c.name === 'Kai'); ch.hidden = false; ch.root.visible = true; { const at = mode === 'day' ? [12.0, 3.0] : [6.5, 3.2]; ch.root.position.set(at[0], 0, at[1]); } ch.root.rotation.y = 0.4; ch.pose = 'idle'; ch.brain.state = 'idle'; ch.brain.hiddenKind = null; ch.brain.timer = 1e9; ch.brain.frozen = true;   // (an 'offstage' villager at night walks back in through the gate by itself)
    for (let i = 0; i < 20; i++) up(0.05);                                                   // idle clip settles
    window.__show = (on) => { ch.root.visible = on; w.render(); };
    return mw.screenOf('Kai');
  }, mode);
  const grab = async (on, f) => { await p.evaluate((on) => window.__show(on), on); await p.waitForTimeout(250); fs.writeFileSync(f, await p.screenshot({ timeout: 150000 })); };
  const a = `/tmp/leg-${outline}-${mode}-with.png`, c = `/tmp/leg-${outline}-${mode}-without.png`;
  await grab(true, a); await grab(false, c); await p.close();
  if (errs.length) throw new Error(errs.join('|'));
  return { a, c, pos };
}
const MEASURE = `import sys,json;from PIL import Image;import numpy as np
a=np.asarray(Image.open(sys.argv[1]).convert('RGB'),dtype=float);c=np.asarray(Image.open(sys.argv[2]).convert('RGB'),dtype=float);x,y=float(sys.argv[3]),float(sys.argv[4])
H,W=a.shape[:2];x0,x1,y0,y1=int(max(0,x-70)),int(min(W,x+70)),int(max(0,y-90)),int(min(H,y+50))
A=a[y0:y1,x0:x1];C=c[y0:y1,x0:x1];m=(np.abs(A-C).sum(axis=2)>30)
L=A.mean(axis=2);gy,gx=np.gradient(L);g=np.hypot(gx,gy)
# boundary of the figure mask (mask minus its erosion), measured on the WITH image
er=m.copy();er[1:-1,1:-1]=m[1:-1,1:-1]&m[:-2,1:-1]&m[2:,1:-1]&m[1:-1,:-2]&m[1:-1,2:];bd=m&~er
print(json.dumps({'area':int(m.sum()),'edge':float(g[bd].mean()) if bd.sum() else 0.0,'boundary':int(bd.sum())}))`;
const res = {};
for (const mode of ['day', 'night']) for (const o of [0, 1]) { const s = await shoot(o, mode); res[`${mode}/${o ? 'on' : 'off'}`] = JSON.parse(execFileSync('python3', ['-I', '-c', MEASURE, s.a, s.c, String(s.pos.x), String(s.pos.y)], { encoding: 'utf8' })); }
await b.close();
console.log(JSON.stringify(res));
for (const mode of ['day', 'night']) {
  const on = res[`${mode}/on`], off = res[`${mode}/off`];
  assert.ok(off.area > 150, `${mode}: the villager was not found on screen (area ${off.area})`);
  // Measured on a clean mask (still trees behind the figure, so the with/without frames differ only by the figure): by day a dark figure on bright snow
  // already has a strong edge and the outline adds ~10% (1.09-1.11x); at night, where the figure melts into dark snow, it more than doubles it (2.2x).
  // (The earlier 1.2x day bar was calibrated while swaying trees polluted the mask and dragged the baseline down.)
  const need = mode === 'day' ? 1.05 : 1.5;
  assert.ok(on.edge >= off.edge * need, `${mode}: the outline did not sharpen the figure's edge enough (${on.edge.toFixed(1)} vs ${off.edge.toFixed(1)}, needs ${need}x)`);
  assert.ok(on.area <= off.area * 1.45, `${mode}: the outline fattened the figure too much (${on.area} vs ${off.area} px)`);
}
console.log('LEGIBILITY_PASS');
