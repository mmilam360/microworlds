// Reusable scenery props for the Victorian town. Each maker returns { group, update(dt, env), ...hooks }.
// env = { t, wind (0..1.4), quake (0..1), night (0..1), ... } supplied by World each frame.
import * as THREE from 'three';
import { rbox, ball, cyl, cone, mat, glowSprite, clamp, damp } from './shapes.js';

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
  // Flame = 9 instanced teardrop tongues in three nested colours (1 draw call instead of 9).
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
  // The glow is two things, never one big sprite: a pool of light lying ON the snow (flat, can never be cut)
  // plus a small halo around the flames that stays entirely above the ground.
  const halo = glowSprite('#ff8a3a', 1.7); halo.position.y = 0.98; group.add(halo);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 7.6), new THREE.MeshBasicMaterial({ map: firePoolTex(), color: '#ff9a4a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = 0.058; pool.renderOrder = 3; pool.castShadow = false; group.add(pool);
  let level = 1, blown = 0, t = Math.random() * 10;
  const api = {
    group, light, flameMesh, pool, halo,
    fuel: 1, // 0..1: a fire needs wood; below ~0.1 it dies, and a low fire burns small
    blow(strength = 1) { blown = Math.max(blown, 2.8 + strength * 2); },
    relight(fuel = 0.55) { blown = 0; api.fuel = Math.max(api.fuel, fuel); },
    get lit() { return level > 0.4; },
    update(dt, env) {
      t += dt; blown = Math.max(0, blown - dt);
      const burning = blown <= 0 && api.fuel > 0.08;
      level = damp(level, burning ? 1 : 0, burning ? 1.1 : (blown > 0 ? 7 : 0.6), dt);
      const size = 0.45 + 0.55 * clamp(api.fuel, 0, 1); // a low fire burns small
      const vis = level > 0.02;
      flameMesh.visible = vis;
      if (vis) {
        const wDir = env.windDir ?? 1;
        // Negative Z rotation bends the flame tip toward +X (downwind when wDir > 0)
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
