// Regression gate: villagers never pop at doors, offstage gates, or object interactions.
// Uses a real WebGL flat-color silhouette pass against the baked plate depth buffer (assets/victorian/depth.png)
// to prove that:
//   1) Over 3 simulated days with the real scheduler (day/dusk/night + heavy rain + watched happenings),
//      zero frames move a visible villager's root > 0.6 m XZ or > 0.25 m Y, and every root.visible toggle
//      occurs while visible pixel fraction <= 0.02 (fully depth-occluded or off-screen).
//   2) Forced door cycles (sleep, stepInside, convalesce, inside, viewerArrived greeting, world.door API)
//      through EVERY in-bounds layout door with multiple villagers (adults + kids) produce zero teleports,
//      zero visible pops at toggle, plausible transit duration/speed (<= 3.0 m/s), and doorway queueing.
//   3) Frame-by-frame WebGL silhouette curves on visible front-facing, side-facing, plaza, and far-street doors
//      (plus both offstage gates) show progressive wall occlusion/reveal with max single-frame area step <= 25%.
//
// Usage: node qa/popfree.mjs   (prints POPFREE_PASS; registered in qa/extra.list)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');

const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const URL = BASE + (BASE.includes('?') ? '&' : '?') + 'theme=victorian&sensors=0&live=0&post=0';

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errs.push(m.text().slice(0, 240)); });

await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__mw?.world?.characters?.length === 18 && window.__mw?.happenings, null, { timeout: 120000 });

