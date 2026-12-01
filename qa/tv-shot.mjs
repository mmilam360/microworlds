// Full-bleed check: screenshots at TV / laptop / ultrawide sizes and measures that nothing but the scene is on screen.
// Usage: node qa/tv-shot.mjs   (MW_URL, SIZES="1920x1080,1440x900", MODES="day,night")
import fs from 'node:fs';
const { chromium } = await import(process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/', OUT = '/home/mm/microworlds/qa/out'; fs.mkdirSync(OUT, { recursive: true });
const sizes = (process.env.SIZES || '1920x1080,1440x900').split(',').map((s) => s.split('x').map(Number));
const modes = (process.env.MODES || 'day,night').split(',');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
for (const [w, h] of sizes) {
  const page = await browser.newPage({ viewport: { width: w, height: h } }); const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(BASE, { waitUntil: 'load' }); await page.waitForFunction(() => window.__mw?.world?.theme, null, { timeout: 60000 });
  await page.evaluate(() => { document.querySelector('#optLive').checked = false; }); await page.click('#goNoSensors'); await page.waitForTimeout(1200);
  await page.waitForTimeout(4200); // let the settings button fade, as it does for a real viewer
  for (const m of modes) {
    await page.evaluate((m) => { document.body.classList.add('nopanel'); const b = document.querySelector(`#timeSeg button[data-v="${m}"]`); b.click(); window.__mw.advance(14); window.__mw.world.render(); }, m);
    await page.waitForTimeout(1600);
    await page.screenshot({ path: `${OUT}/tv-${w}x${h}-${m}.png` });
  }
  // what is under each screen corner / edge? (scene pixels vs the page background colour)
  const dom = await page.evaluate(() => ({ canvas: (() => { const r = document.querySelector('#glass canvas').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })(), visibleUi: [...document.querySelectorAll('body > *')].filter((e) => e.offsetParent && !['SCRIPT'].includes(e.tagName)).map((e) => e.id || e.tagName).slice(0, 8) }));
  console.log(`${w}x${h} canvas`, JSON.stringify(dom.canvas), 'visible:', dom.visibleUi.join(','), 'errors', JSON.stringify(errs));
  await page.close();
}
await browser.close();
