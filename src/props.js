// Reusable scenery props + unified Blender 5.3 GLB prop catalog (`assets/props/town-props.glb`).
// Each scenery maker returns { group, update(dt, env), ...hooks }.
// Prop catalog shares GPU BufferGeometries and flat Principled materials across all instances so
// Fire TV draw calls and memory stay flat even when multiple happenings & chores run simultaneously.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { rbox, ball, cyl, cone, mat, glowSprite, clamp, damp } from './shapes.js';

// ---------------------------------------------------------------------------
// Unified Blender 5.3 Craft & Village Prop Registry
// ---------------------------------------------------------------------------
const PROP_LIB = new Map();       // name -> source THREE.Mesh or THREE.Mesh[]
const TINT_MAT_CACHE = new Map(); // hex -> shared MeshStandardMaterial for tintable paint surfaces
let _propsPromise = null;
let _propsLoaded = false;

/** Metadata for every Blender prop in assets/props/town-props.glb (grip, default carry hand, scale, two-hand IK). */
export const PROP_META = Object.freeze({
  // Painting & Renovation
  paint_can:        { kind: 'staged', hand: 'A',    scale: 1.0,  tintable: true,  carryOff: [0, -0.22, 0.08], gripOffset: [0, 0.35, 0] },
  paint_brush:      { kind: 'tool',   hand: 'A',    scale: 1.0,  tintable: true },
  step_ladder:      { kind: 'staged', hand: 'both', scale: 1.0,  carryOff: [0.50, 0, 0.12], carryRot: [0, 0, Math.PI / 2], rungs: [0.32, 0.64, 0.96] },
  extension_ladder: { kind: 'staged', hand: 'both', scale: 1.0,  carryOff: [0.70, 0, 0.14], carryRot: [0, 0, Math.PI / 2], rungs: [0.35, 0.70, 1.05, 1.40] },
  drop_cloth:       { kind: 'staged', hand: 'both', scale: 1.0,  carryOff: [0, -0.04, 0.08] },
  toolbox:          { kind: 'staged', hand: 'A',    scale: 1.0,  carryOff: [0, -0.26, 0.08], gripOffset: [0, 0.29, 0] },
  hammer:           { kind: 'tool',   hand: 'A',    scale: 1.05 },
  hand_saw:         { kind: 'tool',   hand: 'A',    scale: 1.05 },
  timber_plank:     { kind: 'carry',  hand: 'both', scale: 1.0,  carryOff: [0, 0.0, 0.06] },
  // Town Upkeep & Winter Street Care
  snow_shovel:      { kind: 'tool',   hand: 'A',    scale: 1.05, twoHand: true },
  push_broom:       { kind: 'tool',   hand: 'A',    scale: 1.05, twoHand: true },
  garden_rake:      { kind: 'tool',   hand: 'A',    scale: 1.05, twoHand: true },
  chimney_brush:    { kind: 'tool',   hand: 'A',    scale: 1.05, twoHand: true },
  wheelbarrow:      { kind: 'staged', hand: 'both', scale: 1.0 },
  oil_can:          { kind: 'tool',   hand: 'A',    scale: 1.05 },
  brass_lantern:    { kind: 'tool',   hand: 'A',    scale: 1.05 },
  watering_can:     { kind: 'staged', hand: 'A',    scale: 1.0,  carryOff: [0, -0.22, 0.08], gripOffset: [0, 0.35, 0] },
  wood_bucket:      { kind: 'staged', hand: 'A',    scale: 1.0,  carryOff: [0, -0.24, 0.08], gripOffset: [0, 0.39, 0] },
  // Daily Life, Community, Sport & Visitors
  market_basket:    { kind: 'carry',  hand: 'both', scale: 1.0,  carryOff: [0, -0.06, 0.14] },
  wrapped_parcel:   { kind: 'carry',  hand: 'both', scale: 1.0,  carryOff: [0, -0.04, 0.12] },
  firewood_bundle:  { kind: 'carry',  hand: 'both', scale: 1.0,  carryOff: [0, -0.04, 0.14] },
  enamel_mug:       { kind: 'tool',   hand: 'A',    scale: 1.15 },
  kettle:           { kind: 'staged', hand: 'A',    scale: 1.05, carryOff: [0, -0.20, 0.08] },
  clipboard_ledger: { kind: 'tool',   hand: 'A',    scale: 1.05 },
  doctor_bag:       { kind: 'tool',   hand: 'A',    scale: 1.05 },
  bouquet:          { kind: 'tool',   hand: 'A',    scale: 1.10 },
  chalk_box:        { kind: 'tool',   hand: 'A',    scale: 1.10 },
  lute:             { kind: 'tool',   hand: 'A',    scale: 1.05 },
  rolling_hoop:     { kind: 'staged', hand: 'A',    scale: 1.0 },
  kite:             { kind: 'staged', hand: 'A',    scale: 1.0 },
  jump_rope:        { kind: 'tool',   hand: 'A',    scale: 1.10 },
  picnic_loaf:      { kind: 'tool',   hand: 'A',    scale: 1.10 },
  mail_sack:        { kind: 'tool',   hand: 'A',    scale: 1.05 },
  laundry_basket:   { kind: 'carry',  hand: 'both', scale: 1.0,  carryOff: [0, -0.06, 0.14] },
  folded_tarp:      { kind: 'carry',  hand: 'both', scale: 1.0,  carryOff: [0, -0.04, 0.12] },
  tug_rope:         { kind: 'staged', hand: 'both', scale: 1.0 },
  camera_tripod:    { kind: 'staged', hand: 'both', scale: 1.0 },
  travel_trunk:     { kind: 'staged', hand: 'both', scale: 1.0 },
  football:         { kind: 'staged', hand: 'A',    scale: 1.05 },
  puppet_booth:     { kind: 'staged', hand: 'both', scale: 1.0 },
  crystal_table:    { kind: 'staged', hand: 'both', scale: 1.0 },
  dog_prop:         { kind: 'staged', hand: 'both', scale: 1.0 },
});

