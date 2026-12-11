// The Victorian town is a pre-rendered plate with the live world drawn on top, so the seams between them are what can go wrong:
//   1. the world builds from the plate files with no errors, 12 villagers, the camera is the fixed shift-lens window
//   2. REGISTRATION: the plate's depth map agrees with the engine's own idea of the street (cobble top = STREET_Y) at a spread of points
//   3. OCCLUSION: a villager behind a house is hidden by it, the same villager in the street is not (compared against an empty frame)
//   4. the clock tower shows the device's own local time (hands are live, the plate has none)
//   5. nobody stands inside anything solid in the plate, and everyone walks ON the cobbles, after a few minutes of real simulation
//   node qa/victorian.mjs         (needs the local server on :5173)
import assert from 'node:assert/strict';
import { installFixtureDrain } from './_fixture-drain.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
// post=0 keeps the pixel-exact depth-occlusion diff free of bloom/tilt-shift bleed and keeps the 12+ min soak fast under SwiftShader;
// default post=2 Victorian rendering is gated by qa/boot.mjs, qa/kiosk.mjs, qa/camera-lock.mjs, qa/smoke.mjs, qa/look-check.mjs, qa/legibility.mjs, and qa/visual.mjs.
const URL = (process.env.MW_URL || 'http://127.0.0.1:5173/') + '?theme=victorian&sensors=0&live=0&post=0';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.addInitScript(installFixtureDrain);
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(m.text().slice(0, 200)); });
await p.goto(URL, { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length >= 12, null, { timeout: 120000 });

// ---- 1. it built, and the camera is the fixed window
const boot = await p.evaluate(() => { const w = window.__mw.world; w._camera(); return { id: w.theme.id, cam: [w.camera.position.x, w.camera.position.y, w.camera.position.z], q: w.camera.quaternion.toArray(), fov: w.camera.fov }; });
assert.equal(boot.id, 'victorian'); assert.deepEqual(boot.cam, [0, 17, 56], 'camera is not the plate camera');
assert.ok(boot.q.every((v, i) => Math.abs(v - [0, 0, 0, 1][i]) < 1e-9), 'the shift-lens camera must not be tilted');
console.log('boot', JSON.stringify(boot));

// ---- 2. registration: where the plate says the street is vs where the engine says the street is
const reg = await p.evaluate(async () => {
  const w = window.__mw.world, cam = w.camera; cam.updateMatrixWorld(true);
  const img = new Image(); img.src = './assets/victorian/depth.png'; await img.decode();
  const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; const g = cv.getContext('2d'); g.drawImage(img, 0, 0); const px = g.getImageData(0, 0, cv.width, cv.height).data;
  const STREET_Y = w.theme.groundY(0, 0), out = [];
  for (const x of [-1.0, 0.9]) for (const z of [-3, -5, -8, -10, -13, -16, -19, -23, -27, -31, -42, -50, -62]) {
    const v = cam.position.clone().set(x, STREET_Y, z).project(cam);
    const sx = Math.round((v.x * 0.5 + 0.5) * (cv.width - 1)), sy = Math.round((-v.y * 0.5 + 0.5) * (cv.height - 1)), i = (sy * cv.width + sx) * 4;
    const dRef = cam.position.z - z, err = 0.5 + (px[i] / 255 + px[i + 1] / 255 / 255) * 219.5 - dRef;
    // far away one picture pixel spans a lot of street (a shallow view of the ground): measure the error in PIXELS, not metres
    const tv = w.theme.view, pixM = (tv.frameH * (dRef / (tv.pos[2] - tv.target[2]))) / img.height, perPx = pixM * dRef / (cam.position.y - STREET_Y);
    out.push(+(err / perPx).toFixed(2));
  }
  return { out, groundY: STREET_Y };
});
const errsAbs = reg.out.map(Math.abs).sort((a, b) => a - b), med = errsAbs[Math.floor(errsAbs.length / 2)], good = errsAbs.filter((e) => e < 2.0).length;
console.log('registration median error', med, 'px;', good, 'of', errsAbs.length, 'points within 2 px');
assert.ok(med < 1.0, `the plate's street is ${med} picture pixels away from the engine's street (median) - villagers would float or sink`);
assert.ok(good >= 0.8 * errsAbs.length, `only ${good}/${errsAbs.length} street points register within 2 px`);

// ---- 3. occlusion: villager behind a house must not show; the same one in the street must
await p.evaluate(() => { const w = window.__mw.world; w.update = () => {}; for (const c of w.characters) { c.root.visible = false; } w.scene.updateMatrixWorld(true); });
const shot = async (name, place) => {
  const info = await p.evaluate((place) => {
    const w = window.__mw.world, ch = w.characters[0]; ch.root.visible = !!place;
    if (place) { ch.root.position.set(place[0], w.theme.groundY(0, 0), place[1]); ch.root.rotation.y = 0; }
    w.scene.updateMatrixWorld(true); w.scene.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.update(); }); w.render();
    if (!place) return null;
    const cam = w.camera; const head = ch.root.position.clone(); const feet = head.clone(), top = head.clone(); top.y += 1.0;
    const pr = (v) => { const q = v.clone().project(cam); return [(q.x * 0.5 + 0.5) * w.renderer.domElement.width, (-q.y * 0.5 + 0.5) * w.renderer.domElement.height]; };
    return { feet: pr(feet), top: pr(top) };
  }, place);
  await p.waitForTimeout(300); const file = `/home/mm/.cache/tmp/vic-occ-${name}.png`; fs.writeFileSync(file, await p.screenshot()); return { file, info };
};
const empty = await shot('empty', null);
const where = await p.evaluate(async () => {            // 3.5 m behind the middle of the first house on the square, seen from the camera: the house must hide the villager
  const lay = await (await fetch('./assets/victorian/layout.json')).json(), r = lay.rects.find((q) => q.name === lay.home), cx = (r.x0 + r.x1) / 2, cz = -(r.y0 + r.y1) / 2;
  const cam = window.__mw.world.camera.position, dx = cx - cam.x, dz = cz - cam.z, L = Math.hypot(dx, dz);
  return [cx + dx / L * 3.5, cz + dz / L * 3.5];
});
const behind = await shot('behind', where);
const street = await shot('street', [-1.4, 4.2]);        // standing in the square near the viewer, in front of everything
const diff = (a, b, box) => JSON.parse(execFileSync('python3', ['-I', '-c', `
import json,sys
from PIL import Image
import numpy as np
a=np.asarray(Image.open(sys.argv[1]).convert('RGB'),dtype=float); b=np.asarray(Image.open(sys.argv[2]).convert('RGB'),dtype=float)
x0,y0,x1,y1=[int(v) for v in sys.argv[3:7]]; d=np.abs(a-b).sum(axis=2)[max(0,y0):y1, max(0,x0):x1]
print(json.dumps({'changed': int((d>40).sum()), 'area': int(d.size)}))`, a, b, ...box.map(String)]).toString());
const boxOf = (s) => { const [fx, fy] = s.info.feet, [tx, ty] = s.info.top, h = Math.abs(fy - ty); return [Math.min(fx, tx) - h * 0.5, Math.min(fy, ty) - 4, Math.max(fx, tx) + h * 0.5, Math.max(fy, ty) + 4].map(Math.round); };
const dBehind = diff(empty.file, behind.file, boxOf(behind)), dStreet = diff(empty.file, street.file, boxOf(street));
console.log('occlusion: behind the house changed', JSON.stringify(dBehind), '| in the street changed', JSON.stringify(dStreet));
assert.ok(dStreet.changed > 40, `a villager in the street should be visible (${JSON.stringify(dStreet)})`);
assert.ok(dBehind.changed < 6, `a villager behind a house must be hidden by it (${JSON.stringify(dBehind)} pixels differ from the empty frame)`);

