// Theme = diorama geometry + named spots + task list + sky palette + outfits.
// Adding a theme means writing one builder here; the engine (world/brain/weather) is theme-agnostic.
import * as THREE from 'three';
import { rbox, ball, cyl, cone, capsule, pivot, mat, glowMat, glowSprite, rnd, pick, clamp, lerp, damp } from './shapes.js';
import { makeFire, makePalm, makePine, makeBush, makeRock, makeLogSeat, makePresent, makeSnowman, makeSandcastle, makeLamp, makeBall, makeBook } from './props.js';
import { faceYaw } from './brain.js';
import { commonTasks, commonMicros, arriveTask, makePairTask, findPartner } from './npc.js';

const DEG = Math.PI / 180;
const _deep = new THREE.Color('#1b4a6e'), _gray = new THREE.Color('#6f9aa3');
const ring = (cx, cz, r, aDeg) => ({ x: cx + Math.cos(aDeg * DEG) * r, z: cz + Math.sin(aDeg * DEG) * r });
const inRect = (p, r) => p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1;
/** A random walkable point on a ring around (cx, cz); tries several angles so a blocked pick never silently cancels a task. */
const freeRingPoint = (w, cx, cz, r0, r1) => { for (let i = 0; i < 16; i++) { const p = ring(cx, cz, rnd(r0, r1), rnd(0, 360)); if (w.free(p)) return p; } return null; };

/**
 * A straight walkway that leaves the slab and runs on past the edge of the frame - this is how characters walk
 * out of (and back into) the picture. style 'boards' = rope-railed boardwalk, 'snow' = packed-snow path with lanterns.
 */
function makeWalkway(group, { from, to, width = 1.05, style = 'boards', halos = [], glows = [] }) {
  const dx = to.x - from.x, dz = to.z - from.z, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len, yaw = Math.atan2(ux, uz);
  const px = -uz, pz = ux; // across the path
  for (let s = 0.17; s < len; s += 0.34) {
    const alt = Math.round(s / 0.34) % 2;
    const pl = style === 'boards' ? rbox(width, 0.09, 0.31, alt ? '#b9824f' : '#c78f5a', { r: 0.03 }) : rbox(width, 0.09, 0.32, alt ? '#d9d4cf' : '#cfd9e6', { r: 0.04 });
    pl.position.set(from.x + ux * s, 0.0, from.z + uz * s); pl.rotation.y = yaw; group.add(pl);
  }
  for (const side of [-1, 1]) {
    const rail = rbox(0.04, 0.04, len, style === 'boards' ? '#e8dcc2' : '#7a5233', { r: 0.015 });
    rail.position.set(from.x + ux * len / 2 + px * side * (width / 2 + 0.02), 0.5, from.z + uz * len / 2 + pz * side * (width / 2 + 0.02)); rail.rotation.y = yaw; group.add(rail);
    for (let s = 0.4; s < len; s += 1.7) {
      const post = cyl(0.05, 0.06, 0.62, style === 'boards' ? '#8b5e3c' : '#7a5233', 10);
      post.position.set(from.x + ux * s + px * side * (width / 2 + 0.02), 0.27, from.z + uz * s + pz * side * (width / 2 + 0.02)); group.add(post);
      if (style === 'snow' && side === 1 && Math.round(s / 1.7) % 2 === 0) {
        const m = glowMat('#ffd27a', 0.1), bulb = ball(0.09, '#ffd27a', { material: m }); bulb.castShadow = false; bulb.position.set(post.position.x, 0.66, post.position.z); group.add(bulb); glows.push(m);
        const h = glowSprite('#ffd27a', 1.0); h.position.copy(bulb.position); group.add(h); halos.push(h);
      }
    }
  }
}

/** Layered cut-away slab: soft top layer + earth band + base, like a diorama cross-section. */
function slab(group, { top, topH = 1.3, earth, base, size = 12, lip = null }) {
  const earthBox = rbox(size + 0.1, 1.5, size + 0.1, earth, { r: 0.22 }); earthBox.position.y = -topH - 0.75 + 0.2; group.add(earthBox);
  const baseBox = rbox(size + 0.25, 0.5, size + 0.25, base, { r: 0.2 }); baseBox.position.y = -topH - 1.65 + 0.2; group.add(baseBox);
  if (top) { const t = rbox(size, topH, size, top, { r: 0.2 }); t.position.y = -topH / 2; group.add(t); }
}

function windowGlow(w, h, d = 0.05) {
  const m = glowMat('#ffd27a', 0.05);
  const pane = rbox(w, h, d, '#ffd27a', { material: m, r: 0.02 }); pane.castShadow = false;
  const frame = rbox(w + 0.1, h + 0.1, d * 0.6, '#f6ead6', { r: 0.03 }); frame.position.z = -d * 0.2;
  const halo = glowSprite('#ffc766', Math.max(w, h) * 3.2); halo.position.z = 0.2;
  const g = new THREE.Group(); g.add(frame, pane, halo);
  return { group: g, mat: m, halo };
}

