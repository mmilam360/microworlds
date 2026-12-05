// The town's small wild life: a cat that keeps to warm places and hates being crowded, and little birds that live around the feeder
// (seed runs out, and then the birds sulk in the tree until somebody fills it again).
// CONTRACT (wired in victorian.js):  const wildlife = makeWildlife({ world, group, updaters, spots });
// wildlife.update(dt, env); wildlife.addSeed(hours) tops the feeder up (Nana's morning ritual calls this); wildlife.scatter() is a test hook;
// wildlife.stats() is plain data for tests. People are read from world.characters (skip the hidden ones).
import * as THREE from 'three';
import { rbox, ball, cone, cyl, pivot, blobShadow, rnd, clamp, damp, wrapAngle } from './shapes.js';

const GROUND = 0.05;                                            // the snow / cobbles surface, same 5 cm as STREET_Y in victorian.js (kept local: this module stands alone)
const BOUNDS = { minX: -32, maxX: 32, minZ: -14, maxZ: 40 };    // the pavement the cat is allowed on: the open front of the town, never out on the hills
const CANOPY_Y = 4.0;                                           // the tree tops the birds retreat into
const BIRDS = 8;
const CHASE = 2.5;                                              // a person closer than this and the cat will not stay
const FLUSH = 3;                                                // a person closer than this and the birds go up

const turnTo = (cur, want, lam, dt) => cur + wrapAngle(want - cur) * (1 - Math.exp(-lam * dt));

