// Renders the snow shadow-box at several times of day and writes PNGs of the whole canvas (wall + bezel + world).
import fs from 'node:fs';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const OUT = process.env.MW_OUT || '/home/mm/microworlds/qa/out';
const TAG = process.env.TAG || 'box';
const MODES = (process.env.MODES || 'dusk,day,night').split(',');
const SIM = Number(process.env.SIM || 16);
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 960 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(process.env.MW_URL || 'http://127.0.0.1:5173', { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.theme, null, { timeout: 60000 });
await page.evaluate(() => { document.querySelector('#optLive').checked = false; });
await page.click('#goNoSensors');
await page.addStyleTag({ content: '#panelShow{display:none!important}' });
const files = [];
for (const mode of MODES) {
  await page.evaluate(([mode, SIM]) => {
    const mw = window.__mw, w = mw.world;
    if (w.themeId !== 'winterbox') w.setTheme('winterbox');
    w.setTimeMode(mode); w.setWeather({ precip: mode === 'snow' ? 'snow' : 'none', intensity: mode === 'snow' ? 0.6 : 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 });
    mw.advance(SIM); w.render();
  }, [mode, SIM]);
  await page.waitForTimeout(500);
  const f = `${OUT}/${TAG}-${mode}.png`;
  await page.locator('#frame').screenshot({ path: f }); files.push(f);
}
console.log(files.join('\n')); console.log('errors', JSON.stringify(errors));
await browser.close();