// ---- 4. the clock: hands show the device's own local time
const clock = await p.evaluate(() => { const c = window.__mw.world.theme.props.clock; return { ...c.read(), now: new Date().toString() }; });
const now = new Date(), nowMin = (now.getHours() % 12) * 60 + now.getMinutes(), shown = Math.round(clock.hour * 60 + clock.min), dm = Math.min(Math.abs(shown - nowMin), 720 - Math.abs(shown - nowMin));
console.log('clock shows', clock.hour, 'h', clock.min, 'min; device', now.toTimeString().slice(0, 5));
assert.ok(dm <= 2, `the clock tower is ${dm} minutes off the device clock`);

// ---- 5. five simulated minutes: nobody inside a building, nobody off the cobbles, no page errors
await p.evaluate(() => { delete window.__mw.world.update; });
const sim = await p.evaluate(() => {
  const w = window.__mw.world; w.setTimeMode('dusk'); const bad = [], rects = w.theme.obstacles, minY = w.theme.groundY(0, 0);
  // (a builder may lean right up against the wall they are working on, so "inside" means more than a hand's depth into it;
  //  a villager physically traversing a doorway is allowed ONLY inside that exact door's own house rect, and a far-gate
  //  traveller walking behind the church facade is allowed ONLY inside the church rect on the far walkway)
  const inside = (c, ch) => {
    const doorHouse = (ch.brain.state === 'doorEnter' || ch.brain.state === 'doorExit') ? ch.brain.doorSpec?.house : null;
    const farChurch = c.z < -88 && c.x > -3.9 && c.x < 0.5;
    return rects.some((o) => {
      if (o.soft) return false;
      if (o.type === 'rect') {
        if (doorHouse && o.name === doorHouse) return false;
        if (farChurch && o.name === 'church') return false;
        return c.x > o.x0 + 0.2 && c.x < o.x1 - 0.2 && c.z > o.z0 + 0.2 && c.z < o.z1 - 0.2;
      }
      return Math.hypot(c.x - o.x, c.z - o.z) < o.r - 0.2;
    });
  };
  let samples = 0, maxTravel = 0; const kinds = new Set(), areas = new Set();
  const area = (x, z) => (x < -12 && z > -28 ? 'green' : x > 12 && z > -28 ? 'market' : z < -34 ? 'uptown' : Math.abs(x) <= 12 && z > -16 ? 'square' : 'streets');
  for (let t = 0; t < 6000; t++) {
    w.update(0.05);
    if (t % 20) continue;
    for (const c of w.characters) { if (c.hidden || c.brain.state === 'away') continue; samples++; if (c.brain.state === 'travel') maxTravel = Math.max(maxTravel, c.brain.travelT); if (c.brain.task?.id) kinds.add(c.brain.task.id); const p = c.root.position; areas.add(area(p.x, p.z));
      if (inside({ x: p.x, z: p.z }, c)) bad.push(['inside', c.name, +p.x.toFixed(2), +p.z.toFixed(2), c.brain.task?.id]);
      if (p.y < minY - 0.04 || p.y > minY + 0.5) bad.push(['height', c.name, +p.y.toFixed(2), c.brain.task?.id]); }
  }
  return { bad: bad.slice(0, 6), nBad: bad.length, samples, tasks: [...kinds].sort(), areas: [...areas].sort(), maxTravel: Math.round(maxTravel) };
});
console.log('sim', JSON.stringify(sim));
assert.ok(sim.maxTravel < 110, `somebody walked for ${sim.maxTravel} s on one errand - stuck on the way?`);
assert.equal(sim.nBad, 0, 'villagers in solid places / off the street: ' + JSON.stringify(sim.bad));
assert.ok(sim.tasks.length >= 8, 'the village should be doing a spread of things, saw ' + sim.tasks.join(','));
assert.ok(sim.areas.length >= 4, 'people should use the whole town (square, green, market, streets), but only ' + sim.areas.join(',') + ' saw anyone');

