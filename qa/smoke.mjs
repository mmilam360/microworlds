// Browser smoke test: loads the page, starts without sensors, drives the world through its states,
// saves screenshots of the frame, and asserts real behaviour (sleep at night, shelter in rain, fire blown out).
// Run:  node qa/smoke.mjs   (needs Playwright; set PLAYWRIGHT=/path/to/playwright/index.mjs if not at the default)
import fs from 'node:fs';
import assert from 'node:assert/strict';

const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173';
const OUT = process.env.MW_OUT || '/home/mm/microworlds/qa/out';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));

await page.goto(BASE, { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw && window.__mw.world?.theme, null, { timeout: 30000 });
await page.evaluate(() => { document.querySelector('#optLive').checked = false; });
await page.click('#goNoSensors');
await page.evaluate(() => document.body.classList.remove('nopanel')); // the product hides the panel; the test needs its buttons
const snap = async (name) => { await page.evaluate(() => window.__mw.world.render()); await page.waitForTimeout(350); await page.locator('#frame').screenshot({ path: `${OUT}/${name}.png` }); };
const state = () => page.evaluate(() => window.__mw.snapshot());
const click = (sel, v) => page.click(`${sel} button[data-v="${v}"]`);
const sim = (sec) => page.evaluate((s) => window.__mw.advance(s), sec);
const settle = (ms) => sim(ms / 1000); // sim seconds, not wall-clock: headless software GL only manages a few fps
const hiddenCount = async () => (await state()).chars.filter((c) => c.hidden).length;

// canvas actually drew something (not a flat clear colour)
const stats = await page.evaluate(() => {
  window.__mw.world.render(); // read back in the same task as the draw (no preserveDrawingBuffer)
  const c = document.querySelector('#glass canvas'); const t = document.createElement('canvas'); t.width = 64; t.height = 48;
  const g = t.getContext('2d'); g.drawImage(c, 0, 0, 64, 48); const d = g.getImageData(0, 0, 64, 48).data;
  const seen = new Set(); for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
  return { distinctColors: seen.size, w: c.width, h: c.height };
});
console.log('canvas', JSON.stringify(stats));
assert.ok(stats.distinctColors > 25, 'canvas looks blank');

// ---- island, day, clear
await click('#timeSeg', 'day'); await click('#wxSeg', 'clear'); await settle(6000); await snap('01-island-day');
console.log('extent', JSON.stringify(await page.evaluate(() => window.__mw.extent())));
console.log('island day', JSON.stringify((await state()).chars.map((c) => `${c.name}:${c.state}/${c.task || c.pose}`)));

// ---- earthquake: everyone reacts, world shakes, then recovers
await page.keyboard.press('e'); await settle(700);
const q = await state(); await snap('02-island-quake');
assert.ok(q.env.quake > 0.3, 'quake envelope should be active');
assert.ok(q.chars.some((c) => c.state === 'react' && (c.pose === 'stumble' || c.pose === 'fall')), 'someone should stumble');
await settle(3800);
assert.equal((await state()).env.quake, 0, 'quake should end');

// ---- rain (day): sky/lighting change, splashes, adults duck inside
await click('#wxSeg', 'rain'); await settle(9000); await snap('03-island-rain');
const rainState = await state();
assert.equal(rainState.env.precipKind, 'rain');
console.log('rain', JSON.stringify(rainState.chars.map((c) => `${c.name}:${c.state}/${c.task || c.pose}`)));

// ---- night storm: dark, lightning, everyone goes to bed (except the night owl)
await click('#wxSeg', 'storm'); await click('#timeSeg', 'night'); await settle(12000); await snap('04-island-night-storm');
const hidden = await hiddenCount();
console.log('hidden at night', hidden, JSON.stringify((await state()).chars.map((c) => `${c.name}:${c.state}/${c.task || c.pose}`)));
assert.ok(hidden >= 2, `expected most characters asleep indoors, got ${hidden}`);
await click('#wxSeg', 'clear'); await settle(4000); await snap('05-island-night-clear');

// ---- morning: they wake up again
await click('#timeSeg', 'day'); await settle(8000);
assert.equal(await hiddenCount(), 0, 'everyone should be up at day');

// ---- winter day with snow; snowman gets built
await page.keyboard.press('2'); await click('#timeSeg', 'day'); await click('#wxSeg', 'snow'); await settle(9000); await snap('06-winter-day-snow');
console.log('winter', JSON.stringify((await state()).chars.map((c) => `${c.name}:${c.state}/${c.task || c.pose}`)));
await page.evaluate(() => { const s = window.__mw.world.theme.props.snowman; s.set(1); }); await click('#wxSeg', 'clear'); await settle(2.5); await snap('07-winter-day-clear-snowman');
await click('#wxSeg', 'fog'); await settle(3500); await snap('08-winter-fog');
await click('#wxSeg', 'clear'); await click('#timeSeg', 'night'); await settle(12000); await snap('09-winter-night');
assert.ok((await hiddenCount()) >= 2, 'winter: characters should go indoors at night');

// ---- blow out the campfire
const before = (await state()).fireLit;
await page.keyboard.press('g'); await settle(900); await snap('10-winter-gust');
const after = (await state()).fireLit;
console.log('fire lit before/after gust', before, after);
assert.equal(before, true); assert.equal(after, false, 'a strong gust should blow the fire out');
await settle(6500);
assert.equal((await state()).fireLit, true, 'fire should relight');

// ---- lights off via room-dark (what the webcam light sensor drives)
await click('#timeSeg', 'day'); await settle(5000);
await page.evaluate(() => window.__mw.world.setRoomDark(true)); await settle(5000); await snap('11-room-lights-off');
assert.ok((await state()).daylight < 0.2, 'room dark should push the world to night');
await page.evaluate(() => window.__mw.world.setRoomDark(false)); await settle(3500);

const real = errors.filter((e) => !/favicon|swiftshader|GPU stall|GroupMarker|Automatic fallback/i.test(e));
console.log('errors', JSON.stringify(real, null, 1));
await browser.close();
assert.equal(real.length, 0, 'console/page errors');
console.log('SMOKE_PASS');
