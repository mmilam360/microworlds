const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.theme);
await page.evaluate(() => { document.querySelector('#optLive').checked = false; });
await page.click('#goNoSensors');
const out = await page.evaluate(async () => {
  const mw = window.__mw, w = mw.world; w.setTheme('island'); w.setTimeMode('day'); mw.advance(3);
  const npc = await import('/src/npc.js');
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.react = null; c.brain.state = 'idle'; c.brain.timer = 1e9; w.release(c); }
  const ch = w.characters[1];
  const info = w.characters.map((o) => ({ n: o.name, avail: npc.available(o), d: +Math.hypot(o.x - ch.x, o.z - ch.z).toFixed(1), state: o.brain.state, partner: !!o.brain.partner }));
  const chatTask = w.theme.tasks.find((t) => t.id === 'chat');
  const wps = chatTask.waypoints({}, w, ch, ch.brain);
  return { info, wps, partnerAfter: ch.brain.st.partner?.name };
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
