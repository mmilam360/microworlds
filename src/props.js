// Reusable scenery. Each maker returns { group, update(dt, env), ...hooks }.
// env = { t, wind (0..1.4), quake (0..1), night (0..1), ... } supplied by World each frame.
import * as THREE from 'three';
import { rbox, ball, cyl, cone, pivot, mat, glowMat, glowSprite, rnd, clamp, lerp, damp } from './shapes.js';

let _poolTex = null;
/** A radial falloff with no visible rim: smooth-stepped stops so the edge is invisible, not a ring. */
export function firePoolTex() {
  if (_poolTex) return _poolTex;
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), grd = g.createRadialGradient(128, 128, 0, 128, 128, 126);
  for (let i = 0; i <= 12; i++) { const u = i / 12, e = Math.pow(1 - u, 2.2) * (1 - u * u * u * 0.0); const edge = u > 0.7 ? Math.pow(1 - (u - 0.7) / 0.3, 2) : 1; grd.addColorStop(u, `rgba(255,255,255,${(e * edge).toFixed(4)})`); }
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  _poolTex = new THREE.CanvasTexture(c); _poolTex.colorSpace = THREE.SRGBColorSpace; return _poolTex;
}

export function makeFire() {
  const group = new THREE.Group();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const s = rbox(0.2, 0.15, 0.18, i % 2 ? '#9a9ca3' : '#8a8c92', { r: 0.06 });
    s.position.set(Math.cos(a) * 0.46, 0.07, Math.sin(a) * 0.46); s.rotation.y = -a; group.add(s);
  }
  for (let i = 0; i < 3; i++) {
    const l = cyl(0.06, 0.06, 0.72, '#6b4a33', 12); l.rotation.z = Math.PI / 2; l.rotation.y = (i * Math.PI) / 3; l.position.y = 0.13; group.add(l);
  }
  // Flame = a bundle of teardrop tongues (lathe profile) in three nested colours, each swaying on its own clock.
  // Unlit + untonemapped materials keep the fire saturated at any exposure.
  const fmat = ['#ff7a12', '#ffb01e', '#fff2a0'].map((c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false, fog: false }));
  const tongueGeo = (H, R) => { const pts = []; for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push(new THREE.Vector2(Math.max(0.0001, R * Math.sin(Math.PI * Math.pow(t, 0.72)) * (1 - 0.42 * t)), H * t)); } return new THREE.LatheGeometry(pts, 14); };
  const flames = [];
  const addTongue = (x, z, H, R, m, tilt) => { const f = new THREE.Mesh(tongueGeo(H, R), fmat[m]); f.position.set(x, 0.16, z); f.castShadow = false; f.userData = { H, ph: Math.random() * 6, tilt, x, z, m }; group.add(f); flames.push(f); };
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.3; addTongue(Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.62 + (i % 3) * 0.12, 0.17, 0, 0.18); } // outer red-orange
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 1; addTongue(Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0.58 + i * 0.1, 0.13, 1, 0.1); }  // middle orange
  addTongue(0, 0, 0.5, 0.1, 2, 0.05);                                                                                                                  // inner yellow core
  const light = new THREE.PointLight('#ff9a4a', 0, 11, 1.4); light.position.y = 0.8; group.add(light);
  // The glow is two things, never one big sprite: a BILLBOARD sprite whose lower half sinks below the snow is cut off by the
  // ground and draws a dead-straight line across the light. So: a pool of light lying ON the snow (flat, can never be cut)
  // plus a small halo around the flames that stays entirely above the ground.
  const halo = glowSprite('#ff8a3a', 1.7); halo.position.y = 0.98; group.add(halo);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 7.6), new THREE.MeshBasicMaterial({ map: firePoolTex(), color: '#ff9a4a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = 0.058; pool.renderOrder = 3; pool.castShadow = false; group.add(pool);
  let level = 1, blown = 0, t = Math.random() * 10;
  const api = {
    group, light,
    fuel: 1, // 0..1: a fire needs wood; below ~0.1 it dies, and a low fire burns small
    blow(strength = 1) { blown = Math.max(blown, 2.8 + strength * 2); },
    relight(fuel = 0.55) { blown = 0; api.fuel = Math.max(api.fuel, fuel); },
    get lit() { return level > 0.4; },
    update(dt, env) {
      t += dt; blown = Math.max(0, blown - dt);
      const burning = blown <= 0 && api.fuel > 0.08;
      level = damp(level, burning ? 1 : 0, burning ? 1.1 : (blown > 0 ? 7 : 0.6), dt);
      const size = 0.45 + 0.55 * clamp(api.fuel, 0, 1); // a low fire burns small
      flames.forEach((f, i) => {
        const u = f.userData, fl = 1 + Math.sin(t * (11 + (i % 4) * 4) + u.ph) * 0.16 + Math.sin(t * 27 + u.ph * 2) * 0.07;
        const k = Math.max(0.001, level * fl * size);
        f.scale.set(level * size * (0.94 + Math.sin(t * 9 + u.ph) * 0.07), k, level * size * (0.94 + Math.cos(t * 8 + u.ph) * 0.07));
        f.rotation.z = Math.sin(t * (6 + (i % 3)) + u.ph) * u.tilt + env.wind * 0.22 * level;
        f.rotation.x = Math.cos(t * (5 + (i % 2)) + u.ph) * u.tilt * 0.7;
        f.visible = level > 0.02;
      });
      const fl = 0.88 + Math.sin(t * 23) * 0.06 + Math.sin(t * 11) * 0.06;
      light.intensity = level * size * (6 + env.night * 20) * fl;
      halo.material.opacity = level * size * (0.22 + env.night * 0.7) * fl;                    // the flame's own halo
      pool.material.opacity = level * size * (0.12 + env.night * 0.62) * fl; pool.scale.setScalar(0.8 + 0.2 * clamp(api.fuel, 0, 1)); // firelight on the snow: faint by day, a real pool at night
    },
  };
  return api;
}

export function makePalm(h = 3.2, lean = 0.28) {
  const group = new THREE.Group();
  const segs = 7; const pts = [];
  for (let i = 0; i < segs; i++) {
    const u = i / segs, u2 = (i + 1) / segs;
    const p1 = new THREE.Vector3(lean * h * u * u * 0.5, h * u, 0), p2 = new THREE.Vector3(lean * h * u2 * u2 * 0.5, h * u2, 0);
    const mid = p1.clone().add(p2).multiplyScalar(0.5);
    const seg = cyl(0.115 - 0.01 * i, 0.15 - 0.011 * i, p1.distanceTo(p2) * 1.06, i % 2 ? '#a9794b' : '#b8864f', 12);
    seg.position.copy(mid); seg.rotation.z = -Math.atan2(p2.x - p1.x, p2.y - p1.y); group.add(seg);
    pts.push(p2);
  }
  const crown = pivot(pts[segs - 1].x, pts[segs - 1].y, 0); group.add(crown);
  const fronds = [];
  for (let i = 0; i < 8; i++) {
    const fp = pivot(); fp.rotation.y = (i / 8) * Math.PI * 2 + rnd(-0.1, 0.1); crown.add(fp);
    const a = pivot(); a.rotation.z = -0.15; fp.add(a);
    const m1 = ball(0.5, i % 2 ? '#37a05f' : '#43ad6a', { ws: 16, hs: 10 }); m1.scale.set(1, 0.11, 0.38); m1.position.x = 0.5; a.add(m1);
    const b = pivot(0.98, 0, 0); b.rotation.z = -0.55; a.add(b);
    const m2 = ball(0.34, '#2f9156', { ws: 14, hs: 8 }); m2.scale.set(1, 0.12, 0.42); m2.position.x = 0.3; b.add(m2);
    fronds.push({ a, b, ph: rnd(0, 6) });
  }
  for (let i = 0; i < 3; i++) { const c = ball(0.11, '#6b4a33'); c.position.set(Math.cos(i * 2.1) * 0.15, -0.14, Math.sin(i * 2.1) * 0.15); crown.add(c); }
  let t = rnd(0, 20); const ph = rnd(0, 6);
  return {
    group, trunkTop: pts[segs - 1],
    update(dt, env) {
      t += dt;
      const w = env.wind, q = env.quake;
      group.rotation.z = Math.sin(t * 1.1 + ph) * 0.012 * (1 + w * 3) + Math.sin(t * 40) * 0.03 * q;
      group.rotation.x = Math.cos(t * 0.9 + ph) * 0.008 * (1 + w * 3) + Math.cos(t * 37) * 0.03 * q;
      for (const f of fronds) {
        f.a.rotation.z = -0.15 + Math.sin(t * 1.9 + f.ph) * 0.05 * (1 + w * 4) - w * 0.18;
        f.b.rotation.z = -0.55 + Math.sin(t * 2.6 + f.ph) * 0.07 * (1 + w * 5) - w * 0.2;
      }
    },
  };
}

export function makePine(h = 2.8, { snow = false, color = '#3f8f66', topColor = '#4aa377' } = {}) {
  const group = new THREE.Group();
  const trunk = cyl(0.12, 0.17, 0.55, '#7a5233', 12); trunk.position.y = 0.27; group.add(trunk);
  const tiers = 4, sway = pivot(0, 0.35, 0); group.add(sway);
  const caps = [];
  for (let i = 0; i < tiers; i++) {
    const u = i / tiers; const r = lerp(0.95, 0.38, u) * (h / 2.8), th = (h * 0.5) / tiers * 1.9;
    const c = cone(r, th, i % 2 ? color : topColor, 20); c.position.y = u * h * 0.62 + th / 2; sway.add(c);
    if (snow) { const s = cone(r * 0.84, th * 0.55, '#fbfdff', 20); s.position.y = u * h * 0.62 + th * 0.72; s.position.x = 0.0; sway.add(s); caps.push(s); }
  }
  let t = rnd(0, 20); const ph = rnd(0, 6);
  return {
    group, caps,
    update(dt, env) {
      t += dt;
      const g = Math.pow(Math.max(0, Math.sin(t * 0.173 + ph * 3.1) * Math.sin(t * 0.109 + ph * 1.7)), 3) * 6, still = 0.12 + Math.min(g, 1) * 1.2;       // a tree stirs only when a gust finds it
      sway.rotation.z = Math.sin(t * 1.2 + ph) * 0.009 * (still + env.wind * 3) + Math.sin(t * 36) * 0.025 * env.quake;
      sway.rotation.x = Math.cos(t * 0.95 + ph) * 0.007 * (still + env.wind * 3) + Math.cos(t * 41) * 0.025 * env.quake;
    },
  };
}

export function makeBush(color = '#79b87c') {
  const g = new THREE.Group();
  [[0, 0.16, 0, 0.26], [0.2, 0.12, 0.05, 0.19], [-0.18, 0.12, 0.08, 0.2], [0.02, 0.2, -0.14, 0.2]].forEach(([x, y, z, r], i) => {
    const b = ball(r, i % 2 ? color : '#6aa86e', { ws: 16, hs: 12 }); b.position.set(x, y, z); g.add(b);
  });
  return g;
}
export function makeRock(color = '#9a9aa3', s = 1) {
  const r = rbox(0.5 * s, 0.34 * s, 0.4 * s, color, { r: 0.12 * s }); r.position.y = 0.15 * s; r.rotation.y = rnd(0, 3); return r;
}
export function makeCloud(scale = 1) {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.95, emissive: '#ffffff', emissiveIntensity: 0.25 });
  [[0, 0, 0, 1.0], [1.0, -0.12, 0.1, 0.75], [-1.0, -0.1, -0.05, 0.8], [0.4, 0.38, 0, 0.7], [-0.45, 0.3, 0.1, 0.62]].forEach(([x, y, z, r]) => {
    const b = ball(r * scale, '#ffffff', { material: m, ws: 18, hs: 12 }); b.position.set(x * scale, y * scale, z * scale); b.castShadow = false; b.receiveShadow = false; g.add(b);
  });
  g.userData.mat = m;
  return g;
}
export function makeLogSeat(len = 0.85) {
  const l = cyl(0.17, 0.17, len, '#8b5e3c', 16); l.rotation.z = Math.PI / 2; l.position.y = 0.17;
  const ring1 = cyl(0.168, 0.168, 0.01, '#d9b58a', 16); ring1.rotation.z = Math.PI / 2; ring1.position.set(len / 2, 0.17, 0);
  const g = new THREE.Group(); g.add(l, ring1); return g;
}
export function makePresent(color, ribbon = '#fff6df', s = 1) {
  const g = new THREE.Group();
  const b = rbox(0.34 * s, 0.28 * s, 0.34 * s, color, { r: 0.05 * s }); b.position.y = 0.14 * s; g.add(b);
  const r1 = rbox(0.355 * s, 0.29 * s, 0.07 * s, ribbon, { r: 0.02 * s }); r1.position.y = 0.14 * s; g.add(r1);
  const r2 = rbox(0.07 * s, 0.29 * s, 0.355 * s, ribbon, { r: 0.02 * s }); r2.position.y = 0.14 * s; g.add(r2);
  const bow = ball(0.06 * s, ribbon); bow.position.y = 0.3 * s; g.add(bow);
  return g;
}

