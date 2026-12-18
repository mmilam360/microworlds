// Set-piece activities: longer, staged things one villager (or the whole group) does, the kind worth watching for minutes.
//   skating        walk to the bench by the frozen pond, put skates on, glide, take them off
//   marshmallows   stand by the fire with a roasting stick, toast golden -> brown -> eat
//   the old shed   blown down by a gust, rebuilt log-by-log two-handed
//   house repairs  weathered houses get a full staged renovation worksite (drop cloth, paint can + brush dip/stroke OR toolbox + hammer/saw)
import * as THREE from 'three';
import { rbox, ball, cyl, rnd, clamp } from './shapes.js';
import { faceYaw } from './brain.js';
import { makeProp } from './props.js';


export function makeSetPieces(o) {
  const { world, group, obstacles, pond, benchAt, fireAt, shed } = o;

  // ---------------------------------------------------------------- skating
  const skatePairs = { free: 3 };
  const sb = benchAt || { x: pond.x + (pond.rx || 2.5) + 0.6, z: pond.z };
  const skateCratePos = { x: sb.x + 1.05, y: 0.28, z: sb.z + 0.15 };
  {
    const rack = new THREE.Group();
    rack.position.set(skateCratePos.x, 0, skateCratePos.z);
    const box = rbox(0.62, 0.28, 0.38, '#7a5638', { r: 0.02 }); box.position.y = 0.14; box.castShadow = true; rack.add(box);
    for (const dx of [-0.15, 0.15]) {
      const boot = rbox(0.18, 0.16, 0.11, '#3a3f4d', { r: 0.02 }); boot.position.set(dx, 0.36, 0); rack.add(boot);
      const blade = rbox(0.18, 0.03, 0.03, '#cfd6e2', { r: 0.008 }); blade.position.set(dx, 0.27, 0); rack.add(blade);
    }
    group.add(rack);
  }
  const skateItem = () => { const g = new THREE.Group(); for (const s of [-1, 1]) { const boot = rbox(0.3, 0.24, 0.16, '#3a3f4d', { r: 0.03 }); boot.position.set(s * 0.14, 0, 0); g.add(boot); const blade = rbox(0.3, 0.045, 0.05, '#cfd6e2', { r: 0.01 }); blade.position.set(s * 0.14, -0.15, 0.01); g.add(blade); } return g; };
  const skating = () => world.characters.filter((c) => c.skatesOn && !c.hidden).length;

  const skateGear = {
    id: 'skateGear', spot: 'skateBench', pose: 'sit', dur: [3.2, 4.2], indoor: false, micro: false,
    weight: (c) => (c.pI < 0.65 && !c.ch.skatesOn && skatePairs.free > 0 && skating() < 3 ? (c.daylight > 0.3 ? 2.4 : 1.4) + (c.kid ? 1.2 : 0) : 0),
    enter(ch, w, br) { br.st.t = 0; ch.holdItem(skateItem(), 'both', { fromWorld: skateCratePos, dur: 0.3 }); },
    update(dt, ch, w, br) {
      br.st.t += dt;
      ch.lookAtYaw(faceYaw(ch.root.position, { x: pond.x, z: pond.z }));
      if (!br.st.geared && br.st.t > 1.7) {
        br.st.geared = true; ch.setSkates(true); skatePairs.free--; ch.pose = 'sit'; ch.moving = false;
      }
      if (!br.st.held && br.st.t > 2.6) { br.st.held = true; ch.holdItem(null); }
    },
    exit(ch, w, br) { ch.brain.forceNext = br.st.geared ? 'skate' : null; },
  };

  const skateTrail = o.trail || (() => {});
  const skate = {
    id: 'skate', pose: 'skate', travelPose: 'skate', speed: 1.7, dur: [0.4, 0.8], outdoor: true, micro: false,
    weight: (c) => (c.ch.skatesOn ? 5 : 0),
    waypoints: () => { const pts = []; for (let i = 0; i < 3; i++) { const a = rnd(0, 6.28), r = rnd(0.15, 0.72); const p = { x: pond.x + Math.cos(a) * r * pond.rx, z: pond.z + Math.sin(a) * r * pond.rz }; pts.push(p); } return pts; },
    travelUpdate(dt, ch, w, br) {
      const p = ch.root.position, L = br.st.last;
      if (L) skateTrail(L.x, L.z, p.x, p.z);
      br.st.last = { x: p.x, z: p.z };
    },
    enter(ch, w, br) { if (!ch.skatesOn) { ch.brain.endTask('invalid'); return; } },
    exit(ch, w, br) { ch.brain.forceNext = ch.skatesOn ? 'skateOff' : null; },
  };

  const skateOff = {
    id: 'skateOff', spot: 'skateBench', pose: 'sit', dur: [3.0, 3.8], micro: false,
    weight: (c) => (c.ch.skatesOn ? 6 : 0),
    enter(ch) { const p = ch.root.position; ch.holdItem(skateItem(), 'both', { fromWorld: { x: p.x, y: 0.16, z: p.z }, dur: 0.3 }); },
    update(dt, ch, w, br) {
      br.st.t = (br.st.t || 0) + dt; ch.lookAtYaw(faceYaw(ch.root.position, { x: pond.x, z: pond.z }));
      if (!br.st.off && br.st.t > 1.6) { br.st.off = true; ch.setSkates(false); skatePairs.free++; }
      if (!br.st.held && br.st.t > 2.8) { br.st.held = true; ch.holdItem(null, 'both', { toWorld: skateCratePos, dur: 0.28 }); }
    },
    // A blocked walking leg must not abandon skates on the villager's feet. Retry the bench
    // return until the seated take-off actually happened, rather than drift into unrelated work.
    exit(ch, w, br) { ch.brain.forceNext = ch.skatesOn ? 'skateOff' : null; br.st = {}; },
  };

  // ---------------------------------------------------------------- marshmallows
  // Visible fire-side bucket of roasting sticks so villagers pick up & return real props in frame instead of spawning them.
  const stickBucketPos = { x: fireAt.x + 1.15, y: 0.48, z: fireAt.z + 0.55 };
  {
    const b = new THREE.Group();
    b.position.set(stickBucketPos.x, 0, stickBucketPos.z);
    const tub = cyl(0.22, 0.17, 0.34, '#6e4b30', 10); tub.position.y = 0.17; tub.castShadow = true; b.add(tub);
    const rim = cyl(0.23, 0.23, 0.04, '#3d3f44', 10); rim.position.y = 0.31; b.add(rim);
    for (let i = 0; i < 4; i++) {
      const a = i * 1.45 + 0.3;
      const st = cyl(0.014, 0.018, 0.95, '#8b6a43', 6);
      st.position.set(Math.cos(a) * 0.06, 0.52, Math.sin(a) * 0.06);
      st.rotation.set(Math.sin(a) * 0.16, 0, -Math.cos(a) * 0.16);
      b.add(st);
    }
    group.add(b);
  }
  const roastItem = () => { const g = new THREE.Group(); const stick = cyl(0.016, 0.02, 1.5, '#8b6a43', 8); stick.rotation.x = Math.PI / 2; stick.position.z = 0.45; g.add(stick); const mall = ball(0.07, '#fff8ea', { ws: 10, hs: 8 }); mall.position.set(0, 0.02, 1.18); g.add(mall); g.userData.mall = mall; return g; };

  const roastMarshmallows = {
    id: 'roast', spot: 'fireStand', pose: 'roast', dur: [11, 17], outdoor: true, micro: false,
    weight: (c) => (c.daylight > 0.05 ? (1.9 + c.nightness * 1.6) * o.fireCrowd(c.ch) : 0),
    waypoints: (c, w, ch) => { const s = w.claim('fireStand', ch); return s ? [{ x: stickBucketPos.x - 0.35, z: stickBucketPos.z + 0.25 }, s] : null; },
    enter(ch, w, br) { br.st.t = 0; br.st.eaten = false; ch.holdItem(roastItem(), 'both', { fromWorld: stickBucketPos, dur: 0.32 }); },
    update(dt, ch, w, br) {
      br.st.t += dt;
      const stick = ch.item; if (!stick) { br.endTask('invalid'); return; }
      const dir = ch.root.worldToLocal(new THREE.Vector3(fireAt.x, 0.55, fireAt.z)).normalize();
      stick.rotation.set(-Math.asin(clamp(dir.y, -0.9, 0.9)), Math.atan2(dir.x, dir.z), 0, 'YXZ');
      const hot = clamp(br.st.t / 3, 0, 1) * 0.25 + (Math.random() < 0.06 ? 0.05 : 0);
      br.st.doneness = clamp((br.st.doneness || 0) + hot * 0.16, 0, 1.25);
      const mall = stick.userData.mall; if (mall) {
        mall.material.color.set(br.st.doneness < 0.55 ? '#fff8ea' : br.st.doneness < 1 ? '#f2c14e' : '#8a6238');
        if (Math.random() < 0.05) world.fx.puff(fireAt.x + rnd(-0.2, 0.2), 0.95, fireAt.z + rnd(-0.2, 0.2), { color: '#ffd8a0', size: 0.06, grow: 0.5, life: 0.8, vy: 0.8, opacity: 0.6 });
      }
      if (br.st.doneness > 1.05 && !br.st.eaten) { br.st.eaten = true; ch.pose = 'bow'; br.timer = Math.min(br.timer ?? 99, 1.4); }
    },
    exit(ch) { ch.holdItem(null, 'both', { toWorld: stickBucketPos, dur: 0.28 }); ch.pose = 'idle'; },
  };

  // ---------------------------------------------------------------- the old shed
  const S = shed.scale || 1.15, HW = 1.2 * S, YAW = shed.group.rotation.y, BASE = shed.group.position.clone();
  const shedState = { standing: true, nextBlow: world.t + 160 + rnd(0, 200), logs: [], placedLogs: [], placed: 0, needed: shed.logCount || 6, t: 0, anim: null, tip: 0, carried: 0 };
  const setTip = (th) => {
    shedState.tip = th; shed.group.rotation.z = th;
    const dx = HW - HW * Math.cos(th), dy = -HW * Math.sin(th);
    shed.group.position.set(BASE.x + dx * Math.cos(YAW), BASE.y + Math.max(0, dy) * 0.999, BASE.z - dx * Math.sin(YAW));
    shed.setShadowFactor?.(clamp(1 - Math.abs(th) / 0.75, 0, 1));
  };
  const logMesh = (i) => { const g = cyl(0.13, 0.13, 0.95, i % 2 ? '#8a5a36' : '#a2703f', 10); g.rotation.z = Math.PI / 2; g.castShadow = true; return g; };
  const putDown = (lg, x, z) => {
    lg.position.set(x, 0.13, z); lg.rotation.set(0, rnd(0, 6.28), Math.PI / 2); group.add(lg);
    lg.userData.ob = { x, z }; lg.userData.by = null;
  };
  const lift = (lg) => { lg.userData.ob = null; };
  let drops = null;
  const findDrops = () => {
    const out = [], toward = Math.atan2(-shed.z, -shed.x);
    for (const r of [2.4, 2.9, 3.4, 4.0]) for (let k = 0; k <= 12 && out.length < 4; k++) {
      const a = toward + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.22, q = { x: shed.x + Math.cos(a) * r, z: shed.z + Math.sin(a) * r };
      if (!world.free(q) || out.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 1.1)) continue;
      out.push({ x: q.x, z: q.z, yaw: faceYaw(q, shed), tol: 0.45 });
    }
    return out.length ? out : [{ x: shed.x, z: shed.z + 3, yaw: Math.PI, tol: 0.6 }];
  };
  const dropOffAt = () => { drops ||= findDrops(); return { ...drops[shedState.placed % drops.length] }; };
  const scatterLogs = () => {
    drops ||= findDrops();
    for (let i = 0; i < shedState.needed; i++) {
      const lg = logMesh(i); let x = shed.x - 2.6, z = shed.z + 2.6;
      if (!world.free({ x, z })) { x = shed.x; z = shed.z + 2.5; }
      for (let k = 0; k < 48; k++) {
        const a = rnd(-0.4, Math.PI + 0.4), r = rnd(2.3, k < 36 ? 4.4 : 5.0);
        const q = { x: shed.x + Math.cos(a) * r, z: shed.z + Math.sin(a) * r * 0.8 + 0.6 };
        const minDropDist = (k < 36 ? drops : drops.slice(0, 1)).some((d) => Math.hypot(d.x - q.x, d.z - q.z) < 1.8);
        if (world.free(q) && !minDropDist && !shedState.logs.some((l) => Math.hypot(l.position.x - q.x, l.position.z - q.z) < 0.8)) { x = q.x; z = q.z; break; }
      }
      putDown(lg, x, z); shedState.logs.push(lg);
    }
  };

  const collapse = () => {
    if (!shedState.standing || shedState.anim) return;
    shedState.standing = false; shedState.placed = 0; shedState.t = 0; shedState.anim = 'fall'; shedState.downAt = world.t;
    scatterLogs();
    for (let i = 0; i < 14; i++) world.fx.puff(shed.x + rnd(-1.6, 1.6), rnd(0.2, 1.6), shed.z + rnd(-1, 1.8), { color: '#f4f8fc', size: 0.32, grow: 2.3, life: 1.7, vy: 0.5, opacity: 0.85, gravity: 0.4 });
    for (const c of world.characters.filter((x) => !x.hidden).sort((p, q) => Math.hypot(p.x - shed.x, p.z - shed.z) - Math.hypot(q.x - shed.x, q.z - shed.z)).slice(0, 3)) c.brain.reactTo('notice', { toward: { x: shed.x, z: shed.z } });
  };
  const standBackUp = () => {
    shedState.anim = 'rise'; shedState.t = 0;
    for (const lg of [...shedState.logs, ...shedState.placedLogs]) { lift(lg); group.remove(lg); }
    shedState.logs = []; shedState.placedLogs = [];
    for (let i = 0; i < 10; i++) world.fx.puff(shed.x + rnd(-1.2, 1.2), rnd(0.3, 1.6), shed.z + rnd(-1, 1.4), { color: '#ffffff', size: 0.24, grow: 1.8, life: 1.4, vy: 0.4, opacity: 0.7, gravity: 0.3 });
    for (const c of world.characters) if (!c.hidden && Math.hypot(c.x - shed.x, c.z - shed.z) < 7 && c.brain.task?.id !== 'rebuild') c.brain.reactTo('cheer');
  };

  const rebuild = {
    id: 'rebuild', errand: true, noAbort: true, stormProof: true, pose: 'crouch', travelPose: 'carry', dur: [1.0, 1.4], outdoor: true, micro: false,
    weight: (c) => (!shedState.standing && !shedState.anim && shedState.logs.some((l) => l.userData.ob && !l.userData.by) && c.daylight > 0.15 && !c.ch.skatesOn ? 11 + Math.min(60, Math.max(0, world.t - (shedState.downAt ?? world.t) - 40) * 0.35) : 0),
    waypoints(c, w, ch, br) {
      const free = shedState.logs.filter((l) => l.userData.ob && !l.userData.by).sort((p, q) => Math.hypot(p.position.x - ch.x, p.position.z - ch.z) - Math.hypot(q.position.x - ch.x, q.position.z - ch.z));
      const lg = free[0]; if (!lg) return null;
      lg.userData.by = ch; lg.userData.at = world.t; br.st.log = lg; br.st.holding = false;
      const at = { x: lg.position.x, z: lg.position.z };
      return [{ ...at, tol: 0.5 }, dropOffAt(ch)];
    },
    onReach(i, ch, w, br) {
      if (i !== 0 || !br.st.log) return;
      const lg = br.st.log;
      const fromWorld = lg.getWorldPosition(new THREE.Vector3());
      lift(lg); lg.rotation.set(0, 0, Math.PI / 2); lg.position.set(0, 0.02, 0.05);
      ch.holdItem(lg, 'both', { fromWorld, dur: 0.34 }); br.st.holding = true; shedState.carried++;
    },
    enter(ch, w, br) {
      const lg = br.st.log; if (!lg || !br.st.holding) { br.endTask('invalid'); return; }
      const yaw = ch.root.rotation.y;
      // Detach the SAME carried log without Character._stowPrev: its shrink/delete queue would erase
      // this staged log before the rising shed can incorporate it.
      group.attach(lg); ch.item = null; ch.carryMode = false; ch.__hapHeld = null;
      const q = { x: ch.x + Math.sin(yaw) * 0.5, z: ch.z + Math.cos(yaw) * 0.5 };
      const gy = world.groundY(q.x, q.z);
      lg.position.copy(group.worldToLocal(new THREE.Vector3(q.x, gy + 0.13, q.z)));
      lg.rotation.set(0, rnd(0, 6.28), Math.PI / 2); lg.visible = true;
      lg.userData.ob = { x: q.x, z: q.z }; lg.userData.by = null;
      shedState.logs = shedState.logs.filter((l) => l !== lg);
      shedState.placedLogs.push(lg);
      br.st.log = null; br.st.holding = false;
      shedState.placed++; world.fx.puff(ch.root.position.x, 0.4, ch.root.position.z, { color: '#ffffff', size: 0.22, grow: 1.3, life: 0.9, vy: 0.6 });
      if (shedState.placed >= shedState.needed) standBackUp();
    },
    update(dt, ch, w, br) { ch.lookAtYaw(faceYaw(ch.root.position, shed)); },
    exit(ch, w, br) {
      const lg = br.st?.log; if (!lg) return;
      if (br.st.holding) { if (ch.item === lg) { ch.item = null; ch.carryMode = false; } putDown(lg, ch.x + rnd(-0.4, 0.4), ch.z + rnd(-0.4, 0.4)); }
      else {
        lg.userData.by = null; lg.userData.fails = (lg.userData.fails || 0) + 1;
        if (lg.userData.fails >= 2) {
          for (let k = 0; k < 24; k++) { const q = { x: shed.x + rnd(-2.2, 2.2), z: shed.z + 2.6 + rnd(0, 1.6) }; if (world.free(q)) { lg.position.set(q.x, 0.13, q.z); lg.userData.ob = { x: q.x, z: q.z }; lg.userData.fails = 0; break; } }
        }
      }
      br.st.log = null; br.st.holding = false;
    },
  };

  const update = (dt, env) => {
    for (const lg of shedState.logs) {
      const by = lg.userData.by; if (!by || world.t - (lg.userData.at || 0) < 4) continue;
      const gone = by.hidden || (by.brain.task?.id !== 'rebuild' && by.item !== lg);
      if (!gone) continue;
      if (by.item === lg) by.holdItem(null);
      lg.userData.by = null;
      if (!lg.userData.ob) for (let k = 0; k < 24; k++) { const q = { x: shed.x + rnd(-2.2, 2.2), z: shed.z + 2.6 + rnd(0, 1.6) }; if (world.free(q)) { putDown(lg, q.x, q.z); break; } }
    }
    for (const lg of shedState.logs) if (lg.userData.by && lg.userData.ob && world.t - (lg.userData.at || 0) > 45) {
      lg.userData.by = null; lg.userData.fails = (lg.userData.fails || 0) + 1;
      if (lg.userData.fails >= 2) for (let k = 0; k < 24; k++) { const q = { x: shed.x + rnd(-2.2, 2.2), z: shed.z + 2.6 + rnd(0, 1.6) }; if (world.free(q)) { lg.position.set(q.x, 0.13, q.z); lg.userData.ob = { x: q.x, z: q.z }; lg.userData.fails = 0; break; } }
    }
    if (shedState.anim === 'fall') { shedState.t += dt; const k = Math.min(1, shedState.t / 1.1), e = k * k * (3 - 2 * k); setTip(-1.22 * e); if (k >= 1) { shedState.anim = null; world.fx.puff(shed.x + 1.6, 0.3, shed.z, { color: '#ffffff', size: 0.4, grow: 2.4, life: 1.4, vy: 0.5, opacity: 0.8 }); } }
    else if (shedState.anim === 'rise') { shedState.t += dt; const k = Math.min(1, shedState.t / 1.8), e = 1 - (1 - k) ** 3; setTip(-1.22 * (1 - e)); if (k >= 1) { setTip(0); shedState.standing = true; shedState.nextBlow = world.t + 520 + rnd(0, 500); shedState.anim = null; } }
    else if (shedState.standing && world.t >= shedState.nextBlow) collapse();
  };

  // ---------------------------------------------------------------- house repairs
  const repairSites = new Map();
  const pendingRepair = () => Object.entries(world.director.s.houses).find(([id, h]) => h?.state === 'needs-repair' && h.repairSpot && !repairSites.has(id));
  const repairHouse = {
    id: 'repairHouse', errand: true, noAbort: true, stormProof: false, pose: 'idle', travelPose: 'idle', dur: [0.8, 1.2], outdoor: true, micro: false,
    weight: (c) => {
      const need = pendingRepair();
      return need && c.daylight >= 0.15 && !c.ch.skatesOn ? 8 + Math.min(45, Math.max(0, world.t - (need[1].lastNeedsSince ?? world.t)) * 0.25) : 0;
    },
    waypoints(c, w, ch, br) {
      const need = pendingRepair(); if (!need) return null;
      const [id, h] = need, house = w.theme.props.happenings.geo.houses[Number(id.replace('house_', ''))];
      if (!house) return null;
      br.st.repair = { id, h, house }; repairSites.set(id, ch);
      return [{ x: ch.x, z: ch.z, tol: 0.3 }];
    },
    enter(ch, w, br) {
      const plan = br.st.repair; if (!plan || !w.director.startHouseRepair(plan.id)) { br.endTask('invalid'); return; }
      const { id, h, house } = plan;
      br.st.handoff = true;
      const run = w.theme.props.happenings.routine(ch, 'repairHouse', function* (H) {
        let completed = false;
        H.onEnd(() => { repairSites.delete(id); if (!completed && h.state === 'repairing') { h.state = 'needs-repair'; w.director.dirty = true; } });
        let hash = 0; for (const c of id) hash = (hash * 31 + c.charCodeAt(0)) | 0;
        const paint = Math.abs(hash) % 2 === 0, spot = H.geo.snap(h.repairSpot, 5), yaw = h.repairSpot.yaw ?? house.yaw ?? 0;
        if (!spot) throw new Error('no free repair spot');
        const pts = [];
        for (const r of [0.8, 1.4, 2]) for (let k = 0; k < 16 && pts.length < 3; k++) {
          const q = { x: spot.x + Math.cos(k * Math.PI / 8) * r, z: spot.z + Math.sin(k * Math.PI / 8) * r };
          if (w.free(q) && pts.every((p) => H.dist(p, q) > 0.8)) pts.push(q);
        }
        if (pts.length < 3) throw new Error('no free repair staging area');
        const gear = [], names = paint ? ['drop_cloth', 'paint_can', 'step_ladder'] : ['toolbox', 'timber_plank'];
        for (const [i, name] of names.entries()) {
          const carry = yield H.fetchFromDoor(ch, () => makeProp(name, { carry: true }), { house, hand: name === 'paint_can' || name === 'toolbox' ? 'A' : 'both' });
          gear.push(yield H.stageProp(ch, carry, pts[i], { yaw }));
        }
        const tool = yield H.fetchFromDoor(ch, () => makeProp(paint ? 'paint_brush' : 'hammer'), { house });
        const wall = { x: spot.x + Math.sin(yaw) * 0.5, y: w.groundY(spot.x, spot.z) + 1.05, z: spot.z + Math.cos(yaw) * 0.5 };
        let work = 0;
        while (work < 180) {
          if (paint) {
            yield H.walk(ch, gear[1].position, { tol: 0.5 });
            H.work(ch, gear[1].position, { kind: 'dip' }); yield H.wait(1.3); H.stopWork(ch);
            yield H.walk(ch, gear[2].position, { tol: 0.3 });
            yield H.climbLadder(ch, gear[2].position, 0.62, { yaw: h.repairSpot.yaw });
          } else yield H.walk(ch, spot, { tol: 0.3 });
          H.face(ch, wall); H.work(ch, wall, { kind: paint ? 'paint' : 'hammer' });
          let left = Math.min(15, 180 - work);
          yield { tick(dt) { const n = Math.min(dt, left); left -= n; work += n; w.director.tickHouseRepair(id, n); return left <= 1e-8; } };
          H.stopWork(ch);
          if (paint) yield H.descendLadder(ch, gear[2].position);
        }
        yield H.returnToOrigin(ch, tool);
        for (const prop of gear.reverse()) yield H.returnToOrigin(ch, prop);
        if (h.repairProgress >= 180 - 1e-6) { w.director.completeHouseRepair(id); completed = true; }
      }, { maxDur: 480 });
      if (!run) { br.st.handoff = false; h.state = 'needs-repair'; br.endTask('invalid'); }
    },
    exit(ch, w, br) {
      if (br.st.handoff) return;
      if (br.st.repair) repairSites.delete(br.st.repair.id);
    },
  };

  return {
    update,
    tasks: [skateGear, skate, skateOff, roastMarshmallows, rebuild, repairHouse],
    state: shedState,
    poke: { collapse, standBackUp },
  };
}
