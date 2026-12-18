// Weather + ambient particles: depth-layered volumetric rain, instanced ground splashes & crown bursts,
// house eave drips, snow (Stage 3 soft radial billboards, preserved), drifting clouds, and instanced puff pool.
import * as THREE from 'three';
import { rnd, clamp, lerp } from './shapes.js';
import { makeCloud } from './props.js';
import { makeRng } from './rainstate.js';

const SNOW_N = 1500, PUFF_N = 110, CLOUD_N = 6;
const SNOW_MAX = 7000;
const RAIN_NEAR_MAX = 420, RAIN_MID_MAX = 2100, RAIN_FAR_MAX = 1700;
const SPLASH_RING_MAX = 160, SPLASH_CROWN_MAX = 120, EAVE_DRIP_MAX = 128;
const WARM_LIGHT_MAX = 16;

const CLOUD_SHADE = new THREE.Color('#cfd9e6'); // cool blue-gray for shaded cloud undersides (day only)

let _puffTex = null;
/** Soft round puff (smoke, dust, thrown snow): a blurred disc, so overlaps blend like a plume instead of showing sphere edges. */
function puffTexture() {
  if (_puffTex) return _puffTex;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); _puffTex = new THREE.CanvasTexture(c); _puffTex.colorSpace = THREE.SRGBColorSpace; return _puffTex;
}

// ------------------------------------------------------------------ Instanced camera-facing puff billboard shader (110 Sprites -> 1 draw call)
const PUFF_VERT = `
attribute vec3 aColor;
attribute float aOpacity;
varying vec2 vUv;
varying vec3 vColor;
varying float vOpacity;
void main() {
  vUv = uv;
  vColor = aColor;
  vOpacity = aOpacity;
  float s = length(vec3(instanceMatrix[0].xyz));
  vec4 mvCenter = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mvCenter.xy += position.xy * s;
  gl_Position = projectionMatrix * mvCenter;
}`;

const PUFF_FRAG = `
precision highp float;
uniform sampler2D uMap;
varying vec2 vUv;
varying vec3 vColor;
varying float vOpacity;
void main() {
  vec4 t = texture2D(uMap, vUv);
  float a = t.a * vOpacity;
  if (a < 0.004) discard;
  gl_FragColor = vec4(t.rgb * vColor, a);
}`;

// ------------------------------------------------------------------ Stage 3 Snow shaders (depth-layered + warm lamp glow)
const SNOW_VERT = `
uniform float uZ0, uZ1, uNearSoft;
uniform vec3 uWarmLights[${WARM_LIGHT_MAX}];
varying vec2 vUv;
varying float vNear;
varying float vDepth;
varying float vWarm;
void main() {
  vUv = uv;
  float s = length(vec3(instanceMatrix[0].xyz));
  vec3 worldCenter = vec3(instanceMatrix[3].xyz);
  vDepth = clamp((worldCenter.z - uZ0) / max(1.0, uZ1 - uZ0), 0.0, 1.0);
  vNear = vDepth * uNearSoft;
  float warm = 0.0;
  for (int i = 0; i < ${WARM_LIGHT_MAX}; i++) {
    vec3 dl = worldCenter - uWarmLights[i];
    warm += exp(-dot(dl, dl) * 0.045);
  }
  vWarm = clamp(warm, 0.0, 1.0);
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
varying float vDepth;
varying float vWarm;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  if (r >= 1.0) discard;
  float inner = mix(0.24, 0.0, vNear);
  float shape = smoothstep(1.0, inner, r);
  float soft = pow(shape, mix(1.3, 1.85, vNear));
  vec3 coolFar = mix(vec3(0.76, 0.84, 0.96), uColor, smoothstep(0.0, 0.55, vDepth));
  vec3 col = mix(coolFar, vec3(1.0, 0.87, 0.64), vWarm * 0.62);
  float depthFade = mix(0.58, 1.0, smoothstep(0.0, 0.35, vDepth));
  float alpha = soft * uOpacity * depthFade * mix(0.78, 0.26, vNear) * (1.0 + vWarm * 0.25);
  gl_FragColor = vec4(col, alpha);
}`;

// ------------------------------------------------------------------ Depth-layered volumetric rain shaders
const RAIN_VERT = `
attribute float aSeed;
uniform float uSlantX, uFallY, uCamZ;
uniform float uHaze, uFarFade, uWarmStrength;
uniform vec4 uCurtain0, uCurtain1;
uniform vec3 uWarmLights[${WARM_LIGHT_MAX}];
varying vec2 vUv;
varying float vWarm;
varying float vAtten;
varying float vSeed;
void main() {
  vUv = uv;
  vSeed = aSeed;
  vec3 worldCenter = vec3(instanceMatrix[3].xyz);
  float w = length(vec3(instanceMatrix[0].xyz));
  float l = length(vec3(instanceMatrix[1].xyz));

  // Orient streak along instantaneous velocity in screen XY (fixed camera looks along -Z)
  vec2 vel = vec2(uSlantX, -max(4.0, uFallY));
  vec2 dir2 = normalize(vel);
  vec2 right2 = vec2(-dir2.y, dir2.x);
  vec3 worldPos = worldCenter + vec3(right2 * (position.x * w) + dir2 * (position.y * l), 0.0);

  // Depth distance from camera for aerial perspective & haze attenuation
  float dist = max(8.0, uCamZ - worldCenter.z);
  float depthAtten = exp(-max(0.0, dist - 44.0) * (0.0055 + uHaze * 0.0085) * uFarFade);

  // Sweeping rain curtain boost
  float c0 = exp(-0.5 * pow((worldCenter.x - uCurtain0.x) * uCurtain0.z, 2.0)) * uCurtain0.w;
  float c1 = exp(-0.5 * pow((worldCenter.x - uCurtain1.x) * uCurtain1.z, 2.0)) * uCurtain1.w;
  float curtainMul = 1.0 + (c0 + c1) * 0.85;

  // Gentle vertical top-sky fade so high streaks never read as a clipped flat sheet against the upper border
  float skySoft = 1.0 - smoothstep(17.5, 28.5, worldCenter.y) * 0.45;

  vAtten = depthAtten * curtainMul * skySoft;

  // Warm lamp / bonfire catch-light (zero extra PointLights)
  float warm = 0.0;
  if (uWarmStrength > 0.01) {
    for (int i = 0; i < ${WARM_LIGHT_MAX}; i++) {
      vec3 dl = worldCenter - uWarmLights[i];
      float d2 = dot(dl, dl);
      warm += exp(-d2 * 0.042);
    }
  }
  vWarm = clamp(warm * uWarmStrength, 0.0, 1.6);

  gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
}`;

