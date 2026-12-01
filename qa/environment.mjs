// Environment QA: proves the world reacts to the PHYSICAL environment (not gestures), and lives on its own.
//   1. the original bug: a person jumping / waving / pacing in place for minutes causes NO earthquake and no gust
//   2. a person walking fast across the sensor produces a gust blowing the way they walked; a slow stroll only a breeze
//   3. a loud noise startles some (never all, never the same way); a heavy thump is a rare tremor; a party livens things
//   4. gust reactions vary; hats can blow off and are ALWAYS recovered
//   5. every happening runs, cleans up after itself and leaks nothing
//   6. 30 simulated minutes untouched: variety, no quakes, nobody stuck, no loops
//   7. presents persist across a reload
import fs from 'node:fs';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
import { withFlags } from './_boot.mjs';
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage(); const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const boot = async () => { await page.goto(withFlags(BASE), { waitUntil: 'load' }); await page.waitForFunction(() => window.__mw?.world?.theme, null, { timeout: 60000 }); };
await boot();
const R = (fn, arg) => page.evaluate(fn, arg);
let n = 0; const ok = (name, detail = '') => console.log(`PASS ${++n}. ${name}${detail ? '  ' + detail : ''}`);

await R(() => { const w = window.__mw.world; w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 }); window.__mw.advance(5); });

// ---- 1. the bug: jumping, waving, pacing in place for 3 simulated minutes ---------------------------------------
const bug = await R(() => {
  const mw = window.__mw, w = mw.world; let quakes = 0, gusts = 0, noises = 0; const prev = w.onEvent;
  w.onEvent = (e) => { if (e.type === 'quake') quakes++; if (e.type === 'gust') gusts++; if (e.type === 'noise') noises++; prev?.(e); };
  window.__t = window.__t || 1e5; let t = window.__t; // one monotonic virtual clock shared by every test
  for (let i = 0; i < 180 * 18; i++) { // 3 min of 18 fps camera frames
    t += 55; const k = i * 0.9;
    const phase = Math.floor(i / 120) % 3;                                              // jump / wave / pace in place, repeating
    const m = phase === 0 ? { energy: 0.16, cx: 0.5, cy: 0.5 + 0.2 * Math.sin(k) }      // jumping
      : phase === 1 ? { energy: 0.09, cx: 0.5 + 0.07 * Math.sin(k), cy: 0.4 }           // waving a hand
      : { energy: 0.08, cx: 0.5 + 0.12 * Math.sin(k * 0.35), cy: 0.5 };                 // pacing in place
    mw.sensors.emit('motion', { t, energy: m.energy, cx: m.cx, cy: m.cy });
    if (i % 18 === 0) mw.world.update(1);
  }
  window.__t = t + 5000; w.onEvent = prev; return { quakes, gusts, noises };
});
assert.equal(bug.quakes, 0, `jumping/waving caused ${bug.quakes} earthquakes`); assert.equal(bug.gusts, 0, `waving in place caused ${bug.gusts} gusts`);
ok('jumping, waving and pacing in place for 3 minutes: 0 earthquakes, 0 gusts', JSON.stringify(bug));

// ---- 2. walking past -------------------------------------------------------------------------------------------
const walk = await R(() => {
  const mw = window.__mw, w = mw.world; const res = {};
  const pass = (dir, stepMs, steps, energy) => { const g = []; const prev = w.onEvent; w.onEvent = (e) => { if (e.type === 'gust') g.push({ dir: e.dir, level: +e.level.toFixed(2) }); prev?.(e); };
    let t = window.__t += 4000;
    for (let i = 0; i < steps; i++) { t += stepMs; mw.sensors.emit('motion', { t, energy, cx: dir > 0 ? 0.08 + i * (0.84 / steps) : 0.92 - i * (0.84 / steps), cy: 0.5 }); }
    for (let i = 0; i < 12; i++) { t += stepMs; mw.sensors.emit('motion', { t, energy: 0, cx: null, cy: 0.5 }); }
    window.__t = t; w.onEvent = prev; return g; };
  res.fastRight = pass(1, 55, 13, 0.12); mw.advance(8); const dirR = w.env.windDir;
  res.fastLeft = pass(-1, 55, 13, 0.12); mw.advance(0.8); const dirL = w.env.windDir; mw.advance(8);
  res.slow = pass(1, 55, 70, 0.05); res.dirR = +dirR.toFixed(2); res.dirL = +dirL.toFixed(2); res.breeze = +w.breeze.toFixed(2);
  return res;
});
assert.equal(walk.fastRight.length, 1, JSON.stringify(walk)); assert.equal(walk.fastRight[0].dir, 1); assert.equal(walk.fastLeft.length, 1); assert.equal(walk.fastLeft[0].dir, -1);
assert.equal(walk.slow.length, 0, 'a slow stroll must not gust');
ok('fast walk right = gust to the right; fast walk left = gust to the left; slow stroll = no gust', JSON.stringify({ right: walk.fastRight, left: walk.fastLeft }));

