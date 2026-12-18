// Curiosity n5 QA: short per-villager curiosity cooldown for repeat events.
//   node qa/curiosity_n5.mjs     (MW_URL optional; defaults to http://127.0.0.1:5499/)
//
// Verifies:
//   - an immediate repeat kickabout does not draw back the previous spectators (no repetitive flocking);
//   - the cooldown only filters spectator recruitment, so a cooling villager can still start and finish
//     an ordinary errand normally (no blocked errands / frozen tasks);
//   - once the short cooldown elapses, the same villager is eligible again (tested recovery);
//   - both kickabouts finish cleanly with no engine errors, conservation violations or leaked claims.
import assert from 'node:assert/strict';

const BASE = (process.env.MW_URL || 'http://127.0.0.1:5499/').replace(/\/?$/, '/');
const URL = BASE + (BASE.includes('?') ? '&' : '?') + 'theme=victorian&sensors=0&live=0&post=0';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const SEED = Number(process.env.SEED || 17);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });

async function fresh() {
  const p = await b.newPage({ viewport: { width: 900, height: 506 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(m.text().slice(0, 240)); });
  await p.addInitScript((seed) => {
    let s = seed >>> 0;
    Math.random = () => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296);
  }, SEED);
  await p.goto(URL, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length >= 12 && window.__mw?.happenings, null, { timeout: 120000 });
  await p.evaluate(() => {
    const w = window.__mw.world;
    w.setTimeMode('day');
    w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 });
    for (let i = 0; i < 400; i++) w.update(0.05);
    const ordinary = w.theme.tasks.filter((t) => ['buildTown', 'buildProject', 'repairHouse', 'marketRun', 'postRound', 'woodRun'].includes(t.id));
    for (const t of ordinary) t.weight = () => 0;
    window.__mw.happenings.setMode('off');
    for (let i = 0; i < 100; i++) w.update(0.05);
    for (const c of w.characters) if (c.hidden) c.brain.exitHome();
    for (let i = 0; i < 120; i++) w.update(0.05);
    const H = window.__mw.happenings;
    const pending = () => w.characters.filter((c) => ordinary.some((t) => t.id === c.brain.task?.id));
    let ticks = 0;
    while (H.runs.length || pending().length) {
      if (ticks++ > 24000) throw new Error('fixture drain stalled');
      w.update(0.05);
    }
    H.errors.length = 0; H.history.length = 0;
  });
  p.errs = errs;
  return p;
}

