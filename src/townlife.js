// Errands with a purpose, for a town with streets. People go somewhere and do something there: call on a neighbour (knock, wait, go in, come out
// an hour later), carry something from a market stall to a door and hand it over, or walk off up the main street towards the church and the
// hills and come back after a while. The plain "wander to a spot" is now the exception, not the way the day is spent.
//
//   the postman makes his round after nine, a parcel on every third or fifth step
//   somebody fetches firewood from the woodpile beyond the gate and carries it home in both arms
//   a child borrows a sled, drags it to the green and slides
//   the choir stands in the lane in front of the church on Wednesday and Friday evenings
import * as THREE from 'three';
import { rbox, ball, cyl, rnd, pick, clamp } from './shapes.js';
import { faceYaw } from './brain.js';
import { activeRitual } from './rituals.js';

const basket = () => {
  const g = new THREE.Group(); const b = rbox(0.34, 0.16, 0.24, '#a8794a', { r: 0.04 }); b.position.y = 0; g.add(b);
  for (let i = 0; i < 3; i++) { const l = ball(0.07, ['#d8a15a', '#c98c46', '#e6b86a'][i], { ws: 8, hs: 6 }); l.scale.set(1.3, 0.8, 0.8); l.position.set(-0.09 + i * 0.09, 0.1, 0); g.add(l); }
  g.position.set(0, -0.02, 0.22); return g;
};
// a leather satchel hanging from one hand (the post)
const satchel = () => {
  const g = new THREE.Group(), b = rbox(0.24, 0.27, 0.12, '#6a4a34', { r: 0.03 }); b.position.set(0, -0.12, 0.1); g.add(b);
  const flap = rbox(0.26, 0.1, 0.13, '#7d5a40', { r: 0.02 }); flap.position.set(0, -0.02, 0.1); g.add(flap);
  g.position.set(0, 0, 0.06); return g;
};
// three split logs under a strap, carried in both arms
const logBundle = () => {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) { const l = cyl(0.055, 0.055, 0.82, i % 2 ? '#7a5636' : '#8a6440', 8); l.rotation.x = Math.PI / 2; l.position.set(0, 0.05 + i * 0.1, 0.02); g.add(l); }
  const strap = rbox(0.05, 0.03, 0.86, '#b8894a', { r: 0.01 }); strap.position.set(0, 0.16, 0.02); g.add(strap);
  g.position.set(0, -0.16, 0.26); return g;
};
// the borrowed sled, held low in both hands while it is dragged
const dragSled = () => {
  const g = new THREE.Group();
  const board = rbox(0.78, 0.06, 0.36, '#c8553d', { r: 0.03 }); board.position.y = 0.12; g.add(board);
  for (const s of [-1, 1]) { const r = rbox(0.86, 0.035, 0.035, '#6f6a73', { r: 0.012 }); r.position.set(0, 0.04, s * 0.15); g.add(r); }
  const rope = rbox(0.34, 0.02, 0.02, '#e8dcc2', { r: 0.008 }); rope.position.set(0, 0.13, 0); g.add(rope);
  g.scale.setScalar(0.8); g.position.set(0, -0.2, 0.32); g.rotation.x = 0.12; return g;
};

/** doors: [{ x, z, yaw, in: {x, z} }] (x, z = the step in front, yaw = the way a person faces when LEAVING it); stalls: spots; gates: theme gates;
 *  parcels / sleds are the live props the theme builds (a doorstep list and the sleds on the green); both are optional */