// ---- 6. the living layer: snow remembers, the wall clock has appointments, stories unfold through props
const living = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme, P = th.props, T = P.trample, dir = w.director, out = {};
  const realNow = dir.nowFn;                                                  // the test sets a fake wall clock and must put the real one back
  w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 });
  // (a) the snow remembers: five minutes of everyone walking about left paths (the earlier sim already ran) and they are concentrated, not smeared
  out.trample = { mean: +T.mean().toFixed(4), gini: +T.gini().toFixed(2), maxCell: +T.data.reduce((m, v) => (v > m ? v : m), 0).toFixed(2) };
  const before = T.mean(); T.decay(3600, 1); out.snowfallCut = +(1 - T.mean() / before).toFixed(2);
  w.update(0.05); for (let i = 0; i < 700; i++) w.update(0.05);                                  // long enough for the 30 s save
  out.saved = (localStorage.getItem('mw-trample-v1') || '').length;
  // (b) appointments: Sunday 18:05 the village gathers at the fire; Monday 07:50 Nana feeds the birds
  const names = (ids, secs, setup) => { const seen = new Map(); for (let t = 0; t < secs * 20; t++) { w.update(0.05); if (t % 20) continue; for (const c of w.characters) { const id = c.brain.task?.id; if (id && ids.includes(id)) { (seen.get(c.name) || seen.set(c.name, new Set()).get(c.name)).add(id); } } } return [...seen.keys()]; };
  window.__mwDrain();
  w.setTimeMode('dusk'); dir.nowFn = () => new Date(2026, 11, 6, 18, 5, 0); for (const c of w.characters) { c.brain.endTask?.(); c.brain.state = 'idle'; c.brain.timer = 0.1; }
  out.sundayAtFire = names(['warm', 'cocoa', 'roast'], 240).length;
  w.setTimeMode('day'); dir.nowFn = () => new Date(2026, 11, 7, 7, 52, 0); dir.nextEventIn = 1e9;
  // everyone free at 07:52: no chain left over from the blocks above (a next snowman piece, the skating that follows putting skates on)
  // and no gust or visitor halfway through. Before this the check missed when Nana was still mid-snowman or on skates from the Sunday block.
  window.__mwDrain();
  for (const c of w.characters) { c.brain.forceNext = null; c.brain.revenge = null; c.brain.endTask?.(); c.brain.state = 'idle'; c.brain.timer = 0.1; c.hidden = false; c.root.visible = true; }
  const nanaC = w.characters.find((c) => c.name === 'Nana'), skateOff = th.tasks.find((t) => t.id === 'skateOff');
  if (nanaC?.skatesOn && skateOff) { nanaC.brain.timer = 1e9; nanaC.brain.begin(skateOff); for (let t = 0; t < 60 * 20 && nanaC.skatesOn; t++) w.update(0.05); nanaC.brain.forceNext = null; nanaC.brain.endTask?.(); nanaC.brain.state = 'idle'; nanaC.brain.timer = 0.1; }   // she takes them off the proper way first
  out.nanaBirds = names(['bird-feeding'], 200).includes('Nana');
  dir.nextEventIn = 20;
  dir.nowFn = () => new Date(2026, 11, 7, 13, 0, 0);
  // (c) the soup story: Bram keeps in, neighbours carry bowls to the step, the stack grows
  // drain first, THEN start the story: a drain that runs after it lets the neighbours deliver the day's two bowls (the cap) before the window being measured opens
  const day = dir.state.days || 0; window.__mwDrain(); P.arcs.active = [{ id: 'soup', start: day - 1, gave: {}, meetings: 0, count: 0 }];
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.state = 'idle'; c.brain.timer = 0.1; c.hidden = false; c.root.visible = true; }
  const seen = {}; for (let t = 0; t < 20 * 420; t++) { w.update(0.05); if (t % 20) continue; for (const c of w.characters) { const id = c.brain.task?.id; if (id === 'convalesce' || id === 'bringSoup') seen[id] = (seen[id] || 0) + 1; } }
  const bram = w.characters.find((c) => c.name === 'Bram');
  out.soup = { seen, bowls: P.bowlStack.children.length, lamp: P.stepLamp.visible, bramHidden: bram.hidden, arc: P.arcs.active[0] && { count: P.arcs.active[0].count, gave: Object.keys(P.arcs.active[0].gave).length } };
  P.arcs.active[0].start = day - 5; for (let t = 0; t < 40; t++) w.update(0.05);
  out.soupEnds = { recovered: !!P.arcs.active[0]?.recovered, lamp: P.stepLamp.visible };
  // (d) the lantern story: the fourth meeting hangs it
  P.arcs.active = [{ id: 'lantern', start: day, meetings: 4, gave: {} }]; for (let t = 0; t < 40; t++) w.update(0.05);
  out.lantern = th.group.children.some((o) => o.userData?.halo);
  dir.nowFn = realNow; return out;
});
console.log('living', JSON.stringify(living));
assert.ok(living.trample.mean > 0.001 && living.trample.maxCell > 0.25, 'five minutes of life should have worn paths: ' + JSON.stringify(living.trample));
assert.ok(living.trample.gini > 0.5, 'the wear should be concentrated in paths, not smeared: ' + living.trample.gini);
assert.ok(living.snowfallCut >= 0.7, `an hour of heavy snowfall must smooth over at least 70% of the paths (${living.snowfallCut})`);
assert.ok(living.saved > 500, 'the trample map must be saved for the next visit');
assert.ok(living.sundayAtFire >= 6, `Sunday at six the village should gather at the fire (${living.sundayAtFire} did)`);
assert.ok(living.nanaBirds, 'Nana feeds the birds in the morning');
assert.ok((living.soup.seen.bringSoup || 0) >= 1 && living.soup.bowls >= 1 && living.soup.lamp, 'neighbours carry soup to Bram and the bowls pile up: ' + JSON.stringify(living.soup));
assert.ok((living.soup.seen.convalesce || 0) >= 1 || living.soup.bramHidden, 'Bram keeps indoors while poorly');
assert.ok(living.soupEnds.recovered && !living.soupEnds.lamp, 'the story ends: Bram is up again and the step lamp goes out: ' + JSON.stringify(living.soupEnds));
assert.ok(living.lantern, 'the fourth meeting hangs the lantern');


