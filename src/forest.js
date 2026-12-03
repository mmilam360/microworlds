// The deep woods behind the village: a few hundred trees of eight different kinds (spruce, tall fir, snow-laden pine, bare birch,
// bare oak, dead snag, bushes, boulders), drawn as a handful of instanced meshes so the depth costs almost nothing. Stands and
// groves change with the place (low-frequency noise picks what grows where), every tree is leaned, stretched and tinted on its own,
// and the far ones fade toward the sky. Trails and clearings are kept open so people can really walk back into it: the
// walkable floor reaches this far, trees near it are obstacles, and the villagers' errands use the clearings.
import * as THREE from 'three';
import { mergeGeometries } from '../vendor/three/examples/jsm/utils/BufferGeometryUtils.js';
import { lerp, smoothstep, glowSprite } from './shapes.js';

const seeded = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
// cheap smooth 2-D value noise (seeded): low-frequency fields decide where each kind of tree grows
const noiseField = (rng) => { const G = 64, v = Array.from({ length: G * G }, () => rng()); const at = (x, y) => v[(((y % G) + G) % G) * G + (((x % G) + G) % G)];
  return (x, y) => { const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return lerp(lerp(at(x0, y0), at(x0 + 1, y0), sx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), sx), sy); }; };

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
const G_CONE = (n) => new THREE.ConeGeometry(1, 1, n, 1), G_CYL = (n, top = 1) => new THREE.CylinderGeometry(top, 1, 1, n, 1), G_BALL = (w = 8, h = 6) => new THREE.SphereGeometry(1, w, h), G_ICO = new THREE.IcosahedronGeometry(1, 0), G_ROCK = new THREE.IcosahedronGeometry(1, 1), G_BOX = new THREE.BoxGeometry(1, 1, 1);
/** One coloured, placed piece of a tree (colour goes into the vertices: a whole species is a single mesh). */
function piece(list, geo, color, { p = [0, 0, 0], r = null, q = null, s = [1, 1, 1] } = {}) {
  let g = geo.clone(); if (g.index) g = g.toNonIndexed();                                           // polyhedra are non-indexed, the rest indexed: merge needs one kind
  _m.compose(_p.set(p[0], p[1], p[2]), q || _q.setFromEuler(_e.set(r?.[0] || 0, r?.[1] || 0, r?.[2] || 0)), _s.set(s[0], s[1], s[2])); g.applyMatrix4(_m);
  const c = new THREE.Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); g.deleteAttribute('uv'); list.push(g);
}
/** A thin limb from `from` along `dir` for `len`, radius `r` (tapering). */
function limb(list, color, from, dir, len, r) {
  _d.set(dir[0], dir[1], dir[2]).normalize(); const qq = new THREE.Quaternion().setFromUnitVectors(_up, _d);
  piece(list, G_CYL(5, 0.55), color, { p: [from[0] + _d.x * len / 2, from[1] + _d.y * len / 2, from[2] + _d.z * len / 2], q: qq, s: [r, len, r] });
  return [from[0] + _d.x * len, from[1] + _d.y * len, from[2] + _d.z * len];
}
const dirAt = (tilt, az) => [Math.sin(tilt) * Math.cos(az), Math.cos(tilt), Math.sin(tilt) * Math.sin(az)];
const SNOW = '#f7fbff', SNOW2 = '#e6eef8';

