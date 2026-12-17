// Building a snow-person the way people really do it: scoop snow (crouching, snow flying), carry the lump to the site in both arms, lift it
// onto the stack and press it in while it settles, then come back for the next piece; the face, the scarf and the hat go on last, each carried
// over and put in place by hand. Nothing pops: every piece grows into place under the hands that put it there.
//
//   makeBuildableSnowman()   the figure: six stages (base, middle, head, face, scarf+arms, hat), each a set of parts that ease in
//   makeSnowBuilding(...)    the sites in the village, the tasks that build them (snowScoop -> snowPlace -> snowScoop ...), saved progress
import * as THREE from 'three';
import { ball, cyl, cone, rnd, clamp } from './shapes.js';
import { faceYaw } from './brain.js';
import { workAtPoint, shuffleToward, patAt } from './handwork.js';

export const STAGE_COUNT = 6;
export const SCALE = 0.5, STAGE_RADIUS = [0.21, 0.15, 0.11, 0.04, 0.12, 0.12];      // a big snowman for a villager: the hat is still within a raised arm's reach

/** How fast snow gives way to the sun: a cold, overcast day barely touches a figure, a mild thaw takes it.
 *  null (no live weather) is the neutral rate, so a test world with sensors off melts exactly as it always did.
 *  Below -5 C it is 0.6; it steepens to 1.57 at freezing and 4 at +6 C, then clamps. */
export function meltRateFor(tempC) {
  if (tempC == null || !Number.isFinite(tempC)) return 1;
  if (tempC <= -5) return 0.6;
  if (tempC >= 6) return 4;
  if (tempC < 0) return 0.6 + ((tempC + 5) / 5) * (1.57 - 0.6);
  return 1.57 + (tempC / 6) * (4 - 1.57);
}
const easeOutBack = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t) * (1 + 0.07 * Math.sin(Math.PI * t)); };      // starts and ends slowly, a touch of overshoot as it settles: the snow packs down under the hands
const LOCAL_CENTRE = [[0, 0.4, 0], [0, 1.0, 0], [0, 1.44, 0], [0, 1.46, 0.2], [0, 1.27, 0], [0, 1.74, 0]];       // where the hands go for each stage (figure space)
const GROW_SECONDS = [1.25, 1.1, 0.95, 0.7, 0.8, 0.8];