// ---- 7. legibility at a modest screen: villagers in the middle of the action must stay big enough to read (1366 x 768), and the plate must carry its cobble mask
await p.setViewportSize({ width: 1366, height: 768 }); await p.waitForTimeout(600);
const leg = await p.evaluate(async () => {
  const w = window.__mw.world, THREE = window.__mw.THREE; w.resize(); w.setTimeMode('day'); for (let i = 0; i < 400; i++) w.update(0.05);
  const hs = [], R = w.renderer.domElement, lay = await (await fetch('./assets/victorian/layout.json')).json();
  for (const c of w.characters) {
    if (c.hidden) continue; const z = c.root.position.z, x = c.root.position.x; if (z < -32 || z > 12 || Math.abs(x) > 24) continue;
    const box = new THREE.Box3().setFromObject(c.root); const top = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2).project(w.camera), bot = new THREE.Vector3(top.x * 0 + (box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2).project(w.camera);
    hs.push(Math.abs(top.y - bot.y) * 0.5 * R.height);
  }
  hs.sort((a, b) => a - b); return { n: hs.length, med: hs.length ? +hs[hs.length >> 1].toFixed(1) : 0, min: hs.length ? +hs[0].toFixed(1) : 0, slabs: (lay.slabs || []).length };
});
console.log('legibility', JSON.stringify(leg));
assert.ok(leg.n >= 4 && leg.med >= 22, `villagers in the middle of the action are too small to read at 1366x768 (median ${leg.med} px, ${leg.n} measured)`);
assert.ok(leg.slabs >= 6, 'layout.json must list the cobbled slabs (the snow-wear overlay is masked with them)');


