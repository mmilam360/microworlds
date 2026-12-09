import test from 'node:test';
import assert from 'node:assert/strict';
import { planAvoid, pickGaze } from '../src/pedestrians.js';

// A tiny walker simulator that mirrors Brain.moveToward's use of planAvoid (turn limit, speed easing, hard personal floor).
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
function agent(name, x, z, gx, gz, o = {}) {
  return { name, x, z, gx, gz, hd: Math.atan2(gx - x, gz - z), sp: 0, vx: 0, vz: 0, r: o.r ?? 0.28, speed: o.speed ?? 1.3, pri: o.pri ?? 100, prevOff: 0, off: 0, still: !!o.still, minD: 1e9, waited: 0, done: false };
}
function run(agents, secs = 30, dt = 0.05) {
  const minPair = {};
  for (let t = 0; t < secs; t += dt) {
    for (const a of agents) {
      if (a.still || a.done) { a.vx = a.vz = 0; continue; }
      const dx = a.gx - a.x, dz = a.gz - a.z, dist = Math.hypot(dx, dz);
      if (dist < 0.15) { a.done = true; a.vx = a.vz = 0; continue; }
      const gy = Math.atan2(dx, dz), peers = [];
      for (const o of agents) {
        if (o === a) continue;
        const rx = o.x - a.x, rz = o.z - a.z, d = Math.hypot(rx, rz);
        if (d > 7 || d < 1e-3) continue;
        if (Math.hypot(o.x - a.gx, o.z - a.gz) < 1.0) continue;                 // walking up to them on purpose
        if ((rx * Math.sin(gy) + rz * Math.cos(gy)) / d < -0.2 && d > 1.3) continue;
        peers.push({ x: o.x, z: o.z, vx: o.vx, vz: o.vz, r: o.r, moving: Math.hypot(o.vx, o.vz) > 0.25, pri: o.pri });
      }
      const res = planAvoid({ x: a.x, z: a.z, speed: a.speed, r: a.r, pri: a.pri, prevOff: a.off }, gy, peers);
      const want = res.off, step = 1.6 * dt;
      a.off += Math.max(-step, Math.min(step, want - a.off));
      const ψ = gy + a.off, diff = wrap(ψ - a.hd);
      a.hd += Math.max(-4.6 * dt, Math.min(4.6 * dt, diff));
      const goal = a.speed * res.speedF * Math.max(0.15, Math.cos(diff)) * Math.min(1, Math.max(0.4, dist / 1.1));
      a.sp += (goal - a.sp) * Math.min(1, dt * (goal < a.sp ? 7 : 3.2));
      if (res.speedF < 0.5) a.waited += dt;
      const ox = a.x, oz = a.z;
      a.x += Math.sin(a.hd) * a.sp * dt; a.z += Math.cos(a.hd) * a.sp * dt;
      for (const o of agents) {                                                 // hard floor, as in the brain
        if (o === a) continue;
        const ex = a.x - o.x, ez = a.z - o.z, d = Math.hypot(ex, ez), min = (a.r + o.r) * 0.82;
        if (d < min && d > 1e-4) { a.x += (ex / d) * (min - d) * 0.6; a.z += (ez / d) * (min - d) * 0.6; }
      }
      a.vx = (a.x - ox) / dt; a.vz = (a.z - oz) / dt;
    }
    for (let i = 0; i < agents.length; i++) for (let j = i + 1; j < agents.length; j++) {
      const d = Math.hypot(agents[i].x - agents[j].x, agents[i].z - agents[j].z), k = agents[i].name + agents[j].name;
      if (agents[i].done && agents[j].done) continue;
      minPair[k] = Math.min(minPair[k] ?? 1e9, d);
    }
    if (agents.every((a) => a.done || a.still)) break;
  }
  return { minPair, minD: Math.min(...Object.values(minPair)) };
}

test('head-on pair passes with room to spare, both give a little, nobody stops', () => {
  const A = agent('A', -8, 0, 8, 0), B = agent('B', 8, 0, -8, 0);
  const r = run([A, B]);
  assert.ok(r.minD >= 0.78, `walkers came within ${r.minD.toFixed(2)} m`);
  assert.ok(A.done && B.done, 'both arrive');
  assert.ok(A.waited < 0.6 && B.waited < 0.6, 'nobody had to stop');
});

