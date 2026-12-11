// Animation, hat-fit, snowball-dodge, and congestion/abort regression gate for Victorian town (default post=2).
// Runs at default post level (post=2) using 0.5 s soak sampling and per-task clip histograms:
//   1. Hat fit: 0 detached hats across normal rAF playback, pre-render stepping (80 ticks), and night-boot-to-dawn wake-up.
//   2. 15-minute unforced soak (Friday 15:40, 10 m day + 5 m night, 0.5 s sampling):
//      - 0 2H_Melee_Idle samples on benches, ice-fishing, reading, roast, warm, or bird-feeding
//      - Bench tasks play Sit_Chair_Idle (0 Sit_Floor_Idle) with hips on seat and feet below knees/seat
//      - 0 Walking_A during sledRun glide (plays Sit_Floor_Idle) or skate (plays Walking_C)
//      - sledRun runs organically during Friday soak
//      - talk base clip is expressive (not >98% Idle; <50% Idle, active Interact/Use_Item variety)
//      - No T-pose (bindFrames <= 0.2%)
//      - True per-task abort telemetry: fireStand abort rate <= 20%, overall abort rate <= 15%
//   3. Snowball dodge: smooth multi-tick displacement (max single-tick step <= 0.12 m, >= 0.02 m).
//   node qa/animation-audit.mjs          (needs the local server on :5173)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');

const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'];
const b = await chromium.launch({ args: ARGS });

const allErrors = [];
const attachErrorWatch = (p, tag) => {
  p.on('pageerror', (e) => allErrors.push(`${tag}:pageerror:${e.message}`));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|swiftshader|GPU stall|GroupMarker|Automatic fallback/i.test(m.text())) {
      allErrors.push(`${tag}:console:${m.text().slice(0, 180)}`);
    }
  });
};

async function measureHats(p) {
  return p.evaluate(() => {
    const w = window.__mw.world, THREE = window.__mw.THREE;
    w.render();
    const hats = [];
    for (const c of w.characters) {
      if (!c.hat) continue;
      c.root.updateMatrixWorld(true);
      const hp = c.hat.getWorldPosition(new THREE.Vector3());
      const bp = c.bones.head.getWorldPosition(new THREE.Vector3());
      hats.push({ name: c.name, hidden: c.hidden, lost: !!c.hatLost, fitT: +(c._hatFitT ?? 0).toFixed(2), dist: +hp.distanceTo(bp).toFixed(3) });
    }
    const vis = hats.filter((h) => !h.hidden && !h.lost);
    const detached = vis.filter((h) => h.dist > 0.6);
    const maxDist = vis.length ? Math.max(...vis.map((h) => h.dist)) : 0;
    return { postLevel: w.post?.level ?? null, theme: w.themeId, visibleHats: vis.length, detachedCount: detached.length, maxDist: +maxDist.toFixed(3), detached };
  });
}

// ---- 1a. Normal real-time rAF hat fit (default post=2, daytime so all 18 villagers stay out)
let hatsRaf;
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage(); attachErrorWatch(p, 'hats-raf');
  await p.addInitScript(() => {
    const RD = Date;
    window.__now = new RD(2026, 11, 2, 12, 0, 0).getTime();
    class FakeDate extends RD { constructor(...a) { if (a.length) super(...a); else super(window.__now); } static now() { return window.__now; } }
    window.Date = FakeDate;
  });
  await p.goto(`${BASE}?theme=victorian&sensors=0&live=0`, { waitUntil: 'load', timeout: 60000 });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
  await p.evaluate(() => {
    const w = window.__mw.world;
    w.director.nextEventIn = 1e9;
    if (w.theme.props?.arcs) w.theme.props.arcs.active = [];
    for (const c of w.characters) if (c.brain.task?.hide) { c.brain.endTask?.(); c.hidden = false; c.root.visible = true; c.brain.state = 'idle'; }
  });
  await p.waitForTimeout(3500);
  hatsRaf = await measureHats(p);
  await ctx.close();
}
console.log('hatsRaf', JSON.stringify(hatsRaf));
assert.equal(hatsRaf.theme, 'victorian');
assert.equal(hatsRaf.postLevel, 2, 'animation-audit must run at default post=2');
assert.ok(hatsRaf.visibleHats >= 17, `expected >= 17 visible hats in daytime rAF, got ${hatsRaf.visibleHats}`);
assert.equal(hatsRaf.detachedCount, 0, 'detached hats in normal rAF: ' + JSON.stringify(hatsRaf.detached));

