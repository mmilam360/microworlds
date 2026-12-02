// Is there always something worth watching where the villagers are big and sharp? Measures the STAGE: the part of the frame
// (front and middle of the walking floor) where figures read. Over simulated minutes, sampled every second:
//   occupancy  = villagers inside the zone;   thin = share of samples with too few;   moments = share of samples with a cluster of 2+
// Compares the stage director OFF (?stage=0) against ON, over several seeded worlds, by day and by night.
//   node qa/stage.mjs            (prints both; asserts the director meets the bar and never makes it worse)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const SEEDS = [11, 23, 37, 59], MINUTES = +(process.env.MINUTES || 10);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });

async function run(stage, mode, seed) {
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript((seed) => { let s = seed * 2654435761 >>> 0 || 1; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e9) / 1e9; }; }, seed);
  await p.goto(`${BASE}?sensors=0&live=0&post=0&stage=${stage}`, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 90000 });
  const r = await p.evaluate(({ mode, minutes }) => {
    const mw = window.__mw, w = mw.world, up = w.update.bind(w); w.update = () => {}; w.render = () => {};
    w.setTimeMode(mode); w.settleHour(); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.15 });
    for (let i = 0; i < 20 * 60; i++) up(0.05);                                     // a minute to settle into the hour
    const z = w.theme.stageZone || { x0: -17, x1: 17, z0: -3.5, z1: 7 }, inZ = (c) => c.x >= z.x0 && c.x <= z.x1 && c.z >= z.z0 && c.z <= z.z1;
    const occ = []; let withMoment = 0, n = 0;
    for (let s = 0; s < minutes * 60; s++) {
      for (let k = 0; k < 20; k++) up(0.05);
      const vis = w.characters.filter((c) => !c.hidden && inZ(c)); occ.push(vis.length); n++;
      let moment = false; for (const a of vis) { if (vis.some((c) => c !== a && Math.hypot(a.x - c.x, a.z - c.z) < 3.4)) { moment = true; break; } } if (moment) withMoment++;
    }
    const mean = occ.reduce((a, c) => a + c, 0) / n, thinAt = mode === 'day' ? 3 : 2;
    return { mean: +mean.toFixed(2), thin: +(occ.filter((o) => o < thinAt).length / n).toFixed(3), moments: +(withMoment / n).toFixed(3), max: Math.max(...occ) };
  }, { mode, minutes: MINUTES });
  await p.close(); if (errs.length) throw new Error('page errors: ' + errs.join(' | '));
  return r;
}
const agg = (rs) => ({ mean: +(rs.reduce((a, r) => a + r.mean, 0) / rs.length).toFixed(2), thin: +(rs.reduce((a, r) => a + r.thin, 0) / rs.length).toFixed(3), moments: +(rs.reduce((a, r) => a + r.moments, 0) / rs.length).toFixed(3) });
const res = {};
for (const mode of ['day', 'night']) for (const stage of [0, 1]) { const rs = []; for (const seed of SEEDS) rs.push(await run(stage, mode, seed)); res[`${mode}/${stage ? 'on' : 'off'}`] = agg(rs); }
await b.close();
console.log(JSON.stringify(res, null, 1));
if (process.env.BASELINE) process.exit(0);
const d = { off: res['day/off'], on: res['day/on'] }, n = { off: res['night/off'], on: res['night/on'] };
assert.ok(d.on.thin <= d.off.thin + 0.01, `day: the director made the stage THINNER (${d.on.thin} vs ${d.off.thin})`);
assert.ok(d.on.moments >= d.off.moments - 0.02, `day: fewer shared moments with the director (${d.on.moments} vs ${d.off.moments})`);
assert.ok(d.on.mean >= 4.0 && d.on.thin <= 0.2 && d.on.moments >= 0.75, `day: the stage is not busy enough: ${JSON.stringify(d.on)}`);
assert.ok(n.on.mean >= 2.2 && n.on.thin <= 0.3, `night: the stage is not busy enough: ${JSON.stringify(n.on)}`);
console.log('STAGE_PASS');
