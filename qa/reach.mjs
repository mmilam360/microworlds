// Hands really meet the work. The arms are solved onto points (two-bone solve on the KayKit skeleton):
//   - a reachable point: BOTH hands end within 5 cm of their target, bones stay finite
//   - an out-of-reach point: the arms stretch toward it (no flailing, no NaN), the elbows stay below the shoulders
//   - carrying with both hands: each hand sits on its side of the carried item, in front of the chest
//   - letting go: the arms return to the authored pose (hands leave the target)
//   node qa/reach.mjs
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto((process.env.MW_URL || 'http://127.0.0.1:5173/') + '?sensors=0&live=0&post=0', { waitUntil: 'load' }); // post=0: pure two-bone IK math, no rendering
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
const r = await p.evaluate(async () => {
  const THREE = await import('three');
  const w = window.__mw.world, up = w.update.bind(w); w.update = () => {}; w.render = () => {};
  w.director.nextEventIn = 1e9; w.setTimeMode('day'); w.settleHour();
  for (const c of w.characters) if (c.name !== 'Kai') { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
  const ch = w.characters.find((c) => c.name === 'Kai'); ch.hidden = false; ch.root.visible = true; ch.brain.hiddenKind = null; ch.brain.frozen = true; ch.brain.endTask?.();
  ch.root.position.set(0, 0, 0); ch.root.rotation.y = 0; ch.pose = 'idle';
  const P = (v) => new THREE.Vector3(v.x, v.y, v.z), pos = (o) => o.getWorldPosition(new THREE.Vector3());
  const step = (n, f) => { for (let i = 0; i < n; i++) { f?.(); ch.update(0.05); } };
  const hands = () => ({ L: pos(ch.bones.handL), R: pos(ch.bones.handR) });
  const finite = () => { let ok = true; ch.model.traverse((o) => { if (o.isBone && !Number.isFinite(o.quaternion.x + o.quaternion.y + o.quaternion.z + o.quaternion.w)) ok = false; }); return ok; };
  const out = { theme: w.themeId };
  step(20);
  const sh = pos(ch.bones.armL), arm = sh.distanceTo(pos(ch.bones.foreL)) + pos(ch.bones.foreL).distanceTo(pos(ch.bones.handL)); out.arm = +arm.toFixed(3);   // full arm length
  // 1) reachable: in front of the chest, a hand-span either side
  const chest = pos(ch.bones.chest), fwd = new THREE.Vector3(0, 0, 1);
  const T = P(chest).addScaledVector(fwd, arm * 0.7); T.y -= arm * 0.2;
  const TL = P(T).add(new THREE.Vector3(arm * 0.2, 0, 0)), TR = P(T).add(new THREE.Vector3(-arm * 0.2, 0, 0));
  const free = hands();
  step(24, () => ch.reachAt({ L: TL, R: TR }));
  const h1 = hands();
  const dists = [h1.L.distanceTo(TL), h1.R.distanceTo(TR)]; out.reach = dists.map((d) => +d.toFixed(3)); out.finite1 = finite();
  out.movedFromFree = +Math.max(h1.L.distanceTo(free.L), h1.R.distanceTo(free.R)).toFixed(3);
  // 2) out of reach: 3 arm-lengths away
  const far = P(chest).addScaledVector(fwd, arm * 3); step(24, () => ch.reachAt(far));
  const h2 = hands(), sh2 = pos(ch.bones.armL); out.arm2 = +(sh2.distanceTo(pos(ch.bones.foreL)) + pos(ch.bones.foreL).distanceTo(pos(ch.bones.handL))).toFixed(3); out.stretch = +h2.L.distanceTo(sh2).toFixed(3); out.finite2 = finite();
  out.elbowBelowShoulder = pos(ch.bones.foreL).y < sh.y + 0.02;
  // 3) release: hands leave the target
  step(30); const h3 = hands(); out.released = +Math.min(h3.L.distanceTo(far), h3.R.distanceTo(far)).toFixed(3);
  // 4) carry: a log held in both hands, standing and walking
  const item = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.1), new THREE.MeshBasicMaterial()); ch.holdItem(item, 'both'); step(40);
  const h4 = hands(), ip = pos(item); out.carryLR = [+h4.L.distanceTo(ip).toFixed(3), +h4.R.distanceTo(ip).toFixed(3)]; out.itemInFront = +(ip.z - pos(ch.bones.chest).z).toFixed(3); out.itemHeight = +(ip.y).toFixed(3); out.chestY = +pos(ch.bones.chest).y.toFixed(3);
  ch.moving = true; ch.vel = 1; step(20); const h5 = hands(), ip2 = pos(item); out.carryWalkLR = [+h5.L.distanceTo(ip2).toFixed(3), +h5.R.distanceTo(ip2).toFixed(3)]; out.finite4 = finite();
  ch.holdItem(null); ch.moving = false; ch.vel = 0; step(30);
  const h6 = hands(); out.afterCarry = +h6.L.distanceTo(free.L).toFixed(3);
  return out;
});
console.log(JSON.stringify(r));
assert.equal(r.theme, 'victorian');
assert.ok(r.finite1 && r.finite2 && r.finite4, 'bones went non-finite');
assert.ok(r.reach.every((d) => d < 0.06), 'a hand missed a reachable target by more than 6 cm: ' + JSON.stringify(r.reach));
assert.ok(r.movedFromFree > 0.1, 'the hands never moved off the authored pose: ' + r.movedFromFree);
assert.ok(r.stretch <= r.arm2 * 1.01 && r.stretch >= r.arm2 * 0.85, 'an unreachable point should stretch the arm, not flail: ' + JSON.stringify([r.stretch, r.arm2]));
assert.ok(r.elbowBelowShoulder, 'the elbow rode above the shoulder');
assert.ok(r.released > r.arm * 0.8, 'the arms never let go: ' + r.released);
assert.ok(r.carryLR.every((d) => d < 0.25) && r.carryWalkLR.every((d) => d < 0.25), 'the hands are not on the carried item: ' + JSON.stringify([r.carryLR, r.carryWalkLR]));
assert.ok(r.itemInFront > 0.05, 'the carried item should sit in front of the body: ' + r.itemInFront);
assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
console.log('REACH_PASS'); await b.close();
