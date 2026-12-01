// WINTER SHADOW-BOX.  The frame itself is part of the illusion: a physical bezel hangs on a wall and the
// viewer looks straight (slightly down) INTO a deep box - back wall, floor, side walls, ceiling - built from
// layered scenery at real depths (paper-theatre style) so head-tracked parallax works.
//
// Coordinates: x = left/right, y = up, z = toward the viewer.  Floor is y=0.  The opening (the window you look
// through) is OPEN_W x OPEN_H at z = FRONT_Z; the back wall is at z = BACK_Z.
//
// Returns the same theme object World expects from themes.js, plus `view` (perspective camera spec).
import * as THREE from 'three';
import { rbox, ball, cyl, cone, pivot, mat, glowMat, glowSprite, rnd, pick, clamp, lerp, smoothstep } from './shapes.js';
import { makePine, makeFire, makeLogSeat, makePresent, makeSnowman, makeLamp, makeBall } from './props.js';
import { faceYaw } from './brain.js';
import { commonTasks, commonMicros, arriveTask, makePairTask, findPartner } from './npc.js';

const OPEN_W = 14, OPEN_H = 8.6, FRONT_Z = 6, BACK_Z = -3.2, BW = 1.5, FD = 1.2;
const DEG = Math.PI / 180;
const ring = (cx, cz, r, aDeg) => ({ x: cx + Math.cos(aDeg * DEG) * r, z: cz + Math.sin(aDeg * DEG) * r });
const freeRingPoint = (w, cx, cz, r0, r1) => { for (let i = 0; i < 16; i++) { const p = ring(cx, cz, rnd(r0, r1), rnd(0, 360)); if (w.free(p)) return p; } return null; };
const SNOW = '#ffffff', SNOW_BRIGHT = '#ffffff', SNOW_SHADE = '#cfdceb';

/** Window with a warm pane, a cream frame and a soft halo (halo opacity is driven by night). */
function windowGlow(w, h) {
  const m = glowMat('#ffd27a', 0.4);
  const pane = rbox(w, h, 0.05, '#ffd27a', { material: m, r: 0.02 }); pane.castShadow = false;
  const frame = rbox(w + 0.1, h + 0.1, 0.03, '#f6ead6', { r: 0.03 }); frame.position.z = -0.012;
  const bar = rbox(0.03, h, 0.06, '#f6ead6', { r: 0.01 }); bar.position.z = 0.01;
  const bar2 = rbox(w, 0.03, 0.06, '#f6ead6', { r: 0.01 }); bar2.position.z = 0.01;
  const halo = glowSprite('#ffc766', Math.max(w, h) * 3.2); halo.position.z = 0.2;
  const g = new THREE.Group(); g.add(frame, pane, bar, bar2, halo);
  return { group: g, mat: m, halo };
}

function skyCanvas() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 128;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  return { c, tex, key: '' };
}
function paintSky(s, top, bot) {
  const key = top.getHexString() + bot.getHexString();
  if (key === s.key) return; s.key = key;
  const g = s.c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, '#' + top.getHexString()); gr.addColorStop(1, '#' + bot.getHexString());
  g.fillStyle = gr; g.fillRect(0, 0, 4, 128); s.tex.needsUpdate = true;
}
let _shadowTex = null;
function frameShadowTexture() {
  if (_shadowTex) return _shadowTex;
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.filter = 'blur(16px)'; g.fillStyle = 'rgba(30,20,12,0.85)'; g.fillRect(40, 40, 176, 176);
  _shadowTex = new THREE.CanvasTexture(c); _shadowTex.colorSpace = THREE.SRGBColorSpace; return _shadowTex;
}

/** Height of a half-ellipsoid hill at (x, z), or 0 outside it. */
const hillY = (h, x, z) => { const u = (x - h.x) / h.rx, v = (z - h.z) / h.rz, t = 1 - u * u - v * v; return t > 0 ? h.ry * Math.sqrt(t) : 0; };