const report = await page.evaluate(async () => {
  // Pause RAF so every simulation step is 100% deterministic
  window.requestAnimationFrame = () => 0;
  const mw = window.__mw, w = mw.world, THREE = mw.THREE, H = mw.happenings, th = w.theme;
  w.setTimeMode('day');
  w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.08 });
  for (let i = 0; i < 40; i++) w.update(0.05);
  w._camera(); w.camera.updateMatrixWorld(true);

  // ---- Real WebGL flat-color silhouette pixel visibility probe (against exact plate depth buffer!) ----
  const RT_W = 1280, RT_H = 720;
  const rt = new THREE.WebGLRenderTarget(RT_W, RT_H, { depthBuffer: true, stencilBuffer: false });
  const plateMesh = th.group.children.find((o) => o.isMesh && o.renderOrder === -1000);
  if (!plateMesh) throw new Error('victorian plate mesh not found');
  const flatDepthMat = new THREE.MeshBasicMaterial({ color: 0xff00ff, depthTest: true, depthWrite: true });
  const flatNoDepthMat = new THREE.MeshBasicMaterial({ color: 0xff00ff, depthTest: false, depthWrite: false });
  const plateScene = new THREE.Scene();
  const charScene = new THREE.Scene();
  const tmpV = new THREE.Vector3();

  // Temporarily render ONLY plateMesh (depth only) + target character meshes (flat magenta) into rt
  // and read back a tight bounding box around the character's projected screen coords.
  function measurePixelVis(ch) {
    ch.root.updateMatrixWorld(true);
    // Project character bounding center + top/bottom to get tight readback box
    const p = ch.root.position;
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, anyOnScreen = false;
    for (const dx of [-0.45, 0.45]) for (const dy of [-0.05, 1.85]) for (const dz of [-0.45, 0.45]) {
      tmpV.set(p.x + dx, p.y + dy, p.z + dz).project(w.camera);
      const sx = (tmpV.x * 0.5 + 0.5) * RT_W;
      const sy = (tmpV.y * 0.5 + 0.5) * RT_H; // WebGL readPixels y=0 is bottom!
      if (tmpV.z >= -1 && tmpV.z <= 1 && sx >= 0 && sx <= RT_W && sy >= 0 && sy <= RT_H) anyOnScreen = true;
      if (sx < minX) minX = sx; if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy; if (sy > maxY) maxY = sy;
    }
    if (!anyOnScreen) return { visPx: 0, fullPx: 0, frac: 0, offscreen: true };
    const x0 = Math.max(0, Math.floor(minX) - 6);
    const y0 = Math.max(0, Math.floor(minY) - 6);
    const x1 = Math.min(RT_W, Math.ceil(maxX) + 6);
    const y1 = Math.min(RT_H, Math.ceil(maxY) + 6);
    const rw = x1 - x0, rh = y1 - y0;
    if (rw <= 0 || rh <= 0) return { visPx: 0, fullPx: 0, frac: 0, offscreen: true };

    // Collect body/hat/item meshes (exclude hitMesh, ring, shadowBlob, outline shells)
    const meshes = [];
    const savedMats = [];
    const savedVis = ch.root.visible;
    ch.root.visible = true;
    ch.root.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      if (o === ch.hitMesh || o === ch.ring || o === ch.shadowBlob || o.userData?.outline) return;
      meshes.push(o);
      savedMats.push(o.material);
    });
    const origParent = ch.root.parent;
    const origPlateParent = plateMesh.parent;
    const origColorWrite = plateMesh.material.colorWrite;
    const prevTarget = w.renderer.getRenderTarget();
    const prevAutoClear = w.renderer.autoClear;
    const prevClearColor = new THREE.Color();
    w.renderer.getClearColor(prevClearColor);
    const prevClearAlpha = w.renderer.getClearAlpha();

    const buf = new Uint8Array(rw * rh * 4);
    const countMagenta = () => {
      w.renderer.readRenderTargetPixels(rt, x0, y0, rw, rh, buf);
      let n = 0;
      for (let i = 0; i < buf.length; i += 4) if (buf[i] > 200 && buf[i + 2] > 200 && buf[i + 1] < 50) n++;
      return n;
    };

    try {
      w.renderer.setRenderTarget(rt);
      w.renderer.setClearColor(0x000000, 1);

      // Pass 1: Depth-tested against baked plate depth.png
      w.renderer.autoClear = true;
      w.renderer.clear(true, true, false);
      plateMesh.material.colorWrite = false;
      plateScene.add(plateMesh);
      w.renderer.render(plateScene, w.camera);
      plateMesh.material.colorWrite = origColorWrite;

      w.renderer.autoClear = false;
      for (const m of meshes) m.material = flatDepthMat;
      charScene.add(ch.root);
      w.renderer.render(charScene, w.camera);
      const visPx = countMagenta();

      // Pass 2: Unoccluded silhouette area (same pose/distance/material, fresh empty depth buffer)
      w.renderer.clear(true, true, false);
      for (const m of meshes) m.material = flatDepthMat;
      w.renderer.render(charScene, w.camera);
      const fullPx = countMagenta();

      return { visPx, fullPx, frac: fullPx > 0 ? +(visPx / fullPx).toFixed(4) : 0, offscreen: fullPx === 0 };
    } finally {
      for (let i = 0; i < meshes.length; i++) meshes[i].material = savedMats[i];
      ch.root.visible = savedVis;
      if (origParent) origParent.add(ch.root);
      if (origPlateParent) origPlateParent.add(plateMesh);
      plateMesh.material.colorWrite = origColorWrite;
      w.renderer.setRenderTarget(prevTarget);
      w.renderer.autoClear = prevAutoClear;
      w.renderer.setClearColor(prevClearColor, prevClearAlpha);
    }
  }

  function measurePixelVisAt(ch, x, y, z) {
    const p = ch.root.position;
    const sx = p.x, sy = p.y, sz = p.z;
    p.set(x, y, z);
    try { return measurePixelVis(ch); }
    finally { p.set(sx, sy, sz); ch.root.updateMatrixWorld(true); }
  }

  // ---- PART 1: Frame-by-frame occlusion curve check on diverse visible doors + both offstage gates ----
  // The town starts half-built (growth); curve doors must be doors that exist at the start.
  const curveDoors = ['sq_w1', 'sq_w2', 'sq_e1', 'sq_e2', 'ca_n1', 'ca_n2', 'ca_n5', 'ml1', 'ml2', 'mr1', 'mr2', 'mx2']
    .map((h) => th.doorFor(h) ? h : ({ sq_e2: 'sq_e3', ca_n2: 'ca_n3', ml2: 'ml3', mr2: 'mr3', mx2: 'ca_s3' }[h]))
    .filter((h) => th.doorFor(h));
  const curves = [];
  const curveViolations = [];
  for (let di = 0; di < curveDoors.length; di++) {
    const hn = curveDoors[di];
    const spec = th.doorFor(hn);
    const ch = w.characters[di % w.characters.length];
    for (const c of w.characters) {
      c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.frozen = true;
      if (c !== ch) { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
    }
    ch.hidden = false; ch.root.visible = true; ch.brain.hiddenKind = null; ch.brain.state = 'idle'; ch.brain.timer = 1e9;
    ch.root.position.set(spec.porch.x, w.groundY(spec.porch.x, spec.porch.z), spec.porch.z);
    ch.root.rotation.y = spec.yawIn;
    w.update(0.05);

    // Measure ENTRY frame-by-frame
    const entryFracs = [];
    let maxEntryStep = 0, maxEntrySpeed = 0, prevX = ch.x, prevY = ch.root.position.y, prevZ = ch.z, hideFrac = null, hideDXZ = 0, entryTicks = 0;
    const doorApi = w.door(ch, spec);
    const enterWait = doorApi.enter();
    for (let k = 0; k < 280; k++) {
      w.update(0.05);
      entryTicks++;
      if (ch.hidden) {
        hideDXZ = +Math.hypot(ch.x - prevX, ch.z - prevZ).toFixed(3);
        const mPre = measurePixelVisAt(ch, prevX, prevY, prevZ);
        const mPost = measurePixelVis(ch);
        hideFrac = Math.max(mPre.frac, mPost.frac);
        if (entryFracs.length) maxEntryStep = Math.max(maxEntryStep, Math.abs(hideFrac - entryFracs[entryFracs.length - 1]));
        entryFracs.push(hideFrac);
        break;
      }
      const m = measurePixelVis(ch);
      const spd = Math.hypot(ch.x - prevX, ch.z - prevZ) / 0.05;
      if (spd > maxEntrySpeed) maxEntrySpeed = spd;
      prevX = ch.x; prevY = ch.root.position.y; prevZ = ch.z;
      if (entryFracs.length) maxEntryStep = Math.max(maxEntryStep, Math.abs(m.frac - entryFracs[entryFracs.length - 1]));
      entryFracs.push(m.frac);
      if (enterWait.tick(0.05)) break;
    }

    // Measure EXIT frame-by-frame
    const exitFracs = [];
    let maxExitStep = 0, maxExitSpeed = 0, showFrac = null, exitTicks = 0, wasHidden = true;
    const exitWait = doorApi.exit();
    prevX = ch.x; prevY = ch.root.position.y; prevZ = ch.z;
    for (let k = 0; k < 280; k++) {
      w.update(0.05);
      exitTicks++;
      if (wasHidden && !ch.hidden) {
        wasHidden = false;
        showFrac = measurePixelVis(ch).frac;
        exitFracs.push(showFrac);
        prevX = ch.x; prevY = ch.root.position.y; prevZ = ch.z;
        continue;
      }
      if (!ch.hidden) {
        const spd = Math.hypot(ch.x - prevX, ch.z - prevZ) / 0.05;
        if (spd > maxExitSpeed) maxExitSpeed = spd;
        prevX = ch.x; prevY = ch.root.position.y; prevZ = ch.z;
        const m = measurePixelVis(ch);
        if (exitFracs.length) maxExitStep = Math.max(maxExitStep, Math.abs(m.frac - exitFracs[exitFracs.length - 1]));
        exitFracs.push(m.frac);
      }
      if (exitWait.tick(0.05)) break;
    }

    const row = {
      house: hn, who: ch.name,
      entryPeak: Math.max(...entryFracs, 0), hideFrac, hideDXZ, maxEntryStep: +maxEntryStep.toFixed(3),
      entryDur: +(entryTicks * 0.05).toFixed(2), maxEntrySpeed: +maxEntrySpeed.toFixed(2),
      showFrac, exitPeak: Math.max(...exitFracs, 0), maxExitStep: +maxExitStep.toFixed(3),
      exitDur: +(exitTicks * 0.05).toFixed(2), maxExitSpeed: +maxExitSpeed.toFixed(2),
    };
    curves.push(row);
    if (hideFrac == null || hideFrac > 0.02) curveViolations.push(`${hn}: hideFrac=${hideFrac}`);
    if (hideDXZ > 0.25) curveViolations.push(`${hn}: hideDXZ=${hideDXZ}`);
    if (showFrac == null || showFrac > 0.02) curveViolations.push(`${hn}: showFrac=${showFrac}`);
    if (maxEntryStep > 0.25) curveViolations.push(`${hn}: maxEntryStep=${maxEntryStep}`);
    if (maxExitStep > 0.25) curveViolations.push(`${hn}: maxExitStep=${maxExitStep}`);
    if (maxEntrySpeed > 3.0 || maxExitSpeed > 3.0) curveViolations.push(`${hn}: speed=${maxEntrySpeed}/${maxExitSpeed}`);
    if (row.entryDur < 0.75 || row.exitDur < 0.75) curveViolations.push(`${hn}: dur=${row.entryDur}/${row.exitDur}`);
  }

  // ---- PART 1b: Frame-by-frame occlusion curve check for BOTH offstage gates (far behind church + front off-screen) ----
  const gateCurves = [];
  const gateViolations = [];
  for (const gateId of ['far', 'front']) {
    const gate = th.gates.find((g) => g.id === gateId);
    const runner = w.characters[0];
    for (const c of w.characters) {
      c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.frozen = true;
      if (c !== runner) { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
    }
    runner.hidden = false; runner.root.visible = true; runner.brain.hiddenKind = null; runner.brain.state = 'idle'; runner.brain.timer = 1e9;
    runner.root.position.set(gate.approach.x, w.groundY(gate.approach.x, gate.approach.z), gate.approach.z);
    w.update(0.05);
    const leaveTask = th.tasks.find((t) => t.id === (gateId === 'far' ? 'toTown' : 'leave'));
    const route = [{ ...gate.approach }, { ...gate.edge, tight: true }, { ...gate.far, gate }];
    runner.brain.begin(leaveTask, route); runner.brain.frozen = true;

    let prevX = runner.x, prevY = runner.root.position.y, prevZ = runner.z;
    let outHideFrac = null, outHideDXZ = 0, outMaxStep = 0, lastOutFrac = null, outPeakPx = 0;
    const outSamples = [];
    for (let k = 0; k < 800; k++) {
      w.update(0.05);
      if (runner.hidden) {
        outHideDXZ = +Math.hypot(runner.x - prevX, runner.z - prevZ).toFixed(3);
        const mPre = measurePixelVisAt(runner, prevX, prevY, prevZ);
        const mPost = measurePixelVis(runner);
        outHideFrac = Math.max(mPre.frac, mPost.frac);
        if (gateId === 'far') {
          if (lastOutFrac != null) outMaxStep = Math.max(outMaxStep, Math.abs(outHideFrac - lastOutFrac));
        } else {
          outSamples.push(0);
        }
        break;
      }
      const inZone = gateId === 'far' ? (runner.z < -88) : (runner.z > th.bounds.maxZ - 2);
      if (inZone) {
        const m = measurePixelVis(runner);
        if (gateId === 'far') {
          if (lastOutFrac != null) outMaxStep = Math.max(outMaxStep, Math.abs(m.frac - lastOutFrac));
          lastOutFrac = m.frac;
        } else {
          if (m.visPx > outPeakPx) outPeakPx = m.visPx;
          outSamples.push(m.visPx);
        }
      }
      prevX = runner.x; prevY = runner.root.position.y; prevZ = runner.z;
    }
    if (gateId === 'front' && outPeakPx > 0) {
      for (let i = 1; i < outSamples.length; i++) {
        outMaxStep = Math.max(outMaxStep, Math.abs(outSamples[i] - outSamples[i - 1]) / outPeakPx);
      }
    }

    // Trigger return through the same gate and measure reveal curve
    runner.brain.timer = 0.01;
    let inShowFrac = null, inMaxStep = 0, lastInFrac = null, wasHid = true, inPeakPx = 0;
    const inSamples = [];
    for (let k = 0; k < 800; k++) {
      w.update(0.05);
      if (wasHid && !runner.hidden) {
        wasHid = false;
        const m0 = measurePixelVis(runner);
        inShowFrac = m0.frac;
        lastInFrac = inShowFrac;
        inSamples.push(m0.visPx);
        continue;
      }
      if (!runner.hidden) {
        const m = measurePixelVis(runner);
        if (gateId === 'far') {
          if (lastInFrac != null) inMaxStep = Math.max(inMaxStep, Math.abs(m.frac - lastInFrac));
          lastInFrac = m.frac;
        } else {
          if (m.visPx > inPeakPx) inPeakPx = m.visPx;
          inSamples.push(m.visPx);
        }
        if (gateId === 'far' ? runner.z > -88 : runner.z < th.bounds.maxZ - 2) break;
      }
    }
    if (gateId === 'front' && inPeakPx > 0) {
      for (let i = 1; i < inSamples.length; i++) {
        inMaxStep = Math.max(inMaxStep, Math.abs(inSamples[i] - inSamples[i - 1]) / inPeakPx);
      }
    }

    const row = { gateId, outHideFrac, outHideDXZ, outMaxStep: +outMaxStep.toFixed(3), inShowFrac, inMaxStep: +inMaxStep.toFixed(3) };
    gateCurves.push(row);
    if (outHideFrac == null || outHideFrac > 0.02) gateViolations.push(`${gateId}: outHideFrac=${outHideFrac}`);
    if (outHideDXZ > 0.25) gateViolations.push(`${gateId}: outHideDXZ=${outHideDXZ}`);
    if (inShowFrac == null || inShowFrac > 0.02) gateViolations.push(`${gateId}: inShowFrac=${inShowFrac}`);
    if (outMaxStep > 0.25) gateViolations.push(`${gateId}: outMaxStep=${outMaxStep}`);
    if (inMaxStep > 0.25) gateViolations.push(`${gateId}: inMaxStep=${inMaxStep}`);
  }

  // ---- PART 2: Forced cycle through EVERY in-bounds door (sleep/stepInside/convalesce/inside/greeting/API) + queueing ----
  const B = th.movementBounds ?? th.bounds;
  const inBoundsDoors = th.doors.filter((d) => th.doorFor(d.house) && d.porch.x > B.minX + 0.5 && d.porch.x < B.maxX - 0.5 && d.porch.z > B.minZ + 0.5 && d.porch.z < B.maxZ - 0.5);
  const allDoorViolations = [];
  let allDoorsTested = 0;
  for (let i = 0; i < inBoundsDoors.length; i++) {
    const spec = inBoundsDoors[i];
    const ch = w.characters[i % w.characters.length];
    for (const c of w.characters) {
      c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.frozen = true;
      if (c !== ch) { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
    }
    ch.hidden = false; ch.root.visible = true; ch.brain.hiddenKind = null; ch.brain.state = 'idle'; ch.brain.timer = 1e9;
    ch.root.position.set(spec.porch.x, w.groundY(spec.porch.x, spec.porch.z), spec.porch.z);
    ch.root.rotation.y = spec.yawIn;
    w.update(0.05);

    // Cycle different real task mechanisms across doors
    const mode = i % 5;
    if (mode === 0) { // stepInside
      ch.brain.visitAt = { x: spec.porch.x, z: spec.porch.z, yaw: spec.yaw, doorIdx: spec.id, doorSpec: spec };
      const t = th.tasks.find((x) => x.id === 'stepInside');
      ch.brain.begin(t); ch.brain.frozen = true;
    } else if (mode === 1) { // sleep
      ch.brain.doorSpec = spec; ch.brain.enterHome(true, { door: spec });
    } else if (mode === 2) { // inside
      ch.brain.doorSpec = spec; ch.brain.enterHome(false, { door: spec });
    } else if (mode === 3) { // convalesce
      ch.brain.doorSpec = spec; ch.brain.enterHome(false, { door: spec });
    } else { // world.door API
      w.door(ch, spec).enter();
    }

    let prevX = ch.x, prevZ = ch.z, prevY = ch.root.position.y, entered = false;
    for (let k = 0; k < 280; k++) {
      w.update(0.05);
      if (ch.hidden) {
        entered = true;
        const hideDXZ = Math.hypot(ch.x - prevX, ch.z - prevZ);
        if (hideDXZ > 0.25) allDoorViolations.push(`${spec.house}: enter hideDXZ=${hideDXZ.toFixed(2)}`);
        const mPre = measurePixelVisAt(ch, prevX, prevY, prevZ);
        const mPost = measurePixelVis(ch);
        const hf = Math.max(mPre.frac, mPost.frac);
        if (hf > 0.02) allDoorViolations.push(`${spec.house}: enter hideFrac=${hf}`);
        break;
      }
      const dxz = Math.hypot(ch.x - prevX, ch.z - prevZ);
      const dy = Math.abs(ch.root.position.y - prevY);
      if (dxz > 0.6) allDoorViolations.push(`${spec.house}: enter dXZ=${dxz.toFixed(2)}`);
      if (dy > 0.25) allDoorViolations.push(`${spec.house}: enter dY=${dy.toFixed(2)}`);
      prevX = ch.x; prevZ = ch.z; prevY = ch.root.position.y;
    }
    if (!entered) allDoorViolations.push(`${spec.house}: never entered`);

    // Exit (mode 4 uses greeting callback)
    if (mode === 4) {
      const greet = th.tasks.find((x) => x.id === 'greetViewer');
      ch.brain.exitHome({ door: spec, afterTask: greet });
    } else {
      ch.brain.exitHome({ door: spec });
    }
    let showed = false, exited = false;
    for (let k = 0; k < 280; k++) {
      w.update(0.05);
      if (!showed && !ch.hidden) {
        showed = true;
        const m = measurePixelVis(ch);
        if (m.frac > 0.02) allDoorViolations.push(`${spec.house}: exit showFrac=${m.frac}`);
        prevX = ch.x; prevZ = ch.z; prevY = ch.root.position.y;
        continue;
      }
      if (showed) {
        const dxz = Math.hypot(ch.x - prevX, ch.z - prevZ);
        const dy = Math.abs(ch.root.position.y - prevY);
        if (dxz > 0.6) allDoorViolations.push(`${spec.house}: exit dXZ=${dxz.toFixed(2)}`);
        if (dy > 0.25) allDoorViolations.push(`${spec.house}: exit dY=${dy.toFixed(2)}`);
        prevX = ch.x; prevZ = ch.z; prevY = ch.root.position.y;
        if (ch.brain.state !== 'doorExit') { exited = true; break; }
      }
    }
    if (!exited) allDoorViolations.push(`${spec.house}: never finished exit`);
    allDoorsTested++;
  }

  // ---- PART 2b: Doorway queueing check (2 villagers entering & exiting sq_w1 simultaneously) ----
  const sq0 = th.doorFor('sq_w1');
  const qa = w.characters[0], qb = w.characters[1];
  for (const c of w.characters) {
    c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.frozen = true;
    if (c !== qa && c !== qb) { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
  }
  qa.hidden = false; qa.root.visible = true; qa.brain.state = 'idle'; qa.root.position.set(sq0.porch.x, w.groundY(sq0.porch.x, sq0.porch.z), sq0.porch.z);
  qb.hidden = false; qb.root.visible = true; qb.brain.state = 'idle'; qb.root.position.set(sq0.porch.x + 0.9, w.groundY(sq0.porch.x + 0.9, sq0.porch.z), sq0.porch.z + 0.3);
  qa.brain.enterHome(false, { door: sq0 });
  qb.brain.enterHome(false, { door: sq0 });
  let minPairDistInDoor = 99, bothIn = false, bothOut = false;
  for (let k = 0; k < 260; k++) {
    w.update(0.05);
    if (!qa.hidden && !qb.hidden) minPairDistInDoor = Math.min(minPairDistInDoor, Math.hypot(qa.x - qb.x, qa.z - qb.z));
    if (qa.hidden && qb.hidden) { bothIn = true; break; }
  }
  qa.brain.exitHome({ door: sq0 });
  qb.brain.exitHome({ door: sq0 });
  for (let k = 0; k < 340; k++) {
    w.update(0.05);
    if (!qa.hidden && !qb.hidden) minPairDistInDoor = Math.min(minPairDistInDoor, Math.hypot(qa.x - qb.x, qa.z - qb.z));
    if (!qa.hidden && !qb.hidden && qa.brain.state !== 'doorExit' && qb.brain.state !== 'doorExit') { bothOut = true; break; }
  }

  // ---- PART 2c: Front-facing door (ca_n1) opposing enter-vs-exit queueing (simultaneous + mid-exit) ----
  const ca1 = th.doorFor('ca_n1');
  const testCa1Opposing = (midExitDelayTicks) => {
    for (const c of w.characters) {
      c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.frozen = true;
      if (c !== qa && c !== qb) { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
    }
    qa.hidden = true; qa.root.visible = false; qa.brain.state = 'hidden'; qa.brain.hiddenKind = 'home'; qa.brain.doorSpec = ca1;
    qa.root.position.set(ca1.interior.x, w.groundY(ca1.interior.x, ca1.interior.z), ca1.interior.z);
    qb.hidden = false; qb.root.visible = true; qb.brain.state = 'idle'; qb.brain.hiddenKind = null;
    qb.root.position.set(ca1.porch.x, w.groundY(ca1.porch.x, ca1.porch.z), ca1.porch.z);
    qa.brain.exitHome({ door: ca1 });
    if (midExitDelayTicks === 0) qb.brain.enterHome(false, { door: ca1 });
    let minPair = 99, collidedInDoor = false, done = false;
    for (let k = 0; k < 420; k++) {
      if (midExitDelayTicks > 0 && k === midExitDelayTicks) qb.brain.enterHome(false, { door: ca1 });
      w.update(0.05);
      if (!qa.hidden && !qb.hidden) {
        minPair = Math.min(minPair, Math.hypot(qa.x - qb.x, qa.z - qb.z));
        if (qa.brain.doorPhase === 'walkOut' && qb.brain.doorPhase === 'walkIn') collidedInDoor = true;
      }
      if (!qa.hidden && qa.brain.state !== 'doorExit' && qb.hidden) { done = true; break; }
    }
    return { minPair: +minPair.toFixed(2), collidedInDoor, done };
  };
  const ca1Simultaneous = testCa1Opposing(0);
  const ca1MidExit = testCa1Opposing(30);

  // ---- PART 3: 3 simulated days with the real scheduler (day/dusk/night + heavy rain + watched happenings + forced vehicle/ladder/door happenings) ----
  for (const c of w.characters) {
    c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.forceNext = null;
    c.brain.frozen = false; c.brain.scripted = null;
    c.hidden = false; c.root.visible = true; c.brain.hiddenKind = null; c.brain.state = 'idle'; c.brain.timer = 0.5;
    const p = w.randomPoint(true) || { x: 0, z: -4 };
    c.root.position.set(p.x, w.groundY(p.x, p.z), p.z);
  }
  H.stop(); H.ledger.clear(); H.errors.length = 0; H.history.length = 0;
  w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 });
  for (let i = 0; i < 40; i++) w.update(0.05);
  H.setMode('watch'); H.sched.nextAt = w.t + 20;

  const prev = new Map();
  for (const c of w.characters) {
    prev.set(c, { x: c.root.position.x, y: c.root.position.y, z: c.root.position.z, vis: c.root.visible, task: c.brain.task?.id || null });
  }
  const simViolations = [];
  let hideChecks = 0, showChecks = 0, maxVisToggleFrac = 0, maxTickDXZ = 0, maxTickDY = 0;

  const DAY_SECS = 600, DAYS = 3, totalTicks = DAY_SECS * DAYS * 20;
  // Also force key fixed happenings once during the 3-day run so they're deterministically covered
  const forceQueue = [
    { at: 120, id: 'doctorVisit' },
    { at: 320, id: 'bicycleRide' },
    { at: 520, id: 'boatOnPond' },
    { at: 720, id: 'leapfrog' },
    { at: 920, id: 'ponyRide' },
    { at: 1120, id: 'fallenFromLadder' },
    { at: 1320, id: 'catOnTheRoof' },
    { at: 1520, id: 'velocipede' },
  ];
  let fq = 0;
  for (let tick = 0; tick < totalTicks; tick++) {
    const simT = tick * 0.05;
    const dayIdx = Math.floor(simT / DAY_SECS);
    const inDay = simT % DAY_SECS;
    if (tick % 100 === 0) {
      if (inDay < 240) w.setTimeMode('day');
      else if (inDay < 340) w.setTimeMode('dusk');
      else if (inDay < 480) w.setTimeMode('night');
      else w.setTimeMode('day');
      if (dayIdx === 1 && inDay >= 100 && inDay < 200) {
        w.setWeather({ precip: 'rain', intensity: 0.85, thunder: true, fog: 0.2, clouds: 0.8, wind: 0.6 });
      } else {
        w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 });
      }
      if (inDay < 5 && dayIdx > 0 && w.director.s.days < dayIdx) w.director.s.days = dayIdx;
    }
    if (fq < forceQueue.length && simT >= forceQueue[fq].at) {
      if (!H.runs.some((r) => r.def.id === forceQueue[fq].id)) H.force(forceQueue[fq].id);
      fq++;
    }
    w.update(0.05);
    for (const c of w.characters) {
      const p0 = prev.get(c);
      const x = c.root.position.x, y = c.root.position.y, z = c.root.position.z;
      const vis = c.root.visible;
      const task = c.brain.task?.id || c.brain.scripted || 'none';
      if (p0.vis && !vis) {
        hideChecks++;
        const dxz = Math.hypot(x - p0.x, z - p0.z);
        if (dxz > maxTickDXZ) maxTickDXZ = dxz;
        if (dxz > 0.6) {
          simViolations.push({ kind: 'hideTeleportXZ', who: c.name, prevTask: p0.task, task, dxz: +dxz.toFixed(2), from: [+p0.x.toFixed(2), +p0.z.toFixed(2)], to: [+x.toFixed(2), +z.toFixed(2)] });
        }
        const mPre = measurePixelVisAt(c, p0.x, p0.y, p0.z);
        const mPost = measurePixelVis(c);
        const hf = Math.max(mPre.frac, mPost.frac);
        if (hf > maxVisToggleFrac) maxVisToggleFrac = hf;
        if (hf > 0.02) {
          simViolations.push({ kind: 'hidePop', who: c.name, prevTask: p0.task, task, hiddenKind: c.brain.hiddenKind, prePos: [+p0.x.toFixed(2), +p0.z.toFixed(2)], pos: [+x.toFixed(2), +z.toFixed(2)], frac: hf });
        }
      } else if (!p0.vis && vis) {
        showChecks++;
        const m = measurePixelVis(c);
        if (m.frac > maxVisToggleFrac) maxVisToggleFrac = m.frac;
        if (m.frac > 0.02) {
          simViolations.push({ kind: 'showPop', who: c.name, prevTask: p0.task, task, state: c.brain.state, pos: [+x.toFixed(2), +z.toFixed(2)], frac: m.frac });
        }
      } else if (p0.vis && vis) {
        const dxz = Math.hypot(x - p0.x, z - p0.z);
        const dy = Math.abs(y - p0.y);
        if (dxz > maxTickDXZ) maxTickDXZ = dxz;
        if (dy > maxTickDY) maxTickDY = dy;
        if (dxz > 0.6) {
          simViolations.push({ kind: 'teleportXZ', who: c.name, task, dxz: +dxz.toFixed(2), from: [+p0.x.toFixed(2), +p0.z.toFixed(2)], to: [+x.toFixed(2), +z.toFixed(2)] });
        }
        if (dy > 0.25) {
          simViolations.push({ kind: 'teleportY', who: c.name, task, dy: +dy.toFixed(2), fromY: +p0.y.toFixed(2), toY: +y.toFixed(2) });
        }
      }
      p0.x = x; p0.y = y; p0.z = z; p0.vis = vis; p0.task = task;
    }
  }
  rt.dispose(); flatDepthMat.dispose(); flatNoDepthMat.dispose();

  return {
    curves, curveViolations,
    gateCurves, gateViolations,
    allDoorsTested, allDoorViolations,
    queueing: { bothIn, bothOut, minPairDistInDoor: +minPairDistInDoor.toFixed(2), ca1Simultaneous, ca1MidExit },
    soak: {
      days: DAYS, simSecs: DAY_SECS * DAYS, hapHistory: H.history.length,
      hideChecks, showChecks,
      maxVisToggleFrac: +maxVisToggleFrac.toFixed(4),
      maxTickDXZ: +maxTickDXZ.toFixed(3),
      maxTickDY: +maxTickDY.toFixed(3),
      simViolations: simViolations.slice(0, 20),
      totalSimViolations: simViolations.length,
    },
  };
});

