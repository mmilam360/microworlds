// Soft, rounded primitives + small math helpers. Art direction: clean isometric,
// functional forms, soft cozy edges — so almost everything is a rounded box,
// capsule or sphere with matte materials.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const rnd = (a, b) => a + Math.random() * (b - a);
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const damp = (a, b, lam, dt) => lerp(a, b, 1 - Math.exp(-lam * dt));
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const wrapAngle = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

const mats = new Map();
export function mat(color, { rough = 0.95, metal = 0, opacity = 1 } = {}) {
  const key = `${color}|${rough}|${metal}|${opacity}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, transparent: opacity < 1, opacity });
    mats.set(key, m);
  }
  return m;
}
export function glowMat(color, intensity = 1.4) {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.6 });
}

const geoCache = new Map();
function cached(key, make) { let g = geoCache.get(key); if (!g) { g = make(); geoCache.set(key, g); } return g; }

function finish(mesh, shadow = true) { mesh.castShadow = shadow; mesh.receiveShadow = true; return mesh; }

export function rbox(w, h, d, color, { r, seg = 4, material, shadow = true } = {}) {
  const rad = Math.min(r ?? Math.min(w, h, d) * 0.22, Math.min(w, h, d) / 2 - 0.002);
  const g = cached(`rb${w}|${h}|${d}|${rad}|${seg}`, () => new RoundedBoxGeometry(w, h, d, seg, rad));
  return finish(new THREE.Mesh(g, material || mat(color)), shadow);
}
export function ball(r, color, { ws = 28, hs = 18, material } = {}) {
  return finish(new THREE.Mesh(cached(`b${r}|${ws}|${hs}`, () => new THREE.SphereGeometry(r, ws, hs)), material || mat(color)));
}
export function cyl(rt, rb, h, color, seg = 22, material) {
  return finish(new THREE.Mesh(cached(`c${rt}|${rb}|${h}|${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg)), material || mat(color)));
}
export function cone(r, h, color, seg = 18, material) {
  return finish(new THREE.Mesh(cached(`k${r}|${h}|${seg}`, () => new THREE.ConeGeometry(r, h, seg)), material || mat(color)));
}
export function capsule(r, len, color) {
  return finish(new THREE.Mesh(cached(`p${r}|${len}`, () => new THREE.CapsuleGeometry(r, len, 6, 14)), mat(color)));
}
export function pivot(x = 0, y = 0, z = 0) { const g = new THREE.Group(); g.position.set(x, y, z); return g; }

let blobTex = null;
export function blobTexture() {
  if (!blobTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grd.addColorStop(0, 'rgba(16,14,32,0.72)'); grd.addColorStop(0.45, 'rgba(16,14,32,0.3)'); grd.addColorStop(1, 'rgba(16,14,32,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    blobTex = new THREE.CanvasTexture(c); blobTex.colorSpace = THREE.SRGBColorSpace;
  }
  return blobTex;
}

export function blobShadow(size = 0.7, opacity = 0.6) {
  const g = cached(`bs${size}`, () => new THREE.PlaneGeometry(size, size));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, opacity, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.012; m.renderOrder = 1;
  return m;
}

let glowTex = null;
export function glowTexture() {
  if (!glowTex) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); const grd = g.createRadialGradient(64, 64, 2, 64, 64, 62);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    glowTex = new THREE.CanvasTexture(c); glowTex.colorSpace = THREE.SRGBColorSpace;
  }
  return glowTex;
}

/** Soft additive halo used as a cheap bloom substitute (windows, lamps, fire, star). Opacity is driven by the theme. */
export function glowSprite(color = '#ffb866', size = 1.2) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
  s.scale.setScalar(size); s.renderOrder = 6; return s;
}
