// Hands on the real work in Victorian town. Runs REAL errands for one villager and measures, frame by frame while working,
// how far each hand is from the target being worked:
//   buildProject  hands on the greenhouse wall going up
//   snowPlace     hands on the snowman piece being placed
//   rebuild       both hands on the carried shed log
//   node qa/handwork.mjs          (needs the local server on :5173)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto((process.env.MW_URL || 'http://127.0.0.1:5173/') + '?sensors=0&live=0&post=0', { waitUntil: 'load' }); // post=0: pure hand-bone distance math
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
const r = await p.evaluate(async () => {
  const THREE = await import('three');
  const mw = window.__mw, w = mw.world, up = w.update.bind(w); w.update = () => {}; w.render = () => {};
  w.director.nextEventIn = 1e9; w.setTimeMode('day'); w.settleHour(); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 });
  const th = w.theme, T = (id) => th.tasks.find((t) => t.id === id), P = th.props;
  if (P.setpieces?.state) P.setpieces.state.nextBlow = 1e9;
  for (const c of w.characters) if (c.name !== 'Kai') { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
  const ch = w.characters.find((c) => c.name === 'Kai'); ch.hidden = false; ch.root.visible = true; ch.brain.hiddenKind = null;
  const pos = (o) => o.getWorldPosition(new THREE.Vector3());
  const finite = () => { let ok = true; ch.model.traverse((o) => { if (o.isBone && !Number.isFinite(o.quaternion.x + o.quaternion.w)) ok = false; }); return ok; };
  const reset = () => { ch.brain.endTask?.(); ch.brain.cancelMicro(); ch.brain.react = null; ch.brain.state = 'idle'; ch.brain.timer = 1e9; ch.brain.frozen = true; ch.brain.cmd = false; ch.pose = 'idle'; ch.holdItem(null); for (let i = 0; i < 12; i++) up(0.05); };
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const out = { theme: th.id };
  const sample = (id, secs, work) => {
    reset(); ch.brain.frozen = false; ch.brain.timer = 1e9; const ok = work.start(); const d = []; let finiteOk = true;
    for (let t = 0; t < secs && (ch.brain.task || ch.brain.scripted || t < 1); t += 0.05) { up(0.05); const g = work.gap(); if (g) d.push(...g); finiteOk = finiteOk && finite(); }
    out[id] = { started: ok !== false, task: ch.brain.task?.id || null, n: d.length, med: med(d) == null ? null : +med(d).toFixed(3), p90: d.length ? +[...d].sort((a, b) => a - b)[Math.floor(d.length * 0.9)].toFixed(3) : null, finite: finiteOk };
  };

  // 1) raising a wall (buildProject): hand-to-box distance
  const pr = P.projects; pr.state.work = 5; pr.state.today = 0; pr.state.day = -1; pr.refresh(false); const bd = pr.cur();
  ch.root.position.set(bd.site.x - 3.5, w.groundY(bd.site.x - 3.5, bd.site.z + 2), bd.site.z + 2);
  // buildProject is now a real fetch/stage/work routine (toolbox from the stand, timber, then hammer or saw): the hands are measured only
  // on the frames where the work IK is driving them (ch._toolPose is stamped with ch.t by hammerAt/sawAt), and the window covers the whole unit.
  sample('build', 110, {
    start: () => ch.brain.begin(T('buildProject')),
    gap: () => {
      if (!ch._toolPose || Math.abs(ch._toolPose.t - ch.t) > 0.06 || Math.hypot(ch.x - bd.site.x, ch.z - bd.site.z) > 6) return null;
      const o = bd.obs; const hs = [pos(ch.bones.handL), pos(ch.bones.handR)];
      return hs.map((h) => {
        if (o.x0 !== undefined) { const dx = Math.max(o.x0 - h.x, 0, h.x - o.x1), dz = Math.max(o.z0 - h.z, 0, h.z - o.z1); return Math.hypot(dx, dz, Math.max(0, h.y - 1.4)); }
        return Math.max(0, Math.hypot(h.x - o.x, h.z - o.z) - o.r);
      });
    },
  });

  // 2) snowPlace: hands on the snowman piece being pressed into place
  const f = P.folk[0]; f.sm.setStage(0); f.by = null;
  ch.root.position.set(f.x + 1.4, w.groundY(f.x + 1.4, f.z + 1.4), f.z + 1.4);
  const RAD = [0.21, 0.15, 0.11, 0.04, 0.12, 0.12];
  sample('snowPlace', 20, {
    start: () => { ch.brain.snowSite = f; f.by = ch; return ch.brain.begin(T('snowPlace')); },
    gap: () => {
      if (ch.brain.state !== 'perform' || !ch.brain.st?.target || ch.brain.st.t < 0.7 || ch.brain.st.t > 1.4) return null;
      const target = ch.brain.st.target, rad = RAD[ch.brain.st.stage] || 0.15;
      return [pos(ch.bones.handL), pos(ch.bones.handR)].map((h) => Math.max(0, h.distanceTo(target) - rad));
    },
  });

  // 3) rebuild: both hands on the shed log while carrying it back
  ch.brain.frozen = true; ch.brain.timer = 1e9;
  if (P.setpieces.state.standing) P.setpieces.poke.collapse();
  for (let i = 0; i < 40; i++) up(0.05); // finish fall animation while Kai stays frozen
  ch.root.position.set(P.shed.x + 4, w.groundY(P.shed.x + 4, P.shed.z + 4), P.shed.z + 4);
  sample('rebuild', 45, {
    start: () => ch.brain.begin(T('rebuild')),
    gap: () => {
      if (!ch.brain.st?.holding || !ch.item) return null;
      const ip = pos(ch.item);
      return [pos(ch.bones.handL).distanceTo(ip), pos(ch.bones.handR).distanceTo(ip)];
    },
  });

  return out;
});
console.log(JSON.stringify(r));
assert.equal(r.theme, 'victorian');
for (const k of ['build', 'snowPlace', 'rebuild']) {
  assert.ok(r[k].started, k + ' never started');
  assert.ok(r[k].finite, k + ' produced non-finite bones');
  assert.ok(r[k].n >= 10, `${k}: too few work frames measured (${JSON.stringify(r[k])})`);
}
assert.ok(r.build.med < 0.16 && r.build.p90 < 0.3, 'hands are not on the wall going up: ' + JSON.stringify(r.build));
assert.ok(r.snowPlace.med < 0.35 && r.snowPlace.p90 < 0.45, 'hands are not on the snowman piece: ' + JSON.stringify(r.snowPlace));
assert.ok(r.rebuild.med < 0.3 && r.rebuild.p90 < 0.38, 'hands are not on the carried shed log: ' + JSON.stringify(r.rebuild));
assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
console.log('HANDWORK_PASS'); await b.close();