// =====================================================================================
// ISLAND
// =====================================================================================
function buildIsland(world) {
  const group = new THREE.Group(), obstacles = [], updaters = [], glows = [], halos = [];
  const SAND = '#f0d9a8';

  // ---- ground ----
  const earth = rbox(12.1, 1.4, 12.1, '#b98a5e', { r: 0.22 }); earth.position.y = -1.95; group.add(earth);
  const rockBase = rbox(12.1, 0.5, 12.1, '#a07c58', { r: 0.2 }); rockBase.position.y = -2.85; group.add(rockBase);
  const sandA = rbox(12, 1.3, 8.7, SAND, { r: 0.2 }); sandA.position.set(0, -0.65, -1.65); group.add(sandA);
  const sandB = rbox(4.75, 1.3, 3.7, SAND, { r: 0.2 }); sandB.position.set(3.625, -0.65, 4.15); group.add(sandB);
  const waterMat = new THREE.MeshStandardMaterial({ color: '#5fcfd8', roughness: 0.18, metalness: 0.05, transparent: true, opacity: 0.8 });
  const water = rbox(7.7, 1.1, 3.55, '#5fcfd8', { material: waterMat, r: 0.15, shadow: false }); water.position.set(-2.15, -0.72, 4.25); water.castShadow = false; group.add(water);
  const foam = rbox(7.4, 0.03, 0.14, '#ffffff', { material: new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, roughness: 1 }), r: 0.012, shadow: false });
  foam.position.set(-2.2, -0.15, 2.62); foam.castShadow = false; group.add(foam);
  const seabed = rbox(7.5, 0.1, 3.4, '#d9c08c', { r: 0.04 }); seabed.position.set(-2.15, -1.22, 4.25); group.add(seabed);
  // water blocks walking, except along the pier (so it is split into three rects around the deck)
  obstacles.push({ type: 'rect', x0: -6.5, x1: -5.6, z0: 2.5, z1: 6.5 }, { type: 'rect', x0: -4.6, x1: -2.5, z0: 2.5, z1: 6.5 }, { type: 'rect', x0: -1.5, x1: 1.55, z0: 2.5, z1: 6.5 }, { type: 'rect', x0: -2.5, x1: -1.5, z0: 5.72, z1: 6.5 });
  const pierRect = { x0: -2.5, x1: -1.5, z0: 2.2, z1: 5.7 };

  // pier
  for (let i = 0; i < 10; i++) { const pl = rbox(1.0, 0.1, 0.31, i % 2 ? '#b9824f' : '#c28d58', { r: 0.03 }); pl.position.set(-2, 0.07, 2.4 + i * 0.34); group.add(pl); }
  for (const [px, pz] of [[-2.45, 2.6], [-1.55, 2.6], [-2.45, 5.5], [-1.55, 5.5]]) { const post = cyl(0.07, 0.08, 1.4, '#7a5233', 10); post.position.set(px, -0.55, pz); group.add(post); }
  // boat
  const boat = new THREE.Group(); boat.position.set(-3.55, -0.1, 4.7); boat.rotation.y = 0.35; group.add(boat);
  const hull = rbox(1.2, 0.28, 0.52, '#e0704c', { r: 0.12 }); hull.position.y = 0.12; boat.add(hull);
  const inner = rbox(0.95, 0.1, 0.34, '#f3d9b6', { r: 0.04 }); inner.position.y = 0.27; boat.add(inner);
  const mast = cyl(0.025, 0.025, 1.1, '#6b4a33', 8); mast.position.set(0.1, 0.8, 0); boat.add(mast);
  const sail = rbox(0.55, 0.7, 0.03, '#ff8a70', { r: 0.02 }); sail.position.set(0.4, 0.85, 0); boat.add(sail);
  updaters.push((dt, env) => { boat.position.y = -0.1 + Math.sin(env.t * 1.4) * 0.025; boat.rotation.z = Math.sin(env.t * 1.1) * 0.03; waterMat.opacity = 0.78 + Math.sin(env.t * 0.8) * 0.02; });

  // ---- palms, rocks, bushes ----
  const palms = [];
  for (const [x, z, h, lean] of [[-4.3, -3.7, 3.5, 0.3], [5.1, 0.9, 3.0, -0.25], [-0.6, 0.5, 2.8, 0.35], [-4.9, -0.2, 2.6, 0.2]]) {
    const p = makePalm(h, lean); p.group.position.set(x, 0, z); p.group.rotation.y = rnd(0, 6); group.add(p.group); updaters.push(p.update); palms.push(p);
    obstacles.push({ type: 'circle', x, z, r: 0.34 });
  }
  for (const [x, z, s, c] of [[-3.7, 1.5, 1, '#9a9aa3'], [-3.2, 1.9, 0.6, '#a8a8b0'], [5.3, 1.8, 1.1, '#9a9aa3'], [1.2, -4.8, 0.8, '#a8a8b0']]) {
    const r = makeRock(c, s); r.position.set(x, 0, z); group.add(r); obstacles.push({ type: 'circle', x, z, r: 0.32 * s });
  }
  for (const [x, z] of [[-5.2, -5.2], [-2.1, -4.9], [5.2, -0.5], [5.2, 4.6], [-4.0, 0.7]]) {
    const b = makeBush('#79b87c'); b.position.set(x, 0, z); b.rotation.y = rnd(0, 6); group.add(b); obstacles.push({ type: 'circle', x, z, r: 0.3 });
  }
  // little flowers
  for (let i = 0; i < 9; i++) { const x = rnd(-5.5, 5.5), z = rnd(-5.5, 2.0); if (Math.hypot(x - 0.6, z + 1.4) < 1.6) continue; const f = ball(0.085, pick(['#ff8fa3', '#ffd166', '#c9a7ff']), { ws: 8, hs: 6 }); f.position.set(x, 0.05, z); f.castShadow = false; group.add(f); }

  // ---- hut ----
  const HX = 3.4, HZ = -2.9;
  const hut = new THREE.Group(); hut.position.set(HX, 0, HZ); hut.scale.setScalar(1.3); group.add(hut);
  const hw = rbox(2.4, 1.15, 1.9, '#6fb9b2', { r: 0.1 }); hw.position.y = 0.575; hut.add(hw);
  const hstripe = rbox(2.42, 0.1, 1.92, '#fffaf0', { r: 0.03 }); hstripe.position.y = 1.1; hut.add(hstripe);
  const roof = cone(2.05, 1.0, '#e2b85c', 4); roof.rotation.y = Math.PI / 4; roof.position.y = 1.65; roof.scale.set(1, 1, 0.85); hut.add(roof);
  const rtrim = cone(1.75, 0.8, '#d9a94a', 4); rtrim.rotation.y = Math.PI / 4; rtrim.position.y = 1.78; rtrim.scale.set(1, 1, 0.85); hut.add(rtrim);
  const door = rbox(0.55, 0.85, 0.07, '#7a4a2f', { r: 0.04 }); door.position.set(-0.3, 0.43, 0.96); hut.add(door);
  const w1 = windowGlow(0.5, 0.4); w1.group.position.set(1.2, 0.7, 0.2); w1.group.rotation.y = Math.PI / 2; hut.add(w1.group);
  const w2 = windowGlow(0.45, 0.4); w2.group.position.set(0.6, 0.7, 0.96); hut.add(w2.group);
  glows.push(w1.mat, w2.mat); halos.push(w1.halo, w2.halo);
  const porch = rbox(1.2, 0.08, 0.6, '#c28d58', { r: 0.03 }); porch.position.set(-0.3, 0.04, 1.2); hut.add(porch);
  const lantern = ball(0.1, '#ffb347', { material: glowMat('#ffb347', 0.1) }); lantern.position.set(0.15, 1.05, 1.0); lantern.castShadow = false; hut.add(lantern); glows.push(lantern.material);
  const lh = glowSprite('#ffb347', 1.1); lh.position.copy(lantern.position); hut.add(lh); halos.push(lh);
  obstacles.push({ type: 'rect', x0: HX - 1.6, x1: HX + 1.6, z0: HZ - 1.3, z1: HZ + 1.25 });
  const home = { x: HX - 0.4, z: HZ + 1.85, yaw: 0, shared: true };

  // stepping stones from the hut to the fire, a surfboard, shells
  [[3.0, -0.85], [2.6, -0.7], [2.2, -0.55], [1.8, -0.45]].forEach(([x, z], i) => { const st = rbox(0.42, 0.05, 0.36, i % 2 ? '#c9c6c0' : '#d6d3cc', { r: 0.06 }); st.position.set(x, 0.025, z); st.rotation.y = i * 0.7; group.add(st); });
  const surf = rbox(0.34, 1.35, 0.06, '#ff6f61', { r: 0.03 }); surf.position.set(5.5, 0.72, -1.2); surf.rotation.set(0.16, 0.0, -0.05); group.add(surf);
  const surfStripe = rbox(0.36, 0.2, 0.065, '#fffaf0', { r: 0.02 }); surfStripe.position.set(5.5, 0.72, -1.17); surfStripe.rotation.copy(surf.rotation); group.add(surfStripe);
  for (let i = 0; i < 6; i++) { const sh = ball(0.05, pick(['#fff3e0', '#ffd9cf', '#f7e8c8']), { ws: 8, hs: 6 }); sh.scale.y = 0.5; sh.position.set(rnd(-2.5, 2.2), 0.03, rnd(1.4, 2.2)); sh.castShadow = false; group.add(sh); }

  // ---- fire pit + log seats ----
  const FX = 0.2, FZ = -1.6;
  const fire = makeFire(); fire.group.position.set(FX, 0, FZ); group.add(fire.group); updaters.push(fire.update);
  obstacles.push({ type: 'circle', x: FX, z: FZ, r: 0.55 });
  const seatAng = [30, 115, 200, 285], seats = [];
  seatAng.forEach((a) => {
    const p = ring(FX, FZ, 1.25, a), lg = makeLogSeat(0.95); lg.position.set(p.x, 0, p.z); lg.rotation.y = -(a * DEG) - Math.PI / 2; group.add(lg);
    const sp = ring(FX, FZ, 1.18, a); seats.push({ x: sp.x, z: sp.z, y: 0.2, yaw: faceYaw(sp, { x: FX, z: FZ }) });
  });
  const stands = [10, 100, 190, 280].map((a) => { const p = ring(FX, FZ, 1.9, a); return { x: p.x, z: p.z, yaw: faceYaw(p, { x: FX, z: FZ }) }; });

  // ---- beach: umbrella + towel + sandcastle ----
  const TX = 4.0, TZ = 4.3;
  const towel = rbox(0.85, 0.03, 1.8, '#4fb7c8', { r: 0.01 }); towel.position.set(TX, 0.02, TZ); group.add(towel);
  for (let i = 0; i < 3; i++) { const s = rbox(0.86, 0.032, 0.14, '#fffaf0', { r: 0.01 }); s.position.set(TX, 0.022, TZ - 0.5 + i * 0.5); group.add(s); }
  const pole = cyl(0.03, 0.03, 1.6, '#e8dcc2', 8); pole.position.set(TX + 0.85, 0.8, TZ - 0.6); pole.rotation.z = -0.12; group.add(pole);
  const canopy = cone(1.0, 0.45, '#ef6a5a', 10); canopy.position.set(TX + 0.65, 1.7, TZ - 0.6); canopy.rotation.z = -0.12; group.add(canopy);
  const canopy2 = cone(0.5, 0.3, '#fffaf0', 10); canopy2.position.set(TX + 0.65, 1.88, TZ - 0.6); canopy2.rotation.z = -0.12; group.add(canopy2);
  obstacles.push({ type: 'circle', x: TX + 0.85, z: TZ - 0.6, r: 0.15 });
  const castle = makeSandcastle(); castle.group.position.set(2.6, 0, 4.9); group.add(castle.group);
  obstacles.push({ type: 'circle', x: 2.6, z: 4.9, r: 0.55 });

  // ---- crab critter ----
  const crab = new THREE.Group(); crab.position.set(3, 0.02, 3.3); group.add(crab);
  const cb = rbox(0.24, 0.1, 0.17, '#e8573f', { r: 0.04 }); cb.position.y = 0.07; crab.add(cb);
  for (const s of [-1, 1]) { const e = ball(0.022, '#2a2230', { ws: 8, hs: 6 }); e.position.set(s * 0.05, 0.14, 0.06); crab.add(e); const cl = ball(0.045, '#e8573f', { ws: 8, hs: 6 }); cl.position.set(s * 0.16, 0.09, 0.08); crab.add(cl); }
  let crabT = { x: 3, z: 3.3, wait: 1 };
  updaters.push((dt, env) => {
    crabT.wait -= dt;
    if (crabT.wait <= 0 && Math.hypot(crabT.x - crab.position.x, crabT.z - crab.position.z) < 0.05) { crabT = { x: rnd(1.9, 5.4), z: rnd(3.0, 5.6), wait: rnd(1, 4) }; }
    const dx = crabT.x - crab.position.x, dz = crabT.z - crab.position.z, d = Math.hypot(dx, dz);
    if (d > 0.05 && crabT.wait <= 0.2) { crab.position.x += (dx / d) * 0.45 * dt; crab.position.z += (dz / d) * 0.45 * dt; crab.rotation.y = Math.atan2(dx, dz) + Math.PI / 2; crab.position.y = 0.02 + Math.abs(Math.sin(env.t * 14)) * 0.012; }
  });

  // ---- the two ways out of the frame ----
  makeWalkway(group, { from: { x: -5.1, z: 2.2 }, to: { x: -5.1, z: 11.9 }, style: 'boards' });
  makeWalkway(group, { from: { x: 5.3, z: -5.15 }, to: { x: 11.9, z: -5.15 }, style: 'boards' });
  for (const [px, pz] of [[-5.4, 3.4], [-4.8, 3.4], [-5.4, 5.4], [-4.8, 5.4]]) { const post = cyl(0.07, 0.08, 1.4, '#7a5233', 10); post.position.set(px, -0.55, pz); group.add(post); }
  const gates = [
    { id: 'west', approach: { x: -5.1, z: 1.3 }, edge: { x: -5.1, z: 6.2 }, far: { x: -5.1, z: 12.0 } },
    { id: 'east', approach: { x: 5.55, z: -4.9 }, lane: { x: 7.2, z: -5.15 }, edge: { x: 6.3, z: -5.15 }, far: { x: 12.0, z: -5.15 } },
  ];
  const walkways = [{ axis: 'z', x0: -5.65, x1: -4.55, z0: 5.0, z1: 12.6 }, { axis: 'x', x0: 5.0, x1: 12.6, z0: -5.7, z1: -4.6 }];

  const spots = {
    home: [home],
    fireSeat: seats,
    fireStand: stands,
    pier: [{ x: -2.3, z: 4.95, y: 0.12, yaw: 0 }, { x: -1.7, z: 4.55, y: 0.12, yaw: 0 }],
    towel: [{ x: TX, z: TZ + 0.1, yaw: 0, lying: true }],
    sand: [{ x: 2.6, z: 4.2, yaw: 0 }, { x: 3.35, z: 4.9, yaw: -Math.PI / 2 }],
  };

  // ---- tasks ----
  const fishTask = {
    id: 'fish', spot: 'pier', pose: 'fish', dur: [16, 30], outdoor: true,
    weight: (c) => (c.night || c.heavy || c.thunder ? 0 : c.kid ? 1.4 : 3),
    enter(ch, w, br) {
      const rod = new THREE.Group();
      const shaft = cyl(0.016, 0.022, 1.1, '#8b5e3c', 6); shaft.position.y = -0.55; rod.add(shaft);
      const tip = new THREE.Object3D(); tip.position.y = -1.1; rod.add(tip);
      rod.rotation.x = 0.25; ch.holdItem(rod, 'A');
      const bobber = ball(0.06, '#ef5b4b', { ws: 10, hs: 8 }); bobber.castShadow = false;
      const cap = ball(0.04, '#fffaf0', { ws: 8, hs: 6 }); cap.position.y = 0.04; bobber.add(cap);
      const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: '#fffaf0', transparent: true, opacity: 0.8 }));
      line.frustumCulled = false;
      const slot = br.wps[br.wps.length - 1];
      bobber.position.set(slot.x + (slot.x < -2 ? -0.1 : 0.15), -0.12, 5.7); group.add(bobber, line);
      br.st = { rod, tip, bobber, line, catchIn: rnd(6, 10), phase: 0, fish: null, t: 0, base: bobber.position.clone() };
    },
    update(dt, ch, w, br) {
      const s = br.st; if (!s.rod) return; s.t += dt;
      s.tip.getWorldPosition(_v);
      const lp = s.line.geometry.attributes.position;
      const local = group.worldToLocal(_v.clone());
      lp.setXYZ(0, local.x, local.y, local.z); lp.setXYZ(1, s.bobber.position.x, s.bobber.position.y + 0.04, s.bobber.position.z); lp.needsUpdate = true;
      s.bobber.position.y = s.base.y + Math.sin(s.t * 2.2) * 0.012 - (s.phase === 1 ? 0.07 : 0);
      s.catchIn -= dt;
      if (s.phase === 0 && s.catchIn <= 0) { s.phase = 1; s.pt = 0; }          // bite: bobber dips
      else if (s.phase === 1) {
        s.pt += dt;
        if (s.pt > 1.1) { // reel in: fish arcs to the fisher
          const f = rbox(0.28, 0.1, 0.1, '#ff9a4a', { r: 0.04 }); const tail = cone(0.07, 0.12, '#ff9a4a', 4); tail.rotation.z = Math.PI / 2; tail.position.x = -0.18; f.add(tail);
          group.add(f); s.fish = f; s.phase = 2; s.pt = 0; s.from = s.bobber.position.clone();
        }
      } else if (s.phase === 2) {
        s.pt += dt; const u = clamp(s.pt / 0.9, 0, 1);
        ch.root.getWorldPosition(_v2); const to = group.worldToLocal(_v2.clone()); to.y += 0.5;
        s.fish.position.set(lerp(s.from.x, to.x, u), lerp(s.from.y, to.y, u) + Math.sin(u * Math.PI) * 1.1, lerp(s.from.z, to.z, u));
        s.fish.rotation.z = u * 6;
        if (u >= 1) { group.remove(s.fish); s.fish = null; s.phase = 3; s.pt = 0; ch.pose = 'cheer'; ch.say('star', 1.6); }
      } else if (s.phase === 3) {
        s.pt += dt; if (s.pt > 1.6) { ch.pose = 'fish'; s.phase = 0; s.catchIn = rnd(7, 12); }
      }
    },
    exit(ch, w, br) { const s = br.st; if (s.bobber) { group.remove(s.bobber, s.line); } if (s.fish) group.remove(s.fish); br.st = {}; },
  };
  const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

  const tasks = [
    ...commonTasks(),
    { id: 'fireSit', spot: 'fireSeat', pose: 'sit', dur: [12, 24],
      weight: (c) => 2.4 + c.nightness * 3 + (c.ch.nightOwl ? 14 : 0) - (c.pI > 0.4 ? 2 : 0) },
    fishTask,
    { id: 'sunbathe', spot: 'towel', pose: 'sunbathe', dur: [16, 28], outdoor: true,
      weight: (c) => (c.daylight > 0.7 && c.pI < 0.1 && c.clouds < 0.7 && !c.kid ? 3.5 : 0) },
    { id: 'sandcastle', spot: 'sand', pose: 'crouch', dur: [14, 22], outdoor: true,
      weight: (c) => (c.daylight > 0.5 && c.pI < 0.2 ? (c.kid ? 4 : 1) : 0),
      enter(ch, w, br) { br.st = { p: castle.group.visible && castle.p >= 1 ? 0 : (castle.p || 0) }; if (br.st.p >= 1) br.st.p = 0; },
      update(dt, ch, w, br) { br.st.p = Math.min(1, br.st.p + dt * 0.07); castle.p = br.st.p; castle.set(br.st.p); } },
    { id: 'dance', pose: 'dance', dur: [4, 8], outdoor: true,
      weight: (c) => (c.kid ? 2.4 : 0.6) + (c.audience === 'kid' ? 2 : 0) + c.nightness * 1.5,
      waypoints: (c, w) => { const p = freeRingPoint(w, FX, FZ, 2.2, 3.0); return p ? [p] : null; } },
    { id: 'splash', pose: 'dance', dur: [4, 9], outdoor: true,
      weight: (c) => (c.kid && c.precip === 'rain' && c.pI > 0.2 && !c.thunder ? 7 : 0),
      waypoints: (c, w) => { const p = w.randomPoint(); return p ? [p] : null; } },
    // ---- NPC daily-life tasks ----
    { id: 'coconut', pose: 'reach', travelPose: 'idle', dur: [1, 1.3], micro: false,
      weight: (c, w) => (c.daylight > 0.4 && c.pI < 0.2 && w.theme.props.palms?.length ? 1.5 : 0),
      waypoints: (c, w) => { const p = pick(w.theme.props.palms).group.position; return [{ x: p.x + rnd(-0.3, 0.3), z: p.z + 0.78, yaw: faceYaw({ x: p.x, z: p.z + 2 }, { x: p.x, z: p.z }) }]; },
      enter(ch, w, br) { ch.holdItem(null); br.st.phase = 0; },
      update(dt, ch, w, br) {
        if (br.st.phase === 0) {
          br.st.phase = 1;
          const palm = w.theme.props.palms.find((p) => Math.hypot(p.group.position.x - ch.x, p.group.position.z - ch.z) < 1.3) || w.theme.props.palms[0];
          const crown = palm.group.localToWorld(palm.trunkTop.clone()); crown.y += 0.05;
          ch.say('?', 0.9);
          w.launch(makeBall('coconut'), crown, { x: ch.x + rnd(-0.25, 0.25), z: ch.z + 0.2, y: 0.15 }, 0.7, { ease: 'fall', arc: 0, onLand: () => { ch.holdItem(makeBall('coconut'), 'A'); ch.pose = 'crouch'; br.st.phase = 2; br.timer = Math.min(br.timer, 1.0); } });
        } else if (br.st.phase === 2) { ch.pose = 'drink'; br.timer = Math.min(br.timer, 4 + rnd(0, 2)); br.st.phase = 3; ch.say('heart', 1.6); }
      } },
    { id: 'skipStone', pose: 'crouch', dur: [2.4, 3.4], micro: false, outdoor: true,
      weight: (c) => (c.daylight > 0.4 && c.pI < 0.15 && !c.kid ? 1.6 : 0),
      waypoints(c, w, ch) {
        // Open sand east of the pier, clear of both the rocks and shoreline steering.
        const shore = { x: rnd(-1.2, -0.7), z: rnd(1.72, 1.85), yaw: 0 };
        // From the west side of the rock cluster, go inland around the bush first.
        if (ch.x < -4.2 && ch.z > 0.3 && ch.z < 1.65) return [{ x: -3.65, z: -0.1 }, shore];
        return [shore];
      },
      enter(ch, w, br) { ch.holdItem(null); br.st.n = 0; },
      update(dt, ch, w, br) {
        if (br.st.n < 4 && br.timer < 1.2 - br.st.n * 0.22) {
          br.st.n++;
          const from = ch.root.localToWorld(new THREE.Vector3(0, 0.75, 0.4));
          const dist = 1.6 + br.st.n * 0.9;
          const landing = { x: clamp(from.x, -5, 0.5), z: Math.min(from.z + dist, 5.4), y: -0.06 };
          w.launch(makeBall('pebble'), from, landing, 0.5 + br.st.n * 0.08, { arc: Math.max(0.12, 0.4 - br.st.n * 0.08), onLand: () => w.fx.puff(landing.x, -0.05, landing.z, { color: '#e8f6f8', size: 0.14, grow: 1.3, life: 0.8, vy: 0.3, opacity: 0.75 }) });
        }
      } },
    { id: 'read', spot: 'fireSeat', pose: 'read', dur: [18, 30], item: makeBook, hand: 'front',
      weight: (c) => 2 + c.nightness * 1.5 },
  ];

  return {
    id: 'island', name: 'Island', group, obstacles, spots, gates, walkways, arriveTask,
    micros: [
      ...commonMicros(),
      { id: 'putOnSunglasses', dur: [2.2, 3.0], pose: 'hand2head', moving: true,
        weight: (c, ch) => (c.daylight > 0.7 && !ch.wearingGlasses && c.pI < 0.1 ? 2.4 : 0),
        exit(ch) { ch.setGlasses(true); ch.say('star', 1.2); } },
      { id: 'takeOffSunglasses', dur: [1.6, 2.2], pose: 'hand2head', moving: true,
        weight: (c, ch) => (ch.wearingGlasses ? 3.5 : 0),
        exit(ch) { ch.setGlasses(false); } },
      { id: 'fan', dur: [1.6, 2.4], pose: 'fan', moving: true,
        weight: (c) => (c.daylight > 0.6 && c.pI < 0.2 ? 1 : 0) },
      { id: 'tripOnFlipFlop', dur: [4.4, 4.8], pose: 'trip', moving: true,
        weight: (c, ch) => (ch.outfit.sandals && c.daylight > 0.3 ? (ch.kid ? 1.6 : 0.9) : 0),
        enter(ch, w, br, m) { m.st = { phase: 0, sandal: null, spot: null }; },
        update(dt, ch, w, br, m) {
          if (m.t > 0.5 && !m.st.sandal) {
            m.st.sandal = ch.loseSandal('B');
            if (m.st.sandal) { ch.say('!', 1); m.st.spot = m.st.sandal.position.clone(); }
          }
          if (m.st.sandal && m.st.spot) {
            if (m.t < 1.2) { if (ch.pose !== 'trip') ch.pose = 'trip'; }
            else if (m.t < 2.8) {
              ch.pose = 'hop1';
              const dx = m.st.spot.x - ch.x, dz = m.st.spot.z - ch.z, d = Math.hypot(dx, dz);
              if (d > 0.14) { ch.root.position.x += (dx / d) * 1.6 * dt; ch.root.position.z += (dz / d) * 1.6 * dt; ch.root.rotation.y = Math.atan2(dx, dz); ch.walkPhase += dt * 13; }
            } else if (m.t < 3.6) { ch.pose = 'crouch'; }
            else { ch.pose = 'idle'; }
          }
        },
        exit(ch, w, br, m) { if (m.st?.sandal) ch.restoreSandal('B'); ch.pose = 'idle'; } },
    ],
    splashZones: [{ x0: -5.9, x1: 1.4, z0: 2.7, z1: 5.9, y: -0.13, w: 0.85 }, { x0: -5, x1: 5, z0: -5, z1: 2, y: 0.045, w: 0.15 }],
    bounds: { minX: -5.75, maxX: 5.75, minZ: -5.75, maxZ: 5.75 },
    precipMap: { rain: 'rain', snow: 'rain' },
    sky: { day: ['#74c3fb', '#d3efff'], dusk: ['#6a5fa8', '#ffb48a'], night: ['#0f1530', '#2b3768'] },
    props: { fire, castle, palms }, tasks,
    groundY(x, z) { return inRect({ x, z }, pierRect) ? 0.12 : 0; },
    cloudColor: '#ffffff',
    outfits: {
      Mara: { top: '#ff7b6b', bottom: '#2f8f9d', shorts: true, sandals: '#e0644f' },
      Kai:  { top: '#4aa3df', bottom: '#f2d27a', shorts: true, sandals: '#3b82d6', hat: { type: 'straw', color: '#e8c77a', band: '#ef6a5a' } },
      Nana: { top: '#f4a5c0', bottom: '#6fb6c9', shorts: true, sandals: '#fffaf0', hat: { type: 'sun', color: '#f7f1e3', band: '#f08a8a' } },
      Pip:  { top: '#ffd166', bottom: '#4ea8de', shorts: true, sandals: '#8a5fb5' },
      Juno: { top: '#9be28a', bottom: '#ff9f68', shorts: true, sandals: '#e8736a' },
    },
    update(dt, env) {
      for (const u of updaters) u(dt, env);
      const n = env.night;
      for (const m of glows) m.emissiveIntensity = 0.05 + n * 2.6;
      for (const h of halos) h.material.opacity = n * 0.85;
      waterMat.color.set('#5fcfd8').lerp(_gray, (env.overcast || 0) * 0.55).lerp(_deep, n * 0.75); foam.material.opacity = 0.55 + Math.sin(env.t * 1.3) * 0.15;
    },
    onBlow(s) { fire.blow(s); },
  };
}