// the wind direction really moves the snow the same way (measured on the actual particles)
const windFx = await R(() => { const mw = window.__mw, w = mw.world; w.setWeather({ precip: 'snow', intensity: 0.8, thunder: false, fog: 0, clouds: 0.8, wind: 0.1 }); mw.advance(4);
  const drift = (dir) => { mw.advance(6); const before = w.fx.snowP.map((p) => p.x); w.gust(1.2, dir); mw.advance(1.2); let sum = 0, c = 0; w.fx.snowP.forEach((p, i) => { const d = p.x - before[i]; if (Math.abs(d) < 4) { sum += d; c++; } }); return +(sum / c).toFixed(2); };
  return { snowDriftAfterRightGust: drift(1), snowDriftAfterLeftGust: drift(-1), particles: w.fx.snowP.length }; });
assert.ok(windFx.snowDriftAfterRightGust > 0.4 && windFx.snowDriftAfterLeftGust < -0.4, JSON.stringify(windFx));
ok('snow really drifts the way the gust blows', JSON.stringify(windFx));
await R(() => { const w = window.__mw.world; w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 }); window.__mw.advance(10); });

// ---- 3. sound --------------------------------------------------------------------------------------------------
const snd = await R(() => {
  const mw = window.__mw, w = mw.world; const out = { quakes: 0 }; const prev = w.onEvent; w.onEvent = (e) => { if (e.type === 'quake') out.quakes++; prev?.(e); };
  let t = window.__t += 20000;
  const feed = (levels, low = 0, dt = 50) => levels.forEach((l) => { t += dt; mw.sensors.emit('audio', { t, level: l, low }); });
  feed(Array(60).fill(0.03));                                                          // quiet room
  mw.advance(3);
  const counts = [], kinds = {};                                                       // 14 door slams: how many react, and how
  for (let k = 0; k < 14; k++) {
    feed([0.7, 0.5, 0.2, ...Array(15).fill(0.03)]);
    counts.push(w.characters.filter((c) => c.brain.state === 'react').length);
    for (const c of w.characters) if (c.brain.state === 'react') kinds[c.brain.react.type + ':' + c.brain.react.pose] = (kinds[c.brain.react.type + ':' + c.brain.react.pose] || 0) + 1;
    mw.advance(9); feed(Array(180).fill(0.03));                                         // 9 s of a quiet room (a real mic never goes silent in the data)
  }
  out.counts = counts; out.kinds = kinds;
  mw.advance(8); feed(Array(160).fill(0.03));
  feed(Array(30).fill(0.03)); feed([0.9, 0.5, ...Array(20).fill(0.03)], 0.9);           // a heavy thump
  out.thumpQuake = out.quakes; mw.advance(6);
  for (let i = 0; i < 3000; i++) { t += 50; mw.sensors.emit('audio', { t, level: 0.34 + 0.06 * Math.sin(i), low: 0.1 }); } // a party for 2.5 minutes
  out.lively = +w.env.lively.toFixed(2); mw.advance(40); out.livelyAfter = +w.env.lively.toFixed(2);
  window.__t = t; w.onEvent = prev; return out;
});
assert.ok(new Set(snd.counts).size >= 3 && Math.min(...snd.counts) < Math.max(...snd.counts), 'noise should hit different numbers of them each time: ' + JSON.stringify(snd)); assert.ok(Object.keys(snd.kinds).length >= 2, 'and in different ways: ' + JSON.stringify(snd.kinds)); assert.equal(snd.quakes, 1, 'only the heavy thump may shake the frame'); assert.ok(snd.livelyAfter > 0.4, JSON.stringify(snd));
ok('14 door slams hit a different number of them, in different ways; only the heavy thump shakes the frame; a party raises the energy', JSON.stringify({ counts: snd.counts, kinds: snd.kinds, livelyAfter: snd.livelyAfter }));
await R(() => { window.__mw.advance(60); });