const report = {};
const p = await fresh();
try {
  const out = await p.evaluate(async () => {
    const mw = window.__mw, w = mw.world, H = mw.happenings;
    const mod = await import('/src/curiosity.js');
    // Capture watchers by observing the watch pose during each run.
    const runKick = (roll) => {
      const orig = Math.random; let first = true;
      Math.random = () => { if (first) { first = false; return roll; } return orig(); };
      const t0 = w.t;
      const r = H.force('kickabout');
      Math.random = orig;
      if (!r) return { started: false, errors: [...H.errors] };
      const run = H.runs.find((x) => x.id === r.id);
      const cast = [...run.actors];
      const sawWatch = new Set();
      for (let step = 0; step < 9000 && H.runs.some((x) => x.id === r.id); step++) {
        w.update(0.05);
        for (const c of cast) if (c.pose === 'watch') sawWatch.add(c.name);
      }
      const hist = H.history.filter((x) => x.id === 'kickabout').pop() || null;
      const watchers = [...sawWatch];
      const leaked = [...cast].filter((c) => {
        const q = w.characters.find((x) => x.name === c.name);
        return q.brain.frozen || q.brain.scripted || q.brain.task?.hap || q.item || q.pose !== 'idle';
      }).map((c) => c.name);
      return {
        started: true, cast: cast.map((c) => c.name), watchers, dur: hist?.dur,
        hist: hist && { reason: hist.reason, ok: hist.ok, violations: hist.conservation.violations },
        leaked, errors: [...H.errors], sim: +(w.t - t0).toFixed(2),
      };
    };

    const first = runKick(0.95);
    if (!first.started) return { first };
    const second = runKick(0.95);
    if (!second.started) return { first, second };
    const overlap = second.watchers.filter((n) => first.watchers.includes(n));
    const endSecond = w.t;

    // Find a previously-cooling watcher that is visible and idle for the recovery probe.
    const target = second.watchers.map((n) => w.characters.find((c) => c.name === n))
      .find((c) => c && !c.hidden && !c.kid) || second.watchers.map((n) => w.characters.find((c) => c.name === n)).find((c) => c && !c.hidden);
    if (!target) return { first, second, overlap, missingTarget: true };

    const Hfake = {
      world: w, geo: H.geo, rnd: (a, b) => a + (b - a) * Math.random(),
      actors(n, o) {
        const names = o?.only || [];
        if (!names.includes(target.name)) return [];
        return [target];
      },
    };
    // Pick a clear street midpoint far enough from the target that its approach/spot stay outside the pitch.
    const s = H.geo.street;
    let mid = null, spots = null;
    for (let x = s.x0 + 0.9; x < s.x1 - 0.9; x += 0.8) {
      for (let z = s.z0 + 0.9; z < s.z1 - 0.9; z += 0.8) {
        const q = { x, z };
        if (!w.free(q) || Math.hypot(q.x - target.x, q.z - target.z) < 14.5) continue;
        const sp = mod.spectatorSpots(Hfake, { mid: q, minRadius: 5.5, maxCount: 1 });
        if (sp.length) { mid = q; spots = sp; break; }
      }
      if (mid) break;
    }
    if (!mid) return { first, second, overlap, target: target.name, noMid: true };
    const before = {
      left: mod.curiosityCooldownLeft(Hfake, target),
      recruited: mod.recruitSpectators(Hfake, { mid, want: 1 }).actors.map((c) => c.name),
    };
    // Advance past the short cooldown while frozen so no actor wanders off/home during the probe.
    const until = target.brain.curiosityUntil;
    const frozenBefore = w.characters.map((c) => c.brain.frozen);
    for (const c of w.characters) c.brain.frozen = true;
    let guard = 0;
    while (w.t < until + 0.1 && guard++ < 4000) w.update(0.05);
    w.characters.forEach((c, i) => { c.brain.frozen = frozenBefore[i]; });
    const after = {
      left: mod.curiosityCooldownLeft(Hfake, target),
      recruited: mod.recruitSpectators(Hfake, { mid, want: 1 }).actors.map((c) => c.name),
      t: w.t, until,
    };
    const endRecovery = w.t;

    // No blocked errands: the target (cooling again from the recovery recruitment) starts and completes
    // a real ordinary errand on the normal brain/scheduler path.
    target.brain.forceNext = 'callOnNeighbour';
    target.brain.timer = 0.05;
    let sawStart = false, startAt = null, doneAt = null, coolingAtStart = 0;
    for (let i = 0; i < 4000; i++) {
      w.update(0.05);
      if (!sawStart && target.brain.task?.id === 'callOnNeighbour') {
        sawStart = true; startAt = w.t;
        coolingAtStart = mod.curiosityCooldownLeft(Hfake, target);
      } else if (sawStart && target.brain.task?.id !== 'callOnNeighbour') {
        doneAt = w.t; break;
      }
    }
    return {
      first, second, overlap, target: target.name, mid: { x: +mid.x.toFixed(2), z: +mid.z.toFixed(2) },
      before, after, endSecond: +endSecond.toFixed(2), endRecovery: +endRecovery.toFixed(2),
      errand: {
        sawStart, coolingAtStart: +coolingAtStart.toFixed(2),
        elapsed: doneAt != null ? +(doneAt - startAt).toFixed(2) : null,
        task: target.brain.task?.id || null, frozen: target.brain.frozen, scripted: target.brain.scripted,
      },
      errors: [...H.errors],
    };
  });

  assert.deepEqual(p.errs, [], 'page errors: ' + p.errs.join(' | '));
  assert.ok(out.first?.started, 'first kickabout did not start: ' + JSON.stringify(out.first?.errors));
  assert.equal(out.first.hist?.reason, 'done', 'first kickabout did not finish done: ' + JSON.stringify(out.first.hist));
  assert.equal(out.first.hist?.ok, true);
  assert.deepEqual(out.first.hist?.violations, []);
  assert.deepEqual(out.first.leaked, [], 'first kickabout leaked actors: ' + out.first.leaked?.join(','));
  assert.ok(out.first.watchers.length >= 1, 'first kickabout drew no spectators');

  assert.ok(out.second?.started, 'second kickabout did not start: ' + JSON.stringify(out.second?.errors));
  assert.equal(out.second.hist?.reason, 'done', 'second kickabout did not finish done: ' + JSON.stringify(out.second.hist));
  assert.equal(out.second.hist?.ok, true);
  assert.deepEqual(out.second.hist?.violations, []);
  assert.deepEqual(out.second.leaked, [], 'second kickabout leaked actors: ' + out.second.leaked?.join(','));
  assert.ok(out.second.watchers.length >= 1, 'second kickabout drew no spectators');
  assert.deepEqual(out.overlap, [], 'repeat event recruited a cooling spectator again: ' + out.overlap.join(','));
  assert.ok(out.target, 'no visible spectator target for recovery/errand checks');
  assert.ok(out.before, 'missing pre-cooldown probe');
  assert.ok(out.before.left > 0, 'target was not cooling immediately after repeat event: ' + out.before.left);
  assert.deepEqual(out.before.recruited, [], 'cooling target was recruitable before cooldown expired');
  assert.ok(out.after, 'missing post-cooldown probe');
  assert.equal(out.after.left, 0, 'cooldown did not expire naturally: ' + JSON.stringify(out.after));
  assert.ok(out.after.recruited.includes(out.target), 'recovered target was not eligible again: ' + JSON.stringify(out.after));
  assert.ok(out.errand?.sawStart, 'cooling villager could not start an ordinary errand: ' + JSON.stringify(out.errand));
  assert.ok(out.errand.coolingAtStart > 0, 'errand was not exercised during the curiosity cooldown: ' + JSON.stringify(out.errand));
  assert.ok(out.errand.elapsed != null, 'errand did not finish: ' + JSON.stringify(out.errand));
  assert.equal(out.errand.frozen, false, 'errand left the villager frozen');
  assert.equal(out.errand.scripted, null, 'errand left the villager scripted');
  assert.deepEqual(out.errors, [], 'engine errors: ' + out.errors.join(' | '));

  report.first = { watchers: out.first.watchers, dur: out.first.dur };
  report.second = { watchers: out.second.watchers, dur: out.second.dur };
  report.overlap = out.overlap;
  report.cooldown = { before: out.before.left, after: out.after.left, target: out.target };
  report.errand = out.errand;
  console.log('curiosity_n5', JSON.stringify(report));
  console.log('CURIOSITY_N5_PASS');
} finally {
  await p.close();
  await b.close();
}
process.exit(0);
