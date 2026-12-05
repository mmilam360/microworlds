// Victorian layout invariant across calendar days:
//   - every task spot is inside the walkable floor and clear of solid obstacles (soft benches excluded for seat spots)
//   - every point of interest is walkable
//   - building project sites (greenhouse, gazebo) stay clear of spots, snowman sites, and live sleds
//   - the live log shed does not overlap any house footprint, and live sleds do not duplicate baked sled spots
//   node qa/layout.mjs        (needs the local server on :5173; DAYS=12 by default)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const URL = (process.env.MW_URL || 'http://127.0.0.1:5173/') + '?sensors=0&live=0&post=0'; // post=0: pure geometry check, no rendering needed
const DAYS = +(process.env.DAYS || 12);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(URL, { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
const r = await p.evaluate(async (N) => {
  const w = window.__mw.world, bad = [], sites = [];
  const lay = await (await fetch('./assets/victorian/layout.json')).json();
  const houseRects = lay.rects.map((r) => ({ name: r.name, x0: r.x0, x1: r.x1, z0: -r.y1, z1: -r.y0 }));
  for (let i = 0; i < N; i++) {
    w.director.dayStamp = () => `2027-${1 + (i % 12)}-${1 + (i % 28)}-${i}`;
    w.setTheme('victorian'); const th = w.theme, bd = th.bounds;
    if (th.id !== 'victorian') bad.push(`day ${i}: expected victorian theme, got ${th.id}`);
    for (const k in th.spots) for (const s of th.spots[k]) {
      const inB = s.x >= bd.minX + 0.2 && s.x <= bd.maxX - 0.2 && s.z >= bd.minZ + 0.2 && s.z <= bd.maxZ - 0.2;
      if (!inB) { bad.push(`day ${i}: ${k}@${s.x.toFixed(1)},${s.z.toFixed(1)} outside bounds`); continue; }
      if (k === 'home' || k === 'sledSpot') continue;                                  // home is a door sill; sledSpot marks baked plate sleds
      for (const o of th.obstacles) {
        if (o.soft && ['fireSeat', 'parkBench', 'skateBench'].includes(k)) continue;
        const d = o.type === 'circle' ? Math.hypot(s.x - o.x, s.z - o.z) - o.r : Math.hypot(s.x - Math.min(Math.max(s.x, o.x0), o.x1), s.z - Math.min(Math.max(s.z, o.z0), o.z1));
        if (d < 0.05) { bad.push(`day ${i}: ${k}@${s.x.toFixed(1)},${s.z.toFixed(1)} inside obstacle d=${d.toFixed(2)}`); break; }
      }
    }
    for (const q of th.pois) if (!w.free(q)) bad.push(`day ${i}: point of interest @${q.x.toFixed(1)},${q.z.toFixed(1)} is not walkable`);
    const proj = th.props.projects;
    if (proj.sites.length !== 2) bad.push(`day ${i}: expected 2 project sites, got ${proj.sites.length}`);
    let near = 1e9;
    for (const ps of proj.sites) {
      for (const sm of th.spots.snowman || []) near = Math.min(near, Math.hypot(ps.x - sm.x, ps.z - sm.z));
      for (const sl of th.props.sleds || []) near = Math.min(near, Math.hypot(ps.x - sl.home.x, ps.z - sl.home.z));
    }
    sites.push(+near.toFixed(2));
    // Live shed must not overlap any static building rect
    const sh = th.props.shed;
    if (sh) {
      const sx0 = sh.x - 1.9, sx1 = sh.x + 1.9, sz0 = sh.z - 1.9, sz1 = sh.z + 1.9;
      for (const hr of houseRects) {
        if (Math.min(sx1, hr.x1) > Math.max(sx0, hr.x0) && Math.min(sz1, hr.z1) > Math.max(sz0, hr.z0)) {
          bad.push(`day ${i}: live shed overlaps ${hr.name}`);
        }
      }
    }
    // Live sleds must be clear of baked sled spots
    for (const sl of th.props.sleds || []) {
      for (const bs of th.spots.sledSpot || []) {
        if (Math.hypot(sl.home.x - bs.x, sl.home.z - bs.z) < 6) bad.push(`day ${i}: live sled duplicates baked sled spot`);
      }
    }
  }
  return { theme: w.themeId, bad, minSiteToAnchor: Math.min(...sites) };
}, DAYS);
await b.close();
console.log(JSON.stringify({ theme: r.theme, days: DAYS, problems: r.bad.length, minSiteToAnchor: r.minSiteToAnchor, sample: r.bad.slice(0, 6), errs }));
assert.equal(r.theme, 'victorian');
assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
assert.deepEqual(r.bad, [], `${r.bad.length} layout problems over ${DAYS} days: ` + r.bad.slice(0, 8).join(' ; '));
assert.ok(r.minSiteToAnchor >= 3.0, `a project site sits too close (${r.minSiteToAnchor} m) to a snowman or sled`);
console.log('LAYOUT_PASS');
