// Weather + ambient particles: rain, snow, splashes, drifting clouds, and a small puff pool
// used for chimney smoke, quake dust and snow shaken off trees.
import * as THREE from 'three';
import { rnd, clamp, lerp } from './shapes.js';
import { makeCloud } from './props.js';

const RAIN_N = 2200, SNOW_N = 1500, SPLASH_N = 70, PUFF_N = 110, CLOUD_N = 6;
const RAIN_MAX = 9000, SNOW_MAX = 7000;          // capacity: a wide world (vol.density > 1) fills more of it, a small box still draws RAIN_N / SNOW_N
const _o = new THREE.Object3D();
const CLOUD_SHADE = new THREE.Color('#cfd9e6'); // cool blue-gray for shaded cloud undersides (day only)

let _puffTex = null;
/** Soft round puff (smoke, dust, thrown snow): a blurred disc, so overlaps blend like a plume instead of showing sphere edges. */
function puffTexture() {
  if (_puffTex) return _puffTex;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); _puffTex = new THREE.CanvasTexture(c); _puffTex.colorSpace = THREE.SRGBColorSpace; return _puffTex;
}

const SNOW_VERT = `
uniform float uZ0, uZ1, uNearSoft;
varying vec2 vUv;
varying float vNear;
void main() {
  vUv = uv;
  float s = length(vec3(instanceMatrix[0].xyz));
  vNear = clamp((instanceMatrix[3].z - uZ0) / max(1.0, uZ1 - uZ0), 0.0, 1.0) * uNearSoft;
  vec4 mvCenter = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mvCenter.xy += position.xy * s;
  gl_Position = projectionMatrix * mvCenter;
}`;

const SNOW_FRAG = `
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying float vNear;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  if (r >= 1.0) discard;
  float inner = mix(0.28, 0.0, vNear);
  float shape = smoothstep(1.0, inner, r);
  float soft = pow(shape, mix(1.25, 1.65, vNear));
  float alpha = soft * uOpacity * mix(0.92, 0.58, vNear);
  gl_FragColor = vec4(uColor, alpha);
}`;