// ---- 1b. Pre-render stepping hat fit (80 updates before first explicit render, default post=2, all 18 tracked)
let hatsPreRender;
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage(); attachErrorWatch(p, 'hats-prerender');
  await p.addInitScript(() => {
    const RD = Date;
    window.__now = new RD(2026, 11, 2, 12, 0, 0).getTime();
    class FakeDate extends RD { constructor(...a) { if (a.length) super(...a); else super(window.__now); } static now() { return window.__now; } }
    window.Date = FakeDate;
  });
  await p.goto(`${BASE}?theme=victorian&sensors=0&live=0`, { waitUntil: 'load', timeout: 60000 });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
  hatsPreRender = await p.evaluate(() => {
    const w = window.__mw.world, THREE = window.__mw.THREE;
    const up = w.update.bind(w); w.update = () => {};
    w.director.nextEventIn = 1e9;
    if (w.theme.props?.arcs) w.theme.props.arcs.active = [];
    for (const c of w.characters) if (c.brain.task?.hide) { c.brain.endTask?.(); c.hidden = false; c.root.visible = true; c.brain.state = 'idle'; }
    const tracked = new Map();
    for (let i = 0; i < 80; i++) {
      up(0.05);
      for (const c of w.characters) {
        if (!c.hat || c.hidden || c.hatLost || tracked.has(c.name)) continue;
        if ((c._hatFitT ?? 0) >= 2.5) {
          c.root.updateMatrixWorld(true);
          const d = +c.hat.getWorldPosition(new THREE.Vector3()).distanceTo(c.bones.head.getWorldPosition(new THREE.Vector3())).toFixed(3);
          tracked.set(c.name, { name: c.name, fitT: +(c._hatFitT ?? 0).toFixed(2), dist: d });
        }
      }
    }
    w.render();
    for (const c of w.characters) {
      if (!c.hat || tracked.has(c.name)) continue;
      c.root.updateMatrixWorld(true);
      const d = +c.hat.getWorldPosition(new THREE.Vector3()).distanceTo(c.bones.head.getWorldPosition(new THREE.Vector3())).toFixed(3);
      tracked.set(c.name, { name: c.name, fitT: +(c._hatFitT ?? 0).toFixed(2), dist: d });
    }
    const all = [...tracked.values()];
    const detached = all.filter((h) => h.dist > 0.6);
    const maxDist = all.length ? Math.max(...all.map((h) => h.dist)) : 0;
    return { postLevel: w.post?.level ?? null, theme: w.themeId, measuredHats: all.length, detachedCount: detached.length, maxDist: +maxDist.toFixed(3), detached };
  });
  await ctx.close();
}
console.log('hatsPreRender', JSON.stringify(hatsPreRender));
assert.equal(hatsPreRender.postLevel, 2);
assert.equal(hatsPreRender.measuredHats, 18, `expected all 18 hats measured in pre-render step, got ${hatsPreRender.measuredHats}`);
assert.equal(hatsPreRender.detachedCount, 0, 'detached hats after pre-render stepping: ' + JSON.stringify(hatsPreRender.detached));

