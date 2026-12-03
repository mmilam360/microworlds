// The Victorian miniature town. The camera never moves, so the STATIC town is a pre-rendered plate (path-traced in Blender from this
// exact camera: three looks - day, dusk, night - plus a depth map and a layout file). The live world is drawn on top of it:
// villagers walk the street, the fire burns, smoke rises, the clock tower shows the device's real local time. The plate's depth
// map is written into the depth buffer, so a villager who walks behind a house, a lamp or the church is hidden by it.
//
//   assets/victorian/{day,dusk,night}.jpg  beauty plates   depth.png  linear depth packed in R (high byte) + G (low byte)
//   assets/victorian/layout.json           footprints of everything solid, doors, chimneys, clock face, fire (Blender x, y, z)
// Blender (x, y forward, z up)  ->  engine (x, y up, -z):   ex = bx, ey = bz, ez = -by
import * as THREE from 'three';
import { makeFire } from './props.js';
import { commonTasks, commonMicros, arriveTask } from './npc.js';
import { faceYaw } from './brain.js';
import { rbox, cyl, ball, rnd, pick, clamp, glowSprite } from './shapes.js';

export const STREET_Y = 0.15;                                        // the cobbles are a slab that stands 0.15 above the snow: people walk on top of it
export const PLATE_CAM = { pos: [1.6, 5.0, 19.0], target: [-0.4, 2.2, -15.0], frameW: 29.14, frameH: 16.39 };   // engine coordinates; matches Blender camera + shift lens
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
  // a floor that only shows shadows, so villagers (and what they carry) shadow the plate's cobbles
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 100), new THREE.ShadowMaterial({ opacity: 0.5, color: '#1b2140', depthWrite: false }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, STREET_Y, -30); floor.receiveShadow = true; floor.renderOrder = -900; floor.material.polygonOffset = true; floor.material.polygonOffsetFactor = -2; floor.material.polygonOffsetUnits = -2;
  group.add(floor);

  // ------------------------------------------------------------------ what is solid (from the Blender scene)
  const obstacles = [];
  for (const r of layout.rects) obstacles.push({ type: 'rect', x0: r.x0, x1: r.x1, z0: -r.y1, z1: -r.y0 });
  for (const c of layout.circles) { const p = toEngine(c); obstacles.push({ type: 'circle', x: p.x, z: p.z, r: c.r }); }

  // ------------------------------------------------------------------ fire (live): same flames/halo/light as everywhere else, in the plate's fire ring
  const FP = toEngine(layout.fire), FS = 1.3;               // flames sized to the plate's log ring (the ring is built at 1.3), not to the old box
  const fire = makeFire(); fire.group.position.set(FP.x, 0, FP.z); fire.group.scale.setScalar(FS);
  for (const c of fire.group.children.slice(0, 12)) fire.group.remove(c);                                  // the plate already has the ring of stones and the logs
  const poolMats = []; fire.group.traverse((o) => { if (o.isMesh && o.geometry?.type === 'PlaneGeometry') { poolMats.push(o.material); o.material.color.set('#ff6412'); } });
  // the flames: slightly see-through so the light behind them shows (hard opaque tongues read as paper cutouts)
  fire.group.traverse((o) => { if (o.isMesh && o.material?.isMeshBasicMaterial && !o.material.map && o.geometry?.type === 'LatheGeometry') { o.material.transparent = true; o.material.opacity = 0.86; o.material.depthWrite = false; } });   // the live firelight pool lies over the plate's baked one: half strength, and it breathes
  fire.group.position.y = STREET_Y; group.add(fire.group); updaters.push(fire.update);
  // the flames light the people around them (the plate carries the pool on the cobbles; this is for the villagers and flickers)
  const fireGlow = new THREE.PointLight('#ff7a2a', 0, 15, 1.4); fireGlow.position.set(FP.x, STREET_Y + 1.1, FP.z); group.add(fireGlow);
  updaters.push((dt, env) => { const fl = 0.86 + 0.09 * Math.sin(env.t * 13.1) + 0.05 * Math.sin(env.t * 29.7); fireGlow.intensity = (fire.lit ? 1 : 0) * Math.min(1, fire.fuel * 1.4) * (26 + env.night * 40) * fl; });

  updaters.push(() => { for (const m of poolMats) m.opacity *= 0.5; });
  // embers: a few tiny sparks lifting off the fire, irregular
  let emberT = 0;
  updaters.push((dt, env) => { if (!fire.lit) return; emberT -= dt; if (emberT > 0) return; emberT = rnd(0.25, 0.7); world.fx.puff(FP.x + rnd(-0.2, 0.2), STREET_Y + 0.5 * FS, FP.z + rnd(-0.2, 0.2), { color: pick(['#ffb347', '#ff8a2a', '#ffd27a']), size: 0.035, grow: 0.3, life: rnd(1.2, 2.2), vx: rnd(-0.25, 0.25) + env.wind * 0.6, vy: rnd(0.7, 1.3), vz: rnd(-0.25, 0.25), opacity: 0.95, gravity: -0.05 }); });
  // the lanterns glow (the plate has the lit glass; this is the halo the eye adds around a small bright thing)
  const lampGlow = layout.circles.filter((c) => c.name.startsWith('lamp') && c.y > -4 && c.y < 40).map((c) => { const p = toEngine(c), g = glowSprite('#ffb866', 1.9); g.position.set(p.x, 2.48 + STREET_Y, p.z + 0.3); group.add(g); return g; });
  updaters.push((dt, env) => { const o = clamp(0.06 + env.night * 0.95 + (env.night > 0.15 && env.night < 0.85 ? 0.12 : 0), 0, 1); for (const g of lampGlow) g.material.opacity = o * 0.8; });
  // lamp light for the villagers (the plate already carries the lamps' light on the ground)
  const lampLights = [];
  for (const c of layout.circles.filter((c) => c.name.startsWith('lamp')).filter((c) => c.y > -4 && c.y < 14)) {
    const p = toEngine(c); const l = new THREE.PointLight('#ffb35c', 0, 9, 1.5); l.position.set(p.x, 2.4, p.z); group.add(l); lampLights.push(l);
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

  // ------------------------------------------------------------------ chimney smoke: a couple at a time, irregular
  const chims = layout.chimneys.map((c) => ({ x: c.x, y: c.z, z: -c.y, on: false, left: rnd(3, 150), gap: 0 }));
  let smoking = 0;
  updaters.push((dt, env) => {
    for (const h of chims) {
      h.left -= dt;
      if (h.left <= 0) { if (h.on) { h.on = false; smoking--; h.left = rnd(60, 300); } else if (smoking < 3) { h.on = true; smoking++; h.left = rnd(30, 120); h.gap = 0; } else h.left = rnd(15, 60); }
      if (!h.on) continue;
      h.gap -= dt; if (h.gap > 0) continue; h.gap = rnd(1.4, 3.6);
      world.fx.puff(h.x, h.y, h.z, { color: '#e9edf5', size: 0.22, grow: 2.8, life: 4.6, vx: 0.1 + env.wind * 0.8, vy: 0.5, vz: 0, opacity: 0.36 + env.night * 0.06, gravity: -0.03 });
    }
  });

  // ------------------------------------------------------------------ where people stand, sit, sleep and leave
  const faceTo = (from, to) => faceYaw(from, to);
  const house = layout.doors.map((d) => ({ ...d, p: toEngine(d) }));
  const leftDoors = house.filter((d) => d.x < 0).sort((a, b) => a.y - b.y), rightDoors = house.filter((d) => d.x > 0).sort((a, b) => a.y - b.y);
  const homeDoor = leftDoors[0] || house[0];
  const outward = (d) => Math.atan2(d.fx, -d.fy);                                           // the way a person faces when leaving the door
  const stepOut = (d, k) => ({ x: d.p.x + d.fx * k, z: d.p.z - d.fy * k });
  const hp = stepOut(homeDoor, 0.2);
  const home = { x: hp.x, z: hp.z, yaw: outward(homeDoor), shared: true };
  const fireStand = [], ringN = 8;
  for (let i = 0; i < ringN; i++) { const a = (i / ringN) * Math.PI * 2 + 0.2, p = { x: FP.x + Math.cos(a) * 1.55, z: FP.z + Math.sin(a) * 1.55 }; fireStand.push({ ...p, yaw: faceTo(p, FP) }); }
  const benches = layout.circles.filter((c) => c.name.startsWith('bench')).map((c) => ({ ...toEngine(c), y: c.y }));
  const fireSeat = [];
  for (const b of benches) { const toward = { x: b.x < 0 ? -1 : 1 }; for (const k of [-0.42, 0.42]) fireSeat.push({ x: b.x, z: b.z + k, y: 0.42, yaw: Math.atan2(toward.x, 0) }); }
  const clockLook = [{ x: -2.8, z: -20.5 }, { x: 0.4, z: -24.5 }, { x: -3.2, z: -27 }, { x: 2.4, z: -16 }].map((p) => ({ ...p, yaw: faceTo(p, ckPos) }));
  const spots = { home: [home], fireStand, fireSeat, clockLook };

  const pois = [...fireStand.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw })), ...clockLook.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw })),
    ...house.map((d) => { const p = stepOut(d, 0.7); return { x: p.x, z: p.z, yaw: outward(d) }; }),
    ...[-2.6, 2.6].flatMap((x) => [-3, -12, -18, -26].map((z) => ({ x, z, yaw: pick([0, Math.PI / 2, -Math.PI / 2]) })))];

  const gates = [
    { id: 'front', approach: { x: 1.2, z: -2.2 }, edge: { x: 1.2, z: 4.4 }, far: { x: 1.2, z: 9.8 } },
    { id: 'far', approach: { x: -1.4, z: -30 }, edge: { x: -1.4, z: -46 }, far: { x: -1.4, z: -74 } },
  ];
  const walkways = [{ axis: 'z', x0: 0.4, x1: 2.0, z0: -3.2, z1: 11.5 }, { axis: 'z', x0: -2.2, x1: -0.6, z0: -75, z1: -31 }];
  const BOUNDS = { minX: -5.4, maxX: 5.4, minZ: -33.5, maxZ: 1.4 };

  // ------------------------------------------------------------------ tasks (the village-specific ones live here)
  const mug = () => { const g = new THREE.Group(); g.add(cyl(0.055, 0.05, 0.1, '#fffaf0', 12)); g.position.set(0, -0.02, 0.07); return g; };
  const tasks = [
    ...commonTasks(),
    { id: 'warm', spot: 'fireStand', pose: 'warm', dur: [9, 18], weight: (c) => 2.4 + c.nightness * 3.2 + (c.ch.nightOwl ? 10 : 0) },
    { id: 'cocoa', spot: 'fireSeat', pose: 'cocoa', dur: [12, 24], item: mug, hand: 'A', weight: (c) => 1.8 + c.nightness * 1.6 + (c.ch.nightOwl ? 8 : 0) },
    { id: 'readClock', spot: 'clockLook', pose: 'look', dur: [5, 9], outdoor: true,
      weight: (c) => (c.daylight > 0.2 ? 1.1 : 0.5),
      enter(ch, w, br) { br.st.t = 0; }, update(dt, ch, w, br) { br.st.t += dt; ch.lookAtYaw(faceTo(ch.root.position, ckPos)); ch.lookPitch = 0.3 + Math.sin(br.st.t * 0.6) * 0.06; if (br.st.t > 2.4 && !br.st.chk) { br.st.chk = true; ch.pose = 'checkWatch'; } },
      exit(ch) { ch.lookPitch = 0; ch.lookAtYaw(null); ch.pose = 'idle'; } },
    { id: 'greetViewer', pose: 'wave', dur: [2.4, 3.2], micro: false, travelPose: 'idle', speed: 1.5, weight: () => 0,
      waypoints: (c, w) => { for (const [x, z] of [[0.4, -1.2], [-1.6, -1.6], [2.2, -1.0], [-0.6, -2.4]]) if (w.free({ x, z })) return [{ x, z, yaw: 0 }]; const p = w.randomPoint(); return p ? [p] : null; },
      enter(ch) { ch.pose = 'wave'; }, update(dt, ch, w) { ch.lookAtYaw(w.camYaw); }, exit(ch) { ch.pose = 'idle'; } },
  ];

  // ------------------------------------------------------------------ the time of day: which plate shows
  const weights = (d) => { if (d >= 0.5) { const t = sstep((d - 0.5) / 0.5); return [t, 1 - t, 0]; } const t = sstep(d / 0.5); return [0, t, 1 - t]; };
  const fitPlate = () => {                                                                   // the screen may be any shape: crop the plate like the camera crops the world
    const a = world.camera.aspect, ar = PLATE_CAM.frameW / PLATE_CAM.frameH;
    plateMat.uniforms.uScale.value.set(a >= ar ? 1 : a / ar, a >= ar ? ar / a : 1);
  };
  world.onResizeTheme = fitPlate;

  const update = (dt, env) => {
    for (const u of updaters) u(dt, env);
    const d = 1 - env.night, w3 = weights(d); plateMat.uniforms.uW.value.set(w3[0], w3[1], w3[2]); plateMat.uniforms.uCool.value = w3[1] * 0.12 + w3[2] * 0.2;
    const wx = world.weather, dark = clamp((wx.clouds || 0) * 0.22 + (wx.intensity || 0) * (wx.precip !== 'none' ? 0.2 : 0), 0, 0.4);
    const fl = (env.flash || 0) * 0.9; plateMat.uniforms.uTint.value.set(1 - dark + fl, 1 - dark + fl, 1 - dark * 0.7 + fl); plateMat.uniforms.uFog.value = clamp((wx.fog || 0) * 0.55, 0, 0.7);
    const fc = d > 0.5 ? [0.82, 0.86, 0.92] : d > 0.2 ? [0.48, 0.44, 0.58] : [0.12, 0.15, 0.3]; plateMat.uniforms.uFogCol.value.set(fc[0], fc[1], fc[2]);
    const n = env.night; for (const l of lampLights) l.intensity = clamp(n * 1.4 + (d > 0.15 && d < 0.55 ? 0.6 : 0), 0, 1.6) * 7;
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
  };

  return {
    id: 'victorian', name: 'Victorian town', group, obstacles, spots, gates, walkways, arriveTask, pois, tasks,
    micros: [...commonMicros(),
      { id: 'shiver', dur: [1.8, 2.6], pose: 'shiver', moving: true, weight: (c) => 0.9 + c.nightness * 1.6 },
      { id: 'blowHands', dur: [1.6, 2.4], pose: 'blowHands', moving: false, weight: (c) => 0.7 + c.nightness * 1.8 },
      { id: 'sneeze', dur: [1.1, 1.5], pose: 'sneeze', moving: true, weight: () => 0.5 }],
    bounds: BOUNDS, focus: { minZ: -28, maxZ: 4.0 }, precipMap: { rain: 'rain', snow: 'snow' },   // what the sky over the viewer is doing is what falls here: rain is rain, snow is snow
    splashZones: [{ x0: -3.4, x1: 3.4, z0: -30, z1: -1, y: STREET_Y + 0.02, w: 0.7 }, { x0: -9, x1: 9, z0: -34, z1: 1, y: 0.03, w: 0.3 }],
    sky: { day: ['#6fa8e8', '#fff0d8'], dusk: ['#3a58b8', '#ffa05c'], night: ['#0a1148', '#27305e'] },
    lightMul: { hemi: 0.5, sun: 0.8, env: 0.3, ground: '#8f9cc4' },
    props: { fire, home, benches, clock }, events: [], groundY() { return STREET_Y; }, cloudColor: '#f4f7fb', outfits,
    view: { pos: PLATE_CAM.pos, target: PLATE_CAM.target, frameW: PLATE_CAM.frameW, frameH: PLATE_CAM.frameH, cover: true },
    stageZone: { x0: -4.5, x1: 4.5, z0: -16, z1: 1 }, sleepCap: 6, charScale: 0.72, toneMapping: 'none',
    fxVolume: { x0: -9, x1: 9, z0: -36, z1: 3, top: 14 }, noClouds: true, wallBg: '#0a1148',
    outlineMul: 0.7, outlineColor: '#1a2040', blobMul: 1.5,       // a fine dark line: the plate behind is rich enough that a pale rim only reads as a sticker edge
    sunPos: () => [-16, 22, 6], sunTarget: [0, 0, -9], shadowExtent: 17, fogRange: { n0: 400, f0: 900, n1: 400, f1: 900 },
    postCfg: { sat: 1.0, contrast: 1.0, bloom: 0.5, threshold: 0.78, maxBlur: 3.0, falloff: 0.34, focusPad: 0.02 },
    update,
    onBlow(s) { fire.blow(s); },
    onQuake() {},
  };
}
