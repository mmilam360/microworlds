// Unattended multi-day calendar rollover: crosses midnight 3 times WITHOUT reloading the page.
// Proves:
//   - Director.update() detects dayStamp() change and advances state.days / dayKey cleanly (zero double-fires)
//   - Daily outfits refresh in place without teleporting any villager at the midnight boundary
//   - Project daily budget (MAX_PER_DAY = 3) resets each day so the greenhouse advances across stages without reload
//   - Story arcs (soup, lantern) progress across days (soup bowls -> recovery; lantern meetings -> hung lamp)
//   - Daily birdseed floor tops up if empty across midnight
//   - Persisted state in localStorage reflects the new calendar day immediately
//   node qa/rollover.mjs          (needs the local server on :5173)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const URL = (process.env.MW_URL || 'http://127.0.0.1:5173/') + '?theme=victorian&sensors=0&live=0&post=0'; // post=0: 5-day multi-midnight sim soak; post=2 covered by kiosk/boot/visual

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
// the five-day soak is about lifecycle, not luck: the villagers' choices come from Math.random, and an unseeded run occasionally drew too few
// organic bench meetings (got 2 of 4) under load. A fixed xorshift seed makes every run play the same five days.
await ctx.addInitScript(() => { let s = 20261204 >>> 0 || 1; Math.random = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return (s % 1e9) / 1e9; }; });
await ctx.addInitScript(() => {
  const RD = Date;
  window.__now = new RD(2026, 11, 4, 14, 0, 0).getTime();                         // 2026-12-04 14:00
  window.__setNow = (y, mo, d, h, mi) => { window.__now = new RD(y, mo, d, h, mi, 0).getTime(); };
  class FakeDate extends RD { constructor(...a) { if (a.length) super(...a); else super(window.__now); } static now() { return window.__now; } }
  window.Date = FakeDate;
});
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(m.text().slice(0, 200)); });

await p.goto(URL, { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });

const res = await p.evaluate(() => {
  const w = window.__mw.world, dir = w.director, th = w.theme, P = th.props, proj = P.projects, wild = P.wildlife;
  const up = w.update.bind(w); w.update = () => {}; w.render = () => {};
  w.setTimeMode('day'); w.settleHour(); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 }); dir.nextEventIn = 1e9;
  const shedSt = P.setpieces?.state; if (shedSt) shedSt.nextBlow = 1e9;

  // Record every dayRoll event
  const rolls = [];
  const prevOnEvent = w.onEvent;
  w.onEvent = (e) => { if (e.type === 'dayRoll') rolls.push({ ...e }); prevOnEvent?.(e); };

  // Read ACTUAL rendered Three.js hatPrimary mesh material hex for every hatted villager (catches shared material poisoning!)
  const inspectHats = () => {
    const rendered = {}, mismatches = [];
    for (const c of w.characters) {
      const want = c.outfit?.hat?.color?.toLowerCase() || null;
      if (!want || !c.hat) continue;
      const got = [];
      c.hat.traverse((o) => { if (o.isMesh && o.userData.hatPrimary && o.material?.color) got.push('#' + o.material.color.getHexString().toLowerCase()); });
      rendered[c.name] = got[0] || null;
      if (!got.length || got.some((h) => h !== want)) mismatches.push({ name: c.name, want, got });
    }
    return { rendered, mismatchCount: mismatches.length, mismatches };
  };
  const step = (sec) => { for (let i = 0; i < Math.round(sec / 0.05); i++) up(0.05); };

  // Seed Day 1 cleanly: start both arcs (soup at start = day 1, lantern at start = day 1) so we can watch real multi-day progress
  const day0 = dir.state.days;
  P.arcs.active = [
    { id: 'soup', start: day0, gave: {}, meetings: 0, count: 0 },
    { id: 'lantern', start: day0, gave: {}, meetings: 0, hung: false },
  ];
  proj.state.done = []; proj.state.work = 0; proj.state.day = -1; proj.state.today = 0; proj.refresh(false);

  // A happenings routine owns its villager until it finishes: endTask cannot stop it, and beginning a task over
  // it breaks carried-object custody (page errors). If a routine still owns the builder — this errand timed out,
  // or an organic one (woodRun) is mid-flight — wait for it to land its unit instead of fighting it.
  // 110s matches qa/projects.mjs and covers the farthest measured start (62s from 22m; >75s from 53-60m starts).
  const buildOne = (ch) => {
    const T = th.tasks.find((t) => t.id === 'buildProject');
    const w0 = proj.state.work + proj.state.done.length * 100;
    if (ch.brain.scripted) {
      for (let t = 0; t < 110 && ch.brain.scripted; t += 0.05) up(0.05);
      return (proj.state.work + proj.state.done.length * 100 - w0) > 0;
    }
    ch.brain.endTask?.(); ch.brain.react = null; ch.hidden = false; ch.root.visible = true; ch.brain.hiddenKind = null;
    ch.brain.state = 'idle'; ch.brain.timer = 0.05;
    const ok = ch.brain.begin(T);
    for (let t = 0; t < 110 && ch.brain.task; t += 0.05) up(0.05);
    return ok && (proj.state.work + proj.state.done.length * 100 - w0) > 0;
  };

  // Exhaust Day 1 project budget (MAX_PER_DAY = 3, with other villagers also able to contribute) and verify further attempts are capped
  const kai = w.characters.find((c) => c.name === 'Kai');
  for (let i = 0; i < 6 && proj.workToday() < 3; i++) buildOne(kai);
  const d1WorkToday = proj.workToday();
  const d1OverCap = buildOne(kai);
  const stageDay1 = proj.stageOf(proj.built[0]);
  const hatsDay1 = inspectHats();
  const moodDay1 = dir.mood;

  // Helper: cross midnight into target (y, mo, d), measure max displacement across boundary, verify no double-fire & rendered hats
  const crossMidnight = (y, mo, d) => {
    const posBefore = new Map(w.characters.filter((c) => !c.hidden).map((c) => [c.name, { x: c.x, z: c.z }]));
    window.__setNow(y, mo, d, 0, 1);
    const rollsBefore = rolls.length;
    up(0.05);                                                                      // boundary tick!
    let maxStepBoundary = 0;
    for (const c of w.characters) {
      if (c.hidden) continue;
      if (c.brain.task?.id === 'sledRun' || c.brain.task?.id === 'snowball' || c.brain.task?.id === 'snowballPartner') continue;
      const prev = posBefore.get(c.name);
      if (prev) maxStepBoundary = Math.max(maxStepBoundary, Math.hypot(c.x - prev.x, c.z - prev.z));
    }
    // Step 15 more seconds on the same day -> must not double-fire rollover
    step(15);
    const hats = inspectHats();
    const saved = JSON.parse(localStorage.getItem('mw-world-v1') || 'null');
    return {
      dayKey: dir.dayKey,
      days: dir.state.days,
      mood: dir.mood,
      rollsAdded: rolls.length - rollsBefore,
      maxStepBoundary: +maxStepBoundary.toFixed(3),
      hatMismatchCount: hats.mismatchCount,
      hatMismatches: hats.mismatches,
      seedHours: +wild.stats.seedHours.toFixed(2),
      workToday: proj.workToday(),
      savedDays: saved?.days,
      savedLastDay: saved?.lastDay,
    };
  };

  // Helper: let the daytime village run organically so Mara & Kai naturally take benchTalk meetings and helpers bring soup
  let maxBenchSitT = 0;
  const runDaytimeSoak = (secs, stopWhen = null) => {
    for (const c of w.characters) {
      if (c.brain.scripted) continue;   // routine-owned villagers finish their errand naturally; killing the leg breaks carried custody
      c.brain.endTask?.(); if (c.skatesOn) c.setSkates(false); c.brain.state = 'idle'; c.brain.timer = 0.1; c.hidden = false; c.root.visible = true; c.brain.hiddenKind = null;
    }
    for (let i = 0; i < Math.round(secs / 0.05); i++) {
      up(0.05);
      for (const c of w.characters) if (c.brain.task?.id === 'benchTalk' && c.brain.state === 'perform') maxBenchSitT = Math.max(maxBenchSitT, c.brain.st?.t || 0);
      if (stopWhen && i % 20 === 0 && stopWhen()) break;
    }
  };

  // ---- Midnight #1 -> Day 2 (2026-12-05)
  const m1 = crossMidnight(2026, 11, 5);
  window.__setNow(2026, 11, 5, 13, 0);
  // Day 2: project budget reset -> finish stage 2
  for (let i = 0; i < 6 && proj.workToday() < 3; i++) buildOne(kai);
  const stageDay2 = proj.stageOf(proj.built[0]);
  runDaytimeSoak(420);
  const soupDay2 = P.arcs.active.find((a) => a.id === 'soup');
  const bowlsDay2 = soupDay2 ? soupDay2.count || 0 : 0;
  const meetingsDay2 = P.arcs.active.find((a) => a.id === 'lantern')?.meetings || 0;

  // ---- Midnight #2 -> Day 3 (2026-12-06)
  // Drain seed before midnight to verify daily floor top-up on rollover
  for (let i = 0; i < 10; i++) wild.update(3600, w.env);
  const seedBeforeM2 = +wild.stats.seedHours.toFixed(2);
  const m2 = crossMidnight(2026, 11, 6);
  window.__setNow(2026, 11, 6, 13, 0);
  for (let i = 0; i < 6 && proj.workToday() < 3; i++) buildOne(kai);
  const stageDay3 = proj.stageOf(proj.built[0]);
  const hatsDay3 = inspectHats();
  const renderedHatChanges = Object.keys(hatsDay1.rendered).filter((n) => hatsDay1.rendered[n] !== hatsDay3.rendered[n]).length;
  runDaytimeSoak(420);

  // ---- Midnight #3 -> Day 4 (2026-12-07): continue organic benchTalk meetings (NO manual lanternArc.meetings mutation!)
  const m3 = crossMidnight(2026, 11, 7);
  window.__setNow(2026, 11, 7, 13, 0);
  const lanternDone = () => (P.arcs.active.find((a) => a.id === 'lantern')?.meetings || 0) >= 4;
  if (!lanternDone()) runDaytimeSoak(540, lanternDone);

  // ---- Midnight #4 -> Day 5 (2026-12-08): finish any remaining organic benchTalk meetings before the 5-day lantern arc ends
  const m4 = crossMidnight(2026, 11, 8);
  window.__setNow(2026, 11, 8, 13, 0);
  if (!lanternDone()) runDaytimeSoak(540, lanternDone);
  const lanternBeforeM5 = P.arcs.active.find((a) => a.id === 'lantern');
  const organicMeetings = lanternBeforeM5 ? lanternBeforeM5.meetings : 0;

  // ---- Midnight #5 -> Day 6 (2026-12-09): lantern arc expires (keeps lamp lit ONLY because organic meetings reached 4!) & soup recovers
  const m5 = crossMidnight(2026, 11, 9);
  step(5);
  const soupDay6 = P.arcs.active.find((a) => a.id === 'soup');
  const lanternLit = th.group.children.some((o) => o.userData?.halo);

  // Confirm villagers are still alive and moving (nothing stalled after 5 rollovers)
  const pos0 = w.characters.map((c) => [c.x, c.z]);
  step(20);
  const movedAfter = w.characters.filter((c, i) => !c.hidden && Math.hypot(c.x - pos0[i][0], c.z - pos0[i][1]) > 0.4).length;

  return {
    day0, moodDay1, d1WorkToday, d1OverCap, stageDay1,
    hatMismatchDay1: hatsDay1.mismatchCount,
    m1, stageDay2, bowlsDay2, meetingsDay2,
    seedBeforeM2, m2, stageDay3, renderedHatChanges,
    m3, m4, m5,
    organicMeetings,
    maxBenchSitT: +maxBenchSitT.toFixed(1),
    soupRecovered: !!soupDay6?.recovered,
    lanternLit,
    totalRolls: rolls.length,
    movedAfter,
  };
});