// ---- 1c. Night-boot-to-dawn sleeper wake-up hat fit (default post=2, tracked per tick so post-wake indoor errands cannot flake)
let hatsDawn;
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage(); attachErrorWatch(p, 'hats-dawn');
  await p.addInitScript(() => {
    const RD = Date;
    window.__now = new RD(2026, 11, 2, 2, 0, 0).getTime(); // 02:00 AM night boot
    class FakeDate extends RD { constructor(...a) { if (a.length) super(...a); else super(window.__now); } static now() { return window.__now; } }
    window.Date = FakeDate;
  });
  await p.goto(`${BASE}?theme=victorian&sensors=0&live=0`, { waitUntil: 'load', timeout: 60000 });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
  await p.waitForTimeout(3500);
  hatsDawn = await p.evaluate(() => {
    const w = window.__mw.world, THREE = window.__mw.THREE;
    const up = w.update.bind(w); w.update = () => {};
    w.director.nextEventIn = 1e9;
    if (w.theme.props?.arcs) w.theme.props.arcs.active = []; // prevent Day-1 soup convalesce from re-hiding Bram in <2.5 s on the porch
    const sleepers = w.characters
      .filter((c) => c.hidden && c.brain.task?.sleep)
      .map((c) => ({ name: c.name, fitBefore: +(c._hatFitT ?? 0).toFixed(2), woke: false, fitted: false, fitAfter: 0, dist: null }));
    w.setTimeMode('day');
    for (let i = 0; i < 800; i++) {
      up(0.05);
      let remaining = 0;
      for (const s of sleepers) {
        if (s.fitted) continue;
        remaining++;
        const c = w.characters.find((x) => x.name === s.name);
        if (!c.hidden) {
          s.woke = true;
          if ((c._hatFitT ?? 0) >= 2.5) {
            c.root.updateMatrixWorld(true);
            s.dist = c.hat ? +c.hat.getWorldPosition(new THREE.Vector3()).distanceTo(c.bones.head.getWorldPosition(new THREE.Vector3())).toFixed(3) : 0;
            s.fitAfter = +(c._hatFitT ?? 0).toFixed(2);
            s.fitted = true;
            remaining--;
          }
        }
      }
      if (remaining === 0) break;
    }
    w.render();
    const fitWhileHidden = sleepers.filter((s) => s.fitBefore > 0);
    const neverWoke = sleepers.filter((s) => !s.woke);
    const neverFitted = sleepers.filter((s) => !s.fitted);
    const detached = sleepers.filter((s) => s.fitted && s.dist > 0.6);
    return {
      postLevel: w.post?.level ?? null,
      sleeperCount: sleepers.length,
      fitWhileHidden: fitWhileHidden.length,
      neverWoke: neverWoke.length,
      neverFitted: neverFitted.length,
      detachedCount: detached.length,
      detached,
      woke: sleepers,
    };
  });
  await ctx.close();
}
console.log('hatsDawn', JSON.stringify(hatsDawn));
assert.equal(hatsDawn.postLevel, 2);
assert.ok(hatsDawn.sleeperCount >= 4 && hatsDawn.sleeperCount <= 6, `expected 4..6 night sleepers, got ${hatsDawn.sleeperCount}`);
assert.equal(hatsDawn.fitWhileHidden, 0, 'sleepers must not advance _hatFitT while hidden indoors: ' + JSON.stringify(hatsDawn.woke));
assert.equal(hatsDawn.neverWoke, 0, 'all night sleepers should wake at dawn: ' + JSON.stringify(hatsDawn.woke));
assert.equal(hatsDawn.neverFitted, 0, 'all woken sleepers should complete hat fitting: ' + JSON.stringify(hatsDawn.woke));
assert.equal(hatsDawn.detachedCount, 0, 'detached hats after dawn wake-up: ' + JSON.stringify(hatsDawn.detached));