const RAIN_FRAG = `
precision highp float;
uniform vec3 uColor, uWarmColor;
uniform float uOpacity, uEdgePow, uFlash;
varying vec2 vUv;
varying float vWarm;
varying float vAtten;
varying float vSeed;
void main() {
  float across = abs(vUv.x - 0.5) * 2.0;
  if (across >= 1.0) discard;
  float edge = pow(1.0 - across * across, uEdgePow);

  float head = smoothstep(0.0, 0.13, vUv.y);
  float tail = pow(1.0 - smoothstep(0.10, 1.0, vUv.y), 1.05);
  float dropletTip = exp(-pow((vUv.y - 0.15) / 0.12, 2.0)) * 0.42;
  float along = head * (tail + dropletTip);

  float vary = 0.72 + 0.52 * vSeed;
  float alpha = edge * along * uOpacity * vAtten * vary * (1.0 + vWarm * 1.45 + uFlash * 0.50);
  if (alpha < 0.006) discard;

  vec3 col = mix(uColor, uWarmColor, clamp(vWarm * 0.82, 0.0, 0.95));
  col += vec3(0.32, 0.38, 0.50) * uFlash;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.82));
}`;

// ------------------------------------------------------------------ Instanced ground splash ring shader
const SPLASH_RING_VERT = `
attribute float aProgress;
attribute float aWarm;
varying vec2 vUv;
varying float vProg;
varying float vWarm;
void main() {
  vUv = uv;
  vProg = aProgress;
  vWarm = aWarm;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z -= 0.00018 * gl_Position.w;
}`;

const SPLASH_RING_FRAG = `
precision highp float;
uniform vec3 uColor, uWarmColor;
uniform float uOpacity;
varying vec2 vUv;
varying float vProg;
varying float vWarm;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float ringR = mix(0.18, 0.94, vProg);
  float thick = mix(0.11, 0.055, vProg);
  float d = abs(r - ringR) / thick;
  if (d >= 1.6) discard;
  float ring = exp(-d * d * 2.8);
  float fade = (1.0 - vProg) * (1.0 - vProg) * smoothstep(0.0, 0.14, vProg);
  float alpha = ring * fade * uOpacity * (1.0 + vWarm * 0.85);
  if (alpha < 0.008) discard;
  vec3 col = mix(uColor, uWarmColor, clamp(vWarm * 0.78, 0.0, 0.90));
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.65));
}`;

// ------------------------------------------------------------------ Instanced ground crown / spray burst shader
const CROWN_VERT = `
attribute float aProgress;
attribute float aWarm;
varying vec2 vUv;
varying float vProg;
varying float vWarm;
void main() {
  vUv = uv;
  vProg = aProgress;
  vWarm = aWarm;
  vec3 worldCenter = vec3(instanceMatrix[3].xyz);
  float s = length(vec3(instanceMatrix[0].xyz));
  vec3 worldPos = worldCenter + vec3(position.x * s, position.y * s * 0.62, 0.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
  gl_Position.z -= 0.00016 * gl_Position.w;
}`;

const CROWN_FRAG = `
precision highp float;
uniform vec3 uColor, uWarmColor;
uniform float uOpacity;
varying vec2 vUv;
varying float vProg;
varying float vWarm;
void main() {
  vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);
  float h = max(0.01, p.y);
  float fanSpread = mix(0.14, 0.82, vProg) * (0.35 + h * 0.95);
  float rimL = exp(-pow((p.x + fanSpread * 0.72) / 0.16, 2.0));
  float rimR = exp(-pow((p.x - fanSpread * 0.72) / 0.16, 2.0));
  float centerPlume = exp(-pow(p.x / (fanSpread * 0.95 + 0.08), 2.0)) * 0.55;
  float peakY = 4.0 * vProg * (1.0 - vProg) * 0.75 + 0.14;
  float vert = smoothstep(0.0, 0.10, p.y) * exp(-pow((p.y - peakY * 0.55) / (0.28 + vProg * 0.22), 2.0));
  float mist = (rimL * 0.65 + rimR * 0.65 + centerPlume) * vert;
  float fade = sin(clamp(vProg, 0.0, 1.0) * 3.14159) * (1.0 - 0.35 * vProg);
  float alpha = mist * fade * uOpacity * (1.0 + vWarm * 0.85);
  if (alpha < 0.01) discard;
  vec3 col = mix(uColor, uWarmColor, clamp(vWarm * 0.78, 0.0, 0.92));
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.62));
}`;

// ------------------------------------------------------------------ Instanced eave drip / gutter runoff shader
const DRIP_VERT = `
attribute float aAlpha;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vUv = uv;
  vAlpha = aAlpha;
  vec3 worldCenter = vec3(instanceMatrix[3].xyz);
  float w = length(vec3(instanceMatrix[0].xyz));
  float h = length(vec3(instanceMatrix[1].xyz));
  vec3 worldPos = worldCenter + vec3(position.x * w, position.y * h, 0.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
}`;

const DRIP_FRAG = `
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float across = abs(vUv.x - 0.5) * 2.0;
  if (across >= 1.0) discard;
  float widthAtY = mix(0.95, 0.32, smoothstep(0.15, 0.95, vUv.y));
  float normX = across / max(0.15, widthAtY);
  if (normX >= 1.0) discard;
  float body = (1.0 - normX * normX) * smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
  float glint = exp(-pow((vUv.y - 0.22) / 0.14, 2.0)) * (1.0 - normX * normX) * 0.55;
  float alpha = (body + glint) * vAlpha * uOpacity;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(uColor + vec3(0.22) * glint, clamp(alpha, 0.0, 0.82));
}`;

function setQuickMatrix(arr, idx, x, y, z, sx, sy, sz = 1) {
  const b = idx * 16;
  arr[b] = sx; arr[b + 1] = 0;  arr[b + 2] = 0;  arr[b + 3] = 0;
  arr[b + 4] = 0;  arr[b + 5] = sy; arr[b + 6] = 0;  arr[b + 7] = 0;
  arr[b + 8] = 0;  arr[b + 9] = 0;  arr[b + 10] = sz; arr[b + 11] = 0;
  arr[b + 12] = x; arr[b + 13] = y; arr[b + 14] = z; arr[b + 15] = 1;
}

