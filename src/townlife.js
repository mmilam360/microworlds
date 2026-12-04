// Errands with a purpose, for a town with streets. People go somewhere and do something there: call on a neighbour (knock, wait, go in, come out
// an hour later), carry something from a market stall to a door and hand it over, or walk off up the main street towards the church and the
// hills and come back after a while. The plain "wander to a spot" is now the exception, not the way the day is spent.
import * as THREE from 'three';
import { rbox, ball, cyl, rnd, pick } from './shapes.js';
import { faceYaw } from './brain.js';

const basket = () => {
  const g = new THREE.Group(); const b = rbox(0.34, 0.16, 0.24, '#a8794a', { r: 0.04 }); b.position.y = 0; g.add(b);
  for (let i = 0; i < 3; i++) { const l = ball(0.07, ['#d8a15a', '#c98c46', '#e6b86a'][i], { ws: 8, hs: 6 }); l.scale.set(1.3, 0.8, 0.8); l.position.set(-0.09 + i * 0.09, 0.1, 0); g.add(l); }
  g.position.set(0, -0.02, 0.22); return g;
};

/** doors: [{ x, z, yaw, in: {x, z} }] (x, z = the step in front, yaw = the way a person faces when LEAVING it); stalls: spots; gates: theme gates */
export function makeTownLife({ world, doors, ownDoor, stalls, gates, bounds }) {
  const inside = (d) => d.x > bounds.minX + 0.6 && d.x < bounds.maxX - 0.6 && d.z > bounds.minZ + 0.6 && d.z < bounds.maxZ - 0.6;
  const usable = doors.filter(inside);
  const pickDoor = (ch, w, { far = 0.5 } = {}) => {
    const pool = usable.filter((d) => d !== ownDoor && w.free({ x: d.x, z: d.z }));
    if (!pool.length) return null;
    // prefer the ones a proper walk away: errands are journeys
    const scored = pool.map((d) => ({ d, s: 1 + far * Math.hypot(d.x - ch.root.position.x, d.z - ch.root.position.z) / 12 })); let r = Math.random() * scored.reduce((a, b) => a + b.s, 0);
    for (const q of scored) { r -= q.s; if (r <= 0) return q.d; } return scored[0].d;
  };
  const day = (c) => c.daylight > 0.25 && !c.heavy && !c.ch.skatesOn && c.nightness < 0.6;

  // knock, wait, go in; they come out of the same door a while later
  const call = {
    id: 'callOnNeighbour', errand: true, pose: 'idle', dur: [3.4, 3.8], outdoor: true, micro: false,
    weight: (c) => (day(c) ? 2.6 : 0),
    waypoints(c, w, ch, br) { const d = pickDoor(ch, w); if (!d) return null; br.callAt = { x: d.x, z: d.z, yaw: d.yaw }; return [{ x: d.x, z: d.z, yaw: d.yaw + Math.PI, tol: 0.3 }]; },
    enter(ch, w, br) { br.st.t = 0; },
    update(dt, ch, w, br) {
      br.st.t += dt; ch.lookAtYaw(null);
      ch.pose = br.st.t > 0.5 && br.st.t < 2.6 && Math.floor((br.st.t - 0.5) * 2.2) % 2 === 0 ? 'poke' : 'idle';       // three knocks, then the wait
    },
    exit(ch, w, br) { if (br.st.t > 3 && br.callAt) { br.visitAt = br.callAt; br.forceNext = 'stepInside'; } },
  };
  const stepInside = { id: 'stepInside', hide: true, dur: [28, 85], micro: false, weight: () => 0, waypoints: (c, w, ch) => [{ x: ch.root.position.x, z: ch.root.position.z }] };

  // fetch something at the market and carry it across the town to a door
  const run = {
    id: 'marketRun', errand: true, pose: 'bow', travelPose: 'carry', dur: [2.6, 3.2], outdoor: true, micro: false,
    weight: (c) => (day(c) && stalls.length && c.daylight > 0.4 ? 1.9 : 0),
    waypoints(c, w, ch, br) {
      const s = pick(stalls), d = pickDoor(ch, w, { far: 0.9 }); if (!s || !d || !w.free(s)) return null;
      br.callAt = { x: d.x, z: d.z, yaw: d.yaw }; return [{ x: s.x, z: s.z, yaw: s.yaw, tol: 0.35 }, { x: d.x, z: d.z, yaw: d.yaw + Math.PI, tol: 0.3 }];
    },
    onReach(i, ch) { if (i === 0) { ch.holdItem(basket(), 'both'); for (let k = 0; k < 3; k++) world.fx.puff(ch.x + rnd(-0.3, 0.3), 0.9, ch.z + rnd(-0.3, 0.3), { color: '#f1e3c4', size: 0.06, grow: 0.5, life: 0.7, vy: 0.3, opacity: 0.6 }); } },
    enter(ch, w, br) { br.st.t = 0; },
    update(dt, ch, w, br) { br.st.t += dt; ch.lookAtYaw(null); ch.pose = br.st.t < 0.4 ? 'idle' : br.st.t < 1.2 ? 'poke' : 'bow'; if (br.st.t > 1.5 && ch.item) { ch.holdItem(null); ch.say('heart', 1.4); } },
    exit(ch, w, br) { ch.holdItem(null); ch.pose = 'idle'; },
  };

  // a walk up the main street, away into the distance (they get small, then are gone), and back much later
  const far = gates.find((g) => g.id === 'far');
  const toTown = far ? {
    id: 'toTown', offstage: true, dur: [0, 0], away: [50, 125], noAbort: true, micro: false,
    weight: (c) => (c.daylight > 0.3 && !c.heavy && c.nightness < 0.5 && c.t > c.ch.nextLeaveAt - 20 ? 1.5 : 0),
    waypoints: () => [{ ...far.approach }, { ...far.edge, tight: true }, { ...far.far, gate: far }],
  } : null;

  return { tasks: [call, stepInside, run, ...(toTown ? [toTown] : [])] };
}
