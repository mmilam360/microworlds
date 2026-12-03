// WINTER SHADOW-BOX — the expanded village. A macro viewpoint looking INTO a deep box sunk into the wall, with a hamlet of
// cabins (one of them old enough to blow down), a frozen pond people really skate on, and room for everyone to have their
// own little story. No bezel is drawn: the physical frame around the display provides that.
//
// Coordinates: x = left/right, y = up, z = toward the viewer.  Floor is y=0.  The opening is OPEN_W x OPEN_H at z = FRONT_Z.
import * as THREE from 'three';
import { rbox, ball, cyl, cone, pivot, mat, glowMat, glowSprite, rnd, pick, clamp, lerp, smoothstep } from './shapes.js';
import { makePine, makeFire, makeLogSeat, makePresent, makeSnowman, makeLamp, makeBall } from './props.js';
import { faceYaw } from './brain.js';
import { commonTasks, commonMicros, arriveTask, makePairTask, findPartner } from './npc.js';
import { makeVillage } from './village.js';
import { makeEvolution, computeSites } from './evolve.js';
import { makeWinterEvents } from './winterevents.js';
import { makeSetPieces } from './setpieces.js';
import { makeProjects } from './projects.js';
import { patAt, shuffleToward } from './handwork.js';
import { makeWoods } from './woods.js';
import { makeFarLife } from './farlife.js';
import LIBRARY from './activities-data.js';
import { compileActivity } from './activities.js';

const OPEN_W = 44, OPEN_H = 17, FRONT_Z = 9, BACK_Z = -34;
// Scenery apron outside the walkable box: the camera fits the full width, so perspective reveals a wedge of land beside
// the far half of the box and a strip of snow in front. It is dressed like the rest of the world and nobody walks there.
const APRON = 12, FRONT_APRON = 12, WORLD_W = OPEN_W + 2 * APRON;
const DEG = Math.PI / 180;
const ring = (cx, cz, r, aDeg) => ({ x: cx + Math.cos(aDeg * DEG) * r, z: cz + Math.sin(aDeg * DEG) * r });
const freeRingPoint = (w, cx, cz, r0, r1) => { for (let i = 0; i < 16; i++) { const p = ring(cx, cz, rnd(r0, r1), rnd(0, 360)); if (w.free(p)) return p; } return null; };
const SNOW = '#ffffff', SNOW_BRIGHT = '#ffffff', SNOW_SHADE = '#cfdceb';

/** Window with a warm pane, a cream frame and a soft halo (halo opacity is driven by night). */
function windowGlow(w, h, bars = true, withHalo = true) {
  const m = glowMat('#ffd27a', 0.4);
  const pane = rbox(w, h, 0.05, '#ffd27a', { material: m, r: 0.02 }); pane.castShadow = false;
  const frame = rbox(w + 0.1, h + 0.1, 0.03, '#f6ead6', { r: 0.03 }); frame.position.z = -0.012;
  const bar = rbox(0.03, h, 0.06, '#f6ead6', { r: 0.01 }); bar.position.z = 0.01;
  const bar2 = rbox(w, 0.03, 0.06, '#f6ead6', { r: 0.01 }); bar2.position.z = 0.01;
  const halo = glowSprite('#ffc766', Math.max(w, h) * 3.2); halo.position.z = 0.2;
  const g = new THREE.Group(); g.add(frame, pane); if (withHalo) g.add(halo); if (bars) g.add(bar, bar2);
  return { group: g, mat: m, halo: withHalo ? halo : null };
}

function skyCanvas() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 128;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  return { c, tex, key: '' };
}
function paintSky(s, top, bot) {
  const key = top.getHexString() + bot.getHexString();
  if (key === s.key) return; s.key = key;
  // three tones: deep zenith, softened mid, warm horizon (the wall IS the sky, so it carries the whole falloff)
  const mid = top.clone().lerp(bot, 0.55).getHexString();
  const g = s.c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, '#' + top.clone().lerp(new THREE.Color('#e7f0fa'), 0).lerp(top, 1).multiplyScalar(0.82).getHexString());
  gr.addColorStop(0.5, '#' + mid);
  gr.addColorStop(1, '#' + bot.getHexString());
  g.fillStyle = gr; g.fillRect(0, 0, 4, 128); s.tex.needsUpdate = true;
}
/** Height of a half-ellipsoid hill at (x, z), or 0 outside it. */
const hillY = (h, x, z) => { const u = (x - h.x) / h.rx, v = (z - h.z) / h.rz, t = 1 - u * u - v * v; return t > 0 ? h.ry * Math.sqrt(t) : 0; };