export function buildWinterBox(world) {
  const group = new THREE.Group(), obstacles = [], updaters = [], glows = [], halos = [], twinkle = [], hazeMats = [];

  // ================================================================ the box interior
  const sky = skyCanvas();
  const skyMat = new THREE.MeshBasicMaterial({ map: sky.tex, toneMapped: false, fog: false });
  const sideMat = new THREE.MeshBasicMaterial({ map: sky.tex, toneMapped: false, fog: false, color: '#d9d9e0' });
  const ceilMat = new THREE.MeshBasicMaterial({ map: sky.tex, toneMapped: false, fog: false, color: '#9a9aa8' });
  const depth = FRONT_Z - BACK_Z, midZ = (FRONT_Z + BACK_Z) / 2;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(OPEN_W + 0.2, OPEN_H + 0.2), skyMat); back.position.set(0, OPEN_H / 2, BACK_Z); group.add(back);
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(depth, OPEN_H + 0.2), sideMat); side.position.set(s * (OPEN_W / 2 + 0.05), OPEN_H / 2, midZ); side.rotation.y = -s * Math.PI / 2; group.add(side);
  }
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(OPEN_W + 0.2, depth), ceilMat); ceil.position.set(0, OPEN_H + 0.05, midZ); ceil.rotation.x = Math.PI / 2; group.add(ceil);

  // floor: deep snow slab, bluer in the shade
  const floor = rbox(OPEN_W + 0.3, 1.0, depth + 0.2, SNOW, { r: 0.3, shadow: false }); floor.position.set(0, -0.5, midZ); group.add(floor);

  // celestial bodies on the back wall
  const moonMat = new THREE.MeshBasicMaterial({ color: '#fff6df', transparent: true, opacity: 0, fog: false, toneMapped: false });
  const moon = new THREE.Mesh(new THREE.CircleGeometry(0.62, 32), moonMat); moon.position.set(4.6, 6.6, BACK_Z + 0.03); group.add(moon);
  const moonHalo = glowSprite('#cfd8ff', 4.2); moonHalo.position.set(4.6, 6.6, BACK_Z + 0.04); group.add(moonHalo);
  const sunGlow = glowSprite('#ffb27a', 9); sunGlow.position.set(-3.0, 2.6, BACK_Z + 0.05); group.add(sunGlow);
  const starPos = new Float32Array(90 * 3);
  for (let i = 0; i < 90; i++) { starPos[i * 3] = rnd(-6.7, 6.7); starPos[i * 3 + 1] = rnd(3.4, 8.2); starPos[i * 3 + 2] = BACK_Z + 0.02; }
  const starGeo = new THREE.BufferGeometry(); starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({ color: '#fff7e6', size: 0.085, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false });
  group.add(new THREE.Points(starGeo, starMat));
  const wallClouds = []; // (no painted clouds: the sky is a clean gradient + sun glow / moon / stars)

  // ---- layered hills: far (A), mid (B), near wings (C) ----
  const hillMat = (color, haze) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0 }); hazeMats.push({ m, haze }); return m; };
  const mkHill = (h, material) => { const b = ball(1, '#fff', { ws: 28, hs: 14, material }); b.scale.set(h.rx, h.ry, h.rz); b.position.set(h.x, 0, h.z); group.add(b); return b; };
  const hillsA = [
    { x: -7.5, z: -3.0, rx: 5.5, ry: 3.4, rz: 1.0 }, { x: -2.6, z: -3.0, rx: 4.8, ry: 2.2, rz: 1.0 }, { x: 2.8, z: -3.0, rx: 5.2, ry: 3.3, rz: 1.0 }, { x: 8.0, z: -3.0, rx: 5.0, ry: 2.7, rz: 1.0 },
  ];
  const matA = hillMat('#b9c6e0', 0.3); hillsA.forEach((h) => mkHill(h, matA));
  const hillsB = [
    { x: -5.6, z: -2.5, rx: 3.6, ry: 1.9, rz: 0.9 }, { x: -1.4, z: -2.5, rx: 1.9, ry: 2.5, rz: 0.9 }, { x: 1.2, z: -2.5, rx: 2.6, ry: 1.4, rz: 0.9 },
    { x: 2.55, z: -2.5, rx: 1.8, ry: 2.6, rz: 0.9 }, { x: 6.2, z: -2.5, rx: 3.0, ry: 1.9, rz: 0.9 },
  ];
  const matB = hillMat('#dfe6f3', 0.18); hillsB.forEach((h) => mkHill(h, matB));
  // tiny pines + a village on the far hills (the world beyond the frame)
  const tinyPineMat = [new THREE.MeshStandardMaterial({ color: '#3f7f78', roughness: 1 }), new THREE.MeshStandardMaterial({ color: '#35706b', roughness: 1 })];
  tinyPineMat.forEach((m) => hazeMats.push({ m, haze: 0.18 }));
  for (let i = 0; i < 44; i++) {
    const hs = pick([...hillsA, ...hillsB]); const x = hs.x + rnd(-hs.rx * 0.85, hs.rx * 0.85), z = hs.z + rnd(-0.2, 0.55); const y = hillY(hs, x, z) - 0.05;
    if (y < 0.5) continue;
    const t = cone(0.3 + rnd(0, 0.14), 1.0 + rnd(0, 0.6), '#3f7f78', 10, pick(tinyPineMat)); t.position.set(x, y + 0.3, z); t.castShadow = false; group.add(t);
  }
  const houseCols = ['#e8c9a8', '#d9a7a0', '#b9c6d9', '#eadba6', '#c9b8a0'], roofCols = ['#a4563f', '#6b7a99', '#8a4f3a', '#9a5a4a'];
  const villageGlow = [];
  [[2.1, -2.35, 0.6], [3.5, -2.35, 0.7], [5.0, -2.45, 0.6], [-6.3, -2.4, 0.55], [-4.3, -2.4, 0.5], [0.4, -2.4, 0.5], [6.3, -2.4, 0.5]].forEach(([x, z, s], i) => {
    const hs = [...hillsB, ...hillsA].filter((h) => hillY(h, x, z) > 0.4).sort((a, b) => hillY(b, x, z) - hillY(a, x, z))[0]; if (!hs) return;
    const y = hillY(hs, x, z) - 0.05;
    const hse = new THREE.Group(); hse.position.set(x, y, z); hse.scale.setScalar(s * 1.35); group.add(hse);
    const body = rbox(0.8, 0.55, 0.62, houseCols[i % houseCols.length], { r: 0.06, shadow: false }); body.position.y = 0.27; hse.add(body);
    const roof = cone(0.62, 0.45, roofCols[i % roofCols.length], 4); roof.rotation.y = Math.PI / 4; roof.scale.set(1, 1, 0.8); roof.position.y = 0.76; roof.castShadow = false; hse.add(roof);
    const wm = glowMat('#ffd27a', 0.5); const win = rbox(0.18, 0.2, 0.05, '#ffd27a', { material: wm, r: 0.02 }); win.position.set(0.18, 0.3, 0.33); win.castShadow = false; hse.add(win); villageGlow.push(wm);
  });

  // ================================================================ the frame hardware (mitered ring + recessed lip)
  const OW = OPEN_W + BW * 2, OH = OPEN_H + BW * 2;
  const frame = new THREE.Group(); group.add(frame);
  const rrect = (path, cx, cy, w, h, r) => { const x = cx - w / 2, y = cy - h / 2; path.moveTo(x + r, y); path.lineTo(x + w - r, y); path.quadraticCurveTo(x + w, y, x + w, y + r); path.lineTo(x + w, y + h - r); path.quadraticCurveTo(x + w, y + h, x + w - r, y + h); path.lineTo(x + r, y + h); path.quadraticCurveTo(x, y + h, x, y + h - r); path.lineTo(x, y + r); path.quadraticCurveTo(x, y, x + r, y); return path; };
  const ringGeo = (ow, oh, ror, iw, ih, rir, depth, bev) => {
    const sh = rrect(new THREE.Shape(), 0, OPEN_H / 2, ow, oh, ror); sh.holes.push(rrect(new THREE.Path(), 0, OPEN_H / 2, iw, ih, rir));
    return new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 5, curveSegments: 14 });
  };
  const grainTex = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 220; i++) { g.strokeStyle = `rgba(90,55,30,${0.04 + Math.random() * 0.08})`; g.lineWidth = 1 + Math.random() * 2; const y = Math.random() * 256; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= 256; x += 32) g.lineTo(x, y + (Math.random() - 0.5) * 6); g.stroke(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(0.35, 0.35); return t; })();
  const woodMat = new THREE.MeshStandardMaterial({ color: '#a37b58', roughness: 0.92, metalness: 0, map: grainTex });
  const lipMat = new THREE.MeshStandardMaterial({ color: '#e2d0b4', roughness: 0.95, metalness: 0 });
  const mainRing = new THREE.Mesh(ringGeo(OW - 0.2, OH - 0.2, 0.55, OPEN_W + 0.7, OPEN_H + 0.7, 0.16, FD - 0.2, 0.1), woodMat); mainRing.position.z = FRONT_Z + 0.1; mainRing.receiveShadow = true; frame.add(mainRing);
  const lipRing = new THREE.Mesh(ringGeo(OPEN_W + 0.9, OPEN_H + 0.9, 0.2, OPEN_W - 0.02, OPEN_H - 0.02, 0.1, FD * 0.42, 0.05), lipMat); lipRing.position.z = FRONT_Z; frame.add(lipRing);
  // brass hanging hardware on the top rail
  for (const sx of [-1, 1]) { const screw = cyl(0.09, 0.09, 0.05, '#c3a45e', 14); screw.rotation.x = Math.PI / 2; screw.position.set(sx * (OPEN_W / 2 + BW * 0.55), OPEN_H + BW * 0.55 + 0.06, FRONT_Z + FD + 0.02); screw.castShadow = false; frame.add(screw); }
  // the wall: a big plane with a window cut out so the box is visible through it
  const shape = new THREE.Shape(); shape.moveTo(-40, -22); shape.lineTo(40, -22); shape.lineTo(40, 32); shape.lineTo(-40, 32); shape.closePath();
  const hole = new THREE.Path(); hole.moveTo(-OPEN_W / 2, 0); hole.lineTo(-OPEN_W / 2, OPEN_H); hole.lineTo(OPEN_W / 2, OPEN_H); hole.lineTo(OPEN_W / 2, 0); hole.closePath(); shape.holes.push(hole);
  const wallMat = new THREE.MeshStandardMaterial({ color: '#e9e1d3', roughness: 1 });
  const wall = new THREE.Mesh(new THREE.ShapeGeometry(shape), wallMat); wall.position.z = FRONT_Z; wall.receiveShadow = true; group.add(wall);
  // soft contact shadow of the frame on the wall (baked; a real shadow map would shade the scene inside the box)
  const fs = new THREE.Mesh(new THREE.PlaneGeometry(OW + 3.4, OH + 3.4), new THREE.MeshBasicMaterial({ map: frameShadowTexture(), transparent: true, opacity: 0.42, depthWrite: false, fog: false }));
  fs.position.set(0.7, OPEN_H / 2 - 0.8, FRONT_Z + 0.02); fs.material.opacity = 0.6; group.add(fs);
  // wall light falloff: bright round the frame, darker toward the corners (same hole-cut shape as the wall)
  const vig = document.createElement('canvas'); vig.width = vig.height = 128; { const g = vig.getContext('2d'); const gr = g.createRadialGradient(64, 64, 6, 64, 64, 64); gr.addColorStop(0, 'rgba(255,240,215,0.28)'); gr.addColorStop(0.55, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(40,24,16,0.5)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
  const vigTex = new THREE.CanvasTexture(vig); vigTex.colorSpace = THREE.SRGBColorSpace; vigTex.wrapS = vigTex.wrapT = THREE.ClampToEdgeWrapping; vigTex.repeat.set(1 / 28, 1 / 20); vigTex.offset.set(0.5, 0.5 - (OPEN_H / 2) / 20);
  const wallLight = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ map: vigTex, transparent: true, depthWrite: false, fog: false })); wallLight.position.z = FRONT_Z + 0.015; group.add(wallLight);

  // ================================================================ placement constants
  const CX = -4.4, CZ = -0.8, CS = 1.6;                 // cabin
  const TX = 5.0, TZ = -0.4, TS = 1.5;                  // christmas tree
  const FX = 0.7, FZ = 1.6;                             // fire pit
  const PX = -2.8, PZ = 3.7;                            // pond centre
  const SMX = 4.6, SMZ = 3.1;                           // snowman

  // ================================================================ frozen pond (ellipse)
  const iceMat = new THREE.MeshStandardMaterial({ color: '#4fc0ea', roughness: 0.22, metalness: 0.05, emissive: '#1b86b8', emissiveIntensity: 0.38 });
  const ice = cyl(1, 1, 0.08, '#5fc4e6', 64, iceMat); ice.scale.set(2.65, 1, 1.3); ice.position.set(PX, 0.02, PZ); ice.castShadow = false; group.add(ice);
  for (let i = 0; i < 30; i++) { const a = (i / 30) * Math.PI * 2; const m = ball(rnd(0.22, 0.36), SNOW_BRIGHT, { ws: 12, hs: 8 }); m.scale.y = 0.62; m.position.set(PX + Math.cos(a) * 2.73, 0.04, PZ + Math.sin(a) * 1.37); group.add(m); }
  [[-0.5, 0.2, 1.1, 0.5], [0.8, -0.35, 0.8, -0.35], [-1.2, -0.5, 0.6, 0.15]].forEach(([dx, dz, len, ry]) => { const c = rbox(len, 0.01, 0.025, '#eaf8ff', { r: 0.005, shadow: false }); c.position.set(PX + dx, 0.06, PZ + dz); c.rotation.y = ry; group.add(c); });

  // ================================================================ cabin (left wing)
  const cabin = new THREE.Group(); cabin.position.set(CX, 0, CZ); cabin.scale.setScalar(CS); group.add(cabin);
  const WH = 1.9;
  const walls = rbox(2.4, WH, 2.2, '#c08550', { r: 0.1 }); walls.position.y = WH / 2; cabin.add(walls);
  for (let i = 0; i < 5; i++) { const lg = cyl(0.08, 0.08, 2.46, i % 2 ? '#9a6238' : '#aa7143', 12); lg.rotation.z = Math.PI / 2; lg.position.set(0, 0.2 + i * 0.4, 1.1); cabin.add(lg); }
  const tri = new THREE.Shape(); tri.moveTo(-1.5, 0); tri.lineTo(1.5, 0); tri.lineTo(0, 1.2); tri.closePath();
  const prismGeo = new THREE.ExtrudeGeometry(tri, { depth: 2.7, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 3 }); prismGeo.translate(0, 0, -1.35);
  const prism = new THREE.Mesh(prismGeo, mat('#a2573e')); prism.position.y = WH; prism.castShadow = prism.receiveShadow = true; cabin.add(prism);
  const slope = Math.atan2(1.2, 1.5), slen = Math.hypot(1.5, 1.2);
  for (const sgn of [1, -1]) { const sn = rbox(slen + 0.1, 0.24, 2.9, SNOW_BRIGHT, { r: 0.1 }); sn.rotation.z = -sgn * slope; sn.position.set(sgn * 0.75, WH + 0.6 + 0.06, 0); cabin.add(sn); }
  const chim = rbox(0.42, 1.0, 0.42, '#9a8f88', { r: 0.06 }); chim.position.set(0.9, WH + 0.8, -0.5); cabin.add(chim);
  const chimTop = rbox(0.5, 0.12, 0.5, SNOW_BRIGHT, { r: 0.05 }); chimTop.position.set(0.9, WH + 1.34, -0.5); cabin.add(chimTop);
  const door = rbox(0.78, 1.35, 0.08, '#8a3f2b', { r: 0.04 }); door.position.set(0, 0.68, 1.12); cabin.add(door);
  const knob = ball(0.04, '#d9b25e', { ws: 8, hs: 6 }); knob.position.set(0.26, 0.66, 1.18); cabin.add(knob);
  const wreath = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.055, 8, 22), mat('#3f8f66')); wreath.position.set(0, 1.12, 1.18); wreath.castShadow = true; cabin.add(wreath);
  const wbow = ball(0.055, '#d9453f', { ws: 8, hs: 6 }); wbow.position.set(0, 0.95, 1.21); cabin.add(wbow);
  const step = rbox(0.95, 0.1, 0.5, '#cdbfa5', { r: 0.04 }); step.position.set(0, 0.05, 1.42); cabin.add(step);
  const doormat = rbox(0.72, 0.025, 0.42, '#b5483f', { r: 0.01 }); doormat.position.set(0, 0.012, 1.8); cabin.add(doormat);
  const wA = windowGlow(0.52, 0.52); wA.group.position.set(-0.88, 1.05, 1.12); cabin.add(wA.group);
  const wB = windowGlow(0.52, 0.52); wB.group.position.set(0.88, 1.05, 1.12); cabin.add(wB.group);
  const wC = windowGlow(0.34, 0.34); wC.group.position.set(0, WH + 0.36, 1.38); cabin.add(wC.group);
  glows.push(wA.mat, wB.mat, wC.mat); halos.push(wA.halo, wB.halo, wC.halo);
  const lantern = ball(0.09, '#ffb347', { material: glowMat('#ffb347', 0.4) }); lantern.position.set(0.7, 1.2, 1.2); lantern.castShadow = false; cabin.add(lantern); glows.push(lantern.material);
  const lh = glowSprite('#ffb347', 1.2); lh.position.copy(lantern.position); cabin.add(lh); halos.push(lh);
  // string lights tracing the roof edge
  for (const sgn of [1, -1]) for (let i = 0; i < 9; i++) {
    const u = (i + 0.5) / 9; const m = glowMat(pick(['#ff6b6b', '#ffd166', '#6bd6ff', '#9be28a']), 0.5);
    const b = ball(0.05, '#ffffff', { material: m, ws: 8, hs: 6 }); b.castShadow = false;
    b.position.set(sgn * (1.5 * (1 - u)), WH + 1.2 * u + 0.07, 1.42); cabin.add(b); twinkle.push({ m, ph: i * 1.7 + (sgn > 0 ? 0 : 3) });
  }
  // firewood stack against the left wall (end-grain circles face the viewer)
  const wood1 = '#8a5a36', wood2 = '#a2703f';
  [[0, 3], [1, 2], [2, 1]].forEach(([row, n]) => { for (let k = 0; k < n; k++) { const lg = cyl(0.1, 0.1, 0.55, (row + k) % 2 ? wood1 : wood2, 12); lg.rotation.x = Math.PI / 2; lg.position.set(-1.5 - 0.1, 0.1 + row * 0.18, 0.45 + k * 0.21 + row * 0.1); cabin.add(lg); const end = cyl(0.085, 0.085, 0.01, '#e0bd8a', 12); end.rotation.x = Math.PI / 2; end.position.set(lg.position.x, lg.position.y, lg.position.z + 0.28); end.castShadow = false; cabin.add(end); } });
  obstacles.push({ type: 'rect', x0: CX - 1.3 * CS, x1: CX + 1.3 * CS, z0: CZ - 1.4 * CS, z1: CZ + 1.15 * CS });
  const home = { x: CX, z: CZ + 1.15 * CS + 1.0, yaw: 0, shared: true };
  const smokeAt = { x: CX + 0.9 * CS, y: (WH + 1.45) * CS, z: CZ - 0.5 * CS };

  // ================================================================ christmas tree (right wing)
  const tree = new THREE.Group(); tree.position.set(TX, 0, TZ); tree.scale.setScalar(TS); group.add(tree);
  const trunk = cyl(0.17, 0.2, 0.5, '#7a5233', 12); trunk.position.y = 0.25; tree.add(trunk);
  const treeSway = pivot(0, 0.4, 0); tree.add(treeSway);
  ['#2f7d5a', '#37906a', '#3f9f75', '#46ad80'].forEach((c, i) => {
    const r = 1.15 - i * 0.22, h = 1.0;
    const t = cone(r, h, c, 24); t.position.y = i * 0.62 + h / 2; treeSway.add(t);
    const s = cone(r * 0.78, h * 0.4, SNOW_BRIGHT, 24); s.position.y = i * 0.62 + h * 0.8; treeSway.add(s);
  });
  const star = cone(0.2, 0.34, '#ffd166', 5, glowMat('#ffd166', 0.5)); star.position.y = 3.05; star.castShadow = false; treeSway.add(star); glows.push(star.material);
  const starHalo = glowSprite('#ffd166', 1.4); starHalo.position.y = 3.1; treeSway.add(starHalo); halos.push(starHalo);
  const treeGlow = glowSprite('#ffe9b0', 3.6); treeGlow.position.y = 1.7; treeSway.add(treeGlow); halos.push(treeGlow);
  for (let i = 0; i < 18; i++) { const tier = i % 4, a = i * 2.4, r = (1.15 - tier * 0.22) * 0.62 * (1 - (i % 3) * 0.05), y = tier * 0.62 + 0.35 + (i % 3) * 0.12; const o = ball(0.075, pick(['#d9453f', '#ffd166', '#4aa3df', '#e86ea8', '#fffaf0']), { ws: 10, hs: 8 }); o.position.set(Math.cos(a) * r, y, Math.sin(a) * r); treeSway.add(o); }
  for (let i = 0; i < 22; i++) { const m = glowMat(pick(['#ff6b6b', '#ffd166', '#6bd6ff', '#9be28a', '#ffffff']), 0.5); const tier = i % 4, a = i * 1.37, r = (1.15 - tier * 0.22) * 0.82, y = tier * 0.62 + 0.28 + (i % 5) * 0.08; const b = ball(0.042, '#ffffff', { material: m, ws: 8, hs: 6 }); b.castShadow = false; b.position.set(Math.cos(a) * r, y, Math.sin(a) * r); treeSway.add(b); twinkle.push({ m, ph: i * 0.9 }); }
  obstacles.push({ type: 'circle', x: TX, z: TZ, r: 1.0 });
  for (const [dx, dz, c, rb, s] of [[-1.4, 1.5, '#d9453f', '#fff6df', 1.2], [-0.6, 2.0, '#4aa3df', '#f6e7a8', 0.95], [0.7, 1.9, '#f2b632', '#d9453f', 1.05], [-1.9, 0.6, '#7bc4a4', '#fff6df', 0.9], [1.3, 1.1, '#b06fd0', '#ffe08a', 0.85]]) {
    const p = makePresent(c, rb, s * 1.25); p.position.set(TX + dx, 0, TZ + dz); p.rotation.y = rnd(-0.6, 0.6); group.add(p); obstacles.push({ type: 'circle', x: TX + dx, z: TZ + dz, r: 0.22 * s });
  }

  // ================================================================ pines (dark bases so the snow caps pop)
  const pines = [];
  for (const [x, z, h] of [[-6.5, -2.9, 5.4], [6.4, -2.0, 5.0], [6.5, 3.4, 2.9], [-6.5, 4.0, 2.6], [0.4, -2.55, 2.9], [1.0, -2.7, 3.4], [4.8, -2.8, 4.4], [-2.8, -2.7, 3.2]]) {
    const p = makePine(h, { snow: true, color: '#2f7a58', topColor: '#3a8a66' }); p.group.position.set(x, 0, z); p.group.rotation.y = rnd(0, 6); group.add(p.group); updaters.push(p.update); pines.push(p);
    obstacles.push({ type: 'circle', x, z, r: 0.42 });
  }

  // ================================================================ fire pit, lamps, snowman, sled
  const fire = makeFire(); fire.group.position.set(FX, 0, FZ); fire.group.scale.setScalar(1.55); group.add(fire.group); updaters.push(fire.update);
  obstacles.push({ type: 'circle', x: FX, z: FZ, r: 0.65 });
  const seats = [];
  [40, 130, 220, 310].forEach((a) => { const p = ring(FX, FZ, 1.4, a), lg = makeLogSeat(0.95); lg.position.set(p.x, 0, p.z); lg.rotation.y = -(a * DEG) - Math.PI / 2; group.add(lg); const sp = ring(FX, FZ, 1.32, a); seats.push({ x: sp.x, z: sp.z, y: 0.2, yaw: faceYaw(sp, { x: FX, z: FZ }) }); });
  const stands = [20, 110, 200, 290].map((a) => { const p = ring(FX, FZ, 2.1, a); return { x: p.x, z: p.z, yaw: faceYaw(p, { x: FX, z: FZ }) }; });

  const snowman = makeSnowman(); snowman.group.position.set(SMX, 0, SMZ); snowman.group.rotation.y = -0.45; snowman.group.scale.setScalar(1.6); group.add(snowman.group); updaters.push(snowman.update);
  obstacles.push({ type: 'circle', x: SMX, z: SMZ, r: 0.85 });
  for (const [lx, lz] of [[-6.3, 3.0], [6.3, 2.2]]) { const lamp = makeLamp('#ffd27a'); lamp.group.position.set(lx, 0, lz); group.add(lamp.group); updaters.push(lamp.update); obstacles.push({ type: 'circle', x: lx, z: lz, r: 0.2 }); }
  const sled = new THREE.Group(); sled.position.set(-1.0, 0.05, 0.1); sled.rotation.y = 0.6; sled.scale.setScalar(1.3); group.add(sled);
  const sb = rbox(0.9, 0.07, 0.42, '#c8553d', { r: 0.03 }); sb.position.y = 0.16; sled.add(sb);
  for (const s of [-1, 1]) { const r = rbox(1.08, 0.04, 0.04, '#6f6a73', { r: 0.015 }); r.position.set(0.04, 0.07, s * 0.17); sled.add(r); const post = rbox(0.04, 0.1, 0.04, '#6f6a73', { r: 0.01 }); post.position.set(-0.25, 0.11, s * 0.17); sled.add(post); const post2 = post.clone(); post2.position.x = 0.25; sled.add(post2); }
  const rope = rbox(0.5, 0.02, 0.02, '#e8dcc2', { r: 0.008 }); rope.position.set(0.7, 0.14, 0); rope.rotation.z = 0.2; sled.add(rope);
  // crates + a snow shovel + a tiny stacked snowman by the cabin: storytelling props
  for (const [bx, bz, bs, br] of [[-2.1, 1.3, 0.6, 0.3], [-1.5, 1.45, 0.45, -0.2]]) { const crate = rbox(bs, bs, bs, '#b88a5a', { r: 0.05 }); crate.position.set(bx, bs / 2, bz); crate.rotation.y = br; group.add(crate); const strap = rbox(bs + 0.02, 0.05, bs + 0.02, '#8a6238', { r: 0.01 }); strap.position.set(bx, bs / 2, bz); strap.rotation.y = br; group.add(strap); obstacles.push({ type: 'circle', x: bx, z: bz, r: bs * 0.6 }); }
  const shov = new THREE.Group(); shov.position.set(-2.55, 0, 0.7); shov.rotation.set(0.35, 0.4, 0.1); group.add(shov);
  const shaft = cyl(0.03, 0.03, 1.1, '#8b5e3c', 8); shaft.position.y = 0.55; shov.add(shaft); const blade = rbox(0.28, 0.3, 0.04, '#c0463a', { r: 0.03 }); blade.position.y = 1.15; shov.add(blade);
  const mini = new THREE.Group(); mini.position.set(-6.3, 0, 1.9); group.add(mini);
  [[0.17, 0.17], [0.12, 0.42], [0.085, 0.6]].forEach(([r, y]) => { const b = ball(r, SNOW_BRIGHT, { ws: 14, hs: 10 }); b.position.y = y; mini.add(b); });
  const mnose = cone(0.018, 0.09, '#f08a2c', 8); mnose.position.set(0, 0.61, 0.09); mnose.rotation.x = Math.PI / 2; mini.add(mnose); mini.scale.setScalar(1.6);

  // ================================================================ drifts + foreground framing
  const drift = (x, z, rx, ry, rz, c = SNOW_BRIGHT) => { const d = ball(1, c, { ws: 24, hs: 12 }); d.scale.set(rx, ry, rz); d.position.set(x, -0.05, z); group.add(d); return d; };
  [[-6.5, 5.9, 1.8, 0.42, 0.9], [6.5, 6.0, 1.9, 0.45, 0.9], [-6.0, 1.0, 1.1, 0.26, 0.9], [-0.4, 4.7, 1.6, 0.22, 0.9], [6.0, 1.6, 1.0, 0.28, 0.9], [0.6, -1.3, 2.0, 0.3, 0.9]].forEach((a) => drift(a[0], a[1], a[2], a[3], a[4], '#e4edf8'));
  for (const [x, z, s] of [[-5.9, 4.8, 0.8], [5.9, 4.9, 0.9]]) { const p = makePine(2.2 * s, { snow: true, color: '#2f7a58', topColor: '#3a8a66' }); p.group.position.set(x, 0.5, z); group.add(p.group); updaters.push(p.update); }

  // soft clay garland draped in the top corners (cropped by the frame) with fairy lights and a bow
  const makeBough = (side) => {
    const g = new THREE.Group(), greens = ['#58ad82', '#62b98d', '#4a9e75', '#6cc496'];
    for (let i = 0; i < 12; i++) {
      const u = i / 11, px = side * (0.1 - u * 4.1), sag = Math.sin(Math.min(1, u * 1.1) * Math.PI * 0.55) * 0.75;
      const blob = ball(1, pick(greens), { ws: 16, hs: 12 }); blob.scale.set(0.5 + rnd(0, 0.22), 0.4 + rnd(0, 0.16), 0.5); blob.position.set(px, -0.35 - sag + rnd(-0.12, 0.12), rnd(-0.12, 0.12)); blob.rotation.z = rnd(-0.5, 0.5); g.add(blob);
      if (i % 3 === 1) { const cap = ball(0.34, SNOW_BRIGHT, { ws: 12, hs: 8 }); cap.scale.set(1.0, 0.36, 0.7); cap.position.set(px + rnd(-0.1, 0.1), -0.05 - sag, 0.1); g.add(cap); }
      if (i % 2 === 0) { const m = glowMat(pick(['#ffd166', '#ff9a6b', '#fff0b0', '#ff7b8a']), 0.6); const b2 = ball(0.09, '#fff', { material: m, ws: 8, hs: 6 }); b2.castShadow = false; b2.position.set(px + rnd(-0.12, 0.12), -0.85 - sag + rnd(-0.1, 0.1), 0.5); g.add(b2); twinkle.push({ m, ph: i * 1.1 + side }); if (i % 4 === 0) { const h = glowSprite('#ffd166', 1.0); h.position.copy(b2.position); g.add(h); halos.push(h); } }
    }
    const bowAt = side * -3.7; const bw = ball(0.2, '#d9453f', { ws: 12, hs: 8 }); bw.position.set(bowAt, -1.15, 0.5); g.add(bw);
    for (const sy of [-1, 1]) { const rib = rbox(0.14, 0.62, 0.05, '#d9453f', { r: 0.02 }); rib.position.set(bowAt + sy * 0.12, -1.5, 0.5); rib.rotation.z = sy * 0.25; g.add(rib); }
    const cone1 = ball(0.16, '#8a5a36', { ws: 10, hs: 8 }); cone1.scale.set(0.8, 1.3, 0.8); cone1.position.set(side * -2.0, -1.2, 0.4); g.add(cone1);
    g.position.set(side * (OPEN_W / 2 - 0.1), OPEN_H - 0.05, FRONT_Z - 1.0); return g;
  };
  group.add(makeBough(-1)); group.add(makeBough(1));
  // icicles hanging from the top lip (chunky, clay-style)
  for (let i = 0; i < 9; i++) { const x = -OPEN_W / 2 + 1.4 + i * (OPEN_W - 2.8) / 8 + rnd(-0.25, 0.25), len = 0.28 + rnd(0, 0.42); const ic = cone(0.1, len, '#d8f0fb', 8, new THREE.MeshStandardMaterial({ color: '#d8f0fb', roughness: 0.4 })); ic.rotation.x = Math.PI; ic.position.set(x, OPEN_H - len / 2 - 0.02, FRONT_Z - 0.2); ic.castShadow = false; group.add(ic); }

  // soft contact shadows (cheap ambient occlusion) so heavy props sit in the snow instead of hovering
  const aoTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d'); const gr = g.createRadialGradient(48, 48, 4, 48, 48, 46); gr.addColorStop(0, 'rgba(40,50,90,0.6)'); gr.addColorStop(1, 'rgba(40,50,90,0)'); g.fillStyle = gr; g.fillRect(0, 0, 96, 96); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const ao = (x, z, w, d, o = 0.55) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, opacity: o, depthWrite: false, fog: false })); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.025, z); m.renderOrder = 1; group.add(m); };
  ao(CX, CZ + 0.1, 6.8, 5.6, 0.7); ao(TX, TZ + 0.2, 4.6, 4.0, 0.65); ao(SMX, SMZ, 2.4, 2.0); ao(FX, FZ, 3.6, 3.6, 0.45); ao(PX, PZ, 6.4, 3.4, 0.25);
  for (const p of pines) ao(p.group.position.x, p.group.position.z, 2.6, 2.2, 0.55);
  // layered hills get a soft dark base where they meet the floor
  ao(0, BACK_Z + 0.9, OPEN_W, 2.6, 0.35);

  // ================================================================ smoke + sky animation
  let smokeT = 0;
  updaters.push((dt, env) => {
    smokeT -= dt;
    if (smokeT <= 0) { smokeT = 0.55; world.fx.puff(smokeAt.x, smokeAt.y, smokeAt.z, { color: '#f4f6fa', size: 0.3, grow: 2.4, life: 4.2, vx: 0.15 + env.wind * 0.9, vy: 0.5, vz: 0, opacity: 0.4 }); }
  });
  const skyTop = new THREE.Color('#bcd6ea'), skyBot = new THREE.Color('#f7ead9');
  updaters.push((dt, env) => {
    if (world.skyTop) { skyTop.copy(world.skyTop); skyBot.copy(world.skyBot); }
    paintSky(sky, skyTop, skyBot);
    const n = env.night, d = 1 - n;
    moonMat.opacity = smoothstep(0.55, 0.9, n); moonHalo.material.opacity = moonMat.opacity * 0.85;
    sunGlow.material.opacity = Math.sin(Math.PI * clamp(d, 0, 1)) * 0.75 * (1 - env.overcast * 0.7);
    starMat.opacity = smoothstep(0.55, 0.95, n) * (0.7 + 0.3 * Math.sin(env.t * 1.3)) * (1 - env.overcast);
    for (const c of wallClouds) { c.g.position.x += c.v * dt; if (c.g.position.x > 9.2) c.g.position.x = -9.2; c.mat.color.set('#fffdf8').lerp(_dusk, Math.sin(Math.PI * clamp(1 - n, 0, 1)) * 0.5).lerp(_nightCloud, n * 0.85).lerp(_dayGrey, env.overcast * 0.6); }
    // atmospheric perspective: far layers take on the sky-bottom colour (stronger by day, fades at night where lights rule)
    for (const h of hazeMats) { h.m.emissive.copy(skyBot).multiplyScalar(h.haze * 0.35 * (0.3 + 0.7 * d)); }
    wallMat.color.set('#e9e1d3').lerp(_wallNight, n * 0.78); // the room dims at night too
  });
  const _dusk = new THREE.Color('#ffd0b8'), _nightCloud = new THREE.Color('#41508a'), _dayGrey = new THREE.Color('#9aa5b3'), _wallNight = new THREE.Color('#2b2a3a');

  // ================================================================ tasks (same behaviours as the iso winter world)
  const spots = {
    home: [home], fireSeat: seats, fireStand: stands,
    tree: [{ x: TX - 1.6, z: TZ + 2.7, yaw: faceYaw({ x: TX - 1.6, z: TZ + 2.7 }, { x: TX, z: TZ }) }, { x: TX + 0.6, z: TZ + 2.8, yaw: faceYaw({ x: TX + 0.6, z: TZ + 2.8 }, { x: TX, z: TZ }) }],
    snowman: [{ x: SMX - 1.3, z: SMZ + 0.5, yaw: faceYaw({ x: SMX - 1.3, z: SMZ + 0.5 }, { x: SMX, z: SMZ }) }, { x: SMX + 0.3, z: SMZ + 1.3, yaw: faceYaw({ x: SMX + 0.3, z: SMZ + 1.3 }, { x: SMX, z: SMZ }) }],
  };
  const gates = [
    { id: 'path', approach: { x: 2.55, z: 0.8 }, edge: { x: 2.55, z: -2.3 }, far: { x: 2.55, z: -3.0 } },
    { id: 'woods', approach: { x: -1.4, z: 0.3 }, edge: { x: -1.4, z: -2.3 }, far: { x: -1.4, z: -3.0 } },
  ];
  const walkways = [{ axis: 'z', x0: 2.0, x1: 3.1, z0: -3.6, z1: -1.2 }, { axis: 'z', x0: -2.0, x1: -0.8, z0: -3.6, z1: -1.2 }];

  const mug = () => { const g = new THREE.Group(); const c = cyl(0.055, 0.05, 0.1, '#fffaf0', 12); const t = cyl(0.045, 0.045, 0.01, '#6b3a2a', 12); t.position.y = 0.051; g.add(c, t); g.position.set(0, -0.02, 0.07); return g; };
  const giftBox = () => { const g = makePresent('#d9453f', '#fff6df', 0.75); g.position.set(0, -0.03, 0.2); return g; };
  let snowmanDoneT = 90; const angelPatches = [];
  const snowball = makePairTask({
    id: 'snowball', dur: [12, 20], gap: 2.6,
    weight: (c) => (c.daylight > 0.45 && c.pI < 0.8 ? (c.kid ? 3.2 : 1.6) : 0),
    partnerPick: (ch, w, br) => (br.forceTarget && !br.forceTarget.hidden && !br.forceTarget.dragged ? br.forceTarget : findPartner(w, ch)),
    enter(ch, w, br) { if (br.st.role !== 'partner') { br.st.phase = 0; br.st.t2 = 0; } },
    perform(dt, ch, other, w, br, leader) {
      const foe = leader ? other : ch;
      if (!leader) { ch.lookAtYaw(faceYaw(ch.root.position, other.root.position)); ch.pose = other.brain.st.phase === 0 && other.brain.task?.id === 'snowball' ? 'shrug' : 'idle'; return; }
      const st = br.st; st.t2 += dt; ch.lookAtYaw(faceYaw(ch.root.position, other.root.position));
      if (st.phase === 0) { ch.pose = 'crouch'; if (st.t2 > 2.1) { st.phase = 1; st.t2 = 0; ch.holdItem(makeBall('snow'), 'front'); } }
      else if (st.phase === 1) {
        ch.pose = 'throw'; ch.pt = Math.min(1, st.t2 / 0.7);
        if (st.t2 >= 0.72) {
          st.phase = 2; st.t2 = 0; ch.pt = 0; ch.holdItem(null);
          const from = ch.j.handA.getWorldPosition(new THREE.Vector3()); const to = foe.root.position.clone(); to.y = 0.7 + rnd(0, 0.35); to.x += rnd(-0.5, 0.5); to.z += rnd(-0.5, 0.5);
          const d2 = from.distanceTo(to);
          w.launch(makeBall('snow'), from, to, clamp(d2 / 9, 0.45, 1.3), { arc: 0.5 + d2 * 0.05, onLand: () => { w.fx.puff(to.x, 0.3, to.z, { color: '#ffffff', size: 0.34, grow: 2.1, life: 0.9, vy: 0.5, opacity: 0.85, gravity: 2.5 }); if (Math.hypot(to.x - foe.x, to.z - foe.z) < 1.1) { foe.brain.reactTo('splat'); ch.say('star', 1.6); foe.brain.revenge = { who: ch, until: w.t + 45 }; } } });
        }
      } else { ch.pose = 'idle'; if (st.t2 > rnd(2, 4.5)) { st.phase = 0; st.t2 = 0; } }
    },
  });
  const tasks = [
    ...commonTasks(),
    { id: 'warm', spot: 'fireStand', pose: 'warm', dur: [9, 18], weight: (c) => 2.8 + c.nightness * 2 + (c.ch.nightOwl ? 12 : 0) },
    { id: 'cocoa', spot: 'fireSeat', pose: 'cocoa', dur: [12, 24], item: mug, hand: 'A', weight: (c) => 2.4 + c.nightness * 2 + (c.ch.nightOwl ? 12 : 0) },
    { id: 'snowman', spot: 'snowman', pose: 'crouch', dur: [14, 24], outdoor: true,
      weight: (c) => (c.daylight > 0.4 && snowman.progress < 1 && c.pI < 0.85 ? (c.kid ? 4.5 : 1.6) : 0),
      enter(ch, w, br) { br.st = {}; },
      update(dt, ch, w, br) { snowman.set(snowman.progress + dt * 0.06); if (snowman.progress >= 1 && !br.st.done) { br.st.done = true; snowmanDoneT = rnd(70, 110); ch.pose = 'cheer'; ch.say('star', 2); br.timer = Math.min(br.timer, 2.2); } } },
    { id: 'decorate', spot: 'tree', pose: 'decorate', dur: [8, 15], weight: (c) => (c.daylight > 0.3 ? 2.2 : 0) },
    { id: 'skate', pose: 'skate', travelPose: 'skate', speed: 1.7, dur: [0.6, 1.4], outdoor: true,
      weight: (c) => (c.daylight > 0.3 && c.pI < 0.8 ? (c.kid ? 4 : 2.2) : 0),
      waypoints: () => { const pts = []; for (let i = 0; i < 3; i++) { const a = rnd(0, 6.28), r = rnd(0.2, 0.8); pts.push({ x: PX + Math.cos(a) * r * 2.0, z: PZ + Math.sin(a) * r * 0.9 }); } return pts; } },
    { id: 'carry', pose: 'bow', travelPose: 'carry', dur: [2, 3], item: giftBox, hand: 'A',
      weight: (c) => (c.daylight > 0.3 && c.pI < 0.7 ? 1.8 : 0),
      waypoints: (c, w, ch) => { const s = w.claim('tree', ch); return s ? [{ x: home.x, z: home.z + 0.2 }, s] : null; } },
    { id: 'dance', pose: 'dance', dur: [4, 8], outdoor: true,
      weight: (c) => (c.kid ? 2.2 : 0.5) + (c.audience === 'kid' ? 2 : 0),
      waypoints: (c, w) => { const p = freeRingPoint(w, FX, FZ, 2.4, 3.4); return p ? [p] : null; } },
    snowball.leader,
    { id: 'snowAngel', pose: 'angel', dur: [6, 10], micro: false, outdoor: true,
      weight: (c) => (c.daylight > 0.35 && c.pI < 0.85 ? (c.kid ? 1.8 : 0.9) : 0),
      waypoints: (c, w) => { const p = w.randomPoint(); return p ? [p] : null; },
      enter(ch) { const patch = ball(1, '#f6fafd', { ws: 18, hs: 10 }); patch.material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.5 }); patch.scale.set(0.75, 0.06, 1.05); patch.position.set(ch.x, 0.02, ch.z); patch.castShadow = false; group.add(patch); angelPatches.push({ mesh: patch, life: 30 }); },
      exit(ch) { ch.say('heart', 1.4); } },
  ];

  return {
    id: 'winterbox', name: 'Snow box', group, obstacles, spots, gates, walkways, arriveTask,
    micros: [
      ...commonMicros(),
      { id: 'shiver', dur: [1.8, 2.6], pose: 'shiver', moving: true, weight: (c) => 0.9 + c.nightness * 1.6 },
      { id: 'blowHands', dur: [1.6, 2.4], pose: 'blowHands', moving: false, weight: (c) => 0.7 + c.nightness * 1.8 },
      { id: 'sneeze', dur: [1.1, 1.5], pose: 'sneeze', moving: true, weight: () => 0.5 },
      { id: 'brushSnow', dur: [1.6, 2.2], pose: 'scratch', moving: true, weight: (c) => (c.pI > 0.3 ? 1.6 : 0.5),
        enter(ch, w) { for (let i = 0; i < 3; i++) w.fx.puff(ch.x + rnd(-0.2, 0.2), 1.3 + rnd(0, 0.3), ch.z + rnd(-0.2, 0.2), { color: '#ffffff', size: 0.1, grow: 0.6, life: 1.3, vy: -0.5, vx: rnd(-0.2, 0.2), opacity: 0.9, gravity: 1.6 }); } },
    ],
    bounds: { minX: -6.3, maxX: 6.3, minZ: -2.0, maxZ: 5.0 },
    precipMap: { rain: 'snow', snow: 'snow' },
    sky: { day: ['#8cc4e8', '#ffe2c0'], dusk: ['#c68ca6', '#ffc59a'], night: ['#0b1030', '#26386c'] },
    lightMul: { hemi: 0.72, sun: 1.2, env: 0.45, ground: '#d9b89a' },
    props: { fire, snowman, pines }, tasks,
    groundY() { return 0; },
    cloudColor: '#fffdf8',
    outfits: {
      Mara: { top: '#d9453f', coat: '#b93a35', bottom: '#3a4a6b', shoe: '#5a3a2a', scarf: '#fff4d6', hat: { type: 'beanie', color: '#f2c14e', cuff: '#fff6e0' } },
      Kai:  { top: '#2f6f8f', coat: '#285d79', bottom: '#2d3142', shoe: '#4b3a2e', scarf: '#e8736a', hat: { type: 'beanie', color: '#4b5d73', cuff: '#e8e2d4' } },
      Nana: { top: '#8a5fb5', coat: '#76509d', bottom: '#3a3a4a', shoe: '#4b3a2e', scarf: '#ffe08a', hat: { type: 'santa', color: '#d9453f' } },
      Pip:  { top: '#f2a03d', coat: '#d98a2e', bottom: '#3b6ea5', shoe: '#c8553d', scarf: '#7bc4a4', hat: { type: 'beanie', color: '#e8736a', cuff: '#fff6e0' } },
      Juno: { top: '#4fb3a9', coat: '#3f9d93', bottom: '#3a4a6b', shoe: '#c8553d', scarf: '#f2c14e', hat: { type: 'beanie', color: '#9b6be0', cuff: '#fff6e0' } },
    },
    // ---- shadow-box camera + environment hooks read by World ----
    view: { pos: [0, 8.2, 29.0], target: [0, 3.9, FRONT_Z], frameW: OW + 1.7, frameH: OH + 1.7, parallax: [1.5, 0.8] },
    charScale: 1.38, toneMapping: 'neutral',
    fxVolume: { x0: -OPEN_W / 2 + 0.2, x1: OPEN_W / 2 - 0.2, z0: BACK_Z + 0.6, z1: FRONT_Z - 0.4, top: OPEN_H + 0.4 },
    noClouds: true, wallBg: '#e9e1d3',
    sunPos: () => [-7, 17, 14], sunTarget: [0, 1.5, 1], shadowExtent: 14,
    fogRange: { n0: 40, f0: 140, n1: 18, f1: 52 },
    update(dt, env) {
      for (const u of updaters) u(dt, env);
      const n = env.night;
      for (const m of glows) m.emissiveIntensity = 0.45 + n * 2.6;
      for (const m of villageGlow) m.emissiveIntensity = 0.5 + n * 2.0;
      for (const h of halos) h.material.opacity = n * 0.8;
      for (const tw of twinkle) tw.m.emissiveIntensity = 0.55 + (0.5 + 0.5 * Math.sin(env.t * 2.6 + tw.ph)) * (0.7 + n * 3.2);
      for (let i = angelPatches.length - 1; i >= 0; i--) { const a = angelPatches[i]; a.life -= dt; a.mesh.material.opacity = Math.min(0.5, (a.life / 30) * 0.6); if (a.life <= 0) { group.remove(a.mesh); angelPatches.splice(i, 1); } }
      if (snowman.progress >= 1) { snowmanDoneT -= dt; if (snowmanDoneT <= 0) snowman.set(0); }
    },
    onBlow(s) { fire.blow(s); },
    onQuake() { for (const p of pines) { for (let i = 0; i < 2; i++) world.fx.puff(p.group.position.x + rnd(-0.4, 0.4), 2.4, p.group.position.z + rnd(-0.4, 0.4), { color: '#ffffff', size: 0.16, grow: 1.3, life: 1.6, vx: rnd(-0.3, 0.3), vy: -1.4, vz: rnd(-0.3, 0.3), opacity: 0.9, gravity: 2 }); } },
  };
}