// ---- 4. gust reactions vary; hats come back -------------------------------------------------------------------
const gusts = await R(() => {
  const mw = window.__mw, w = mw.world, styles = {}, reactedCount = []; let hatsLost = 0, maxLost = 0;
  w.setTimeMode('day'); mw.advance(5);
  for (let rep = 0; rep < 40; rep++) {
    w.gust(rep % 4 === 0 ? 1.4 : 0.9, rep % 2 ? 1 : -1); let r = 0;
    for (let k = 0; k < 40; k++) { mw.advance(0.05); for (const c of w.characters) { const re = c.brain.react; if (re && re.type === 'gust' && !re.counted) { re.counted = true; r++; styles[re.style] = (styles[re.style] || 0) + 1; } } }
    reactedCount.push(r); const lost = w.characters.filter((c) => c.hatLost).length; if (lost) hatsLost++; maxLost = Math.max(maxLost, lost);
    mw.advance(14);
  }
  mw.advance(60);
  return { styles, reactedCount, hatsLost, maxLost, lostAtEnd: w.characters.filter((c) => c.hatLost).map((c) => c.name), strayInGroup: w.charGroup.children.length - w.characters.length - w.projectiles.length };
});
assert.ok(Object.keys(gusts.styles).length >= 3, 'reactions should vary: ' + JSON.stringify(gusts.styles));
assert.ok(new Set(gusts.reactedCount).size >= 3, 'how many react should vary: ' + gusts.reactedCount.join());
assert.ok(gusts.hatsLost >= 1, 'with 40 strong gusts at least one hat should blow off');
assert.deepEqual(gusts.lostAtEnd, [], 'a blown-off hat was never recovered');
assert.ok(gusts.strayInGroup <= 0, 'stray hat object left lying around: ' + gusts.strayInGroup);
ok('gust reactions vary, hats blow off and are always recovered', JSON.stringify({ styles: gusts.styles, hatBlowOffGusts: gusts.hatsLost, maxHatsLostAtOnce: gusts.maxLost }));

// ---- 5. each happening runs and cleans up ---------------------------------------------------------------------
const evs = await R(() => {
  const mw = window.__mw, w = mw.world, d = w.director, out = {}; const base = () => w.theme.group.children.filter((o) => o.userData.happening && !o.userData.persistent).length; // presents are lasting world state (villagers deliver them any time), not a happening's leftovers
  const run = (id, mode, secs, probe) => {
    d.nextEventIn = 1e9;                               // the Director's own random happenings are paused so each one is measured alone
    w.setTimeMode(mode); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 }); mw.advance(12); // settle
    for (let k = 0; k < 900 && w.theme.happenings.busy?.(); k++) mw.advance(0.1);   // measure each happening alone: let anything still running finish first
    const b0 = base(); let peak = 0, ok = d.trigger(id); let seen = 0;
    for (let t = 0; t < secs; t += 0.1) { mw.advance(0.1); peak = Math.max(peak, base() - b0); if (probe) seen = Math.max(seen, probe()); }
    out[id] = { triggered: ok, peakExtra: peak, leftover: base() - b0, running: w.theme.happenings.playing(id), seen: +seen.toFixed(2) };
  };
  const aur = () => w.theme.group.children.find((o) => o.userData?.aurora)?.material.opacity ?? 0;
  run('fox', 'day', 45); run('birds', 'day', 40); run('snowSlide', 'day', 4); run('balloon', 'day', 130); run('shootingStar', 'night', 6);
  const gifts0 = d.state.gifts; run('giftDrop', 'day', 3); out.giftDrop.giftsBefore = gifts0; out.giftDrop.giftsAfter = d.state.gifts;
  run('aurora', 'night', 25, aur); w.setTimeMode('day'); mw.advance(60); d.nextEventIn = 30;
  return out;
});
for (const id of ['fox', 'birds', 'snowSlide', 'balloon', 'shootingStar', 'giftDrop', 'aurora']) { const e = evs[id]; assert.ok(e.triggered, id + ' did not trigger'); assert.equal(e.running, false, `${id} still running at the end`); }
for (const id of ['fox', 'birds', 'balloon', 'shootingStar']) assert.ok(evs[id].peakExtra >= 1 && evs[id].leftover === 0, `${id} should add scene objects and remove them again: ${JSON.stringify(evs[id])}`);
assert.equal(evs.giftDrop.giftsAfter, evs.giftDrop.giftsBefore + 1, 'a new present should be added');
assert.ok(evs.aurora.seen > 0.25, 'the aurora should actually fade in at night: ' + JSON.stringify(evs.aurora));
ok('fox, birds, snow slide, balloon, shooting star, present, aurora all run and clean up', JSON.stringify(evs).slice(0, 380));