// ---- 8. how people look and move: never the bind pose (T-pose), never through furniture, real conversations, errands with a purpose, snow-people built by hand
await p.setViewportSize({ width: 800, height: 450 }); await p.waitForTimeout(300);
const motion = await p.evaluate(() => {
  const w = window.__mw.world, THREE = window.__mw.THREE, th = w.theme, out = {};
  // A clamped, paused sit-down action still poses the skeleton at full weight.
  // isRunning() excludes it and falsely labels a seated villager as a T-pose.
  const runW = (c) => { let s = 0; for (const a of c.actions.values()) if (a.isScheduled()) s += a.getEffectiveWeight(); return s; };
  // (a) every pose the town uses, entered from every other kind of pose, is a running animation 3 seconds later (the old LoopOnce bug dropped people into the bind pose)
  window.__mwDrain();
  const real = w.update; w.update = () => {};
  for (const c of w.characters) { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
  const kai = w.characters.find((c) => c.name === 'Kai'); kai.hidden = false; kai.root.visible = true; kai.brain.hiddenKind = null; kai.brain.state = 'idle'; kai.brain.timer = 1e9; kai.root.position.set(2, 0.05, -4);
  const poses = ['idle', 'sit', 'warm', 'look', 'talk', 'shrug', 'cocoa', 'read', 'crouch', 'decorate', 'poke', 'bow', 'shiver', 'checkWatch', 'carry', 'cheer', 'wave', 'dance'];
  const bad = [];
  for (const from of poses) for (const to of ['idle', 'look', 'talk', 'sit', 'read', 'shiver', 'warm']) {
    for (let i = 0; i < 24; i++) { kai.pose = from; kai.update(0.05); }
    for (let i = 0; i < 60; i++) { kai.pose = to; kai.update(0.05); }
    const s = runW(kai); if (s < 0.97) bad.push([from, to, +s.toFixed(2)]);
  }
  out.poseBad = bad.slice(0, 6); out.poseChecked = poses.length * 7;
  delete w.update;
  for (const c of w.characters) { c.hidden = false; c.root.visible = true; c.brain.state = 'idle'; c.brain.hiddenKind = null; c.brain.timer = 0.2; }
  // (b) twelve simulated minutes of everybody: nobody in the bind pose, nobody walking through a bench, how the time is spent
  w.setTimeMode('day'); const soft = th.obstacles.filter((o) => o.soft), tasks = {}, hid = { visits: 0 }; let bindFrames = 0, samples = 0, benchWalk = [], wanderish = 0;
  for (let i = 0; i < 12 * 60 * 20; i++) {
    w.update(0.05); if (i % 10) continue;
    for (const c of w.characters) {
      if (c.hidden) { if (c.brain.hiddenKind === 'home' && c.brain.task?.id === 'stepInside') hid.visits++; continue; }
      samples++; const id = c.brain.task?.id || c.brain.state; tasks[id] = (tasks[id] || 0) + 1; if (id === 'wander' || (id === 'idle' && c.brain.state === 'idle')) wanderish++;
      if (runW(c) < 0.9) bindFrames++;
      if (c.brain.state === 'travel') { const wp = c.brain.wps?.[c.brain.wpi], p = c.root.position;
        for (const o of soft) if (Math.hypot(p.x - o.x, p.z - o.z) < o.r - 0.12 && (!wp || Math.hypot(wp.x - o.x, wp.z - o.z) > o.r + 1.5) && benchWalk.length < 5) benchWalk.push([c.name, +p.x.toFixed(2), +p.z.toFixed(2), id]); }
    }
  }
  out.bindFrames = bindFrames; out.samples = samples; out.benchWalk = benchWalk; out.benches = soft.length / 3;
  out.visits = tasks.callOnNeighbour || 0; out.visitsInside = hid.visits; out.runs = tasks.marketRun || 0; out.toTown = tasks.toTown || 0; out.wanderShare = +(wanderish / samples).toFixed(3); out.tasks = Object.keys(tasks).length;
  return out;
});
console.log('motion', JSON.stringify(motion));
assert.equal(motion.poseBad.length, 0, 'these poses ended up in the bind pose (T-pose): ' + JSON.stringify(motion.poseBad));
assert.ok(motion.bindFrames <= motion.samples * 0.002, `${motion.bindFrames} of ${motion.samples} villager-samples were in the bind pose (T-pose)`);
assert.equal(motion.benchWalk.length, 0, 'villagers walked through a bench: ' + JSON.stringify(motion.benchWalk));
assert.ok(motion.benches >= 7, 'the benches must be solid for walkers (found ' + motion.benches + ')');
assert.ok(motion.visits >= 2 && motion.visitsInside >= 1, `people should call on neighbours and go in (calls ${motion.visits}, inside ${motion.visitsInside})`);
assert.ok(motion.runs >= 1, 'somebody should carry something from the market to a door');
assert.ok(motion.wanderShare < 0.32, `too much standing about / aimless wandering (${(motion.wanderShare * 100).toFixed(0)}% of the time)`);

// (c) a conversation: they walk up to each other, stop, face each other and talk for a good while, taking turns
const talk = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme, T = th.tasks.find((t) => t.id === 'chat'); w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 });
  // Clear all transient state left over from the 12-minute motion soak (micro-behaviors, reactions, revenge, skates, queued w._later notices, in-flight happenings, and any in-flight shed animation)
  window.__mwDrain(); th.props.happenings?.setMode('off');
  w._later = [];
  for (const c of w.characters) {
    c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.forceNext = null; c.brain.revenge = null; c.brain.cargo = null;
    if (c.skatesOn) c.setSkates(false);
    c.holdItem(null); w.release(c);
    c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9;
  }
  const shedSt = th.props.setpieces?.state, blow0 = shedSt?.nextBlow; w.director.nextEventIn = 1e9;
  if (shedSt) { shedSt.nextBlow = w.t + 1e6; if (shedSt.anim) shedSt.anim = null; }
  const A = w.characters.find((c) => c.name === 'Mara'), B = w.characters.find((c) => c.name === 'Otto');
  for (const [c, x, z] of [[A, -4, -6], [B, 6, -9]]) { c.hidden = false; c.root.visible = true; c.brain.hiddenKind = null; c.brain.state = 'idle'; c.brain.timer = 1e9; c.brain.frozen = true; c.root.position.set(x, 0.05, z); c.holdItem(null); c.pose = 'idle'; }
  const began = A.brain.begin(T); let together = 0, started = 0, ended = -1; const poses = new Set(), pitch = []; let dMin = 99, faceErr = [];
  for (let i = 0; i < 20 * 100; i++) {
    w.update(0.05); const linked = A.brain.state === 'perform' && B.brain.state === 'perform' && A.brain.partner === B;
    if (linked) { together += 0.05; if (!started) started = i; poses.add(A.pose + '/' + B.pose); pitch.push(A.lookPitch, B.lookPitch);
      const d = Math.hypot(A.x - B.x, A.z - B.z); dMin = Math.min(dMin, d); const ya = Math.atan2(B.x - A.x, B.z - A.z), yb = Math.atan2(A.x - B.x, A.z - B.z); const e = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
      faceErr.push(Math.max(e(A.root.rotation.y, ya), e(B.root.rotation.y, yb))); }
    else if (started && ended < 0) ended = i;
  }
  if (shedSt) shedSt.nextBlow = w.t + Math.max(30, (blow0 ?? w.t) - w.t); w.director.nextEventIn = 20;
  faceErr.sort((a, b) => a - b); const pa = [...poses]; const p01 = pitch.filter((v) => v > 0.1).length / Math.max(1, pitch.length);
  return { began, together: +together.toFixed(1), dMax: +dMin.toFixed(2), faceMed: faceErr.length ? +faceErr[faceErr.length >> 1].toFixed(2) : 9, kinds: pa.length, hasGesture: pa.some((x) => /shrug/.test(x)), hasTalk: pa.some((x) => /talk/.test(x)), nods: +p01.toFixed(2) };
});
console.log('talk', JSON.stringify(talk));
assert.equal(talk.began, true, 'chat must start cleanly');
assert.ok(talk.together >= 24, `a conversation should last a good while (they were together ${talk.together} s)`);
assert.ok(talk.dMax <= 2.0, `they should stand close enough to talk (${talk.dMax} m)`);
assert.ok(talk.faceMed <= 0.7, `they should face each other (${talk.faceMed} rad off)`);
assert.ok(talk.hasTalk && talk.hasGesture && talk.nods > 0.05, 'talking should show turns, a hand gesture and a nodding listener: ' + JSON.stringify(talk));

