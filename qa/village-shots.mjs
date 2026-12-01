// Visual evidence for the village: an evolved world (a few days old) plus close-ups of an errand mid-action.
//   node qa/village-shots.mjs   ->  qa/out/village-*.png
import fs from 'node:fs';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
import { withFlags } from './_boot.mjs';
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173';
const OUT = new URL('./out/', import.meta.url).pathname; fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
// a village that has been running for about a week
await page.addInitScript(() => {
  const today = new Date(); const key = `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`;
  const sap = (born, u, v) => ({ born, u, v, planted: true });
  localStorage.setItem('mw-world-v1', JSON.stringify({ v: 1, days: 9, lastDay: key, traits: {}, aff: {}, gifts: 6, folk: 4, evAt: {}, stats: {}, village: { logs: 9, folk: 4, saplings: [sap(1, 0.1, 0.2), sap(2, 0.4, 0.3), sap(4, 0.7, 0.1), sap(6, 0.2, 0.9), sap(8, 0.55, 0.5)] } }));
});
await page.goto(withFlags(BASE), { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 90000 });
await page.waitForTimeout(1500);
await page.evaluate(() => { const mw = window.__mw, w = mw.world; w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 }); w.director.nextEventIn = 1e9; mw.advance(60); w.render(); });
await page.waitForTimeout(500);
await page.screenshot({ path: OUT + 'village-day-evolved.png' });

// project a world point to pixel coordinates, then crop around it
const crop = async (name, wx, wy, wz, w = 640, h = 400) => {
  const p = await page.evaluate(([x, y, z]) => { const wd = window.__mw.world; wd.render(); const v = new wd.camera.position.constructor(x, y, z).project(wd.camera); return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight }; }, [wx, wy, wz]);
  const x = Math.max(0, Math.min(1920 - w, Math.round(p.x - w / 2))), y = Math.max(0, Math.min(1080 - h, Math.round(p.y - h / 2)));
  await page.screenshot({ path: OUT + name, clip: { x, y, width: w, height: h } });
};
const isolate = (idx) => page.evaluate((i) => {
  const w = window.__mw.world, keep = w.characters[i];
  for (const o of w.characters) if (o !== keep) { o.brain.endTask?.(); o.hidden = true; o.root.visible = false; o.brain.state = 'hidden'; o.brain.hiddenKind = 'offstage'; o.brain.timer = 1e9; o.brain.frozen = true; }
  keep.brain.endTask?.(); keep.hidden = false; keep.root.visible = true; keep.brain.state = 'idle'; keep.brain.frozen = false; keep.brain.timer = 0.1;
}, idx);
const stepUntil = (fn, maxSec = 60) => page.evaluate(async ([src, maxSec]) => { const mw = window.__mw, w = mw.world, f = new Function('w', 'return (' + src + ')(w)'); for (let t = 0; t < maxSec; t += 0.05) { mw.advance(0.05); if (f(w)) return +t.toFixed(1); } return null; }, [fn.toString(), maxSec]);

// 1. someone at the cabin door: it is open and the windows glow
await isolate(2);
await page.evaluate(() => { const w = window.__mw.world, ch = w.characters[2]; ch.root.position.set(-6, 0, 2.5); window.__mw.advance(1); ch.brain.begin(w.theme.tasks.find((t) => t.id === 'visitHome')); });
const tDoor = await stepUntil((w) => w.theme.props.cabin.open > 0.85 && !w.characters[2].hidden, 40);
await page.evaluate(() => window.__mw.world.render());
await crop('village-door-open.png', -9.6, 1.0, 1.0, 760, 480);

// 2. stoking the fire: a log in hand at the woodpile, then flying to the fire
await page.evaluate(() => { const w = window.__mw.world, ch = w.characters[3]; const V = w.theme.props.village; V.ledger.logs = 8; V.state.fuel = 0.12; });
await isolate(3);
await page.evaluate(() => { const w = window.__mw.world; w.characters[3].root.position.set(-1, 0, -1); window.__mw.advance(1); w.characters[3].brain.begin(w.theme.tasks.find((t) => t.id === 'stokeFire')); });
const tLog = await stepUntil((w) => w.characters[3].item && Math.hypot(w.characters[3].root.position.x + 5.7, w.characters[3].root.position.z + 0.5) < 1.2, 40);
await crop('village-woodpile.png', -5.7, 1.0, -1.2, 760, 480);
const tToss = await stepUntil((w) => w.projectiles.length > 0, 30);
await crop('village-fire-toss.png', 0, 1.0, 2.6, 760, 480);

// 3. rolling a snowball: the ball is big and the trail behind it is bare ground
await page.evaluate(() => { const w = window.__mw.world; w.theme.props.snowman.set(0); const vv = w.theme.props.village; vv.state.folkReadyAt = 0; });
await isolate(4);
await page.evaluate(() => { const w = window.__mw.world; w.characters[4].root.position.set(0, 0, -2); window.__mw.advance(1); w.characters[4].brain.begin(w.theme.tasks.find((t) => t.id === 'rollSnowball')); });
const tRoll = await stepUntil((w) => { const b = w.characters[4].brain.st?.ball; return !!b && b.scale.x > 0.45 && b.position.x !== 0; }, 40);
const ballAt = await page.evaluate(() => { const b = window.__mw.world.characters[4].brain.st?.ball; return b ? [b.position.x, b.position.z] : [4, 2]; });
await crop('village-snowball.png', ballAt[0], 0.8, ballAt[1], 760, 480);

console.log(JSON.stringify({ tDoor, tLog, tToss, tRoll, ballAt, errors }));
await browser.close();