export function propsLoaded() { return _propsLoaded; }
export function propNames() { return [...PROP_LIB.keys()]; }
export function propLibraryStats() {
  let tris = 0;
  const mats = new Set();
  for (const entry of PROP_LIB.values()) {
    const meshes = Array.isArray(entry) ? entry : [entry];
    for (const m of meshes) {
      const idx = m.geometry.index;
      tris += idx ? idx.count / 3 : (m.geometry.attributes.position?.count || 0) / 3;
      const ms = Array.isArray(m.material) ? m.material : [m.material];
      for (const mm of ms) if (mm) mats.add(mm);
    }
  }
  return { loaded: _propsLoaded, count: PROP_LIB.size, totalTris: Math.round(tris), sharedMaterials: mats.size };
}

function getTintMaterial(hex) {
  const key = String(hex).toLowerCase();
  let m = TINT_MAT_CACHE.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.55, metalness: 0.0 });
    m.name = 'mw_paint_tint_' + key;
    m.userData.shared = true;
    TINT_MAT_CACHE.set(key, m);
  }
  return m;
}

/** Preload assets/props/town-props.glb once and mark every geometry & material shared so runtime clones add zero GPU uploads. */
export function preloadProps(url = './assets/props/town-props.glb') {
  if (_propsPromise) return _propsPromise;
  const loader = new GLTFLoader();
  _propsPromise = new Promise((resolve) => {
    loader.load(url, (gltf) => {
      gltf.scene.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        const name = (o.name in PROP_META) ? o.name : (o.parent && o.parent.name in PROP_META ? o.parent.name : o.name);
        o.geometry.userData.shared = true;
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) {
          if (!m) continue;
          m.userData.shared = true;
          if (m.name === 'mw_glow_warm' || m.name === 'mw_glow_aqua') m.toneMapped = false;
        }
        const entry = PROP_LIB.get(name);
        if (!entry) PROP_LIB.set(name, [o]);
        else entry.push(o);
      });
      for (const [k, list] of PROP_LIB.entries()) {
        if (Array.isArray(list) && list.length === 1) PROP_LIB.set(k, list[0]);
      }
      _propsLoaded = PROP_LIB.size > 0;
      resolve(PROP_LIB.size);
    }, undefined, (err) => {
      console.warn('[microworlds] town-props.glb preload failed, using procedural fallbacks:', err?.message || err);
      _propsLoaded = false;
      resolve(0);
    });
  });
  return _propsPromise;
}