// (d) building a snow-person: scoop, carry, lift, press; every piece eases in (no popping), the hands are on the piece when it grows, the figure is finished after the last piece
const build = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme, f = th.props.folk[0], sm = f.sm, THREE = window.__mw.THREE, out = { jumps: 0, maxStep: 0, handFar: 0, stages: [] }, RAD = [0.21, 0.15, 0.11, 0.04, 0.12, 0.12];
  window.__mwDrain();
  sm.melt(); for (let i = 0; i < 400; i++) sm.update(0.1); f.by = null;
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.forceNext = null; c.brain.snowSite = null; c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
  const ch = w.characters.find((c) => c.name === 'Mara'); ch.hidden = false; ch.root.visible = true; ch.brain.hiddenKind = null; ch.brain.state = 'idle'; ch.brain.timer = 0.1; ch.brain.frozen = true; ch.root.position.set(f.x + 3.2, 0.05, f.z + 3.0);
  const pos = (o) => o.getWorldPosition(new THREE.Vector3()); const prev = new Map(); let last = 0;
  for (let t = 0; t < 20 * 150 && sm.stage < 6; t++) {
    if (ch.brain.state === 'idle' && !ch.brain.task) { const id = ch.brain.forceNext || 'snowScoop'; ch.brain.forceNext = null; ch.brain.begin(th.tasks.find((t) => t.id === id)); }   // (a frozen brain starts nothing by itself: the test starts each step the way the village would)
    w.update(0.05);
    for (const pt of sm.parts) { const s = pt.mesh.scale.x, p0 = prev.get(pt); if (p0 !== undefined) { const d = Math.abs(s - p0); out.maxStep = Math.max(out.maxStep, d); if (d > 0.14) out.jumps++; } prev.set(pt, s); }
    if (ch.brain.task?.id === 'snowPlace' && ch.brain.st.t > 0.9 && ch.brain.st.t < 1.2 && ch.brain.st.target) { const T = ch.brain.st.target, hs = [pos(ch.bones.handL), pos(ch.bones.handR)].map((h) => h.distanceTo(T)); out.handFar = Math.max(out.handFar, Math.min(...hs) - RAD[ch.brain.st.stage]); }
    if (sm.stage !== last) { last = sm.stage; out.stages.push([sm.stage, +w.t.toFixed(0)]); }
  }
  out.final = sm.stage; return out;
});
console.log('build', JSON.stringify(build));
assert.equal(build.final, 6, 'the snow-person should get finished by hand, piece by piece: ' + JSON.stringify(build.stages));
assert.equal(build.jumps, 0, `pieces must ease in, not pop (biggest single-frame change ${build.maxStep.toFixed(2)})`);
assert.ok(build.maxStep < 0.14, 'smooth growth: ' + build.maxStep);
assert.ok(build.handFar < 0.4, `the hands should be on the figure when a piece goes on (nearest hand ${build.handFar.toFixed(2)} m from its surface)`);

assert.equal(errs.length, 0, 'page errors: ' + errs.slice(0, 3).join(' | '));
await b.close();
console.log('VICTORIAN_OK'); console.log('VICTORIAN_PASS');