export function makeBall(kind = 'beach') {
  const g = new THREE.Group();
  if (kind === 'snow') { g.add(ball(0.13, '#fdfeff', { ws: 14, hs: 10 })); }
  else if (kind === 'coconut') { const c = ball(0.14, '#7a5233', { ws: 14, hs: 10 }); c.scale.y = 0.9; g.add(c); const dot = ball(0.03, '#4a3421', { ws: 8, hs: 6 }); dot.position.set(0.04, 0.1, 0.04); g.add(dot); }
  else if (kind === 'pebble') { const c = ball(0.075, '#9a9aa3', { ws: 12, hs: 8 }); c.scale.y = 0.55; g.add(c); }
  else {
    const b = ball(0.21, '#fffaf0', { ws: 22, hs: 16 }); g.add(b);
    ['#e0644f', '#3b82d6', '#f2b632'].forEach((col, i) => { const s = ball(0.216, col, { ws: 10, hs: 6 }); const a0 = i * 2.09; s.scale.setScalar(1); s.geometry.dispose(); s.geometry = new THREE.SphereGeometry(0.216, 10, 6, a0, 0.75, 0, Math.PI); s.castShadow = true; g.add(s); });
  }
  return g;
}
export function makeBook() {
  const g = new THREE.Group();
  const pages = rbox(0.26, 0.3, 0.055, '#fffaf0', { r: 0.012 }); g.add(pages);
  const coverA = rbox(0.28, 0.32, 0.02, '#e0644f', { r: 0.012 }); coverA.position.z = -0.032; g.add(coverA);
  const coverB = rbox(0.28, 0.32, 0.02, '#e0644f', { r: 0.012 }); coverB.position.z = 0.032; g.add(coverB);
  return g;
}

