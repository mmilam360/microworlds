// Real skinned vertices in the seat's facing frame, not a world-axis box.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { chromium } = await import('/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
try {
 const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
 await p.goto((process.env.MW_URL || 'http://127.0.0.1:5191/') + '?sensors=0&live=0&post=0');
 await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18);
 const result = await p.evaluate(() => {
  const { world: w, THREE: T } = window.__mw;
  window.requestAnimationFrame = () => 0; w.update = () => {}; w.render = () => {};
  for (const c of w.characters) { c.brain.endTask(); c.brain.cancelMicro(); c.brain.frozen = true; c.brain.react = null; c.hidden = true; c.root.visible = false; c.holdItem(null); c.reachClear(); c.lookAtYaw(null); c.lookPitch = 0; }
  const rows = [], v = new T.Vector3();
  for (const kind of ['fireSeat', 'parkBench', 'skateBench']) for (const [index, s] of w.theme.spots[kind].entries()) for (const c of w.characters) {
   c.hidden = false; c.root.visible = true; c.moving = false; c.vel = 0;
   c.root.position.set(s.x, s.y, s.z); c.root.rotation.set(0, s.yaw, 0); c.pose = 'sit';
   c.brain.state = 'perform'; c.brain.wps = [s]; c.brain.timer = 1e9;
   let back = Infinity, hipY = 0, hipZ = 0, footY = 0;
   for (let frame = 0; frame < 100; frame++) {
    c.update(.05); c.root.updateMatrixWorld(true);
    if (frame < 40 || frame % 5) continue;
    const hip = c.bones.hip.getWorldPosition(v);
    hipY = hip.y - s.y; hipZ = (hip.x - s.x) * Math.sin(s.yaw) + (hip.z - s.z) * Math.cos(s.yaw);
    footY = c.bones.footL.getWorldPosition(v).y;
    c.model.traverse(m => {
     if (!m.isSkinnedMesh || !m.visible || m.userData.outline) return;
     for (let i = 0; i < m.geometry.attributes.position.count; i++) {
      m.getVertexPosition(i, v); m.localToWorld(v);
      if (v.y < s.y + .04 || v.y > s.y + .6) continue;
      back = Math.min(back, (v.x - s.x) * Math.sin(s.yaw) + (v.z - s.z) * Math.cos(s.yaw));
     }
    });
   }
   rows.push({ kind, index, name: c.name, yaw: s.yaw, back, hipY, hipZ, footY, seatY: s.y });
   c.hidden = true; c.root.visible = false;
  }
  return { rows };
 });
 const failed = result.rows.filter(r => !Number.isFinite(r.back) || !Number.isFinite(r.hipY) || !Number.isFinite(r.hipZ) || !Number.isFinite(r.footY) || r.back < -.12 || Math.abs(r.hipY) > .06 || r.hipZ < -.04 || r.hipZ > .38 || r.footY > r.seatY);
 const counts = {};
 for (const r of result.rows) { const k = r.kind + ':' + r.index; counts[k] = (counts[k] || new Set()).add(r.name); }
 const badCounts = Object.entries(counts).filter(([, s]) => s.size !== 18).map(([k, s]) => ({ spot: k, distinct: s.size }));
 const neg = result.rows.filter(r => Number.isFinite(r.back) && r.back - .25 < -.12);
 const negKinds = new Set(neg.map(r => r.kind));
 fs.mkdirSync('qa/out', { recursive: true });
 fs.writeFileSync('qa/out/seat-fit.json', JSON.stringify(result, null, 2));
 console.log(JSON.stringify({ checked: result.rows.length, worstBack: Math.min(...result.rows.map(r => r.back)), failed: failed.slice(0, 12), totalFailed: failed.length, badCounts, negDetected: neg.length, negKinds: [...negKinds] }));
 assert.ok(result.rows.length >= 200, 'all seats and all 18 villagers must be sampled');
 assert.deepEqual(badCounts, [], 'exactly 18 distinct villagers per spot in each kind');
 assert.deepEqual(failed, [], 'seated backs clear the backrest while hips stay on the seat and feet below it');
 assert.ok(neg.length > 0 && ['fireSeat', 'parkBench', 'skateBench'].every(k => negKinds.has(k)), 'negative control detects translated rows per kind');
 console.log('SEAT_FIT_PASS');
} finally { await b.close(); }
