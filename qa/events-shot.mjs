// Captures each happening mid-flight so a human can judge how it looks. Usage: node qa/events-shot.mjs   (EVENTS=fox,birds MW_URL=...)
import fs from 'node:fs';
const { chromium } = await import(process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/', OUT = '/home/mm/microworlds/qa/out';
const plan = { fox: ['day', 4.5], birds: ['day', 8], balloon: ['day', 24], snowSlide: ['day', 1.0], shootingStar: ['night', 0.55], aurora: ['night', 20], giftDrop: ['day', 1.0 + 0.3] };
const only = (process.env.EVENTS || Object.keys(plan).join(',')).split(',');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.goto(BASE, { waitUntil: 'load' }); await page.waitForFunction(() => window.__mw?.world?.theme, null, { timeout: 60000 });
await page.evaluate(() => { document.querySelector('#optLive').checked = false; }); await page.click('#goNoSensors'); await page.waitForTimeout(5000);
for (const id of only) {
  const [mode, at] = plan[id];
  await page.evaluate(([id, mode, at]) => { const mw = window.__mw, w = mw.world, d = w.director; d.nextEventIn = 1e9; document.body.classList.add('nopanel'); w.setTimeMode(mode); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 }); mw.advance(14); d.trigger(id); mw.advance(at); w.render(); }, [id, mode, at]);
  await page.waitForTimeout(900); await page.screenshot({ path: `${OUT}/ev-${id}.png` }); console.log('shot', id);
}
await browser.close();