export function makeWildlife({ world, group, updaters, spots }) {
  const S = spots || {};
  const stats = { catPresent: false, catX: 0, catZ: 0, birdsOut: 0, birdsInTree: 0, seedHours: 0 };
  let seedHours = 0;

  // ---- the only thing either animal cares about: who of the little people is close by (hidden ones do not count)
  const shows = (c) => c && !c.hidden && c.root?.visible !== false;
  let nearC = null;
  const scan = (x, z, r) => {
    const list = world?.characters || []; let bd = r * r; nearC = null;
    for (const c of list) {
      if (!shows(c)) continue;
      const dx = c.x - x, dz = c.z - z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; nearC = c; }
    }
    return nearC;
  };
  const crowdAt = (x, z) => {
    const list = world?.characters || []; let bd = Infinity;
    for (const c of list) {
      if (!shows(c)) continue;
      const dx = c.x - x, dz = c.z - z, d = dx * dx + dz * dz;
      if (d < bd) bd = d;
    }
    return bd;
  };

  // ------------------------------------------------------------------ the cat
  // warm perches: the bench seats along the pond, the ground by the fire, the feeder post, the home door sill
  const inBox = (p) => p.z > BOUNDS.minZ + 0.4 && p.z < BOUNDS.maxZ - 0.4 && p.x > BOUNDS.minX + 0.4 && p.x < BOUNDS.maxX - 0.4;
  const perches = [];
  for (const b of (S.parkBench || [])) if (inBox(b)) perches.push({ x: b.x + 0.42, z: b.z + 0.3 });        // on the ground at the sunny end of a bench
  const fire = (S.fireSeat && S.fireSeat[0]) || (S.fireStand && S.fireStand[0]) || null;
  if (fire && inBox(fire)) perches.push({ x: fire.x, z: fire.z });
  const feeder = (S.birdFeeder && S.birdFeeder[0]) || { x: 12.6, z: -6.4 };
  if (feeder) perches.push({ x: clamp(feeder.x + 0.9, BOUNDS.minX + 0.6, BOUNDS.maxX - 0.6), z: clamp(feeder.z + 0.7, BOUNDS.minZ + 0.6, BOUNDS.maxZ - 0.6) });
  if (S.home && S.home[0]) perches.push({ x: S.home[0].x + 0.9, z: S.home[0].z + 0.5 });
  if (!perches.length) perches.push({ x: 2.2, z: -4.5 }, { x: -6, z: 1.2 });                              // the plaza, if the plate told us nothing

  const FUR = '#96745c', FUR_D = '#6d5240';
  const cat = new THREE.Group(); cat.userData.mw = 'cat';
  const rig = pivot(); cat.add(rig);
  const body = rbox(0.2, 0.19, 0.44, FUR, { r: 0.075 }); body.position.y = 0.21; rig.add(body);
  const head = pivot(0, 0.27, 0.24); rig.add(head);
  const skull = ball(0.098, FUR, { ws: 14, hs: 10 }); skull.position.y = 0.04; skull.scale.set(1, 0.95, 1.06); head.add(skull);
  for (const sx of [-1, 1]) {
    const ear = cone(0.036, 0.075, FUR_D, 6); ear.position.set(sx * 0.056, 0.128, -0.014); ear.rotation.z = -sx * 0.22; head.add(ear);
  }
  const tail = []; let tailParent = rig;                                      // three joints: it lifts when the cat is pleased, curls when it sits
  for (let i = 0; i < 3; i++) {
    const joint = pivot(0, i === 0 ? 0.26 : 0, i === 0 ? -0.21 : -0.12);
    const seg = rbox(0.048, 0.048, 0.13, i === 2 ? FUR_D : FUR, { r: 0.022 }); seg.position.z = -0.055; joint.add(seg);
    tailParent.add(joint); tailParent = joint; tail.push(joint);
  }
  const hips = [];
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const hip = pivot(sx * 0.068, 0.17, sz * 0.145);
    const leg = cyl(0.021, 0.024, 0.17, FUR_D, 6); leg.position.y = -0.085; hip.add(leg);
    rig.add(hip); hips.push(hip);
  }
  if (typeof document !== 'undefined') cat.add(blobShadow(0.62, 0.5));         // no canvas in a unit test: the cat simply has no contact shadow there
  group.add(cat);

  const C = { x: 0, z: 0, yaw: 0, mode: 'sit', stay: 0, wash: false, washT: rnd(4, 10), ph: rnd(0, 6), tx: 0, tz: 0, speed: 0.75 };
  C.x = perches[0].x; C.z = perches[0].z; C.yaw = rnd(-1, 1); C.stay = rnd(20, 60);
  stats.catPresent = true; stats.catX = C.x; stats.catZ = C.z; stats.birdsOut = BIRDS; stats.birdsInTree = 0;

  // the town's own walls, fences and benches. The cat is not a villager sitting down: world.resolve lets people into a bench seat,
  // so the cat checks every footprint itself, benches as solid as walls, on every step and every arrival (a bare test world has none)
  const CAT_R = 0.2;
  const catFree = (x, z) => {
    if (x < BOUNDS.minX || x > BOUNDS.maxX || z < BOUNDS.minZ || z > BOUNDS.maxZ) return false;
    if (typeof world?.free === 'function' && !world.free({ x, z })) return false;                       // the town's own edges and lanes
    for (const o of world?.obstacles || []) {
      if (o.type === 'circle') { if (Math.hypot(x - o.x, z - o.z) < o.r + CAT_R) return false; }
      else if (x > o.x0 - CAT_R && x < o.x1 + CAT_R && z > o.z0 - CAT_R && z < o.z1 + CAT_R) return false;
    }
    return true;
  };
  const clearLine = (x0, z0, x1, z1) => {
    const d = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(d / 0.1));
    for (let k = 1; k <= n; k++) { const u = k / n; if (!catFree(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u)) return false; }
    return true;
  };
  const nearestFree = (x, z, maxR = 1.6) => {                                   // the closest open patch of snow to a spot (null: none near)
    if (catFree(x, z)) return { x, z };
    for (let r = 0.15; r <= maxR + 1e-6; r += 0.15) {
      for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, q = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r }; if (catFree(q.x, q.z)) return q; }
    }
    return null;
  };
  const pickPerch = () => {
    C.speed = rnd(0.6, 0.9);
    for (let k = 0; k < 8; k++) {
      const p = perches[(Math.random() * perches.length) | 0];
      if ((p.x - C.x) ** 2 + (p.z - C.z) ** 2 < 2.5 && perches.length > 1) continue;
      const goal = nearestFree(p.x + rnd(-0.45, 0.45), p.z + rnd(-0.45, 0.45), 1.2);   // a perch under a bench or a log pile is no perch
      if (!goal) continue;
      let path = [goal];
      try { if (typeof world?.route === 'function') path = (world.route({ x: C.x, z: C.z }, path) || path).map((q) => ({ x: q.x, z: q.z })); } catch { /* straight, then */ }
      path = path.map((q) => nearestFree(q.x, q.z, 0.8)).filter(Boolean);         // corners of the people's route that clip a bench are moved off it
      const last = path[path.length - 1];
      if (!last || Math.hypot(last.x - goal.x, last.z - goal.z) > 0.05) path.push(goal);
      C.path = path; C.pi = 0; C.tx = path[0].x; C.tz = path[0].z;
      return true;
    }
    return false;
  };
  const SLIDE = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35];                     // straight on, else glance off along the obstacle
  const stepTo = (dx, dz, d, step) => {                                       // one checked step; false: every way on is blocked, it stays put
    const ux = dx / d, uz = dz / d;
    for (const a of SLIDE) {
      const ca = Math.cos(a), sa = Math.sin(a), s = a === 0 ? step : step * Math.cos(a);
      const nx = C.x + (ux * ca - uz * sa) * s, nz = C.z + (ux * sa + uz * ca) * s;
      if (catFree(nx, nz)) { C.x = nx; C.z = nz; return true; }
    }
    return false;
  };

  const poseCat = (dt) => {
    const moving = C.mode !== 'sit';
    if (moving) {
      C.ph += dt * (C.mode === 'flee' ? 15 : 8.5);
      const s = Math.sin(C.ph), lift = C.mode === 'flee' ? 0.62 : 0.4;
      hips[0].rotation.x = damp(hips[0].rotation.x, s * lift, 18, dt);
      hips[1].rotation.x = damp(hips[1].rotation.x, -s * lift, 18, dt);
      hips[2].rotation.x = damp(hips[2].rotation.x, -s * lift * 0.9, 18, dt);
      hips[3].rotation.x = damp(hips[3].rotation.x, s * lift * 0.9, 18, dt);
      rig.position.y = damp(rig.position.y, Math.abs(Math.cos(C.ph)) * 0.014, 16, dt);
      rig.rotation.x = damp(rig.rotation.x, C.mode === 'flee' ? 0.1 : 0.02, 8, dt);
      head.rotation.x = damp(head.rotation.x, 0.05, 8, dt);
      tail[0].rotation.x = damp(tail[0].rotation.x, C.mode === 'flee' ? 1.5 : 1.05, 5, dt);   // tail up and straight when it is spooked
      tail[1].rotation.x = damp(tail[1].rotation.x, 0.3, 5, dt);
      tail[2].rotation.x = damp(tail[2].rotation.x, 0.25, 5, dt);
      tail[0].rotation.z = Math.sin(C.ph * 0.5) * 0.14;
      tail[1].rotation.z = Math.sin(C.ph * 0.5 - 0.7) * 0.18;
    } else {
      // sat down: the back end folds under, the chest stays up, the tail comes round the paws
      for (let i = 0; i < 4; i++) hips[i].rotation.x = damp(hips[i].rotation.x, i < 2 ? -0.12 : 1.2, 7, dt);
      rig.rotation.x = damp(rig.rotation.x, -0.16, 7, dt);
      rig.position.y = damp(rig.position.y, -0.035, 7, dt);
      head.rotation.x = damp(head.rotation.x, C.wash ? 0.5 + Math.sin(C.ph * 8) * 0.34 : -0.04, 9, dt);
      head.rotation.y = damp(head.rotation.y, C.wash ? 0.24 : 0, 5, dt);
      hips[1].rotation.x = damp(hips[1].rotation.x, C.wash ? -0.95 : -0.12, 9, dt);   // one paw up over the ear
      tail[0].rotation.x = damp(tail[0].rotation.x, 1.22, 5, dt);
      tail[1].rotation.x = damp(tail[1].rotation.x, -0.5, 5, dt);
      tail[2].rotation.x = damp(tail[2].rotation.x, -0.72, 5, dt);
      tail[0].rotation.z = damp(tail[0].rotation.z, 0.42, 4, dt);
    }
  };

  const sitDown = (stay) => { C.mode = 'sit'; C.stay = stay; C.wash = false; C.washT = rnd(3, 9); C.path = null; C.stuck = 0; };
  const stepCat = (dt) => {
    if (!C.placed) {                                                             // the first look: if its perch turned out to be under a bench, it was sitting beside it
      C.placed = true;
      const q = nearestFree(C.x, C.z, 3); if (q) { C.x = q.x; C.z = q.z; }
    }
    if (!catFree(C.x, C.z)) {                                                     // something was put down on top of it: it slips out to the nearest open snow
      const q = nearestFree(C.x, C.z, 2.5);
      if (q && C.mode !== 'out') { C.mode = 'out'; C.tx = q.x; C.tz = q.z; C.path = null; }
    }
    C.calm = Math.max(0, (C.calm || 0) - dt);
    if (C.mode !== 'flee' && C.mode !== 'out' && C.calm <= 0 && scan(C.x, C.z, CHASE)) {
      let a0 = Math.atan2(C.x - nearC.x, C.z - nearC.z);
      if (!Number.isFinite(a0) || (Math.abs(C.x - nearC.x) < 0.08 && Math.abs(C.z - nearC.z) < 0.08)) a0 = rnd(0, Math.PI * 2);
      let bx = C.x, bz = C.z, bs = -Infinity;
      for (const len of [4.8, 3.2, 1.8]) {                                        // every way out, and the emptiest one is taken: a few metres of a sharp trot
        for (let k = 0; k < 8; k++) {
          const a = a0 + (k / 8) * Math.PI * 2, x = C.x + Math.sin(a) * len, z = C.z + Math.cos(a) * len;
          if (!clearLine(C.x, C.z, x, z)) continue;                              // not through a bench or a wall, and not ending in one
          const s = crowdAt(x, z);
          if (s > bs) { bs = s; bx = x; bz = z; }
        }
        if (bs > -Infinity) break;
      }
      if (bs > -Infinity) { C.tx = bx; C.tz = bz; C.mode = 'flee'; C.path = null; C.stuck = 0; }
      else C.calm = 1.5;                                                          // hemmed in: it stays where it is, ears back, and looks again in a moment
    }
    if (C.mode === 'walk' || C.mode === 'flee' || C.mode === 'out') {
      const flee = C.mode === 'flee', out = C.mode === 'out';
      const dx = C.tx - C.x, dz = C.tz - C.z, d = Math.hypot(dx, dz), sp = flee ? 2.6 : out ? 1.2 : C.speed;
      if (d < 0.05) {
        if (C.mode === 'walk' && C.path && C.pi < C.path.length - 1) { C.pi++; C.tx = C.path[C.pi].x; C.tz = C.path[C.pi].z; }   // a corner of the way round: on to the next leg
        else sitDown(flee ? rnd(14, 26) : out ? rnd(3, 7) : rnd(60, 180));       // a long warm sit, then it moves on
      } else {
        const step = Math.min(sp * dt, d);
        let ok;
        if (out) { C.x += (dx / d) * step; C.z += (dz / d) * step; ok = true; }  // only ever out of a footprint, never into one
        else ok = stepTo(dx, dz, d, step);                                       // straight on, or along the bench end / the wall, never through
        const got = d - Math.hypot(C.tx - C.x, C.tz - C.z);
        C.stuck = ok && got >= step * 0.2 ? 0 : (C.stuck || 0) + dt;
        if (C.stuck > 2) sitDown(rnd(3, 7));                                      // properly in the way: it sits on the last safe spot and thinks again
        C.yaw = turnTo(C.yaw, Math.atan2(dx, dz), 9, dt);
      }
    } else {
      C.stay -= dt; C.washT -= dt;
      if (C.washT <= 0) { C.wash = !C.wash; C.washT = C.wash ? rnd(2.5, 5) : rnd(8, 18); }
      if (C.stay <= 0) { if (pickPerch()) { C.mode = 'walk'; C.wash = false; } else C.stay = rnd(10, 20); }
    }
    cat.position.set(C.x, GROUND, C.z); cat.rotation.y = C.yaw;
    poseCat(dt);
  };

  // ------------------------------------------------------------------ the birds
  // one shared little cone body and one pair of flat wings; the flapping is the wing mesh's y scale, so a bird costs two draws
  const tree = (S.tree && S.tree.length) ? S.tree : [{ x: feeder.x + 4, z: feeder.z - 3.5 }];
  const bodyGeo = new THREE.ConeGeometry(0.5, 1.15, 6, 1); bodyGeo.rotateX(Math.PI / 2); bodyGeo.translate(0, 0, 0.1);
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    0, 0, 0.1, -0.95, 0.42, -0.1, -0.72, 0.06, -0.42,
    0, 0, 0.1, 0.72, 0.06, -0.42, 0.95, 0.42, -0.1,
  ]), 3));
  const birdMat = new THREE.MeshBasicMaterial({ color: '#3c3a44', side: THREE.DoubleSide, transparent: true, opacity: 0.94 });
  birdMat.toneMapped = false;
  const chestMat = new THREE.MeshBasicMaterial({ color: '#8a7f78', transparent: true, opacity: 0.9 });
  chestMat.toneMapped = false;

  const birds = [];
  for (let i = 0; i < BIRDS; i++) {
    const g = new THREE.Group(); g.userData.mw = 'bird';
    const bd = new THREE.Mesh(bodyGeo, i % 3 === 0 ? chestMat : birdMat), wg = new THREE.Mesh(wingGeo, birdMat);
    g.add(bd, wg); g.scale.setScalar(0.11); group.add(g);
    const a = rnd(0, Math.PI * 2), r = rnd(0.4, 1.6);
    birds.push({ g, wg, x: feeder.x + Math.cos(a) * r, z: feeder.z + Math.sin(a) * r, y: 0, yaw: rnd(0, 6.3), state: 'ground',
      t: rnd(0, 4), hopU: 0, hopDur: 0, hx: 0, hz: 0, tx: 0, tz: 0, peck: rnd(0, 1), hopT: rnd(0.2, 1.2), ph: rnd(0, 6.3),
      fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0, flyT: 0, flyDur: 1, toTree: false, brief: false, stay: rnd(8, 20), bob: rnd(0, 6.3) });
  }
  const canopyAt = (x, z, out) => {
    let best = tree[0], bd = Infinity;
    for (const t of tree) { const d = (t.x - x) ** 2 + (t.z - z) ** 2; if (d < bd) { bd = d; best = t; } }
    out.x = best.x + rnd(-1.3, 1.3); out.z = best.z + rnd(-1.3, 1.3); out.y = CANOPY_Y + rnd(-0.5, 0.7);
    return out;
  };
  const _t = { x: 0, y: 0, z: 0 };                                            // one scratch target, reused by every flight
  const seedSpot = (out) => {                                                  // a little clear patch of seed, always within the 1.8 m the birds keep to
    const a = rnd(0, Math.PI * 2), r = rnd(0.3, 1.5);
    out.x = feeder.x + Math.cos(a) * r; out.z = feeder.z + Math.sin(a) * r; out.y = 0; return out;
  };

  const flyTo = (b, x, y, z, toTree, brief) => {
    b.state = 'fly'; b.fx = b.x; b.fy = b.y; b.fz = b.z; b.tx = x; b.ty = y; b.tz = z;
    b.toTree = toTree; b.brief = brief;
    b.flyT = 0; b.flyDur = 1.0 + Math.hypot(x - b.x, z - b.z) * 0.05;
    b.yaw = Math.atan2(x - b.x, z - b.z);
  };
  const flush = () => {
    for (const b of birds) {
      if (b.state !== 'ground' && b.state !== 'fly') continue;
      if (b.state === 'fly' && b.toTree) continue;
      canopyAt(b.x, b.z, _t); flyTo(b, _t.x, _t.y, _t.z, true, false);
    }
  };
  const hop = (b) => {
    const a = rnd(0, Math.PI * 2), d = rnd(0.05, 0.15);
    let x = b.x + Math.cos(a) * d, z = b.z + Math.sin(a) * d;
    const dx = x - feeder.x, dz = z - feeder.z, dd = Math.hypot(dx, dz);
    if (dd > 1.7) { x = feeder.x + (dx / dd) * 1.7; z = feeder.z + (dz / dd) * 1.7; }   // never drifts off the seed patch
    b.hx = b.x; b.hz = b.z; b.tx = x; b.tz = z; b.hopU = 0; b.hopDur = rnd(0.14, 0.26); b.yaw = Math.atan2(x - b.x, z - b.z);
  };

  const stepBirds = (dt) => {
    let out = 0, upTree = 0;
    for (const b of birds) {
      b.t += dt;
      if (b.state === 'ground') {
        out++;
        if (scan(b.x, b.z, FLUSH)) { canopyAt(b.x, b.z, _t); flyTo(b, _t.x, _t.y, _t.z, true, false); continue; }
        if (b.brief) {                                                          // a single short dip when the feeder is empty
          b.stay -= dt;
          if (b.stay <= 0) { canopyAt(b.x, b.z, _t); flyTo(b, _t.x, _t.y, _t.z, true, false); }
        } else if (b.hopDur > 0) {
          b.hopU = Math.min(1, b.hopU + dt / b.hopDur);
          b.x = b.hx + (b.tx - b.hx) * b.hopU; b.z = b.hz + (b.tz - b.hz) * b.hopU;
          b.y = Math.sin(b.hopU * Math.PI) * 0.035;
          if (b.hopU >= 1) { b.hopDur = 0; b.y = 0; b.peck = rnd(0.4, 1.3); b.hopT = rnd(0.5, 1.9); }
        } else {
          b.y = 0;
          b.peck -= dt;
          b.hopT -= dt;
          if (b.hopT <= 0) { hop(b); b.peck = 0; }
        }
        b.wg.scale.y = 0.16 + Math.max(0, Math.sin(b.t * 26 + b.ph)) * (b.hopDur > 0 ? 0.5 : 0.05);
      } else if (b.state === 'fly') {
        b.flyT += dt;
        const u = Math.min(1, b.flyT / b.flyDur), e = u * u * (3 - 2 * u);
        b.x = b.fx + (b.tx - b.fx) * e; b.z = b.fz + (b.tz - b.fz) * e;
        b.y = b.fy + (b.ty - b.fy) * e + Math.sin(u * Math.PI) * (b.toTree ? 0.9 : 0.5);
        b.wg.scale.y = 0.35 + (0.5 + 0.5 * Math.sin(b.t * 42 + b.ph)) * 1.15;
        if (u >= 1) {
          if (b.toTree) { b.state = 'tree'; b.stay = rnd(8, 20); }
          else { b.state = 'ground'; b.y = 0; b.peck = rnd(0.2, 0.8); b.hopT = rnd(0.4, 1.4); b.stay = b.brief ? rnd(1.6, 3.4) : 0; }
        }
      } else {
        upTree++;
        b.y = b.ty + Math.sin(b.t * 1.3 + b.bob) * 0.03;                        // up in the canopy it holds its perch and just breathes
        b.wg.scale.y = 0.14 + Math.max(0, Math.sin(b.t * 2.2 + b.ph)) * 0.22;   // settled, with the odd flutter
        b.stay -= dt;
        if (b.stay <= 0) {
          let descending = 0, dipping = 0;
          for (const o of birds) { if (o.state === 'fly' && !o.toTree) descending++; if (o.brief && o.state !== 'tree') dipping++; }
          const short = seedHours <= 0.001;
          if (short) {                                                          // no seed: at most one bird drops down, and only for a moment
            if (dipping < 1) { seedSpot(_t); flyTo(b, _t.x, 0, _t.z, false, true); b.stay = rnd(1.6, 3.4); }
            else b.stay = rnd(3, 9);
          } else if (descending < 2) {                                          // with seed they come back a couple at a time
            seedSpot(_t); flyTo(b, _t.x, 0, _t.z, false, false);
          } else b.stay = rnd(2, 6);
        }
      }
      b.g.position.set(b.x, GROUND + b.y, b.z); b.g.rotation.y = b.yaw;
    }
    stats.birdsOut = out; stats.birdsInTree = upTree;
  };

  // ------------------------------------------------------------------ the loop
  const update = (dt, env) => {
    void env;
    seedHours = Math.max(0, seedHours - dt / 3600);                             // one hour of seed is gone every hour
    stats.seedHours = seedHours;
    stepCat(dt);
    stepBirds(dt);
    stats.catPresent = cat.visible;
    stats.catX = C.x; stats.catZ = C.z;
  };
  updaters.push(update);

  return {
    update,
    addSeed(hours) { seedHours = clamp(seedHours + (hours || 0), 0, 6); stats.seedHours = seedHours; },
    scatter: flush,
    stats,
  };
}
