// A villager standing still is never frozen: breathing, a weight shift, a slow turn of the hips - layered over the idle clip.
// Samples an idle villager's head for a few seconds with the living-idle layer ON and OFF (?life=0) and compares how much it moves.
//   node qa/motion.mjs
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
async function run(life) {
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => { let s = 0x7777; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e9) / 1e9; }; });
  await p.goto(`${BASE}?sensors=0&live=0&post=0&life=${life}`, { waitUntil: 'load' }); // post=0: bone-position math only, no rendering
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
  const r = await p.evaluate(() => {
    const mw = window.__mw, w = mw.world, T = mw.THREE, up = w.update.bind(w); w.update = () => {}; w.render = () => {}; w.director.nextEventIn = 1e9; w.setTimeMode('day'); w.settleHour();
    for (let i = 0; i < 40; i++) up(0.05);
    const ch = w.characters.find((c) => c.name === 'Kai'); for (const c of w.characters) if (c !== ch) { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
    ch.brain.endTask?.(); ch.holdItem(null); ch.hidden = false; ch.root.visible = true; ch.brain.state = 'idle'; ch.brain.hiddenKind = null; ch.brain.timer = 1e9; ch.brain.frozen = true; ch.root.position.set(2, w.groundY(2, -4), -4); ch.pose = 'idle';
    for (let i = 0; i < 20; i++) up(0.05);
    const head = ch.bones.head, hips = ch.bones.hip, v = new T.Vector3(), hs = [], ys = [];
    for (let i = 0; i < 12 * 4; i++) { for (let k = 0; k < 5; k++) up(0.05); ch.root.updateWorldMatrix(true, true); head.getWorldPosition(v); hs.push(v.x); ys.push(v.y); }
    const sd = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };
    return { theme: w.themeId, sx: sd(hs), sy: sd(ys), clip: ch.cur };
  });
  await p.close(); if (errs.length) throw new Error(errs.join('|')); return r;
}
const off = await run(0), on = await run(1);
console.log(JSON.stringify({ off, on }));
assert.equal(on.theme, 'victorian');
assert.ok(/Idle/.test(on.clip), 'the villager was not idling: ' + on.clip);
assert.ok(on.sx > off.sx * 1.25 + 0.0004, `no living idle: head sway ${on.sx.toFixed(4)} vs ${off.sx.toFixed(4)} with only the clip`);
assert.ok(on.sx < 0.1 && on.sy < 0.1, 'the idle layer must stay subtle');
await b.close();
console.log('MOTION_PASS');