export function makeBuildableSnowman() {
  const group = new THREE.Group(), parts = [];
  const snowMat = new THREE.MeshStandardMaterial({ color: '#fbfdff', roughness: 0.95, metalness: 0 });
  const pileMat = new THREE.MeshStandardMaterial({ color: '#f7fbff', roughness: 0.96, metalness: 0 });
  const add = (mesh, stage, sink = 0) => { mesh.visible = false; mesh.scale.setScalar(0.001); group.add(mesh); parts.push({ mesh, stage, grow: 0, want: 0, home: mesh.position.clone(), sink }); return mesh; };
  const mk = (m, x, y, z) => { m.position.set(x, y, z); return m; };
  add(mk(ball(0.42, '#fbfdff', { material: snowMat }), 0, 0.4, 0), 0, 0.2); add(mk(ball(0.3, '#fbfdff', { material: snowMat }), 0, 1.0, 0), 1, 0.15); add(mk(ball(0.22, '#fbfdff', { material: snowMat }), 0, 1.44, 0), 2, 0.1);
  const nose = mk(cone(0.04, 0.2, '#f08a2c', 10), 0, 1.44, 0.24); nose.rotation.x = Math.PI / 2; add(nose, 3);
  for (const s of [-1, 1]) add(mk(ball(0.025, '#2a2230', { ws: 8, hs: 6 }), s * 0.08, 1.5, 0.19), 3);
  for (const y of [0.95, 1.1]) add(mk(ball(0.03, '#2a2230', { ws: 8, hs: 6 }), 0, y, 0.29), 3);
  const scarf = mk(new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 10, 24), new THREE.MeshStandardMaterial({ color: '#d9453f', roughness: 0.9 })), 0, 1.27, 0); scarf.rotation.x = Math.PI / 2; add(scarf, 4);
  for (const s of [-1, 1]) { const a = mk(cyl(0.015, 0.02, 0.5, '#6b4a33', 6), s * 0.45, 1.05, 0); a.rotation.z = s * -1.0; add(a, 4); }
  add(mk(cyl(0.15, 0.15, 0.2, '#2a2a33', 16), 0, 1.72, 0), 5); add(mk(cyl(0.24, 0.24, 0.03, '#2a2a33', 16), 0, 1.63, 0), 5);
  const pile = ball(0.55, '#f7fbff', { ws: 18, hs: 10, material: pileMat }); pile.scale.y = 0.4; pile.position.y = 0.05; pile.castShadow = false; pile.receiveShadow = false; group.add(pile);   // the loose heap the first ball is rolled from

  const _cDay = new THREE.Color('#c8d8ea'), _cWarm = new THREE.Color('#e2cfc2'), _cEm = new THREE.Color('#ceb39f');
  const api = {
    group, stage: 0, parts, pile,
    /** Match snow mound & body tint/emissive to baked plate snow lighting (eliminates night blue-purple shift on plate themes). */
    setPlateAmbient(duskW, nightW) {
      const warm = clamp(duskW * 0.7 + nightW, 0, 1);
      pileMat.color.copy(_cDay).lerp(_cWarm, warm);
      pileMat.emissive.copy(_cEm);
      pileMat.emissiveIntensity = duskW * 0.18 + nightW * 0.42;
      snowMat.color.copy(_cDay).lerp(_cWarm, warm * 0.85);
      snowMat.emissive.copy(_cEm);
      snowMat.emissiveIntensity = duskW * 0.10 + nightW * 0.24;
    },
    /** the piece of this stage lands: it grows into place over about a second (the hands that put it there stay on it) */
    place(stage) { for (const p of parts) if (p.stage === stage) { p.want = 1; p.mesh.visible = true; } api.stage = Math.max(api.stage, stage + 1); },
    /** a saved or finished figure appears at once */
    setStage(n) { for (const p of parts) { const on = p.stage < n; p.want = on ? 1 : 0; p.grow = on ? 1 : 0; p.mesh.visible = on; } api.stage = n; },
    /** the sun gets it: everything settles away slowly */
    melt() { for (const p of parts) p.want = 0; api.stage = 0; },
    centre(stage, out = new THREE.Vector3()) { const c = LOCAL_CENTRE[Math.min(STAGE_COUNT - 1, stage)]; return group.localToWorld(out.set(c[0], c[1], c[2])); },
    get growing() { return parts.some((p) => p.grow > 0.001 && p.grow < 0.999 && p.want === 1); },
    get visible() { return parts.some((p) => p.grow > 0.01); },
    update(dt) {
      for (const p of parts) {
        const rate = p.want ? 1 / GROW_SECONDS[p.stage] : (1 / 14) * (api.rate ?? 1);                     // it goes up quickly under the hands and melts away slowly (faster in a thaw)
        p.grow += clamp(p.want - p.grow, -rate * dt, rate * dt);
        const e = p.want ? easeOutBack(p.grow) : p.grow * p.grow * (3 - 2 * p.grow);
        p.mesh.scale.setScalar(Math.max(0.001, e));
        p.mesh.position.set(p.home.x, p.home.y - (1 - Math.min(1, e)) * p.sink, p.home.z);
        if (p.grow < 0.003 && !p.want) p.mesh.visible = false;
      }
      pile.visible = api.stage === 0 && !parts[0].mesh.visible;
    },
  };
  return api;
}

const heldPiece = (stage) => {
  const g = new THREE.Group();
  if (stage <= 2) { const r = [0.12, 0.1, 0.08][stage]; const b = ball(r, '#fbfdff', { ws: 14, hs: 10 }); b.position.set(0, 0.0, 0.2); g.add(b); }
  else if (stage === 3) { const c = cone(0.04, 0.2, '#f08a2c', 10); c.rotation.x = Math.PI / 2; c.position.set(0, 0, 0.2); g.add(c); }
  else if (stage === 4) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.04, 8, 18), new THREE.MeshStandardMaterial({ color: '#d9453f', roughness: 0.9 })); t.position.set(0, 0, 0.2); t.rotation.x = Math.PI / 2; g.add(t); }
  else { g.add(cyl(0.13, 0.13, 0.17, '#2a2a33', 14)); const br = cyl(0.2, 0.2, 0.025, '#2a2a33', 14); br.position.y = -0.07; g.add(br); g.position.set(0, 0, 0.2); }
  return g;
};

