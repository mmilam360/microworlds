// Screenshots the deployed site the way a phone / laptop sees it (no sensors, so the page is deterministic).
import fs from 'node:fs';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const URL_ = process.env.MW_URL || 'https://mmilam360.github.io/microworlds/';
const OUT = process.env.MW_OUT || '/home/mm/microworlds/qa/out';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const devices = [
  ['laptop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }],
  ['iphone-portrait', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
  ['iphone-landscape', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
];
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const modes = (process.env.MODES || 'day').split(',');
const files = [];
for (const [name, opts] of devices) {
  if (only && !only.includes(name)) continue;
  const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL_, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__mw?.world?.theme, null, { timeout: 60000 });
  if (!only || process.env.START_CARD) { const f = `${OUT}/live-${name}-start.png`; await page.screenshot({ path: f }); files.push(f); }
  await page.evaluate(() => { document.querySelector('#optLive').checked = false; });
  await page.click('#goNoSensors');
  await page.waitForTimeout(1500); // let the panel finish sliding away (a real browser is not blocked by test-driven sim steps)
  for (const mode of modes) {
    await page.evaluate((mode) => { const mw = window.__mw, w = mw.world; w.setTimeMode(mode); w.setWeather({ precip: mode === 'snow' ? 'snow' : 'none', intensity: mode === 'snow' ? 0.65 : 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 }); if (mode === 'snow') w.setTimeMode('day'); mw.advance(16); w.render(); }, mode);
    await page.waitForTimeout(700);
    const f = `${OUT}/live-${name}-${mode}.png`; await page.screenshot({ path: f }); files.push(f);
  }
  console.log(name, 'errors', JSON.stringify(errors.filter((e) => !/swiftshader|GPU stall/i.test(e))));
  await ctx.close();
}
console.log(files.join('\n'));
await browser.close();