const SPECIES = {
  spruce(rng) {                                                     // the village's own tiered snow spruce
    const L = [], tiers = 5; piece(L, G_CYL(6), '#6a4a30', { p: [0, 0.3, 0], s: [0.12, 0.6, 0.12] });
    for (let i = 0; i < tiers; i++) { const u = i / tiers, r = lerp(1.05, 0.36, u), th = 1.0, y = 0.45 + u * 1.9 + th / 2;
      piece(L, G_CONE(9), i % 2 ? '#2d6f55' : '#37805f', { p: [0, y, 0], r: [0, i * 0.7, 0], s: [r, th, r] });
      piece(L, G_CONE(9), SNOW, { p: [0, y + th * 0.2, 0], r: [0, i * 0.7, 0], s: [r * 0.76, th * 0.5, r * 0.76] }); }
    return { geo: L, h: 3.4, w: 1.05, haze: 0.18, snowTop: true };
  },
  fir(rng) {                                                        // tall, narrow, dark
    const L = [], tiers = 11; piece(L, G_CYL(6), '#5d4330', { p: [0, 0.25, 0], s: [0.09, 0.5, 0.09] });
    for (let i = 0; i < tiers; i++) { const u = i / tiers, r = lerp(0.58, 0.07, Math.pow(u, 0.9)), th = 0.62, y = 0.5 + u * 4.3 + th / 2;
      piece(L, G_CONE(7), i % 2 ? '#2b5a54' : '#33665f', { p: [0, y, 0], r: [0, i * 0.9, 0], s: [r, th, r] });
      if (i % 2 === 0) piece(L, G_CONE(7), SNOW2, { p: [0, y + th * 0.3, 0], r: [0, i * 0.9, 0], s: [r * 0.6, th * 0.3, r * 0.6] }); }
    return { geo: L, h: 5.4, w: 0.58, haze: 0.18 };
  },
  frosted(rng) {                                                    // a pine buried in snow: round white shoulders, green peeking through
    const L = []; piece(L, G_CYL(6), '#6a4a30', { p: [0, 0.2, 0], s: [0.13, 0.4, 0.13] });
    // three fat rounded tiers: dark green body, a heavy cap of snow sliding off the shoulder so the green still shows underneath
    for (const [y, rx, ry, g] of [[0.85, 0.98, 0.62, '#2f6e57'], [1.5, 0.76, 0.55, '#35795f'], [2.05, 0.5, 0.45, '#2c6a55']]) {
      piece(L, G_BALL(9, 6), g, { p: [0, y, 0], s: [rx, ry, rx] });
      piece(L, G_BALL(9, 5), y > 1.9 ? SNOW : '#dde8f3', { p: [rng() * 0.08, y + ry * 0.5, rng() * 0.08], s: [rx * 0.86, ry * 0.5, rx * 0.86] }); }
    return { geo: L, h: 2.6, w: 0.98, haze: 0.16 };
  },
  birch(rng) {                                                      // pale trunk, bare gold twigs
    const L = []; piece(L, G_CYL(6, 0.7), '#ece9df', { p: [0, 1.05, 0], s: [0.075, 2.1, 0.075] });
    for (let i = 0; i < 5; i++) piece(L, G_BOX, '#38383a', { p: [0.0, 0.5 + i * 0.35, 0.07 * (i % 2 ? 1 : -1)], s: [0.07, 0.045, 0.02] });
    const tips = [];
    for (let i = 0; i < 7; i++) { const az = i * 0.92 + rng() * 0.5, tilt = 0.45 + rng() * 0.5, y = 1.15 + i * 0.14, len = 0.65 + rng() * 0.4, tip = limb(L, '#d8d2c0', [0, y, 0], dirAt(tilt, az), len, 0.028);
      tips.push(tip);                                                 // each limb forks into a few fine twigs; the catkin clumps sit on the twigs, not in the air
      for (let k = 0; k < 3; k++) tips.push(limb(L, '#cfc7b0', tip, dirAt(tilt + (k - 1) * 0.5, az + (k - 1) * 0.55), 0.3 + rng() * 0.2, 0.014)); }
    tips.push([0, 2.1, 0]);
    for (const t of tips) if (rng() < 0.7) { piece(L, G_ICO, rng() < 0.5 ? '#9a8f7e' : '#b4a993', { p: t, r: [rng() * 3, rng() * 3, 0], s: [0.09 + rng() * 0.06, 0.07, 0.09 + rng() * 0.06] }); }
    for (const t of tips.slice(0, 7)) piece(L, G_BALL(6, 4), SNOW, { p: [t[0], t[1] + 0.05, t[2]], s: [0.1, 0.035, 0.1] });
    return { geo: L, h: 2.7, w: 0.85, haze: 0.14 };
  },
  oak(rng) {                                                        // a big bare tree: thick trunk, forking limbs with snow along the tops
    const L = []; piece(L, G_CYL(7, 0.72), '#6e5239', { p: [0, 0.7, 0], s: [0.22, 1.4, 0.22] });
    for (let i = 0; i < 6; i++) { const az = i * 1.05 + rng() * 0.5, tilt = 0.45 + rng() * 0.45, len = 1.0 + rng() * 0.5, base = [0, 1.25 + (i % 3) * 0.18, 0], d = dirAt(tilt, az);
      const tip = limb(L, i % 2 ? '#6a5038' : '#5a4330', base, d, len, 0.075);
      limb(L, SNOW, [base[0] + d[0] * len * 0.15, base[1] + d[1] * len * 0.15 + 0.05, base[2] + d[2] * len * 0.15], d, len * 0.7, 0.08);
      for (const k of [-1, 1]) { const t2 = limb(L, '#5a4330', tip, dirAt(tilt + 0.5 * k * 0.8, az + k * 0.7), 0.75, 0.03); limb(L, '#5a4330', t2, dirAt(tilt + k * 0.9, az + k * 1.4), 0.4, 0.018); } }
    return { geo: L, h: 3.1, w: 1.5, haze: 0.14 };
  },
  scots(rng) {                                                     // a tall bare trunk with a flat umbrella crown
    const L = []; piece(L, G_CYL(7, 0.7), '#9a6a45', { p: [0, 1.7, 0], s: [0.13, 3.4, 0.13], r: [0.03, 0, 0.04] });
    for (const [x, y, z, rx, ry] of [[0.0, 3.5, 0, 0.9, 0.3], [0.55, 3.15, 0.2, 0.62, 0.24], [-0.5, 3.05, -0.25, 0.6, 0.22], [0.1, 3.9, -0.1, 0.5, 0.22]]) { piece(L, G_BALL(8, 5), '#2f6a4e', { p: [x, y, z], s: [rx, ry, rx] }); piece(L, G_BALL(8, 4), SNOW, { p: [x, y + ry * 0.62, z], s: [rx * 0.78, ry * 0.4, rx * 0.78] }); }
    return { geo: L, h: 4.2, w: 1.1, haze: 0.15 };
  },
  cypress(rng) {                                                    // a narrow dark column
    const L = []; piece(L, G_CYL(6), '#5d4330', { p: [0, 0.2, 0], s: [0.08, 0.4, 0.08] });
    for (let i = 0; i < 6; i++) { const u = i / 6, rx = lerp(0.36, 0.14, u * u), y = 0.7 + u * 3.1; piece(L, G_BALL(7, 5), i % 2 ? '#3d7a66' : '#35705e', { p: [0, y, 0], s: [rx, 0.55, rx] }); if (i % 2) piece(L, G_BALL(6, 4), SNOW2, { p: [0, y + 0.3, 0], s: [rx * 0.7, 0.1, rx * 0.7] }); }
    return { geo: L, h: 4.2, w: 0.4, haze: 0.16 };
  },
  snag(rng) {                                                       // a dead trunk with a few broken stubs
    const L = []; piece(L, G_CYL(6, 0.45), '#8a7967', { p: [0, 1.1, 0], s: [0.14, 2.2, 0.14] });
    for (let i = 0; i < 3; i++) limb(L, '#7b6a58', [0, 0.9 + i * 0.45, 0], dirAt(0.9 + rng() * 0.3, i * 2.2 + rng()), 0.45 + rng() * 0.25, 0.04);
    piece(L, G_BALL(6, 4), SNOW, { p: [0, 2.22, 0], s: [0.1, 0.06, 0.1] });
    return { geo: L, h: 2.3, w: 0.6, haze: 0.14 };
  },
  bush(rng) {                                                       // low brown-and-olive scrub with a cap of snow
    const L = [];
    for (let i = 0; i < 4; i++) { const a = i * 1.6 + rng(), r = 0.2 + rng() * 0.12; piece(L, G_ICO, i % 2 ? '#8b6f4e' : '#6b7a52', { p: [Math.cos(a) * 0.22, 0.2 + rng() * 0.1, Math.sin(a) * 0.22], r: [rng() * 3, rng() * 3, 0], s: [r * 1.3, r, r * 1.3] }); }
    piece(L, G_BALL(7, 4), SNOW, { p: [0, 0.42, 0], s: [0.34, 0.1, 0.34] });
    return { geo: L, h: 0.55, w: 0.45, haze: 0.1 };
  },
  rock(rng) {
    const L = []; piece(L, G_ROCK, '#9fa3ad', { p: [0, 0.28, 0], r: [rng(), rng() * 3, 0], s: [0.7, 0.5, 0.6] });
    piece(L, G_BALL(8, 4), SNOW, { p: [0, 0.6, 0], s: [0.6, 0.16, 0.5] });
    return { geo: L, h: 0.8, w: 0.6, haze: 0.1 };
  },
};