// ---- 2. 15-minute unforced soak (Friday 15:40, 10 m day + 5 m night, 0.5 s sampling, default post=2) + 3. bench geometry & snowball dodge
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
const p = await ctx.newPage(); attachErrorWatch(p, 'soak');
await p.addInitScript(() => {
  const RD = Date;
  window.__now = new RD(2026, 11, 4, 15, 40, 0).getTime(); // Friday 15:40 so sledRun ritual runs organically
  class FakeDate extends RD { constructor(...a) { if (a.length) super(...a); else super(window.__now); } static now() { return window.__now; } }
  window.Date = FakeDate;
});
await p.goto(`${BASE}?theme=victorian&sensors=0&live=0`, { waitUntil: 'load', timeout: 60000 });
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });

const soak = await p.evaluate(() => {
  const w = window.__mw.world;
  const up = w.update.bind(w); w.update = () => {}; w.render = () => {};
  w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.15 });
  w.resetTelemetry();

  const clipByTask = {}, clipByPose = {};
  // Scheduled clamped clips still contribute their pose while paused; stopped clips do not.
  const runW = (c) => { let s = 0; for (const a of c.actions.values()) if (a.isScheduled()) s += a.getEffectiveWeight(); return s; };
  let totalSamples = 0, bindFrames = 0;
  let sledGlideSamples = 0, sledGlideWalkA = 0, sledGlideSeated = 0;
  let skateSamples = 0, skateWalkA = 0, skateLoopClip = 0;

  const step = (sec) => {
    const N = Math.round(sec / 0.05);
    for (let i = 0; i < N; i++) {
      up(0.05);
      if (i % 10 !== 0) continue; // 0.5 s sampling
      for (const c of w.characters) {
        if (c.hidden) continue;
        totalSamples++;
        if (runW(c) < 0.9) bindFrames++;
        const br = c.brain, id = br.task?.id || br.state, clip = c.cur || 'NONE';
        const k = `${id}::${br.state}`;
        (clipByTask[k] ||= {})[clip] = ((clipByTask[k] || {})[clip] || 0) + 1;
        (clipByPose[c.pose || 'NONE'] ||= {})[clip] = ((clipByPose[c.pose || 'NONE'] || {})[clip] || 0) + 1;
        if (id === 'sledRun' && br.state === 'perform' && br.st?.gdur) {
          sledGlideSamples++;
          if (clip === 'Walking_A') sledGlideWalkA++;
          if (clip === 'Sit_Floor_Idle' || clip === 'Sit_Chair_Idle') sledGlideSeated++;
        }
        if (id === 'skate' && br.state === 'travel') {
          skateSamples++;
          if (clip === 'Walking_A') skateWalkA++;
          if (clip === 'Walking_C') skateLoopClip++;
        }
      }
    }
  };
  step(600); // 10 min day
  w.setTimeMode('night');
  step(300); // 5 min night

  const tel = window.__mw.telemetry();
  return {
    postLevel: w.post?.level ?? null,
    totalSamples, bindFrames,
    sledRunCount: tel.starts.sledRun || 0,
    sledGlideSamples, sledGlideWalkA, sledGlideSeated,
    skateSamples, skateWalkA, skateLoopClip,
    clipByTask, clipByPose,
    telemetry: {
      totalStarts: tel.totalStarts,
      totalAborts: tel.totalAborts,
      startsByAnchor: tel.startsByAnchor,
      abortsByAnchor: tel.abortsByAnchor,
      abortsByReason: tel.abortsByReason,
      abortsByTask: tel.abortsByTask,
      fireStandStuck: tel.abortEvents.filter((e) => e.anchor === 'fireStand' && (e.reason === 'stuck' || e.reason === 'travelTimeout')).length,
    },
  };
});

