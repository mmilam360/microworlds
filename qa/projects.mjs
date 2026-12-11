// The village builds things over days (greenhouse, then gazebo), keeps them, and remembers them across reloads.
//   - two sites of open ground exist, away from every spot / point of interest
//   - building really happens: an errand adds one unit of work, at most 3 a day, and the structure grows visibly stage by stage
//   - villagers pick the errand up on their own in a normal day
//   - 12 units finish the greenhouse, the gazebo starts next, and when both stand there is nothing left to build
//   - progress survives a reload; after hours away, what was added since glows softly
//   node qa/projects.mjs
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await b.newContext({ viewport: { width: 640, height: 360 } });
const errs = [];
const open = async () => { const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message)); await p.goto(`${BASE}?sensors=0&live=0&post=0`, { waitUntil: 'load' }); await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 }); return p; }; // post=0: multi-day project build logic only

let p = await open();
const r1 = await p.evaluate(() => {
  const mw = window.__mw, w = mw.world, P = w.theme.props.projects, th = w.theme;
  let nearest = 1e9; for (const s of P.sites) { for (const k in th.spots) for (const sp of th.spots[k]) nearest = Math.min(nearest, Math.hypot(s.x - sp.x, s.z - sp.z)); for (const q of th.pois) nearest = Math.min(nearest, Math.hypot(s.x - q.x, s.z - q.z)); }
  return { theme: w.themeId, sites: P.sites.length, nearestSpot: +nearest.toFixed(1), stage: P.built.map((x) => P.stageOf(x)), task: !!th.tasks.find((t) => t.id === 'buildProject') };
});
console.log('setup:', JSON.stringify(r1));
assert.equal(r1.theme, 'victorian');
assert.equal(r1.sites, 2, 'two building sites should exist'); assert.ok(r1.nearestSpot >= 3.0, 'a site crowds a place people use'); assert.deepEqual(r1.stage, [0, 0]); assert.ok(r1.task);

const r2 = await p.evaluate(() => {
  const mw = window.__mw, w = mw.world, up = w.update.bind(w), P = w.theme.props.projects, D = w.director, T = w.theme.tasks.find((t) => t.id === 'buildProject'); w.update = () => {}; w.render = () => {};
  w.setTimeMode('day'); w.settleHour(); D.nextEventIn = 1e9; w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 });
  for (const c of w.characters) if (c.name !== 'Kai') { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
  const ch = w.characters.find((c) => c.name === 'Kai'); ch.hidden = false; ch.root.visible = true; ch.brain.hiddenKind = null;
  // Start Kai near the 45-degree diagonal corner of the greenhouse plot (regression check: ring(b) diagonal corners must clear onPlot(b) past tol=0.08)
  const s0 = P.built[0].site;
  ch.root.position.set(s0.x + 1.0, w.groundY(s0.x + 1.0, s0.z + 0.5), s0.z + 0.5);
  const visible = (b) => { let n = 0; b.g.traverse((o) => { if (o.isMesh && o.visible && b.g.visible) n++; }); return n; };
  const log = []; const doOne = () => { ch.brain.endTask?.(); ch.brain.state = 'idle'; ch.brain.timer = 0.1; for (let i = 0; i < 10; i++) up(0.05); const w0 = P.state.work + P.state.done.length * 100; const ok = ch.brain.begin(T); for (let t = 0; t < 110 && (ch.brain.task || ch.brain.scripted); t += 0.05) up(0.05); return { ok, gained: P.state.work + P.state.done.length * 100 - w0 }; };
  // day cap: 4 attempts in one day give 3 units
  const gains = []; for (let i = 0; i < 4; i++) gains.push(doOne().gained);
  log.push({ dayCap: gains, workToday: P.workToday(), stage: P.stageOf(P.built[0]), meshes1: visible(P.built[0]), pending1: !!P.built[0].pending });
  // grow through the stages over days
  const meshes = [visible(P.built[0])];
  for (let day = 0; day < 12; day++) { D.state.days++; for (let i = 0; i < 3; i++) doOne(); if ([0, 1, 2].includes(day) || P.state.done.length) meshes.push(visible(P.built[0])); if (P.state.done.includes('gazebo')) break; }
  log.push({ meshes, done: P.state.done.slice(), cur: P.cur()?.id || null, stageG: P.stageOf(P.built[0]), stageZ: P.stageOf(P.built[1]), weightWhenDone: P.cur() ? 'n/a' : T.weight({ daylight: 1, pI: 0, ch: { skatesOn: false } }) });
  return log;
});
console.log('building:', JSON.stringify(r2));
assert.deepEqual(r2[0].dayCap, [1, 1, 1, 0], 'at most 3 units of work a day, one per errand: ' + JSON.stringify(r2[0].dayCap));
assert.equal(r2[0].stage, 1, 'three units should raise the first stage'); assert.ok(r2[0].meshes1 > 2 && !r2[0].pending1, 'stage 1 should be visible immediately without builder self-blocking on diagonal corner: ' + JSON.stringify(r2[0]));
const ms = r2[1].meshes; assert.ok(ms[1] > ms[0] && ms.some((x, i) => i > 1 && x > ms[1]), 'the structure should visibly grow stage by stage: ' + JSON.stringify(ms));
assert.deepEqual(r2[1].done, ['greenhouse', 'gazebo'], 'both projects should finish: ' + JSON.stringify(r2[1])); assert.equal(r2[1].cur, null); assert.equal(r2[1].weightWhenDone, 0, 'nothing left to build: the errand must stop being chosen');

