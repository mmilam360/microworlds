// Set-piece activities: longer, staged things one villager (or the whole group) does, the kind worth watching for minutes.
//
//   skating   walk to the bench by the frozen pond, SIT, pull the skates on (they appear on the feet), stand up and glide
//             across the ice leaving skate lines, then return to the bench and take them off again
//   marshmallows   sit by the fire with a long stick, hold it out over the flames; the marshmallow toasts golden, then brown,
//             then gets eaten
//   the old shed   every so often a gust takes the old shed down; the whole village turns out, carries its logs back two-handed,
//             and raises it again together
//
// Everything runs on the simulation clock through Brain tasks, so the fast-forward QA and the throttled-tab behaviour are fair.
import * as THREE from 'three';
import { rbox, ball, cyl, rnd, clamp } from './shapes.js';
import { faceYaw } from './brain.js';

export function makeSetPieces(o) {
  const { world, group, obstacles, pond, benchAt, fireAt, shed } = o;
  const onIce = (x, z) => ((x - pond.x) / (pond.rx * 1.02)) ** 2 + ((z - pond.z) / (pond.rz * 1.02)) ** 2 < 1;

  // ---------------------------------------------------------------- skating
  const skatePairs = { free: 3 };
  const skateItem = () => { const g = new THREE.Group(); for (const s of [-1, 1]) { const boot = rbox(0.3, 0.24, 0.16, '#3a3f4d', { r: 0.03 }); boot.position.set(s * 0.14, 0, 0); g.add(boot); const blade = rbox(0.3, 0.045, 0.05, '#cfd6e2', { r: 0.01 }); blade.position.set(s * 0.14, -0.15, 0.01); g.add(blade); } return g; };
  const skating = () => world.characters.filter((c) => c.skatesOn && !c.hidden).length;

  const skateGear = {
    id: 'skateGear', spot: 'skateBench', pose: 'sit', dur: [3.2, 4.2], indoor: false, micro: false,
    weight: (c) => (c.pI < 0.65 && !c.ch.skatesOn && skatePairs.free > 0 && skating() < 3 ? (c.daylight > 0.3 ? 2.4 : 1.4) + (c.kid ? 1.2 : 0) : 0),   // the lit rink is open after dark
    enter(ch, w, br) { br.st.t = 0; ch.holdItem(skateItem(), 'both'); },
    update(dt, ch, w, br) {
      br.st.t += dt;
      ch.lookAtYaw(faceYaw(ch.root.position, { x: pond.x, z: pond.z }));
      if (!br.st.geared && br.st.t > 1.7) {                                          // the boots go on the feet, visibly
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
    enter(ch) { ch.holdItem(skateItem(), 'both'); },
    update(dt, ch, w, br) {
      br.st.t = (br.st.t || 0) + dt; ch.lookAtYaw(faceYaw(ch.root.position, { x: pond.x, z: pond.z }));
      if (!br.st.off && br.st.t > 1.6) { br.st.off = true; ch.setSkates(false); skatePairs.free++; }
      if (!br.st.held && br.st.t > 2.8) { br.st.held = true; ch.holdItem(null); }
    },
    exit(ch, w, br) { ch.brain.forceNext = null; br.st = {}; },
  };

  // ---------------------------------------------------------------- marshmallows
  const roastItem = () => { const g = new THREE.Group(); const stick = cyl(0.016, 0.02, 1.5, '#8b6a43', 8); stick.rotation.x = Math.PI / 2; stick.position.z = 0.45; g.add(stick); const mall = ball(0.07, '#fff8ea', { ws: 10, hs: 8 }); mall.position.set(0, 0.02, 1.18); g.add(mall); g.userData.mall = mall; return g; };

  const roastMarshmallows = {
    id: 'roast', spot: 'fireStand', pose: 'roast', dur: [11, 17], outdoor: true, micro: false,
    weight: (c) => (c.daylight > 0.05 ? (1.9 + c.nightness * 1.6) * o.fireCrowd(c.ch) : 0),
    waypoints: (c, w, ch) => { const s = w.claim('fireStand', ch); return s ? [s] : null; },
    enter(ch, w, br) { br.st.t = 0; br.st.eaten = false; ch.holdItem(roastItem(), 'both'); },
    update(dt, ch, w, br) {
      br.st.t += dt;
      const stick = ch.item; if (!stick) { br.endTask('invalid'); return; }
      // the stick is held out over the flames: aim its tip at the fire from the carrier's own frame
      const dir = ch.root.worldToLocal(new THREE.Vector3(fireAt.x, 0.55, fireAt.z)).normalize();
      stick.rotation.set(-Math.asin(clamp(dir.y, -0.9, 0.9)), Math.atan2(dir.x, dir.z), 0, 'YXZ');
      const hot = clamp(br.st.t / 3, 0, 1) * 0.25 + (Math.random() < 0.06 ? 0.05 : 0);
      br.st.doneness = clamp((br.st.doneness || 0) + hot * 0.16, 0, 1.25);
      const mall = stick.userData.mall; if (mall) {
        mall.material.color.set(br.st.doneness < 0.55 ? '#fff8ea' : br.st.doneness < 1 ? '#f2c14e' : '#8a6238');
        if (Math.random() < 0.05) world.fx.puff(fireAt.x + rnd(-0.2, 0.2), 0.95, fireAt.z + rnd(-0.2, 0.2), { color: '#ffd8a0', size: 0.06, grow: 0.5, life: 0.8, vy: 0.8, opacity: 0.6 });
      }
      if (br.st.doneness > 1.05 && !br.st.eaten) { br.st.eaten = true; ch.pose = 'bow'; br.timer = Math.min(br.timer ?? 99, 1.4); } // one bite, task ends
    },
    exit(ch) { ch.holdItem(null); ch.pose = 'idle'; },
  };

  // ---------------------------------------------------------------- the old shed (blown down by a gust, rebuilt together)
  // It topples over its downwind edge (the far bottom corner lifts, the roof lands in the snow), its wall logs scatter, and
  // villagers each claim the nearest loose log, carry it two-handed to the shed and set it down; when all are back it rises.
  const S = shed.scale || 1.15, HW = 1.2 * S, YAW = shed.group.rotation.y, BASE = shed.group.position.clone();
  const shedState = { standing: true, nextBlow: world.t + 160 + rnd(0, 200), logs: [], placed: 0, needed: shed.logCount || 6, t: 0, anim: null, tip: 0, carried: 0 };
  const setTip = (th) => {                                                       // rotate about the downwind bottom edge, not the centre
    shedState.tip = th; shed.group.rotation.z = th;
    const dx = HW - HW * Math.cos(th), dy = -HW * Math.sin(th);                // local offset that keeps the pivot edge planted
    shed.group.position.set(BASE.x + dx * Math.cos(YAW), BASE.y + Math.max(0, dy) * 0.999, BASE.z - dx * Math.sin(YAW));
    shed.setShadowFactor?.(clamp(1 - Math.abs(th) / 0.75, 0, 1));
  };
  const logMesh = (i) => { const g = cyl(0.13, 0.13, 0.95, i % 2 ? '#8a5a36' : '#a2703f', 10); g.rotation.z = Math.PI / 2; g.castShadow = true; return g; };
  const putDown = (lg, x, z) => {                                               // a log lying in the snow (an obstacle people step around)
    lg.position.set(x, 0.13, z); lg.rotation.set(0, rnd(0, 6.28), Math.PI / 2); group.add(lg);
    lg.userData.ob = { x, z }; lg.userData.by = null;                           // marker only: loose logs are stepped over, never a wall
  };
  const lift = (lg) => { lg.userData.ob = null; };
  // where the logs are set down: open ground on the shed's village side (measured, not assumed: pines and lamps stand around it)
  let drops = null;
  const findDrops = () => {
    const out = [], toward = Math.atan2(-shed.z, -shed.x);                       // the side facing the middle of the village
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
    for (const lg of shedState.logs) { lift(lg); group.remove(lg); }
    shedState.logs = [];
    for (let i = 0; i < 10; i++) world.fx.puff(shed.x + rnd(-1.2, 1.2), rnd(0.3, 1.6), shed.z + rnd(-1, 1.4), { color: '#ffffff', size: 0.24, grow: 1.8, life: 1.4, vy: 0.4, opacity: 0.7, gravity: 0.3 });
    for (const c of world.characters) if (!c.hidden && Math.hypot(c.x - shed.x, c.z - shed.z) < 7 && c.brain.task?.id !== 'rebuild') c.brain.reactTo('cheer');
  };

  const rebuild = {
    id: 'rebuild', errand: true, noAbort: true, stormProof: true, pose: 'crouch', travelPose: 'carry', dur: [1.0, 1.4], outdoor: true, micro: false,
    // a shed lying in the snow gets harder to ignore the longer it stays there: a snowball fight or a long chat can delay the job, never starve it
    weight: (c) => (!shedState.standing && !shedState.anim && shedState.logs.some((l) => l.userData.ob && !l.userData.by) && c.daylight > 0.15 && !c.ch.skatesOn ? 11 + Math.min(60, Math.max(0, world.t - (shedState.downAt ?? world.t) - 40) * 0.35) : 0),
    waypoints(c, w, ch, br) {
      const free = shedState.logs.filter((l) => l.userData.ob && !l.userData.by).sort((p, q) => Math.hypot(p.position.x - ch.x, p.position.z - ch.z) - Math.hypot(q.position.x - ch.x, q.position.z - ch.z));
      const lg = free[0]; if (!lg) return null;
      lg.userData.by = ch; lg.userData.at = world.t; br.st.log = lg; br.st.holding = false;
      // walk to the log itself (loose logs are stepped over, not walls), then the drop-off in front of the shed
      const at = { x: lg.position.x, z: lg.position.z };
      return [{ ...at, tol: 0.5 }, dropOffAt(ch)];
    },
    onReach(i, ch, w, br) {
      if (i !== 0 || !br.st.log) return;
      const lg = br.st.log;
      const fromWorld = lg.getWorldPosition(new THREE.Vector3());
      lift(lg); lg.rotation.set(0, 0, Math.PI / 2); lg.position.set(0, 0.02, 0.05);   // axis left-right: it spans the two hands
      ch.holdItem(lg, 'both', { fromWorld, dur: 0.34 }); br.st.holding = true; shedState.carried++;
    },
    enter(ch, w, br) {
      const lg = br.st.log; if (!lg || !br.st.holding) { br.endTask('invalid'); return; }
      const yaw = ch.root.rotation.y;
      ch.holdItem(null, 'both', { toWorld: { x: ch.x + Math.sin(yaw) * 0.45, y: 0.16, z: ch.z + Math.cos(yaw) * 0.45 }, dur: 0.30 });
      shedState.logs = shedState.logs.filter((l) => l !== lg); br.st.log = null; br.st.holding = false;
      shedState.placed++; world.fx.puff(ch.root.position.x, 0.4, ch.root.position.z, { color: '#ffffff', size: 0.22, grow: 1.3, life: 0.9, vy: 0.6 });
      if (shedState.placed >= shedState.needed) standBackUp();
    },
    update(dt, ch, w, br) { ch.lookAtYaw(faceYaw(ch.root.position, shed)); },
    exit(ch, w, br) {                                                            // interrupted (a gust, nightfall): the log goes back down where they stand
      const lg = br.st?.log; if (!lg) return;
      if (br.st.holding) { if (ch.item === lg) { ch.item = null; ch.carryMode = false; } putDown(lg, ch.x + rnd(-0.4, 0.4), ch.z + rnd(-0.4, 0.4)); }
      else {
        lg.userData.by = null; lg.userData.fails = (lg.userData.fails || 0) + 1;
        if (lg.userData.fails >= 2) {                                             // twice unreachable: it gets rolled somewhere handier
          for (let k = 0; k < 24; k++) { const q = { x: shed.x + rnd(-2.2, 2.2), z: shed.z + 2.6 + rnd(0, 1.6) }; if (world.free(q)) { lg.position.set(q.x, 0.13, q.z); lg.userData.ob = { x: q.x, z: q.z }; lg.userData.fails = 0; break; } }
        }
      }
      br.st.log = null; br.st.holding = false;
    },
  };

  const update = (dt, env) => {
    // a claim whose owner is gone (went indoors for the night with it, was drafted away, was pulled offstage) is released and the
    // log is put back down where the shed's village side is open - a rebuild must never stall on one orphaned log
    for (const lg of shedState.logs) {
      const by = lg.userData.by; if (!by || world.t - (lg.userData.at || 0) < 4) continue;
      const gone = by.hidden || (by.brain.task?.id !== 'rebuild' && by.item !== lg);
      if (!gone) continue;
      if (by.item === lg) by.holdItem(null);
      lg.userData.by = null;
      if (!lg.userData.ob) for (let k = 0; k < 24; k++) { const q = { x: shed.x + rnd(-2.2, 2.2), z: shed.z + 2.6 + rnd(0, 1.6) }; if (world.free(q)) { putDown(lg, q.x, q.z); break; } }
    }
    // a claim that stalls (a log wedged against a tree, a walker who never arrives) is released so somebody else can take it
    for (const lg of shedState.logs) if (lg.userData.by && lg.userData.ob && world.t - (lg.userData.at || 0) > 45) {
      lg.userData.by = null; lg.userData.fails = (lg.userData.fails || 0) + 1;
      if (lg.userData.fails >= 2) for (let k = 0; k < 24; k++) { const q = { x: shed.x + rnd(-2.2, 2.2), z: shed.z + 2.6 + rnd(0, 1.6) }; if (world.free(q)) { lg.position.set(q.x, 0.13, q.z); lg.userData.ob = { x: q.x, z: q.z }; lg.userData.fails = 0; break; } }
    }
    if (shedState.anim === 'fall') { shedState.t += dt; const k = Math.min(1, shedState.t / 1.1), e = k * k * (3 - 2 * k) * (k < 0.85 ? 1 : 1); setTip(-1.22 * e); if (k >= 1) { shedState.anim = null; world.fx.puff(shed.x + 1.6, 0.3, shed.z, { color: '#ffffff', size: 0.4, grow: 2.4, life: 1.4, vy: 0.5, opacity: 0.8 }); } }
    else if (shedState.anim === 'rise') { shedState.t += dt; const k = Math.min(1, shedState.t / 1.8), e = 1 - (1 - k) ** 3; setTip(-1.22 * (1 - e)); if (k >= 1) { setTip(0); shedState.standing = true; shedState.nextBlow = world.t + 520 + rnd(0, 500); shedState.anim = null; } }
    else if (shedState.standing && world.t >= shedState.nextBlow) collapse();       // the wind takes it on a slow clock too, so a visitor sees it happen
  };

  // ---------------------------------------------------------------- house repairs (weathered houses need mending)
  const repairHouse = {
    id: 'repairHouse', errand: true, noAbort: true, stormProof: false, pose: 'crouch', travelPose: 'carry', dur: [0.8, 1.2], outdoor: true, micro: false,
    weight: (c) => {
      const houses = world.director.s.houses, needsRepair = Object.entries(houses).filter(([, h]) => h.state === 'needs-repair');
      if (!needsRepair.length || !c.daylight || c.daylight < 0.15 || c.ch.skatesOn) return 0;
      // Weight increases with time needed-repair sits (like rebuild)
      return 8 + Math.min(45, Math.max(0, (world.t ?? 0) - (needsRepair[0][1].lastNeedsSince ?? world.t)) * 0.25);
    },
    waypoints(c, w, ch, br) {
      const houses = w.director.s.houses;
      const needsRepair = Object.entries(houses).filter(([, h]) => h && h.state === 'needs-repair');
      if (!needsRepair.length) return null;
      const [houseId, h] = needsRepair[0];
      if (!h.repairSpot) return null;  // spots must be provided by victorian.js
      br.st.houseId = houseId;
      br.st.house = h;
      br.st.workProgress = 0;
      // Approach -> work at the house
      return [{ x: h.repairSpot.x, z: h.repairSpot.z, tol: 0.6, yaw: h.repairSpot.yaw }];
    },
    onReach(i, ch, w, br) {
      if (i !== 0 || !br.st.house) return;
      const houseId = br.st.houseId;
      if (w.director.startHouseRepair(houseId)) {
        // Start repair: set work pose and hold tool
        ch.pose = 'crouch';
        const tool = (() => {
          const g = new THREE.Group();
          const handle = cyl(0.025, 0.025, 0.65, '#8b6a43', 6); handle.rotation.z = Math.PI / 2.2;
          handle.position.set(0, 0.02, 0.4); g.add(handle);
          const head = cyl(0.055, 0.055, 0.14, '#888888', 8); head.rotation.z = Math.PI / 2;
          head.position.set(0, 0.05, 0.75); g.add(head);
          return g;
        })();
        ch.holdItem(tool, 'right');
        br.st.tool = tool;
      }
    },
    update(dt, ch, w, br) {
      br.st.workProgress = (br.st.workProgress || 0) + dt;
      const houseId = br.st.houseId;
      if (houseId) w.director.tickHouseRepair(houseId, dt);
      // Visual: idle crouch while repairing
      ch.lookAtYaw(faceYaw(ch.root.position, br.st.house?.repairSpot || { x: 0, z: 0 }));
      // Repair completes after 2-3 sim days per worker (~180-260 total dt across group); scale by worker count
      const totalWorkNeeded = 200;  // base seconds at 1 worker; scales inversely with worker count
      if (br.st.workProgress >= totalWorkNeeded) {
        br.timer = Math.min(br.timer ?? 99, 0.5);  // end task shortly
      }
    },
    enter(ch, w, br) {
      const houseId = br.st.houseId;
      if (!houseId || !br.st.house) { br.endTask('invalid'); return; }
      // Work begins; held tool becomes visual feedback
    },
    exit(ch, w, br) {
      ch.holdItem(null); ch.pose = 'idle';
      const houseId = br.st.houseId;
      if (houseId) {
        const repairProg = w.director.s.houses[houseId]?.repairProgress || 0;
        // Repair completes after ~180-260 total dt seconds across all workers on this house (2-3 sim days)
        if (repairProg >= 180) {
          w.director.completeHouseRepair(houseId);
          world.fx.puff(ch.root.position.x, 0.6, ch.root.position.z, { color: '#ffffff', size: 0.28, grow: 1.5, life: 1.0, vy: 0.7 });
        }
      }
      br.st = {};
    },
  };

  return {
    update,
    tasks: [skateGear, skate, skateOff, roastMarshmallows, rebuild, repairHouse],
    state: shedState,
    poke: { collapse, standBackUp },                                                 // QA / storms can force the set pieces
  };
}
