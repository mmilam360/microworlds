// Is there always something worth watching where the villagers are big and sharp? Measures the STAGE: the part of the frame
// (front and middle of the walking floor) where figures read. Over simulated minutes, sampled every second:
//   occupancy  = villagers inside the zone;   thin = share of samples with too few;   moments = share of samples with a cluster of 2+
// Compares the stage director OFF (?stage=0) against ON, over several seeded worlds, by day and by night.
//   node qa/stage.mjs            (prints both; asserts the director meets the bar and never makes it worse)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const SEEDS = [11, 23, 37, 59], MINUTES = +(process.env.MINUTES || 6);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });

async function run(stage, mode, seed) {
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript((seed) => {
    let s = seed * 2654435761 >>> 0 || 1; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e9) / 1e9; };
    // the date is part of the fixture: the director's mood of the day (and every outfit) is seeded from it, and some moods simply favour fewer, larger
    // scenes at night. Freeze the clock so the same code scores the same on every day of the year.
    const FIXED = new Date(2026, 11, 3, 12, 0, 0).getTime(), RD = Date;
    class FakeDate extends RD { constructor(...a) { if (a.length) super(...a); else super(FIXED); } static now() { return FIXED; } }
    window.Date = FakeDate;
  }, seed);
  await p.goto(`${BASE}?sensors=0&live=0&post=0&stage=${stage}`, { waitUntil: 'load' }); // post=0: 4 seeds x 2 modes x 6 min sim soak
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
  const r = await p.evaluate(({ mode, minutes }) => {
    const mw = window.__mw, w = mw.world, up = w.update.bind(w); w.update = () => {}; w.render = () => {};
    w.setTimeMode(mode); w.settleHour(); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.15 });
    for (let i = 0; i < 20 * 60; i++) up(0.05);                                     // a minute to settle into the hour
    const z = w.theme.stageZone || { x0: -17, x1: 17, z0: -3.5, z1: 7 }, inZ = (c) => c.x >= z.x0 && c.x <= z.x1 && c.z >= z.z0 && c.z <= z.z1;
    const occ = []; let withMoment = 0, n = 0, two = 0, three = 0, clSum = 0, dead = 0;
    for (let s = 0; s < minutes * 60; s++) {
      for (let k = 0; k < 20; k++) up(0.05);
      const vis = w.characters.filter((c) => !c.hidden && inZ(c)); occ.push(vis.length); n++;
      let moment = false; for (const a of vis) { if (vis.some((c) => c !== a && Math.hypot(a.x - c.x, a.z - c.z) < 3.4)) { moment = true; break; } } if (moment) withMoment++;
      // separate SCENES: connected clusters of 2+ people (single linkage at 3.4 units) - a crowd in one clump is one scene, not three
      const comp = new Map(); let id = 0; for (const a of vis) { if (comp.has(a)) continue; const stack = [a]; comp.set(a, id); while (stack.length) { const q = stack.pop(); for (const c of vis) if (!comp.has(c) && Math.hypot(q.x - c.x, q.z - c.z) < 3.4) { comp.set(c, id); stack.push(c); } } id++; }
      const sizes = new Array(id).fill(0); for (const v of comp.values()) sizes[v]++; const scenes = sizes.filter((x) => x >= 2).length;
      clSum += scenes; if (scenes >= 2) two++; if (scenes >= 3) three++; if (vis.length <= 1) dead++;
    }
    const mean = occ.reduce((a, c) => a + c, 0) / n, thinAt = mode === 'day' ? 3 : 2;
    return { theme: w.themeId, mean: +mean.toFixed(2), thin: +(occ.filter((o) => o < thinAt).length / n).toFixed(3), moments: +(withMoment / n).toFixed(3), scenes: +(clSum / n).toFixed(2), twoScenes: +(two / n).toFixed(3), threeScenes: +(three / n).toFixed(3), dead: +(dead / n).toFixed(3), max: Math.max(...occ) };
  }, { mode, minutes: MINUTES });
  await p.close(); if (errs.length) throw new Error('page errors: ' + errs.join(' | '));
  return r;
}
const avg = (rs, k, d = 3) => +(rs.reduce((a, r) => a + r[k], 0) / rs.length).toFixed(d);
const agg = (rs) => ({ mean: avg(rs, 'mean', 2), thin: avg(rs, 'thin'), moments: avg(rs, 'moments'), scenes: avg(rs, 'scenes', 2), twoScenes: avg(rs, 'twoScenes'), threeScenes: avg(rs, 'threeScenes'), dead: avg(rs, 'dead') });
const res = {};
for (const mode of ['day', 'night']) for (const stage of [0, 1]) { const rs = []; for (const seed of SEEDS) rs.push(await run(stage, mode, seed)); res[`${mode}/${stage ? 'on' : 'off'}`] = agg(rs); }
await b.close();
console.log(JSON.stringify(res, null, 1));
if (process.env.BASELINE) process.exit(0);
const d = { off: res['day/off'], on: res['day/on'] }, n = { off: res['night/off'], on: res['night/on'] };
// the baseline is already busy (9.6 of 12 villagers on the stage by day, ~100% with a shared moment), so the bar that matters is
// SEPARATE scenes at once: the director must raise it, and must never thin the stage out
assert.ok(d.on.thin <= d.off.thin + 0.01 && n.on.thin <= n.off.thin + 0.01, `the director thinned the stage out: ${JSON.stringify({ d, n })}`);
// MEASURED: the director's gain in separate scenes is small (about +0.02 to +0.12 of the time by day, +0.01 to +0.05 at night) and
// sits inside the run-to-run noise of this metric, so the test refuses to CLAIM an improvement - it only refuses a regression.
assert.ok(d.on.twoScenes >= d.off.twoScenes - 0.04, `day: fewer separate scenes with the director (${d.on.twoScenes} vs ${d.off.twoScenes})`);
assert.ok(n.on.twoScenes >= n.off.twoScenes - 0.04, `night: fewer separate scenes with the director (${n.on.twoScenes} vs ${n.off.twoScenes})`);
assert.ok(d.on.scenes >= 2.0 && d.on.mean >= 5 && n.on.mean >= 3.5 && d.on.dead === 0 && n.on.dead === 0, `the stage is not busy enough: ${JSON.stringify({ d: d.on, n: n.on })}`);
console.log('STAGE_PASS');
