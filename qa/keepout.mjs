// Standing scenario props are things people walk round. A crate stands in the street; a villager who is not working with it walks a straight
// line THROUGH its middle. They must steer round it, early, and still arrive; the crew who work with the prop are not held off it.
// Controls: the same walk with the keep-out discs switched off MUST pass through the crate (so the probe can see a clip), and the same walk as
// the prop's crew MUST reach it (so the discs never trap the people the scenario needs next to the prop).
//   node qa/keepout.mjs      (needs the local server on :5173, or REPO=/path to serve a copy)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
let base = process.env.MW_URL || 'http://127.0.0.1:5173/', closeStatic = () => {};
if (process.env.REPO) {
  const http = await import('node:http'), fs = await import('node:fs'), path = await import('node:path'), root = path.resolve(process.env.REPO);
  const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary' };
  const srv = http.createServer((req, res) => { let q = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (q === '/') q = '/index.html'; const f = path.normalize(path.join(root, q)); if (!f.startsWith(root + path.sep) || !['/index.html', '/styles.css', '/src/', '/companion/', '/models/', '/vendor/', '/assets/'].some((a) => q === a || q.startsWith(a))) { res.writeHead(404); return res.end(); } fs.readFile(f, (e, buf) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); res.end(buf); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}/`; closeStatic = () => srv.close();
}
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const results = [];
try {
  for (const seed of [1, 2]) {
    const p = await b.newPage({ viewport: { width: 900, height: 506 } });
    await p.addInitScript((seed) => { let s = seed; Math.random = () => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296); window.requestAnimationFrame = () => 0; }, seed);
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base + '?theme=victorian&sensors=0&live=0&post=0', { waitUntil: 'load' });
    await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18 && window.__mw?.happenings && window.__mw?.props?.propsLoaded?.(), null, { timeout: 300000, polling: 100 });
    const res = await p.evaluate(() => {
      const mw = window.__mw, w = mw.world, H = mw.happenings, T = mw.THREE;
      w.director.nextEventIn = 1e9; H.setMode('off'); w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 });
      for (const t of w.theme.tasks) if (['buildProject', 'repairHouse', 'marketRun', 'postRound', 'woodRun'].includes(t.id)) t.weight = () => 0;
      for (let i = 0; i < 200; i++) w.update(0.05);
      const walker = w.characters.find((c) => c.name === 'Kai');
      for (const c of w.characters) if (c !== walker) { c.brain.endTask?.(); c.brain.frozen = true; c.hidden = true; c.root.visible = false; }
      let crate = null, crew = false, discs = true, discR = null;
      H.scenarios.set('qaCrate', { id: 'qaCrate', cat: 'qa', maxDur: 90, cooldown: 0, watch: 1, dormant: 1, major: false, weight: () => 0,
        *run(HH) { crate = HH.prop(HH.kit.crate(), { at: { x: 0, z: -12 }, origin: 'natural' }); yield 60; } });
      const walk = (label, { useDiscs = true, asCrew = false, nearDest = false }) => {
        for (let i = 0; i < 60; i++) w.update(0.05);
        walker.brain.endTask?.(); walker.brain.frozen = false; walker.brain.state = 'idle'; walker.root.position.set(-4.5, w.groundY(-4.5, -12), -12); walker.root.rotation.y = Math.PI / 2;
        for (let i = 0; i < 20; i++) w.update(0.05);
        H.force('qaCrate'); for (let i = 0; i < 20; i++) w.update(0.05);                       // the crate stands; the tracker registers its disc
        const box = new T.Box3().setFromObject(crate), cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2, size = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
        discR = (w.keepouts || [])[0]?.r ?? null;
        if (asCrew) for (const k of (w.keepouts || [])) k.crew = new Set([walker]);
        const targetX = nearDest ? 0.9 : 4.5;
        walker.brain.command(targetX, -12);
        let minD = 9, reached = false;
        for (let i = 0; i < 40 * 20 && !reached; i++) {
          if (!useDiscs && w.keepouts) w.keepouts.length = 0;
          w.update(0.05);
          minD = Math.min(minD, Math.hypot(walker.root.position.x - cx, walker.root.position.z - cz));
          if (Math.hypot(walker.root.position.x - targetX, walker.root.position.z + 12) < (nearDest ? 0.18 : 0.8)) reached = true;
        }
        H.stop('qaCrate'); for (let i = 0; i < 400 && H.runs.length; i++) w.update(0.05);
        return { label, minD: +minD.toFixed(2), reached, crateSize: +size.toFixed(2), discR: discR == null ? null : +discR.toFixed(2), discsRegistered: discR != null };
      };
      const A = walk('discs on, bystander', {}), B = walk('discs OFF (control)', { useDiscs: false }), C = walk('discs on, crew (control)', { asCrew: true });
      const D = walk('bystander destination beside crate', { nearDest: true });
      return { A, B, C, D, left: (w.keepouts || []).length };
    });
    results.push(res); console.log('seed', seed, JSON.stringify(res));
    assert.deepEqual(errs, [], 'page errors');
    // RED/GREEN: a bystander walking straight at the crate goes AROUND it and still arrives
    assert.ok(res.A.reached, 'bystander never reached the far side');
    assert.ok(res.A.minD >= (res.A.discR ?? res.A.crateSize / 2) + 0.15, `bystander walked through the crate: closest ${res.A.minD} m to its middle (crate ${res.A.crateSize} m wide)`);
    // negative controls: the probe sees a clip when the discs are off, and the crew are never held off their own prop
    assert.ok(res.B.minD < res.B.crateSize / 2 + 0.05, `control failed: with the discs off the walker still avoided the crate (${res.B.minD} m), so this test could not see a clip`);
    assert.ok(res.C.reached && res.C.minD < res.A.minD, 'crew must be able to stand at their own prop');
    assert.ok(res.D.reached, 'bystander never reached the destination beside the crate');
    assert.ok(res.D.minD >= (res.D.discR ?? res.D.crateSize / 2) + 0.15, `near-goal bypass let a bystander walk through the crate (${res.D.minD} m)`);
    assert.equal(res.left, 0, 'keep-out discs left registered after the run');
    await p.close();
  }
  console.log('KEEPOUT_PASS seeds=2');
} finally { await b.close(); closeStatic(); }