function swapTint(material, tint) {
  if (!tint || !material) return material;
  const replaceOne = (m) => (m && m.name && m.name.startsWith('mw_paint_accent') ? getTintMaterial(tint) : m);
  return Array.isArray(material) ? material.map(replaceOne) : replaceOne(material);
}

/** Instantiate a lightweight clone of a Blender prop from town-props.glb (shares GPU geometry + materials). */
export function makeProp(name, { scale = null, tint = null, castShadow = false, receiveShadow = true, carry = false } = {}) {
  const meta = PROP_META[name] || { scale: 1 };
  const g = new THREE.Group();
  g.name = 'prop:' + name;
  g.userData.propName = name;
  g.userData.propMeta = meta;
  g.userData.authoredScale = scale ?? meta.scale ?? 1;

  const src = PROP_LIB.get(name);
  if (src) {
    const meshes = Array.isArray(src) ? src : [src];
    for (const s of meshes) {
      const m = new THREE.Mesh(s.geometry, swapTint(s.material, tint));
      m.castShadow = castShadow;
      m.receiveShadow = receiveShadow;
      g.add(m);
    }
    g.userData.fromGlb = true;
  } else {
    const fb = rbox(0.22, 0.22, 0.22, tint || '#9a7048', { r: 0.03, shadow: false });
    fb.position.y = meta.kind === 'tool' ? 0 : 0.11;
    g.add(fb);
    g.userData.fromGlb = false;
  }
  const sc = scale ?? meta.scale ?? 1;
  if (sc !== 1) g.scale.setScalar(sc);
  if (carry) {
    if (meta.carryOff) g.position.set(meta.carryOff[0], meta.carryOff[1], meta.carryOff[2]);
    if (meta.carryRot) g.rotation.set(meta.carryRot[0], meta.carryRot[1], meta.carryRot[2]);
  }
  return g;
}

// ---------------------------------------------------------------------------
// Scenery Props (fire, clouds, snowballs, snowmen)
// ---------------------------------------------------------------------------
let _poolTex = null;
/** A radial falloff with no visible rim: smooth-stepped stops so the edge is invisible, not a ring. */
export function firePoolTex() {
  if (_poolTex) return _poolTex;
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), grd = g.createRadialGradient(128, 128, 0, 128, 128, 126);
  for (let i = 0; i <= 12; i++) { const u = i / 12, e = Math.pow(1 - u, 2.2); const edge = u > 0.7 ? Math.pow(1 - (u - 0.7) / 0.3, 2) : 1; grd.addColorStop(u, `rgba(255,255,255,${(e * edge).toFixed(4)})`); }
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  _poolTex = new THREE.CanvasTexture(c); _poolTex.colorSpace = THREE.SRGBColorSpace; return _poolTex;
}

let _unitFlameGeo = null;
function unitFlameGeo() {
  if (_unitFlameGeo) return _unitFlameGeo;
  const pts = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    pts.push(new THREE.Vector2(Math.max(0.0001, Math.sin(Math.PI * Math.pow(t, 0.72)) * (1 - 0.42 * t)), t));
  }
  _unitFlameGeo = new THREE.LatheGeometry(pts, 12);
  return _unitFlameGeo;
}

const _flameDummy = new THREE.Object3D();

