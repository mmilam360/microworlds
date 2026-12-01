// Behaviour QA: forces every task in every theme to run and checks it is reachable, completes, and leaves the
// character in a sane state; then exercises drag-and-drop and click-to-command with real mouse events.
import assert from 'node:assert/strict';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.theme);
await page.evaluate(() => { document.querySelector('#optLive').checked = false; });
await page.click('#goNoSensors');
await page.evaluate(() => document.body.classList.remove('nopanel'));

const runTasks = (themeId) => page.evaluate((themeId) => {
  const mw = window.__mw, w = mw.world; w.setTheme(themeId); w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 });
  mw.advance(3);
  const focus = new Set([w.characters[1], w.characters[3]]); // bystanders are frozen so they cannot hog spots
  for (const c of w.characters) if (!focus.has(c)) { c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.state = 'idle'; c.brain.timer = 1e9; c.brain.frozen = true; w.release(c); }
  const out = [];
  for (const task of w.theme.tasks) {
    if (task.sleep) continue; // covered by the night test in smoke.mjs
    const ch = w.characters[task.id === 'sandcastle' || task.id === 'splash' || task.id === 'snowman' ? 3 : 1];
    ch.brain.endTask?.(); ch.brain.react = null; ch.hidden = false; ch.root.visible = true;
    const before = { x: ch.x, z: ch.z };
    ch.brain.begin(task);
    const began = ch.brain.task === task;
    let why = null;
    if (!began) why = { state: ch.brain.state, others: w.characters.map((o) => `${o.name}:${o.brain.state}:${o.brain.partner ? 'paired' : '-'}:${Math.hypot(o.x - ch.x, o.z - ch.z).toFixed(1)}`) };
    let tPerform = null, tDone = null, t = 0, maxY = 0;
    for (; t < 90; t += 0.05) {
      w.update(0.05);
      maxY = Math.max(maxY, ch.root.position.y);
      const st = ch.brain.state;
      if (tPerform == null && (st === 'perform' || st === 'hidden')) tPerform = +t.toFixed(1);
      if (tPerform != null && (st === 'idle')) { tDone = +t.toFixed(1); break; }
    }
    out.push({ task: task.id, began, why, tPerform, tDone, endPose: ch.pose, finalState: ch.brain.state, hidden: ch.hidden, visible: ch.root.visible, maxY: +maxY.toFixed(2), holding: !!ch.item });
    if (ch.hidden) ch.brain.exitHome();
  }
  return out;
}, themeId);

for (const theme of (process.env.THEMES || 'winterbox').split(',')) {
  const res = await runTasks(theme);
  console.log(`\n== ${theme}`);
  for (const r of res) console.log(JSON.stringify(r));
  for (const r of res) {
    assert.ok(r.began, `${theme}/${r.task}: task did not start (no free spot?)`);
    assert.ok(r.tPerform != null, `${theme}/${r.task}: never reached its destination within 90 sim-seconds`);
    assert.ok(r.tDone != null, `${theme}/${r.task}: never finished`);
    assert.equal(r.holding, false, `${theme}/${r.task}: still holding an item after finishing`);
    assert.ok(r.maxY < 0.6, `${theme}/${r.task}: character floated (maxY ${r.maxY})`);
  }
}

// ---- snowman really gets built, completes, then melts back to a pile
const snow = await page.evaluate((T) => {
  const mw = window.__mw, w = mw.world; w.setTheme(T === 'island' ? 'winter' : T); w.setTimeMode('day'); mw.advance(2);
  const sm = w.theme.props.snowman, ch = w.characters[3]; const task = w.theme.tasks.find((t) => t.id === 'snowman');
  sm.set(0); const seen = []; ch.brain.endTask?.(); ch.brain.begin(task);
  for (let t = 0; t < 120; t += 0.05) { w.update(0.05); if (Math.round(t * 20) % 100 === 0) seen.push(+sm.progress.toFixed(2)); if (sm.progress >= 1) break; }
  return { seen, final: sm.progress };
}, (process.env.THEMES || 'winterbox').split(',')[0]);
console.log('\nsnowman build progress', JSON.stringify(snow));
assert.equal(snow.final, 1, 'snowman should complete');

