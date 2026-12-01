// Captures the current look of the frame (canvas only, no UI) for each theme and time of day.
import fs from 'node:fs';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const OUT = process.env.MW_OUT || '/home/mm/microworlds/qa/out';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(process.env.MW_URL || 'http://127.0.0.1:5173', { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.theme);
await page.evaluate(() => { document.querySelector('#optLive').checked = false; });
await page.click('#goNoSensors'); // start overlay closes; panel auto-hides (observe mode) so only the frame shows
const shots = [];
for (const theme of ['island', 'winter']) {
  for (const [label, mode] of [['day', 'day'], ['dusk', 'dusk'], ['night', 'night']]) {
    await page.evaluate(([theme, mode]) => {
      const mw = window.__mw, w = mw.world;
      if (w.themeId !== theme) w.setTheme(theme);
      w.setTimeMode(mode); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.2, wind: 0.15 });
      mw.advance(14); // let lighting ease and characters spread out into their routines
      w.render();
    }, [theme, mode]);
    await page.waitForTimeout(500);
    const file = `${OUT}/current-${theme}-${label}.png`;
    await page.locator('#frame').screenshot({ path: file });
    shots.push(file);
  }
}
// one weather shot per theme
for (const [theme, wx, label] of [['island', { precip: 'rain', intensity: 0.65, clouds: 0.85, wind: 0.3 }, 'rain'], ['winter', { precip: 'snow', intensity: 0.7, clouds: 0.8, wind: 0.25 }, 'snow']]) {
  await page.evaluate(([theme, wx]) => {
    const mw = window.__mw, w = mw.world; if (w.themeId !== theme) w.setTheme(theme);
    w.setTimeMode('day'); w.setWeather({ thunder: false, fog: 0, ...wx }); mw.advance(12); w.render();
  }, [theme, wx]);
  await page.waitForTimeout(500);
  const file = `${OUT}/current-${theme}-${label}.png`;
  await page.locator('#frame').screenshot({ path: file }); shots.push(file);
}
console.log(shots.join('\n'));
await browser.close();