export function makeFire({ withRing = true, withLight = true, transparentFlames = false } = {}) {
  const group = new THREE.Group();
  if (withRing) {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const s = rbox(0.2, 0.15, 0.18, i % 2 ? '#9a9ca3' : '#8a8c92', { r: 0.06, seg: 2 });
      s.position.set(Math.cos(a) * 0.46, 0.07, Math.sin(a) * 0.46); s.rotation.y = -a; group.add(s);
    }
    for (let i = 0; i < 3; i++) {
      const l = cyl(0.06, 0.06, 0.72, '#6b4a33', 10); l.rotation.z = Math.PI / 2; l.rotation.y = (i * Math.PI) / 3; l.position.y = 0.13; group.add(l);
    }
  }
  const palette = [new THREE.Color('#ff7a12'), new THREE.Color('#ffb01e'), new THREE.Color('#fff2a0')];
  const flameMat = new THREE.MeshBasicMaterial({
    color: '#ffffff', toneMapped: false, fog: false,
    transparent: transparentFlames, opacity: transparentFlames ? 0.86 : 1, depthWrite: !transparentFlames,
  });
  const flames = [];
  const addTongue = (x, z, H, R, m, tilt) => { flames.push({ H, R, ph: Math.random() * 6, tilt, x, z, m }); };
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.3; addTongue(Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.62 + (i % 3) * 0.12, 0.17, 0, 0.18); }
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 1; addTongue(Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0.58 + i * 0.1, 0.13, 1, 0.1); }
  addTongue(0, 0, 0.5, 0.1, 2, 0.05);
  const flameMesh = new THREE.InstancedMesh(unitFlameGeo(), flameMat, flames.length);
  flameMesh.castShadow = false; flameMesh.receiveShadow = false; flameMesh.frustumCulled = false;
  for (let i = 0; i < flames.length; i++) flameMesh.setColorAt(i, palette[flames[i].m]);
  if (flameMesh.instanceColor) flameMesh.instanceColor.needsUpdate = true;
  group.add(flameMesh);

  let light = null;
  if (withLight) {
    light = new THREE.PointLight('#ff9a4a', 0, 11, 1.4); light.position.y = 0.8; group.add(light);
  }
  const halo = glowSprite('#ff8a3a', 1.7); halo.position.y = 0.98; group.add(halo);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 7.6), new THREE.MeshBasicMaterial({ map: firePoolTex(), color: '#ff9a4a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = 0.058; pool.renderOrder = 3; pool.castShadow = false; group.add(pool);
  let level = 1, blown = 0, t = Math.random() * 10;
  const api = {
    group, light, flameMesh, pool, halo,
    fuel: 1,
    blow(strength = 1) { blown = Math.max(blown, 2.8 + strength * 2); },
    relight(fuel = 0.55) { blown = 0; api.fuel = Math.max(api.fuel, fuel); },
    get lit() { return level > 0.4; },
    update(dt, env) {
      t += dt; blown = Math.max(0, blown - dt);
      const burning = blown <= 0 && api.fuel > 0.08;
      level = damp(level, burning ? 1 : 0, burning ? 1.1 : (blown > 0 ? 7 : 0.6), dt);
      const size = 0.45 + 0.55 * clamp(api.fuel, 0, 1);
      const vis = level > 0.02;
      flameMesh.visible = vis;
      if (vis) {
        const wDir = env.windDir ?? 1;
        const windBend = -wDir * env.wind * 0.30 * level;
        for (let i = 0; i < flames.length; i++) {
          const u = flames[i];
          const fl = 1 + Math.sin(t * (11 + (i % 4) * 4) + u.ph) * 0.16 + Math.sin(t * 27 + u.ph * 2) * 0.07;
          const k = Math.max(0.001, level * fl * size);
          const sx = level * size * (0.94 + Math.sin(t * 9 + u.ph) * 0.07) * u.R;
          const sz = level * size * (0.94 + Math.cos(t * 8 + u.ph) * 0.07) * u.R;
          _flameDummy.position.set(u.x, 0.16, u.z);
          _flameDummy.rotation.set(Math.cos(t * (5 + (i % 2)) + u.ph) * u.tilt * 0.7, 0, Math.sin(t * (6 + (i % 3)) + u.ph) * u.tilt + windBend);
          _flameDummy.scale.set(sx, k * u.H, sz);
          _flameDummy.updateMatrix();
          flameMesh.setMatrixAt(i, _flameDummy.matrix);
        }
        flameMesh.instanceMatrix.needsUpdate = true;
      }
      const fl = 0.88 + Math.sin(t * 23) * 0.06 + Math.sin(t * 11) * 0.06;
      if (light) light.intensity = level * size * (6 + env.night * 20) * fl;
      halo.material.opacity = level * size * (0.22 + env.night * 0.7) * fl;
      pool.material.opacity = level * size * (0.12 + env.night * 0.62) * fl; pool.scale.setScalar(0.8 + 0.2 * clamp(api.fuel, 0, 1));
    },
  };
  return api;
}

export function makeCloud(scale = 1) {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.95, emissive: '#ffffff', emissiveIntensity: 0.25 });
  [[0, 0, 0, 1.0], [1.0, -0.12, 0.1, 0.75], [-1.0, -0.1, -0.05, 0.8], [0.4, 0.38, 0, 0.7], [-0.45, 0.3, 0.1, 0.62]].forEach(([x, y, z, r]) => {
    const b = ball(r * scale, '#ffffff', { material: m, ws: 14, hs: 10 }); b.position.set(x * scale, y * scale, z * scale); b.castShadow = false; b.receiveShadow = false; g.add(b);
  });
  g.userData.mat = m;
  return g;
}