// Check bench sit hip height and leg placement (feet below knees & below bench top)
const benchFit = await p.evaluate(() => {
  const w = window.__mw.world, THREE = window.__mw.THREE, th = w.theme;
  w.setTimeMode('day'); w.director.nextEventIn = 1e9;
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.state = 'idle'; c.brain.timer = 1e9; c.brain.frozen = true; c.hidden = true; c.root.visible = false; }
  const checks = [
    ['Mara', 'fireSeat', 0, 'cocoa'],
    ['Kai', 'fireSeat', 2, 'read'],
    ['Pip', 'parkBench', 0, 'sit'],
  ];
  const rows = checks.map(([name, spotKind, idx, pose]) => {
    const c = w.characters.find((x) => x.name === name), s = th.spots[spotKind][idx];
    c.hidden = false; c.root.visible = true; c.brain.hiddenKind = null;
    c.brain.state = 'perform'; c.brain.wps = [s]; c.brain.wpi = 0; c.brain.timer = 1e9;
    c.root.position.set(s.x, s.y, s.z); c.root.rotation.y = s.yaw; c.pose = pose;
    for (let i = 0; i < 40; i++) c.update(0.05);
    c.root.updateMatrixWorld(true);
    const wy = (bn) => { const b = c.model.getObjectByName(bn); return b ? +b.getWorldPosition(new THREE.Vector3()).y.toFixed(3) : null; };
    return { name, pose, cur: c.cur, seatY: +s.y.toFixed(3), hipY: wy('hips'), kneeY: wy('lowerlegl'), footY: wy('footl') };
  });
  return rows;
});

// Check snowball dodge max single-tick displacement over 3 daytime fights
const dodge = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme;
  const realUp = Object.getPrototypeOf(w).update.bind(w);
  w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.15 });
  w.director.nextEventIn = 1e9;
  const shedSt = th.props.setpieces?.state; if (shedSt) shedSt.nextBlow = w.t + 1e6;
  let dodgesStarted = 0, dodgeTicks = 0, maxDodgeStep = 0;
  for (let trial = 0; trial < 3; trial++) {
    w._later = [];
    for (const c of w.characters) { c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.forceNext = null; c.brain.revenge = null; if (c.skatesOn) c.setSkates(false); c.brain.state = 'idle'; c.brain.timer = 1e9; c.hidden = false; c.root.visible = true; c.brain.hiddenKind = null; c.holdItem(null); c.brain.frozen = true; }
    const kids = w.characters.filter((c) => c.kid).slice(0, 2), [A, B] = kids;
    A.brain.frozen = false; B.brain.frozen = false;
    A.root.position.set(-3, w.groundY(-3, 4), 4); B.root.position.set(3, w.groundY(3, 5), 5);
    A.brain.forceTarget = B; A.brain.begin(th.tasks.find((t) => t.id === 'snowball')); A.brain.forceTarget = null;
    let prevX = B.x, prevZ = B.z, wasDodge = false;
    for (let i = 0; i < 40 * 20; i++) {
      realUp(0.05);
      const inDodge = (B.brain.st?.dodgeT || 0) > 0;
      const step = Math.hypot(B.x - prevX, B.z - prevZ);
      if (inDodge) { dodgeTicks++; if (step > maxDodgeStep) maxDodgeStep = step; }
      else if (wasDodge && B.brain.state === 'perform') { if (step > maxDodgeStep) maxDodgeStep = step; }
      if (inDodge && !wasDodge) dodgesStarted++;
      wasDodge = inDodge; prevX = B.x; prevZ = B.z;
      if (!A.brain.task && i > 40) break;
    }
  }
  return { dodgesStarted, dodgeTicks, maxDodgeStep: +maxDodgeStep.toFixed(4), maxDodgeSpeed: +(maxDodgeStep / 0.05).toFixed(2) };
});

await ctx.close();
await b.close();

// Summarize and assert soak metrics
const sumObj = (o) => Object.values(o || {}).reduce((a, b) => a + b, 0);
const countClip = (keys, clip) => keys.reduce((s, k) => s + ((soak.clipByTask[k] || {})[clip] || 0), 0);