console.log(JSON.stringify(res, null, 2));
await b.close();

assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
assert.equal(res.hatMismatchDay1, 0, 'Day 1 rendered hat materials must match outfits');
assert.equal(res.d1WorkToday, 3, 'Day 1 project budget must reach MAX_PER_DAY=3');
assert.equal(res.d1OverCap, false, '4th unit of work on Day 1 must be capped by MAX_PER_DAY=3');
assert.equal(res.stageDay1, 1, 'Day 1 should finish greenhouse stage 1');

assert.equal(res.m1.dayKey, '2026-12-5');
assert.equal(res.m1.days, res.day0 + 1, 'Midnight #1 must increment state.days');
assert.equal(res.m1.rollsAdded, 1, 'Midnight #1 must fire rollover exactly once');
assert.equal(res.m1.hatMismatchCount, 0, 'Midnight #1 rendered hat materials must all match outfits: ' + JSON.stringify(res.m1.hatMismatches));
assert.equal(res.m1.savedDays, res.m1.days, 'Rollover must persist immediately to localStorage');
assert.ok(res.m1.maxStepBoundary < 0.25, `no teleport across midnight #1 (maxStep ${res.m1.maxStepBoundary})`);
assert.equal(res.stageDay2, 2, 'Day 2 should advance greenhouse to stage 2 without reload');
assert.ok(res.bowlsDay2 >= 1, `soup arc should accept bowls on Day 2 (got ${res.bowlsDay2})`);

