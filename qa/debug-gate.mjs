const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.theme);
await page.evaluate(() => { document.querySelector('#optLive').checked = false; });
await page.click('#goNoSensors');
const out = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world; w.setTheme('island'); w.setTimeMode('day'); mw.advance(2);
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.state = 'idle'; c.brain.timer = 1e9; c.brain.frozen = true; w.release(c); }
  const ch = w.characters[1]; const gate = w.theme.gates[1];
  // start where a failing run started
  const p = w.randomPoint(); ch.root.position.set(p.x, 0, p.z);
  const task = w.theme.tasks.find((t) => t.id === 'leave');
  const route = [{ ...gate.approach }, { x: Math.min(gate.lane.x, gate.edge.x), z: gate.lane.z }, { ...gate.edge }, { ...gate.far, gate }];
  ch.brain.frozen = false; ch.brain.begin(task, route);
  const trail = []; const every = 1.0; let t = 0, next = 0;
  for (; t < 60; t += 0.05) {
    w.update(0.05);
    if (t >= next) { next += every; trail.push({ t: +t.toFixed(1), x: +ch.x.toFixed(1), z: +ch.z.toFixed(1), wpi: ch.brain.wpi, moving: ch.moving, det: ch.brain.detours }); }
    if (ch.brain.state === 'hidden' && ch.brain.hiddenKind === 'offstage') { trail.push({ t: +t.toFixed(1), HID: true }); break; }
  }
  return { start: { x: +p.x.toFixed(1), z: +p.z.toFixed(1) }, trail };
});
console.log(JSON.stringify(out, null, 0).replace(/\],\{/g, ']\n{'));
await browser.close();