export function buildWinterBox(world) {
  const group = new THREE.Group(), obstacles = [], updaters = [], glows = [], halos = [], twinkle = [], hazeMats = [];
  const BOUNDS = { minX: -19, maxX: 19, minZ: -23.4, maxZ: 7.5, deepZ: -11.5 };      // the floor people may walk on: it now reaches back into the woods
  const SITE_BOUNDS = { minX: -19, maxX: 19, minZ: -11.5, maxZ: 7.5 };              // what the village builds on (snow people, saplings, set dressing) stays near the village

  // ================================================================ the box interior
  const sky = skyCanvas();
  const skyMat = new THREE.MeshBasicMaterial({ map: sky.tex, toneMapped: false, fog: false });
  const depth = FRONT_Z - BACK_Z, midZ = (FRONT_Z + BACK_Z) / 2;
  const backH = 56;                              // tall: the flatter camera sees well above the hills, and this wall IS the sky
  const wallTex = (() => { const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
    const h = g.createLinearGradient(0, 0, 512, 0); h.addColorStop(0, '#f6e6d0'); h.addColorStop(1, '#dde4ec'); g.fillStyle = h; g.fillRect(0, 0, 512, 256); // warm front -> cool back
    g.fillStyle = 'rgba(140,100,70,0.13)'; for (let x = 10; x < 512; x += 22) g.fillRect(x, 0, 2, 256); // vertical slat seams
    const v = g.createLinearGradient(0, 200, 0, 256); v.addColorStop(0, 'rgba(255,252,246,0)'); v.addColorStop(1, 'rgba(255,252,246,0.95)'); g.fillStyle = v; g.fillRect(0, 200, 512, 56); // lit snow banked at the base
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const innerMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: wallTex, emissiveMap: wallTex, roughness: 1, metalness: 0 }); hazeMats.push({ m: innerMat, haze: 1.2 });
  sky.tex.repeat.set(1, backH / 6);                // the gradient maps onto the visible strip (the camera only ever sees ~7 units of wall above the hills)
  const back = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_W + 0.2, backH), skyMat); back.position.set(0, backH / 2 - 0.45, BACK_Z); group.add(back);
  paintSky(sky, new THREE.Color('#9cc3dc'), new THREE.Color('#ffe2c0'));   // painted before the first frame; the updater re-paints with the live clock // spans y -0.45 .. backH-0.45
  for (const sx of [-1, 1]) {
    let wallSide = innerMat; if (sx > 0) { const t = wallTex.clone(); t.repeat.x = -1; t.offset.x = 1; t.needsUpdate = true; wallSide = innerMat.clone(); wallSide.map = wallSide.emissiveMap = t; hazeMats.push({ m: wallSide, haze: 1.2 }); }
    const side = new THREE.Mesh(new THREE.PlaneGeometry(depth, backH), wallSide); side.position.set(sx * (WORLD_W / 2 + 0.01), backH / 2 - 0.45, midZ); side.rotation.y = -sx * Math.PI / 2; side.receiveShadow = true; group.add(side);
  }
  const ceilMat = new THREE.MeshStandardMaterial({ color: '#f7efe2', roughness: 1, metalness: 0 }); hazeMats.push({ m: ceilMat, haze: 1.6 });

  const floor = rbox(WORLD_W + 0.2, 1.0, depth + FRONT_APRON, SNOW, { r: 0.3, shadow: false }); floor.position.set(0, -0.5, midZ + FRONT_APRON / 2); group.add(floor);

  const moonMat = new THREE.MeshBasicMaterial({ color: '#fff6df', transparent: true, opacity: 0, fog: false, toneMapped: false });
  // the flatter camera sees the back wall only from the hilltops (~y 1.5) to y ~3.6: sky bodies live in that band
  // the moon is the REAL moon: its phase follows the calendar (days since the new moon of 2000-01-06, 29.53-day cycle)
  const lunarPhase = (((Date.now() / 86400000 - 10962.76) % 29.530588) + 29.530588) % 29.530588 / 29.530588;
  moonMat.map = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), R = 62, p = lunarPhase, k = Math.cos(2 * Math.PI * p);
    g.save(); if (p >= 0.5) { g.translate(128, 0); g.scale(-1, 1); }                                                    // waning: lit on the left
    g.fillStyle = 'rgba(150,160,200,0.20)'; g.beginPath(); g.arc(64, 64, R, 0, 7); g.fill();                              // the dark face, faintly earthlit
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(64, 64, R, -Math.PI / 2, Math.PI / 2, false); g.ellipse(64, 64, Math.max(0.5, R * Math.abs(k)), R, 0, Math.PI / 2, -Math.PI / 2, k > 0); g.closePath(); g.fill(); g.restore();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  moonMat.needsUpdate = true;
  const moon = new THREE.Mesh(new THREE.CircleGeometry(0.46, 32), moonMat); moon.userData.lunarPhase = lunarPhase; moon.position.set(-7.5, 3.0, BACK_Z + 0.03); group.add(moon);
  const moonHalo = glowSprite('#cfd8ff', 3.4); moonHalo.position.set(-7.5, 3.0, BACK_Z + 0.04); group.add(moonHalo);
  const sunGlow = glowSprite('#ffb27a', 9); sunGlow.position.set(-9.5, 2.2, BACK_Z + 0.05); group.add(sunGlow);
  const starPos = new Float32Array(140 * 3);
  for (let i = 0; i < 200; i++) { starPos[i * 3] = rnd(-WORLD_W / 2, WORLD_W / 2); starPos[i * 3 + 1] = rnd(1.3, 4.2); starPos[i * 3 + 2] = BACK_Z + 0.02; }
  const starGeo = new THREE.BufferGeometry(); starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({ color: '#fff7e6', size: 0.085, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false });
  group.add(new THREE.Points(starGeo, starMat));
  const wallClouds = [];

  // ---- layered hills: far (A), mid (B) — both keep clear windows where the lane corridors pass ----
  const hillMat = (color, haze) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0 }); hazeMats.push({ m, haze }); return m; };
  const mkHill = (h, material) => { const b = ball(1, '#fff', { ws: 28, hs: 14, material }); b.scale.set(h.rx, h.ry, h.rz); b.position.set(h.x, 0, h.z); group.add(b); return b; };
  const LANE_X = [10.5, -6.5];
  const freeOfLanes = (x) => !LANE_X.some((lx) => Math.abs(x - lx) < 3.4);
  const hillTints = ['#b6c6e8', '#a9bce6', '#bcc9ec', '#b0c0e8'];
  const hillsA = [];
  for (const [x, rx, ry] of [[-31.0, 6.4, 4.6], [-25.2, 5.8, 4.1], [-18.5, 7.0, 3.9], [-12.5, 5.2, 3.3], [-2.2, 4.8, 3.6], [2.4, 3.0, 2.8], [15.8, 5.6, 3.7], [20.2, 6.0, 4.2], [26.0, 5.4, 4.4], [31.4, 6.2, 3.9]]) if (freeOfLanes(x)) hillsA.push({ x, z: -26.3, rx, ry, rz: 1.5 });   // low enough to leave a band of sky over them
  hillsA.push({ x: LANE_X[0], z: -30.0, rx: 1.9, ry: 2.5, rz: 1.2 }, { x: LANE_X[1], z: -30.0, rx: 1.9, ry: 2.5, rz: 1.2 });   // lane mounds: they hide whoever walks out
  hillsA.forEach((h, i) => mkHill(h, hillMat(hillTints[i % hillTints.length], 0.12)));
  const hillsB = [];
  for (const [x, rx, ry] of [[-28.4, 4.4, 2.8], [-22.6, 3.8, 2.4], [-16.0, 4.6, 2.6], [-9.4, 3.6, 2.3], [-1.2, 2.6, 2.2], [6.4, 3.4, 2.5], [13.2, 4.2, 2.6], [19.4, 3.6, 2.4], [24.4, 4.0, 2.7], [29.6, 4.6, 2.5]]) if (freeOfLanes(x)) hillsB.push({ x, z: -24.6, rx, ry, rz: 1.2 });
  hillsB.forEach((h, i) => mkHill(h, hillMat(['#c3cfec', '#b6c9ea', '#ccd7f0'][i % 3], 0.08)));
  const tinyPineMat = [new THREE.MeshStandardMaterial({ color: '#3f7f78', roughness: 1 }), new THREE.MeshStandardMaterial({ color: '#35706b', roughness: 1 })];
  tinyPineMat.forEach((m) => hazeMats.push({ m, haze: 0.18 }));
  for (let i = 0; i < 230; i++) {
    const hs = pick([...hillsA, ...hillsB]); const x = hs.x + rnd(-hs.rx * 0.85, hs.rx * 0.85), z = hs.z + rnd(-0.2, 0.55); const y = hillY(hs, x, z) - 0.05;
    if (y < 0.5) continue;
    const t = cone(0.3 + rnd(0, 0.16), 1.0 + rnd(0, 0.7), '#3f7f78', 10, pick(tinyPineMat)); t.position.set(x, y + 0.3, z); t.castShadow = false; group.add(t);
  }
  const houseCols = ['#e8c9a8', '#d9a7a0', '#b9c6d9', '#eadba6', '#c9b8a0'], roofCols = ['#a4563f', '#6b7a99', '#8a4f3a', '#9a5a4a'];
  const villageGlow = [], farHouses = [];
  [[-27.4, -25.3, 0.8], [25.6, -25.2, 0.85], [-23.0, -23.9, 0.55], [29.8, -24.0, 0.6], [-14.0, -25.2, 0.8], [-8.4, -25.3, 0.9], [1.0, -25.2, 0.8], [6.2, -25.4, 0.85], [14.8, -25.3, 0.9], [19.4, -25.2, 0.75], [-18.6, -25.4, 0.7], [-4.2, -23.9, 0.55], [10.0, -23.8, 0.6], [17.0, -23.9, 0.5], [-11.6, -23.8, 0.55]].forEach(([x, z, s], i) => {
    const hs = [...hillsB, ...hillsA].filter((h) => hillY(h, x, z) > 0.4).sort((a, b) => hillY(b, x, z) - hillY(a, x, z))[0]; if (!hs) return;
    const y = hillY(hs, x, z) - 0.05;
    const hse = new THREE.Group(); hse.position.set(x, y, z); hse.scale.setScalar(s * 1.35); group.add(hse); farHouses.push({ x: x + 0.28 * s * 1.35, y: y + 1.0 * s * 1.35, z });
    const body = rbox(0.8, 0.55, 0.62, houseCols[i % houseCols.length], { r: 0.06, shadow: false }); body.position.y = 0.27; hse.add(body);
    const roof = cone(0.62, 0.45, roofCols[i % roofCols.length], 4); roof.rotation.y = Math.PI / 4; roof.scale.set(1, 1, 0.8); roof.position.y = 0.76; roof.castShadow = false; hse.add(roof);
    const wm = glowMat('#ffd27a', 0.5); const win = rbox(0.18, 0.2, 0.05, '#ffd27a', { material: wm, r: 0.02 }); win.position.set(0.18, 0.3, 0.33); win.castShadow = false; hse.add(win); villageGlow.push(wm);
  });

  // ================================================================ placement constants
  const CX = -16.5, CZ = 0.0, CS = 1.75;                  // the home cabin (its door works)
  const TX = 14.2, TZ = -0.6, TS = 1.6;                   // christmas tree
  const FX = -3.2, FZ = 2.6;                              // fire pit
  const PX = -11.5, PZ = 2.2, P_RX = 3.3, P_RZ = 2.2;     // frozen pond (the skating section)
  const SMX = 1.2, SMZ = 6.6;                             // current snow-person site
  const SHX = 17.5, SHZ = -8.2;                           // the old shed (it gets blown down and rebuilt)

  // ================================================================ frozen pond + skate bench
  const iceMat = new THREE.MeshStandardMaterial({ color: '#4fc0ea', roughness: 0.22, metalness: 0.05, emissive: '#1b86b8', emissiveIntensity: 0.38 });
  const ice = cyl(1, 1, 0.08, '#5fc4e6', 64, iceMat); ice.scale.set(P_RX, 1, P_RZ); ice.position.set(PX, 0.02, PZ); ice.castShadow = false; group.add(ice);
  for (let i = 0; i < 44; i++) { const a = (i / 44) * Math.PI * 2; const m = ball(rnd(0.22, 0.38), SNOW_BRIGHT, { ws: 12, hs: 8 }); m.scale.y = 0.62; m.position.set(PX + Math.cos(a) * (P_RX + 0.1), 0.04, PZ + Math.sin(a) * (P_RZ + 0.1)); group.add(m); }
  for (let i = 0; i < 7; i++) { const c = rbox(rnd(0.9, 1.6), 0.01, 0.03, '#eaf8ff', { r: 0.005, shadow: false }); const a = rnd(0, 6.28), r = rnd(0.2, 0.7); c.position.set(PX + Math.cos(a) * r * P_RX, 0.065, PZ + Math.sin(a) * r * P_RZ); c.rotation.y = a + Math.PI / 2 + rnd(-0.3, 0.3); group.add(c); }
  const benchAt = { x: PX + P_RX + 1.6, z: PZ - 1.2 };                 // just off the east rim, facing the ice
  const benchYaw = faceYaw(benchAt, { x: PX, z: PZ }) + Math.PI;
  { const g = new THREE.Group(); g.position.set(benchAt.x, 0, benchAt.z); g.rotation.y = benchYaw; group.add(g);
    const seat = rbox(1.9, 0.11, 0.5, '#b88a5a', { r: 0.04 }); seat.position.y = 0.48; g.add(seat);
    const backRest = rbox(1.9, 0.42, 0.07, '#a2703f', { r: 0.03 }); backRest.position.set(0, 0.82, -0.2); g.add(backRest);
    for (const sx of [-0.8, 0.8]) { const leg = rbox(0.1, 0.48, 0.42, '#7a5233', { r: 0.02 }); leg.position.set(sx, 0.24, 0); g.add(leg); }
    const snow = rbox(1.86, 0.07, 0.44, SNOW_BRIGHT, { r: 0.03 }); snow.position.set(0, 0.56, -0.04); g.add(snow);
  }   // (no obstacle: the bench is low furniture; its two sitting spots are the interaction points, like the log seats)

  // ================================================================ cabins (a whole hamlet now)
  function makeCabin(x, z, s, ry, opts = {}) {
    const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = ry; c.scale.setScalar(s); group.add(c);
    const WH = 1.9;
    const walls = rbox(2.4, WH, 2.2, opts.oldShed ? '#a3744a' : '#c08550', { r: 0.1 }); walls.position.y = WH / 2; c.add(walls);
    for (let i = 0; i < 5; i++) { const lg = cyl(0.08, 0.08, 2.46, i % 2 ? '#9a6238' : '#aa7143', 12); lg.rotation.z = Math.PI / 2; lg.position.set(0, 0.2 + i * 0.4, 1.1); c.add(lg); }
    const tri = new THREE.Shape(); tri.moveTo(-1.5, 0); tri.lineTo(1.5, 0); tri.lineTo(0, 1.2); tri.closePath();
    const prismGeo = new THREE.ExtrudeGeometry(tri, { depth: 2.7, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 3 }); prismGeo.translate(0, 0, -1.35);
    const prism = new THREE.Mesh(prismGeo, mat(opts.oldShed ? '#8f6a4a' : (opts.roof || '#a2573e'))); prism.position.y = WH; prism.castShadow = prism.receiveShadow = true; c.add(prism);
    const slope = Math.atan2(1.2, 1.5), slen = Math.hypot(1.5, 1.2);
    for (const sgn of [1, -1]) { const sn = rbox(slen + 0.1, 0.24, 2.9, SNOW_BRIGHT, { r: 0.1 }); sn.rotation.z = -sgn * slope; sn.position.set(sgn * 0.75, WH + 0.6 + 0.06, 0); c.add(sn); }
    if (!opts.noChimney) { const chim = rbox(0.42, 1.0, 0.42, '#9a8f88', { r: 0.06 }); chim.position.set(0.9, WH + 0.8, -0.5); c.add(chim); const chimTop = rbox(0.5, 0.12, 0.5, SNOW_BRIGHT, { r: 0.05 }); chimTop.position.set(0.9, WH + 1.34, -0.5); c.add(chimTop); }
    const winA = windowGlow(0.52, 0.52); winA.group.position.set(-0.88, 1.05, 1.12); c.add(winA.group);
    const winB = windowGlow(0.52, 0.52); winB.group.position.set(0.88, 1.05, 1.12); c.add(winB.group);
    glows.push(winA.mat, winB.mat); halos.push(winA.halo, winB.halo);
    const lantern = ball(0.09, '#ffb347', { material: glowMat('#ffb347', 0.4) }); lantern.position.set(0.7, 1.2, 1.2); lantern.castShadow = false; c.add(lantern); glows.push(lantern.material);
    const lh = glowSprite('#ffb347', 1.2); lh.position.copy(lantern.position); c.add(lh); halos.push(lh);
    if (opts.stringLights) for (const sgn of [1, -1]) for (let i = 0; i < 9; i++) {
      const u = (i + 0.5) / 9; const m = glowMat(pick(['#ff6b6b', '#ffd166', '#6bd6ff', '#9be28a']), 0.5);
      const b = ball(0.05, '#ffffff', { material: m, ws: 8, hs: 6 }); b.castShadow = false;
      b.position.set(sgn * (1.5 * (1 - u)), WH + 1.2 * u + 0.07, 1.42); c.add(b); twinkle.push({ m, ph: i * 1.7 + (sgn > 0 ? 0 : 3) });
    }
    if (opts.firewood) for (const [row, n] of [[0, 3], [1, 2]]) for (let k2 = 0; k2 < n; k2++) { const lg = cyl(0.1, 0.1, 0.55, (row + k2) % 2 ? '#8a5a36' : '#a2703f', 12); lg.rotation.x = Math.PI / 2; lg.position.set(-1.5 - 0.1, 0.1 + row * 0.18, 0.45 + k2 * 0.21 + row * 0.1); c.add(lg); const endg = cyl(0.085, 0.085, 0.01, '#e0bd8a', 12); endg.rotation.x = Math.PI / 2; endg.position.set(lg.position.x, lg.position.y, lg.position.z + 0.28); endg.castShadow = false; c.add(endg); }
    obstacles.push({ type: 'rect', x0: x - 1.55 * s, x1: x + 1.55 * s, z0: z - 1.6 * s, z1: z + 1.3 * s });
    return { group: c, winMats: [winA.mat, winB.mat], winHalos: [winA.halo, winB.halo] };
  }
  makeCabin(-18.6, -7.2, 1.35, 0.3, { roof: '#6b7a99' });
  makeCabin(3.6, 6.4, 1.3, -0.2, { roof: '#9a5a4a' });
  makeCabin(16.4, 5.7, 1.1, -1.25, { noChimney: true });   // pulled in from x 19: the full-width camera keeps it whole
  const made = makeCabin(CX, CZ, CS, 0, { stringLights: true, firewood: true });
  const cabin = made.group;
  const windowMats = [...made.winMats];
  // the home cabin's door hangs on a hinge (left edge) so it can really swing open, with a dark warm doorway behind it
  const doorHinge = new THREE.Group(); doorHinge.position.set(-0.39, 0, 1.12); cabin.add(doorHinge);
  const door = rbox(0.78, 1.35, 0.08, '#8a3f2b', { r: 0.04 }); door.position.set(0.39, 0.68, 0.08); doorHinge.add(door);
  const knob = ball(0.04, '#d9b25e', { ws: 8, hs: 6 }); knob.position.set(0.65, 0.66, 0.14); doorHinge.add(knob);
  const wreath = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.055, 8, 22), mat('#3f8f66')); wreath.position.set(0.39, 1.12, 0.14); wreath.castShadow = true; doorHinge.add(wreath);
  const wbow = ball(0.055, '#d9453f', { ws: 8, hs: 6 }); wbow.position.set(0.39, 0.95, 0.17); doorHinge.add(wbow);
  const doorwayMat = new THREE.MeshStandardMaterial({ color: '#2a1a12', emissive: '#ff9a4a', emissiveIntensity: 0.3, roughness: 0.9 });
  const doorway = new THREE.Mesh(new THREE.BoxGeometry(0.74, 1.3, 0.03), doorwayMat); doorway.position.set(0, 0.66, 1.19); doorway.visible = false; cabin.add(doorway);
  const step = rbox(0.95, 0.1, 0.5, '#cdbfa5', { r: 0.04 }); step.position.set(0, 0.05, 1.42); cabin.add(step);
  const doormat = rbox(0.72, 0.025, 0.42, '#b5483f', { r: 0.01 }); doormat.position.set(0, 0.012, 1.8); cabin.add(doormat);
  const wC = windowGlow(0.34, 0.34, false, false); wC.group.position.set(0, 1.9 + 0.36, 1.38); cabin.add(wC.group); glows.push(wC.mat); windowMats.push(wC.mat);
  const home = { x: CX, z: CZ + 1.15 * CS + 1.1, yaw: 0, shared: true };
  const smokeAt = { x: CX + 0.9 * CS, y: (1.9 + 1.45) * CS, z: CZ - 0.5 * CS };
  const cabinApi = (() => {
    let t = 0, amt = 0, occ = 0;
    return {
      doorFront: { x: CX, z: home.z, yaw: Math.PI },
      openFor(sec) { t = Math.max(t, sec); },
      tick(dt, want, occupied) {
        t = Math.max(0, t - dt);
        amt += ((want || t > 0 ? 1 : 0) - amt) * (1 - Math.exp(-4.5 * dt)); occ += ((occupied ? 1 : 0) - occ) * (1 - Math.exp(-2.2 * dt));
        doorHinge.rotation.y = -amt * 1.4; doorway.visible = amt > 0.05; doorwayMat.emissiveIntensity = 0.25 + occ * 1.3;
      },
      get occ() { return occ; },
      get open() { return amt; },
    };
  })();

  // ================================================================ christmas tree + presents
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
  for (let i = 0; i < 22; i++) { const bulbCol = pick(['#ff6b6b', '#ffd166', '#6bd6ff', '#9be28a', '#ffffff']); const m = glowMat(bulbCol, 0.5); const tier = i % 4, a = i * 1.37, r = (1.15 - tier * 0.22) * 0.82, y = tier * 0.62 + 0.28 + (i % 5) * 0.08; const b = ball(0.042, '#ffffff', { material: m, ws: 8, hs: 6 }); b.castShadow = false; b.position.set(Math.cos(a) * r, y, Math.sin(a) * r); treeSway.add(b); twinkle.push({ m, ph: i * 0.9 }); if (i % 2 === 0) { const hh = glowSprite(bulbCol, 0.7); hh.position.copy(b.position); treeSway.add(hh); halos.push(hh); } }
  obstacles.push({ type: 'circle', x: TX, z: TZ, r: 1.0 });
  for (const [dx, dz, c, rb, s] of [[-1.4, 1.5, '#d9453f', '#fff6df', 1.2], [-0.6, 2.0, '#4aa3df', '#f6e7a8', 0.95], [0.7, 1.9, '#f2b632', '#d9453f', 1.05], [-1.9, 0.6, '#7bc4a4', '#fff6df', 0.9], [1.3, 1.1, '#b06fd0', '#ffe08a', 0.85]]) {
    const p = makePresent(c, rb, s * 1.25); p.position.set(TX + dx, 0, TZ + dz); p.rotation.y = rnd(-0.6, 0.6); group.add(p); obstacles.push({ type: 'circle', x: TX + dx, z: TZ + dz, r: 0.22 * s });
  }

  // ================================================================ pines + drifts
  const pines = [];                                        // (the old back-band pines at z < -11 are gone: the instanced woods in src/woods.js take over there)
  for (const [x, z, h] of [[-18.9, -4.9, 5.4], [19.2, -5.2, 5.0], [-14.2, 7.2, 2.6], [7.4, -5.0, 4.4], [-0.4, -6.2, 3.2], [1.4, -6.4, 3.6], [-3.4, -6.8, 4.0], [5.6, -7.4, 3.6], [-9.8, -6.6, 4.2], [-8.6, -9.4, 3.4], [12.4, -5.6, 3.2], [17.8, -5.4, 4.0], [-13.4, -6.2, 3.0], [-1.8, -9.2, 2.6], [3.0, -9.6, 3.0], [7.6, -9.8, 2.7], [-13.0, 8.0, 2.4], [-16.9, 7.6, 2.8], [8.2, 7.6, 2.5], [10.8, 7.4, 2.9], [-2.2, 8.0, 2.3], [18.4, 8.2, 2.4], [-16.4, 4.4, 2.2], [19.4, 0.4, 2.6], [-2.8, -2.2, 2.2], [0.6, -1.8, 2.0], [-6.6, -3.0, 2.5], [4.6, 1.8, 2.3], [2.2, 2.8, 2.4], [22.0, -8.0, 3.4], [-21.4, -8.4, 3.5], [21.4, 4.0, 2.8], [-21.0, 1.6, 3.0], [-20.6, -3.4, 3.2]]) {
    if (Math.abs(x) <= 19.4) { if (!freeOfLanes(x)) continue; }                       // the lanes stay clear up the middle
    const p = makePine(h, { snow: true, color: '#2f7a58', topColor: '#3a8a66' }); p.group.position.set(x, 0, z); p.group.rotation.y = rnd(0, 6); group.add(p.group); updaters.push(p.update); pines.push(p);
    obstacles.push({ type: 'circle', x, z, r: 0.55 });   // a body-width clear of the foliage, so nobody walks into the branches
  }
  // (the woods now come from src/woods.js: instanced forest + camp + trails; here only the drifts beside the box)
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 7; i++) { const d = ball(1, SNOW_BRIGHT, { ws: 20, hs: 10 }); d.scale.set(rnd(1.4, 2.6), rnd(0.25, 0.5), rnd(0.9, 1.6)); d.position.set(sx * rnd(OPEN_W / 2 + 0.5, 28), -0.05, rnd(-22, -5)); group.add(d); }
  }
  const driftList = [];
  const drift = (x, z, rx, ry, rz, c = SNOW_BRIGHT) => { const d = ball(1, c, { ws: 24, hs: 12 }); d.scale.set(rx, ry, rz); d.position.set(x, -0.05, z); group.add(d); return d; };
  [[-18.6, 8.2, 2.0, 0.44, 1.0], [19.4, 8.4, 2.1, 0.47, 1.0], [-19.4, -1.2, 1.2, 0.28, 1.0], [19.2, 2.4, 1.2, 0.3, 1.0], [-6.4, 8.3, 1.5, 0.24, 1.0], [8.6, 8.4, 1.4, 0.24, 1.0], [-1.6, -3.4, 2.2, 0.36, 1.0], [-11.0, 7.2, 1.3, 0.24, 0.9], [-6.8, -10.6, 1.6, 0.26, 1.1], [12.2, -11.4, 1.5, 0.24, 1.1], [-2.4, -13.8, 1.5, 0.25, 1.1], [11.0, -14.2, 1.5, 0.25, 1.1], [-16.6, -13.4, 1.3, 0.3, 1.9], [-17.0, 3.2, 1.1, 0.3, 1.6], [17.6, -13.0, 1.1, 0.3, 1.8], [17.8, -1.4, 1.0, 0.28, 1.6], [-17.4, -17.6, 1.2, 0.32, 1.9], [17.2, -17.8, 1.2, 0.32, 1.9]].forEach((a) => { drift(a[0], a[1], a[2], a[3], a[4], '#e4edf8'); driftList.push(a); });

  // ================================================================ fire pit, seats, lamps, snowman, props
  const fire = makeFire(); fire.group.position.set(FX, 0, FZ); fire.group.scale.setScalar(2.1); group.add(fire.group); updaters.push(fire.update);
  obstacles.push({ type: 'circle', x: FX, z: FZ, r: 0.95 });
  const seats = [];
  [45, 100, 155, 210, 265, 320].forEach((a) => { const p = ring(FX, FZ, 2.3, a), lg = makeLogSeat(1.0); lg.position.set(p.x, 0, p.z); lg.rotation.y = -(a * DEG) - Math.PI / 2; group.add(lg); const sp = ring(FX, FZ, 2.1, a); seats.push({ x: sp.x, z: sp.z, y: 0.2, yaw: faceYaw(sp, { x: FX, z: FZ }) }); });
  const stands = [10, 55, 118, 150, 200, 250, 300, 345].map((a) => { const p = ring(FX, FZ, 3.25, a); return { x: p.x, z: p.z, yaw: faceYaw(p, { x: FX, z: FZ }) }; });

  const snowman = makeSnowman(); snowman.group.position.set(SMX, 0, SMZ); snowman.group.rotation.y = -0.45; snowman.group.scale.setScalar(1.7); group.add(snowman.group); updaters.push(snowman.update);
  const snowObstacle = { type: 'circle', x: SMX, z: SMZ, r: 0.74 }; obstacles.push(snowObstacle);
  for (const [lx, lz] of [[-19.4, 4.6], [12.6, 6.8], [-7.2, 7.0], [18.8, -4.6]]) {
    const lamp = makeLamp('#ffd27a'); lamp.group.position.set(lx, 0, lz); group.add(lamp.group); updaters.push(lamp.update);
    const post = cyl(0.09, 0.11, 2.3, '#5a4230', 10); post.position.set(lx, 1.15, lz); group.add(post);   // a chunky post that reads at distance
    obstacles.push({ type: 'circle', x: lx, z: lz, r: 0.3 });
  }
  const sled = new THREE.Group(); sled.position.set(-7.4, 0.05, 4.9); sled.rotation.y = 0.6; sled.scale.setScalar(1.3); group.add(sled);
  const sb = rbox(0.9, 0.07, 0.42, '#c8553d', { r: 0.03 }); sb.position.y = 0.16; sled.add(sb);
  for (const s of [-1, 1]) { const r = rbox(1.08, 0.04, 0.04, '#6f6a73', { r: 0.015 }); r.position.set(0.04, 0.07, s * 0.17); sled.add(r); const post = rbox(0.04, 0.1, 0.04, '#6f6a73', { r: 0.01 }); post.position.set(-0.25, 0.11, s * 0.17); sled.add(post); const post2 = post.clone(); post2.position.x = 0.25; sled.add(post2); }
  const rope = rbox(0.5, 0.02, 0.02, '#e8dcc2', { r: 0.008 }); rope.position.set(0.7, 0.14, 0); rope.rotation.z = 0.2; sled.add(rope);
  for (const [bx, bz, bs, br] of [[-10.0, -2.7, 0.6, 0.3], [-9.4, -2.5, 0.45, -0.2]]) { const crate = rbox(bs, bs, bs, '#b88a5a', { r: 0.05 }); crate.position.set(bx, bs / 2, bz); crate.rotation.y = br; group.add(crate); const strap = rbox(bs + 0.02, 0.05, bs + 0.02, '#8a6238', { r: 0.01 }); strap.position.set(bx, bs / 2, bz); strap.rotation.y = br; group.add(strap); obstacles.push({ type: 'circle', x: bx, z: bz, r: bs * 0.6 }); }
  { const shov = new THREE.Group(); shov.position.set(-14.1, 0, 1.9); shov.rotation.set(0.35, 0.4, 0.1); group.add(shov);
    const shaft = cyl(0.03, 0.03, 1.1, '#8b5e3c', 8); shaft.position.y = 0.55; shov.add(shaft); const blade = rbox(0.28, 0.3, 0.04, '#c0463a', { r: 0.03 }); blade.position.y = 1.15; shov.add(blade); }
  { const mini = new THREE.Group(); mini.position.set(-18.9, 0, 3.4); group.add(mini);
    [[0.17, 0.17], [0.12, 0.42], [0.085, 0.6]].forEach(([r, y]) => { const b = ball(r, SNOW_BRIGHT, { ws: 14, hs: 10 }); b.position.y = y; mini.add(b); });
    const mnose = cone(0.018, 0.09, '#f08a2c', 8); mnose.position.set(0, 0.61, 0.09); mnose.rotation.x = Math.PI / 2; mini.add(mnose); mini.scale.setScalar(1.6); }

  // -------------------------------------------------------------- the old shed: small, weathered, standing alone
  const shedG = makeCabin(SHX, SHZ, 1.15, 0.5, { oldShed: true, noChimney: true }).group;
  drift(SHX, SHZ + 2.2, 1.0, 0.16, 0.7, '#e4edf8');
  const shed = { x: SHX, z: SHZ, group: shedG, scale: 1.15, logCount: 6 };

  // soft contact shadows so heavy props sit in the snow instead of hovering
  const aoTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d'); const gr = g.createRadialGradient(48, 48, 4, 48, 48, 46); gr.addColorStop(0, 'rgba(40,50,90,0.6)'); gr.addColorStop(1, 'rgba(40,50,90,0)'); g.fillStyle = gr; g.fillRect(0, 0, 96, 96); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const ao = (x, z, w, d, o = 0.55) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, opacity: o, depthWrite: false, fog: false })); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.025, z); m.renderOrder = 1; group.add(m); };
  ao(CX, CZ + 0.1, 7.4, 6.0, 0.7); ao(TX, TZ + 0.2, 5.0, 4.4, 0.65); ao(FX, FZ, 4.0, 4.0, 0.45); ao(PX, PZ + 0.4, P_RX * 2.6, P_RZ * 2.6, 0.22);
  for (const [ox, oz, os] of [[-18.6, -7.2, 1.35], [3.6, 6.4, 1.3], [19.0, 5.6, 1.1], [SHX, SHZ, 1.15]]) ao(ox, oz, 4.6 * (os / 1.35), 4.0 * (os / 1.35), 0.55);
  for (const p of pines) ao(p.group.position.x, p.group.position.z, 2.4, 2.0, 0.5);
  for (const d of driftList) ao(d[0], d[1] + d[4] * 0.25, d[2] * 2.3, d[4] * 2.1, 0.32);   // drifts read as mounds: a soft shadow on their lee side

  // ================================================================ light on the snow: cloud shadows drifting over it, and sparkle
  {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
    for (let i = 0; i < 16; i++) { const x = rnd(0, 256), y = rnd(14, 114), r = rnd(22, 44), gr = g.createRadialGradient(x, y, 2, x, y, r); gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr;
      for (const dx of [-256, 0, 256]) { g.save(); g.translate(dx, 0); g.fillRect(x - r, y - r, r * 2, r * 2); g.restore(); } }    // wraps, so it can scroll forever
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(1, 1);
    const cs = new THREE.Mesh(new THREE.PlaneGeometry(76, 38), new THREE.MeshBasicMaterial({ map: tex, color: '#1d2744', transparent: true, depthWrite: false, fog: false, opacity: 0 }));
    cs.rotation.x = -Math.PI / 2; cs.position.set(0, 0.054, -7); cs.renderOrder = 2; cs.userData.cloudShadow = true; group.add(cs);
    updaters.push((dt, env) => { tex.offset.x = (tex.offset.x + dt * 0.0035 * (0.35 + env.wind) * (env.windDir ?? 1) + 1) % 1; cs.material.opacity = clamp(env.clouds, 0, 1) * (1 - env.night) * (1 - 0.6 * (env.precipI || 0)) * 0.26; });
    // sparkle: a few hundred points of snow catching the sun (or the moon), each on its own twinkle
    const N = 160, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), ph = new Float32Array(N);
    for (let i = 0; i < N; i++) { pos[i * 3] = rnd(-20.5, 20.5); pos[i * 3 + 1] = 0.07 + rnd(0, 0.02); pos[i * 3 + 2] = rnd(-10.5, 8.2); ph[i] = rnd(0, 6.28); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const sc = document.createElement('canvas'); sc.width = sc.height = 32; const sg = sc.getContext('2d'), sgr = sg.createRadialGradient(16, 16, 0, 16, 16, 15); sgr.addColorStop(0, 'rgba(255,255,255,1)'); sgr.addColorStop(0.3, 'rgba(255,255,255,0.5)'); sgr.addColorStop(1, 'rgba(255,255,255,0)'); sg.fillStyle = sgr; sg.fillRect(0, 0, 32, 32);
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.11, map: new THREE.CanvasTexture(sc), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    pts.renderOrder = 4; pts.userData.sparkle = true; group.add(pts); let st = 0;
    updaters.push((dt, env) => {
      st += dt; const night = env.night, k = (1 - night) * (1 - clamp(env.clouds, 0, 1) * 0.65) * (1 - (env.precipI || 0)) * 0.95 + night * 0.28;      // a bright low sun makes it glitter; overcast and snowfall do not
      for (let i = 0; i < N; i++) { const tw = Math.pow(Math.max(0, Math.sin(st * (1.1 + (i % 7) * 0.22) + ph[i])), 14) * k; col[i * 3] = tw * (1 - night * 0.45); col[i * 3 + 1] = tw * (1 - night * 0.25); col[i * 3 + 2] = tw; }
      geo.attributes.color.needsUpdate = true;
    });
  }

  // ================================================================ smoke + sky animation
  let smokeT = 0;
  updaters.push((dt, env) => {
    smokeT -= dt;
    if (smokeT <= 0) {                                                                       // irregular: a puff when it feels like it, and the fire sometimes dies down for a while
      smokeT = Math.random() < 0.1 ? rnd(14, 40) : rnd(0.9, 2.8);
      world.fx.puff(smokeAt.x, smokeAt.y, smokeAt.z, { color: '#f4f6fa', size: 0.3, grow: 2.4, life: 4.2, vx: 0.15 + env.wind * 0.9, vy: 0.5, vz: 0, opacity: 0.32 });
    }
  });
  const skyTop = new THREE.Color('#bcd6ea'), skyBot = new THREE.Color('#f7ead9');
  updaters.push((dt, env) => {
    if (world.skyTop) { skyTop.copy(world.skyTop); skyBot.copy(world.skyBot); }
    paintSky(sky, skyTop, skyBot);
    const n = env.night, d = 1 - n;
    moonMat.opacity = smoothstep(0.55, 0.9, n); moonHalo.material.opacity = moonMat.opacity * 0.85;
    sunGlow.material.opacity = Math.sin(Math.PI * clamp(d, 0, 1)) * 0.75 * (1 - env.overcast * 0.7);
    starMat.opacity = smoothstep(0.55, 0.95, n) * (0.7 + 0.3 * Math.sin(env.t * 1.3)) * (1 - env.overcast);
    // atmospheric perspective: far layers take on the sky-bottom colour (stronger by day, fades at night where lights rule)
    for (const h of hazeMats) { h.m.emissive.copy(skyBot).multiplyScalar(h.haze * 0.35 * (0.3 + 0.7 * d)); }
  });

  // ================================================================ spots, lanes, gates
  const spots = {
    home: [home], fireSeat: seats, fireStand: stands,
    tree: [[-2.6, 3.6], [0.6, 3.8], [-4.2, 2.2], [2.2, 2.6]].map(([dx, dz]) => ({ x: TX + dx, z: TZ + dz, yaw: faceYaw({ x: TX + dx, z: TZ + dz }, { x: TX, z: TZ }) })),
    snowman: [[-1.5, 0.6], [0.7, 1.2], [-0.6, 1.5]].map(([dx, dz]) => ({ x: SMX + dx, z: SMZ + dz, yaw: faceYaw({ x: SMX + dx, z: SMZ + dz }, { x: SMX, z: SMZ }) })),
    skateBench: [-0.55, 0.55].map((d) => { const s = { x: benchAt.x + Math.cos(benchYaw + Math.PI / 2) * d, z: benchAt.z + Math.sin(benchYaw + Math.PI / 2) * d }; s.yaw = benchYaw; return s; }),
  };
  const gates = [
    { id: 'path',  approach: { x: 10.5, z: 0.5 },  lane: { x: 10.5, z: -9.6 },  edge: { x: 10.5, z: -27.6 },  far: { x: 10.5, z: -31.0 } },
    { id: 'woods', approach: { x: -6.5, z: 1.0 }, lane: { x: -6.5, z: -9.6 }, edge: { x: -6.5, z: -27.6 }, far: { x: -6.5, z: -31.0 } },
  ];
  // the lanes begin at the back edge of the walkable floor (now deep in the woods) and run out past the hills; inside the woods they are plain open ground, so people can cross them
  const walkways = [{ axis: 'z', x0: 9.9, x1: 11.1, z0: -32.4, z1: BOUNDS.minZ }, { axis: 'z', x0: -7.1, x1: -5.9, z0: -32.4, z1: BOUNDS.minZ }];

  // ================================================================ the village: state people use and change
  const woodpile = { x: -11.9, z: -1.2, approach: { x: -11.9, z: 0.9, yaw: Math.PI } };
  const depot = { x: 13.6, z: -3.6, approach: { x: 13.6, z: -2.2, yaw: Math.PI } };
  const SLOTS = [{ x: SMX, z: SMZ }, { x: 0.5, z: -4.5 }, { x: -14.5, z: 6.9 }, { x: 17.2, z: 1.0 }, { x: -18.9, z: -4.2 }, { x: 7.2, z: 6.4 }];
  for (const sl of SLOTS.slice(1)) ao(sl.x, sl.z, 2.6, 2.2);
  // a splitting block beside the woodpile: firewood comes from here, one log at a time
  for (const [bp, br] of [[-13.5, -3.6, 0.35], [-13.9, -4.8, -0.2]]) {
    const stump = cyl(0.34, 0.4, 0.4, '#8a5a36', 14); stump.position.set(bp, 0.2, br); group.add(stump);
    const top = cyl(0.3, 0.3, 0.04, '#d8b183', 14); top.position.set(bp, 0.41, br); group.add(top);
    const axe = rbox(0.08, 0.5, 0.05, '#8b5e3c', { r: 0.02 }); axe.position.set(bp + 0.32, 0.55, br + 0.16); axe.rotation.z = -0.5; group.add(axe);
    const head = rbox(0.16, 0.16, 0.05, '#9aa1ad', { r: 0.02 }); head.position.set(bp + 0.48, 0.75, br + 0.16); head.rotation.z = -0.5; group.add(head);
    obstacles.push({ type: 'circle', x: bp, z: br, r: 0.5 });
  }
  spots.chop = [{ x: -12.4, z: -3.2, yaw: Math.PI + 0.5 }, { x: -14.9, z: -4.8, yaw: Math.PI - 0.4 }];   // beside the stumps, facing them
  // the bird feeder by the cabin is permanent (the bird-feeding library activity needs it)
  { const bf = new THREE.Group(); bf.position.set(-17.5, 0, 6.1); bf.rotation.y = faceYaw({ x: -17.5, z: 6.1 }, { x: CX, z: CZ + 2 }); group.add(bf);
    const p = cyl(0.05, 0.06, 1.5, '#7a5233', 8); p.position.y = 0.75; bf.add(p);
    const house = rbox(0.5, 0.34, 0.4, '#c8553d', { r: 0.04 }); house.position.y = 1.62; bf.add(house);
    const roof = cone(0.42, 0.28, '#7a5a3a', 4); roof.position.y = 1.92; roof.rotation.y = Math.PI / 4; bf.add(roof);
    const cap = ball(0.2, SNOW_BRIGHT, { ws: 12, hs: 8 }); cap.scale.set(1.6, 0.4, 1.3); cap.position.y = 2.06; bf.add(cap);
    obstacles.push({ type: 'circle', x: -17.5, z: 6.1, r: 0.45 }); }
  spots.birdFeeder = [{ x: -16.7, z: 5.3, yaw: faceYaw({ x: -16.7, z: 5.3 }, { x: -17.5, z: 6.1 }) }];
  // ice-fishing spots out on the pond (the library activity sits them down on the ice)
  spots.iceFish = [[-11.9, 1.6], [-10.2, 2.6], [-12.8, 3.1]].map(([x, z]) => ({ x, z, yaw: faceYaw({ x, z }, { x: PX + 1.2, z: PZ - 1.2 }) }));
  const tendDir = Math.atan2(woodpile.approach.z - FZ, woodpile.approach.x - FX), tend = { x: FX + Math.cos(tendDir) * 1.9, z: FZ + Math.sin(tendDir) * 1.9 };
  tend.yaw = faceYaw(tend, { x: FX, z: FZ });
  const onIce = (x, z) => ((x - PX) / (P_RX + 0.15)) ** 2 + ((z - PZ) / (P_RZ + 0.15)) ** 2 < 1;
  const village = makeVillage({ bounds: BOUNDS, world, group, fire, snowman, snowObstacle, spots, obstacles, addGift: () => happenings.addPresent(), cabin: cabinApi, treeAt: { x: TX, z: TZ }, woodpile, depot, slots: SLOTS, fireAt: { x: FX, z: FZ }, tend, onIce });

  // a fire is warm for a handful of people, not for everyone at once
  const AT_FIRE = new Set(['warm', 'cocoa', 'stokeFire', 'roast']);
  function fireCrowd(me) { return world.characters.filter((o) => o !== me && !o.hidden && AT_FIRE.has(o.brain.task?.id)).length >= 5 ? 0.1 : 1; }

  // ================================================================ set pieces: skating, marshmallows, the old shed
  const setpieces = makeSetPieces({ world, group, obstacles, pond: { x: PX, z: PZ, rx: P_RX, rz: P_RZ }, benchAt, fireAt: { x: FX, z: FZ }, shed, trail: (a, b, c2, d) => village.trail(a, b, c2, d), fireCrowd });
  village.tasks.push(...setpieces.tasks);

  // places worth walking to and standing at, each with the way to face once there
  const poi = (x, z, lx, lz) => ({ x, z, yaw: faceYaw({ x, z }, { x: lx, z: lz }) });
  const poisStatic = [
    poi(PX + 2.4, PZ - P_RZ - 1.4, PX, PZ), poi(PX - P_RX + 1.4, PZ - P_RZ - 1.7, PX, PZ), poi(PX + P_RX - 0.8, PZ + P_RZ - 1.2, PX, PZ),      // the pond, from three sides
    poi(TX - 3.4, TZ + 1.0, TX, TZ), poi(TX + 0.8, TZ + 3.7, TX, TZ),                                        // the big tree
    poi(-18.4, 3.1, -19.4, 4.6), poi(12.0, 5.8, 12.6, 6.8), poi(-6.6, 5.9, -7.2, 7.0), poi(18.2, -3.6, 18.8, -4.6),  // lamp posts
    poi(woodpile.approach.x, woodpile.approach.z + 0.2, woodpile.x, woodpile.z), poi(depot.approach.x, depot.approach.z + 0.2, depot.x, depot.z),
    poi(10.5, 0.0, 10.5, -12), poi(-6.5, 0.6, -6.5, -12),                                                    // gazing up the lanes
    poi(CX + 3.4, CZ + 3.4, CX, CZ), poi(-6.2, 3.6, -7.4, 4.9), poi(benchAt.x - 1.6, benchAt.z - 0.6, benchAt.x + 0.6, benchAt.z), poi(16.8, -6.0, SHX, SHZ), // porch, sled, bench, the old shed
  ];

  // free ground for planting and set dressing (NOT the walking core: edges, corners, the band behind)
  const avoidPts = [];
  for (const k in spots) for (const sp of spots[k]) avoidPts.push({ x: sp.x, z: sp.z, r: 1.3 });
  for (const sl of SLOTS) avoidPts.push({ x: sl.x, z: sl.z, r: 3.5 });   // a snow person is rolled out along open ground: nothing the world grows later (a snow fort is 1.45 wide) may crowd a slot's corridor
  for (const q of poisStatic) avoidPts.push({ x: q.x, z: q.z, r: 1.4 });
  for (const g of gates) for (let zz = -11; zz <= g.approach.z; zz += 1) avoidPts.push({ x: g.approach.x, z: zz, r: 1.5 });
  avoidPts.push({ x: woodpile.approach.x, z: woodpile.approach.z, r: 1.7 }, { x: depot.approach.x, z: depot.approach.z, r: 1.7 }, { x: FX, z: FZ, r: 3.4 }, { x: PX, z: PZ, r: 5.2 }, { x: TX, z: TZ + 0.8, r: 3.2 }, { x: SHX, z: SHZ, r: 2.6 });
  // multi-day building projects (greenhouse, then gazebo): their ground is chosen first and taken out of the pool for everything else
  const projects = makeProjects({ world, group, obstacles, updaters, avoid: avoidPts });
  for (const p of projects.sites) avoidPts.push({ x: p.x, z: p.z, r: 3.4 });
  // the deep woods: instanced forest, the woodcutters' camp, trails and clearings (and what lives on the far hills)
  const woods = makeWoods({ world, group, obstacles, updaters, hazeMats, keep: projects.sites.map((p) => ({ x: p.x, z: p.z, r: 3.0 })) });
  Object.assign(spots, woods.spots);
  const farLife = makeFarLife({ world, group, updaters, houses: farHouses, hills: [...hillsA, ...hillsB], hillY });
  const sites = computeSites({ obstacles, bounds: SITE_BOUNDS, avoid: avoidPts, accept: (p) => p.z >= 4.4 || p.z <= -5.0 || Math.abs(p.x) >= 13.4, clear: 0.7, sep: 1.9, count: 44 });
  // what the world may grow later must never cover a place villagers use: task spots, points of interest, and the rolling corridor of every snow-person slot
  const keepClear = [];
  for (const k in spots) for (const sp of spots[k]) keepClear.push({ x: sp.x, z: sp.z, c: 0.9 });
  for (const q of poisStatic) keepClear.push({ x: q.x, z: q.z, c: 0.9 });
  for (const sl of SLOTS) keepClear.push({ x: sl.x, z: sl.z, c: 2.3 });
  const evo = makeEvolution({ world, group, obstacles, sites, treeAt: { x: TX, z: TZ }, keepClear });

  const mug = () => { const g = new THREE.Group(); const c = cyl(0.055, 0.05, 0.1, '#fffaf0', 12); const t = cyl(0.045, 0.045, 0.01, '#6b3a2a', 12); t.position.y = 0.051; g.add(c, t); g.position.set(0, -0.02, 0.07); return g; };
  const giftBox = () => { const g = makePresent('#d9453f', '#fff6df', 0.75); g.position.set(0, -0.03, 0.2); return g; };
  let snowmanDoneT = 90; const angelPatches = [];
  const snowball = makePairTask({
    id: 'snowball', dur: [12, 20], gap: 2.6,
    weight: (c) => (c.daylight > 0.45 && c.pI < 0.8 && !c.ch.skatesOn ? (c.kid ? 2.2 : 1.0) + c.lively * 2.5 : 0),
    partnerPick: (ch, w, br) => (br.forceTarget && !br.forceTarget.hidden && !br.forceTarget.dragged ? br.forceTarget : findPartner(w, ch, { maxDist: 16 })),
    enter(ch, w, br) { if (br.st.role !== 'partner') { br.st.phase = 0; br.st.t2 = 0; } },
    perform(dt, ch, other, w, br, leader) {
      const foe = leader ? other : ch;
      if (!leader) { ch.lookAtYaw(faceYaw(ch.root.position, other.root.position)); ch.pose = other.brain.st.phase === 0 && other.brain.task?.id === 'snowball' ? 'shrug' : 'idle'; return; }
      const st = br.st; st.t2 += dt; ch.lookAtYaw(faceYaw(ch.root.position, other.root.position));
      if (st.phase === 0) { ch.pose = 'crouch'; if (st.t2 > 2.1) { st.phase = 1; st.t2 = 0; ch.holdItem(makeBall('snow'), 'both'); } }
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

  // ---- watching the sky at night (clear nights only): someone is always out enjoying the world
  const stargaze = {
    id: 'stargaze', pose: 'idle', dur: [8, 15], outdoor: true, micro: false,
    weight: (c) => (c.nightness > 0.75 && c.pI < 0.6 ? 1.1 : 0),
    waypoints: (c, w) => { const p = w.randomPoint(); return p ? [p] : null; },
    enter(ch) { ch.lookAtYaw(ch.root.rotation.y + (Math.random() - 0.5)); },
    update(dt, ch, w, br) { ch.lookAtYaw(ch.root.rotation.y + Math.sin(ch.t * 0.4) * 0.5); if (Math.random() < 0.06) ch.pose = 'look'; },
  };

  // ---- a chopping block by the woodpile: someone splits logs and shares them out
  let stamP = undefined;
  const greetViewer = {
    id: 'greetViewer', pose: 'wave', dur: [2.4, 3.2], micro: false, travelPose: 'idle', speed: 1.5,
    weight: () => 0,                                                                 // invitation-only (world.viewerArrived)
    waypoints: (c, w, ch) => {                                   // greet from whichever porch side is really open
      for (const [dx, dz] of [[0, 1.2], [1.6, 1.2], [-1.6, 1.2], [2.4, 1.8], [-2.4, 1.8]]) {
        const q = { x: home.x + dx, z: home.z + dz };
        if (w.free(q)) return [{ ...q, yaw: Math.PI }];
      }
      const p = w.randomPoint(); return p ? [p] : null;
    },
    enter(ch) { ch.pose = 'wave'; },
    update(dt, ch, w) { ch.lookAtYaw(w.camYaw); },
    exit(ch) { ch.pose = 'idle'; },
  };
  const chopWood = {
    id: 'chopWood', spot: 'chop', pose: 'chop', dur: [9, 15], outdoor: true, micro: false,
    weight: (c) => (c.daylight > 0.25 && c.pI < 0.85 && !c.ch.skatesOn ? 1.6 + (c.ch.kid ? 1.4 : 0) : 0),
    enter(ch, w, br) { br.st.n = Math.floor(rnd(3, 6)); ch.holdItem(axeItem(), 'A'); },
    update(dt, ch, w, br) {
      ch.lookAtYaw(faceYaw(ch.root.position, { x: ch.root.position.x, z: ch.root.position.z - 1 }));
      br.st.hit = (br.st.hit || 0) + dt;
      if (br.st.hit > 1.6 && br.st.n > 0) {
        br.st.hit = 0; br.st.n--;
        for (let i = 0; i < 4; i++) world.fx.puff(ch.x + rnd(-0.3, 0.3), 0.5, ch.z + rnd(-0.3, 0.3), { color: '#d8b183', size: 0.07, grow: 0.9, life: 0.7, vy: 1.2, vx: rnd(-0.8, 0.8), opacity: 0.85, gravity: 1.5 });
      }
      if (br.st.n <= 0) { ch.pose = 'crouch'; br.timer = Math.min(br.timer ?? 9, 1.1); }
    },
    exit(ch, w, br) { ch.holdItem(null); ch.pose = 'idle'; if (Math.random() < 0.7) { ch.holdItem(chopLoad(), 'both'); ch.brain.forceNext = 'restock'; } },
  };
  // needs an axe and the split log props (placed near the stump so their world size is right)
  const chopLoad = () => { const g = cyl(0.06, 0.06, 0.42, '#8a5a36', 8); g.rotation.z = Math.PI / 2; g.position.set(0, -0.03, 0.16); return g; };
  const axeItem = () => { const g = new THREE.Group(); const h = cyl(0.03, 0.03, 0.6, '#8b5e3c', 8); g.add(h); const hd = rbox(0.14, 0.2, 0.05, '#9aa1ad', { r: 0.02 }); hd.position.y = 0.28; g.add(hd); g.rotation.z = 0.25; g.position.set(0, 0.1, 0.12); return g; };

  // the community activity library: data compiled into tasks (the recursive agent adds more over time)
  const libTasks = [];
  for (const def of LIBRARY) { try { libTasks.push(compileActivity(def, { THREE, shapes: { cyl, rbox }, spots, fxPuff: (x, y, z, n, color) => { for (let i = 0; i < n; i++) world.fx.puff(x + rnd(-0.3, 0.3), y, z + rnd(-0.3, 0.3), { color, size: 0.08, grow: 1.1, life: 1.0, vy: 0.8, opacity: 0.8 }); } })); } catch (e) { console.warn('[activities] skipped:', e.message); } }

  const tasks = [
    ...commonTasks(),
    ...village.tasks,
    ...evo.tasks,
    ...libTasks,
    projects.task,
    ...woods.tasks,
    greetViewer,
    chopWood,
    stargaze,
    { id: 'warm', spot: 'fireStand', pose: 'warm', dur: [9, 18], weight: (c) => (2.8 + c.nightness * 3.4 + (c.ch.nightOwl ? 12 : 0)) * fireCrowd(c.ch) * (c.ch.skatesOn ? 0.3 : 1) },
    { id: 'cocoa', spot: 'fireSeat', pose: 'cocoa', dur: [12, 24], item: mug, hand: 'A', weight: (c) => (2.4 + c.nightness * 2 + (c.ch.nightOwl ? 12 : 0)) * fireCrowd(c.ch) * (c.ch.skatesOn ? 0.3 : 1) },
    { id: 'snowman', spot: 'snowman', pose: 'crouch', dur: [14, 24], outdoor: true,
      weight: (c) => (c.daylight > 0.4 && snowman.progress > 0.05 && snowman.progress < 1 && c.pI < 0.85 && !c.ch.skatesOn ? (c.kid ? 4.5 : 1.6) : 0), // only once somebody has rolled a base
      enter(ch, w, br) { br.st = {}; },
      update(dt, ch, w, br) { snowman.set(snowman.progress + dt * 0.06); shuffleToward(ch, snowman.group.position, dt); patAt(ch, snowman.group.position, { r: 0.66, y: 0.7, amp: 0.06, rate: 4.6, lean: 0.5 }); if (snowman.progress >= 1 && !br.st.done) { br.st.done = true; snowmanDoneT = rnd(12, 24); ch.pose = 'cheer'; ch.say('star', 2); br.timer = Math.min(br.timer, 2.2); } } },
    { id: 'decorate', spot: 'tree', pose: 'decorate', dur: [8, 15], weight: (c) => (c.daylight > 0.3 && !c.ch.skatesOn ? 2.2 : 0) },
    { id: 'carry', pose: 'bow', travelPose: 'carry', dur: [2, 3], item: giftBox, hand: 'both',
      weight: (c) => (c.daylight > 0.3 && c.pI < 0.7 && !c.ch.skatesOn ? 1.8 : 0),
      waypoints: (c, w, ch) => { const s = w.claim('tree', ch); return s ? [{ x: home.x, z: home.z + 0.2 }, s] : null; } },
    { id: 'dance', pose: 'dance', dur: [4, 8], outdoor: true,
      weight: (c) => (c.kid ? 2.2 : 0.5) + (c.audience === 'kid' ? 2 : 0) + c.lively * 6, // a noisy room gets everyone dancing
      waypoints: (c, w) => { const p = freeRingPoint(w, FX, FZ, 3.6, 5.0); return p ? [p] : null; } },
    snowball.leader,
    { id: 'snowAngel', pose: 'angel', dur: [6, 10], micro: false, outdoor: true,
      weight: (c) => (c.daylight > 0.35 && c.pI < 0.85 && !c.ch.skatesOn ? (c.kid ? 1.8 : 0.9) : 0),
      waypoints: (c, w) => { const p = w.randomPoint(); return p ? [p] : null; },
      enter(ch) { const patch = ball(1, '#f6fafd', { ws: 18, hs: 10 }); patch.material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.5 }); patch.scale.set(0.75, 0.06, 1.05); patch.position.set(ch.x, 0.02, ch.z); patch.castShadow = false; group.add(patch); angelPatches.push({ mesh: patch, life: 30 }); },
      exit(ch) { ch.say('heart', 1.4); } },
  ];

  // where sky happenings are actually visible to this camera: on the back wall above the hills, or flying in front of the hills
  const SKY = { wallY: [1.9, 3.4], flyZ: -20.5, flyY: [4.4, 5.2], auroraY: 2.9, auroraH: 3.0 };
  const happenings = makeWinterEvents({ world, group, CX, CZ, TX, TZ, BACK_Z, OPEN_W, OPEN_H, gates, SKY });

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
    bounds: BOUNDS,
    precipMap: { rain: 'snow', snow: 'snow' },
    sky: { day: ['#9cc3dc', '#ffe2c0'], dusk: ['#c99aa4', '#ffc59a'], night: ['#141c44', '#34497e'] },
    lightMul: { hemi: 0.72, sun: 1.2, env: 0.45, ground: '#d9b89a' },
    props: { fire, snowman, pines, village, evo, cabin: cabinApi, setpieces, projects, woods, farLife }, tasks, get pois() { return [...poisStatic, ...evo.pois(), ...SLOTS.slice(0, Math.min(SLOTS.length, village.ledger.folk + 1)).map((sl) => poi(sl.x + 0.4, sl.z + 2.4, sl.x, sl.z)).filter((q) => Math.abs(q.x) <= BOUNDS.maxX - 0.4 && q.z <= BOUNDS.maxZ - 0.4)]; },
    onEnterHome: (ch, sleep) => village.hooks.onEnterHome(ch, sleep), onExitHome: (ch) => village.hooks.onExitHome(ch), pickCargo: (ch) => village.hooks.pickCargo(ch), events: happenings.events, onDirector: happenings.onDirector, happenings,
    groundY() { return 0; },
    cloudColor: '#fffdf8',
    outfits: {
      Mara: { top: '#d9453f', coat: '#b93a35', bottom: '#3a4a6b', shoe: '#5a3a2a', scarf: '#fff4d6', hat: { type: 'beanie', color: '#e8a86a', cuff: '#fff6e0' } },
      Kai:  { top: '#2f6f8f', coat: '#285d79', bottom: '#2d3142', shoe: '#4b3a2e', scarf: '#e8736a', hat: { type: 'beanie', color: '#4b5d73', cuff: '#e8e2d4' } },
      Nana: { top: '#8a5fb5', coat: '#76509d', bottom: '#3a3a4a', shoe: '#4b3a2e', scarf: '#ffe08a', hat: { type: 'santa', color: '#d9453f' } },
      Pip:  { top: '#f2a03d', coat: '#d98a2e', bottom: '#3b6ea5', shoe: '#c8553d', scarf: '#7bc4a4', hat: { type: 'beanie', color: '#e8736a', cuff: '#fff6e0' } },
      Juno: { top: '#4fb3a9', coat: '#3f9d93', bottom: '#3a4a6b', shoe: '#c8553d', scarf: '#f2c14e', hat: { type: 'beanie', color: '#9b6be0', cuff: '#fff6e0' } },
      Suki: { top: '#5aa7cf', coat: '#4a93b8', bottom: '#39485e', shoe: '#c9553d', scarf: '#ffe08a', hat: { type: 'beanie', color: '#f2c14e', cuff: '#fff6e0' } },
      Rudi: { top: '#a04f3f', coat: '#8a4335', bottom: '#31404f', shoe: '#4b3a2e', scarf: '#fff0d6', hat: { type: 'beanie', color: '#2f6f57', cuff: '#ffe08a' } },
      Bram: { top: '#d9a13f', coat: '#b9852f', bottom: '#413427', shoe: '#3a2d22', scarf: '#7bc4a4', hat: { type: 'beanie', color: '#b06fd0', cuff: '#fff6e0' } },
      Otto: { top: '#8a9a5b', coat: '#75854c', bottom: '#40342a', shoe: '#4b3a2e', scarf: '#fff0d6', hat: { type: 'beanie', color: '#d9453f', cuff: '#fff6e0' } },
      Vera: { top: '#b06fd0', coat: '#9a5cba', bottom: '#3a4a6b', shoe: '#c8553d', scarf: '#ffe08a', hat: { type: 'beanie', color: '#4b5d73', cuff: '#fff6e0' } },
      Milo: { top: '#4aa3df', coat: '#3d8fc9', bottom: '#39454e', shoe: '#5a3a2a', scarf: '#ffd28a', hat: { type: 'beanie', color: '#fff4d6', cuff: '#f2c14e' } },
      Ivy:  { top: '#f2b632', coat: '#d9a13f', bottom: '#33565e', shoe: '#c8553d', scarf: '#e8736a', hat: { type: 'beanie', color: '#7bc4a4', cuff: '#fff6e0' } },
    },
    // ---- camera: flatter than before, so we see the PEOPLE (their fronts and sides), not the tops of their heads ----
    view: { pos: [0, 40.0, 80.0], target: [0, 4.0, -3.0], frameW: OPEN_W, frameH: OPEN_H, fit: 'width', minAspect: 1.25 },
    stageZone: { x0: -17, x1: 17, z0: -3.5, z1: 7 },   // where villagers are biggest and sharpest: the scene director keeps moments going here
    sleepCap: 6,           // at most this many are ever in bed (or heading there): the rest keep the night shift going
    charScale: 0.68, toneMapping: 'neutral',   // the world doubles around them: same frame, half-size villagers
    fxVolume: { x0: -WORLD_W / 2 + 1, x1: WORLD_W / 2 - 1, z0: BACK_Z + 0.6, z1: FRONT_Z - 0.4, top: OPEN_H + 0.4 },
    noClouds: true, wallBg: '#1a2138',
    sunPos: () => [-26, 42, 30], sunTarget: [0, 1, -2], shadowExtent: 40,
    fogRange: { n0: 70, f0: 240, n1: 28, f1: 92 },
    update(dt, env) {
      for (const u of updaters) u(dt, env);
      happenings.update(dt, env);
      setpieces.update(dt, env);
      village.update(dt, env); evo.update(dt);
      const n = env.night;
      for (const m of glows) m.emissiveIntensity = 0.45 + n * 2.6;
      for (const m of villageGlow) m.emissiveIntensity = 0.5 + n * 2.0;
      for (const h of halos) h.material.opacity = n * 0.8;
      for (const tw of twinkle) tw.m.emissiveIntensity = 0.55 + (0.5 + 0.5 * Math.sin(env.t * 2.6 + tw.ph)) * (0.7 + n * 3.2);
      for (let i = angelPatches.length - 1; i >= 0; i--) { const a = angelPatches[i]; a.life -= dt; a.mesh.material.opacity = Math.min(0.5, (a.life / 30) * 0.6); if (a.life <= 0) { group.remove(a.mesh); angelPatches.splice(i, 1); } }
      if (snowman.progress >= 1) { snowmanDoneT -= dt; if (snowmanDoneT <= 0) village.commitFolk(); }   // it stays; the next one starts elsewhere
      const oc = cabinApi.occ; for (const m of windowMats) m.emissiveIntensity += oc * (0.9 + n * 0.9);
      for (const hh of made.winHalos) hh.material.opacity = Math.max(hh.material.opacity, oc * 0.5);
    },
    onBlow(s) {
      fire.blow(s);
      const sp = setpieces.state;
      if (s > 1.7 && sp.standing && !sp.anim && world.t >= sp.nextBlow - 400 && Math.random() < 0.5) setpieces.poke.collapse();  // a strong real gust may take the old shed early
    },
    onQuake() { for (const p of pines) { for (let i = 0; i < 2; i++) world.fx.puff(p.group.position.x + rnd(-0.4, 0.4), 2.4, p.group.position.z + rnd(-0.4, 0.4), { color: '#ffffff', size: 0.16, grow: 1.3, life: 1.6, vx: rnd(-0.3, 0.3), vy: -1.4, vz: rnd(-0.3, 0.3), opacity: 0.9, gravity: 2 }); } },
  };
}
