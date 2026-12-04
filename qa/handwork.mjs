// Hands on the real work. Runs the REAL errands for one villager and measures, frame by frame while the work is going on,
// how far each hand is from the surface of the thing being worked:
//   rollSnowball  hands on the ball they push          snowman  hands on the base they are packing
//   buildProject  hands on the wall they are raising   plantSapling  hands down at the soil
// and that nothing goes non-finite. A hand that hangs at the side or floats a hand-width off the work fails.
//   node qa/handwork.mjs
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto((process.env.MW_URL || 'http://127.0.0.1:5173/') + '?sensors=0&live=0&post=0', { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 90000 });
const r = await p.evaluate(async () => {
  const THREE = await import('three');
  const mw = window.__mw, w = mw.world, up = w.update.bind(w); w.update = () => {}; w.render = () => {};
  w.director.nextEventIn = 1e9; w.setTimeMode('day'); w.settleHour(); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 });
  for (const c of w.characters) if (c.name !== 'Kai') { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
  const ch = w.characters.find((c) => c.name === 'Kai'); ch.hidden = false; ch.root.visible = true; ch.brain.hiddenKind = null;
  const th = w.theme, T = (id) => th.tasks.find((t) => t.id === id), P = th.props;
  const pos = (o) => o.getWorldPosition(new THREE.Vector3());
  const finite = () => { let ok = true; ch.model.traverse((o) => { if (o.isBone && !Number.isFinite(o.quaternion.x + o.quaternion.w)) ok = false; }); return ok; };
  const reset = () => { ch.brain.endTask?.(); ch.brain.state = 'idle'; ch.brain.timer = 0.1; ch.brain.cmd = false; ch.pose = 'idle'; for (let i = 0; i < 12; i++) up(0.05); };
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const out = {};
  const sample = (id, secs, gap, work) => {
    reset(); const ok = work.start(); const d = []; let finiteOk = true;
    for (let t = 0; t < secs && (ch.brain.task || t < 1); t += 0.05) { up(0.05); const g = work.gap(); if (g) d.push(...g); finiteOk = finiteOk && finite(); }   // only frames where the work is going on count (the walk there is not the work)
    out[id] = { started: ok !== false, task: ch.brain.task?.id || null, n: d.length, med: med(d) == null ? null : +med(d).toFixed(3), p90: d.length ? +[...d].sort((a, b) => a - b)[Math.floor(d.length * 0.9)].toFixed(3) : null, finite: finiteOk };
  };
  // rolling: gap = distance from each hand to the ball's surface
  P.village.state.folkReadyAt = 0; ch.root.position.set(-6, 0, 3);
  sample('roll', 40, 0.12, { start: () => ch.brain.begin(T('rollSnowball')), gap: () => { const m = ch.brain.st?.ball; if (!m || !ch.brain.st.rolled || ch.brain.st.rolled < 1) return null; const C = m.position, r = m.scale.x; return [pos(ch.bones.handL), pos(ch.bones.handR)].map((h) => Math.max(0, h.distanceTo(C) - r)); } });
  // packing the snow person: hand-to-base distance (base: radius 0.71 around the group, centre y 0.68)
  reset(); P.snowman.set(0.5); const s = th.spots.snowman[0]; ch.root.position.set(s.x, 0, s.z); ch.root.rotation.y = s.yaw;
  sample('snowman', 6, 0.12, { start: () => ch.brain.begin(T('snowman')), gap: () => { if (ch.brain.state !== 'perform') return null; const g = P.snowman.group.position, C = new THREE.Vector3(g.x, 0.68, g.z); const gp = [pos(ch.bones.handL), pos(ch.bones.handR)].map((h) => Math.max(0, h.distanceTo(C) - 0.71)); return [(gp[0] + gp[1]) / 2]; } });   // one number per frame (the mean of the two hands): one hand rests nearer than the other, and a median over BOTH hands' samples flips between the two clusters from run to run
  // raising a wall: hand-to-box distance (box = the structure's footprint, any height up to 1.4)
  const pr = P.projects; pr.state.work = 5; pr.state.today = 0; pr.state.day = -1; pr.refresh(false); const bd = pr.cur(); ch.root.position.set(bd.site.x + 4, 0, bd.site.z + 4);
  sample('build', 40, 0.15, { start: () => ch.brain.begin(T('buildProject')), gap: () => { if (ch.brain.state !== 'perform' || !ch.brain.st?.proj || ch.brain.st.t < 0.6 || ch.brain.st.done) return null; const o = bd.obs; const hs = [pos(ch.bones.handL), pos(ch.bones.handR)];
    return hs.map((h) => { if (o.x0 !== undefined) { const dx = Math.max(o.x0 - h.x, 0, h.x - o.x1), dz = Math.max(o.z0 - h.z, 0, h.z - o.z1); return Math.hypot(dx, dz, Math.max(0, h.y - 1.4)); } return Math.max(0, Math.hypot(h.x - o.x, h.z - o.z) - o.r); }); } });
  // planting: both hands down near the soil
  reset(); const dd = []; const planted0 = P.evo.plantedCount?.() ?? 0;
  sample('plant', 40, 0.2, { start: () => ch.brain.begin(T('plantSapling')), gap: () => { if (ch.brain.state !== 'perform' || !ch.brain.st || ch.brain.st.done || ch.brain.st.t === undefined || ch.brain.st.t < 0.6) return null; return [pos(ch.bones.handL).y, pos(ch.bones.handR).y]; } });
  out.plantedDelta = (P.evo.plantedCount?.() ?? 0) - planted0;
  return out;
});
console.log(JSON.stringify(r));
for (const k of ['roll', 'snowman', 'build', 'plant']) { assert.ok(r[k].started, k + ' never started'); assert.ok(r[k].finite, k + ' produced non-finite bones'); assert.ok(r[k].n > 20, `${k}: no work frames were measured (${JSON.stringify(r[k])})`); }
// (the hand bone sits ~0.10 m from the surface it is pressing, by design: the old `< 0.10` was a coin flip at equality)
assert.ok(r.roll.med < 0.12 && r.roll.p90 < 0.2, 'hands are not on the snowball: ' + JSON.stringify(r.roll));
assert.ok(r.snowman.med < 0.19 && r.snowman.p90 < 0.25, 'hands are not on the snow person: ' + JSON.stringify(r.snowman));
assert.ok(r.build.med < 0.16 && r.build.p90 < 0.3, 'hands are not on the wall going up: ' + JSON.stringify(r.build));
assert.ok(r.plant.med < 0.36, 'hands are not down at the soil: ' + JSON.stringify(r.plant));
assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
console.log('HANDWORK_PASS'); await b.close();