export function makeTownLife({ world, doors, ownDoor, stalls, gates, bounds, parcels, sleds = [] }) {
  const inside = (d) => d.x > bounds.minX + 0.6 && d.x < bounds.maxX - 0.6 && d.z > bounds.minZ + 0.6 && d.z < bounds.maxZ - 0.6;
  const usable = doors.map((d, i) => ({ d, i })).filter((q) => inside(q.d));
  const pickDoor = (ch, w, { far = 0.5 } = {}) => {
    const pool = doors.filter((d) => d !== ownDoor && w.free({ x: d.x, z: d.z }));
    if (!pool.length) return null;
    // prefer the ones a proper walk away: errands are journeys
    const scored = pool.map((d) => ({ d, s: 1 + far * Math.hypot(d.x - ch.root.position.x, d.z - ch.root.position.z) / 12 })); let r = Math.random() * scored.reduce((a, b) => a + b.s, 0);
    for (const q of scored) { r -= q.s; if (r <= 0) return q.d; } return scored[0].d;
  };
  const day = (c) => c.daylight > 0.25 && !c.heavy && !c.ch.skatesOn && c.nightness < 0.6;
  const adultFree = (c) => !c.kid && c.daylight > 0.3 && !c.heavy && !c.ch.skatesOn && c.nightness < 0.6;

  // the wall clock, as the rituals read it
  const now = () => (world.director?.nowFn ? world.director.nowFn() : new Date());
  const hourOf = () => { const d = now(); return d.getHours() + d.getMinutes() / 60; };
  const weekday = () => { const w = now().getDay(); return w > 0 && w < 7; };
  const dayOf = () => { const d = now(); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  let postman = null;
  const vic = () => world.director?.state?.vic || null;                                        // one round a day, remembered across a reload
  const roundDone = () => vic()?.postDay === dayOf();
  const postmanOf = () => (postman ||= world.characters.find((c) => c.name === 'Otto' && !c.kid) || world.characters.find((c) => !c.kid) || null);

  // knock, wait, go in; they come out of the same door a while later
  const call = {
    id: 'callOnNeighbour', errand: true, pose: 'idle', dur: [3.4, 3.8], outdoor: true, micro: false,
    weight: (c) => (day(c) ? 2.6 : 0),
    waypoints(c, w, ch, br) { const d = pickDoor(ch, w); if (!d) return null; br.callAt = { x: d.x, z: d.z, yaw: d.yaw, doorIdx: d.doorIdx, doorSpec: d.doorSpec, house: d.house }; return [{ x: d.x, z: d.z, yaw: d.yaw + Math.PI, tol: 0.3 }]; },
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
    weight: (c) => (!c.kid && day(c) && stalls.length && c.daylight > 0.4 ? 2.4 : 0),
    waypoints(c, w, ch, br) {
      const s = pick(stalls), d = pickDoor(ch, w, { far: 0.9 }); if (!s || !d || !w.free(s)) return null;
      br.callAt = { x: d.x, z: d.z, yaw: d.yaw }; return [{ x: s.x, z: s.z, yaw: s.yaw, tol: 0.35 }, { x: d.x, z: d.z, yaw: d.yaw + Math.PI, tol: 0.3 }];
    },
    onReach(i, ch) {
      if (i === 0) {
        const yaw = ch.root.rotation.y;
        const fromWorld = { x: ch.x + Math.sin(yaw) * 0.45, y: 0.72, z: ch.z + Math.cos(yaw) * 0.45 };
        ch.holdItem(basket(), 'both', { fromWorld });
        for (let k = 0; k < 3; k++) world.fx.puff(ch.x + rnd(-0.3, 0.3), 0.9, ch.z + rnd(-0.3, 0.3), { color: '#f1e3c4', size: 0.06, grow: 0.5, life: 0.7, vy: 0.3, opacity: 0.6 });
      }
    },
    enter(ch, w, br) { br.st.t = 0; },
    update(dt, ch, w, br) {
      br.st.t += dt; ch.lookAtYaw(null);
      ch.pose = br.st.t < 0.4 ? 'idle' : br.st.t < 1.2 ? 'poke' : 'bow';
      if (br.st.t > 1.2 && br.st.t < 1.6 && ch.item) {
        const yaw = ch.root.rotation.y;
        ch.reachAt?.({ x: ch.x + Math.sin(yaw) * 0.45, y: 0.25, z: ch.z + Math.cos(yaw) * 0.45 }, { lean: 0.3 });
      }
      if (br.st.t > 1.5 && ch.item) {
        const yaw = ch.root.rotation.y;
        ch.holdItem(null, 'both', { toWorld: { x: ch.x + Math.sin(yaw) * 0.42, y: 0.14, z: ch.z + Math.cos(yaw) * 0.42 } });
        ch.say('heart', 1.4);
      }
    },
    exit(ch, w, br) { ch.holdItem(null); ch.pose = 'idle'; },
  };

  // a walk up the main street, away into the distance (they get small, then are gone), and back much later
  const far = gates.find((g) => g.id === 'far');
  const toTown = far ? {
    id: 'toTown', offstage: true, dur: [0, 0], away: [50, 125], noAbort: true, micro: false,
    weight: (c) => (c.daylight > 0.3 && !c.heavy && c.nightness < 0.5 && c.t > c.ch.nextLeaveAt - 20 ? 1.5 : 0),
    waypoints: () => [{ ...far.approach }, { ...far.edge, tight: true }, { ...far.far, gate: far }],
  } : null;

  // ---- the postman: three to five doors between nine and one, then away up the lane with the empty bag
  const postRound = {
    id: 'postRound', errand: true, noAbort: true, pose: 'idle', travelPose: 'carry', dur: [2.2, 2.8], outdoor: true, micro: false, item: satchel, hand: 'A',
    weight: (c) => (c.ch === postmanOf() && weekday() && !roundDone() && hourOf() >= 9 && hourOf() < 13 && adultFree(c) && c.ch.brain.lastTask !== 'woodRun' ? 2.6 : 0),
    waypoints(c, w, ch, br) {
      if (!br.post || br.post.i >= br.post.list.length) {
        const pool = usable.filter((q) => q.d !== ownDoor);
        if (!pool.length) return null;
        const want = Math.min(pool.length, 3 + Math.floor(Math.random() * 3));                 // 3-5 doors
        const left = pool.slice(), list = []; let at = { x: ch.x, z: ch.z };
        while (list.length < want && left.length) {                                            // nearest first: a round is a walk, not a zigzag
          let bi = 0, bd = 1e9;
          for (let k = 0; k < left.length; k++) { const d = Math.hypot(left[k].d.x - at.x, left[k].d.z - at.z); if (d < bd) { bd = d; bi = k; } }
          const q = left.splice(bi, 1)[0]; list.push(q); at = q.d;
        }
        br.post = { list, i: 0 }; if (vic()) { vic().postDay = dayOf(); world.director.dirty = true; world.director.save?.(); }   // written at once: a reload straight after must not bring a second round
      }
      const q = br.post.list[Math.min(br.post.i, br.post.list.length - 1)];
      br.st.doorIdx = q.i;
      return [{ x: q.d.x, z: q.d.z, yaw: q.d.yaw + Math.PI, tol: 0.3 }];
    },
    enter(ch, w, br) { br.st.t = 0; br.st.dropped = false; },
    update(dt, ch, w, br) {
      br.st.t += dt; ch.lookAtYaw(null);
      ch.pose = br.st.t < 0.4 ? 'idle' : 'crouch';                                            // the knock, then the parcel down on the step
      const yaw = ch.root.rotation.y;
      if (br.st.t >= 0.4 && br.st.t < 1.25) ch.reachAt?.({ x: ch.x + Math.sin(yaw) * 0.42, y: 0.18, z: ch.z + Math.cos(yaw) * 0.42 }, { lean: 0.35 });
      if (!br.st.dropped && br.st.t > 1.2) {
        br.st.dropped = true;
        ch.holdItem(null, 'A', { toWorld: { x: ch.x + Math.sin(yaw) * 0.42, y: 0.14, z: ch.z + Math.cos(yaw) * 0.42 } });
        parcels?.deliverAt(br.st.doorIdx);
      }
      if (br.st.t > 1.9) { ch.pose = 'idle'; br.timer = Math.min(br.timer ?? 9, 0.15); }
    },
    exit(ch, w, br) {
      ch.pose = 'idle'; if (!br.post) return;
      if (br.st.dropped || (br.post.tries = (br.post.tries || 0) + 1) > 2) { br.post.i++; br.post.tries = 0; }
      if (br.post.i < br.post.list.length) br.forceNext = 'postRound';
      else { br.post = null; br.forceNext = 'postLeave'; }
    },
  };
  const postLeave = far ? {
    id: 'postLeave', offstage: true, dur: [0, 0], away: [60, 100], noAbort: true, micro: false, weight: () => 0,
    waypoints: () => [{ ...far.approach }, { ...far.edge, tight: true }, { ...far.far, gate: far }],
  } : null;

  // ---- the wood run: out through the far gate to the woodpile, back with an armful, set down at the door (or fed to the square fire)
  const fireOf = () => world.theme.props?.fire || null;
  const woodRun = {
    id: 'woodRun', errand: true, noAbort: true, pose: 'idle', travelPose: 'idle', dur: [1.7, 2.1], outdoor: true, micro: false,
    weight: (c) => (far && adultFree(c) && c.daylight > 0.35 && c.ch.brain.lastTask !== 'postRound' && c.ch.brain.lastTask !== 'postLeave'
      && !world.characters.some((o) => o !== c.ch && o.brain.task?.id === 'woodRun') ? 1.5 : 0),
    waypoints(c, w, ch, br) { if (!far) return null; br.wood = { dest: ownDoor }; return [{ ...far.approach }, { ...far.edge, tight: true }, { ...far.far, tight: true, gate: far }]; },
    enter(ch, w, br) {
      if (br.st.phase === 1) { br.st.t = 0; br.timer = 1e9; return; }                          // back at the door, setting it down
      br.st.t = 0; br.st.wait = rnd(35, 80); br.st.phase = 0;
      // Now strictly at far.far (behind church facade, 100% depth-occluded) before hiding
      ch.hidden = true; ch.root.visible = false; br.hiddenKind = 'offstage'; ch.holdItem(null, 'both', { instant: true }); ch.pose = 'idle'; br.timer = 1e9;
    },
    update(dt, ch, w, br) {
      const st = br.st; st.t += dt;
      if (st.phase !== 1) {
        br.timer = 1e9;
        if (st.t < st.wait) return;
        st.phase = 1; st.t = 0;
        ch.root.position.set(far.far.x, w.groundY(far.far.x, far.far.z), far.far.z);
        ch.root.rotation.y = faceYaw(far.far, far.edge);
        ch.hidden = false; ch.root.visible = true; br.hiddenKind = null;
        const f = fireOf(), lit = !!f?.lit;
        const dest = lit && f ? { x: f.group.position.x + 2.3, z: f.group.position.z + 0.75 } : { x: br.wood.dest.x, z: br.wood.dest.z };
        ch.holdItem(logBundle(), 'both', { instant: true }); ch.pose = 'carry';
        br.state = 'travel'; br.wps = w.route(ch.root.position, [{ ...far.edge, tight: true }, { ...far.approach }, { x: dest.x, z: dest.z, tol: 0.4 }]);
        br.wpi = 0; br.travelT = 0; br.stuckRef = 1e9; br.stuckT = 0;
        return;
      }
      ch.pose = st.t < 1.0 ? 'crouch' : 'idle';                                                // the armful goes down
      const yaw = ch.root.rotation.y;
      if (st.t < 1.0 && ch.item) ch.reachAt?.({ x: ch.x + Math.sin(yaw) * 0.42, y: 0.22, z: ch.z + Math.cos(yaw) * 0.42 }, { lean: 0.35 });
      if (st.t > 1.0 && ch.item) {
        ch.holdItem(null, 'both', { toWorld: { x: ch.x + Math.sin(yaw) * 0.45, y: 0.14, z: ch.z + Math.cos(yaw) * 0.45 } });
        const f = fireOf();
        if (f?.lit) for (let i = 0; i < 3; i++) world.fx.puff(f.group.position.x + rnd(-0.2, 0.2), 0.5 + rnd(0, 0.3), f.group.position.z + rnd(-0.2, 0.2), { color: '#ffb347', size: 0.04, grow: 0.4, life: rnd(0.9, 1.6), vy: rnd(0.6, 1.1), opacity: 0.9, gravity: -0.05, tag: 'woodEmber' });
        else for (let i = 0; i < 3; i++) world.fx.puff(ch.x + rnd(-0.25, 0.25), 0.22 + rnd(0, 0.2), ch.z + rnd(-0.25, 0.25), { color: '#cbb08a', size: 0.07, grow: 0.7, life: 1.1, vy: 0.3, opacity: 0.7, gravity: 1.2 });
      }
      if (st.t > 1.6) br.timer = Math.min(br.timer ?? 9, 0.15);
    },
    exit(ch, w, br) {
      const wasHidden = ch.hidden;
      if (wasHidden && far) {
        ch.root.position.set(far.far.x, w.groundY(far.far.x, far.far.z), far.far.z);
        ch.root.rotation.y = faceYaw(far.far, far.edge);
        ch.hidden = false; ch.root.visible = true; br.hiddenKind = null;
        // If aborted while hidden behind the church, walk back out around far.edge -> far.approach instead of cutting south through the church wall
        w.later(0, () => {
          if (!br.frozen && !ch.hidden && br.state === 'idle' && ch.z < -90.5) {
            br.begin(w.theme.arriveTask, [{ ...far.edge, tight: true }, { ...far.approach }]);
          }
        });
      }
      ch.holdItem(null); ch.pose = 'idle';
    },
  };

  // ---- the sled: borrow one, drag it to the green, slide twice, put it down where it stopped
  // Open snow spots on the left meadow (clear of the snow fort [-17.5..-12.4, 8.1..12.8], snowman, and fence)
  const sledStart = [{ x: -10.4, z: 12.6 }, { x: -11.4, z: 6.4 }, { x: -19.2, z: 9.8 }, { x: -9.4, z: 12.2 }, { x: -18.8, z: 7.4 }];
  // a sled is not a person stepping into a bench seat: every obstacle is solid to it, benches included (w.free lets a body inside a seat's circle)
  const sledFree = (w, x, z, r = 0.3) => {
    if (!w.free({ x, z })) return false;
    for (const o of w.obstacles) {
      if (o.type === 'circle') { if (Math.hypot(x - o.x, z - o.z) < o.r + r) return false; }
      else if (x > o.x0 - r && x < o.x1 + r && z > o.z0 - r && z < o.z1 + r) return false;
    }
    return true;
  };
  const putDownAt = (w, x, z) => {                                          // the nearest clear patch of snow beside the child, never inside a bench or a fence
    for (let r = 0.6; r <= 2.4; r += 0.3) for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, q = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r }; if (sledFree(w, q.x, q.z, 0.45)) return q; }
    return null;
  };
  const putDown = (s, w, x, z, yaw) => {
    const q = putDownAt(w, x, z) || { x: s.home.x, z: s.home.z };                // nowhere clear: back on the rack it came from
    s.x = q.x; s.z = q.z; s.group.position.set(s.x, w.groundY(s.x, s.z) + 0.06, s.z); s.group.rotation.y = yaw; s.group.visible = true; s.by = null;
  };
  const pickStart = (ch, w) => {
    for (const p of sledStart) if (sledFree(w, p.x, p.z) && Math.hypot(p.x - ch.x, p.z - ch.z) > 4) return { x: p.x, z: p.z };
    return null;
  };
  // a gentle slide from where the child stands: mostly down the green, and never off the walkable snow
  const linear = (ch, w) => {
    for (const a of [Math.PI, Math.PI - 0.35, Math.PI + 0.35, Math.PI + 0.7, Math.PI - 0.7, -Math.PI / 2, Math.PI / 2]) {
      for (const len of [10.5, 9, 7.5]) {
        const yaw = a, dx = Math.sin(yaw) * len, dz = Math.cos(yaw) * len;
        const ex = ch.x + dx, ez = ch.z + dz;
        if (ex < bounds.minX + 1.2 || ex > bounds.maxX - 1.2 || ez < bounds.minZ + 1.2 || ez > bounds.maxZ - 1.2) continue;
        let clear = true;
        for (let k = 1, n = Math.ceil(len / 0.1); k <= n && clear; k++) clear = sledFree(w, ch.x + dx * k / n, ch.z + dz * k / n);     // every 10 cm of the slide, benches as solid as walls
        if (!clear) continue;
        return { x0: ch.x, z0: ch.z, dx, dz, yaw, gdur: Math.max(1.85, len / 4.2), gt: 0, spray: 0, nx: Math.sin(yaw), nz: Math.cos(yaw) };
      }
    }
    return null;
  };
  const sledRun = {
    id: 'sledRun', errand: true, noAbort: true, pose: 'sitSled', travelPose: 'carry', dur: [2.6, 3.0], outdoor: true, micro: false,
    weight: (c) => (c.kid && c.daylight > 0.3 && c.pI < 0.7 && !c.ch.skatesOn && sleds.some((s) => !s.by) ? 2.4 : 0),
    waypoints(c, w, ch, br) {
      const free = sleds.filter((s) => !s.by);
      if (!free.length) return null;
      let sled = free[0], bd = 1e9;
      for (const s of free) { const d = Math.hypot(s.x - ch.x, s.z - ch.z); if (d < bd) { bd = d; sled = s; } }
      const start = pickStart(ch, w); if (!start) return null;
      sled.by = ch;                                                          // spoken for from the moment the child sets off for it: no two children walk up to one sled
      br.sled = { sled, start, carried: false };
      return [{ x: sled.x, z: sled.z, tol: 0.4 }, { x: start.x, z: start.z, tol: 0.5 }];
    },
    onReach(i, ch, w, br) {
      if (i === 0 && br.sled) {
        const s = br.sled.sled;
        const fromWorld = s.group.position.clone(); fromWorld.y += 0.12;
        s.by = ch; s.group.visible = false; br.sled.carried = true;
        ch.holdItem(dragSled(), 'both', { fromWorld, dur: 0.34 });
      }
      if (i === 1) { ch.pose = 'sitSled'; br.st.glides = 0; if (!br.st.gdur) { const g = linear(ch, w); if (g) Object.assign(br.st, g); } }
    },
    enter(ch, w, br) { br.st.glides = 0; if (!br.st.gdur) { const g = linear(ch, w); if (g) Object.assign(br.st, g); } },
    update(dt, ch, w, br) {
      const st = br.st;
      if (st.gdur) {
        br.timer = 1e9; st.gt += dt;
        const u = clamp(st.gt / st.gdur, 0, 1), e = u * u * (3 - 2 * u);
        const x = st.x0 + st.dx * e, z = st.z0 + st.dz * e;
        ch.root.position.set(x, w.groundY(x, z), z);
        ch.root.rotation.y = st.yaw + Math.sin(u * 9) * 0.07;
        ch.moving = false; ch.pose = 'sitSled';
        st.spray -= dt;
        if (st.spray <= 0) { st.spray = 0.08; world.fx.puff(x - st.nx * 0.45, 0.12, z - st.nz * 0.45, { color: '#ffffff', size: 0.09, grow: 1.0, life: 0.7, vy: 0.5, vx: -st.nx * 0.9 + rnd(-0.3, 0.3), vz: -st.nz * 0.9 + rnd(-0.3, 0.3), opacity: 0.85, gravity: 1.4, tag: 'sledSpray' }); }
        if (u >= 1) {
          st.gdur = 0; st.glides++;
          if (st.glides < 2) { const g = linear(ch, w); if (g) { Object.assign(st, g); return; } }
          const s = br.sled?.sled;
          if (s && s.by === ch) { putDown(s, w, ch.x, ch.z, ch.root.rotation.y); br.sled.carried = false; }
          ch.holdItem(null, 'both', s ? { toWorld: { x: s.x, y: w.groundY(s.x, s.z) + 0.1, z: s.z }, dur: 0.28 } : {}); ch.pose = 'idle'; ch.say?.('star', 1.4); br.timer = Math.min(br.timer ?? 9, 0.4);
        }
      } else if (br.timer > 1e8) br.timer = 0.6;
    },
    exit(ch, w, br) {
      const s = br.sled?.sled;
      if (s && s.by === ch) { if (br.sled.carried) putDown(s, w, ch.x, ch.z, ch.root.rotation.y); else s.by = null; }   // dropped where they stopped, or never picked up: just not spoken for any more
      br.sled = null; ch.holdItem(null); ch.pose = 'idle';
    },
  };

  // ---- the choir: up the lane to the church steps, on the evenings the ritual says
  // rows 0.95 m apart: two grown-ups need 0.8 m between them before they start edging apart (brain.separate), and a pair edging apart
  // for 2.5 s gives up and walks off, so a tighter grid emptied itself
  const choirSpot = (i) => ({ x: -1 + (i % 2 ? -0.72 : 0.72), z: -63.7 + Math.floor(i / 2) * 0.95 });   // the lane mouth below the church
  const choirAt = choirSpot(2);
  const choirSlots = [];                                                    // who has each place, from the moment they set off up the lane
  const singing = (o) => o && o.brain.task?.id === 'choir';
  const choirNight = (ch) => activeRitual(ch.name, ch.kid, now())?.id === 'choir';
  const choir = {
    id: 'choir', pose: 'decorate', dur: [75, 120], outdoor: true, micro: false, keepPlace: true,
    weight: (c) => {
      if (!far || !choirNight(c.ch) || c.daylight <= 0.05 || c.heavy || c.ch.skatesOn || c.ch.brain.lastTask === 'choir') return 0;   // only the choir, only on its evenings
      const singers = world.characters.filter((o) => singing(o)).length;   // a choir gathers: the more are there, the more join
      return 0.45 * (1 + 2 * singers);
    },
    waypoints(c, w, ch, br) {
      if (!far) return null;
      for (let i = 0; i < 6; i++) {
        const p = choirSpot(i), held = choirSlots[i];
        if (held && held !== ch && singing(held)) continue;                 // somebody already on the way to this place
        if (!w.free(p)) continue;
        if (world.characters.some((o) => o !== ch && !o.hidden && Math.hypot(o.x - p.x, o.z - p.z) < 0.9)) continue;
        choirSlots[i] = ch; br.choirSlot = i;
        return [{ ...far.approach, tol: 0.5 }, { ...p, yaw: Math.PI, tol: 0.12 }];   // right onto the place: stopping short puts them in the next row's elbows
      }
      return null;
    },
    enter(ch, w, br) { br.st.t = 0; br.st.call = 0; },
    exit(ch, w, br) { if (br.choirSlot != null && choirSlots[br.choirSlot] === ch) choirSlots[br.choirSlot] = null; br.choirSlot = null; },
    update(dt, ch, w, br) {
      br.st.t += dt;
      // a hymn is not over while the rest of the choir is still walking up the lane: nobody leaves before the last one has sung a while
      if (br.st.t < 240 && world.characters.some((o) => o !== ch && singing(o) && o.brain.state === 'travel')) br.timer = Math.max(br.timer, 40);
      // on a choir evening whoever stands at the church steps is the signal: the rest of the choir comes along when they are done
      // with what they are doing (or when they come back out of doors)
      if ((br.st.call -= dt) <= 0) {
        br.st.call = 5; const d = now();
        if (activeRitual(ch.name, ch.kid, d)?.id === 'choir') for (const o of world.characters) {
          if (o === ch || o.brain.task?.id === 'choir' || o.brain.lastTask === 'choir' || o.brain.forceNext) continue;
          if (activeRitual(o.name, o.kid, d)?.id === 'choir') { o.brain.forceNext = 'choir'; if (o.brain.state === 'idle' && !o.brain.frozen) o.brain.timer = Math.min(o.brain.timer, 0.5); }   // standing about: they come now
        }
      }
      ch.lookAtYaw(Math.PI + Math.sin(ch.t * 0.5 + ch.name.length) * 0.14);                   // the hymn book is up the lane
      const k = Math.sin(ch.t * 0.7 + ch.name.length);
      ch.pose = k > 0.55 ? 'talk' : k > -0.2 ? 'decorate' : 'bow';
    },
  };

  return { tasks: [call, stepInside, run, ...(toTown ? [toTown] : []), postRound, ...(postLeave ? [postLeave] : []), woodRun, sledRun, choir], choirAt };
}
