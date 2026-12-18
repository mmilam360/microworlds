// Curiosity QA: small, variable spectator interest for kickabout (Playwright, local MW_URL).
//   node qa/curiosity4.mjs        (MW_URL optional; defaults to http://127.0.0.1:5497/)
//
// Checks, with seeded RNG and the first scenario roll forced to 0 / 1 / 2 requested watchers:
//   - 0 interest leaves only the kids; 1-2 interest adds at most two real free bystanders (never a frozen
//     busy actor, never a mass order), they walk with normal pathfinding (no teleport) and finish released;
//   - spectators stand and walk outside the pitch (pitch ring radius 2.1 + missed-pass range), never
//     entering the pitch; each stays on free street ground;
//   - settled spectators hold the watch pose and track the moving ball with their gaze (lookYaw), not a
//     fixed stare;
//   - the kickabout still finishes cleanly with no engine errors or conservation violations.
import assert from 'node:assert/strict';

const BASE = (process.env.MW_URL || 'http://127.0.0.1:5497/').replace(/\/?$/, '/');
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

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

async function runCase(roll) {
  const p = await fresh();
  try {
    const out = await p.evaluate((forcedRoll) => {
      const mw = window.__mw, w = mw.world, H = mw.happenings;
      const visible = w.characters.filter((c) => !c.hidden && c.brain);
      const busy = visible.find((c) => c.name !== 'Vera') || visible[0];
      busy.brain.frozen = true; busy.brain.scripted = 'qaBusy'; busy.brain.timer = 1e9;
      const orig = Math.random; let first = true;
      Math.random = () => { if (first) { first = false; return forcedRoll; } return orig(); };
      const t0 = w.t;
      const r = H.force('kickabout');
      Math.random = orig;
      if (!r) return { started: false, errors: [...H.errors] };
      const run = H.runs.find((x) => x.id === r.id);
      if (!run) return { started: true, missingRun: true };
      const cast = [...run.actors];
      const names = cast.map((c) => c.name);
      const hist = new Map(cast.map((c) => [c.name, []]));
      let mid = null, ballPos = null, maxStep = 0;
      const last = new Map(cast.map((c) => [c.name, { x: c.x, z: c.z }]));
      for (let step = 0; step < 9000 && H.runs.some((x) => x.id === r.id); step++) {
        w.update(0.05);
        const t = +(w.t - t0).toFixed(2);
        const ball = run.props.find((q) => q.userData?.ball);
        if (ball) ballPos = { x: ball.position.x, z: ball.position.z };
        if (!mid && ball) {
          // The ball sits at the pitch centre until the first kick flight starts.
          const kicker = cast.find((c) => c.pose === 'kick');
          if (kicker) mid = { x: ball.position.x, z: ball.position.z };
        }
        for (const c of cast) {
          const lp = last.get(c.name), d = Math.hypot(c.x - lp.x, c.z - lp.z);
          maxStep = Math.max(maxStep, d);
          hist.get(c.name).push({
            t, x: +c.x.toFixed(3), z: +c.z.toFixed(3), pose: c.pose,
            lookYaw: c.lookYaw == null ? null : +c.lookYaw.toFixed(4),
            bx: ballPos ? +ballPos.x.toFixed(3) : null, bz: ballPos ? +ballPos.z.toFixed(3) : null,
            state: c.brain?.state,
          });
          last.set(c.name, { x: c.x, z: c.z });
        }
      }
      const h = H.history.filter((x) => x.id === 'kickabout').pop() || null;
      const released = names.filter((n) => {
        const c = w.characters.find((q) => q.name === n);
        return c.brain.frozen || c.brain.scripted || c.brain.task?.hap;
      });
      const watchers = [];
      for (const c of cast) {
        if (c.name === busy.name) continue;
        const hs = hist.get(c.name);
        if (hs.some((s) => s.pose === 'watch')) watchers.push(c.name);
      }
      const leftovers = watchers.filter((n) => {
        const c = w.characters.find((q) => q.name === n);
        return c.item || c.pose !== 'idle' || c.lookYaw != null;
      });
      return {
        started: true, names, castCount: cast.length, watchers,
        mid, maxStep, busyname: busy.name,
        busyInCast: names.includes(busy.name),
        busyAfter: { frozen: busy.brain.frozen, scripted: busy.brain.scripted },
        hist: Object.fromEntries(hist),
        released, leftovers,
        histEnd: h && { reason: h.reason, ok: h.ok, dur: h.dur, violations: h.conservation.violations },
        errors: [...H.errors], sim: +(w.t - t0).toFixed(1),
      };
    }, roll);
    out.pageErrors = [...p.errs];
    return out;
  } finally {
    await p.close();
  }
}