/** Snowman that builds up in stages as `progress` goes 0..1. */
export function makeSnowman() {
  const g = new THREE.Group();
  const parts = [];
  const add = (m, from) => { m.userData.from = from; parts.push(m); g.add(m); m.visible = false; return m; };
  const b1 = add(ball(0.42, '#fbfdff'), 0.0); b1.position.y = 0.4;
  const b2 = add(ball(0.3, '#fbfdff'), 0.33); b2.position.y = 1.0;
  const b3 = add(ball(0.22, '#fbfdff'), 0.66); b3.position.y = 1.44;
  const nose = add(cone(0.04, 0.2, '#f08a2c', 10), 0.8); nose.position.set(0, 1.44, 0.24); nose.rotation.x = Math.PI / 2;
  [-1, 1].forEach((s) => { const e = add(ball(0.025, '#2a2230', { ws: 8, hs: 6 }), 0.8); e.position.set(s * 0.08, 1.5, 0.19); });
  [0.95, 1.1].forEach((y) => { const bt = add(ball(0.03, '#2a2230', { ws: 8, hs: 6 }), 0.85); bt.position.set(0, y, 0.29); });
  const scarf = add(new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 10, 24), mat('#d9453f')), 0.9); scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.27;
  [-1, 1].forEach((s) => { const a = add(cyl(0.015, 0.02, 0.5, '#6b4a33', 6), 0.92); a.position.set(s * 0.45, 1.05, 0); a.rotation.z = s * -1.0; });
  const hat = add(cyl(0.15, 0.15, 0.2, '#2a2a33', 16), 0.95); hat.position.y = 1.72;
  const brim = add(cyl(0.24, 0.24, 0.03, '#2a2a33', 16), 0.95); brim.position.y = 1.63;
  const pile = ball(0.55, '#f7fbff', { ws: 18, hs: 10 }); pile.scale.y = 0.42; pile.position.y = 0.05; g.add(pile);
  let progress = 0, pop = 0;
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