// =====================================================================================
// WINTER
// =====================================================================================
function buildWinter(world) {
  const group = new THREE.Group(), obstacles = [], updaters = [], glows = [], twinkle = [], halos = [];
  const SNOW = '#dde8f3';

  const earth = rbox(12.1, 1.5, 12.1, '#8d6b53', { r: 0.22 }); earth.position.y = -1.95; group.add(earth);
  const rockBase = rbox(12.1, 0.5, 12.1, '#6b5444', { r: 0.2 }); rockBase.position.y = -2.85; group.add(rockBase);
  const top = rbox(12, 1.3, 12, SNOW, { r: 0.28 }); top.position.y = -0.65; group.add(top);
  // soft snow drifts
  for (const [x, z, sx, sz] of [[-5.2, -3.2, 1.2, 2.0], [5.2, 2.2, 1.0, 1.6], [-0.5, 5.2, 2.0, 0.9], [2.5, -5.3, 2.2, 0.8]]) {
    const d = ball(1, '#eef4fa', { ws: 20, hs: 12 }); d.scale.set(sx, 0.28, sz); d.position.set(x, 0.0, z); group.add(d);
  }

  // ---- frozen pond ----
  const PX = -2.4, PZ = 2.7, PR = 2.25;
  const iceMat = new THREE.MeshStandardMaterial({ color: '#8fd0ea', roughness: 0.1, metalness: 0.12 });
  const ice = cyl(PR, PR, 0.07, '#8fd0ea', 56, iceMat); ice.position.set(PX, 0.01, PZ); group.add(ice);
  for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; const m = ball(rnd(0.22, 0.34), SNOW, { ws: 12, hs: 8 }); m.scale.y = 0.65; m.position.set(PX + Math.cos(a) * (PR + 0.05), 0.04, PZ + Math.sin(a) * (PR + 0.05)); group.add(m); }
  const crackA = rbox(1.1, 0.01, 0.02, '#e9f7ff', { r: 0.005 }); crackA.position.set(PX - 0.3, 0.055, PZ + 0.2); crackA.rotation.y = 0.6; group.add(crackA);
  const crackB = rbox(0.8, 0.01, 0.02, '#e9f7ff', { r: 0.005 }); crackB.position.set(PX + 0.7, 0.055, PZ - 0.5); crackB.rotation.y = -0.4; group.add(crackB);

  // ---- cabin ----
  const CX = 3.7, CZ = -3.0;
  const cabin = new THREE.Group(); cabin.position.set(CX, 0, CZ); group.add(cabin);
  const walls = rbox(2.5, 1.5, 2.0, '#b07548', { r: 0.1 }); walls.position.y = 0.75; cabin.add(walls);
  for (let i = 0; i < 4; i++) { const lg = cyl(0.07, 0.07, 2.52, '#8f5b36', 10); lg.rotation.z = Math.PI / 2; lg.position.set(0, 0.25 + i * 0.4, 1.01); cabin.add(lg); }
  const tri = new THREE.Shape(); tri.moveTo(-1.18, 0); tri.lineTo(1.18, 0); tri.lineTo(0, 1.0); tri.closePath();
  const prismGeo = new THREE.ExtrudeGeometry(tri, { depth: 2.9, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 3 }); prismGeo.translate(0, 0, -1.45);
  const prism = new THREE.Mesh(prismGeo, mat('#8a4f3a')); prism.rotation.y = Math.PI / 2; prism.position.y = 1.5; prism.castShadow = prism.receiveShadow = true; cabin.add(prism);
  for (const sgn of [1, -1]) { const sn = rbox(3.05, 0.2, 1.52, '#fdfeff', { r: 0.08 }); sn.rotation.x = sgn * 0.7; sn.position.set(0, 1.5 + 0.56, sgn * 0.6); cabin.add(sn); }
  const chim = rbox(0.42, 0.95, 0.42, '#8f9198', { r: 0.06 }); chim.position.set(0.8, 2.25, -0.35); cabin.add(chim);
  const chimTop = rbox(0.5, 0.1, 0.5, SNOW, { r: 0.04 }); chimTop.position.set(0.8, 2.75, -0.35); cabin.add(chimTop);
  const door = rbox(0.58, 0.95, 0.08, '#6b3a2a', { r: 0.04 }); door.position.set(-0.45, 0.48, 1.03); cabin.add(door);
  const wA = windowGlow(0.6, 0.5); wA.group.position.set(0.6, 0.85, 1.03); cabin.add(wA.group);
  const wB = windowGlow(0.6, 0.5); wB.group.position.set(1.27, 0.85, 0.1); wB.group.rotation.y = Math.PI / 2; cabin.add(wB.group);
  glows.push(wA.mat, wB.mat); halos.push(wA.halo, wB.halo);
  const wreath = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.05, 8, 20), mat('#3f8f66')); wreath.position.set(-0.45, 1.05, 1.08); cabin.add(wreath);
  const bow = ball(0.05, '#d9453f', { ws: 8, hs: 6 }); bow.position.set(-0.45, 0.88, 1.1); cabin.add(bow);
  // string lights along the eave
  for (let i = 0; i < 10; i++) {
    const m = glowMat(pick(['#ff6b6b', '#ffd166', '#6bd6ff', '#9be28a']), 0.1);
    const b = ball(0.045, '#ffffff', { material: m, ws: 8, hs: 6 }); b.castShadow = false; b.position.set(-1.1 + i * 0.245, 1.5 - 0.02 + Math.sin(i * 1.3) * 0.02, 1.07); cabin.add(b); twinkle.push({ m, ph: i * 1.7 });
  }
  obstacles.push({ type: 'rect', x0: CX - 1.35, x1: CX + 1.35, z0: CZ - 1.15, z1: CZ + 1.1 });
  const home = { x: CX - 0.45, z: CZ + 1.75, yaw: 0, shared: true };
  const smokeAt = { x: CX + 0.8, y: 2.9, z: CZ - 0.35 };

  // ---- christmas tree ----
  const TRX = -3.5, TRZ = -3.4;
  const tree = new THREE.Group(); tree.position.set(TRX, 0, TRZ); group.add(tree);
  const trunk = cyl(0.17, 0.2, 0.5, '#7a5233', 12); trunk.position.y = 0.25; tree.add(trunk);
  const tierCols = ['#2f7d5a', '#37906a', '#3f9f75', '#46ad80'];
  const treeSway = pivot(0, 0.4, 0); tree.add(treeSway);
  tierCols.forEach((c, i) => {
    const r = 1.15 - i * 0.22, h = 1.0;
    const t = cone(r, h, c, 24); t.position.y = i * 0.62 + h / 2; treeSway.add(t);
    const s = cone(r * 0.78, h * 0.4, '#fbfdff', 24); s.position.y = i * 0.62 + h * 0.8; treeSway.add(s);
  });
  const star = cone(0.2, 0.34, '#ffd166', 5, glowMat('#ffd166', 0.3)); star.position.y = 3.05; star.castShadow = false; treeSway.add(star); glows.push(star.material);
  const sh = glowSprite('#ffd166', 1.3); sh.position.y = 3.1; treeSway.add(sh); halos.push(sh);
  const treeGlow = glowSprite('#ffe9b0', 3.4); treeGlow.position.y = 1.7; treeSway.add(treeGlow); halos.push(treeGlow);
  const ornCols = ['#d9453f', '#ffd166', '#4aa3df', '#e86ea8', '#fffaf0'];
  for (let i = 0; i < 16; i++) {
    const tier = i % 4, a = i * 2.4, r = (1.15 - tier * 0.22) * 0.62 * (1 - (i % 3) * 0.05), y = tier * 0.62 + 0.35 + (i % 3) * 0.12;
    const o = ball(0.07, pick(ornCols), { ws: 10, hs: 8 }); o.position.set(Math.cos(a) * r, y, Math.sin(a) * r); treeSway.add(o);
  }
  for (let i = 0; i < 18; i++) {
    const m = glowMat(pick(['#ff6b6b', '#ffd166', '#6bd6ff', '#9be28a', '#ffffff']), 0.1);
    const tier = i % 4, a = i * 1.37, r = (1.15 - tier * 0.22) * 0.8, y = tier * 0.62 + 0.28 + (i % 5) * 0.08;
    const b = ball(0.04, '#ffffff', { material: m, ws: 8, hs: 6 }); b.castShadow = false; b.position.set(Math.cos(a) * r, y, Math.sin(a) * r); treeSway.add(b); twinkle.push({ m, ph: i * 0.9 });
  }
  obstacles.push({ type: 'circle', x: TRX, z: TRZ, r: 0.55 });
  const presents = [];
  for (const [dx, dz, c, s] of [[0.85, 0.7, '#d9453f', 1], [1.15, 0.2, '#4aa3df', 0.8], [0.3, 1.0, '#f2b632', 0.9], [-0.9, 0.85, '#7bc4a4', 0.85]]) {
    const p = makePresent(c, '#fff6df', s); p.position.set(TRX + dx, 0, TRZ + dz); p.rotation.y = rnd(0, 3); group.add(p); presents.push(p);
    obstacles.push({ type: 'circle', x: TRX + dx, z: TRZ + dz, r: 0.2 });
  }

  // ---- pines ----
  const pines = [];
  for (const [x, z, h] of [[-5.0, -0.8, 3.0], [-4.9, -5.0, 2.7], [5.3, 1.0, 3.1], [0.9, -4.3, 2.6], [5.4, 5.1, 2.4], [-4.1, 5.4, 2.2], [-1.0, -3.0, 2.0]]) {
    const p = makePine(h, { snow: true }); p.group.position.set(x, 0, z); p.group.rotation.y = rnd(0, 6); group.add(p.group); updaters.push(p.update); pines.push(p);
    obstacles.push({ type: 'circle', x, z, r: 0.4 });
  }

  // ---- fire pit with seats ----
  const FX = 0.9, FZ = -0.1;
  const fire = makeFire(); fire.group.position.set(FX, 0, FZ); group.add(fire.group); updaters.push(fire.update);
  obstacles.push({ type: 'circle', x: FX, z: FZ, r: 0.55 });
  const seats = [];
  [60, 150, 240, 330].forEach((a) => {
    const p = ring(FX, FZ, 1.25, a), lg = makeLogSeat(0.95); lg.position.set(p.x, 0, p.z); lg.rotation.y = -(a * DEG) - Math.PI / 2; group.add(lg);
    const sp = ring(FX, FZ, 1.18, a); seats.push({ x: sp.x, z: sp.z, y: 0.2, yaw: faceYaw(sp, { x: FX, z: FZ }) });
  });
  const stands = [20, 105, 195, 285].map((a) => { const p = ring(FX, FZ, 1.95, a); return { x: p.x, z: p.z, yaw: faceYaw(p, { x: FX, z: FZ }) }; });

  // ---- snowman spot + lamp ----
  const SMX = 3.5, SMZ = 1.7;
  const snowman = makeSnowman(); snowman.group.position.set(SMX, 0, SMZ); snowman.group.rotation.y = 0.5; snowman.group.scale.setScalar(1.35); group.add(snowman.group); updaters.push(snowman.update);
  obstacles.push({ type: 'circle', x: SMX, z: SMZ, r: 0.7 });
  const lamp = makeLamp('#ffd27a'); lamp.group.position.set(0.0, 0, 1.9); group.add(lamp.group); updaters.push(lamp.update);
  obstacles.push({ type: 'circle', x: 0, z: 1.9, r: 0.2 });
  const sled = new THREE.Group(); sled.position.set(5.0, 0.05, -0.6); sled.rotation.y = 0.9; group.add(sled);
  const sb = rbox(0.9, 0.07, 0.42, '#c8553d', { r: 0.03 }); sb.position.y = 0.14; sled.add(sb);
  for (const s of [-1, 1]) { const r = rbox(1.0, 0.04, 0.04, '#6f6a73', { r: 0.015 }); r.position.set(0, 0.06, s * 0.17); sled.add(r); }

  // ---- smoke from chimney (spawned via world.fx) ----
  let smokeT = 0;
  updaters.push((dt, env) => {
    smokeT -= dt;
    if (smokeT <= 0) { smokeT = 0.6; world.fx.puff(smokeAt.x, smokeAt.y, smokeAt.z, { color: '#eef2f7', size: 0.26, grow: 2.2, life: 3.6, vx: 0.15 + env.wind * 0.9, vy: 0.55, vz: 0, opacity: 0.42 }); }
  });

  // ---- the two ways out of the frame ----
  makeWalkway(group, { from: { x: -5.3, z: 5.2 }, to: { x: -5.3, z: 11.9 }, style: 'snow', halos, glows });
  makeWalkway(group, { from: { x: 5.3, z: -5.15 }, to: { x: 11.9, z: -5.15 }, style: 'snow', halos, glows });
  const gates = [
    { id: 'west', approach: { x: -5.3, z: 1.4 }, edge: { x: -5.3, z: 6.2 }, far: { x: -5.3, z: 12.0 } },
    { id: 'east', approach: { x: 5.55, z: -4.9 }, lane: { x: 7.2, z: -5.15 }, edge: { x: 6.3, z: -5.15 }, far: { x: 12.0, z: -5.15 } },
  ];
  const walkways = [{ axis: 'z', x0: -5.85, x1: -4.75, z0: 5.0, z1: 12.6 }, { axis: 'x', x0: 5.0, x1: 12.6, z0: -5.7, z1: -4.6 }];

  const spots = {
    home: [home], fireSeat: seats, fireStand: stands,
    tree: [{ x: TRX + 0.4, z: TRZ + 1.45, yaw: faceYaw({ x: TRX + 0.4, z: TRZ + 1.45 }, { x: TRX, z: TRZ }) },
           { x: TRX + 1.5, z: TRZ + 0.6, yaw: faceYaw({ x: TRX + 1.5, z: TRZ + 0.6 }, { x: TRX, z: TRZ }) }],
    snowman: [{ x: SMX - 1.15, z: SMZ + 0.35, yaw: faceYaw({ x: SMX - 1.15, z: SMZ + 0.35 }, { x: SMX, z: SMZ }) },
              { x: SMX + 0.15, z: SMZ + 1.2, yaw: faceYaw({ x: SMX + 0.15, z: SMZ + 1.2 }, { x: SMX, z: SMZ }) }],
  };

  const mug = () => { const g = new THREE.Group(); const c = cyl(0.055, 0.05, 0.1, '#fffaf0', 12); const t = cyl(0.045, 0.045, 0.01, '#6b3a2a', 12); t.position.y = 0.051; c.position.y = -0.0; g.add(c, t); g.position.set(0, -0.02, 0.07); return g; };
  const giftBox = () => { const g = makePresent('#d9453f', '#fff6df', 0.75); g.position.set(0, -0.03, 0.2); g.rotation.x = 0; return g; };
  let snowmanDoneT = 90;
  const angelPatches = [];

  const snowball = makePairTask({
    id: 'snowball', dur: [12, 20], gap: 2.3,
    weight: (c) => (c.daylight > 0.45 && c.pI < 0.8 ? (c.kid ? 3.2 : 1.6) : 0),
    partnerPick: (ch, w, br) => (br.forceTarget && !br.forceTarget.hidden && !br.forceTarget.dragged ? br.forceTarget : findPartner(w, ch)),
    enter(ch, w, br) { if (br.st.role !== 'partner') { br.st.phase = 0; br.st.t2 = 0; } },
    perform(dt, ch, other, w, br, leader) {
      const foe = leader ? other : ch;
      if (!leader) { ch.lookAtYaw(faceYaw(ch.root.position, other.root.position)); ch.pose = other.brain.st.phase === 0 && other.brain.task?.id === 'snowball' ? 'shrug' : 'idle'; return; }
      const st = br.st; st.t2 += dt;
      ch.lookAtYaw(faceYaw(ch.root.position, other.root.position));
      if (st.phase === 0) { ch.pose = 'crouch'; if (st.t2 > 2.1) { st.phase = 1; st.t2 = 0; ch.holdItem(makeBall('snow'), 'front'); } }
      else if (st.phase === 1) {
        ch.pose = 'throw'; ch.pt = Math.min(1, st.t2 / 0.7);
        if (st.t2 >= 0.72) {
          st.phase = 2; st.t2 = 0; ch.pt = 0; ch.holdItem(null);
          const from = ch.j.handA.getWorldPosition(new THREE.Vector3());
          const to = foe.root.position.clone(); to.y = 0.55 + rnd(0, 0.3); to.x += rnd(-0.5, 0.5); to.z += rnd(-0.5, 0.5);
          const d2 = from.distanceTo(to);
          w.launch(makeBall('snow'), from, to, clamp(d2 / 9, 0.45, 1.3), { arc: 0.5 + d2 * 0.05, onLand: () => {
            w.fx.puff(to.x, 0.25, to.z, { color: '#ffffff', size: 0.3, grow: 2.1, life: 0.9, vy: 0.5, opacity: 0.85, gravity: 2.5 });
            if (Math.hypot(to.x - foe.x, to.z - foe.z) < 1.05) { foe.brain.reactTo('splat'); ch.say('star', 1.6); foe.brain.revenge = { who: ch, until: w.t + 45 }; }
          } });
        }
      } else { ch.pose = 'idle'; if (st.t2 > rnd(2, 4.5)) { st.phase = 0; st.t2 = 0; } }
    },
  });

  const tasks = [
    ...commonTasks(),
    { id: 'warm', spot: 'fireStand', pose: 'warm', dur: [9, 18],
      weight: (c) => 2.8 + c.nightness * 2 + (c.ch.nightOwl ? 12 : 0) },
    { id: 'cocoa', spot: 'fireSeat', pose: 'cocoa', dur: [12, 24], item: mug, hand: 'A',
      weight: (c) => 2.4 + c.nightness * 2 + (c.ch.nightOwl ? 12 : 0) },
    { id: 'snowman', spot: 'snowman', pose: 'crouch', dur: [14, 24], outdoor: true,
      weight: (c) => (c.daylight > 0.4 && snowman.progress < 1 && c.pI < 0.85 ? (c.kid ? 4.5 : 1.6) : 0),
      enter(ch, w, br) { br.st = {}; },
      update(dt, ch, w, br) {
        snowman.set(snowman.progress + dt * 0.06);
        if (snowman.progress >= 1 && !br.st.done) { br.st.done = true; snowmanDoneT = rnd(70, 110); ch.pose = 'cheer'; ch.say('star', 2); br.timer = Math.min(br.timer, 2.2); }
      } },
    { id: 'decorate', spot: 'tree', pose: 'decorate', dur: [8, 15], weight: (c) => (c.daylight > 0.3 ? 2.2 : 0) },
    { id: 'skate', pose: 'skate', travelPose: 'skate', speed: 1.7, dur: [0.6, 1.4], outdoor: true,
      weight: (c) => (c.daylight > 0.3 && c.pI < 0.8 ? (c.kid ? 4 : 2.2) : 0),
      waypoints: () => { const pts = []; for (let i = 0; i < 3; i++) { const a = rnd(0, 6.28), r = rnd(0.4, 1.7); pts.push({ x: PX + Math.cos(a) * r, z: PZ + Math.sin(a) * r }); } return pts; } },
    { id: 'carry', pose: 'bow', travelPose: 'carry', dur: [2, 3], item: giftBox, hand: 'A',
      weight: (c) => (c.daylight > 0.3 && c.pI < 0.7 ? 1.8 : 0),
      waypoints: (c, w, ch) => { const s = w.claim('tree', ch); return s ? [{ x: home.x, z: home.z + 0.2 }, s] : null; } },
    { id: 'dance', pose: 'dance', dur: [4, 8], outdoor: true,
      weight: (c) => (c.kid ? 2.2 : 0.5) + (c.audience === 'kid' ? 2 : 0),
      waypoints: (c, w) => { const p = freeRingPoint(w, FX, FZ, 2.4, 3.2); return p ? [p] : null; } },
    // ---- NPC daily-life tasks ----
    snowball.leader,
    { id: 'snowAngel', pose: 'angel', dur: [6, 10], micro: false, outdoor: true,
      weight: (c) => (c.daylight > 0.35 && c.pI < 0.85 ? (c.kid ? 1.8 : 0.9) : 0),
      waypoints: (c, w) => { const p = w.randomPoint(); return p ? [p] : null; },
      enter(ch, w, br) {
        const patch = ball(1, '#f6fafd', { ws: 18, hs: 10 }); patch.material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.5 });
        patch.scale.set(0.75, 0.06, 1.05); patch.position.set(ch.x, 0.02, ch.z); patch.castShadow = false;
        group.add(patch); angelPatches.push({ mesh: patch, life: 30 });
      },
      exit(ch, w, br) { ch.say('heart', 1.4); } },
  ];

  return {
    id: 'winter', name: 'Winter', group, obstacles, spots, gates, walkways, arriveTask,
    micros: [
      ...commonMicros(),
      { id: 'shiver', dur: [1.8, 2.6], pose: 'shiver', moving: true, weight: (c) => 0.9 + c.nightness * 1.6 },
      { id: 'blowHands', dur: [1.6, 2.4], pose: 'blowHands', moving: false, weight: (c) => 0.7 + c.nightness * 1.8 },
      { id: 'sneeze', dur: [1.1, 1.5], pose: 'sneeze', moving: true, weight: () => 0.5 },
      { id: 'brushSnow', dur: [1.6, 2.2], pose: 'scratch', moving: true,
        weight: (c) => (c.pI > 0.3 ? 1.6 : 0.5),
        enter(ch, w) { for (let i = 0; i < 3; i++) w.fx.puff(ch.x + rnd(-0.2, 0.2), 1.1 + rnd(0, 0.3), ch.z + rnd(-0.2, 0.2), { color: '#ffffff', size: 0.09, grow: 0.6, life: 1.3, vy: -0.5, vx: rnd(-0.2, 0.2), opacity: 0.9, gravity: 1.6 }); } },
    ],
    bounds: { minX: -5.75, maxX: 5.75, minZ: -5.75, maxZ: 5.75 },
    precipMap: { rain: 'snow', snow: 'snow' },
    sky: { day: ['#93c6ec', '#e3f1fb'], dusk: ['#5b5a9c', '#f2a98e'], night: ['#0d1230', '#27335f'] },
    props: { fire, snowman, pines }, tasks,
    groundY() { return 0; },
    cloudColor: '#f4f7fb',
    outfits: {
      Mara: { top: '#d9453f', coat: '#b93a35', bottom: '#3a4a6b', shoe: '#5a3a2a', scarf: '#fff4d6', hat: { type: 'beanie', color: '#f2c14e', cuff: '#fff6e0' } },
      Kai:  { top: '#2f6f8f', coat: '#285d79', bottom: '#2d3142', shoe: '#4b3a2e', scarf: '#e8736a', hat: { type: 'beanie', color: '#4b5d73', cuff: '#e8e2d4' } },
      Nana: { top: '#8a5fb5', coat: '#76509d', bottom: '#3a3a4a', shoe: '#4b3a2e', scarf: '#ffe08a', hat: { type: 'santa', color: '#d9453f' } },
      Pip:  { top: '#f2a03d', coat: '#d98a2e', bottom: '#3b6ea5', shoe: '#c8553d', scarf: '#7bc4a4', hat: { type: 'beanie', color: '#e8736a', cuff: '#fff6e0' } },
      Juno: { top: '#4fb3a9', coat: '#3f9d93', bottom: '#3a4a6b', shoe: '#c8553d', scarf: '#f2c14e', hat: { type: 'beanie', color: '#9b6be0', cuff: '#fff6e0' } },
    },
    update(dt, env) {
      for (const u of updaters) u(dt, env);
      const n = env.night;
      for (const m of glows) m.emissiveIntensity = 0.1 + n * 2.8;
      for (const h of halos) h.material.opacity = n * 0.8;
      for (const tw of twinkle) tw.m.emissiveIntensity = 0.3 + (0.5 + 0.5 * Math.sin(env.t * 2.6 + tw.ph)) * (0.7 + n * 3.2);
      for (let i = angelPatches.length - 1; i >= 0; i--) { const a = angelPatches[i]; a.life -= dt; a.mesh.material.opacity = Math.min(0.5, (a.life / 30) * 0.6); if (a.life <= 0) { group.remove(a.mesh); angelPatches.splice(i, 1); } }
      if (snowman.progress >= 1) { snowmanDoneT -= dt; if (snowmanDoneT <= 0) snowman.set(0); }
    },
    onBlow(s) { fire.blow(s); },
    onQuake(strength) { for (const p of pines) { for (let i = 0; i < 2; i++) world.fx.puff(p.group.position.x + rnd(-0.4, 0.4), 2.2, p.group.position.z + rnd(-0.4, 0.4), { color: '#ffffff', size: 0.14, grow: 1.3, life: 1.6, vx: rnd(-0.3, 0.3), vy: -1.4, vz: rnd(-0.3, 0.3), opacity: 0.9, gravity: 2 }); } },
  };
}

export const THEMES = {
  island: { id: 'island', name: 'Island', build: buildIsland },
  winter: { id: 'winter', name: 'Winter', build: buildWinter },
};
