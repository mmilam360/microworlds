// Errands with a purpose, for a town with streets. People go somewhere and do something there: call on a neighbour (knock, wait, go in, come out
// an hour later), carry a Blender woven market basket from a stall to a door, deliver mail with a canvas postal sack, fetch a strapped firewood
// bundle from beyond the gate, borrow a sled, or sing in the church choir.
import * as THREE from 'three';
import { rbox, rnd, pick, clamp } from './shapes.js';
import { faceYaw } from './brain.js';
import { activeRitual } from './rituals.js';
import { makeProp } from './props.js';

const basket = () => makeProp('market_basket', { carry: true });
const satchel = () => makeProp('mail_sack', { carry: true });
const logBundle = () => makeProp('firewood_bundle', { carry: true });
// the borrowed sled, held low in both hands while it is dragged
const dragSled = () => {
  const g = new THREE.Group();
  const board = rbox(0.78, 0.06, 0.36, '#c8553d', { r: 0.03 }); board.position.y = 0.12; g.add(board);
  for (const s of [-1, 1]) { const r = rbox(0.86, 0.035, 0.035, '#6f6a73', { r: 0.012 }); r.position.set(0, 0.04, s * 0.15); g.add(r); }
  const rope = rbox(0.34, 0.02, 0.02, '#e8dcc2', { r: 0.008 }); rope.position.set(0, 0.13, 0); g.add(rope);
  g.scale.setScalar(0.8); g.position.set(0, -0.04, 0.32); g.rotation.x = 0.08; return g;
};