/** distance from a point to a polyline */
const distToPath = (x, z, pts) => { let best = 1e9; for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t))); } return best; };

export const WOODS = {
  clearings: [{ id: 'camp', x: -13.5, z: -16.6, r: 3.8 }, { id: 'meadow', x: 3.6, z: -17.2, r: 4.2 }, { id: 'glade', x: 16.6, z: -17.8, r: 3.6 }],
  trails: [
    [[-9.2, -9.6], [-10.6, -13.0], [-13.5, -16.6]],
    [[1.8, -9.8], [2.8, -13.6], [3.6, -17.2]],
    [[14.6, -9.8], [15.4, -13.8], [16.6, -17.8]],
    [[-13.5, -16.6], [-5.0, -18.6], [3.6, -17.2], [11.0, -19.4], [16.6, -17.8]],
  ],
  minZ: -23.4,                                                       // how far back people may walk
};

export function buildForest({ group, obstacles, updaters, hazeMats, laneX = [10.5, -6.5], walkX = 18.6, seed = 'winter-woods-1', keep = [] }) {
  const rng = seeded(hash(seed)), N1 = noiseField(seeded(hash(seed + 'a'))), N2 = noiseField(seeded(hash(seed + 'b')));
  const placed = [], inst = Object.fromEntries(Object.keys(SPECIES).map((k) => [k, []]));
  const inClearing = (x, z, pad = 0) => WOODS.clearings.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + pad);
  const onTrail = (x, z, pad = 0) => WOODS.trails.some((t) => distToPath(x, z, t) < 1.55 + pad);
  // the camera looks from the front: keep a widening strip open in front of every clearing so the camp, meadow and glade can be seen (only scrub grows there)
  const inSight = (x, z) => WOODS.clearings.some((c) => z > c.z && z < c.z + 9 && Math.abs(x - c.x) < c.r * 0.62 + (z - c.z) * 0.16);
  const onLane = (x, z, pad = 0) => z < -9 && laneX.some((lx) => Math.abs(x - lx) < 2.5 + pad);
  const blockedByWorld = (x, z, r) => obstacles.some((o) => (o.type === 'circle' ? Math.hypot(x - o.x, z - o.z) - o.r : Math.hypot(x - Math.min(Math.max(x, o.x0), o.x1), z - Math.min(Math.max(z, o.z0), o.z1))) < r + 0.5) || keep.some((k) => Math.hypot(x - k.x, z - k.z) < (k.r ?? 1.5) + r);
  const crowded = (x, z, r) => placed.some((q) => Math.hypot(q.x - x, q.z - z) < (q.r + r) * 0.9);
  const pickKind = (x, z, back) => {
    const n1 = N1(x * 0.08 + 7, z * 0.08 + 3), n2 = N2(x * 0.1 + 1, z * 0.1 + 9);
    const w = { spruce: 2.4, fir: 0.7 + 2.4 * smoothstep(0.5, 0.78, n1), frosted: 1.4 + 1.2 * (1 - n1), scots: 0.7 + 2.0 * smoothstep(0.45, 0.7, N2(x * 0.14 + 20, z * 0.14 + 5)), cypress: 0.35 + 0.9 * smoothstep(0.5, 0.8, n1), birch: 0.6 + 4 * smoothstep(0.48, 0.72, n2), oak: 0.9 + 2.6 * smoothstep(0.45, 0.8, 1 - n1) * (1 - back * 0.6), snag: 0.2 };
    let t = 0; for (const k in w) t += w[k]; let r = rng() * t; for (const k in w) { r -= w[k]; if (r <= 0) return k; } return 'spruce';
  };
  const cache = {}; const build = (k) => (cache[k] ||= SPECIES[k](seeded(hash(seed + k))));
  const place = (kind, x, z, s) => {
    const sp = build(kind), back = smoothstep(-14, -25, z);
    const sxz = s * (0.86 + rng() * 0.3), sy = s * (0.88 + rng() * 0.3), yaw = rng() * 6.28;
    const tint = new THREE.Color(['#ffffff', '#e8f4ff', '#f4f6dc', '#d9e9f0', '#fbf1e6'][Math.floor(rng() * 5)]).multiplyScalar(0.84 + rng() * 0.22).lerp(new THREE.Color('#a9bfe4'), back * 0.62);
    const lean = (rng() - 0.5) * 0.09, lean2 = (rng() - 0.5) * 0.09;
    _m.compose(_p.set(x, 0, z), _q.setFromEuler(_e.set(lean, yaw, lean2)), _s.set(sxz, sy, sxz));
    inst[kind].push({ m: _m.clone(), c: tint });
    const r = sp.w * sxz * 0.55; placed.push({ x, z, r });
    if (Math.abs(x) < walkX && z > WOODS.minZ - 0.3 && sp.w * sxz > 0.5) obstacles.push({ type: 'circle', x, z, r: Math.max(0.3, 0.2 + sp.w * sxz * 0.16) });
    return r;
  };
  // overstorey: dart-throwing until the floor is full, denser and taller toward the back
  const zones = [{ x0: -35, x1: 35, z0: -27.0, z1: -10.2 }, { x0: 22.2, x1: 36, z0: -10.2, z1: -4.8 }, { x0: -36, x1: -22.2, z0: -10.2, z1: -4.8 }];
  let tries = 0, stands = 0;
  for (let i = 0; i < 9000 && stands < 330; i++) {
    tries++;
    const zn = zones[rng() < 0.78 ? 0 : 1 + Math.floor(rng() * 2)], x = lerp(zn.x0, zn.x1, rng()), z = lerp(zn.z0, zn.z1, rng());
    if (inClearing(x, z, 0.9) || onTrail(x, z) || onLane(x, z) || inSight(x, z) || x < -35 || x > 35) continue;
    const back = smoothstep(-14, -25, z), kind = pickKind(x, z, back), sp = build(kind);
    let s = (0.8 + rng() * 0.8) * (1 + back * 0.75); if (kind === 'frosted' || kind === 'snag') s *= 0.9;
    const r = sp.w * s * 0.55;
    if (blockedByWorld(x, z, r) || crowded(x, z, r)) continue;
    place(kind, x, z, s); stands++;
  }
  // understorey: scrub and boulders in the gaps
  let under = 0;
  for (let i = 0; i < 4000 && under < 150; i++) {
    const zn = zones[rng() < 0.82 ? 0 : 1 + Math.floor(rng() * 2)], x = lerp(zn.x0, zn.x1, rng()), z = lerp(zn.z0, zn.z1, rng());
    if (inClearing(x, z, 0.3) || onTrail(x, z, 0.2) || onLane(x, z, 0.3) || x < -35 || x > 35) continue;
    const kind = rng() < 0.8 ? 'bush' : 'rock', sp = build(kind), s = 0.7 + rng() * 0.9, r = sp.w * s * 0.55;
    if (blockedByWorld(x, z, r) || placed.some((q) => Math.hypot(q.x - x, q.z - z) < (q.r + r) * 0.7)) continue;
    place(kind, x, z, s); under++;
  }
  // meshes: one instanced mesh per kind
  const uT = { value: 0 }, uWind = { value: 0 }, uQuake = { value: 0 }, meshes = [];
  const stats = { total: 0, byKind: {}, obstacles: 0 };
  for (const kind of Object.keys(SPECIES)) {
    const list = inst[kind]; if (!list.length) continue;
    const sp = build(kind), geo = mergeGeometries(sp.geo, false); geo.computeVertexNormals?.();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = uT; sh.uniforms.uWind = uWind; sh.uniforms.uQuake = uQuake;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT; uniform float uWind; uniform float uQuake;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23; float hh = max(position.y, 0.0); float k = hh * hh * 0.03;
          // still by default: a tree only stirs when its own slow clocks line up (a gust finds it), and real wind from the weather moves them all
          float gust = pow(max(0.0, sin(uT * 0.173 + ph * 3.1) * sin(uT * 0.109 + ph * 1.7)), 3.0) * 6.0;
          float amt = 0.015 + min(gust, 1.0) * 0.55 + uWind * 0.8;
          transformed.x += sin(uT * 1.5 + ph) * k * amt + sin(uT * 36.0 + ph) * uQuake * k * 1.6;
          transformed.z += cos(uT * 1.2 + ph * 1.3) * k * amt * 0.7 + cos(uT * 41.0 + ph) * uQuake * k * 1.6;
        #endif`);
    };
    const mesh = new THREE.InstancedMesh(geo, mat, list.length); mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false; mesh.userData.forest = kind;
    list.forEach((it, i) => { mesh.setMatrixAt(i, it.m); mesh.setColorAt(i, it.c); }); mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
    group.add(mesh); meshes.push(mesh); hazeMats.push({ m: mat, haze: sp.haze });
    stats.byKind[kind] = list.length; stats.total += list.length;
  }
  stats.obstacles = obstacles.length;
  updaters.push((dt, env) => { uT.value += dt; uWind.value = Math.min(1, env.wind || 0); uQuake.value = env.quake || 0; });

  // trails: a faintly worn, slightly cooler strip of snow through the trees
  const trailTex = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 8; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 64, 0); gr.addColorStop(0, 'rgba(120,140,175,0)'); gr.addColorStop(0.28, 'rgba(105,128,170,0.36)'); gr.addColorStop(0.72, 'rgba(105,128,170,0.36)'); gr.addColorStop(1, 'rgba(120,140,175,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 8); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const trailMat = new THREE.MeshBasicMaterial({ map: trailTex, transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide });
  for (const path of WOODS.trails) {
    const curve = new THREE.CatmullRomCurve3(path.map(([x, z]) => new THREE.Vector3(x, 0, z))), pts = curve.getPoints(40), pos = [], uv = [], idx = [];
    pts.forEach((p, i) => { const q = pts[Math.min(i + 1, pts.length - 1)], pr = pts[Math.max(i - 1, 0)], tx = q.x - pr.x, tz = q.z - pr.z, L = Math.hypot(tx, tz) || 1, nx = -tz / L, nz = tx / L, w = 0.95;
      pos.push(p.x + nx * w, 0.04, p.z + nz * w, p.x - nx * w, 0.04, p.z - nz * w); uv.push(0, i / 40, 1, i / 40); if (i < pts.length - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, trailMat); m.renderOrder = 2; m.receiveShadow = false; group.add(m);
  }
  return { meshes, stats, tries, clearings: WOODS.clearings, trails: WOODS.trails, count: stats.total };
}
