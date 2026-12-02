// The world dresses itself differently every calendar day (seeded by the date). Whatever it grows - snow forts, planted trees,
// benches, crates - must never cover a place villagers use. A single day's pass proves nothing (a layout bug only shows on the day
// the dice land on it), so this builds the world for many different days and checks every one:
//   - every task spot is open ground and inside the floor
//   - every point of interest is walkable
//   - nothing the world grows crowds a snow-person slot's rolling corridor
//   node qa/layout.mjs        (needs the local server on :5173; DAYS=60 by default)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const URL = (process.env.MW_URL || 'http://127.0.0.1:5173/') + '?dev=1&sensors=0&live=0';
const DAYS = +(process.env.DAYS || 60);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(URL, { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 90000 });
const r = await p.evaluate((N) => {
  const w = window.__mw.world, bad = [], sites = [];
  for (let i = 0; i < N; i++) {
    w.director.dayStamp = () => `2027-${1 + (i % 12)}-${1 + (i % 28)}-${i}`;                         // a different day's set dressing each time
    w.setTheme('winterbox'); const th = w.theme, bd = th.bounds, slots = th.props.village.layout.slots;
    for (const k in th.spots) for (const s of th.spots[k]) {
      const inB = s.x >= bd.minX + 0.3 && s.x <= bd.maxX - 0.3 && s.z >= bd.minZ + 0.3 && s.z <= bd.maxZ - 0.3;
      let hit = null;
      for (const o of th.obstacles) { const d = o.type === 'circle' ? Math.hypot(s.x - o.x, s.z - o.z) - o.r : Math.hypot(s.x - Math.min(Math.max(s.x, o.x0), o.x1), s.z - Math.min(Math.max(s.z, o.z0), o.z1)); if (d < 0.35) { hit = d.toFixed(2); break; } }
      if (!inB || hit !== null) bad.push(`day ${i}: ${k}@${s.x.toFixed(1)},${s.z.toFixed(1)} ${inB ? 'blocked d=' + hit : 'outside the floor'}`);
    }
    for (const q of th.pois) if (!w.free(q)) bad.push(`day ${i}: point of interest @${q.x.toFixed(1)},${q.z.toFixed(1)} is not walkable`);
    const evo = th.props.evo; let near = 1e9;
    for (const s of evo.sites) for (const sl of slots) near = Math.min(near, Math.hypot(s.x - sl.x, s.z - sl.z));
    sites.push(+near.toFixed(2));
    for (const o of th.obstacles) if (o.type === 'circle' && o.r >= 1.0 && o.r <= 1.6) for (const sl of slots.slice(1)) {          // decor-sized circles (a snow fort is 1.45) near a slot
      const d = Math.hypot(o.x - sl.x, o.z - sl.z) - o.r; if (d < 1.4) bad.push(`day ${i}: a ${o.r}-wide item at ${o.x.toFixed(1)},${o.z.toFixed(1)} crowds the snow-person slot at ${sl.x.toFixed(1)},${sl.z.toFixed(1)} (edge ${d.toFixed(2)} away)`);
    }
  }
  return { bad, minSiteToSlot: Math.min(...sites) };
}, DAYS);
await b.close();
console.log(JSON.stringify({ days: DAYS, problems: r.bad.length, minSiteToSlot: r.minSiteToSlot, sample: r.bad.slice(0, 6), errs }));
assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
assert.deepEqual(r.bad, [], `${r.bad.length} layout problems over ${DAYS} days: ` + r.bad.slice(0, 8).join(' ; '));
assert.ok(r.minSiteToSlot >= 3.4, `a growth site sits ${r.minSiteToSlot} from a snow-person slot`);
console.log('LAYOUT_PASS');