const BENCH_KEYS = ['cocoa::perform', 'parkRead::perform', 'evening-read::perform', 'parkSit::perform', 'benchTalk::perform', 'skateGear::perform', 'skateOff::perform'];
const NO_SWORD_KEYS = [...BENCH_KEYS, 'ice-fishing::perform', 'roast::perform', 'warm::perform', 'bird-feeding::perform'];

const swordOnForbidden = countClip(NO_SWORD_KEYS, '2H_Melee_Idle');
const floorSitOnBench = countClip(BENCH_KEYS, 'Sit_Floor_Idle');
const walkOnBench = countClip(BENCH_KEYS, 'Walking_A');
const benchTotal = BENCH_KEYS.reduce((s, k) => s + sumObj(soak.clipByTask[k]), 0);
const benchChair = countClip(BENCH_KEYS, 'Sit_Chair_Idle');

const talkHist = soak.clipByPose.talk || {};
const talkTotal = sumObj(talkHist);
const talkIdle = talkHist.Idle || 0;
const talkIdleRatio = talkTotal ? +(talkIdle / talkTotal).toFixed(3) : 1;

const chatTotal = sumObj(soak.clipByTask['chat::perform']) + sumObj(soak.clipByTask['chatPartner::perform']);
const chatIdle = ((soak.clipByTask['chat::perform'] || {}).Idle || 0) + ((soak.clipByTask['chatPartner::perform'] || {}).Idle || 0);
const chatActiveRatio = chatTotal ? +((chatTotal - chatIdle) / chatTotal).toFixed(3) : 0;

const fireStandStarts = soak.telemetry.startsByAnchor.fireStand || 0;
const fireStandAborts = soak.telemetry.abortsByAnchor.fireStand || 0;
const fireStandAbortRate = fireStandStarts ? +(fireStandAborts / fireStandStarts).toFixed(3) : 0;
const totalAbortRate = soak.telemetry.totalStarts ? +(soak.telemetry.totalAborts / soak.telemetry.totalStarts).toFixed(3) : 0;

console.log('soakSummary', JSON.stringify({
  postLevel: soak.postLevel, totalSamples: soak.totalSamples, bindFrames: soak.bindFrames,
  benchTotal, benchChair, swordOnForbidden, floorSitOnBench, walkOnBench,
  iceFish: soak.clipByTask['ice-fishing::perform'] || {},
  roast: soak.clipByTask['roast::perform'] || {},
  warm: soak.clipByTask['warm::perform'] || {},
  sledRunCount: soak.sledRunCount, sledGlideSamples: soak.sledGlideSamples, sledGlideWalkA: soak.sledGlideWalkA, sledGlideSeated: soak.sledGlideSeated,
  skateSamples: soak.skateSamples, skateWalkA: soak.skateWalkA, skateLoopClip: soak.skateLoopClip,
  talkHist, talkIdleRatio, chatTotal, chatActiveRatio,
  fireStandStarts, fireStandAborts, fireStandAbortRate, fireStandStuck: soak.telemetry.fireStandStuck,
  totalStarts: soak.telemetry.totalStarts, totalAborts: soak.telemetry.totalAborts, totalAbortRate,
  abortsByReason: soak.telemetry.abortsByReason,
}));
console.log('benchFit', JSON.stringify(benchFit));
console.log('dodge', JSON.stringify(dodge));

assert.equal(soak.postLevel, 2, 'soak must run at default post=2');
assert.ok(benchTotal >= 100, `expected >= 100 bench-perform samples in 15-min soak, got ${benchTotal}`);
assert.equal(swordOnForbidden, 0, `2H_Melee_Idle must never play on benches/ice-fishing/reading/roast/warm/bird-feeding (saw ${swordOnForbidden})`);
assert.equal(floorSitOnBench, 0, `Sit_Floor_Idle must never play on benches (saw ${floorSitOnBench})`);
assert.equal(walkOnBench, 0, `Walking_A must never play while seated on benches (saw ${walkOnBench})`);
assert.equal(benchChair, benchTotal, `all bench perform samples should play Sit_Chair_Idle (${benchChair}/${benchTotal})`);