// ---- 6. 30 simulated minutes untouched ------------------------------------------------------------------------
const longRun = await R(() => {
  const mw = window.__mw, w = mw.world, d = w.director; w.setTheme('winterbox'); w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.2, wind: 0.1 }); mw.advance(5);
  const tasks = {}, events = {}, per = {}; let quakes = 0, stuck = 0; const prev = w.onEvent; w.onEvent = (e) => { if (e.type === 'quake') quakes++; prev?.(e); };
  const origTrigger = d.trigger.bind(d); d.trigger = (id) => { events[id] = (events[id] || 0) + 1; return origTrigger(id); };
  const last = new Map(); const pos = new Map();
  for (let t = 0; t < 1800; t += 0.5) {
    if (t === 600) w.setTimeMode('dusk'); if (t === 780) w.setTimeMode('night'); if (t === 1500) w.setTimeMode('day');
    mw.advance(0.5);
    for (const c of w.characters) { const id = c.brain.task?.id; if (id && last.get(c) !== id) { tasks[id] = (tasks[id] || 0) + 1; (per[c.name] ||= {})[id] = ((per[c.name] || {})[id] || 0) + 1; } last.set(c, id);
      const p = pos.get(c) || { x: c.x, z: c.z, t }; if (Math.hypot(c.x - p.x, c.z - p.z) > 0.3 || c.hidden) pos.set(c, { x: c.x, z: c.z, t }); else if (t - p.t > 240 && c.brain.state !== 'perform') { stuck++; pos.set(c, { x: c.x, z: c.z, t }); } }
  }
  d.trigger = origTrigger; w.onEvent = prev;
  return { tasks, events, quakes, stuck, mood: d.mood, persona: Object.fromEntries(w.characters.map((c) => [c.name, d.traits(c.name)])) };
});
const taskNames = Object.keys(longRun.tasks).filter((k) => !/wander|Partner/.test(k)); const total = Object.values(longRun.tasks).reduce((a, b) => a + b, 0);
assert.equal(longRun.quakes, 0, 'an untouched world must never have an earthquake'); assert.equal(longRun.stuck, 0, 'a character stood frozen for 4+ minutes');
assert.ok(taskNames.length >= 8, 'not enough variety: ' + taskNames.join()); assert.ok(Math.max(...Object.values(longRun.tasks)) / total < 0.4, 'one activity dominates: ' + JSON.stringify(longRun.tasks));
assert.ok(Object.keys(longRun.events).length >= 4, 'a half hour should bring several different happenings: ' + JSON.stringify(longRun.events));
ok('30 min untouched: no earthquakes, nobody stuck, varied activity', JSON.stringify({ mood: longRun.mood, tasks: longRun.tasks, events: longRun.events }));

// ---- 7. presents persist across a reload ----------------------------------------------------------------------
const before = await R(() => ({ gifts: window.__mw.world.director.state.gifts, days: window.__mw.world.director.state.days, saved: (window.__mw.world.director.dirty = true, window.__mw.world.director.save(), !!localStorage.getItem('mw-world-v1')) }));
await boot();
const after = await R(() => ({ gifts: window.__mw.world.director.state.gifts, days: window.__mw.world.director.state.days }));
assert.ok(before.saved); assert.equal(after.gifts, before.gifts); assert.equal(after.days, before.days);
ok('presents and the day counter survive a reload', JSON.stringify({ before, after }));

const real = errors.filter((e) => !/favicon|net::ERR_ABORTED|vendor\/kenney\/cast|swiftshader|GPU stall|GroupMarker|Automatic fallback|AudioContext was not allowed|favicon/i.test(e));
await browser.close(); assert.equal(real.length, 0, 'console errors: ' + real.join(' | ').slice(0, 400));
console.log('ENVIRONMENT_PASS');
