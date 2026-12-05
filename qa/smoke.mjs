// Browser smoke test for the snow shadow-box: drives the world through its states with the real panel controls,
// saves screenshots of the whole canvas, and asserts real behaviour (night sleep, snow weather, fire blow-out,
// earthquake, lights-off). Run: node qa/smoke.mjs   (MW_URL to test a deployed copy)
import fs from 'node:fs';
import assert from 'node:assert/strict';

const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
import { withFlags } from './_boot.mjs';
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173';
const OUT = process.env.MW_OUT || '/home/mm/microworlds/qa/out';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));

await page.goto(withFlags(BASE), { waitUntil: 'load' }); // default Victorian + default post=2
await page.waitForFunction(() => window.__mw && window.__mw.world?.characters?.length === 18, null, { timeout: 120000 });
await page.waitForTimeout(1200);
await page.evaluate(() => document.body.classList.remove('nopanel')); // the product hides the panel; the test drives it
const snap = async (name) => { await page.evaluate(() => { document.body.classList.add('nopanel'); window.__mw.world.render(); }); await page.waitForTimeout(600); await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 150000 }); await page.evaluate(() => document.body.classList.remove('nopanel')); };
const state = () => page.evaluate(() => window.__mw.snapshot());
const click = (sel, v) => page.click(`${sel} button[data-v="${v}"]`);
const sim = (sec) => page.evaluate((s) => window.__mw.advance(s), sec);
const hiddenCount = () => page.evaluate(() => window.__mw.world.characters.filter((c) => c.hidden && c.brain.hiddenKind === 'home' && c.brain.task?.sleep).length); // asleep indoors (not daytime neighbour visits)

const stats = await page.evaluate(() => {
  window.__mw.world.render();
  const c = document.querySelector('#glass canvas'); const t = document.createElement('canvas'); t.width = 64; t.height = 48;
  const g = t.getContext('2d'); g.drawImage(c, 0, 0, 64, 48); const d = g.getImageData(0, 0, 64, 48).data;
  const seen = new Set(); for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
  return { distinctColors: seen.size, theme: window.__mw.world.themeId, chars: window.__mw.world.characters.length, postLevel: window.__mw.world.post?.level ?? null };
});
console.log('canvas', JSON.stringify(stats));
assert.equal(stats.theme, 'victorian');
assert.equal(stats.chars, 18);
assert.equal(stats.postLevel, 2);
assert.ok(stats.distinctColors > 40, 'canvas looks blank');

await click('#timeSeg', 'day'); await click('#wxSeg', 'clear'); await sim(8); await snap('s01-day');
await click('#timeSeg', 'dusk'); await sim(6); await snap('s02-dusk');

await click('#timeSeg', 'day'); await sim(6);
await page.keyboard.press('e'); await sim(0.7);
const q = await state(); await snap('s03-quake');
assert.ok(q.env.quake > 0.3, 'quake envelope should be active');
assert.ok(q.chars.some((c) => c.state === 'react' && ['stumble', 'fall'].includes(c.pose)), 'someone should stumble');
await sim(4); assert.equal((await state()).env.quake, 0, 'quake should end');

await click('#wxSeg', 'snow'); await sim(10); await snap('s04-snow');
assert.equal((await state()).env.precipKind, 'snow');
await click('#wxSeg', 'storm'); await sim(10); await snap('s05-storm');

await click('#wxSeg', 'clear'); await click('#timeSeg', 'night'); await sim(120); await snap('s06-night');   // the Victorian town is wide; give sleepers time to walk home
const hidden = await hiddenCount(); console.log('asleep indoors at night', hidden);
assert.ok(hidden >= 3 && hidden <= 6, `expected 3..6 sleepers indoors at night, got ${hidden}`);
await click('#timeSeg', 'day');
// indoor stays are finite by design (a visit is up to ~20 s), so give everyone time to come out
let hiddenDay = 0; for (let i = 0; i < 40; i += 2) { await sim(2); hiddenDay = await hiddenCount(); if (hiddenDay === 0) break; }
assert.equal(hiddenDay, 0, 'everyone should be up again by day');

await sim(2); assert.equal((await state()).fireLit, true);
await page.keyboard.press('g'); await sim(0.9); await snap('s07-gust');
assert.equal((await state()).fireLit, false, 'a strong gust should blow the fire out');
await sim(7); assert.equal((await state()).fireLit, true, 'fire should relight');

await page.evaluate(() => window.__mw.world.setRoomDark(true)); await sim(8); await snap('s08-lights-off');
assert.ok((await state()).daylight < 0.2, 'lights-off should push the world to night');
await page.evaluate(() => window.__mw.world.setRoomDark(false)); await click('#timeSeg', 'day'); await sim(6);
assert.ok((await state()).daylight > 0.8, 'lights-on should bring the day back');

const real = errors.filter((e) => !/favicon|net::ERR_ABORTED|vendor\/kenney\/cast|swiftshader|GPU stall|GroupMarker|Automatic fallback|AudioContext was not allowed|favicon/i.test(e));
console.log('errors', JSON.stringify(real, null, 1));
await browser.close();
assert.equal(real.length, 0, 'console/page errors');
console.log('SMOKE_PASS');
