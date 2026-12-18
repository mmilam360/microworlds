// Curiosity N7: ordinary solo routines vs a rare collective gathering at the fire.
//   node qa/curiosity_n7.mjs            (MW_URL optional; defaults to http://127.0.0.1:5499/)
//
// fireSongs is forced repeatedly in a quiet town while ordinary solo routines keep running:
//   - it is gated rarer than ordinary evenings: dull evenings weigh less than cozy/festive ones,
//     daytime is ineligible, cooldown is long and dormant weight is small;
//   - the cast stays a modest voluntary circle (3-5) plus at most two curious onlookers recruited
//     through src/curiosity.js (open street spots, free actors only, never a frozen busy actor);
//   - people walk (no teleport), the core circle gathers beside the fire, and onlookers settle in
//     `watch` at a safe distance with their gaze held on the singer, then clean up to idle;
//   - unrelated villagers keep doing their own ordinary routines throughout: no mass order;
//   - every run ends `done`, conserves its props, leaves no engine/page errors and nobody claimed.
import assert from 'node:assert/strict';

const BASE = (process.env.MW_URL || 'http://127.0.0.1:5499/').replace(/\/?$/, '/');
const URL = BASE + (BASE.includes('?') ? '&' : '?') + 'theme=victorian&sensors=0&live=0&post=0';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const ROUNDS = Number(process.env.ROUNDS || 8);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });

let failed = false;

