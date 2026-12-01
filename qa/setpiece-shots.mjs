// Evidence shots for the set pieces (product view, no dev panel): qa/out/sp-*.png
//   node qa/setpiece-shots.mjs
import fs from 'node:fs';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const OUT = new URL('./out/', import.meta.url).pathname; fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(BASE + (BASE.includes('?') ? '&' : '?') + 'sensors=0&live=0', { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 90000 });
await page.waitForTimeout(1500);
const E = (fn, arg) => page.evaluate(fn, arg);
await E(() => { const mw = window.__mw, w = mw.world; w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 }); w.director.nextEventIn = 1e9; for (let i = 0; i < 300; i++) mw.advance(0.3); w.render(); });
await page.waitForTimeout(400); await page.screenshot({ path: OUT + 'sp-overview.png' });

const crop = async (name, x, y, z, w = 820, h = 500) => {
  const p = await E(([X, Y, Z]) => { const wd = window.__mw.world; wd.render(); const v = new window.__mw.THREE.Vector3(X, Y, Z).project(wd.camera); return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight }; }, [x, y, z]);
  const cx = Math.max(0, Math.min(1920 - w, Math.round(p.x - w / 2))), cy = Math.max(0, Math.min(1080 - h, Math.round(p.y - h / 2)));
  await page.screenshot({ path: OUT + name, clip: { x: cx, y: cy, width: w, height: h } });
};
const solo = (idx) => E((i) => { const w = window.__mw.world, keep = w.characters[i]; for (const o of w.characters) { if (o === keep) continue; o.brain.endTask?.(); o.hidden = true; o.root.visible = false; o.brain.state = 'hidden'; o.brain.hiddenKind = 'offstage'; o.brain.timer = 1e9; o.brain.frozen = true; } keep.brain.endTask?.(); keep.hidden = false; keep.root.visible = true; keep.brain.state = 'idle'; keep.brain.frozen = false; }, idx);
const until = (src, max = 60) => E(([s, m]) => { const mw = window.__mw, w = mw.world, f = new Function('w', 'return (' + s + ')(w)'); for (let t = 0; t < m; t += 0.05) { mw.advance(0.05); if (f(w)) return +t.toFixed(1); } return null; }, [src, max]);
const begin = (idx, id, x, z) => E(([i, t, X, Z]) => { const w = window.__mw.world, c = w.characters[i]; if (X != null) c.root.position.set(X, 0, Z); window.__mw.advance(0.5); return c.brain.begin(w.theme.tasks.find((k) => k.id === t)); }, [idx, id, x, z]);
const at = (idx) => E((i) => { const p = window.__mw.world.characters[i].root.position; return [p.x, p.z]; }, idx);
const res = {};

// skating: gear on at the bench, then out on the ice
await solo(1); res.skateBegan = await begin(1, 'skateGear', -4, 1);
res.tBench = await until(((w) => w.characters[1].brain.task?.id === 'skateGear' && w.characters[1].brain.state === 'perform' && w.characters[1].item).toString(), 40);
let p = await at(1); await crop('sp-skate-gear.png', p[0], 0.8, p[1]);
res.tOnIce = await until(((w) => w.characters[1].skatesOn && w.characters[1].brain.task?.id === 'skate' && w.characters[1].brain.state === 'travel').toString(), 40);
await until(((w) => false).toString(), 3); p = await at(1); await crop('sp-skating.png', p[0], 0.8, p[1]);

// marshmallows at the fire
await solo(2); res.roastBegan = await begin(2, 'roast', 2, 2);
res.tRoast = await until(((w) => w.characters[2].brain.task?.id === 'roast' && (w.characters[2].brain.st?.doneness || 0) > 0.6).toString(), 50);
p = await at(2); await crop('sp-marshmallow.png', p[0], 0.8, p[1]);

// the old shed: blown down, then the whole village rebuilds it carrying logs two-handed
await E(() => { const w = window.__mw.world; for (const o of w.characters) { o.hidden = false; o.root.visible = true; o.brain.frozen = false; o.brain.state = 'idle'; o.brain.timer = 0.3; o.brain.hiddenKind = null; } w.theme.props.setpieces.poke.collapse(); });
await until(((w) => false).toString(), 1.2); await crop('sp-shed-down.png', 17.5, 1, -7.4, 900, 520);
res.tCarry = await until(((w) => w.characters.some((c) => c.brain.task?.id === 'rebuild' && c.carryMode && c.item && c.brain.state === 'travel')).toString(), 60);
const carrier = await E(() => { const w = window.__mw.world; const c = w.characters.find((c) => c.brain.task?.id === 'rebuild' && c.carryMode && c.item); return c ? [c.root.position.x, c.root.position.z] : null; });
if (carrier) await crop('sp-carry-log.png', carrier[0], 0.8, carrier[1], 700, 440);
res.tRebuilt = await until(((w) => w.theme.props.setpieces.state.standing).toString(), 160);
res.rebuilders = await E(() => window.__mw.world.theme.props.setpieces.state.placed);
await crop('sp-shed-rebuilt.png', 17.5, 1, -7.4, 900, 520);
res.errors = errors;
console.log(JSON.stringify(res));
await browser.close();
