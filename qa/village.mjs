// Victorian town social & set-piece QA:
//   - 10-minute 18-villager soak: nobody stays stacked, low overlap, purposeful errands run naturally
//   - old shed blows down and the village physically carries logs two-handed to rebuild it together
//   - skating full arc (sit -> skates on -> glide -> sit -> skates off) and marshmallow roasting
//   - state persists across a reload
//   node qa/village.mjs          (needs the local server on :5173)
import assert from 'node:assert/strict';
import { installFixtureDrain } from './_fixture-drain.mjs';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
await page.addInitScript(installFixtureDrain);
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_ABORTED|Failed to load resource/.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
const boot = async () => {
  await page.goto(`${BASE}?sensors=0&live=0&post=0`, { waitUntil: 'load' }); // post=0: 10+ min simulation soak
  await page.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
};
await boot();

const report = {};

// 1. 10-minute 18-villager soak: body overlap & purposeful errand mix
report.soak = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world; w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 });
  const started = {}, runs = new Map(), lastTask = new Map(), worst = [];
  let maxRun = 0, maxRunWho = '', overlapTicks = 0, minRatio = 9;
  for (let t = 0; t < 10 * 60; t += 0.1) {
    mw.advance(0.1);
    const vis = w.characters.filter((c) => !c.hidden && c.root.position.z > -64 && c.root.position.z < 15);
    for (const c of w.characters) { const id = c.brain.task?.id; if (id && lastTask.get(c) !== id) started[id] = (started[id] || 0) + 1; lastTask.set(c, id); }
    const nowOver = new Set();
    for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
      const a = vis[i], c = vis[j], d = Math.hypot(a.root.position.x - c.root.position.x, a.root.position.z - c.root.position.z);
      const need = (a.brain.radius() + c.brain.radius()) * 0.82; minRatio = Math.min(minRatio, d / need);
      if (d < need * 0.85) {
        nowOver.add(a.name + '|' + c.name); overlapTicks++;
        if (d < need * 0.5 && worst.length < 6) worst.push(`${a.name}(${a.brain.task?.id}) x ${c.name}(${c.brain.task?.id}) d=${d.toFixed(2)}`);
      }
    }
    for (const k of nowOver) { const n = (runs.get(k) || 0) + 1; runs.set(k, n); if (n > maxRun) { maxRun = n; maxRunWho = k; } }
    for (const k of [...runs.keys()]) if (!nowOver.has(k)) runs.delete(k);
  }
  return { theme: w.themeId, maxRunSec: +(maxRun * 0.1).toFixed(1), maxRunWho, overlapTicks, minRatio: +minRatio.toFixed(2), started, worst };
});
assert.equal(report.soak.theme, 'victorian');
assert.ok(report.soak.maxRunSec <= 2.0, `two villagers stayed stacked for ${report.soak.maxRunSec}s (${report.soak.maxRunWho}): ${report.soak.worst.join(' ; ')}`);
assert.ok(report.soak.overlapTicks < 200, `too much overlap (${report.soak.overlapTicks} pair-ticks; closest ${report.soak.minRatio})`);
assert.ok(report.soak.minRatio > 0.3, `bodies nearly stacked (ratio ${report.soak.minRatio}): ${report.soak.worst.join(' ; ')}`);
for (const id of ['callOnNeighbour', 'marketRun', 'chat']) assert.ok((report.soak.started[id] || 0) >= 1, `errand never ran in 10 min: ${id}`);

// 2. Old shed blows down and the village rebuilds it together
report.shed = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world, sp = w.theme.props.setpieces, st = sp.state;
  w.director.nextEventIn = 1e9; w.setTimeMode('day');
  for (const o of w.characters) { o.brain.endTask?.(); o.hidden = false; o.root.visible = true; o.brain.frozen = false; o.brain.state = 'idle'; o.brain.timer = 0.3; o.brain.hiddenKind = null; if (o.skatesOn) o.setSkates(false); }
  st.nextBlow = 1e9;
  for (let t0 = 0; t0 < 500 && (!st.standing || st.anim); t0 += 0.5) mw.advance(0.5);
  mw.advance(2); const carried0 = st.carried;
  sp.poke.collapse(); mw.advance(0.6); const tiltMid = Math.abs(st.tip); mw.advance(1.5);
  const down = !st.standing && Math.abs(st.tip) > 1.0;
  let twoHand = 0, t = 0; const helpers = new Set();
  for (; t < 500 && !st.standing; t += 0.1) {
    mw.advance(0.1);
    for (const c of w.characters) if (c.brain.task?.id === 'rebuild') { helpers.add(c.name); if (c.carryMode && c.item && c.brain.state === 'travel') twoHand++; }
  }
  mw.advance(3);
  return { down, tiltMid: +tiltMid.toFixed(2), rebuiltAfter: +t.toFixed(0), standing: st.standing, upright: Math.abs(st.tip) < 0.01, placed: st.placed, needed: st.needed, logsCarried: st.carried - carried0, helpers: helpers.size, twoHandTicks: twoHand, looseLogs: st.logs.length };
});
assert.ok(report.shed.down, `shed did not blow over: ${JSON.stringify(report.shed)}`);
assert.ok(report.shed.standing && report.shed.upright && report.shed.looseLogs === 0, `village never rebuilt shed: ${JSON.stringify(report.shed)}`);
assert.ok(report.shed.logsCarried >= report.shed.needed - 1 && report.shed.twoHandTicks > 20, `logs were not carried two-handed: ${JSON.stringify(report.shed)}`);
assert.ok(report.shed.helpers >= 2, `rebuilding should be a group effort: ${JSON.stringify(report.shed)}`);

