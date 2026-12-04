// The Victorian miniature town. The camera never moves, so the STATIC town is a pre-rendered plate (path-traced in Blender from this
// exact camera: three looks - day, dusk, night - plus a depth map and a layout file). The live world is drawn on top of it:
// villagers walk the streets, the fire burns, smoke rises, the clock tower shows the device's real local time. The plate's depth
// map is written into the depth buffer, so a villager who walks behind a house, a lamp or the church is hidden by it.
//
//   assets/victorian/{day,dusk,night}.jpg  beauty plates   depth.png  linear depth packed in R (high byte) + G (low byte)
//   assets/victorian/layout.json           footprints of everything solid, doors, chimneys, clock face, fire, and every SPOT where
//                                          somebody can do something (benches, ice, stalls, the tree...), all in Blender coordinates
// Blender (x, y forward, z up)  ->  engine (x, y up, -z):   ex = bx, ey = bz, ez = -by
import * as THREE from 'three';
import { makeFire, makeSnowman, makeBall } from './props.js';
import { commonTasks, commonMicros, arriveTask, makePairTask, findPartner } from './npc.js';
import { faceYaw } from './brain.js';
import { makeSetPieces } from './setpieces.js';
import { makeProjects } from './projects.js';
import LIBRARY from './activities-data.js';
import { compileActivity, PROPS } from './activities.js';
import { rbox, cyl, ball, rnd, pick, clamp, glowSprite } from './shapes.js';
import { CAST } from './characters.js';
import { makeTrampleMap, makeTrampleOverlay } from './snowmemory.js';
import { ritualMul } from './rituals.js';
import { makeArcState, tickArcs, arcOf, soupPhase, canBringSoup, noteBowl, bowlsToday, noteMeeting, lanternHung, ARCS } from './arcs.js';

export const STREET_Y = 0.05;                                        // the cobbles stand 5 cm above the (flat) snow: people walk on top of them
export const PLATE_CAM = { pos: [0, 17, 56], target: [0, 3.62, -10], frameW: 62.53, frameH: 35.17 };   // engine coordinates; matches the Blender camera + shift lens
let ASSETS = null;

/** Load the plates, depth map and layout once (the theme build itself is synchronous). */
export async function preloadVictorian(base = './assets/victorian/') {
  if (ASSETS) return ASSETS;
  const loader = new THREE.TextureLoader();
  const load = (f, srgb) => new Promise((res, rej) => loader.load(base + f, (t) => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = false;
    t.minFilter = t.magFilter = srgb ? THREE.LinearFilter : THREE.NearestFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; res(t);
  }, undefined, rej));
  const [day, dusk, night, depth, layout] = await Promise.all([load('day.jpg', true), load('dusk.jpg', true), load('night.jpg', true), load('depth.png', false), fetch(base + 'layout.json').then((r) => r.json())]);
  ASSETS = { day, dusk, night, depth, layout };
  return ASSETS;
}