/** A small sandcastle that grows with progress. */
export function makeSandcastle() {
  const g = new THREE.Group();
  const col = '#e6c58c', col2 = '#d9b479';
  const base = rbox(0.9, 0.22, 0.9, col, { r: 0.07 }); base.position.y = 0.11; g.add(base);
  const towers = [[-0.36, -0.36], [0.36, -0.36], [-0.36, 0.36], [0.36, 0.36]].map(([x, z]) => { const t = cyl(0.13, 0.15, 0.4, col2, 14); t.position.set(x, 0.36, z); const c = cone(0.16, 0.2, '#e8736a', 14); c.position.set(x, 0.66, z); g.add(t, c); return [t, c]; });
  const keep = cyl(0.2, 0.24, 0.5, col, 16); keep.position.y = 0.45; g.add(keep);
  const flag = cone(0.1, 0.2, '#e8736a', 4); flag.position.y = 0.85; g.add(flag);
  const api = { group: g, set(p) { const s = clamp(p, 0, 1); g.visible = s > 0.02; g.scale.setScalar(0.35 + s * 0.65); g.scale.y = 0.2 + s * 0.8; } };
  g.visible = false;
  return api;
}

export function makeLamp(color = '#ffd27a') {
  const g = new THREE.Group();
  const pole = cyl(0.045, 0.06, 1.6, '#3a3d46', 10); pole.position.y = 0.8; g.add(pole);
  const base = cyl(0.12, 0.14, 0.12, '#3a3d46', 12); base.position.y = 0.06; g.add(base);
  const bulbMat = glowMat(color, 0.2);
  const bulb = ball(0.13, color, { material: bulbMat }); bulb.position.y = 1.7; bulb.castShadow = false; g.add(bulb);
  const cap = cone(0.19, 0.12, '#3a3d46', 10); cap.position.y = 1.88; g.add(cap);
  const light = new THREE.PointLight(color, 0, 8, 1.4); light.position.y = 1.65; g.add(light);
  const halo = glowSprite(color, 1.1); halo.position.y = 1.7; g.add(halo);
  // the light it throws on the snow: a flat pool lying ON the ground (a sprite there would be cut off by the floor in a straight line)
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 6.4), new THREE.MeshBasicMaterial({ map: firePoolTex(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = 0.056; pool.renderOrder = 3; pool.castShadow = false; pool.userData.lampPool = true; g.add(pool);
  return { group: g, update(dt, env) { const n = env.night; bulbMat.emissiveIntensity = 0.2 + n * 3; light.intensity = n * 10; halo.material.opacity = n * 0.8; pool.material.opacity = Math.max(0, n - 0.1) * 0.62; } };
}