function setFlatRingMatrix(arr, idx, x, y, z, scale) {
  const b = idx * 16;
  arr[b] = scale; arr[b + 1] = 0; arr[b + 2] = 0;      arr[b + 3] = 0;
  arr[b + 4] = 0;     arr[b + 5] = 0; arr[b + 6] = -scale; arr[b + 7] = 0;
  arr[b + 8] = 0;     arr[b + 9] = 1; arr[b + 10] = 0;     arr[b + 11] = 0;
  arr[b + 12] = x;    arr[b + 13] = y; arr[b + 14] = z;    arr[b + 15] = 1;
}

export class WeatherFX {
  constructor(parent) {
    this.group = new THREE.Group(); parent.add(this.group);
    this._rng = Math.random;
    this.qualityScale = 1.0;

    this._warmLights = Array.from({ length: WARM_LIGHT_MAX }, () => new THREE.Vector3(0, -999, 0));
    this._warmLightCount = 0;
    this._roofZones = [];
    this._eaveLines = [];
    this._ridgeLines = [];

    // ------------------------------------------------------------------ 3 depth-layered rain meshes
    const mkRainLayer = (maxN, { edgePow, farFade, renderOrder }) => {
      const geo = new THREE.PlaneGeometry(1, 1);
      const seeds = new Float32Array(maxN);
      for (let i = 0; i < maxN; i++) seeds[i] = Math.random();
      geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
      const mat = new THREE.ShaderMaterial({
        vertexShader: RAIN_VERT,
        fragmentShader: RAIN_FRAG,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
        uniforms: {
          uColor: { value: new THREE.Color('#c8daf0') },
          uWarmColor: { value: new THREE.Color('#ffd394') },
          uOpacity: { value: 0.35 },
          uEdgePow: { value: edgePow },
          uSlantX: { value: 0 },
          uFallY: { value: 18 },
          uCamZ: { value: 56 },
          uHaze: { value: 0.3 },
          uFarFade: { value: farFade },
          uWarmStrength: { value: 0 },
          uFlash: { value: 0 },
          uCurtain0: { value: new THREE.Vector4(0, 0, 0.1, 0) },
          uCurtain1: { value: new THREE.Vector4(0, 0, 0.1, 0) },
          uWarmLights: { value: this._warmLights },
        },
      });
      const mesh = new THREE.InstancedMesh(geo, mat, maxN);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.count = 0;
      mesh.renderOrder = renderOrder;
      this.group.add(mesh);
      return { mesh, mat, maxN, particles: [] };
    };

    this._rainFar  = mkRainLayer(RAIN_FAR_MAX,  { edgePow: 1.95, farFade: 1.30, renderOrder: 6 });
    this._rainMid  = mkRainLayer(RAIN_MID_MAX,  { edgePow: 1.40, farFade: 0.85, renderOrder: 8 });
    this._rainNear = mkRainLayer(RAIN_NEAR_MAX, { edgePow: 2.35, farFade: 0.25, renderOrder: 10 });

    this.rain = this._rainMid.mesh;
    this.rainMat = this._rainMid.mat;
    this.rainNear = this._rainNear.mesh;
    this.rainFar = this._rainFar.mesh;

    // ------------------------------------------------------------------ snow (Stage 3 soft radial billboards)
    this.snowMat = new THREE.ShaderMaterial({
      vertexShader: SNOW_VERT, fragmentShader: SNOW_FRAG, transparent: true, depthWrite: false,
      uniforms: {
        uColor: { value: new THREE.Color('#eef5ff') },
        uOpacity: { value: 0.8 },
        uZ0: { value: -7.5 }, uZ1: { value: 7.5 }, uNearSoft: { value: 0.0 },
        uWarmLights: { value: this._warmLights },
      },
    });
    this.snowMat.opacity = 0.8;
    this.snow = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.15, 0.15), this.snowMat, SNOW_MAX);
    this.snow.frustumCulled = false; this.group.add(this.snow);
    this.snowP = Array.from({ length: SNOW_N }, () => ({ x: rnd(-8.5, 8.5), y: rnd(0, 10), z: rnd(-8.5, 8.5), v: rnd(0.9, 1.9), ph: rnd(0, 6), s: rnd(0.6, 1.7) }));

    // ------------------------------------------------------------------ instanced ground splash rings (1 draw call)
    const ringGeo = new THREE.PlaneGeometry(1, 1);
    this._ringProg = new Float32Array(SPLASH_RING_MAX);
    this._ringWarm = new Float32Array(SPLASH_RING_MAX);
    ringGeo.setAttribute('aProgress', new THREE.InstancedBufferAttribute(this._ringProg, 1));
    ringGeo.setAttribute('aWarm', new THREE.InstancedBufferAttribute(this._ringWarm, 1));
    this.splashRingMat = new THREE.ShaderMaterial({
      vertexShader: SPLASH_RING_VERT, fragmentShader: SPLASH_RING_FRAG,
      transparent: true, depthTest: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: {
        uColor: { value: new THREE.Color('#e4f0ff') },
        uWarmColor: { value: new THREE.Color('#ffd08a') },
        uOpacity: { value: 0.72 },
      },
    });
    this.splashRings = new THREE.InstancedMesh(ringGeo, this.splashRingMat, SPLASH_RING_MAX);
    this.splashRings.frustumCulled = false; this.splashRings.visible = false; this.splashRings.count = 0; this.splashRings.renderOrder = -20;
    this.group.add(this.splashRings);
    this._ringPool = Array.from({ length: SPLASH_RING_MAX }, () => ({ active: false, x: 0, y: 0.06, z: 0, t: 1, life: 0.45, maxR: 0.35, warm: 0 }));

    // ------------------------------------------------------------------ instanced ground crown / spray bursts (1 draw call)
    const crownGeo = new THREE.PlaneGeometry(1, 1);
    crownGeo.translate(0, 0.5, 0);
    this._crownProg = new Float32Array(SPLASH_CROWN_MAX);
    this._crownWarm = new Float32Array(SPLASH_CROWN_MAX);
    crownGeo.setAttribute('aProgress', new THREE.InstancedBufferAttribute(this._crownProg, 1));
    crownGeo.setAttribute('aWarm', new THREE.InstancedBufferAttribute(this._crownWarm, 1));
    this.splashCrownMat = new THREE.ShaderMaterial({
      vertexShader: CROWN_VERT, fragmentShader: CROWN_FRAG,
      transparent: true, depthTest: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: {
        uColor: { value: new THREE.Color('#e8f3ff') },
        uWarmColor: { value: new THREE.Color('#ffd394') },
        uOpacity: { value: 0.78 },
      },
    });
    this.splashCrowns = new THREE.InstancedMesh(crownGeo, this.splashCrownMat, SPLASH_CROWN_MAX);
    this.splashCrowns.frustumCulled = false; this.splashCrowns.visible = false; this.splashCrowns.count = 0; this.splashCrowns.renderOrder = -18;
    this.group.add(this.splashCrowns);
    this._crownPool = Array.from({ length: SPLASH_CROWN_MAX }, () => ({ active: false, x: 0, y: 0.055, z: 0, t: 1, life: 0.24, size: 0.24, warm: 0 }));
    this.splashAcc = 0;

    // ------------------------------------------------------------------ instanced house eave drips (1 draw call)
    const dripGeo = new THREE.PlaneGeometry(1, 1);
    this._dripAlpha = new Float32Array(EAVE_DRIP_MAX);
    dripGeo.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(this._dripAlpha, 1));
    this.eaveDripMat = new THREE.ShaderMaterial({
      vertexShader: DRIP_VERT, fragmentShader: DRIP_FRAG,
      transparent: true, depthTest: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: {
        uColor: { value: new THREE.Color('#d8e8fa') },
        uOpacity: { value: 0.56 },
      },
    });
    this.eaveDrips = new THREE.InstancedMesh(dripGeo, this.eaveDripMat, EAVE_DRIP_MAX);
    this.eaveDrips.frustumCulled = false; this.eaveDrips.visible = false; this.eaveDrips.count = 0; this.eaveDrips.renderOrder = 7;
    this.group.add(this.eaveDrips);
    this._dripPool = Array.from({ length: EAVE_DRIP_MAX }, () => ({ active: false, x: 0, y: 0, z: 0, vy: 0, w: 0.05, h: 0.28, alpha: 0 }));
    this._dripAcc = 0;
    this._ridgeMistAcc = 0;

    // ------------------------------------------------------------------ instanced puffs (smoke, embers, dust, snowballs, breath -> 1 draw call!)
    // Preserves `this.puffs[i].m` surface (`visible`, `position`, `scale`, `material`) so QA probes like qa/rain.mjs work identically.
    const puffGeo = new THREE.PlaneGeometry(1, 1);
    this._puffColor = new Float32Array(PUFF_N * 3);
    this._puffOpacity = new Float32Array(PUFF_N);
    puffGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(this._puffColor, 3));
    puffGeo.setAttribute('aOpacity', new THREE.InstancedBufferAttribute(this._puffOpacity, 1));
    this.puffMat = new THREE.ShaderMaterial({
      vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG,
      transparent: true, depthTest: true, depthWrite: false, fog: false,
      uniforms: { uMap: { value: puffTexture() } },
    });
    this.puffMesh = new THREE.InstancedMesh(puffGeo, this.puffMat, PUFF_N);
    this.puffMesh.frustumCulled = false; this.puffMesh.visible = false; this.puffMesh.count = 0; this.puffMesh.renderOrder = 5;
    this.group.add(this.puffMesh);
    const fx = this;
    this.puffs = Array.from({ length: PUFF_N }, () => {
      let _vis = false;
      const m = {
        get visible() { return _vis; },
        set visible(v) {
          const nv = !!v;
          if (_vis !== nv) { _vis = nv; fx._puffDirty = true; }
        },
        position: new THREE.Vector3(),
        scale: new THREE.Vector3(1, 1, 1),
        material: { color: new THREE.Color('#ffffff'), opacity: 0 },
      };
      return { m, life: 0, age: 0, o: null };
    });
    this._puffDirty = false;
    this._rainCfgNear = { color: null, opacity: 0.3, slantMul: 1.08, avgFall: 24, speedMul: 1, wMul: 1, lMul: 1, haze: 0, warmStrength: 0, flash: 0, c0: null, c1: null, checkRoof: false };
    this._rainCfgMid = { color: null, opacity: 0.4, slantMul: 1.0, avgFall: 18.5, speedMul: 1, wMul: 1, lMul: 1, haze: 0, warmStrength: 0, flash: 0, c0: null, c1: null, checkRoof: true };
    this._rainCfgFar = { color: null, opacity: 0.2, slantMul: 0.92, avgFall: 14.5, speedMul: 1, wMul: 0.92, lMul: 0.92, haze: 0, warmStrength: 0, flash: 0, c0: null, c1: null, checkRoof: false };

    // ------------------------------------------------------------------ clouds
    this.clouds = [];
    for (let i = 0; i < CLOUD_N; i++) {
      const c = makeCloud(rnd(0.75, 1.15));
      c.userData.sx = rnd(-8.5, 8.5); c.userData.sy = rnd(5.4, 7.0); c.userData.v = rnd(0.14, 0.3);
      this.group.add(c); this.clouds.push(c);
    }
    this.cloudColor = new THREE.Color('#fffdf8'); this._tmp = new THREE.Color();
    this.cloudsOn = true; this.vol = { x0: -7.5, x1: 7.5, z0: -7.5, z1: 7.5, top: 10 };
    this._initRainParticles();
  }

  _rr(a, b) { return a + this._rng() * (b - a); }

  setSeed(seed) {
    this._rng = makeRng(seed);
    this._initRainParticles();
  }

  setQualityScale(s) {
    this.qualityScale = clamp(Number(s) || 1, 0.35, 1.0);
  }

  /** Register town geometry cues from Victorian theme: warm lights, eave lines, roof ridges, and covered stall/roof zones. */
  setRainContext({ warmLights = [], eaveLines = [], ridgeLines = [], roofZones = [] } = {}) {
    this._warmLightCount = Math.min(WARM_LIGHT_MAX, warmLights.length);
    for (let i = 0; i < WARM_LIGHT_MAX; i++) {
      if (i < this._warmLightCount) {
        const l = warmLights[i];
        this._warmLights[i].set(l.x, l.y, l.z);
      } else {
        this._warmLights[i].set(0, -999, 0);
      }
    }
    this._eaveLines = eaveLines;
    this._ridgeLines = ridgeLines;
    this._roofZones = roofZones;
  }

  _initRainParticles() {
    const V = this.vol;
    const fill = (layer, n, x0, x1, z0, z1, yTop, v0, v1, w0, w1, l0, l1) => {
      layer.particles = Array.from({ length: n }, () => ({
        x: this._rr(x0, x1), y: this._rr(0.1, yTop), z: this._rr(z0, z1),
        v: this._rr(v0, v1), w: this._rr(w0, w1), len: this._rr(l0, l1),
      }));
      layer.bounds = { x0, x1, z0, z1, yTop };
    };
    const isWide = (V.x1 - V.x0) > 30;
    if (isWide) {
      fill(this._rainNear, RAIN_NEAR_MAX, -26, 26,  4,  28, 22, 21.0, 28.0, 0.075, 0.125, 1.65, 2.75);
      fill(this._rainMid,  RAIN_MID_MAX,  -38, 38, -46,  6, 27, 15.5, 21.5, 0.052, 0.078, 1.15, 2.15);
      fill(this._rainFar,  RAIN_FAR_MAX,  -56, 56, -112, -44, 34, 12.0, 17.0, 0.105, 0.155, 1.15, 2.00);
    } else {
      fill(this._rainNear, Math.min(140, RAIN_NEAR_MAX), V.x0, V.x1, 1.5, V.z1 + 2, V.top, 16, 22, 0.05, 0.08, 0.9, 1.5);
      fill(this._rainMid,  Math.min(700, RAIN_MID_MAX),  V.x0, V.x1, V.z0, 2.5, V.top, 12, 18, 0.025, 0.04, 0.6, 1.2);
      fill(this._rainFar,  Math.min(400, RAIN_FAR_MAX),  V.x0, V.x1, V.z0 - 6, V.z0, V.top + 3, 10, 14, 0.02, 0.035, 0.5, 1.0);
    }
  }

  setVolume(v) {
    this.vol = { x0: -7.5, x1: 7.5, z0: -7.5, z1: 7.5, top: 10, ...(v || {}) };
    const V = this.vol, k = V.density ?? 1;
    while (this.snowP.length < Math.min(SNOW_MAX, SNOW_N * k)) this.snowP.push({ x: 0, y: 0, z: 0, v: rnd(0.9, 1.9), ph: rnd(0, 6), s: rnd(0.6, 1.7) });
    for (const p of this.snowP) { p.x = rnd(V.x0, V.x1); p.z = rnd(V.z0, V.z1); p.y = rnd(0, V.top); }
    this._initRainParticles();
  }

  puff(x, y, z, o = {}) {
    const p = this.puffs.find((q) => q.life <= 0); if (!p) return;
    p.life = o.life ?? 2; p.age = 0;
    p.o = { vx: 0, vy: 0.5, vz: 0, size: 0.2, grow: 1.5, opacity: 0.6, gravity: 0, color: '#ffffff', ...o };
    p.m.position.set(x, y, z); p.m.scale.setScalar(p.o.size * 2); p.m.material.color.set(p.o.color); p.m.material.opacity = p.o.opacity; p.m.visible = true;
    this._puffDirty = true;
  }

  /** Sync visible puffs into the instanced puff mesh (called automatically each update, and before render if externally toggled). */
  syncPuffs() {
    let pCount = 0;
    const pArr = this.puffMesh.instanceMatrix.array;
    const col = this._puffColor, op = this._puffOpacity;
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      if (!p.m.visible || p.life <= 0) continue;
      const s = p.m.scale.x, pos = p.m.position, c = p.m.material.color;
      setQuickMatrix(pArr, pCount, pos.x, pos.y, pos.z, s, s, 1);
      const c3 = pCount * 3;
      col[c3] = c.r; col[c3 + 1] = c.g; col[c3 + 2] = c.b;
      op[pCount] = p.m.material.opacity;
      pCount++;
    }
    this.puffMesh.count = pCount;
    this.puffMesh.visible = pCount > 0;
    if (pCount > 0) {
      this.puffMesh.instanceMatrix.needsUpdate = true;
      this.puffMesh.geometry.attributes.aColor.needsUpdate = true;
      this.puffMesh.geometry.attributes.aOpacity.needsUpdate = true;
    }
    this._puffDirty = false;
  }

  _inRoofShelter(x, y, z) {
    const zones = this._roofZones;
    for (let i = 0; i < zones.length; i++) {
      const r = zones[i];
      if (y < r.y && x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return true;
    }
    return false;
  }

  _warmAt(x, y, z, strength) {
    if (strength <= 0.01) return 0;
    let sum = 0;
    for (let i = 0; i < this._warmLightCount; i++) {
      const l = this._warmLights[i];
      const dx = x - l.x, dy = y - l.y, dz = z - l.z;
      sum += Math.exp(-(dx * dx + dy * dy + dz * dz) * 0.055);
    }
    return clamp(sum * strength, 0, 1.2);
  }

  _updateRainLayer(layer, dt, count, slantX, dropMix, cfg) {
    const { mesh, mat, particles, bounds } = layer;
    mesh.visible = count > 0;
    mesh.count = count;
    if (!mesh.visible) return;

    const u = mat.uniforms;
    u.uColor.value.copy(cfg.color);
    u.uOpacity.value = cfg.opacity;
    u.uSlantX.value = slantX * cfg.slantMul;
    u.uFallY.value = cfg.avgFall;
    u.uHaze.value = cfg.haze;
    u.uWarmStrength.value = cfg.warmStrength;
    u.uFlash.value = cfg.flash;
    u.uCurtain0.value.copy(cfg.c0);
    u.uCurtain1.value.copy(cfg.c1);

    const arr = mesh.instanceMatrix.array;
    const x0 = bounds.x0, x1 = bounds.x1, z0 = bounds.z0, z1 = bounds.z1, yTop = bounds.yTop;
    const spanX = x1 - x0;
    const checkRoof = cfg.checkRoof && this._roofZones.length > 0;
    const wMul = cfg.wMul * (0.76 + 0.28 * dropMix);
    const lMul = cfg.lMul * (0.78 + 0.26 * dropMix);
    const wx = slantX * cfg.slantMul;

    for (let i = 0; i < count; i++) {
      const p = particles[i];
      p.y -= p.v * cfg.speedMul * dt;
      p.x += wx * dt;
      if (p.y < 0.08 || (checkRoof && this._inRoofShelter(p.x, p.y, p.z))) {
        p.y = this._rr(yTop * 0.72, yTop * 1.06);
        p.x = this._rr(x0, x1);
        p.z = this._rr(z0, z1);
      }
      if (p.x > x1) p.x -= spanX;
      else if (p.x < x0) p.x += spanX;

      setQuickMatrix(arr, i, p.x, p.y, p.z, p.w * wMul, p.len * lMul, 1);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt, env) {
    const dir = env.windDir ?? 1, wind = env.wind, wx = wind * 4.5 * dir;
    const rs = env.rainState || null;
    const baseRainOn = env.precipKind === 'rain' ? env.precipI : 0;
    const rainEff = rs && env.precipKind === 'rain' ? rs.intensity : baseRainOn;
    const rainDens = rs && env.precipKind === 'rain' ? rs.density : baseRainOn;
    const slantX = rs ? rs.slant : wx;
    const dropMix = rs ? rs.dropSize : 1.0;
    const haze = rs ? rs.haze : clamp(baseRainOn * 0.5, 0, 1);
    const wetness = env.wetness ?? rs?.wetness ?? 0;
    const night = clamp(env.night ?? 0, 0, 1);
    const duskGlow = clamp(night * 0.95 + (night > 0.15 && night < 0.85 ? 0.45 : 0), 0, 1);
    const flash = clamp(env.flash ?? 0, 0, 1);
    const qScale = this.qualityScale;

    const c0 = this._c0 || (this._c0 = new THREE.Vector4(0, 0, 0.1, 0));
    const c1 = this._c1 || (this._c1 = new THREE.Vector4(0, 0, 0.1, 0));
    if (rs?.curtains?.length >= 2) {
      const a = rs.curtains[0], b = rs.curtains[1];
      c0.set(a.x, a.z, 1 / Math.max(1, a.width), a.active);
      c1.set(b.x, b.z, 1 / Math.max(1, b.width), b.active);
    } else {
      c0.set(0, 0, 0.1, 0); c1.set(0, 0, 0.1, 0);
    }

    // ------------------------------------------------------------------ Depth-layered rain update
    const raining = baseRainOn > 0.02 && rainEff > 0.02;
    const rColDay = this._rColDay || (this._rColDay = new THREE.Color('#d2e0f0'));
    const rColDusk = this._rColDusk || (this._rColDusk = new THREE.Color('#95a7c8'));
    const rColNight = this._rColNight || (this._rColNight = new THREE.Color('#5a6d94'));
    const baseCol = this._tmp.copy(rColDay);
    if (night < 0.5) baseCol.lerp(rColDusk, night * 2);
    else baseCol.copy(rColDusk).lerp(rColNight, (night - 0.5) * 2);

    const nNear = raining ? Math.floor(clamp(rainDens * 0.82, 0.14, 1.0) * RAIN_NEAR_MAX * 0.85 * qScale) : 0;
    const nMid  = raining ? Math.floor(clamp(rainDens * 0.90, 0.18, 1.0) * RAIN_MID_MAX * 0.92 * qScale) : 0;
    const nFar  = raining ? Math.floor(clamp(rainDens * 0.95, 0.22, 1.0) * RAIN_FAR_MAX * 0.90 * qScale) : 0;

    const nightOp = 1 - night * 0.28;
    const speedMul = 0.84 + clamp(rainEff, 0, 1.3) * 0.28;

    const cfgN = this._rainCfgNear;
    cfgN.color = baseCol; cfgN.opacity = clamp(0.24 + rainEff * 0.24, 0.20, 0.48) * nightOp;
    cfgN.avgFall = 24 * speedMul; cfgN.speedMul = speedMul; cfgN.haze = haze;
    cfgN.warmStrength = duskGlow * 1.05; cfgN.flash = flash * 0.65; cfgN.c0 = c0; cfgN.c1 = c1;
    this._updateRainLayer(this._rainNear, dt, nNear, slantX, dropMix, cfgN);

    const cfgM = this._rainCfgMid;
    cfgM.color = baseCol; cfgM.opacity = clamp(0.32 + rainEff * 0.30, 0.28, 0.64) * nightOp;
    cfgM.avgFall = 18.5 * speedMul; cfgM.speedMul = speedMul; cfgM.haze = haze;
    cfgM.warmStrength = duskGlow * 1.40; cfgM.flash = flash * 0.80; cfgM.c0 = c0; cfgM.c1 = c1;
    this._updateRainLayer(this._rainMid, dt, nMid, slantX, dropMix, cfgM);

    const cfgF = this._rainCfgFar;
    cfgF.color = baseCol; cfgF.opacity = clamp(0.16 + rainEff * 0.18, 0.14, 0.34) * (1 - night * 0.36);
    cfgF.avgFall = 14.5 * speedMul; cfgF.speedMul = speedMul; cfgF.haze = haze;
    cfgF.warmStrength = duskGlow * 0.55; cfgF.flash = flash * 1.00; cfgF.c0 = c0; cfgF.c1 = c1;
    this._updateRainLayer(this._rainFar, dt, nFar, slantX, dropMix, cfgF);

    // ------------------------------------------------------------------ snow (fast direct matrix upload + quality scaling)
    const dens = this.vol.density ?? 1;
    const snowOn = env.precipKind === 'snow' ? env.precipI : 0;
    this.snow.visible = snowOn > 0.02;
    this.snow.count = this.snow.visible ? Math.floor(Math.min(SNOW_MAX, SNOW_N * dens) * Math.min(1, snowOn * 1.1) * qScale) : 0;
    if (this.snow.visible && this.snow.count > 0) {
      const su = this.snowMat.uniforms;
      su.uZ0.value = this.vol.z0; su.uZ1.value = this.vol.z1; su.uNearSoft.value = this.vol.nearSoft ?? 0;
      const baseOp = (this.vol.flakeOpacity ?? 0.82) * (1 - env.night * 0.22);
      su.uOpacity.value = baseOp; this.snowMat.opacity = baseOp;
      su.uColor.value.set('#eef5ff').lerp(this._tmp.set('#9bb0d4'), env.night * 0.65);
      const t = env.t, useCustomDepth = this.vol.flakeFar != null || this.vol.flakeNear != null;
      const fFar = this.vol.flakeFar ?? 0.55, fNear = this.vol.flakeNear ?? 0.95;
      const flakeMul = this.vol.flake ?? 1;
      const x0 = this.vol.x0, x1 = this.vol.x1, z0 = this.vol.z0, z1 = this.vol.z1, top = this.vol.top;
      const invZ = 1 / Math.max(1, z1 - z0);
      const gustDrift = wx * (0.55 + Math.max(0, wind - 0.55) * 0.45);
      const sArr = this.snow.instanceMatrix.array;
      for (let i = 0; i < this.snow.count; i++) {
        const p = this.snowP[i]; p.y -= p.v * dt;
        p.x += (Math.sin(t * 0.9 + p.ph) * 0.35 + gustDrift) * dt; p.z += Math.cos(t * 0.7 + p.ph) * 0.25 * dt;
        if (p.y < 0) { p.y = rnd(top * 0.8, top * 1.05); p.x = rnd(x0, x1); p.z = rnd(z0, z1); }
        if (p.x > x1 + 0.5) p.x = x0 - 0.5; else if (p.x < x0 - 0.5) p.x = x1 + 0.5;
        const depth = clamp((p.z - z0) * invZ, 0, 1);
        const dScale = useCustomDepth ? (fFar + fNear * depth) : (0.55 + 0.95 * depth);
        const sc = p.s * flakeMul * dScale;
        setQuickMatrix(sArr, i, p.x, p.y, p.z, sc, sc, sc);
      }
      this.snow.instanceMatrix.needsUpdate = true;
    }

    // ------------------------------------------------------------------ ground splash rings + crown/spray bursts (instanced)
    const zs = env.splashZones;
    if (raining && rainEff > 0.05) {
      this.splashAcc += dt * (28 + rainEff * 165) * qScale;
      let totalW = 1;
      if (zs && zs.length) { totalW = 0; for (let i = 0; i < zs.length; i++) totalW += zs[i].w; }
      let tries = 0;
      while (this.splashAcc >= 1 && tries++ < 18) {
        this.splashAcc--;
        const ring = this._ringPool.find((q) => !q.active);
        if (!ring) break;
        let sx, sy, sz;
        if (zs && zs.length) {
          let r = this._rng() * totalW, zone = zs[0];
          for (let i = 0; i < zs.length; i++) { r -= zs[i].w; if (r <= 0) { zone = zs[i]; break; } }
          sx = this._rr(zone.x0, zone.x1); sy = zone.y; sz = this._rr(zone.z0, zone.z1);
        } else {
          sx = this._rr(-5.6, 5.6); sy = 0.065; sz = this._rr(-5.6, 5.6);
        }
        if (this._inRoofShelter(sx, 0.5, sz)) continue;
        const dist = clamp(56 - sz, 34, 120);
        const depthScale = lerp(0.32, 0.18, clamp((dist - 38) / 72, 0, 1));
        const warm = this._warmAt(sx, sy + 0.2, sz, duskGlow);

        ring.active = true; ring.x = sx; ring.y = sy; ring.z = sz;
        ring.t = 0; ring.life = this._rr(0.28, 0.48);
        ring.maxR = depthScale * this._rr(0.75, 1.25) * (0.85 + dropMix * 0.2);
        ring.warm = warm;

        if (this._rng() < 0.72) {
          const crown = this._crownPool.find((q) => !q.active);
          if (crown) {
            crown.active = true; crown.x = sx; crown.y = sy - 0.01; crown.z = sz;
            crown.t = 0; crown.life = this._rr(0.16, 0.26);
            crown.size = depthScale * this._rr(0.75, 1.15) * (0.85 + rainEff * 0.25);
            crown.warm = warm;
          }
        }
      }
      if (this.splashAcc > 8) this.splashAcc = 0;
    }

    let rCount = 0;
    const rArr = this.splashRings.instanceMatrix.array;
    for (let i = 0; i < this._ringPool.length; i++) {
      const s = this._ringPool[i];
      if (!s.active) continue;
      s.t += dt / s.life;
      if (s.t >= 1) { s.active = false; continue; }
      setFlatRingMatrix(rArr, rCount, s.x, s.y, s.z, s.maxR * 2.0);
      this._ringProg[rCount] = s.t;
      this._ringWarm[rCount] = s.warm;
      rCount++;
    }
    this.splashRings.count = rCount;
    this.splashRings.visible = rCount > 0;
    if (rCount > 0) {
      this.splashRings.instanceMatrix.needsUpdate = true;
      this.splashRings.geometry.attributes.aProgress.needsUpdate = true;
      this.splashRings.geometry.attributes.aWarm.needsUpdate = true;
      this.splashRingMat.uniforms.uColor.value.copy(baseCol).lerp(this._rColDay, 0.35);
      this.splashRingMat.uniforms.uOpacity.value = clamp(0.38 + rainEff * 0.20, 0.30, 0.58) * (1 - night * 0.22);
    }

    let cCount = 0;
    const cArr = this.splashCrowns.instanceMatrix.array;
    for (let i = 0; i < this._crownPool.length; i++) {
      const s = this._crownPool[i];
      if (!s.active) continue;
      s.t += dt / s.life;
      if (s.t >= 1) { s.active = false; continue; }
      setQuickMatrix(cArr, cCount, s.x, s.y, s.z, s.size, s.size, 1);
      this._crownProg[cCount] = s.t;
      this._crownWarm[cCount] = s.warm;
      cCount++;
    }
    this.splashCrowns.count = cCount;
    this.splashCrowns.visible = cCount > 0;
    if (cCount > 0) {
      this.splashCrowns.instanceMatrix.needsUpdate = true;
      this.splashCrowns.geometry.attributes.aProgress.needsUpdate = true;
      this.splashCrowns.geometry.attributes.aWarm.needsUpdate = true;
      this.splashCrownMat.uniforms.uColor.value.copy(baseCol).lerp(this._rColDay, 0.42);
      this.splashCrownMat.uniforms.uOpacity.value = clamp(0.42 + rainEff * 0.22, 0.34, 0.64) * (1 - night * 0.22);
    }

    // ------------------------------------------------------------------ house eave drips / gutter runoff + roof ridge mist
    const runoffI = Math.max(rainEff, wetness > 0.16 ? (wetness - 0.16) * 0.45 : 0);
    if (runoffI > 0.04 && this._eaveLines.length > 0) {
      this._dripAcc += dt * (18 + runoffI * 90) * qScale;
      let tries = 0;
      while (this._dripAcc >= 1 && tries++ < 10) {
        this._dripAcc--;
        const d = this._dripPool.find((q) => !q.active);
        if (!d) break;
        const e = this._eaveLines[(this._rng() * this._eaveLines.length) | 0];
        const u = this._rng();
        d.active = true;
        d.x = lerp(e.x0, e.x1, u);
        d.z = lerp(e.z0, e.z1, u);
        d.y = e.y;
        d.vy = this._rr(0.4, 1.4);
        d.w = this._rr(0.055, 0.095);
        d.h = this._rr(0.24, 0.50);
        d.alpha = this._rr(0.55, 1.0);
      }
      if (this._dripAcc > 6) this._dripAcc = 0;
    }

    let dCount = 0;
    const dArr = this.eaveDrips.instanceMatrix.array;
    for (let i = 0; i < this._dripPool.length; i++) {
      const d = this._dripPool[i];
      if (!d.active) continue;
      d.vy += 12.5 * dt;
      d.y -= d.vy * dt;
      d.x += slantX * 0.12 * dt;
      if (d.y < 0.08) {
        const ring = this._ringPool.find((q) => !q.active);
        if (ring) {
          ring.active = true; ring.x = d.x; ring.y = 0.068; ring.z = d.z;
          ring.t = 0; ring.life = 0.34; ring.maxR = 0.36; ring.warm = this._warmAt(d.x, 0.1, d.z, duskGlow);
        }
        d.active = false;
        continue;
      }
      const stretch = clamp(0.6 + d.vy * 0.075, 0.6, 1.65);
      setQuickMatrix(dArr, dCount, d.x, d.y, d.z, d.w, d.h * stretch, 1);
      this._dripAlpha[dCount] = d.alpha;
      dCount++;
    }
    this.eaveDrips.count = dCount;
    this.eaveDrips.visible = dCount > 0;
    if (dCount > 0) {
      this.eaveDrips.instanceMatrix.needsUpdate = true;
      this.eaveDrips.geometry.attributes.aAlpha.needsUpdate = true;
      this.eaveDripMat.uniforms.uColor.value.copy(baseCol).lerp(this._rColDay, 0.3);
      this.eaveDripMat.uniforms.uOpacity.value = clamp(0.45 + runoffI * 0.32, 0.38, 0.72) * (1 - night * 0.25);
    }

    if (raining && rainEff > 0.38 && this._ridgeLines.length > 0) {
      this._ridgeMistAcc += dt * (rainEff - 0.32) * 3.8 * qScale;
      while (this._ridgeMistAcc >= 1) {
        this._ridgeMistAcc--;
        const rLine = this._ridgeLines[(this._rng() * this._ridgeLines.length) | 0];
        const u = this._rng();
        this.puff(lerp(rLine.x0, rLine.x1, u), rLine.y + 0.12, lerp(rLine.z0, rLine.z1, u), {
          color: '#dce6f2', nightColor: '#485a7c',
          size: this._rr(0.28, 0.48), grow: 1.9, life: this._rr(1.3, 2.2),
          vx: slantX * 0.15, vy: this._rr(0.18, 0.38), vz: 0,
          opacity: clamp(0.14 + rainEff * 0.12, 0.12, 0.26), nightOpacity: 0.10, gravity: -0.02, tag: 'rainMist',
        });
      }
      if (this._ridgeMistAcc > 3) this._ridgeMistAcc = 0;
    }

    // ------------------------------------------------------------------ puffs (instanced: 1 draw call)
    const puffWind = wind * (0.85 + Math.max(0, wind - 0.55) * 1.15) * dir;
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      if (p.life <= 0) continue;
      p.age += dt;
      if (p.age >= p.life) { p.life = 0; p.m.visible = false; continue; }
      const o = p.o, u = p.age / p.life;
      o.vy -= o.gravity * dt;
      p.m.position.x += (o.vx + puffWind) * dt; p.m.position.y += o.vy * dt; p.m.position.z += o.vz * dt;
      p.m.scale.setScalar(o.size * 2 * (1 + u * o.grow));
      let op = o.opacity;
      if (o.nightColor) {
        p.m.material.color.set(o.color).lerp(this._tmp.set(o.nightColor), env.night);
        op = lerp(o.opacity, o.nightOpacity ?? o.opacity * 0.55, env.night);
      }
      p.m.material.opacity = op * (1 - u) * Math.min(1, u * 6 + 0.2);
      if (p.m.position.y < 0.05 && o.gravity > 0) { p.life = 0; p.m.visible = false; }
    }
    this.syncPuffs();

    // ------------------------------------------------------------------ clouds
    if (!this.cloudsOn) {
      for (let i = 0; i < this.clouds.length; i++) if (this.clouds[i].visible) this.clouds[i].visible = false;
      return;
    }
    const cover = clamp(env.clouds, 0, 1), dark = clamp(env.overcast ?? 0, 0, 1);
    const show = Math.round(1 + cover * (CLOUD_N - 1));
    this.cloudColor.set(env.cloudColor || '#fffdf8');
    this._tmp.set('#8d97a4'); this.cloudColor.lerp(this._tmp, dark * 0.85);
    this._tmp.set('#3c4872'); this.cloudColor.lerp(this._tmp, env.night * 0.8);
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i], u = c.userData;
      u.sx += (u.v + wind * 0.9 * dir) * dt; if (u.sx > 9.2) u.sx = -9.2; if (u.sx < -9.2) u.sx = 9.2;
      const z = -11, x = u.sx / 0.7071 + z, y = (u.sy + (x + z) * 0.7071 * 0.5446) / 0.8387;
      c.position.set(x, y, z);
      const edge = Math.min(1, Math.max(0, (8.6 - Math.abs(u.sx)) / 1.6));
      c.visible = i < show && edge > 0.02;
      u.mat.emissive.copy(this.cloudColor);
      u.mat.color.copy(this.cloudColor).lerp(CLOUD_SHADE, 0.42 * (1 - Math.max(dark, env.night)));
      u.mat.emissiveIntensity = lerp(0.3, 0.1, Math.max(dark, env.night));
      u.mat.opacity = 0.95 * edge;
    }
  }

  getRainStats() {
    return {
      layers: 3,
      nearCount: this.rainNear.visible ? this.rainNear.count : 0,
      midCount: this.rain.visible ? this.rain.count : 0,
      farCount: this.rainFar.visible ? this.rainFar.count : 0,
      totalCount: (this.rainNear.visible ? this.rainNear.count : 0) + (this.rain.visible ? this.rain.count : 0) + (this.rainFar.visible ? this.rainFar.count : 0),
      eaveDripCount: this.eaveDrips.visible ? this.eaveDrips.count : 0,
      qualityScale: this.qualityScale,
    };
  }

  getSplashStats() {
    const rings = this._ringPool.filter((s) => s.active);
    const crowns = this._crownPool.filter((s) => s.active);
    return {
      active: rings.length,
      activeRings: rings.length,
      activeCrowns: crowns.length,
      samples: rings.slice(0, 12).map((s) => ({ x: +s.x.toFixed(2), y: +s.y.toFixed(3), z: +s.z.toFixed(2), maxR: +s.maxR.toFixed(3) })),
    };
  }
}