// on their own, in a normal day
await p.close(); await ctx.clearCookies(); p = await open();
await p.evaluate(() => { window.__mw.world.flushSave = () => {}; try { localStorage.removeItem('mw-world-v1'); } catch {} });
await p.close(); p = await open();
const r3 = await p.evaluate(() => {
  const mw = window.__mw, w = mw.world, up = w.update.bind(w), P = w.theme.props.projects; w.update = () => {}; w.render = () => {};
  w.setTimeMode('day'); w.settleHour(); w.director.nextEventIn = 1e9; w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 });
  const w0 = P.state.work + P.state.done.length * 100; for (let i = 0; i < 20 * 60 * 8; i++) up(0.05);
  return { gained: P.state.work + P.state.done.length * 100 - w0, today: P.workToday() };
});
console.log('on their own (8 min):', JSON.stringify(r3));
assert.ok(r3.gained >= 1 && r3.today <= 3, 'villagers never went to build on their own: ' + JSON.stringify(r3));

// persistence + away glow
await p.evaluate(() => { const w = window.__mw.world; w.director.dirty = true; w.director.save(); });
const before = await p.evaluate(() => { const P = window.__mw.world.theme.props.projects; return { stage: P.built.map((x) => P.stageOf(x)), work: P.state.work }; });
await p.evaluate(() => { window.__mw.world.flushSave = () => {}; const k = 'mw-world-v1', s = JSON.parse(localStorage.getItem(k)); s.project.seenAt = Date.now() - 9 * 3600 * 1000; s.project.seenStage = 0; localStorage.setItem(k, JSON.stringify(s)); });
await p.close(); p = await open();
const after = await p.evaluate(() => { const P = window.__mw.world.theme.props.projects; return { stage: P.built.map((x) => P.stageOf(x)), work: P.state.work, pulsing: P.pulsing }; });
console.log('reload:', JSON.stringify({ before, after }));
assert.deepEqual(after.stage, before.stage, 'the village forgot what it had built'); assert.equal(after.work, before.work);
assert.ok(before.stage.some((x) => x >= 1) ? after.pulsing : true, 'after hours away, what was added since should glow');
await b.close();
assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
console.log('PROJECTS_PASS');