export function makeTownLife({ world, doors, ownDoor, stalls, gates, bounds, parcels, sleds = [] }) {
  const inside = (d) => d.x > bounds.minX + 0.6 && d.x < bounds.maxX - 0.6 && d.z > bounds.minZ + 0.6 && d.z < bounds.maxZ - 0.6;
  const built = d => world.theme?.props?.growth?.isBuilt(d.house) ?? true;
  const usable = doors.map((d, i) => ({ d, i })).filter((q) => inside(q.d));
  const pickDoor = (ch, w, { far = 0.5 } = {}) => {
    const pool = doors.filter((d) => d !== ownDoor && built(d) && w.free({ x: d.x, z: d.z }));
    if (!pool.length) return null;
    const scored = pool.map((d) => ({ d, s: 1 + far * Math.hypot(d.x - ch.root.position.x, d.z - ch.root.position.z) / 12 })); let r = Math.random() * scored.reduce((a, b) => a + b.s, 0);
    for (const q of scored) { r -= q.s; if (r <= 0) return q.d; } return scored[0].d;
  };
  const day = (c) => c.daylight > 0.25 && !c.heavy && !c.ch.skatesOn && c.nightness < 0.6;
  const adultFree = (c) => !c.kid && c.daylight > 0.3 && !c.heavy && !c.ch.skatesOn && c.nightness < 0.6;

  const now = () => (world.director?.nowFn ? world.director.nowFn() : new Date());
  const hourOf = () => { const d = now(); return d.getHours() + d.getMinutes() / 60; };
  const weekday = () => { const w = now().getDay(); return w > 0 && w < 7; };
  const dayOf = () => { const d = now(); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  let postman = null;
  const vic = () => world.director?.state?.vic || null;
  const roundDone = () => vic()?.postDay === dayOf();
  const postmanOf = () => (postman ||= world.characters.find((c) => c.name === 'Otto' && !c.kid) || world.characters.find((c) => !c.kid) || null);

  const call = {
    id: 'callOnNeighbour', errand: true, pose: 'idle', dur: [3.4, 3.8], outdoor: true, micro: false,
    weight: (c) => (day(c) ? 2.6 : 0),
    waypoints(c, w, ch, br) { const d = pickDoor(ch, w); if (!d) return null; br.callAt = { x: d.x, z: d.z, yaw: d.yaw, doorIdx: d.doorIdx, doorSpec: d.doorSpec, house: d.house }; return [{ x: d.x, z: d.z, yaw: d.yaw + Math.PI, tol: 0.3 }]; },
    enter(ch, w, br) { br.st.t = 0; },
    update(dt, ch, w, br) {
      br.st.t += dt; ch.lookAtYaw(null);
      ch.pose = br.st.t > 0.5 && br.st.t < 2.6 && Math.floor((br.st.t - 0.5) * 2.2) % 2 === 0 ? 'poke' : 'idle';
    },
    exit(ch, w, br) { if (br.st.t > 3 && br.callAt) { br.visitAt = br.callAt; br.forceNext = 'stepInside'; } },
  };
  const stepInside = { id: 'stepInside', hide: true, dur: [28, 85], micro: false, weight: () => 0, waypoints: (c, w, ch) => [{ x: ch.root.position.x, z: ch.root.position.z }] };

  const run = {
    id: 'marketRun', errand: true, pose: 'idle', dur: [2.6, 3.2], outdoor: true, micro: false,
    weight: (c) => (!c.kid && day(c) && stalls.length && c.daylight > 0.4 ? 2.4 : 0),
    waypoints(c, w, ch, br) {
      const s = pick(stalls), d = pickDoor(ch, w, { far: 0.9 }); if (!s || !d || !w.free(s)) return null;
      br.st.market = { s, d }; return [{ x: s.x, z: s.z, yaw: s.yaw, tol: 0.35 }];
    },
    enter(ch, w, br) {
      const { s, d } = br.st.market, engine = w.theme.props.happenings;
      const house = engine.geo.houses.find((h) => Math.hypot(h.door.x - d.x, h.door.z - d.z) < 0.1);
      if (!house) { br.endTask('invalid'); return; }
      engine.routine(ch, 'marketRun', function* (H) {
        const carry = yield H.fetchFromStand(ch, basket, { stand: s, hand: 'both' });
        yield H.returnToOrigin(ch, carry, { kind: 'door', house });
      }, { maxDur: 480 });
    },
  };

  const far = gates.find((g) => g.id === 'far');
  const toTown = far ? {
    id: 'toTown', offstage: true, dur: [0, 0], away: [50, 125], noAbort: true, micro: false,
    weight: (c) => (c.daylight > 0.3 && !c.heavy && c.nightness < 0.5 && c.t > c.ch.nextLeaveAt - 20 ? 1.5 : 0),
    waypoints: () => [{ ...far.approach }, { ...far.edge, tight: true }, { ...far.far, gate: far }],
  } : null;

  const parcelItem = () => {
    const g = makeProp('wrapped_parcel');
    g.userData.parcel = true; return g;
  };
  const postRound = {
    id: 'postRound', errand: true, noAbort: true, pose: 'idle', travelPose: 'idle', dur: [2.2, 2.8], outdoor: true, micro: false,
    weight: (c) => (c.ch === postmanOf() && weekday() && !roundDone() && hourOf() >= 9 && hourOf() < 13 && adultFree(c) && c.ch.brain.lastTask !== 'woodRun' ? 2.6 : 0),
    waypoints(c, w, ch, br) {
      if (!br.post || br.post.i >= br.post.list.length) {
        const pool = usable.filter((q) => q.d !== ownDoor && built(q.d));
        if (!pool.length) return null;
        const want = Math.min(pool.length, 3 + Math.floor(Math.random() * 3));
        const left = pool.slice(), list = []; let at = { x: ch.x, z: ch.z };
        while (list.length < want && left.length) {
          let bi = 0, bd = 1e9;
          for (let k = 0; k < left.length; k++) { const d = Math.hypot(left[k].d.x - at.x, left[k].d.z - at.z); if (d < bd) { bd = d; bi = k; } }
          const q = left.splice(bi, 1)[0]; list.push(q); at = q.d;
        }
        br.post = { list, i: 0 }; if (vic()) { vic().postDay = dayOf(); world.director.dirty = true; world.director.save?.(); }
      }
      return [{ x: ch.x, z: ch.z, tol: 0.3 }];
    },
    enter(ch, w, br) {
      const engine = w.theme.props.happenings, list = br.post?.list || [];
      if (!engine || !list.length) { br.endTask('invalid'); return; }
      br.st.handoff = true;
      const run = engine.routine(ch, 'postRound', function* (H) {
        let ok = false;
        H.onEnd(() => { if (!ok) br.post = null; });
        // The sack comes out of a real door that is not on today's round; it stays the SAME sack for all deliveries.
        const origin = usable.find((q) => built(q.d) && !list.some((l) => l.i === q.i)) || usable.find(q => built(q.d));
        const house = origin && H.geo.houses.find((h) => h.door && Math.hypot(h.door.x - origin.d.x, h.door.z - origin.d.z) < 0.1);
        if (!house) throw new Error('no real door for the postal sack');
        const sack = yield H.fetchFromDoor(ch, () => {
          const s = satchel();
          for (let i = 0; i < list.length; i++) { const p = parcelItem(); p.position.set(rnd(-0.08, 0.08), 0.06 + rnd(0, 0.05), rnd(-0.07, 0.07)); p.visible = false; s.add(p); }
          return s;
        }, { house, hand: 'both' });
        for (const q of list) {
          const d = q.d;
          if (!(yield H.walk(ch, { x: d.x, z: d.z }, { tol: 0.35, travelPose: 'carry' }))) continue;
          H.face(ch, d); H.pose(ch, 'crouch');
          const parcel = sack.prop.children.find((c) => c.userData.parcel && !c.userData.done);
          if (parcel) {
            parcel.userData.done = true; parcel.visible = true;
            const from = parcel.getWorldPosition(new THREE.Vector3());
            H.root.attach(parcel);
            // Same doorstep spot the parcel system uses, so the resting parcel continues the carried one.
            const back = 0.42, out = 0.34 * (q.i % 2 ? 1 : -1);
            const tx = d.x - Math.sin(d.yaw) * back + Math.cos(d.yaw) * out, tz = d.z - Math.cos(d.yaw) * back - Math.sin(d.yaw) * out;
            const to = new THREE.Vector3(tx, w.groundY(tx, tz) + 0.02, tz);
            let elapsed = 0;
            yield { tick(dt) { elapsed += dt; const k = Math.min(1, elapsed / 0.35); parcel.position.lerpVectors(from, to, k); return k >= 1; } };
            if (H.depositParcel(ch, parcel, q.i)) { /* persistent doorstep owns the SAME mesh */ }
            else { sack.prop.attach(parcel); parcel.visible = false; parcel.userData.done = false; }
          } else throw new Error('postal sack ran out of actual parcels');
          yield H.wait(0.3);
        }
        yield H.returnToOrigin(ch, sack);
        ok = true; br.post = null; br.forceNext = 'postLeave'; br.timer = 0.15;
      }, { maxDur: 480 });
      if (!run) { br.st.handoff = false; br.endTask('invalid'); }
    },
    exit(ch, w, br) {
      ch.pose = 'idle'; if (br.st.handoff) return;
      if (!br.post) return;
      if ((br.post.tries = (br.post.tries || 0) + 1) > 2) { br.post.i++; br.post.tries = 0; }
      if (br.post.i < br.post.list.length) br.forceNext = 'postRound';
      else { br.post = null; br.forceNext = 'postLeave'; }
    },
  };
  const postLeave = far ? {
    id: 'postLeave', offstage: true, dur: [0, 0], away: [60, 100], noAbort: true, micro: false, weight: () => 0,
    waypoints: () => [{ ...far.approach }, { ...far.edge, tight: true }, { ...far.far, gate: far }],
  } : null;

  const woodRun = {
    id: 'woodRun', errand: true, noAbort: true, pose: 'idle', travelPose: 'idle', dur: [1.7, 2.1], outdoor: true, micro: false,
    weight: (c) => (far && adultFree(c) && c.daylight > 0.35 && c.ch.brain.lastTask !== 'postRound' && c.ch.brain.lastTask !== 'postLeave'
      && !world.characters.some((o) => o !== c.ch && o.brain.task?.id === 'woodRun') ? 1.5 : 0),
    waypoints(c, w, ch, br) { if (!far) return null; br.wood = { dest: ownDoor }; return [{ ...far.approach }, { ...far.edge, tight: true }, { ...far.far, tight: true, gate: far }]; },
    enter(ch, w, br) {
      const engine = w.theme.props.happenings;
      if (!engine || !far) { br.endTask('invalid'); return; }
      br.st.handoff = true; br.st.t = 0;
      const run = engine.routine(ch, 'woodRun', function* (H) {
        // Real off-screen fetch beyond the far gate, then the SAME bundle is carried in and burned at the existing fire.
        const carry = yield H.fetchFromOffscreen(ch, logBundle, { side: 'far', hand: 'both', speed: 1 });
        ch.hidden = true; ch.root.visible = false; br.hiddenKind = 'offstage';
        yield H.wait(rnd(1.2, 2.4));
        ch.root.position.set(far.far.x, w.groundY(far.far.x, far.far.z), far.far.z);
        ch.root.rotation.y = faceYaw(far.far, far.edge);
        ch.hidden = false; ch.root.visible = true; br.hiddenKind = null;
        const fire = H.geo.fire;
        if (fire && !(yield H.walk(ch, fire, { tol: 0.9, travelPose: 'carry', timeout: 150 }))) throw new Error('wood run did not reach the fire');
        if (fire) yield H.stokeFire(ch, carry);
        else yield H.returnToOrigin(ch, carry, { kind: 'door', house: H.nearestHouse(ch.root.position) });
        br.timer = 0.2;
      }, { maxDur: 480 });
      if (!run) { br.st.handoff = false; br.endTask('invalid'); }
    },
    exit(ch, w, br) {
      if (br.st.handoff) { ch.holdItem(null); ch.pose = 'idle'; return; }
      const wasHidden = ch.hidden;
      if (wasHidden && far) {
        ch.root.position.set(far.far.x, w.groundY(far.far.x, far.far.z), far.far.z);
        ch.root.rotation.y = faceYaw(far.far, far.edge);
        ch.hidden = false; ch.root.visible = true; br.hiddenKind = null;
        w.later(0, () => {
          if (!br.frozen && !ch.hidden && br.state === 'idle' && ch.z < -90.5) {
            br.begin(w.theme.arriveTask, [{ ...far.edge, tight: true }, { ...far.approach }]);
          }
        });
      }
      ch.holdItem(null); ch.pose = 'idle';
    },
  };

  const sledStart = [{ x: -10.4, z: 12.6 }, { x: -11.4, z: 6.4 }, { x: -19.2, z: 9.8 }, { x: -9.4, z: 12.2 }, { x: -18.8, z: 7.4 }];
  const sledFree = (w, x, z, r = 0.3) => {
    if (!w.free({ x, z })) return false;
    for (const o of w.obstacles) {
      if (o.type === 'circle') { if (Math.hypot(x - o.x, z - o.z) < o.r + r) return false; }
      else if (x > o.x0 - r && x < o.x1 + r && z > o.z0 - r && z < o.z1 + r) return false;
    }
    return true;
  };
  const putDownAt = (w, x, z) => {
    for (let r = 0.6; r <= 2.4; r += 0.3) for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, q = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r }; if (sledFree(w, q.x, q.z, 0.45)) return q; }
    return null;
  };
  const putDown = (s, w, x, z, yaw) => {
    const q = putDownAt(w, x, z) || { x: s.home.x, z: s.home.z };
    s.x = q.x; s.z = q.z; s.group.position.set(s.x, w.groundY(s.x, s.z) + 0.06, s.z); s.group.rotation.y = yaw; s.group.visible = true; s.by = null;
  };
  const pickStart = (ch, w) => {
    for (const p of sledStart) if (sledFree(w, p.x, p.z) && Math.hypot(p.x - ch.x, p.z - ch.z) > 4) return { x: p.x, z: p.z };
    return null;
  };
  const linear = (ch, w) => {
    for (const a of [Math.PI, Math.PI - 0.35, Math.PI + 0.35, Math.PI + 0.7, Math.PI - 0.7, -Math.PI / 2, Math.PI / 2]) {
      for (const len of [10.5, 9, 7.5]) {
        const yaw = a, dx = Math.sin(yaw) * len, dz = Math.cos(yaw) * len;
        const ex = ch.x + dx, ez = ch.z + dz;
        if (ex < bounds.minX + 1.2 || ex > bounds.maxX - 1.2 || ez < bounds.minZ + 1.2 || ez > bounds.maxZ - 1.2) continue;
        const curve = (Math.random() < 0.5 ? -1 : 1) * rnd(0.32, 0.72);
        const px = -Math.cos(yaw), pz = Math.sin(yaw);
        let clear = true;
        for (let k = 1, n = Math.ceil(len / 0.1); k <= n && clear; k++) {
          const t = k / n, lat = Math.sin(t * Math.PI) * curve;
          clear = sledFree(w, ch.x + dx * t + px * lat, ch.z + dz * t + pz * lat);
        }
        if (!clear) continue;
        return { x0: ch.x, z0: ch.z, dx, dz, yaw, px, pz, curve, wobble: rnd(0, 6.28), runDur: 1.05, gdur: Math.max(3.6, len / 1.55), gt: 0, phase: 'runup', spray: 0, nx: Math.sin(yaw), nz: Math.cos(yaw) };
      }
    }
    return null;
  };
  const sledRun = {
    id: 'sledRun', errand: true, noAbort: true, pose: 'carry', travelPose: 'carry', dur: [2.6, 3.0], outdoor: true, micro: false,
    weight: (c) => (c.kid && c.daylight > 0.3 && c.pI < 0.7 && !c.ch.skatesOn && sleds.some((s) => !s.by) ? 2.4 : 0),
    waypoints(c, w, ch, br) {
      const free = sleds.filter((s) => !s.by);
      if (!free.length) return null;
      let sled = free[0], bd = 1e9;
      for (const s of free) { const d = Math.hypot(s.x - ch.x, s.z - ch.z); if (d < bd) { bd = d; sled = s; } }
      const start = pickStart(ch, w); if (!start) return null;
      sled.by = ch;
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
      if (i === 1) { br.st.glides = 0; if (!br.st.gdur) { const g = linear(ch, w); if (g) Object.assign(br.st, g); } }
    },
    enter(ch, w, br) { br.st.glides = 0; if (!br.st.gdur) { const g = linear(ch, w); if (g) Object.assign(br.st, g); } },
    update(dt, ch, w, br) {
      const st = br.st;
      if (st.gdur) {
        br.timer = 1e9; st.gt += dt;
        const runFrac = 0.28;
        if (st.phase === 'runup') {
          const u = clamp(st.gt / st.runDur, 0, 1);
          const prog = runFrac * (u * u * 0.65 + u * 0.35);
          const lat = Math.sin(prog * Math.PI) * st.curve;
          const x = st.x0 + st.dx * prog + st.px * lat;
          const z = st.z0 + st.dz * prog + st.pz * lat;
          ch.root.position.set(x, w.groundY(x, z), z);
          ch.root.rotation.y = st.yaw;
          ch.moving = true; ch.pose = 'carry';
          if (u >= 1) {
            st.phase = 'glide'; st.gt = 0; ch.pose = 'sitSled'; ch.holdItem(null);
            const s = br.sled?.sled;
            if (s) { s.group.visible = true; s.group.position.set(x, w.groundY(x, z) + 0.09, z); s.group.rotation.y = st.yaw; }
          }
          return;
        }
        const u = clamp(st.gt / st.gdur, 0, 1);
        const decel = 1 - Math.pow(1 - u, 2.25);
        const prog = runFrac + (1 - runFrac) * decel;
        const drift = Math.sin(u * 5.2 + st.wobble) * 0.14 * Math.sin(u * Math.PI);
        const lat = Math.sin(prog * Math.PI) * st.curve + drift;
        const x = st.x0 + st.dx * prog + st.px * lat;
        const z = st.z0 + st.dz * prog + st.pz * lat;
        const dLat = Math.cos(prog * Math.PI) * Math.PI * st.curve;
        const tx = st.dx + st.px * dLat, tz = st.dz + st.pz * dLat;
        const heading = Math.atan2(tx, tz) + Math.sin(u * 6.5 + st.wobble) * 0.11;
        const gy = w.groundY(x, z);
        const s = br.sled?.sled;
        if (s) { s.group.visible = true; s.group.position.set(x, gy + 0.09, z); s.group.rotation.y = heading; }
        ch.root.position.set(x, gy + 0.16, z);
        ch.root.rotation.y = heading;
        ch.moving = false; ch.pose = 'sitSled';
        st.spray -= dt;
        if (st.spray <= 0 && u < 0.8) { st.spray = 0.12; world.fx.puff(x - st.nx * 0.45, gy + 0.12, z - st.nz * 0.45, { color: '#ffffff', size: 0.08, grow: 0.9, life: 0.65, vy: 0.4, vx: -st.nx * 0.6 + rnd(-0.25, 0.25), vz: -st.nz * 0.6 + rnd(-0.25, 0.25), opacity: 0.8, gravity: 1.4, tag: 'sledSpray' }); }
        if (u >= 1) {
          st.gdur = 0; st.glides++;
          if (s && s.by === ch) { putDown(s, w, x, z, heading); br.sled.carried = false; }
          ch.root.position.set(x, gy, z);
          ch.holdItem(null); ch.pose = 'idle'; ch.say?.('star', 1.4); br.timer = Math.min(br.timer ?? 9, 0.4);
        }
      } else if (br.timer > 1e8) br.timer = 0.6;
    },
    exit(ch, w, br) {
      const s = br.sled?.sled;
      if (s && s.by === ch) { if (br.sled.carried) putDown(s, w, ch.x, ch.z, ch.root.rotation.y); else s.by = null; }
      br.sled = null; ch.holdItem(null); ch.pose = 'idle';
    },
  };

  const choirSpot = (i) => ({ x: -1 + (i % 2 ? -0.72 : 0.72), z: -63.7 + Math.floor(i / 2) * 0.95 });
  const choirAt = choirSpot(2);
  const choirSlots = [];
  const singing = (o) => o && o.brain.task?.id === 'choir';
  const choirNight = (ch) => activeRitual(ch.name, ch.kid, now())?.id === 'choir';
  const choir = {
    id: 'choir', pose: 'decorate', dur: [75, 120], outdoor: true, micro: false, keepPlace: true,
    weight: (c) => {
      if (!far || !choirNight(c.ch) || c.daylight <= 0.05 || c.heavy || c.ch.skatesOn || c.ch.brain.lastTask === 'choir') return 0;
      const singers = world.characters.filter((o) => singing(o)).length;
      return 0.45 * (1 + 2 * singers);
    },
    waypoints(c, w, ch, br) {
      if (!far) return null;
      for (let i = 0; i < 6; i++) {
        const p = choirSpot(i), held = choirSlots[i];
        if (held && held !== ch && singing(held)) continue;
        if (!w.free(p)) continue;
        if (world.characters.some((o) => o !== ch && !o.hidden && Math.hypot(o.x - p.x, o.z - p.z) < 0.9)) continue;
        choirSlots[i] = ch; br.choirSlot = i;
        return [{ ...far.approach, tol: 0.5 }, { ...p, yaw: Math.PI, tol: 0.12 }];
      }
      return null;
    },
    enter(ch, w, br) { br.st.t = 0; br.st.call = 0; },
    exit(ch, w, br) { if (br.choirSlot != null && choirSlots[br.choirSlot] === ch) choirSlots[br.choirSlot] = null; br.choirSlot = null; },
    update(dt, ch, w, br) {
      br.st.t += dt;
      if (br.st.t < 240 && world.characters.some((o) => o !== ch && singing(o) && o.brain.state === 'travel')) br.timer = Math.max(br.timer, 40);
      if ((br.st.call -= dt) <= 0) {
        br.st.call = 5; const d = now();
        if (activeRitual(ch.name, ch.kid, d)?.id === 'choir') for (const o of world.characters) {
          if (o === ch || o.brain.task?.id === 'choir' || o.brain.lastTask === 'choir' || o.brain.forceNext) continue;
          if (activeRitual(o.name, o.kid, d)?.id === 'choir') { o.brain.forceNext = 'choir'; if (o.brain.state === 'idle' && !o.brain.frozen) o.brain.timer = Math.min(o.brain.timer, 0.5); }
        }
      }
      ch.lookAtYaw(Math.PI + Math.sin(ch.t * 0.5 + ch.name.length) * 0.14);
      const k = Math.sin(ch.t * 0.7 + ch.name.length);
      ch.pose = k > 0.55 ? 'talk' : k > -0.2 ? 'decorate' : 'bow';
    },
  };

  return { tasks: [call, stepInside, run, ...(toTown ? [toTown] : []), postRound, ...(postLeave ? [postLeave] : []), woodRun, sledRun, choir], choirAt };
}