// 3. Skating full arc + marshmallow roast
report.skate = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world; w.director.nextEventIn = 1e9;
  const iso = (keep) => {
    window.__mwDrain();   // a woodRun/marketRun routine in flight owns its villager: let it finish and put its prop back before the fixture takes over
    for (const o of w.characters) {
      o.brain.cancelMicro?.(); o.brain.react = null; o.brain.endTask?.(); o.holdItem(null); w.release(o);
      if (keep.includes(o)) { o.hidden = false; o.root.visible = true; o.brain.state = 'idle'; o.brain.hiddenKind = null; o.brain.timer = 0.2; o.brain.frozen = false; }
      else { o.hidden = true; o.root.visible = false; o.brain.state = 'hidden'; o.brain.hiddenKind = 'offstage'; o.brain.timer = 1e9; o.brain.frozen = true; }
    }
  };
  const ch = w.characters[1]; iso([ch]); if (ch.skatesOn) ch.setSkates(false);
  ch.root.position.set(-20, w.groundY(-20, -6), -6);
  const ok = ch.brain.begin(w.theme.tasks.find((t) => t.id === 'skateGear'));
  const seen = new Set(); let sat = false, skatesOn = false, glideTicks = 0, offAgain = false;
  for (let t = 0; t < 160; t += 0.1) {
    mw.advance(0.1); const id = ch.brain.task?.id; if (id) seen.add(id);
    if (id === 'skateGear' && ch.brain.state === 'perform') sat = true;
    if (ch.skatesOn) skatesOn = true;
    if (id === 'skate' && ch.brain.state === 'travel') glideTicks++;
    if (skatesOn && !ch.skatesOn) { offAgain = true; break; }
  }
  const r = w.characters[2]; iso([r]); r.root.position.set(3, w.groundY(3, -5), -5);
  const rok = r.brain.begin(w.theme.tasks.find((t) => t.id === 'roast')); let maxDone = 0, ate = false;
  for (let t = 0; t < 60; t += 0.1) { mw.advance(0.1); maxDone = Math.max(maxDone, r.brain.st?.doneness || 0); if (r.brain.st?.eaten) ate = true; if (!r.brain.task && t > 3) break; }
  return { ok, sat, skatesOn, glideTicks, offAgain, sequence: [...seen].join('>'), roast: { rok, maxDone: +maxDone.toFixed(2), ate, holdingAfter: !!r.item } };
});
assert.ok(report.skate.ok && report.skate.sat && report.skate.skatesOn && report.skate.glideTicks > 20 && report.skate.offAgain, `skating arc incomplete: ${JSON.stringify(report.skate)}`);
assert.ok(report.skate.roast.rok && report.skate.roast.maxDone > 1 && report.skate.roast.ate && !report.skate.roast.holdingAfter, `marshmallow roast incomplete: ${JSON.stringify(report.skate.roast)}`);

// 4. Victorian state survives a reload
const before = await page.evaluate(() => { const w = window.__mw.world; w.director.dirty = true; w.flushSave(); return { days: w.director.state.days, trample: (localStorage.getItem('mw-trample-v1') || '').length }; });
await boot();
const after = await page.evaluate(() => ({ days: window.__mw.world.director.state.days, trample: (localStorage.getItem('mw-trample-v1') || '').length }));
assert.equal(after.days, before.days, 'days must survive reload');
assert.ok(after.trample > 500, 'trample map must survive reload');

console.log(JSON.stringify(report, null, 1));
assert.equal(errors.length, 0, `console errors: ${errors.slice(0, 3).join(' | ')}`);
console.log('VILLAGE_PASS');
await browser.close();