test('head-on with a small lateral offset still passes without steering into each other', () => {
  for (const off of [0, 0.08, 0.2, 0.35, -0.2]) {
    const A = agent('A', -8, 0, 8, 0), B = agent('B', 8, off, -8, off);
    const r = run([A, B]);
    assert.ok(r.minD >= 0.76, `offset ${off}: came within ${r.minD.toFixed(2)} m`);
    assert.ok(A.done && B.done, `offset ${off}: both arrive`);
  }
});

test('oncoming people keep to their own right: A (walking +x) passes B on A\'s right', () => {
  const A = agent('A', -8, 0, 8, 0), B = agent('B', 8, 0, -8, 0);
  let aSide = 0;
  for (let k = 0; k < 400; k++) { run([A, B], 0.05); if (Math.abs(A.x - B.x) < 1.0) { aSide = A.z - B.z; break; } }
  // facing +x (yaw +90 deg), A's right-hand side is -z (right = (-cos yaw, sin yaw) = (0, 1)?) -> computed from the handedness note
  const fx = Math.sin(Math.PI / 2), fz = Math.cos(Math.PI / 2), rightX = -fz, rightZ = fx;   // facing +x: right is +z
  assert.ok(aSide * rightZ > 0, `A should be on its own right of B (aSide=${aSide.toFixed(2)})`);
});

test('crossing paths at right angles do not collide', () => {
  const A = agent('A', -7, 0, 7, 0), B = agent('B', 0, -7, 0, 7);
  const r = run([A, B]);
  assert.ok(r.minD >= 0.72, `came within ${r.minD.toFixed(2)} m`);
  assert.ok(A.done && B.done);
});

test('a faster walker coming up behind a slow one overtakes at a polite distance', () => {
  const slow = agent('S', 0, 0, 14, 0, { speed: 0.7 }), fast = agent('F', -3, 0, 15, 3.5, { speed: 1.5 });
  const r = run([slow, fast], 40);
  assert.ok(r.minD >= 0.7, `came within ${r.minD.toFixed(2)} m`);
  assert.ok(fast.done && slow.done, 'both arrive');
});

test('a person standing still in the way is walked around early, not brushed past', () => {
  const A = agent('A', -8, 0.05, 8, 0), S = agent('S', 0, 0, 0, 0, { still: true });
  const r = run([A, S]);
  assert.ok(r.minD >= 0.85, `came within ${r.minD.toFixed(2)} m of the person standing there`);
  assert.ok(A.done);
});

test('three people converging on one spot spread out and all get through', () => {
  const A = agent('A', -7, 0, 7, 0, { pri: 10 }), B = agent('B', 7, 0.1, -7, 0, { pri: 50 }), C = agent('C', 0.2, -7, 0.2, 7, { pri: 90 });
  const r = run([A, B, C], 40);
  assert.ok(r.minD >= 0.62, `closest pair ${r.minD.toFixed(2)} m`);
  assert.ok([A, B, C].every((a) => a.done), 'all arrive');
});

test('a child and an adult head-on pass cleanly too', () => {
  const kid = agent('K', -8, 0, 8, 0, { r: 0.2, speed: 1.1 }), adult = agent('A', 8, 0.05, -8, 0);
  const r = run([kid, adult]);
  assert.ok(r.minD >= 0.7, `came within ${r.minD.toFixed(2)} m`);
});

test('no conflict means no change: a clear road costs nothing', () => {
  const p = planAvoid({ x: 0, z: 0, speed: 1.3, r: 0.28, pri: 1, prevOff: 0 }, 0.4, [{ x: 6, z: -6, vx: 0, vz: 0, r: 0.28, moving: false, pri: 2 }]);
  assert.equal(p.off, 0); assert.equal(p.speedF, 1); assert.equal(p.conflict, null);
});

test('gaze goes to the person coming toward you, not someone behind you', () => {
  const me = { x: 0, z: 0, vx: 0, vz: 0 };
  const peers = [{ x: 0, z: -3, vx: 0, vz: 0, moving: false }, { x: 3, z: 0.2, vx: -1.2, vz: 0, moving: true }];
  assert.equal(pickGaze(me, 1, 0, peers), 1);            // facing +x: the walker ahead
  assert.equal(pickGaze(me, 1, 0, [peers[0]]), -1);      // the one behind is not looked at
});