assert.ok(soak.sledRunCount >= 1 && soak.sledGlideSamples >= 10, `sledRun must run organically in Friday soak (runs=${soak.sledRunCount}, glideSamples=${soak.sledGlideSamples})`);
assert.equal(soak.sledGlideWalkA, 0, `sledRun glide must have 0 Walking_A samples (saw ${soak.sledGlideWalkA}/${soak.sledGlideSamples})`);
assert.equal(soak.sledGlideSeated, soak.sledGlideSamples, `sledRun glide must stay seated (${soak.sledGlideSeated}/${soak.sledGlideSamples})`);

assert.ok(soak.skateSamples >= 15, `expected >= 15 skate travel samples in 15-min soak, got ${soak.skateSamples}`);
assert.equal(soak.skateWalkA, 0, `skate travel must have 0 Walking_A samples (saw ${soak.skateWalkA}/${soak.skateSamples})`);
assert.equal(soak.skateLoopClip, soak.skateSamples, `skate travel must play LOOP.skate Walking_C (${soak.skateLoopClip}/${soak.skateSamples})`);

assert.ok(talkTotal >= 30, `expected >= 30 talk pose samples in 15-min soak, got ${talkTotal}`);
assert.ok(talkIdleRatio < 0.5, `talk pose base clip must not stay idle (idle ratio ${talkIdleRatio}, hist=${JSON.stringify(talkHist)})`);
assert.ok((talkHist.Interact || 0) > 0 && (talkHist.Use_Item || 0) > 0, 'talk pose must show gesture clip variety (Interact + Use_Item): ' + JSON.stringify(talkHist));
assert.ok(chatActiveRatio >= 0.35, `chat should use active gesture clips (active ratio ${chatActiveRatio})`);

assert.ok(soak.bindFrames <= soak.totalSamples * 0.002, `too many bind-pose frames (${soak.bindFrames}/${soak.totalSamples})`);

for (const row of benchFit) {
  assert.equal(row.cur, 'Sit_Chair_Idle', `${row.name} on bench must play Sit_Chair_Idle (got ${row.cur})`);
  assert.ok(Math.abs(row.hipY - row.seatY) < 0.08, `${row.name} hips (${row.hipY}) do not fit bench seat (${row.seatY})`);
  assert.ok(row.footY < row.kneeY && row.footY < row.seatY, `${row.name} legs must hang below knees/seat (foot=${row.footY}, knee=${row.kneeY}, seat=${row.seatY})`);
}

assert.ok(fireStandStarts >= 10, `expected >= 10 fireStand starts in 15-min soak, got ${fireStandStarts}`);
assert.ok(fireStandAbortRate <= 0.20, `fireStand abort rate too high (${fireStandAborts}/${fireStandStarts} = ${fireStandAbortRate})`);
assert.ok(soak.telemetry.fireStandStuck <= 2, `fireStand stuck aborts too high (${soak.telemetry.fireStandStuck})`);
assert.ok(totalAbortRate <= 0.15, `overall task abort rate too high (${soak.telemetry.totalAborts}/${soak.telemetry.totalStarts} = ${totalAbortRate})`);

assert.ok(dodge.dodgesStarted >= 3, `expected >= 3 snowball dodges across 3 fights, got ${dodge.dodgesStarted}`);
assert.ok(dodge.maxDodgeStep >= 0.02 && dodge.maxDodgeStep <= 0.12, `snowball dodge single-tick step out of smooth bounds (${dodge.maxDodgeStep} m, speed ${dodge.maxDodgeSpeed} m/s)`);

assert.equal(allErrors.length, 0, 'console/page errors: ' + allErrors.slice(0, 5).join(' | '));
console.log('ANIMATION_AUDIT_PASS');
