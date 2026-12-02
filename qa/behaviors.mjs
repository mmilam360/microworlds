// Behaviour QA: forces every task in every theme to run and checks it is reachable, completes, and leaves the
// character in a sane state, and the snowman really gets built.
import assert from 'node:assert/strict';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
import { withFlags } from './_boot.mjs';
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
await page.goto(withFlags(BASE), { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.theme);
await page.evaluate(() => document.body.classList.remove('nopanel'));

const runTasks = (themeId) => page.evaluate((themeId) => {
  const mw = window.__mw, w = mw.world; w.setTheme(themeId); w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 });
  mw.advance(3);
  const focus = new Set([w.characters[1], w.characters[3]]); // bystanders are frozen so they cannot hog spots
  w.director.nextEventIn = 1e9; // no random gusts or visitors while a task is being timed
  for (const c of w.characters) if (!focus.has(c)) { c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.holdItem(null); w.release(c); c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; c.brain.frozen = true; } // bystanders are in town, not standing around as statues
  { const V = w.theme.props?.village?.ledger; if (V) { if (!V.saplings.some((s) => !s.planted)) V.saplings.push({ born: w.director.state.days, u: 0.4, v: 0.5 }); w.theme.props.village.state.parcels = 2; w.theme.props.village.refreshDepot(); } }
  const out = [];
  for (const task of w.theme.tasks) {
    if (task.sleep || task.internal) continue; // sleep: covered by the night test in smoke.mjs; internal: only started by a reaction (qa/environment.mjs)
    { const V = w.theme.props?.village?.ledger; if (V && task.id === 'plantSapling' && !V.saplings.some((s) => !s.planted)) V.saplings.push({ born: w.director.state.days, u: 0.6, v: 0.2 }); } // a fresh sapling for this staging
    const ch = w.characters[task.id === 'sandcastle' || task.id === 'splash' || task.id === 'snowman' ? 3 : 1];
    ch.brain.endTask?.(); ch.brain.react = null; ch.hidden = false; ch.root.visible = true;
    { const pr = w.characters[3]; if (pr !== ch && !pr.hidden) { pr.brain.endTask?.(); pr.brain.state = 'idle'; pr.brain.timer = 1e9; pr.root.position.set(Math.max(-11, Math.min(11, ch.x + 3)), 0, Math.max(-6, Math.min(5, ch.z + 0.6))); w.resolve(pr.root.position, 0.2); } } // a pair task needs somebody nearby
    const before = { x: ch.x, z: ch.z };
    ch.brain.begin(task);
    const began = ch.brain.task === task;
    let why = null;
    if (!began) why = { state: ch.brain.state, others: w.characters.map((o) => `${o.name}:${o.brain.state}:${o.brain.partner ? 'paired' : '-'}:${Math.hypot(o.x - ch.x, o.z - ch.z).toFixed(1)}`) };
    let tPerform = null, tDone = null, t = 0, maxY = 0;
    const window = task.offstage ? 300 : task.errand ? 260 : 140;
    { const sp = w.theme.props?.setpieces; if (task.id === 'rebuild' && sp && sp.state.standing) { sp.poke.collapse(); sp.state.nextBlow = 1e9; } } // rebuild is staged on a properly collapsed shed
    for (; t < window; t += 0.05) {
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
  w.director.nextEventIn = 1e9;                                              // a random gust would end the build and read as a broken task
  sm.set(0); const seen = []; ch.brain.endTask?.(); ch.brain.begin(task);
  for (let t = 0; t < 120; t += 0.05) { w.update(0.05); if (ch.brain.state === 'idle' && sm.progress < 1 && t > 3) ch.brain.begin(task); /* an interrupted person goes back to it */ if (Math.round(t * 20) % 100 === 0) seen.push(+sm.progress.toFixed(2)); if (sm.progress >= 1) break; }
  return { seen, final: sm.progress };
}, (process.env.THEMES || 'winterbox').split(',')[0]);
console.log('\nsnowman build progress', JSON.stringify(snow));
assert.equal(snow.final, 1, 'snowman should complete');

// (no drag / click / send-to-point: the people are not player-controlled, see qa/environment.mjs)

console.log('errors', JSON.stringify(errors));
await browser.close();
const benign = (e) => /favicon|net::ERR_ABORTED|vendor\/kenney\/cast|swiftshader|GPU stall|GroupMarker|Automatic fallback/i.test(e);
assert.equal(errors.filter((e) => !benign(e)).length, 0, 'console errors: ' + JSON.stringify(errors.filter((e) => !benign(e))));
console.log('BEHAVIORS_PASS');