try {
  const p = await b.newPage({ viewport: { width: 900, height: 506 } });
  const pageErrors = [];
  p.on('pageerror', (e) => pageErrors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) pageErrors.push(m.text().slice(0, 240)); });
  await p.goto(URL, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length >= 12 && window.__mw?.happenings, null, { timeout: 120000 });
  await p.evaluate(() => {
    const w = window.__mw.world, H = window.__mw.happenings;
    w.setTimeMode('day');
    w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 });
    for (let i = 0; i < 400; i++) w.update(0.05);
    // Isolate the scheduler and heavy construction errands; ordinary small routines (chat, wander,
    // warm, browse, ...) stay active so the contrast is measured against a living solo street.
    const heavy = w.theme.tasks.filter((t) => ['buildTown', 'buildProject', 'repairHouse', 'marketRun', 'postRound', 'woodRun'].includes(t.id));
    for (const t of heavy) t.weight = () => 0;
    H.setMode('off');
    for (let i = 0; i < 100; i++) w.update(0.05);
    for (const c of w.characters) if (c.hidden) c.brain.exitHome();
    for (let i = 0; i < 120; i++) w.update(0.05);
    const pending = () => w.characters.filter((c) => heavy.some((t) => t.id === c.brain.task?.id));
    let ticks = 0;
    while (H.runs.length || pending().length) {
      if (ticks++ > 24000) throw new Error('fixture drain stalled');
      w.update(0.05);
    }
    H.errors.length = 0; H.history.length = 0;
  });

  const result = await p.evaluate((ROUNDS) => {
    const mw = window.__mw, w = mw.world, H = mw.happenings;
    const fire = w.theme.props.happenings.geo.fire;
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const rootN = () => w.theme.group.children.find((g) => g.name === 'happenings').children.length;
    const distToFire = (c) => Math.hypot(c.x - fire.x, c.z - fire.z);

    // Rarity contrast: dull evenings are much less likely than cozy/festive ones; daytime is closed.
    const def = H.scenarios.get('fireSongs');
    const baseCtx = { night: 0.2, precipI: 0, free: 12, mood: 'busy' };
    const rarity = {
      dull: def.weight(baseCtx), festive: def.weight({ ...baseCtx, mood: 'festive' }), cozy: def.weight({ ...baseCtx, mood: 'cozy' }),
      night: def.weight({ ...baseCtx, night: 0.8 }), rainy: def.weight({ ...baseCtx, precipI: 0.6 }), scarce: def.weight({ ...baseCtx, free: 2 }),
      cooldown: def.cooldown, watch: def.watch, dormant: def.dormant,
    };

    const rounds = [];
    const busy = w.characters.find((c) => !c.hidden && c.brain && !c.brain.frozen);
    busy.brain.frozen = true; busy.brain.scripted = 'qaBusy'; busy.brain.timer = 1e9;
    const busyAfterSetup = { frozen: busy.brain.frozen, scripted: busy.brain.scripted };

    for (let round = 0; round < ROUNDS; round++) {
      H.errors.length = 0;
      const baseRoot = rootN();
      const t0 = w.t;
      const r = H.force('fireSongs');
      if (!r) { rounds.push({ started: false, errors: [...H.errors] }); continue; }
      const run = H.runs.find((x) => x.id === r.id);
      if (!run) { rounds.push({ started: true, missingRun: true, errors: [...H.errors] }); continue; }
      const cast = [...run.actors];
      const names = cast.map((c) => c.name);
      const nameSet = new Set(names);
      const singer = cast[0];
      const hist = new Map(cast.map((c) => [c.name, []]));
      const last = new Map(cast.map((c) => [c.name, { x: c.x, z: c.z }]));
      const watchers = new Set(), watchMin = {}, watchErr = {}, watchSamples = {};
      let maxStep = 0, maxNearFire = 0, soloTicks = 0;
      const soloActors = new Set();
      let songPos = null;
      for (let step = 0; step < 9000 && H.runs.some((x) => x.id === r.id); step++) {
        w.update(0.05);
        const t = +(w.t - t0).toFixed(2);
        if (singer.brain.task?.id === 'hap:fireSongs' && singer.pose !== 'idle' && singer.pose !== 'carry') songPos = { x: singer.x, z: singer.z };
        let near = 0;
        for (const c of cast) {
          const lp = last.get(c.name), d = Math.hypot(c.x - lp.x, c.z - lp.z);
          maxStep = Math.max(maxStep, d);
          last.set(c.name, { x: c.x, z: c.z });
          if (distToFire(c) <= 3.1) near++;
          if (c.pose === 'watch') {
            watchers.add(c.name);
            watchMin[c.name] = Math.min(watchMin[c.name] ?? Infinity, distToFire(c));
            if (songPos && c.lookYaw != null) {
              const expected = Math.atan2(songPos.x - c.x, songPos.z - c.z);
              watchErr[c.name] = Math.max(watchErr[c.name] ?? 0, Math.abs(wrap(c.lookYaw - expected)));
              watchSamples[c.name] = (watchSamples[c.name] || 0) + 1;
            }
          }
          hist.get(c.name).push({ pose: c.pose, lookYaw: c.lookYaw, x: +c.x.toFixed(2), z: +c.z.toFixed(2) });
        }
        maxNearFire = Math.max(maxNearFire, near);
        // Ordinary solo routines continuing somewhere else on the street during this gathering.
        let soloNow = false;
        for (const c of w.characters) {
          if (nameSet.has(c.name) || c === busy || c.hidden || !c.brain || c.brain.frozen || c.brain.scripted) continue;
          const task = c.brain.task;
          if (!task || task.hap) continue;
          if (['idle', 'micro', 'travel', 'perform'].includes(c.brain.state)) {
            soloActors.add(c.name);
            soloNow = true;
          }
        }
        if (soloNow) soloTicks++;
      }
      const histEnd = H.history.filter((h) => h.id === 'fireSongs').pop() || null;
      const leftovers = cast.filter((c) => c.brain.frozen || c.brain.scripted || c.brain.task?.hap || c.item).map((c) => c.name);
      const watchLeft = [...watchers].filter((n) => {
        const c = w.characters.find((q) => q.name === n);
        return c.pose !== 'idle' || c.lookYaw != null;
      });
      const busyNow = { frozen: busy.brain.frozen, scripted: busy.brain.scripted };
      rounds.push({
        started: true, names, castCount: cast.length, watchers: [...watchers], watchMin, watchErr, watchSamples,
        maxStep: +maxStep.toFixed(3), maxNearFire, soloTicks, soloActors: [...soloActors],
        busyInCast: names.includes(busy.name), busyNow,
        histEnd: histEnd && { reason: histEnd.reason, ok: histEnd.ok, dur: histEnd.dur, violations: histEnd.conservation.violations },
        leftovers, watchLeft, leaked: rootN() - baseRoot, sim: +(w.t - t0).toFixed(1), errors: [...H.errors],
      });
      // let the street settle back to ordinary business before the next gathering
      for (let i = 0; i < 80; i++) w.update(0.05);
    }
    return {
      rarity, busyName: busy.name, busyAfterSetup, busyAfter: { frozen: busy.brain.frozen, scripted: busy.brain.scripted },
      rounds, errors: [...H.errors],
    };
  }, ROUNDS);

  console.log('rarity', JSON.stringify(result.rarity));
  console.log('rounds', JSON.stringify(result.rounds.map((r) => ({
    cast: r.castCount, watchers: r.watchers, maxStep: r.maxStep, near: r.maxNearFire, solo: r.soloTicks,
    dur: r.histEnd?.dur, leaked: r.leaked, errors: r.errors?.length,
  }))));

  assert.equal(pageErrors.length, 0, 'page errors: ' + pageErrors.join(' | '));
  assert.equal(result.errors.length, 0, 'engine errors: ' + result.errors.join(' | '));

  // Rarity gating: a dull evening is damped, festive/cozy carry the pull, night/rain/scarcity close it.
  const q = result.rarity;
  assert.ok(q.festive > 0 && q.cozy > 0, 'fireSongs must be possible on cozy/festive evenings: ' + JSON.stringify(q));
  assert.ok(q.dull > 0 && q.dull < q.festive * 0.75, 'a dull evening must be rarer than a festive one: ' + JSON.stringify(q));
  assert.equal(q.night, 0, 'fireSongs must not run in the dark');
  assert.equal(q.rainy, 0, 'fireSongs must not run in heavy rain');
  assert.equal(q.scarce, 0, 'fireSongs must not start without a free circle');
  assert.ok(q.cooldown >= 1000, 'fireSongs cooldown must make it a rare gathering, got ' + q.cooldown);
  assert.ok(q.dormant > 0 && q.dormant < q.watch * 0.2, 'unwatched fireSongs stays rare: ' + JSON.stringify(q));

  let sawWatcher = false, maxCast = 0;
  for (const [i, r] of result.rounds.entries()) {
    const label = `round ${i}`;
    assert.ok(r.started && !r.missingRun, `${label}: fireSongs did not start: ${JSON.stringify(r.errors)}`);
    assert.equal(r.errors.length, 0, `${label}: engine errors: ${r.errors.join(' | ')}`);
    assert.equal(r.histEnd?.reason, 'done', `${label}: did not finish done: ${JSON.stringify(r.histEnd)}`);
    assert.equal(r.histEnd?.ok, true, `${label}: not ok`);
    assert.deepEqual(r.histEnd?.violations, [], `${label}: conservation violations`);
    assert.ok(r.castCount >= 3 && r.castCount <= 7, `${label}: cast should be a small voluntary circle (3-5 + up to 2 onlookers), got ${r.castCount}`);
    maxCast = Math.max(maxCast, r.castCount);
    assert.ok(r.watchers.length <= 2, `${label}: never a mass order of onlookers (${r.watchers.join(',')})`);
    assert.ok(r.maxStep < 0.5, `${label}: someone teleported (max step ${r.maxStep})`);
    assert.ok(r.maxNearFire >= 3, `${label}: the circle never gathered at the fire (${r.maxNearFire} near)`);
    assert.ok(r.soloTicks > 0 && r.soloActors.length > 0, `${label}: ordinary solo routines vanished during the gathering`);
    assert.ok(!r.busyInCast, `${label}: frozen busy actor was recruited into the fireSongs cast`);
    assert.deepEqual(r.busyNow, result.busyAfterSetup, `${label}: scenario modified the busy actor`);
    assert.deepEqual(r.leftovers, [], `${label}: actors left claimed/holding after end: ${r.leftovers.join(',')}`);
    assert.deepEqual(r.watchLeft, [], `${label}: watchers left in watch/gaze after end: ${r.watchLeft.join(',')}`);
    assert.equal(r.leaked, 0, `${label}: leaked ${r.leaked} objects in the happenings group`);
    for (const n of r.watchers) {
      sawWatcher = true;
      assert.ok(r.watchMin[n] >= 2.4 && r.watchMin[n] <= 7.5, `${label}/${n}: onlooker stood too close/far from the fire (${r.watchMin[n].toFixed(2)}m)`);
      assert.ok((r.watchSamples[n] || 0) >= 4, `${label}/${n}: too few watch gaze samples (${r.watchSamples[n]})`);
      assert.ok((r.watchErr[n] ?? Infinity) < 0.35, `${label}/${n}: onlooker gaze did not hold on the singer (max error ${r.watchErr[n]})`);
    }
  }
  assert.ok(sawWatcher, `no curious onlooker watched the songs across ${result.rounds.length} runs`);
  assert.ok(maxCast >= 4, 'the collective gathering never held more than the minimum cast');
  console.log('curiosity_n7', JSON.stringify({ rarity: q, rounds: result.rounds.length, maxCast, soloActors: result.rounds.map((r) => r.soloActors.length) }));
  console.log('CURIOSITY_N7_PASS');
} catch (e) {
  failed = true;
  console.error('CURIOSITY_N7_FAIL', e?.stack || e);
} finally {
  await b.close();
}
if (failed) process.exit(1);