export function makeBall() {
  const g = new THREE.Group();
  g.add(ball(0.13, '#fdfeff', { ws: 12, hs: 8 }));
  return g;
}

/** Snowman that builds up in stages as `progress` goes 0..1. */
export function makeSnowman() {
  const g = new THREE.Group();
  const parts = [];
  const add = (m, from) => { m.userData.from = from; parts.push(m); g.add(m); m.visible = false; return m; };
  const b1 = add(ball(0.42, '#fbfdff', { ws: 18, hs: 12 }), 0.0); b1.position.y = 0.4;
  const b2 = add(ball(0.3, '#fbfdff', { ws: 16, hs: 10 }), 0.33); b2.position.y = 1.0;
  const b3 = add(ball(0.22, '#fbfdff', { ws: 14, hs: 10 }), 0.66); b3.position.y = 1.44;
  const nose = add(cone(0.04, 0.2, '#f08a2c', 8), 0.8); nose.position.set(0, 1.44, 0.24); nose.rotation.x = Math.PI / 2;
  [-1, 1].forEach((s) => { const e = add(ball(0.025, '#2a2230', { ws: 8, hs: 6 }), 0.8); e.position.set(s * 0.08, 1.5, 0.19); });
  [0.95, 1.1].forEach((y) => { const bt = add(ball(0.03, '#2a2230', { ws: 8, hs: 6 }), 0.85); bt.position.set(0, y, 0.29); });
  const scarf = add(new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 8, 18), mat('#d9453f')), 0.9); scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.27;
  [-1, 1].forEach((s) => { const a = add(cyl(0.015, 0.02, 0.5, '#6b4a33', 6), 0.92); a.position.set(s * 0.45, 1.05, 0); a.rotation.z = s * -1.0; });
  const hat = add(cyl(0.15, 0.15, 0.2, '#2a2a33', 14), 0.95); hat.position.y = 1.72;
  const brim = add(cyl(0.24, 0.24, 0.03, '#2a2a33', 14), 0.95); brim.position.y = 1.63;
  const pile = ball(0.55, '#f7fbff', { ws: 14, hs: 8 }); pile.scale.y = 0.42; pile.position.y = 0.05; g.add(pile);
  let progress = 0;
  const api = {
    group: g, get progress() { return progress; },
    set(p) {
      const np = clamp(p, 0, 1); pile.visible = np < 0.02;
      for (const m of parts) { const vis = np > m.userData.from; if (vis && !m.visible) { m.visible = true; m.userData.pop = 1; } if (!vis) m.visible = false; }
      progress = np;
    },
    update(dt) { for (const m of parts) { const p = m.userData.pop || 0; if (p > 0) { m.userData.pop = Math.max(0, p - dt * 3); } const s = 1 + Math.sin((1 - p) * Math.PI) * 0.12 * p; m.scale.setScalar(m.visible ? (p > 0 ? s : 1) : 1); } },
  };
  return api;
}
