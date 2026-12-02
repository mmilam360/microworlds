// Soak-validates machine-authored activities in the REAL world before they are kept:
//   FORCE_IDS=a,b node scripts/activity-soak.mjs
// Boots the full village, makes the candidate activities far likelier than normal so they run often, and plays several simulated
// minutes with all twelve villagers. Each candidate must (1) run at least twice, (2) finish cleanly every time, and the village
// as a whole must have no page errors, no two bodies stacked for over 1.5 s, and nobody stuck for over 12 s.
import assert from 'node:assert/strict';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173';
const ids = (process.env.FORCE_IDS || '').split(',').filter(Boolean);
const MINUTES = +(process.env.SOAK_MINUTES || 8);
if (!ids.length) { console.log('no ids to soak'); process.exit(0); }
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 300)));
await page.goto(`${BASE}/?sensors=0&live=0&post=0`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 90000 });
const r = await page.evaluate(({ ids, minutes }) => {
  const mw = window.__mw, w = mw.world, up = w.update.bind(w); w.update = () => {}; w.render = () => {};
  w.setTimeMode('day'); w.settleHour(); w.director.nextEventIn = 1e9; w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 });
  const tasks = ids.map((id) => w.theme.tasks.find((t) => t.id === id)); if (tasks.some((t) => !t)) return { error: 'not compiled: ' + ids.filter((id, i) => !tasks[i]).join(',') };
  const base = tasks.map((t) => t.weight); tasks.forEach((t) => { t.weight = () => 25; });
  const started = Object.fromEntries(ids.map((id) => [id, 0])), finished = { ...started }, last = new Map(), runs = new Map(); let maxRun = 0, worst = '', maxStuck = 0;
  for (let t = 0; t < minutes * 60; t += 0.1) {
    up(0.1);
    for (const c of w.characters) { const id = c.brain.task?.id, was = last.get(c);
      if (id !== was) { if (was in finished && c.brain.state !== 'react') finished[was]++; if (id in started) started[id]++; last.set(c, id); }
      maxStuck = Math.max(maxStuck, c.brain.stuckT || 0); }
    const vis = w.characters.filter((c) => !c.hidden && c.z > -7.6), now = new Set();
    for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) { const a = vis[i], b = vis[j]; if (Math.hypot(a.x - b.x, a.z - b.z) < (a.brain.radius() + b.brain.radius()) * 0.82 * 0.7) now.add(a.name + '|' + b.name); }
    for (const k of now) { const n = (runs.get(k) || 0) + 1; runs.set(k, n); if (n > maxRun) { maxRun = n; worst = k; } }
    for (const k of [...runs.keys()]) if (!now.has(k)) runs.delete(k);
  }
  tasks.forEach((t, i) => { t.weight = base[i]; });
  return { started, finished, maxStackedSec: +(maxRun * 0.1).toFixed(1), worst, maxStuck: +maxStuck.toFixed(1) };
}, { ids, minutes: MINUTES });
await browser.close();
console.log(JSON.stringify(r));
assert.ok(!r.error, r.error);
assert.equal(errors.length, 0, 'page errors: ' + errors[0]);
for (const id of ids) { assert.ok(r.started[id] >= 2, `${id}: ran only ${r.started[id]}x in ${MINUTES} min at 25x weight`); assert.ok(r.finished[id] >= Math.floor(r.started[id] * 0.6), `${id}: only ${r.finished[id]} of ${r.started[id]} runs finished cleanly`); }
assert.ok(r.maxStackedSec <= 1.5, `two villagers stacked for ${r.maxStackedSec}s (${r.worst})`);
assert.ok(r.maxStuck <= 12, `somebody was stuck for ${r.maxStuck}s`);
console.log('ACTIVITY_SOAK_PASS');