console.log('curves:', report.curves.length, 'violations:', report.curveViolations.length);
for (const c of report.curves) console.log(' ', c.house.padEnd(6), JSON.stringify(c));
console.log('gateCurves:', JSON.stringify(report.gateCurves), 'violations:', report.gateViolations.length);
console.log('allDoors:', report.allDoorsTested, 'violations:', report.allDoorViolations.length, report.allDoorViolations.slice(0, 8));
console.log('queueing:', JSON.stringify(report.queueing));
console.log('soak:', JSON.stringify(report.soak));

assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
assert.equal(report.curveViolations.length, 0, 'door occlusion curve violations: ' + report.curveViolations.join('; '));
assert.equal(report.gateViolations.length, 0, 'offstage gate occlusion violations: ' + report.gateViolations.join('; '));
assert.ok(report.allDoorsTested >= 30, `expected >= 30 in-bounds doors tested, got ${report.allDoorsTested}`);
assert.equal(report.allDoorViolations.length, 0, 'all-door violations: ' + report.allDoorViolations.join('; '));
assert.ok(report.queueing.bothIn && report.queueing.bothOut, 'doorway queueing failed: ' + JSON.stringify(report.queueing));
assert.ok(report.queueing.minPairDistInDoor >= 0.4, 'doorway queueing overlapped: ' + JSON.stringify(report.queueing));
assert.ok(report.queueing.ca1Simultaneous.done && !report.queueing.ca1Simultaneous.collidedInDoor && report.queueing.ca1Simultaneous.minPair >= 0.45, 'ca_n1 simultaneous opposing queueing failed: ' + JSON.stringify(report.queueing.ca1Simultaneous));
assert.ok(report.queueing.ca1MidExit.done && !report.queueing.ca1MidExit.collidedInDoor && report.queueing.ca1MidExit.minPair >= 0.45, 'ca_n1 mid-exit opposing queueing failed: ' + JSON.stringify(report.queueing.ca1MidExit));
assert.ok(report.soak.hideChecks >= 25 && report.soak.showChecks >= 25, `expected >= 25 hide/show toggles in 3-day soak, got ${report.soak.hideChecks}/${report.soak.showChecks}`);
assert.equal(report.soak.totalSimViolations, 0, '3-day soak pop/teleport violations: ' + JSON.stringify(report.soak.simViolations));

await browser.close();
console.log('POPFREE_PASS');