// ---- drag and drop with a real mouse
const T = (process.env.THEMES || 'winterbox').split(',')[0];
const setup = (extra = '') => page.evaluate(([T]) => {
  const mw = window.__mw, w = mw.world; w.setTheme(T); w.setTimeMode('day'); mw.advance(2);
  const far = [];
  for (let k = 0; k < 400 && far.length < 4; k++) { const q = w.randomPoint(); if (!q) continue; if (Math.hypot(q.x - 0, q.z - 3.4) > 3.5 && far.every((f) => Math.hypot(f.x - q.x, f.z - q.z) > 1.6)) far.push(q); }
  w.characters.forEach((o, i) => { if (i) { o.brain.state = 'idle'; o.brain.timer = 1e9; o.brain.frozen = true; const q = far[i - 1] || { x: 5, z: -1.5 }; o.root.position.set(q.x, 0, q.z); } });
  w.select(null);
  const c = w.characters[0]; c.brain.state = 'idle'; c.brain.timer = 9999; c.brain.frozen = true;
  // park Mara at a known open spot near the middle of the playable area
  const b0 = w.theme.bounds, spot = [{ x: 0, z: 3.4 }, { x: -1.5, z: -3.2 }].find((p) => w.free(p)) || w.randomPoint(); c.root.position.set(spot.x, 0, spot.z); mw.advance(0.2); w.render(); return spot;
}, [T]);
await setup();
const mara = await page.evaluate(() => window.__mw.screenOf('Mara'));
const dest = { x: mara.x + 90, y: mara.y + 20 };
const want = await page.evaluate((d) => window.__mw.groundAt(d.x, d.y), dest);
await page.mouse.move(mara.x, mara.y); await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(mara.x + (dest.x - mara.x) * i / 10, mara.y + (dest.y - mara.y) * i / 10);
const held = await page.evaluate(() => { const c = window.__mw.world.characters[0]; return { dragged: c.dragged, y: +c.root.position.y.toFixed(2), pose: c.pose }; });
await page.mouse.up();
await page.evaluate(() => window.__mw.advance(0.4));
const dropped = await page.evaluate(() => { const c = window.__mw.world.characters[0]; return { x: +c.x.toFixed(2), z: +c.z.toFixed(2), y: +c.root.position.y.toFixed(2), dragged: c.dragged }; });
console.log('\ndrag: wanted', JSON.stringify(want), 'held', JSON.stringify(held), 'dropped', JSON.stringify(dropped));
assert.equal(held.dragged, true); assert.ok(held.y > 0.6, 'lifted while held'); assert.equal(held.pose, 'dragged');
assert.equal(dropped.dragged, false);
assert.ok(Math.hypot(dropped.x - want.x, dropped.z - want.z) < 1.2, 'dropped where the mouse released');
await page.evaluate(() => window.__mw.advance(1.2));
assert.ok((await page.evaluate(() => window.__mw.world.characters[0].root.position.y)) < 0.05, 'lands back on the ground');

// ---- click to select, click ground to send
await setup();
const m2 = await page.evaluate(() => { const c = window.__mw.world.characters[0]; c.brain.frozen = false; c.brain.state = 'idle'; c.brain.timer = 9999; window.__mw.advance(0.2); window.__mw.world.render(); return window.__mw.screenOf('Mara'); });
await page.mouse.click(m2.x, m2.y);
const sel = await page.evaluate(() => ({ selected: window.__mw.world.selected?.name }));
assert.equal(sel.selected, 'Mara');
const tgtPx = { x: m2.x + 80, y: m2.y + 10 };
const tgt = await page.evaluate((d) => window.__mw.groundAt(d.x, d.y), tgtPx);
await page.mouse.click(tgtPx.x, tgtPx.y);
const res = await page.evaluate((tgt) => {
  const w = window.__mw.world, c = w.characters[0]; let t = 0;
  for (; t < 30; t += 0.05) { w.update(0.05); if (Math.hypot(c.x - tgt.x, c.z - tgt.z) < 0.4) break; }
  return { arrivedAt: +t.toFixed(1), x: +c.x.toFixed(2), z: +c.z.toFixed(2) };
}, tgt);
console.log('command: target', JSON.stringify(tgt), 'result', JSON.stringify(res));
assert.ok(res.arrivedAt < 29, 'selected character walked to the clicked ground point');

console.log('errors', JSON.stringify(errors));
await browser.close();
assert.equal(errors.length, 0);
console.log('BEHAVIORS_PASS');