export function makeSnowBuilding({ world, group, obstacles, updaters, sites, streetY, saved, save, nearestOf }) {
  const folk = sites.map((s, i) => {
    const gy = typeof streetY === 'function' ? streetY(s.x, s.z) : streetY;
    const sm = makeBuildableSnowman(); sm.rate = meltRateFor(world.tempC); sm.group.position.set(s.x, gy, s.z); sm.group.rotation.y = -0.45; sm.group.scale.setScalar(SCALE); group.add(sm.group);
    updaters.push((dt) => { sm.rate = meltRateFor(world.tempC); sm.update(dt); });
    const f = { sm, x: s.x, z: s.z, y: gy, by: null, ob: null, doneAt: 0, melting: false };
    const sv = saved?.[i]; if (sv && sv.s > 0 && Date.now() - sv.t < 36 * 3600 * 1000) { sm.setStage(sv.s); f.ob = { type: 'circle', x: f.x, z: f.z, r: 0.34 }; obstacles.push(f.ob); world.invalidateNav?.(); if (sv.s >= STAGE_COUNT) f.doneAt = world.t; }
    return f;
  });
  const persist = () => save?.(folk.map((f) => ({ s: f.sm.stage, t: Date.now() })));
  const addObstacle = (f) => { if (!f.ob) { f.ob = { type: 'circle', x: f.x, z: f.z, r: 0.34 }; obstacles.push(f.ob); world.invalidateNav?.(); } };
  const dropObstacle = (f) => { if (f.ob) { const i = obstacles.indexOf(f.ob); if (i >= 0) obstacles.splice(i, 1); f.ob = null; world.invalidateNav?.(); } };
  const meltSite = (f) => { f.sm.melt(); f.melting = true; persist(); };
  // snow that will not pack: too warm, or a cold rain that soaks it through
  const tooWarm = () => world.tempC != null && world.tempC > 6;
  const dayOk = (c) => c.daylight > 0.4 && c.pI < 0.85 && !c.ch.skatesOn && !tooWarm() && !(c.pI > 0.5 && c.precip === 'rain');
  // how high this person can reach with a hand: the little ones put on the lower pieces, the grown-ups finish the top
  const reachOf = (ch) => { try { ch.root.updateMatrixWorld(true); const s = ch.bones.armL.getWorldPosition(new THREE.Vector3()), e = ch.bones.foreL.getWorldPosition(new THREE.Vector3()), h = ch.bones.handL.getWorldPosition(new THREE.Vector3()); return s.y - ch.root.position.y + (s.distanceTo(e) + e.distanceTo(h)) * 0.95; } catch { return 1.2; } };
  const canPlace = (ch, f) => f.sm.centre(Math.min(STAGE_COUNT - 1, f.sm.stage)).y - ch.root.position.y <= reachOf(ch) - 0.03;
  const open = (ch) => folk.filter((f) => f.sm.stage < STAGE_COUNT && !f.by && (!ch || canPlace(ch, f)));

  const puffSnow = (x, y, z, n = 3) => { for (let i = 0; i < n; i++) world.fx.puff(x + rnd(-0.25, 0.25), y + rnd(0, 0.15), z + rnd(-0.25, 0.25), { color: '#ffffff', size: 0.09, grow: 0.9, life: 0.8, vy: rnd(0.4, 1.1), vx: rnd(-0.4, 0.4), vz: rnd(-0.4, 0.4), opacity: 0.9, gravity: 1.6 }); };

  // 1. scoop: crouch at the edge of the site and gather a lump of snow, snow flying from the hands
  const scoop = {
    id: 'snowScoop', errand: true, pose: 'crouch', dur: [3.4, 4.4], outdoor: true, micro: false,
    weight: (c) => (dayOk(c) && (open(c.ch).length || folk.some((f) => f.by === c.ch && f.sm.stage < STAGE_COUNT && canPlace(c.ch, f))) ? (c.kid ? 3.2 : 1.5) : 0),
    waypoints(c, w, ch, br) {
      const mine = folk.find((f) => f.by === ch && f.sm.stage < STAGE_COUNT && canPlace(ch, f));
      const f = mine || (nearestOf ? nearestOf(open(ch), ch) : open(ch).sort((a, b) => Math.hypot(a.x - ch.x, a.z - ch.z) - Math.hypot(b.x - ch.x, b.z - ch.z))[0]);
      if (!f) return null;
      for (let i = 0; i < 16; i++) {                                                         // a patch of clean snow a few steps from the site, on the side they are coming from
        const base = Math.atan2(ch.z - f.z, ch.x - f.x), a = base + (i ? rnd(-2.4, 2.4) : 0), r = rnd(2.3, 3.1), p = { x: f.x + Math.cos(a) * r, z: f.z + Math.sin(a) * r };
        if (w.free(p)) { f.by = ch; br.snowSite = f; return [{ ...p, yaw: faceYaw(p, { x: p.x + (p.x - f.x) * -0.1, z: p.z + (p.z - f.z) * -0.1 }) + 0.0, tol: 0.3 }]; }
      }
      return null;
    },
    enter(ch, w, br) { br.st.t = 0; br.st.puff = 0; },
    update(dt, ch, w, br) {
      br.st.t += dt; br.st.puff -= dt; ch.lookAtYaw(null);
      if (br.st.puff <= 0) { br.st.puff = 0.42; const yaw = ch.root.rotation.y; puffSnow(ch.x + Math.sin(yaw) * 0.45, 0.12, ch.z + Math.cos(yaw) * 0.45, 3); }
    },
    exit(ch, w, br) {
      const f = br.snowSite; if (!f) return;
      if (br.st.t > 2.6) { ch.holdItem(heldPiece(Math.min(STAGE_COUNT - 1, f.sm.stage)), 'both'); br.forceNext = 'snowPlace'; }
      else { f.by = null; br.snowSite = null; }
    },
  };

  // 2. place: carry it over in both arms, set it on the figure, press it in while it grows
  const place = {
    id: 'snowPlace', errand: true, noAbort: true, pose: 'idle', travelPose: 'carry', dur: [4.4, 4.8], outdoor: true, micro: false, weight: () => 0,
    waypoints(c, w, ch, br) {
      const f = br.snowSite; if (!f) return null;
      const a = Math.atan2(ch.z - f.z, ch.x - f.x), p = { x: f.x + Math.cos(a) * 0.68, z: f.z + Math.sin(a) * 0.68 };
      return [{ x: p.x, z: p.z, yaw: faceYaw(p, f), tol: 0.3 }];
    },
    enter(ch, w, br) { const f = br.snowSite; br.st.t = 0; br.st.placed = false; if (!f) { br.endTask('invalid'); return; } br.st.stage = Math.min(STAGE_COUNT - 1, f.sm.stage); br.st.target = f.sm.centre(br.st.stage).clone(); },
    update(dt, ch, w, br) {
      const f = br.snowSite; if (!f) return; const st = br.st; st.t += dt;
      ch.lookAtYaw(faceYaw(ch.root.position, f)); shuffleToward(ch, f.sm.group.position, dt, 0.6, 0.4);
      const T = st.target;
      if (!st.placed) {                                                                       // lift it up onto the figure: both hands rise to the spot
        const k = clamp(st.t / 1.2, 0, 1), lift = 0.14 * (1 - k);
        workAtPoint(ch, { x: T.x, y: T.y + lift, z: T.z }, { rate: 2.2, amp: 0.025, lean: 0.4, lift: 0.01 });
        if (st.t >= 1.25) { st.placed = true; ch.holdItem(null); f.sm.place(st.stage); addObstacle(f); puffSnow(T.x, T.y - 0.1, T.z, 5); persist(); }
      } else {                                                                                // it settles: a few pats while it grows into place
        patAt(ch, T, { r: 0.3, y: T.y, amp: 0.05, rate: 5.4, lean: 0.4 });
        if (st.t > 3.6 && !st.done) {
          st.done = true;
          if (f.sm.stage >= STAGE_COUNT) { f.doneAt = world.t; f.by = null; ch.pose = 'cheer'; ch.say('star', 2); br.timer = Math.min(br.timer ?? 9, 2.4); persist(); }
          else if (Math.random() < 0.62) br.forceNext = 'snowScoop';                           // carry on with the next piece
          else { f.by = null; br.timer = Math.min(br.timer ?? 9, 0.6); }
        }
      }
    },
    exit(ch, w, br) { const f = br.snowSite; if (br.forceNext !== 'snowScoop' && f && f.sm.stage >= 1) f.by = null; if (ch.item && !br.st.placed) ch.holdItem(null); if (br.forceNext !== 'snowScoop') br.snowSite = null; },
  };

  // a finished snow-person stays a good while (they are proud of it), then the sun takes it; one nobody got round to finishing melts too
  updaters.push(() => {
    const hot = meltRateFor(world.tempC);
    for (const f of folk) {
      if (f.sm.stage >= STAGE_COUNT && world.t - f.doneAt > 480 / hot && !f.by) meltSite(f);
      else if (f.sm.stage > 0 && f.sm.stage < STAGE_COUNT && !f.by && !f.idleSince) f.idleSince = world.t;
      else if (f.by) f.idleSince = 0;
      if (f.idleSince && world.t - f.idleSince > 900 / hot && !f.by) { meltSite(f); f.idleSince = 0; }
      // A melting snow-person stays solid until its body has actually faded out; then the hard circle is removed.
      if (f.ob && f.sm.stage === 0 && !f.sm.visible) { dropObstacle(f); f.melting = false; }
    }
  });
  return { folk, tasks: [scoop, place], persist };
}
