// Walk-out-of-the-frame QA: from several start points, send a character through each gate and check that
//   1) it gets there promptly (no wandering/stuck), 2) it is genuinely OUTSIDE the visible frame when it vanishes,
//   3) when it returns it appears outside the frame and walks back in.
import assert from 'node:assert/strict';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
await page.goto(process.env.MW_URL || 'http://127.0.0.1:5173', { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.theme);

const result = await page.evaluate(async (THEMES) => {
  const THREE = await import('three');
  window.__THEMES = THEMES;
  const mw = window.__mw, w = mw.world, out = [];
  const occluded = (p) => { // is a character standing here hidden from the camera by scenery?
    const w2 = window.__mw.world, head = new THREE.Vector3(p.x, 0.7, p.z), cam = w2.camera.position.clone(), dir = head.clone().sub(cam), dist = dir.length(); dir.normalize();
    w2.theme.group.updateMatrixWorld(true); // the walk may have left stale matrices behind
    const meshes = []; w2.theme.group.traverse((o) => { if (o.isMesh && o.visible && o.material && o.material.visible !== false && !o.userData.character) meshes.push(o); });
    if (new THREE.Raycaster(cam, dir, 0, dist - 0.15).intersectObjects(meshes, false).length > 0) return true;
    for (const dx of [-0.6, 0.6]) for (const dz of [-0.6, 0.6]) { // sample around the exact hide point
      const h2 = new THREE.Vector3(p.x + dx, 0.7, p.z + dz), d2 = h2.clone().sub(cam), L = d2.length(); d2.normalize();
      if (new THREE.Raycaster(cam, d2, 0, L - 0.15).intersectObjects(meshes, false).length > 0) return true;
    }
    return false;
  };
  const ndc = (ch) => { const v = ch.root.position.clone(); v.y += 0.5; v.project(w.camera); return { x: v.x, y: v.y }; };
  for (const themeId of (window.__THEMES || ['winterbox'])) {
    w.setTheme(themeId); w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 }); mw.advance(2);
    w.director.nextEventIn = 1e9; // a random gust must not interrupt a route being timed
    for (const c of w.characters) { c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.frozen = true; w.release(c); }
    const ch = w.characters[1], task = w.theme.tasks.find((t) => t.id === 'leave');
    for (const gate of w.theme.gates) {
      for (let k = 0; k < 5; k++) {
        w.characters.forEach((c, i) => { if (i !== 1) { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; } }); // everyone else is out of the way, in town
        const p = w.randomPoint(); ch.root.position.set(p.x, 0, p.z); ch.root.visible = true; ch.hidden = false; ch.brain.hiddenKind = null; ch.brain.state = 'idle'; ch.brain.task = null;
        const startDist = Math.hypot(p.x - gate.approach.x, p.z - gate.approach.z);
        ch.brain.frozen = false;
        const route = [{ ...gate.approach }]; if (gate.lane) route.push({ x: gate.lane.x > 0 ? Math.min(gate.lane.x, gate.edge.x) : Math.max(gate.lane.x, gate.edge.x), z: gate.lane.z }); route.push({ ...gate.edge }, { ...gate.far, gate });
        const ok = ch.brain.begin(task, route);
        let t = 0, tHide = null, lastVisibleNdc = null, firstOutside = null, wasVisibleOutside = false, lastPos = null;
        for (; t < 200; t += 0.05) {
          w.update(0.05);
          if (ch.brain.state === 'hidden' && ch.brain.hiddenKind === 'offstage') { tHide = +t.toFixed(1); break; }
          lastVisibleNdc = ndc(ch); lastPos = { x: ch.x, z: ch.z };
          if (firstOutside == null && Math.abs(lastVisibleNdc.x) > 1.0) firstOutside = +t.toFixed(1);
        }
        // now wait for the return
        let tBack = null, spawnNdc = null, tInside = null, spawnPos = null, occHide = null, occSpawn = null;
        if (tHide != null && lastPos) occHide = occluded(lastPos);
        if (tHide != null) {
          for (let u = 0; u < 90; u += 0.05) {
            w.update(0.05);
            if (tBack == null && !ch.hidden) { tBack = +u.toFixed(1); spawnNdc = ndc(ch); spawnPos = { x: ch.x, z: ch.z }; occSpawn = occluded(spawnPos); }
            if (tBack != null) { const n = ndc(ch); if (Math.abs(n.x) < 0.98 && Math.abs(n.y) < 0.98) { tInside = +u.toFixed(1); break; } }
          }
        }
        ch.brain.frozen = true; ch.brain.endTask?.();
        out.push({ theme: themeId, gate: gate.id, ok, startDist: +startDist.toFixed(1), tHide, firstOutsideFrame: firstOutside, lastVisibleNdcX: lastVisibleNdc && +lastVisibleNdc.x.toFixed(2), tBack, spawnNdcX: spawnNdc && +spawnNdc.x.toFixed(2), tInside, boxExit: !!w.theme.view, occHide, occSpawn });
      }
    }
  }
  return out;
}, (process.env.THEMES || 'winterbox').split(','));
for (const r of result) console.log(JSON.stringify(r));
for (const r of result) {
  const tag = `${r.theme}/${r.gate} (start ${r.startDist}u away)`;
  assert.ok(r.ok, `${tag}: could not start`);
  assert.ok(r.tHide != null, `${tag}: never reached offstage`);
  assert.ok(r.tHide < 150, `${tag}: took ${r.tHide}s to leave`);   // half-size villagers cross the wide hamlet slower
  assert.ok(r.tBack != null, `${tag}: never came back`);
  assert.ok(r.tInside != null, `${tag}: never walked back into view`);
  if (r.boxExit) { // closed shadow box: they must vanish and reappear BEHIND scenery, never in plain view
    assert.equal(r.occHide, true, `${tag}: character vanished in plain view (not hidden behind scenery)`);
    assert.equal(r.occSpawn, true, `${tag}: character popped into existence in plain view`);
  } else {
    assert.ok(r.firstOutsideFrame != null && r.firstOutsideFrame < r.tHide, `${tag}: vanished without first walking out of the frame`);
    assert.ok(Math.abs(r.lastVisibleNdcX) > 1.0, `${tag}: last visible NDC x ${r.lastVisibleNdcX} is still inside the frame`);
    assert.ok(Math.abs(r.spawnNdcX) > 1.0, `${tag}: returned at NDC x ${r.spawnNdcX}, expected outside the frame`);
  }
}
console.log('errors', JSON.stringify(errors));
await browser.close();
const benign = (e) => /favicon|net::ERR_ABORTED|vendor\/kenney\/cast|swiftshader|GPU stall|GroupMarker|Automatic fallback/i.test(e);
assert.equal(errors.filter((e) => !benign(e)).length, 0, 'console errors: ' + JSON.stringify(errors.filter((e) => !benign(e))));
console.log('GATES_PASS');