export class WeatherFX {
  constructor(parent) {
    this.group = new THREE.Group(); parent.add(this.group);
    // rain streaks
    this.rainMat = new THREE.MeshBasicMaterial({ color: '#d4e8ff', transparent: true, opacity: 0.5, depthWrite: false });
    this.rain = new THREE.InstancedMesh(new THREE.BoxGeometry(0.02, 0.8, 0.02), this.rainMat, RAIN_MAX);
    this.rain.frustumCulled = false; this.group.add(this.rain);
    this.rainP = Array.from({ length: RAIN_N }, () => ({ x: rnd(-14, 14), y: rnd(0, 10), z: rnd(-8.5, 8.5), v: rnd(12, 18), len: rnd(0.55, 1.5) }));
    // snow: camera-facing soft radial billboards (2 tris/flake, feathered edge & depth-attenuated translucency)
    this.snowMat = new THREE.ShaderMaterial({
      vertexShader: SNOW_VERT, fragmentShader: SNOW_FRAG, transparent: true, depthWrite: false,
      uniforms: {
        uColor: { value: new THREE.Color('#eef5ff') },
        uOpacity: { value: 0.8 },
        uZ0: { value: -7.5 }, uZ1: { value: 7.5 }, uNearSoft: { value: 0.0 },
      },
    });
    this.snowMat.opacity = 0.8;
    this.snow = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.15, 0.15), this.snowMat, SNOW_MAX);
    this.snow.frustumCulled = false; this.group.add(this.snow);
    this.snowP = Array.from({ length: SNOW_N }, () => ({ x: rnd(-8.5, 8.5), y: rnd(0, 10), z: rnd(-8.5, 8.5), v: rnd(0.9, 1.9), ph: rnd(0, 6), s: rnd(0.6, 1.7) }));
    // splashes
    this.splashes = Array.from({ length: SPLASH_N }, () => {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.14, 20), new THREE.MeshBasicMaterial({ color: '#f2f8ff', transparent: true, opacity: 0, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.visible = false; this.group.add(m); return { m, t: 1, life: 0.5 };
    });
    this.splashAcc = 0;
    // puffs
    this.puffs = Array.from({ length: PUFF_N }, () => {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTexture(), color: '#fff', transparent: true, opacity: 0, depthWrite: false }));
      m.visible = false; this.group.add(m); return { m, life: 0, age: 0 };
    });
    // clouds
    this.clouds = [];
    for (let i = 0; i < CLOUD_N; i++) {
      const c = makeCloud(rnd(0.75, 1.15));
      c.userData.sx = rnd(-8.5, 8.5); c.userData.sy = rnd(5.4, 7.0); c.userData.v = rnd(0.14, 0.3);
      this.group.add(c); this.clouds.push(c);
    }
    this.cloudColor = new THREE.Color('#fffdf8'); this._tmp = new THREE.Color();
    this.cloudsOn = true; this.vol = { x0: -7.5, x1: 7.5, z0: -7.5, z1: 7.5, top: 10 };
  }

  /** Where precipitation lives (a deep shadow box needs a different volume than a floating slab). */
  setVolume(v) {
    this.vol = { x0: -7.5, x1: 7.5, z0: -7.5, z1: 7.5, top: 10, ...(v || {}) };
    const V = this.vol, k = V.density ?? 1;
    while (this.rainP.length < Math.min(RAIN_MAX, RAIN_N * k)) this.rainP.push({ x: 0, y: 0, z: 0, v: rnd(12, 18), len: rnd(0.55, 1.5) });      // a wide world grows the pool; the small box keeps its own size
    while (this.snowP.length < Math.min(SNOW_MAX, SNOW_N * k)) this.snowP.push({ x: 0, y: 0, z: 0, v: rnd(0.9, 1.9), ph: rnd(0, 6), s: rnd(0.6, 1.7) });
    for (const p of this.rainP) { p.x = rnd(V.x0, V.x1); p.z = rnd(V.z0, V.z1); p.y = rnd(0, V.top); }
    for (const p of this.snowP) { p.x = rnd(V.x0, V.x1); p.z = rnd(V.z0, V.z1); p.y = rnd(0, V.top); }
  }

  puff(x, y, z, o = {}) {
    const p = this.puffs.find((q) => q.life <= 0); if (!p) return;
    p.life = o.life ?? 2; p.age = 0; p.o = { vx: 0, vy: 0.5, vz: 0, size: 0.2, grow: 1.5, opacity: 0.6, gravity: 0, color: '#ffffff', ...o };
    p.m.position.set(x, y, z); p.m.scale.setScalar(p.o.size * 2); p.m.material.color.set(p.o.color); p.m.material.opacity = p.o.opacity; p.m.visible = true;
  }

  /** env: { dt, wind, precipKind, precipI, clouds, bounds } */
  update(dt, env) {
    const dir = env.windDir ?? 1, wind = env.wind, wx = wind * 4.5 * dir;
    // rain
    const rainOn = env.precipKind === 'rain' ? env.precipI : 0;
    const dens = this.vol.density ?? 1;                                                  // a wide world needs more drops (and fatter ones) to read at the same strength
    this.rain.visible = rainOn > 0.02; this.rain.count = Math.floor(Math.min(RAIN_MAX, RAIN_N * dens) * Math.min(1, rainOn * 1.05));
    this.rainMat.opacity = (0.3 + rainOn * 0.28) * (1 - env.night * 0.5); this.rainMat.color.set('#d4e8ff').lerp(this._tmp.set('#7f95bd'), env.night * 0.8);
    if (this.rain.visible) {
      for (let i = 0; i < this.rain.count; i++) {
        const p = this.rainP[i]; p.y -= p.v * dt; p.x += wx * dt;
        if (p.y < 0) { p.y = rnd(this.vol.top * 0.8, this.vol.top * 1.05); p.x = rnd(this.vol.x0, this.vol.x1); p.z = rnd(this.vol.z0, this.vol.z1); }
        if (p.x > this.vol.x1 + 0.5) p.x = this.vol.x0 - 0.5; if (p.x < this.vol.x0 - 0.5) p.x = this.vol.x1 + 0.5;
        _o.position.set(p.x, p.y, p.z); _o.rotation.set(0, 0, -Math.atan2(wx, p.v)); _o.scale.set(this.vol.rainW ?? 1, p.len * (this.vol.rainL ?? 1), this.vol.rainW ?? 1); _o.updateMatrix(); this.rain.setMatrixAt(i, _o.matrix);
      }
      this.rain.instanceMatrix.needsUpdate = true; _o.scale.setScalar(1);
    }
    // snow
    const snowOn = env.precipKind === 'snow' ? env.precipI : 0;
    this.snow.visible = snowOn > 0.02; this.snow.count = Math.floor(Math.min(SNOW_MAX, SNOW_N * dens) * Math.min(1, snowOn * 1.1));
    if (this.snow.visible) {
      const su = this.snowMat.uniforms;
      su.uZ0.value = this.vol.z0; su.uZ1.value = this.vol.z1; su.uNearSoft.value = this.vol.nearSoft ?? 0;
      const baseOp = (this.vol.flakeOpacity ?? 0.82) * (1 - env.night * 0.22);
      su.uOpacity.value = baseOp; this.snowMat.opacity = baseOp;
      su.uColor.value.set('#eef5ff').lerp(this._tmp.set('#9bb0d4'), env.night * 0.65);
      const t = env.t, useCustomDepth = this.vol.flakeFar != null || this.vol.flakeNear != null;
      const fFar = this.vol.flakeFar ?? 0.55, fNear = this.vol.flakeNear ?? 0.95;
      for (let i = 0; i < this.snow.count; i++) {
        const p = this.snowP[i]; p.y -= p.v * dt;
        p.x += (Math.sin(t * 0.9 + p.ph) * 0.35 + wx * 0.55) * dt; p.z += Math.cos(t * 0.7 + p.ph) * 0.25 * dt;
        if (p.y < 0) { p.y = rnd(this.vol.top * 0.8, this.vol.top * 1.05); p.x = rnd(this.vol.x0, this.vol.x1); p.z = rnd(this.vol.z0, this.vol.z1); }
        if (p.x > this.vol.x1 + 0.5) p.x = this.vol.x0 - 0.5; if (p.x < this.vol.x0 - 0.5) p.x = this.vol.x1 + 0.5;
        const depth = clamp((p.z - this.vol.z0) / Math.max(1, this.vol.z1 - this.vol.z0), 0, 1);
        const dScale = useCustomDepth ? (fFar + fNear * depth) : (0.55 + 0.95 * depth);
        _o.position.set(p.x, p.y, p.z); _o.rotation.set(0, 0, 0); _o.scale.setScalar(p.s * (this.vol.flake ?? 1) * dScale); _o.updateMatrix(); this.snow.setMatrixAt(i, _o.matrix);
      }
      this.snow.instanceMatrix.needsUpdate = true; _o.scale.setScalar(1);
    }
    // rain splashes on the ground
    if (rainOn > 0.05) {
      this.splashAcc += dt * rainOn * 70;
      while (this.splashAcc >= 1) {
        this.splashAcc--;
        const s = this.splashes.find((q) => q.t >= 1); if (!s) break;
        s.t = 0; s.life = rnd(0.35, 0.6); s.m.visible = true;
        const zs = env.splashZones;
        if (zs && zs.length) { let r = Math.random() * zs.reduce((a, z) => a + z.w, 0), z = zs[0]; for (const q of zs) { r -= q.w; if (r <= 0) { z = q; break; } } s.m.position.set(rnd(z.x0, z.x1), z.y, rnd(z.z0, z.z1)); }
        else s.m.position.set(rnd(-5.6, 5.6), 0.045, rnd(-5.6, 5.6));
      }
    }
    for (const s of this.splashes) {
      if (s.t >= 1) { s.m.visible = false; continue; }
      s.t += dt / s.life; const u = Math.min(1, s.t);
      s.m.scale.setScalar(0.6 + u * 3.4); s.m.material.opacity = (1 - u) * 0.85;
    }
    // puffs
    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.age += dt;
      if (p.age >= p.life) { p.life = 0; p.m.visible = false; continue; }
      const o = p.o, u = p.age / p.life;
      o.vy -= o.gravity * dt;
      p.m.position.x += (o.vx + wind * 0.8 * dir) * dt; p.m.position.y += o.vy * dt; p.m.position.z += o.vz * dt;
      p.m.scale.setScalar(o.size * 2 * (1 + u * o.grow));
      let op = o.opacity;
      if (o.nightColor) {
        p.m.material.color.set(o.color).lerp(this._tmp.set(o.nightColor), env.night);
        op = lerp(o.opacity, o.nightOpacity ?? o.opacity * 0.55, env.night);
      }
      p.m.material.opacity = op * (1 - u) * Math.min(1, u * 6 + 0.2);
      if (p.m.position.y < 0.05 && o.gravity > 0) { p.life = 0; p.m.visible = false; }
    }
    // clouds
    const cover = clamp(env.clouds, 0, 1), dark = clamp(env.overcast ?? 0, 0, 1);
    const show = Math.round(1 + cover * (CLOUD_N - 1));
    this.cloudColor.set(env.cloudColor || '#fffdf8');
    this._tmp.set('#8d97a4'); this.cloudColor.lerp(this._tmp, dark * 0.85);
    // dim clouds at night
    this._tmp.set('#3c4872'); this.cloudColor.lerp(this._tmp, env.night * 0.8);
    this.clouds.forEach((c, i) => {
      const u = c.userData;
      u.sx += (u.v + wind * 0.9 * dir) * dt; if (u.sx > 9.2) u.sx = -9.2; if (u.sx < -9.2) u.sx = 9.2;
      // screen-space (sx, sy) -> world position for the 45deg/33deg isometric camera, far behind the diorama
      const z = -11, x = u.sx / 0.7071 + z, y = (u.sy + (x + z) * 0.7071 * 0.5446) / 0.8387;
      c.position.set(x, y, z);
      const edge = Math.min(1, Math.max(0, (8.6 - Math.abs(u.sx)) / 1.6));
      c.visible = this.cloudsOn && i < show && edge > 0.02;
      // warm day highlight rides the emissive; the diffuse dips toward cool blue-gray only in
      // clear day so shaded undersides read — storm/night tints above stay in charge otherwise
      u.mat.emissive.copy(this.cloudColor);
      u.mat.color.copy(this.cloudColor).lerp(CLOUD_SHADE, 0.42 * (1 - Math.max(dark, env.night)));
      u.mat.emissiveIntensity = lerp(0.3, 0.1, Math.max(dark, env.night));
      u.mat.opacity = 0.95 * edge;
    });
  }
}