const report = {};
for (const [label, roll, wantMin, wantMax] of [['none', 0.01, 0, 0], ['one', 0.55, 1, 1], ['two', 0.95, 1, 2]]) {
  const r = await runCase(roll);
  assert.equal(r.pageErrors?.length || 0, 0, `${label}: page errors: ${(r.pageErrors || []).join(' | ')}`);
  assert.ok(r.started, `${label}: kickabout did not start: ${JSON.stringify(r.errors)}`);
  assert.ok(!r.missingRun, `${label}: run missing after force`);
  assert.equal(r.errors.length, 0, `${label}: engine errors: ${r.errors.join(' | ')}`);
  assert.equal(r.histEnd?.reason, 'done', `${label}: kickabout did not finish done: ${JSON.stringify(r.histEnd)}`);
  assert.equal(r.histEnd?.ok, true, `${label}: kickabout not ok`);
  assert.deepEqual(r.histEnd?.violations, [], `${label}: conservation violations`);
  assert.ok(r.castCount <= 5, `${label}: kickabout recruited a mass cast (${r.castCount})`);
  assert.ok(!r.busyInCast, `${label}: frozen busy actor was recruited`);
  assert.deepEqual(r.busyAfter, { frozen: true, scripted: 'qaBusy' }, `${label}: scenario modified the busy actor`);
  assert.deepEqual(r.released, [], `${label}: actors left claimed: ${r.released.join(',')}`);
  assert.deepEqual(r.leftovers, [], `${label}: spectators left holding/watching: ${r.leftovers.join(',')}`);
  assert.ok(r.maxStep < 0.4, `${label}: someone teleported (max step ${r.maxStep.toFixed(3)})`);
  assert.ok(r.watchers.length >= wantMin && r.watchers.length <= wantMax,
    `${label}: expected ${wantMin}..${wantMax} spectators, got ${r.watchers.length} (${r.watchers.join(',')})`);

  if (r.watchers.length) {
    assert.ok(r.mid, `${label}: could not locate pitch centre from staged ball`);
    const gazeInfo = {};
    for (const name of r.watchers) {
      const hs = r.hist[name];
      let minAll = Infinity, minWatch = Infinity, samples = 0, maxErr = 0, yaws = [];
      for (const s of hs) {
        const dm = Math.hypot(s.x - r.mid.x, s.z - r.mid.z);
        minAll = Math.min(minAll, dm);
        if (s.pose !== 'watch') continue;
        minWatch = Math.min(minWatch, dm);
        if (s.bx == null || s.lookYaw == null) continue;
        const expected = Math.atan2(s.bx - s.x, s.bz - s.z);
        maxErr = Math.max(maxErr, Math.abs(wrap(s.lookYaw - expected)));
        yaws.push(s.lookYaw);
        samples++;
      }
      assert.ok(minWatch >= 5.0, `${label}/${name}: watched from inside the pitch (${minWatch.toFixed(2)}m)`);
      assert.ok(minAll >= 3.2, `${label}/${name}: walked through the pitch (${minAll.toFixed(2)}m)`);
      assert.ok(samples >= 5, `${label}/${name}: too few watch/gaze samples (${samples})`);
      assert.ok(maxErr < 0.35, `${label}/${name}: gaze did not follow the ball (max error ${maxErr.toFixed(3)} rad)`);
      const spread = Math.max(...yaws) - Math.min(...yaws);
      assert.ok(spread > 0.15, `${label}/${name}: gaze stayed fixed instead of following play (spread ${spread.toFixed(3)})`);
      gazeInfo[name] = { minAll: +minAll.toFixed(2), minWatch: +minWatch.toFixed(2), samples, maxErr: +maxErr.toFixed(3), spread: +spread.toFixed(3) };
    }
    r.gaze = gazeInfo;
  }
  report[label] = {
    watchers: r.watchers, cast: r.castCount, dur: r.histEnd.dur,
    mid: r.mid && [+r.mid.x.toFixed(2), +r.mid.z.toFixed(2)],
    maxStep: +r.maxStep.toFixed(3), gaze: r.gaze,
  };
}

await b.close();
console.log('curiosity4', JSON.stringify(report));
console.log('CURIOSITY4_PASS');
process.exit(0);
