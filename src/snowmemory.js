// Snow that remembers. Every step presses the snow: places people really walk wear into soft blue-shadowed paths, a heavy snowfall
// slowly smooths them away, and the routes people choose lean toward the ones already worn - so real desire paths (the fire to the
// pond, the stalls to the well) grow out of use. The map is plain data (unit-tested in tests/snowmemory.test.js); the overlay that
// draws it over the pre-rendered snow is the only part that touches three.js.
import * as THREE from 'three';

export const SNOW_GRID = { x0: -40, x1: 40, z0: -74, z1: 24, cell: 0.25 };
const DECAY_BASE = 1 / (14 * 3600);        // untouched paths fade over about a day (rate per second): only what is used again and again stays
const DECAY_SNOW = 0.0008;                  // ...and a heavy snowfall (intensity 1) halves them every ~15 minutes of falling snow

export function makeTrampleMap(g = SNOW_GRID) {
  const nx = Math.round((g.x1 - g.x0) / g.cell), nz = Math.round((g.z1 - g.z0) / g.cell);
  const data = new Float32Array(nx * nz), mask = new Uint8Array(nx * nz).fill(1);
  const cellOf = (x, z) => { const i = Math.floor((x - g.x0) / g.cell), j = Math.floor((z - g.z0) / g.cell); return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : j * nx + i; };
  const api = {
    nx, nz, data, mask, g,
    /** cells inside a rectangle never take footprints (cobbles, house floors, the ice) */
    block(x0, x1, z0, z1) { for (let j = Math.max(0, Math.floor((z0 - g.z0) / g.cell)); j <= Math.min(nz - 1, Math.floor((z1 - g.z0) / g.cell)); j++) for (let i = Math.max(0, Math.floor((x0 - g.x0) / g.cell)); i <= Math.min(nx - 1, Math.floor((x1 - g.x0) / g.cell)); i++) mask[j * nx + i] = 0; },
    blockEllipse(cx, cz, rx, rz) { for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = g.x0 + (i + 0.5) * g.cell, z = g.z0 + (j + 0.5) * g.cell; if (((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2 < 1) mask[j * nx + i] = 0; } },
    /** one body pressing the snow at (x, z): soft round brush, amount in map units */
    stamp(x, z, amount, r = 0.5) {
      const i0 = Math.floor((x - r - g.x0) / g.cell), i1 = Math.floor((x + r - g.x0) / g.cell), j0 = Math.floor((z - r - g.z0) / g.cell), j1 = Math.floor((z + r - g.z0) / g.cell);
      for (let j = Math.max(0, j0); j <= Math.min(nz - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(nx - 1, i1); i++) {
        const k = j * nx + i; if (!mask[k]) continue;
        const d = Math.hypot(g.x0 + (i + 0.5) * g.cell - x, g.z0 + (j + 0.5) * g.cell - z); if (d >= r) continue;
        const v = data[k] + amount * (1 - d / r); data[k] = v > 1 ? 1 : v;
      }
    },
    /** time passes (and it may be snowing): worn snow slowly fills back in */
    decay(dt, snowI = 0) { const f = Math.exp(-(DECAY_BASE + DECAY_SNOW * Math.max(0, snowI)) * dt); for (let k = 0; k < data.length; k++) data[k] *= f; },
    at(x, z) { const k = cellOf(x, z); return k < 0 ? 0 : data[k]; },
    mean() { let s = 0, n = 0; for (let k = 0; k < data.length; k++) if (mask[k]) { s += data[k]; n++; } return n ? s / n : 0; },
    /** how concentrated the wear is (0 = spread evenly, 1 = all in one place): rises as real paths form */
    gini() {
      const v = []; for (let k = 0; k < data.length; k++) if (mask[k]) v.push(data[k]); v.sort((a, b) => a - b);
      const n = v.length; let s = 0, w = 0; for (let i = 0; i < n; i++) { s += v[i]; w += (i + 1) * v[i]; }
      return s > 0 ? (2 * w) / (n * s) - (n + 1) / n : 0;
    },
    /** a 0.5 m copy (max of 2 x 2 cells) as base64 bytes, small enough for localStorage */
    encode() {
      const w = nx >> 1, h = nz >> 1, out = new Uint8Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const a = j * 2 * nx + i * 2; out[j * w + i] = Math.round(Math.max(data[a], data[a + 1], data[a + nx], data[a + nx + 1]) * 255); }
      let s = ''; for (let k = 0; k < out.length; k += 0x8000) s += String.fromCharCode.apply(null, out.subarray(k, k + 0x8000));
      return typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64');
    },
    decode(b64, elapsedSec = 0) {
      const s = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary'), w = nx >> 1, h = nz >> 1; if (s.length !== w * h) return false;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const v = s.charCodeAt(j * w + i) / 255, a = j * 2 * nx + i * 2; for (const o of [a, a + 1, a + nx, a + nx + 1]) data[o] = mask[o] ? v : 0; }
      if (elapsedSec > 0) api.decay(elapsedSec, 0);
      return true;
    },
  };
  return api;
}

const VERT = `varying vec2 vW; void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const FRAG = `precision highp float; varying vec2 vW; uniform sampler2D tMap; uniform vec4 uGrid; uniform vec3 uCol; uniform float uAmt;
void main() {
  vec2 uv = (vW - uGrid.xy) / uGrid.zw;
  float t = texture2D(tMap, uv).r;
  // broken, wandering edges from smooth low-frequency noise (about a metre across): a worn lane, not an airbrushed band and not static
  float n = 0.5 + 0.25 * sin(vW.x * 1.9 + 1.7 * sin(vW.y * 1.1)) * sin(vW.y * 2.3 + 0.8 * sin(vW.x * 1.3)) + 0.25 * sin(vW.x * 0.7 + vW.y * 0.9);
  float a = smoothstep(0.22, 0.95, t * (0.7 + 0.6 * n)) * uAmt;
  gl_FragColor = vec4(uCol, a);
}`;

export const TRAMPLE_HEARTBEAT_S = 300;      // >= 5 min slow heartbeat when changed
export const TRAMPLE_MIN_INTERVAL_S = 60;    // never write more often than once a minute on major change
export const TRAMPLE_CHANGE_DELTA = 0.035;   // meaningful change (~snowfall wipe or heavy wear; normal daytime walking rides the 5 min heartbeat)

/** Rate-limited persistence controller: writes on meaningful change, slow heartbeat (>= 5 min), or explicit pagehide flush. */
export function makeTrampleSaver(trample, { storage = null, key = 'mw-trample-v1', now = () => Date.now(), heartbeatSec = TRAMPLE_HEARTBEAT_S, minIntervalSec = TRAMPLE_MIN_INTERVAL_S, changeDelta = TRAMPLE_CHANGE_DELTA } = {}) {
  let sinceWrite = 0, dirtyAge = 0, checkAcc = 0, dirty = false, lastMean = trample.mean(), writes = 0;
  const writeNow = () => {
    if (!storage) return false;
    try {
      storage.setItem(key, JSON.stringify({ t: now(), b: trample.encode() }));
      sinceWrite = 0; dirtyAge = 0; checkAcc = 0; dirty = false; lastMean = trample.mean(); writes++;
      return true;
    } catch { return false; }
  };
  return {
    markDirty() { if (!dirty) { dirty = true; dirtyAge = 0; } },
    tick(dt) {
      sinceWrite += dt;
      if (!dirty) return false;
      dirtyAge += dt;
      checkAcc += dt;
      if (checkAcc < 5 && dirtyAge < heartbeatSec) return false;
      checkAcc = 0;
      const delta = Math.abs(trample.mean() - lastMean);
      if ((delta >= changeDelta && sinceWrite >= minIntervalSec) || (dirtyAge >= heartbeatSec && sinceWrite >= heartbeatSec)) return writeNow();
      return false;
    },
    flush() {
      if (!dirty && Math.abs(trample.mean() - lastMean) < 1e-6) return false;
      return writeNow();
    },
    get writes() { return writes; },
  };
}

/** The overlay: a thin plane just above the snow, drawn only where somebody has walked; the plate's depth hides it behind houses and drifts. */
export function makeTrampleOverlay(map, { y = 0.03, renderOrder = -800 } = {}) {
  const { nx, nz, g } = map, bytes = new Uint8Array(nx * nz);
  const tex = new THREE.DataTexture(bytes, nx, nz, THREE.RedFormat, THREE.UnsignedByteType); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    uniforms: { tMap: { value: tex }, uGrid: { value: new THREE.Vector4(g.x0, g.z0, g.x1 - g.x0, g.z1 - g.z0) }, uCol: { value: new THREE.Color('#9fb0d6') }, uAmt: { value: 0.3 } } });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(g.x1 - g.x0, g.z1 - g.z0), mat); mesh.rotation.x = -Math.PI / 2; mesh.position.set((g.x0 + g.x1) / 2, y, (g.z0 + g.z1) / 2); mesh.renderOrder = renderOrder; mesh.frustumCulled = false;
  return { mesh, upload() { const d = map.data; for (let k = 0; k < d.length; k++) bytes[k] = d[k] * 255; tex.needsUpdate = true; }, setNight(n) { mat.uniforms.uCol.value.set(n > 0.5 ? '#56639a' : '#9fb0d6'); mat.uniforms.uAmt.value = 0.3 - 0.06 * n; } };
}