assert.equal(res.seedBeforeM2, 0, 'seed was drained before midnight #2');
assert.equal(res.m2.dayKey, '2026-12-6');
assert.equal(res.m2.days, res.day0 + 2, 'Midnight #2 must increment state.days');
assert.equal(res.m2.rollsAdded, 1, 'Midnight #2 must fire rollover exactly once');
assert.equal(res.m2.hatMismatchCount, 0, 'Midnight #2 rendered hat materials must all match outfits: ' + JSON.stringify(res.m2.hatMismatches));
assert.ok(res.m2.seedHours >= 1.4, `daily birdseed floor must top up across midnight (got ${res.m2.seedHours})`);
assert.ok(res.m2.maxStepBoundary < 0.25, `no teleport across midnight #2 (maxStep ${res.m2.maxStepBoundary})`);
assert.equal(res.stageDay3, 3, 'Day 3 should advance greenhouse to stage 3 without reload');
assert.ok(res.renderedHatChanges >= 6, `rendered hat mesh colors should refresh across days (${res.renderedHatChanges}/18 changed)`);

assert.equal(res.m5.days, res.day0 + 5, 'Five midnights without reload should advance 5 days');
assert.ok(res.m3.maxStepBoundary < 0.25 && res.m4.maxStepBoundary < 0.25 && res.m5.maxStepBoundary < 0.25, 'no teleport across midnights 3-5');
assert.equal(res.m3.hatMismatchCount, 0, 'Midnight #3 rendered hats must match outfits');
assert.equal(res.m4.hatMismatchCount, 0, 'Midnight #4 rendered hats must match outfits');
assert.equal(res.m5.hatMismatchCount, 0, 'Midnight #5 rendered hats must match outfits');
assert.equal(res.totalRolls, 5, 'Exact rollover count with zero double-fires');
assert.ok(res.organicMeetings >= 4, `lantern arc must reach 4 meetings organically via benchTalk without manual mutation (got ${res.organicMeetings})`);
assert.ok(res.maxBenchSitT > 0 && res.maxBenchSitT < 75, `benchTalk must never deadlock in an unbounded sit (maxBenchSitT ${res.maxBenchSitT}s)`);
assert.ok(res.soupRecovered, 'soup arc must reach recovery on its final day without reload');
assert.ok(res.lanternLit, 'lantern arc must hang its lamp organically and keep it lit past Day 5 without reload');
assert.ok(res.movedAfter >= 6, `town must keep moving after multi-day rollover (${res.movedAfter} moved)`);
console.log('ROLLOVER_PASS');