const VERT = `varying vec2 vUv; uniform vec2 uScale;
void main() { vUv = position.xy * uScale * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FRAG = `precision highp float; varying vec2 vUv;
uniform sampler2D tDay, tDusk, tNight, tDepth; uniform vec3 uW; uniform float uNear, uFar, uBias; uniform vec3 uTint; uniform float uFog; uniform vec3 uFogCol; uniform float uCool;
void main() {
  vec3 c = texture2D(tDay, vUv).rgb * uW.x + texture2D(tDusk, vUv).rgb * uW.y + texture2D(tNight, vUv).rgb * uW.z;
  c = mix(c, uFogCol, uFog) * uTint;
  // blue hour: the shadows lean cool (the lamps, windows and fire stay warm because they are bright)
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c *= mix(vec3(1.0), vec3(0.84, 0.94, 1.16), uCool * (1.0 - smoothstep(0.03, 0.35, l)));
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * (1.6 / 255.0);   // dither: no banding in the sky
  vec4 d = texture2D(tDepth, vUv);
  float v = d.r + d.g / 255.0;
  float z = uNear + v * (uFar - uNear) + uBias;
  gl_FragColor = vec4(c, 1.0);
  gl_FragDepth = clamp((1.0 - uNear / z) / (1.0 - uNear / uFar), 0.0, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const sstep = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const toEngine = (p) => ({ x: p.x, z: -p.y });

/** A weathered little shed, live: the gust that takes it down and the villagers who raise it again are real (src/setpieces.js). */
function makeShed(x, z) {
  const c = new THREE.Group(); c.position.set(x, STREET_Y, z); c.rotation.y = 0.5; c.scale.setScalar(1.15);
  const WH = 1.9;
  const walls = rbox(2.4, WH, 2.2, '#a3744a', { r: 0.1 }); walls.position.y = WH / 2; c.add(walls);
  for (let i = 0; i < 5; i++) { const lg = cyl(0.08, 0.08, 2.46, i % 2 ? '#9a6238' : '#aa7143', 12); lg.rotation.z = Math.PI / 2; lg.position.set(0, 0.2 + i * 0.4, 1.1); c.add(lg); }
  const tri = new THREE.Shape(); tri.moveTo(-1.5, 0); tri.lineTo(1.5, 0); tri.lineTo(0, 1.2); tri.closePath();
  const geo = new THREE.ExtrudeGeometry(tri, { depth: 2.7, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 3 }); geo.translate(0, 0, -1.35);
  const roof = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#8f6a4a', roughness: 0.9 })); roof.position.y = WH; roof.castShadow = roof.receiveShadow = true; c.add(roof);
  const slope = Math.atan2(1.2, 1.5), slen = Math.hypot(1.5, 1.2);
  for (const sgn of [1, -1]) { const sn = rbox(slen + 0.1, 0.24, 2.9, '#f4f8ff', { r: 0.1 }); sn.rotation.z = -sgn * slope; sn.position.set(sgn * 0.75, WH + 0.66, 0); c.add(sn); }
  const door = rbox(0.8, 1.35, 0.08, '#6b4630', { r: 0.03 }); door.position.set(0, 0.68, 1.12); c.add(door);
  return { x, z, group: c, scale: 1.15, logCount: 6 };
}

export function buildVictorian(world) {
  const { day, dusk, night, depth, layout } = ASSETS || (() => { throw new Error('victorian: call preloadVictorian() first'); })();
  const group = new THREE.Group(), updaters = [];

  // ------------------------------------------------------------------ the plate (full-screen quad that also writes depth)
  const plateMat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true, transparent: false, fog: false,   // (GL writes depth only while the depth test is ON; AlwaysDepth = always pass, still write)
    uniforms: { tDay: { value: day }, tDusk: { value: dusk }, tNight: { value: night }, tDepth: { value: depth }, uW: { value: new THREE.Vector3(0, 1, 0) }, uScale: { value: new THREE.Vector2(1, 1) },
      uNear: { value: world.persp.near }, uFar: { value: world.persp.far }, uBias: { value: 0.07 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uFog: { value: 0 }, uCool: { value: 0 }, uFogCol: { value: new THREE.Vector3(0.7, 0.75, 0.85) } },
  });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), plateMat); plate.frustumCulled = false; plate.renderOrder = -1000; plate.matrixAutoUpdate = false;
  group.add(plate);
  // a floor that only shows shadows, so villagers (and what they carry) shadow the plate's cobbles and snow
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 190), new THREE.ShadowMaterial({ opacity: 0.5, color: '#1b2140', depthWrite: false }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, STREET_Y, -38); floor.receiveShadow = true; floor.renderOrder = -900; floor.material.polygonOffset = true; floor.material.polygonOffsetFactor = -2; floor.material.polygonOffsetUnits = -2;
  group.add(floor);

  // ------------------------------------------------------------------ what is solid (from the Blender scene)
  const obstacles = [];
  for (const r of layout.rects) obstacles.push({ type: 'rect', x0: r.x0, x1: r.x1, z0: -r.y1, z1: -r.y0 });
  for (const c of layout.circles) { const p = toEngine(c); obstacles.push({ type: 'circle', x: p.x, z: p.z, r: c.r }); }

  // ------------------------------------------------------------------ snow that remembers (paths wear in where people walk; snowfall smooths them away; kept between visits)
  const dir = world.director, VIC = (dir.state.vic ||= { angels: [], folk: [], lantern: 0 });
  const trample = makeTrampleMap();
  for (const s of layout.slabs || []) trample.block(s[0], s[2], -s[3], -s[1]);
  for (const r of layout.rects) trample.block(r.x0 - 0.1, r.x1 + 0.1, -r.y1 - 0.1, -r.y0 + 0.1);
  if (layout.pond) trample.blockEllipse(layout.pond.x, -layout.pond.y, layout.pond.rx, layout.pond.ry);
  const trampleView = makeTrampleOverlay(trample); group.add(trampleView.mesh);
  const TKEY = 'mw-trample-v1';
  try { const raw = typeof localStorage !== 'undefined' && localStorage.getItem(TKEY); if (raw) { const j = JSON.parse(raw); trample.decode(j.b, Math.max(0, (Date.now() - j.t) / 1000)); } } catch { /* first visit, or storage blocked */ }
  let tAcc = 0, tShow = 0, tSave = 0;
  updaters.push((dt, env) => {
    for (const c of world.characters) { if (c.hidden) continue; const p = c.root.position; if (p.y > 0.2) continue; trample.stamp(p.x, p.z, dt * (c.moving ? 0.6 : 0.1) * (c.skatesOn ? 0.1 : 1)); }
    tAcc += dt; tShow += dt; tSave += dt;
    if (tAcc > 0.5) { trample.decay(tAcc, env.precipKind === 'snow' ? env.precipI : 0); tAcc = 0; }
    if (tShow > 0.5) { tShow = 0; trampleView.upload(); trampleView.setNight(env.night); }
    if (tSave > 30) { tSave = 0; try { localStorage.setItem(TKEY, JSON.stringify({ t: Date.now(), b: trample.encode() })); } catch { /* storage full or blocked */ } }
  });

  // ------------------------------------------------------------------ the spots the plate was built around (benches, ice, stalls, the tree...)
  const S = {};
  for (const s of layout.spots) {
    const p = toEngine(s), o = { x: p.x, z: p.z };
    if (s.fx != null) o.yaw = faceYaw(o, { x: s.fx, z: -s.fy });
    if (s.seat) o.y = s.seat + STREET_Y; else if (s.kind === 'sledSpot') o.y = 0.3 + STREET_Y;
    (S[s.kind] ||= []).push(o);
  }

  // ------------------------------------------------------------------ fire (live): same flames/halo/light as everywhere else, in the plate's fire ring
  const FP = toEngine(layout.fire), FS = 1.45;              // flames sized to the plate's log ring (the ring is built at 1.7: a town bonfire)
  const fire = makeFire(); fire.group.position.set(FP.x, 0, FP.z); fire.group.scale.setScalar(FS);
  for (const c of fire.group.children.slice(0, 12)) fire.group.remove(c);                                  // the plate already has the ring of stones and the logs
  const poolMats = []; fire.group.traverse((o) => { if (o.isMesh && o.geometry?.type === 'PlaneGeometry') { poolMats.push(o.material); o.material.color.set('#ff6412'); } });
  // the flames: slightly see-through so the light behind them shows (hard opaque tongues read as paper cutouts)
  fire.group.traverse((o) => { if (o.isMesh && o.material?.isMeshBasicMaterial && !o.material.map && o.geometry?.type === 'LatheGeometry') { o.material.transparent = true; o.material.opacity = 0.86; o.material.depthWrite = false; } });
  fire.group.position.y = STREET_Y; group.add(fire.group); updaters.push(fire.update);
  // the flames light the people around them (the plate carries the pool on the cobbles; this is for the villagers and flickers)
  const fireGlow = new THREE.PointLight('#ff7a2a', 0, 15, 1.4); fireGlow.position.set(FP.x, STREET_Y + 1.1, FP.z); group.add(fireGlow);
  updaters.push((dt, env) => { const fl = 0.86 + 0.09 * Math.sin(env.t * 13.1) + 0.05 * Math.sin(env.t * 29.7); fireGlow.intensity = (fire.lit ? 1 : 0) * Math.min(1, fire.fuel * 1.4) * (26 + env.night * 40) * fl; });
  updaters.push(() => { for (const m of poolMats) m.opacity *= 0.5; });                                    // the live firelight pool lies over the plate's baked one: half strength
  // embers: a few tiny sparks lifting off the fire, irregular
  let emberT = 0;
  updaters.push((dt, env) => { if (!fire.lit) return; emberT -= dt; if (emberT > 0) return; emberT = rnd(0.25, 0.7); world.fx.puff(FP.x + rnd(-0.2, 0.2), STREET_Y + 0.5 * FS, FP.z + rnd(-0.2, 0.2), { color: pick(['#ffb347', '#ff8a2a', '#ffd27a']), size: 0.035, grow: 0.3, life: rnd(1.2, 2.2), vx: rnd(-0.25, 0.25) + env.wind * 0.6, vy: rnd(0.7, 1.3), vz: rnd(-0.25, 0.25), opacity: 0.95, gravity: -0.05 }); });
  // the lanterns glow (the plate has the lit glass; this is the halo the eye adds around a small bright thing)
  const lampList = layout.circles.filter((c) => c.name.startsWith('lamp'));
  const lampGlow = lampList.map((c) => { const p = toEngine(c), g = glowSprite('#ffb866', 2.6); g.position.set(p.x, 2.48 + STREET_Y, p.z + 0.3); group.add(g); return g; });
  updaters.push((dt, env) => { const o = clamp(0.06 + env.night * 0.95 + (env.night > 0.15 && env.night < 0.85 ? 0.12 : 0), 0, 1); for (const g of lampGlow) g.material.opacity = o * 0.8; });
  // lamp light on the villagers who walk past (the plate already carries the lamps' light on the ground): a few real lights, the ones nearest the middle of the action
  const lampLights = [];
  for (const c of lampList.filter((c) => c.y > -4 && c.y < 36).sort((a, b) => Math.hypot(a.x, a.y - 6) - Math.hypot(b.x, b.y - 6)).slice(0, 8)) {
    const p = toEngine(c); const l = new THREE.PointLight('#ffb35c', 0, 11, 1.5); l.position.set(p.x, 2.4, p.z); group.add(l); lampLights.push(l);
  }

  // ------------------------------------------------------------------ the clock (live, the device's own local time)
  const ck = layout.clock, ckPos = new THREE.Vector3(ck.x, ck.z, -ck.y), ckYaw = Math.atan2(ck.nx, -ck.ny);
  const clockG = new THREE.Group(); clockG.position.copy(ckPos); clockG.rotation.y = ckYaw; group.add(clockG);
  const handMat = new THREE.MeshBasicMaterial({ color: '#2a2530' });
  const mkHand = (len, wid, z) => { const g = new THREE.BoxGeometry(wid, len, 0.04 * ck.scale); g.translate(0, len / 2 - 0.04, 0); const m = new THREE.Mesh(g, handMat); m.position.z = z; const piv = new THREE.Group(); piv.add(m); clockG.add(piv); return piv; };
  const hourHand = mkHand(0.45 * ck.scale, 0.075 * ck.scale, 0.1 * ck.scale), minHand = mkHand(0.68 * ck.scale, 0.05 * ck.scale, 0.13 * ck.scale);
  const hub = new THREE.Mesh(new THREE.SphereGeometry(0.07 * ck.scale, 10, 8), new THREE.MeshBasicMaterial({ color: '#d9a441' })); hub.position.z = 0.14 * ck.scale; clockG.add(hub);
  const tickClock = () => {
    const d = new Date(), m = d.getMinutes() + d.getSeconds() / 60, h = (d.getHours() % 12) + m / 60;
    hourHand.rotation.z = -(h / 12) * Math.PI * 2; minHand.rotation.z = -(m / 60) * Math.PI * 2;
  };
  tickClock();
  const wrap = (v, m) => ((v % m) + m) % m;
  const clock = { read: () => ({ hour: Math.floor(wrap(-hourHand.rotation.z / (Math.PI * 2) * 12, 12)), min: wrap(-minHand.rotation.z / (Math.PI * 2) * 60, 60) }) };

  // ------------------------------------------------------------------ chimney smoke: a few at a time, irregular
  const chims = layout.chimneys.map((c) => ({ x: c.x, y: c.z, z: -c.y, on: false, left: rnd(3, 150), gap: 0 }));
  let smoking = 0;
  updaters.push((dt, env) => {
    for (const h of chims) {
      h.left -= dt;
      if (h.left <= 0) { if (h.on) { h.on = false; smoking--; h.left = rnd(60, 300); } else if (smoking < 5) { h.on = true; smoking++; h.left = rnd(30, 120); h.gap = 0; } else h.left = rnd(15, 60); }
      if (!h.on) continue;
      h.gap -= dt; if (h.gap > 0) continue; h.gap = rnd(1.4, 3.6);
      world.fx.puff(h.x, h.y, h.z, { color: '#e9edf5', size: 0.3, grow: 3.2, life: 4.6, vx: 0.1 + env.wind * 0.8, vy: 0.5, vz: 0, opacity: 0.4 + env.night * 0.06, gravity: -0.03 });
    }
  });

  // ------------------------------------------------------------------ where people stand, sit, sleep and leave
  const faceTo = (from, to) => faceYaw(from, to);
  const house = layout.doors.map((d) => ({ ...d, p: toEngine(d) }));
  const homeDoor = house.find((d) => d.house === layout.home) || house[0];
  const outward = (d) => Math.atan2(d.fx, -d.fy);                                           // the way a person faces when leaving the door
  const stepOut = (d, k) => ({ x: d.p.x + d.fx * k, z: d.p.z - d.fy * k });
  const hp = stepOut(homeDoor, 0.2);
  const home = { x: hp.x, z: hp.z, yaw: outward(homeDoor), shared: true };
  const fireStand = [], ringN = 8;
  for (let i = 0; i < ringN; i++) { const a = (i / ringN) * Math.PI * 2 + 0.2, p = { x: FP.x + Math.cos(a) * 1.55, z: FP.z + Math.sin(a) * 1.55 }; fireStand.push({ ...p, yaw: faceTo(p, FP) }); }
  const clockLook = [{ x: -6.8, z: -33.2 }, { x: -10.0, z: -34.4 }, { x: -12.6, z: -33.0 }, { x: -4.4, z: -32.4 }, { x: -2.6, z: -28.0 }].map((p) => ({ ...p, yaw: faceTo(p, ckPos) }));
  const spots = { home: [home], fireStand, fireSeat: S.fireSeat || [], clockLook, parkBench: S.parkBench || [], skateBench: S.skateBench || [], iceFish: S.iceFish || [], pondEdge: S.pondEdge || [],
    tree: S.tree || [], birdFeeder: S.birdFeeder || [], stall: S.stall || [], well: S.well || [], snowman: S.snowman || [], sledSpot: S.sledSpot || [] };

  const P = layout.pond, pondAt = { x: P.x, z: -P.y }, onIce = (x, z) => ((x - pondAt.x) / (P.rx + 0.15)) ** 2 + ((z - pondAt.z) / (P.ry + 0.15)) ** 2 < 1;
  const pois = [...fireStand.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw })), ...clockLook.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw })), ...spots.pondEdge, ...spots.stall, ...spots.well, ...spots.tree,
    ...house.map((d) => { const p = stepOut(d, 0.8); return { x: p.x, z: p.z, yaw: outward(d) }; }),
    ...[-2.4, 2.4].flatMap((x) => [8, -6, -18, -26, -38, -50].map((z) => ({ x, z, yaw: pick([0, Math.PI / 2, -Math.PI / 2, Math.PI]) })))].filter((q) => q.x !== undefined);

  const W = layout.walk, BOUNDS = { minX: W[0], maxX: W[1], minZ: -W[3], maxZ: -W[2] };
  const gates = [
    { id: 'front', approach: { x: 1.0, z: BOUNDS.maxZ - 1.2 }, edge: { x: 1.0, z: BOUNDS.maxZ + 4.5 }, far: { x: 1.0, z: BOUNDS.maxZ + 12 } },
    { id: 'far', approach: { x: -1.0, z: BOUNDS.minZ + 1.2 }, edge: { x: -1.0, z: BOUNDS.minZ - 8 }, far: { x: -1.0, z: BOUNDS.minZ - 20 } },
  ];
  const walkways = [{ axis: 'z', x0: 0.2, x1: 1.8, z0: BOUNDS.maxZ - 1.5, z1: BOUNDS.maxZ + 14 }, { axis: 'z', x0: -1.8, x1: -0.2, z0: BOUNDS.minZ - 22, z1: BOUNDS.minZ + 1.5 }];

  // ------------------------------------------------------------------ live set pieces: the snow folk, the old shed, skating, marshmallows
  const shedAt = S.shed?.[0] || { x: -30.5, z: -26.5 };
  const shed = makeShed(shedAt.x, shedAt.z); group.add(shed.group); obstacles.push({ type: 'rect', x0: shed.x - 1.9, x1: shed.x + 1.9, z0: shed.z - 1.9, z1: shed.z + 1.9 });
  const AT_FIRE = new Set(['warm', 'cocoa', 'stokeFire', 'roast']);
  const fireCrowd = (me) => (world.characters.filter((o) => o !== me && !o.hidden && AT_FIRE.has(o.brain.task?.id)).length >= 5 ? 0.1 : 1);
  const setpieces = makeSetPieces({ world, group, obstacles, pond: { x: pondAt.x, z: pondAt.z, rx: P.rx, rz: P.ry }, benchAt: null, fireAt: { x: FP.x, z: FP.z }, shed, trail: () => {}, fireCrowd });

  const folk = spots.snowman.map((s) => { const sm = makeSnowman(); sm.group.position.set(s.x, STREET_Y, s.z); sm.group.rotation.y = -0.45; sm.group.scale.setScalar(1.45); sm.group.visible = false; group.add(sm.group); sm.set(0); updaters.push(sm.update);
    return { sm, x: s.x, z: s.z, ob: null, doneAt: 0 }; });
  folk.forEach((f, i) => { const sv = VIC.folk[i]; if (sv && sv.p >= 1 && Date.now() - sv.t < 36 * 3600 * 1000) { f.sm.group.visible = true; f.sm.set(1); f.doneAt = world.t; f.ob = { type: 'circle', x: f.x, z: f.z, r: 0.74 }; obstacles.push(f.ob); } });
  const saveFolk = () => { folk.forEach((f, i) => { VIC.folk[i] = { p: f.sm.progress >= 1 ? 1 : 0, t: Date.now() }; }); dir.dirty = true; };
  const snowmanTask = {
    id: 'snowman', pose: 'crouch', dur: [14, 24], outdoor: true, micro: false,
    weight: (c) => (c.daylight > 0.4 && c.pI < 0.85 && !c.ch.skatesOn && folk.some((f) => f.sm.progress < 1) ? (c.kid ? 3.4 : 1.4) : 0),
    waypoints: (c, w, ch, br) => {
      const f = folk.filter((q) => q.sm.progress < 1 && !q.by).sort((a, b) => Math.hypot(a.x - ch.x, a.z - ch.z) - Math.hypot(b.x - ch.x, b.z - ch.z))[0]; if (!f) return null;
      f.by = ch; br.st.folk = f; const p = { x: f.x + 0.95, z: f.z + 0.85 }; return [{ ...p, yaw: faceYaw(p, f) }];
    },
    enter(ch, w, br) { const f = br.st.folk; if (!f) { br.endTask(); return; } f.sm.group.visible = true; if (!f.ob) { f.ob = { type: 'circle', x: f.x, z: f.z, r: 0.74 }; obstacles.push(f.ob); } },
    update(dt, ch, w, br) {
      const f = br.st.folk; if (!f) return;
      f.sm.set(f.sm.progress + dt * 0.06); ch.lookAtYaw(faceYaw(ch.root.position, f));
      if (f.sm.progress >= 1 && !br.st.done) { br.st.done = true; f.doneAt = world.t; saveFolk(); ch.pose = 'cheer'; ch.say('star', 2); br.timer = Math.min(br.timer ?? 9, 2.2); }
    },
    exit(ch, w, br) { if (br.st.folk) br.st.folk.by = null; },
  };
  // a finished snow-person stays for a while, then the sun (and the next game) takes it
  updaters.push(() => { for (const f of folk) if (f.sm.progress >= 1 && world.t - f.doneAt > 420 && !f.by) { f.sm.set(0); f.sm.group.visible = false; saveFolk(); if (f.ob) { const i = obstacles.indexOf(f.ob); if (i >= 0) obstacles.splice(i, 1); f.ob = null; } } });

  // ------------------------------------------------------------------ over several days the village raises a greenhouse, then a gazebo, on open ground in the front meadow
  const keepOpen = [{ x: 0, z: 6, r: 9 }, { x: 0, z: -20, r: 5 }, ...spots.snowman.map((s) => ({ x: s.x, z: s.z, r: 3.2 })), ...spots.sledSpot.map((s) => ({ x: s.x, z: s.z, r: 2.6 })), { x: -15, z: 10.5, r: 3.4 }, { x: 14, z: 8.5, r: 3 }, { x: 0.5, z: -6, r: 5 }];
  const projects = makeProjects({ world, group, obstacles, updaters, avoid: keepOpen, scan: { x0: -21, x1: 21, z0: 2.5, z1: 12.5, sep: 14 } });

  // ------------------------------------------------------------------ story arcs (soup for a neighbour, a lantern on the bench) - persisted, told only by props and poses
  const ARCSTATE = (dir.state.arcs = makeArcState(dir.state.arcs));
  const today = () => dir.state.days || 0;
  const doorStep = stepOut(homeDoor, 1.15), stepYaw = outward(homeDoor);
  const bowlStack = new THREE.Group(); bowlStack.position.set(doorStep.x, STREET_Y, doorStep.z); group.add(bowlStack);
  const stepLamp = new THREE.Group(); { const lb = cyl(0.09, 0.1, 0.2, '#3a3f4d', 8); lb.position.y = 0.1; const gl = glowSprite('#ffb866', 1.3); gl.position.y = 0.32; stepLamp.add(lb, gl); stepLamp.userData.glow = gl; stepLamp.position.set(doorStep.x + 0.35, STREET_Y, doorStep.z + 0.75); stepLamp.visible = false; group.add(stepLamp); }
  const showBowls = (n) => { while (bowlStack.children.length > n) bowlStack.remove(bowlStack.children[bowlStack.children.length - 1]); while (bowlStack.children.length < n) { const k = bowlStack.children.length, b = new THREE.Group(); const bowl = cyl(0.19, 0.14, 0.16, '#b86a4a', 14), cloth = ball(0.19, '#f7f1e4', { ws: 12, hs: 8 }); cloth.scale.set(1, 0.55, 1); cloth.position.y = 0.12; b.add(bowl, cloth); b.position.set((k % 2) * 0.42 - 0.2, 0.08 + Math.floor(k / 2) * 0.22, (k % 3 - 1) * 0.12); bowlStack.add(b); } };
  const sickBram = () => { const a = arcOf(ARCSTATE, 'soup'); return a && soupPhase(a, today()) === 'sick' ? a : null; };
  let lastArcDay = -1, lanternMesh = null;
  const hangLantern = () => {
    if (lanternMesh || !spots.parkBench.length) return; const b = spots.parkBench[0];
    const g = new THREE.Group(), post = cyl(0.045, 0.055, 2.2, '#2d3340', 8); post.position.y = 1.1; const lamp = rbox(0.28, 0.36, 0.28, '#ffd27a', { r: 0.06, material: new THREE.MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false }) }); lamp.position.y = 2.3;
    const halo = glowSprite('#ffb866', 3.2); halo.position.y = 2.3; g.add(post, lamp, halo); g.position.set(b.x + 1.1, STREET_Y, b.z + 0.2); g.userData.halo = halo; group.add(g); lanternMesh = g;
  };
  const arcTick = () => {
    const d = today(); if (d === lastArcDay) return; lastArcDay = d;
    const r = tickArcs(ARCSTATE, d, Math.random);
    for (const id of r.finished) { if (id === 'soup') { showBowls(0); stepLamp.visible = false; } if (id === 'lantern') VIC.lantern = d + 8; }
    dir.dirty = true;
  };
  updaters.push((dt, env) => {
    arcTick();
    const sa = sickBram(); stepLamp.visible = !!sa; if (sa) { showBowls(Math.min(6, sa.count || 0)); stepLamp.userData.glow.material.opacity = 0.35 + env.night * 0.6; }
    const la = arcOf(ARCSTATE, 'lantern'); if ((la && lanternHung(la)) || VIC.lantern >= today()) hangLantern(); else if (lanternMesh) { group.remove(lanternMesh); lanternMesh = null; }
    if (lanternMesh) lanternMesh.userData.halo.material.opacity = 0.2 + env.night * 0.8;
    // the last day of the soup story: Bram is up, and everybody who helped goes to the fire
    const a2 = arcOf(ARCSTATE, 'soup'); if (a2 && soupPhase(a2, today()) === 'recover' && !a2.recovered) {
      a2.recovered = true; dir.dirty = true; const bram = world.characters.find((c) => c.name === 'Bram');
      if (bram && !bram.hidden) bram.brain.reactTo('cheer');
      for (const c of world.characters) if (!c.hidden && (a2.gave[c.name] != null || c.name === 'Bram')) c.brain.forceNext = c.name === 'Bram' ? 'cocoa' : 'warm';
    }
  });
  const bowlItem = () => { const g = new THREE.Group(), bowl = cyl(0.14, 0.1, 0.12, '#b86a4a', 12), cloth = ball(0.14, '#f7f1e4', { ws: 10, hs: 8 }); cloth.scale.set(1, 0.55, 1); cloth.position.y = 0.09; g.add(bowl, cloth); g.position.set(0, 0.0, 0.22); return g; };
  const arcTasks = [
    { id: 'convalesce', spot: 'home', hide: true, dur: [150, 260], micro: false, weight: (c) => (c.ch.name === 'Bram' && sickBram() ? 95 : 0) },
    { id: 'bringSoup', errand: true, pose: 'bow', travelPose: 'carry', dur: [2.6, 3.6], item: bowlItem, hand: 'both', outdoor: true, micro: false,
      weight: (c) => { const a = sickBram(); return a && c.daylight > 0.3 && c.pI < 0.85 && !c.ch.skatesOn && canBringSoup(a, c.ch.name, today()) ? 45 : 0; },
      waypoints: () => [{ x: doorStep.x, z: doorStep.z + 0.3, yaw: stepYaw + Math.PI, tol: 0.35 }],
      enter(ch) { const a = sickBram(); if (a) { noteBowl(a, ch.name, today()); a.count = (a.count || 0) + 1; for (let i = 0; i < 4; i++) world.fx.puff(doorStep.x + rnd(-0.2, 0.2), 0.5 + rnd(0, 0.3), doorStep.z + rnd(-0.2, 0.2), { color: '#ffffff', size: 0.1, grow: 1.0, life: 1.4, vy: 0.5, opacity: 0.6 }); dir.dirty = true; } ch.holdItem(null); },
      exit(ch) { ch.pose = 'idle'; } },
    { id: 'benchTalk', spot: 'parkBench', pose: 'sit', dur: [18, 30], outdoor: true, micro: false,
      weight: (c) => { const a = arcOf(ARCSTATE, 'lantern'); return a && !lanternHung(a) && ARCS.lantern.cast.includes(c.ch.name) && c.daylight > 0.3 && c.pI < 0.6 ? 30 : 0; },
      waypoints: (c, w, ch) => { const other = world.characters.find((o) => o !== ch && ARCS.lantern.cast.includes(o.name) && !o.hidden); const seats = spots.parkBench.filter((s) => w.spotClear(s, ch));
        const near = other && seats.filter((s) => Math.hypot(s.x - other.root.position.x, s.z - other.root.position.z) < 2.2)[0]; const s = near || seats[Math.floor(Math.random() * seats.length)]; return s ? [s] : null; },
      update(dt, ch, w, br) { br.st.t = (br.st.t || 0) + dt; const a = arcOf(ARCSTATE, 'lantern'), other = world.characters.find((o) => o !== ch && ARCS.lantern.cast.includes(o.name));
        if (a && other && !br.st.met && br.st.t > 6 && other.brain.task?.id === 'benchTalk' && Math.hypot(other.x - ch.x, other.z - ch.z) < 2.6) { br.st.met = true; noteMeeting(a, today()); dir.dirty = true; ch.say('heart', 1.6); } } },
  ];

  // ------------------------------------------------------------------ tasks
  const mug = () => { const g = new THREE.Group(); g.add(cyl(0.055, 0.05, 0.1, '#fffaf0', 12)); g.position.set(0, -0.02, 0.07); return g; };
  const bookItem = () => PROPS.storyBook(THREE, { cyl, rbox });
  const libTasks = [];
  for (const def of LIBRARY) { try { libTasks.push(compileActivity(def, { THREE, shapes: { cyl, rbox }, spots, fxPuff: (x, y, z, n, color) => { for (let i = 0; i < n; i++) world.fx.puff(x + rnd(-0.3, 0.3), y, z + rnd(-0.3, 0.3), { color, size: 0.08, grow: 1.1, life: 1.0, vy: 0.8, opacity: 0.8 }); } })); } catch (e) { console.warn('[activities] skipped:', e.message); } }
  const dayish = (c) => (c.daylight > 0.3 && c.pI < 0.8 && !c.ch.skatesOn);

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
  const angelPatches = [];
  for (const a of VIC.angels) { const age = (Date.now() - a.t) / 1000; if (age > 3600) continue; const patch = ball(1, '#f6fafd', { ws: 18, hs: 10 }); patch.material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.4 }); patch.scale.set(0.75, 0.06, 1.05); patch.position.set(a.x, STREET_Y + 0.02, a.z); patch.castShadow = false; group.add(patch); angelPatches.push({ mesh: patch, life: 3600 - age }); }
  const tasks = [
    ...commonTasks(),
    ...libTasks,
    ...setpieces.tasks,
    projects.task,
    ...arcTasks,
    { id: 'warm', spot: 'fireStand', pose: 'warm', dur: [9, 18], weight: (c) => (2.4 + c.nightness * 3.2 + (c.ch.nightOwl ? 10 : 0)) * fireCrowd(c.ch) * (c.ch.skatesOn ? 0.3 : 1) },
    { id: 'cocoa', spot: 'fireSeat', pose: 'cocoa', dur: [12, 24], item: mug, hand: 'A', weight: (c) => (1.8 + c.nightness * 1.6 + (c.ch.nightOwl ? 8 : 0)) * fireCrowd(c.ch) * (c.ch.skatesOn ? 0.3 : 1) },
    { id: 'readClock', spot: 'clockLook', pose: 'look', dur: [5, 9], outdoor: true, weight: (c) => (c.daylight > 0.2 ? 1.1 : 0.5) * (c.ch.skatesOn ? 0.2 : 1),
      enter(ch, w, br) { br.st.t = 0; }, update(dt, ch, w, br) { br.st.t += dt; ch.lookAtYaw(faceTo(ch.root.position, ckPos)); ch.lookPitch = 0.3 + Math.sin(br.st.t * 0.6) * 0.06; if (br.st.t > 2.4 && !br.st.chk) { br.st.chk = true; ch.pose = 'checkWatch'; } },
      exit(ch) { ch.lookPitch = 0; ch.lookAtYaw(null); ch.pose = 'idle'; } },
    { id: 'parkSit', spot: 'parkBench', pose: 'sit', dur: [14, 28], outdoor: true, weight: (c) => (c.pI < 0.6 && !c.ch.skatesOn ? (c.daylight > 0.2 ? 1.7 : 0.6) : 0) },
    { id: 'parkRead', spot: 'parkBench', pose: 'read', item: bookItem, hand: 'A', dur: [16, 30], outdoor: true, weight: (c) => (c.pI < 0.5 && c.daylight > 0.35 && !c.ch.skatesOn ? 1.2 : 0) },
    { id: 'watchPond', spot: 'pondEdge', pose: 'look', dur: [8, 15], outdoor: true, weight: (c) => (c.pI < 0.7 && !c.ch.skatesOn ? 1.3 : 0),
      update(dt, ch) { ch.lookAtYaw(faceTo(ch.root.position, pondAt)); } },
    { id: 'browse', spot: 'stall', pose: 'look', dur: [7, 14], outdoor: true, weight: (c) => (c.daylight > 0.3 && c.pI < 0.7 && !c.ch.skatesOn ? 2.2 : 0),
      update(dt, ch, w, br) { br.st.t = (br.st.t || 0) + dt; const s = br.wps?.[br.wps.length - 1]; if (s?.yaw != null) ch.lookAtYaw(s.yaw); if (br.st.t > 4 && !br.st.bow) { br.st.bow = true; ch.pose = 'bow'; } } },
    { id: 'sled', spot: 'sledSpot', pose: 'sit', dur: [10, 18], outdoor: true, weight: (c) => (c.daylight > 0.3 && c.pI < 0.7 && !c.ch.skatesOn ? (c.kid ? 2.4 : 0.8) : 0), exit(ch) { ch.say('star', 1.2); } },
    { id: 'wellChat', spot: 'well', pose: 'idle', dur: [6, 12], outdoor: true, weight: (c) => (c.daylight > 0.25 && c.pI < 0.7 && !c.ch.skatesOn ? 0.9 : 0) },
    { id: 'decorate', spot: 'tree', pose: 'decorate', dur: [8, 15], weight: (c) => (c.daylight > 0.25 && c.pI < 0.85 && !c.ch.skatesOn ? 2.0 : 0) },
    snowmanTask,
    { id: 'dance', pose: 'dance', dur: [4, 8], outdoor: true, weight: (c) => (c.kid ? 2.2 : 0.5) + (c.audience === 'kid' ? 2 : 0) + c.lively * 6,
      waypoints: (c, w) => { for (let i = 0; i < 12; i++) { const a = rnd(0, 6.28), r = rnd(3.2, 5.2), p = { x: FP.x + Math.cos(a) * r, z: FP.z + Math.sin(a) * r }; if (w.free(p)) return [p]; } return null; } },
    snowball.leader,
    { id: 'snowAngel', pose: 'angel', dur: [6, 10], micro: false, outdoor: true, weight: (c) => (c.daylight > 0.35 && c.pI < 0.85 && !c.ch.skatesOn ? (c.kid ? 1.8 : 0.9) : 0),
      waypoints: (c, w) => { const p = w.randomPoint(); return p ? [p] : null; },
      enter(ch) { const patch = ball(1, '#f6fafd', { ws: 18, hs: 10 }); patch.material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.5 }); patch.scale.set(0.75, 0.06, 1.05); patch.position.set(ch.x, STREET_Y + 0.02, ch.z); patch.castShadow = false; group.add(patch); angelPatches.push({ mesh: patch, life: 3600 }); VIC.angels.push({ x: ch.x, z: ch.z, t: Date.now() }); if (VIC.angels.length > 12) VIC.angels.shift(); dir.dirty = true; },
      exit(ch) { ch.say('heart', 1.4); } },
    { id: 'stargaze', pose: 'idle', dur: [8, 15], outdoor: true, micro: false, weight: (c) => (c.nightness > 0.75 && c.pI < 0.6 ? 1.1 : 0),
      waypoints: (c, w) => { const p = w.randomPoint(); return p ? [p] : null; },
      enter(ch) { ch.lookAtYaw(ch.root.rotation.y + (Math.random() - 0.5)); }, update(dt, ch) { ch.lookAtYaw(ch.root.rotation.y + Math.sin(ch.t * 0.4) * 0.5); if (Math.random() < 0.06) ch.pose = 'look'; } },
    { id: 'greetViewer', pose: 'wave', dur: [2.4, 3.2], micro: false, travelPose: 'idle', speed: 1.5, weight: () => 0,
      waypoints: (c, w) => { for (const [x, z] of [[1.0, 6.4], [-1.6, 6.0], [3.0, 5.0], [-0.6, 3.6], [4.4, 6.2]]) if (w.free({ x, z })) return [{ x, z, yaw: 0 }]; const p = w.randomPoint(); return p ? [p] : null; },
      enter(ch) { ch.pose = 'wave'; }, update(dt, ch, w) { ch.lookAtYaw(w.camYaw); }, exit(ch) { ch.pose = 'idle'; } },
  ];

  // ------------------------------------------------------------------ rituals on the wall clock: habits that belong to a time of day or a day of the week
  const rightNow = () => world.director.nowFn();
  for (const t of tasks) { if (typeof t.weight !== 'function') continue; const w0 = t.weight; t.weight = function (c, ...rest) { const base = w0.call(t, c, ...rest); return base > 0 ? base * ritualMul(c.ch.name, c.ch.kid, t.id, rightNow()) : base; }; }

  // ------------------------------------------------------------------ the time of day: which plate shows
  const weights = (d) => { if (d >= 0.5) { const t = sstep((d - 0.5) / 0.5); return [t, 1 - t, 0]; } const t = sstep(d / 0.5); return [0, t, 1 - t]; };
  const fitPlate = () => {                                                                   // the screen may be any shape: crop the plate like the camera crops the world
    const a = world.camera.aspect, ar = PLATE_CAM.frameW / PLATE_CAM.frameH;
    plateMat.uniforms.uScale.value.set(a >= ar ? 1 : a / ar, a >= ar ? ar / a : 1);
  };
  world.onResizeTheme = fitPlate;

  const update = (dt, env) => {
    for (const u of updaters) u(dt, env);
    setpieces.update(dt, env);
    const d = 1 - env.night, w3 = weights(d); plateMat.uniforms.uW.value.set(w3[0], w3[1], w3[2]); plateMat.uniforms.uCool.value = w3[1] * 0.12 + w3[2] * 0.2;
    const wx = world.weather, dark = clamp((wx.clouds || 0) * 0.22 + (wx.intensity || 0) * (wx.precip !== 'none' ? 0.2 : 0), 0, 0.4);
    const fl = (env.flash || 0) * 0.9; plateMat.uniforms.uTint.value.set(1 - dark + fl, 1 - dark + fl, 1 - dark * 0.7 + fl); plateMat.uniforms.uFog.value = clamp((wx.fog || 0) * 0.55, 0, 0.7);
    const fc = d > 0.5 ? [0.82, 0.86, 0.92] : d > 0.2 ? [0.48, 0.44, 0.58] : [0.12, 0.15, 0.3]; plateMat.uniforms.uFogCol.value.set(fc[0], fc[1], fc[2]);
    const n = env.night; for (const l of lampLights) l.intensity = clamp(n * 1.4 + (d > 0.15 && d < 0.55 ? 0.6 : 0), 0, 1.6) * 7;
    for (let i = angelPatches.length - 1; i >= 0; i--) { const a = angelPatches[i]; a.life -= dt; a.mesh.material.opacity = Math.min(0.5, (a.life / 600) * 0.5); if (a.life <= 0) { group.remove(a.mesh); angelPatches.splice(i, 1); } }
    tickClock();
  };

  const O = (top, coat, bottom, scarf, hat, hatCol, cuff) => ({ top, coat, bottom, shoe: '#4b3a2e', scarf, hat: { type: hat, color: hatCol, cuff } });
  const outfits = {
    Mara: O('#8a2f3e', '#7f2f3a', '#3a3f55', '#f0c64a', 'top', '#2b2b36', '#e8c05a'), Kai: O('#3f5f7f', '#355373', '#4b3f38', '#c8d6e6', 'beanie', '#6b4a33', '#d9453f'),
    Nana: O('#8a8f9a', '#767b86', '#4b3f38', '#a8454b', 'beanie', '#a8454b', '#f1e6c9'), Pip: O('#c9833a', '#b5732f', '#3a3f55', '#4f7fb0', 'beanie', '#d9453f', '#fff1c9'),
    Juno: O('#3f8f86', '#357a72', '#4b3f38', '#f1d98a', 'top', '#2b2b36', '#d9453f'), Suki: O('#4a7f5f', '#3f6f52', '#3a3f55', '#e8d0e8', 'beanie', '#7a3f6a', '#f1c3d6'),
    Rudi: O('#6a5a46', '#5a4c3a', '#3a3f55', '#b04a52', 'beanie', '#c9833a', '#f1e6c9'), Bram: O('#5b4a7f', '#4d3f6d', '#3a3f55', '#d9b04a', 'top', '#2b2b36', '#c9833a'),
    Otto: O('#7f5a2f', '#6d4c27', '#3a3f55', '#c8d6e6', 'top', '#3a2c28', '#e8c05a'), Vera: O('#7a3f6a', '#6a345b', '#3a3f55', '#f1d98a', 'beanie', '#e8c05a', '#fff6e0'),
    Milo: O('#3f7f9a', '#356f87', '#4b3f38', '#f0c64a', 'beanie', '#d9453f', '#fff6e0'), Ivy: O('#c9833a', '#b5732f', '#3a3f55', '#4a7f5f', 'beanie', '#4a7f5f', '#fff6e0'),
    Hugo: O('#6a4a35', '#5a3f2d', '#3a3f55', '#e8d0a0', 'top', '#3a2c28', '#c9833a'), Elsie: O('#b5527a', '#a24468', '#3a3f55', '#f1e6c9', 'beanie', '#6a4aa0', '#fff6e0'), Tilly: O('#4f8fc0', '#3f7aa8', '#4b3f38', '#f0c64a', 'beanie', '#d9453f', '#fff6e0'),
    Wren: O('#4a8a5a', '#3f764d', '#3a3f55', '#d9b04a', 'beanie', '#e8c05a', '#fff6e0'), Fenn: O('#8a6a3a', '#755830', '#3a3f55', '#c8d6e6', 'top', '#2b2b36', '#e8c05a'), Dot: O('#a85a9a', '#934b85', '#4b3f38', '#f1d98a', 'beanie', '#f1c3d6', '#fff6e0'),
  };
  const cast = [...CAST,
    { name: 'Hugo', kid: false, skin: '#e0a878', hair: '#2a1d14', hairStyle: 'short' }, { name: 'Elsie', kid: false, skin: '#f3cfae', hair: '#8a5a2a', hairStyle: 'bun' }, { name: 'Tilly', kid: true, skin: '#f2c8a0', hair: '#4a2a1a', hairStyle: 'long' },
    { name: 'Wren', kid: false, skin: '#a8714a', hair: '#1a1410', hairStyle: 'short' }, { name: 'Fenn', kid: false, skin: '#e8b890', hair: '#9a9a9f', hairStyle: 'short' }, { name: 'Dot', kid: true, skin: '#f0c4a0', hair: '#6a3a1a', hairStyle: 'bun' }];

  return {
    id: 'victorian', name: 'Victorian town', group, obstacles, spots, gates, walkways, arriveTask, pois, tasks,
    micros: [...commonMicros(),
      { id: 'shiver', dur: [1.8, 2.6], pose: 'shiver', moving: true, weight: (c) => 0.9 + c.nightness * 1.6 },
      { id: 'blowHands', dur: [1.6, 2.4], pose: 'blowHands', moving: false, weight: (c) => 0.7 + c.nightness * 1.8 },
      { id: 'sneeze', dur: [1.1, 1.5], pose: 'sneeze', moving: true, weight: () => 0.5 },
      { id: 'brushSnow', dur: [1.6, 2.2], pose: 'scratch', moving: true, weight: (c) => (c.pI > 0.3 ? 1.6 : 0.5),
        enter(ch, w) { for (let i = 0; i < 3; i++) w.fx.puff(ch.x + rnd(-0.2, 0.2), 1.3 + rnd(0, 0.3), ch.z + rnd(-0.2, 0.2), { color: '#ffffff', size: 0.1, grow: 0.6, life: 1.3, vy: -0.5, vx: rnd(-0.2, 0.2), opacity: 0.9, gravity: 1.6 }); } }],
    pathfind: true, trampleAt: (x, z) => trample.at(x, z), bounds: BOUNDS, focus: { minZ: -52, maxZ: 12 }, precipMap: { rain: 'rain', snow: 'snow' },   // what the sky over the viewer is doing is what falls here: rain is rain, snow is snow
    splashZones: [{ x0: -3.4, x1: 3.4, z0: -62, z1: 8, y: STREET_Y + 0.02, w: 0.5 }, { x0: -12, x1: 12, z0: -16, z1: 4, y: STREET_Y + 0.02, w: 0.5 }, { x0: -30, x1: 30, z0: -50, z1: 6, y: 0.03, w: 0.3 }],
    sky: { day: ['#6fa8e8', '#fff0d8'], dusk: ['#3a58b8', '#ffa05c'], night: ['#0a1148', '#27305e'] },
    lightMul: { hemi: 0.5, sun: 0.8, env: 0.3, ground: '#8f9cc4' },
    props: { fire, home, clock, setpieces, folk, shed, projects, trample, arcs: ARCSTATE, bowlStack, stepLamp }, events: [], groundY() { return STREET_Y; }, cloudColor: '#f4f7fb', outfits,
    onEnterHome: undefined, onExitHome: undefined,
    view: { pos: PLATE_CAM.pos, target: PLATE_CAM.target, frameW: PLATE_CAM.frameW, frameH: PLATE_CAM.frameH, cover: true },
    cast, stageZone: { x0: -22, x1: 22, z0: -26, z1: 12 }, sleepCap: 8, charScale: 0.92, toneMapping: 'none',
    fxVolume: { x0: -38, x1: 38, z0: -84, z1: 12, top: 26, density: 3.6, flake: 2.2, rainW: 2.6, rainL: 1.5 }, noClouds: true, wallBg: '#0a1148',
    outlineMul: 0.9, outlineColor: '#1a2040', blobMul: 1.9,       // a fine dark line: the plate behind is rich enough that a pale rim only reads as a sticker edge
    sunPos: () => [-26, 38, 14], sunTarget: [0, 0, -22], shadowExtent: 42, fogRange: { n0: 400, f0: 900, n1: 400, f1: 900 },
    postCfg: { sat: 1.0, contrast: 1.0, bloom: 0.45, threshold: 0.78, maxBlur: 2.0, falloff: 0.42, focusPad: 0.03 },
    update,
    onBlow(s) { fire.blow(s); const sp = setpieces.state; if (s > 1.7 && sp.standing && !sp.anim && Math.random() < 0.5) setpieces.poke.collapse(); },   // a strong real gust may take the old shed early
    onQuake() {},
  };
}
