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
import { makeFire, makeBall } from './props.js';
import { commonTasks, commonMicros, arriveTask, makePairTask, findPartner } from './npc.js';
import { faceYaw } from './brain.js';
import { makeSetPieces } from './setpieces.js';
import { makeProjects } from './projects.js';
import { makeHappenings } from './happenings.js';
import { makeSnowBuilding, meltRateFor } from './snowbuild.js';
import { makeTownLife } from './townlife.js';
import { makeParcels } from './parcels.js';
import { makeWildlife } from './wildlife.js';
import { makeSky } from './sky.js';
import LIBRARY from './activities-data.js';
import { compileActivity, PROPS } from './activities.js';
import { rbox, cyl, ball, rnd, pick, clamp, glowSprite } from './shapes.js';
import { CAST } from './characters.js';
import { makeTrampleMap, makeTrampleOverlay, makeTrampleSaver } from './snowmemory.js';
import { ritualMul, activeRitual, RITUALS } from './rituals.js';
import { makeArcState, tickArcs, arcOf, soupPhase, canBringSoup, noteBowl, noteMeeting, lanternHung, ARCS } from './arcs.js';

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
const PLATE_LIGHT_MAX = 12;
const FRAG = `precision highp float; varying vec2 vUv;
uniform sampler2D tDay, tDusk, tNight, tDepth;
uniform vec3 uW;
uniform float uNear, uFar, uBias;
uniform vec3 uTint;
uniform float uFog;
uniform vec3 uFogCol;
uniform float uCool, uDesat, uHiRoll;
// Stage 6 rain wetness, shallow puddles, aerial rain haze, and world-space lightning plate illumination
uniform float uWet, uPuddle, uRainI, uRainHaze, uTime, uNight, uDusk;
uniform vec3 uHazeCol, uSkyReflCol;
uniform vec4 uBolt; // (screenU, screenV, skyFlash, groundFlash)
uniform vec3 uPlateLights[${PLATE_LIGHT_MAX}]; // (worldX, worldZ, strength)

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm2(vec2 p) {
  return vnoise(p) * 0.65 + vnoise(p * 2.17 + vec2(11.3, 7.1)) * 0.35;
}
float inBox(vec2 p, float x0, float x1, float z0, float z1, float feather) {
  float bx = smoothstep(x0 - feather, x0 + feather, p.x) * (1.0 - smoothstep(x1 - feather, x1 + feather, p.x));
  float bz = smoothstep(z0 - feather, z0 + feather, p.y) * (1.0 - smoothstep(z1 - feather, z1 + feather, p.y));
  return bx * bz;
}

void main() {
  vec3 c = texture2D(tDay, vUv).rgb * uW.x + texture2D(tDusk, vUv).rgb * uW.y + texture2D(tNight, vUv).rgb * uW.z;
  vec4 d = texture2D(tDepth, vUv);
  float v = d.r + d.g / 255.0;
  float z = uNear + v * (uFar - uNear) + uBias;
  float skyMask = smoothstep(192.0, 214.0, z);

  // Reconstruct exact 3D world position from fixed shift-lens PLATE_CAM ([0,17,56] -> [0,3.62,-10], frameW=62.53, frameH=35.17)
  vec2 pNdc = vUv * 2.0 - 1.0;
  float wx = (pNdc.x / 2.1109867) * z;
  float wy = 17.0 + (pNdc.y / 3.7531987 - 0.2027273) * z;
  float wz = 56.0 - z;
  vec2 wxz = vec2(wx, wz);

  // Ground mask derived strictly from baked depth.png world height + layout cobblestone slabs
  // Wide feather (0.58..0.24) eliminates depth.png 16-bit quantization speckling on cobbles while keeping walls/benches/fences masked out
  float groundMask = smoothstep(0.58, 0.24, wy) * (1.0 - step(175.0, z));
  float cobbleSlab = 0.0;
  if (uWet > 0.002 && groundMask > 0.01) {
    cobbleSlab = max(cobbleSlab, inBox(wxz, -3.7, 3.7, -90.0, 24.0, 0.40));      // main street
    cobbleSlab = max(cobbleSlab, inBox(wxz, -12.0, 12.0, -15.0, 3.0, 0.45));     // central plaza
    cobbleSlab = max(cobbleSlab, inBox(wxz, -46.0, 46.0, -37.0, -29.0, 0.50));   // mid cross avenue
    cobbleSlab = max(cobbleSlab, inBox(wxz, 13.5, 29.5, -22.0, -0.2, 0.50));     // market square
    cobbleSlab = max(cobbleSlab, inBox(wxz, -30.0, -11.5, -5.6, -2.4, 0.40));    // west lane
    // Exclude the burning fire ring itself so puddles never sit inside flames
    float fireExcl = smoothstep(1.5, 2.7, length(wxz - vec2(0.5, -6.0)));
    float cobbleMask = groundMask * cobbleSlab * fireExcl;
    float dampPatch = 0.76 + 0.24 * fbm2(wxz * 0.18);

    // Controlled wet darkening: deeper on porous cobbles, gentler dampness on snow/walls/roofs
    float cobbleWet = cobbleMask * uWet * dampPatch;
    c *= mix(1.0, 0.65, cobbleWet);
    c *= mix(1.0, 0.94, (1.0 - cobbleMask) * (1.0 - skyMask) * uWet * 0.60);

    // Soft grazing wet specular sheen on wet cobbles (cool sky bounce by day, warm sheen at dusk/night)
    float fres = clamp(0.30 + 0.58 * smoothstep(36.0, 96.0, z), 0.25, 0.92);
    float microSpec = 0.62 + 0.38 * vnoise(wxz * 2.2);
    float daySheen = (1.0 - uNight * 0.82) * 0.082 * fres * microSpec * cobbleWet;
    c += uSkyReflCol * daySheen;

    // Shallow puddles in organic low spots on the street, plaza, and market cobbles (soft feathered shore, zero contour ring)
    float pField = fbm2(wxz * 0.24 + vec2(3.7, -1.9));
    float gutterBias = 0.09 * exp(-pow((abs(wx) - 2.1) / 1.5, 2.0)) + 0.06 * inBox(wxz, -9.0, 9.0, -13.5, 1.5, 1.8);
    float pThresh = mix(0.84, 0.42, uPuddle);
    float puddle = smoothstep(pThresh, pThresh + 0.24, pField + gutterBias) * cobbleMask * smoothstep(0.05, 0.28, uPuddle);

    if (puddle > 0.005) {
      // Gentle non-negative raindrop shimmer across standing puddle water
      float shimmer = 0.0;
      if (uRainI > 0.04) {
        float n1 = vnoise(wxz * 2.8 + vec2(uTime * 1.4, -uTime * 1.1));
        float n2 = vnoise(wxz * 4.3 + vec2(-uTime * 1.9, uTime * 1.5));
        shimmer = max(0.0, (n1 * n2 - 0.22)) * 0.16 * clamp(uRainI, 0.0, 1.0);
      }
      // Subtle water reflection of sky color + lightning sky flash (glossy mirror look, never dark blob)
      vec3 skyMirror = uSkyReflCol * (1.05 + shimmer) + vec3(0.55, 0.68, 0.88) * uBolt.z * 0.60;
      float reflAmt = clamp(puddle * (0.32 + 0.22 * fres), 0.0, 0.62);
      c = mix(c * 0.90, skyMirror, reflAmt);
    }

    // Dusk/night warm lamp & bonfire mirror reflections on wet cobbles & puddles
    float warmOn = clamp(uDusk * 0.70 + uNight * 1.15, 0.0, 1.25);
    if (warmOn > 0.02 && cobbleMask > 0.02) {
      vec3 warmRefl = vec3(0.0);
      for (int i = 0; i < ${PLATE_LIGHT_MAX}; i++) {
        vec3 pl = uPlateLights[i];
        // Reflections stretch vertically toward the camera (+Z) along wet pavement
        float dx = (wx - pl.x) * 0.62;
        float dz = (wz - (pl.y + 1.45)) * 0.22;
        float att = exp(-(dx * dx + dz * dz)) * pl.z;
        warmRefl += vec3(1.0, 0.73, 0.40) * att;
      }
      float reflStrength = cobbleMask * uWet * warmOn * (0.16 + puddle * 0.65);
      c += warmRefl * reflStrength;
    }
  }

  // Standard weather fog + overcast tint
  c = mix(c, uFogCol, uFog) * uTint;

  // True Beer-Lambert depth-based aerial rain haze (thickens toward clock tower, church, and pine hills; 0 on clear days)
  if (uRainHaze > 0.002) {
    float hazeDist = max(0.0, z - 44.0);
    float hazeAmt = (1.0 - exp(-hazeDist * (0.0042 + uRainHaze * 0.0105))) * clamp(uRainHaze * 0.72, 0.0, 0.56);
    hazeAmt *= mix(1.0, 0.45, skyMask);
    c = mix(c, uHazeCol, hazeAmt);
  }

  // World-integrated lightning sky/cloud burst & localized directional ground bounce (NOT a uniform white flash)
  // Attenuate uniform uTint flash lift softly over foreground so sky/cloud burst leads and full-frame luma stays safely <= +35%
  if (uBolt.z > 0.003 || uBolt.w > 0.003) {
    float fgCalm = mix(0.81, 1.0, smoothstep(42.0, 120.0, z));
    c *= mix(1.0, fgCalm, clamp(uBolt.w * 2.4, 0.0, 0.85));
    vec2 cloudDelta = vec2((vUv.x - uBolt.x) * 1.55, (vUv.y - uBolt.y) * 2.4);
    float cloudGlow = exp(-dot(cloudDelta, cloudDelta) * 6.4);
    float horizonGlow = exp(-pow((vUv.x - uBolt.x) * 1.35, 2.0)) * smoothstep(0.58, 0.94, vUv.y);
    // Sky clouds illuminate vividly near the strike origin with cool electric blue-white scatter
    c += vec3(0.58, 0.70, 0.94) * (cloudGlow * 0.62 + horizonGlow * 0.18) * uBolt.z * skyMask;
    // Soft rim scatter over distant pine hills & clock tower near the strike column
    float ridgeRim = smoothstep(86.0, 158.0, z) * (1.0 - skyMask) * exp(-pow((vUv.x - uBolt.x) * 1.6, 2.0));
    c += vec3(0.24, 0.32, 0.48) * ridgeRim * uBolt.z * 0.22;
  }

  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // overcast desaturation: mild wintry mute without crushing luminance into gloomy grey
  c = mix(c, vec3(l), uDesat);
  // dusk/night highlight shoulder: preserve warm shading on lamp-lit plaster walls instead of clipping flat white and blooming into haze
  float hi = max(0.0, l - 0.50);
  c *= 1.0 / (1.0 + hi * 0.68 * uHiRoll);
  // blue hour: the shadows lean cool (the lamps, windows and fire stay warm because they are bright)
  c *= mix(vec3(1.0), vec3(0.84, 0.94, 1.16), uCool * (1.0 - smoothstep(0.03, 0.35, l)));
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * (1.6 / 255.0);   // dither: no banding in the sky
  gl_FragColor = vec4(c, 1.0);
  gl_FragDepth = clamp((1.0 - uNear / z) / (1.0 - uNear / uFar), 0.0, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const sstep = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const toEngine = (p) => ({ x: p.x, z: -p.y });

let _shedShadowTex = null;
function shedShadowTexture() {
  if (_shedShadowTex) return _shedShadowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  // Soft rounded-box contact shadow: dark core right under the shed walls, smooth penumbra into the snow
  const grd = g.createRadialGradient(64, 64, 16, 64, 64, 60);
  grd.addColorStop(0.0, 'rgba(18, 22, 42, 0.85)');
  grd.addColorStop(0.55, 'rgba(18, 22, 42, 0.52)');
  grd.addColorStop(0.82, 'rgba(18, 22, 42, 0.16)');
  grd.addColorStop(1.0, 'rgba(18, 22, 42, 0.0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  _shedShadowTex = new THREE.CanvasTexture(c); _shedShadowTex.colorSpace = THREE.SRGBColorSpace;
  return _shedShadowTex;
}

/** Tiny portable clip-space depth bias for depthWrite:false overlays (shed contact shadow and base-skirt speckle fill)
 *  that must clear depth.png's +-0.86 m snow quantization steps while staying behind foreground props (baked bench 3.65 m closer)
 *  and NEVER writing biased depth ahead of live villagers. */
function applyShedDepthBias(mat, bias = 0.00024, maxWorldY = null) {
  mat.customProgramCacheKey = () => `shedBias_${bias}_${maxWorldY ?? 'all'}`;
  mat.onBeforeCompile = (sh) => {
    if (maxWorldY != null) {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vShedWorldY;')
        .replace('#include <project_vertex>', `#include <project_vertex>\n  vShedWorldY = (modelMatrix * vec4(transformed, 1.0)).y;\n  gl_Position.z -= ${bias.toFixed(6)} * gl_Position.w;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vShedWorldY;')
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n  if (vShedWorldY > ${maxWorldY.toFixed(3)}) discard;`);
    } else {
      sh.vertexShader = sh.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>\n  gl_Position.z -= ${bias.toFixed(6)} * gl_Position.w;`
      );
    }
  };
  return mat;
}

/** A weathered little shed, live: the gust that takes it down and the villagers who raise it again are real (src/setpieces.js). */
function makeShed(x, z) {
  const c = new THREE.Group(); c.position.set(x, STREET_Y, z); c.rotation.y = 0.5; c.scale.setScalar(1.15);
  const WH = 1.9;
  // Pass A (opaque, depthWrite: true, UNBIASED): writes the shed's exact true 3D depth so villagers standing in front of the shed
  // are never occluded while villagers behind it are properly occluded.
  const mkMat = (color, rough = 0.92) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
  const wallMat = mkMat('#a3744a', 0.94), logMatA = mkMat('#aa7143', 0.94), logMatB = mkMat('#9a6238', 0.94);
  const roofMat = mkMat('#8f6a4a', 0.9), snowMat = mkMat('#e2eaf5', 0.96), doorMat = mkMat('#6b4630', 0.92);
  // Disable ShadowMaterial floor casting (which z-fought pixel-by-pixel with depth.png's +-0.86 m snow quantization steps behind the shed)
  // and ground the shed with a dedicated soft contact shadow instead.
  const noShadow = (m, order = -820) => { m.castShadow = false; m.receiveShadow = false; m.renderOrder = order; return m; };
  const walls = noShadow(rbox(2.4, WH, 2.2, '#a3744a', { r: 0.1, material: wallMat })); walls.position.y = WH / 2; c.add(walls);
  let log0 = null;
  for (let i = 0; i < 5; i++) {
    const lg = noShadow(cyl(0.08, 0.08, 2.46, '#aa7143', 12, i % 2 ? logMatB : logMatA));
    lg.rotation.z = Math.PI / 2; lg.position.set(0, 0.2 + i * 0.4, 1.1); c.add(lg);
    if (i === 0) log0 = lg;
  }
  const tri = new THREE.Shape(); tri.moveTo(-1.5, 0); tri.lineTo(1.5, 0); tri.lineTo(0, 1.2); tri.closePath();
  const geo = new THREE.ExtrudeGeometry(tri, { depth: 2.7, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 3 }); geo.translate(0, 0, -1.35);
  const roof = noShadow(new THREE.Mesh(geo, roofMat)); roof.position.y = WH; c.add(roof);
  const slope = Math.atan2(1.2, 1.5), slen = Math.hypot(1.5, 1.2);
  for (const sgn of [1, -1]) { const sn = noShadow(rbox(slen + 0.1, 0.24, 2.9, '#e2eaf5', { r: 0.1, material: snowMat })); sn.rotation.z = -sgn * slope; sn.position.set(sgn * 0.75, WH + 0.66, 0); c.add(sn); }
  const door = noShadow(rbox(0.8, 1.35, 0.08, '#6b4630', { r: 0.03, material: doorMat })); door.position.set(0, 0.68, 1.12); c.add(door);

  // Pass B (depthWrite: false, renderOrder -810..-808 before charGroup at 0, clipped to bottom skirt y <= STREET_Y + 0.34):
  // fills the bottom-edge pixels where depth.png's +-0.86 m snow quantization ridge poked through Pass A, while writing ZERO depth
  // so villagers standing anywhere in front of the shed stay 100% unoccluded and the baked bench still occludes the lower-right corner.
  const mkBaseFillMat = (srcMat) => {
    const m = srcMat.clone();
    m.depthWrite = false;
    return applyShedDepthBias(m, 0.00024, STREET_Y + 0.34);
  };
  const wallFillMat = mkBaseFillMat(wallMat), doorFillMat = mkBaseFillMat(doorMat), log0FillMat = mkBaseFillMat(logMatA);
  const addBaseFill = (srcMesh, fillMat, order) => {
    const m = new THREE.Mesh(srcMesh.geometry, fillMat);
    m.position.copy(srcMesh.position); m.rotation.copy(srcMesh.rotation); m.scale.copy(srcMesh.scale);
    m.castShadow = false; m.receiveShadow = false; m.renderOrder = order;
    c.add(m);
    return m;
  };
  const baseFills = [
    addBaseFill(walls, wallFillMat, -810),
    addBaseFill(door, doorFillMat, -809),
    addBaseFill(log0, log0FillMat, -808),
  ];

  // Soft contact shadow directly under the standing shed (depthWrite: false so it never occludes live villagers,
  // biased to clear depth.png's snow quantization steps while staying occluded behind the baked bench).
  const shadowMat = applyShedDepthBias(new THREE.MeshBasicMaterial({ map: shedShadowTexture(), transparent: true, opacity: 0.42, depthWrite: false }), 0.00021);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.1), shadowMat);
  shadow.rotation.set(-Math.PI / 2, 0, -0.5);
  shadow.position.set(x + 0.22, STREET_Y + 0.03, z - 0.12);
  shadow.renderOrder = -850;
  let shadowFactor = 1, shadowBaseOp = 0.42;
  const syncShadow = () => {
    const op = shadowBaseOp * shadowFactor;
    shadowMat.opacity = op;
    shadow.visible = op > 0.01;
    const upright = shadowFactor > 0.95;
    for (const bf of baseFills) bf.visible = upright;
  };
  const mats = [
    { m: wallMat, e: new THREE.Color('#b57c4b'), k: 0.28 },
    { m: wallFillMat, e: new THREE.Color('#b57c4b'), k: 0.28 },
    { m: logMatA, e: new THREE.Color('#bc7d48'), k: 0.28 },
    { m: log0FillMat, e: new THREE.Color('#bc7d48'), k: 0.28 },
    { m: logMatB, e: new THREE.Color('#a66c3e'), k: 0.26 },
    { m: roofMat, e: new THREE.Color('#8e6a4b'), k: 0.22 },
    { m: doorMat, e: new THREE.Color('#744d35'), k: 0.20 },
    { m: doorFillMat, e: new THREE.Color('#744d35'), k: 0.20 },
    { m: snowMat, e: new THREE.Color('#cbb6a4'), k: 0.36 },
  ];
  const setPlateAmbient = (duskW, nightW, overcast = 0) => {
    const warm = clamp(duskW * 0.42 + nightW * 0.95, 0, 1);
    for (const it of mats) { it.m.emissive.copy(it.e); it.m.emissiveIntensity = warm * it.k; }
    shadowBaseOp = (0.42 - nightW * 0.10 - duskW * 0.06) * (1 - clamp(overcast, 0, 1) * 0.42);
    syncShadow();
  };
  const setShadowFactor = (k) => { shadowFactor = clamp(k, 0, 1); syncShadow(); };
  return { x, z, group: c, shadow, scale: 1.15, logCount: 6, setPlateAmbient, setShadowFactor };
}

export function buildVictorian(world) {
  const { day, dusk, night, depth, layout } = ASSETS || (() => { throw new Error('victorian: call preloadVictorian() first'); })();
  const group = new THREE.Group(), updaters = [];

  // ------------------------------------------------------------------ the plate (full-screen quad that also writes depth)
  const plateLights = Array.from({ length: PLATE_LIGHT_MAX }, () => new THREE.Vector3(0, -999, 0));
  const plateMat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true, transparent: false, fog: false,   // (GL writes depth only while the depth test is ON; AlwaysDepth = always pass, still write)
    uniforms: { tDay: { value: day }, tDusk: { value: dusk }, tNight: { value: night }, tDepth: { value: depth }, uW: { value: new THREE.Vector3(0, 1, 0) }, uScale: { value: new THREE.Vector2(1, 1) },
      uNear: { value: world.persp.near }, uFar: { value: world.persp.far }, uBias: { value: 0.07 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uFog: { value: 0 }, uCool: { value: 0 }, uDesat: { value: 0 }, uHiRoll: { value: 0 }, uFogCol: { value: new THREE.Vector3(0.7, 0.75, 0.85) },
      uWet: { value: 0 }, uPuddle: { value: 0 }, uRainI: { value: 0 }, uRainHaze: { value: 0 }, uTime: { value: 0 }, uNight: { value: 0 }, uDusk: { value: 0 },
      uHazeCol: { value: new THREE.Vector3(0.55, 0.60, 0.68) }, uSkyReflCol: { value: new THREE.Vector3(0.45, 0.52, 0.62) },
      uBolt: { value: new THREE.Vector4(0.5, 0.88, 0, 0) }, uPlateLights: { value: plateLights } },
  });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), plateMat); plate.frustumCulled = false; plate.renderOrder = -1000; plate.matrixAutoUpdate = false;
  group.add(plate);
  // a floor that only shows shadows, so villagers (and what they carry) shadow the plate's cobbles and snow
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 190), new THREE.ShadowMaterial({ opacity: 0.5, color: '#1b2140', depthWrite: false }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, STREET_Y, -38); floor.receiveShadow = true; floor.renderOrder = -900; floor.material.polygonOffset = true; floor.material.polygonOffsetFactor = -2; floor.material.polygonOffsetUnits = -2;
  group.add(floor);

  // ------------------------------------------------------------------ what is solid (from the Blender scene)
  const obstacles = [];
  for (const r of layout.rects) obstacles.push({ type: 'rect', name: r.name, x0: r.x0, x1: r.x1, z0: -r.y1, z1: -r.y0 });
  for (const c of layout.circles) { const p = toEngine(c); obstacles.push({ type: 'circle', name: c.name, x: p.x, z: p.z, r: c.r }); }

  // ------------------------------------------------------------------ snow that remembers (paths wear in where people walk; snowfall smooths them away; kept between visits)
  const dir = world.director, VIC = (dir.state.vic ||= { angels: [], folk: [], lantern: 0 });
  const rightNow = () => world.director.nowFn();
  const trample = makeTrampleMap();
  for (const s of layout.slabs || []) trample.block(s[0], s[2], -s[3], -s[1]);
  for (const r of layout.rects) trample.block(r.x0 - 0.1, r.x1 + 0.1, -r.y1 - 0.1, -r.y0 + 0.1);
  if (layout.pond) trample.blockEllipse(layout.pond.x, -layout.pond.y, layout.pond.rx, layout.pond.ry);
  const trampleView = makeTrampleOverlay(trample); group.add(trampleView.mesh);
  const TKEY = 'mw-trample-v1';
  const tStorage = (() => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } })();
  try { const raw = tStorage?.getItem(TKEY); if (raw) { const j = JSON.parse(raw); trample.decode(j.b, Math.max(0, (Date.now() - j.t) / 1000)); } } catch { /* first visit, or storage blocked */ }
  const trampleSaver = makeTrampleSaver(trample, { storage: tStorage, key: TKEY });
  let tAcc = 0, tShow = 0;
  updaters.push((dt, env) => {
    let stamped = false;
    for (const c of world.characters) { if (c.hidden) continue; const p = c.root.position; if (p.y > 0.2) continue; trample.stamp(p.x, p.z, dt * (c.moving ? 0.6 : 0.1) * (c.skatesOn ? 0.1 : 1)); stamped = true; }
    if (stamped) trampleSaver.markDirty();
    tAcc += dt; tShow += dt;
    if (tAcc > 0.5) {
      const snowI = env.precipKind === 'snow' ? env.precipI : 0;
      const hadWear = snowI > 0 && trample.mean() > 1e-4;
      trample.decay(tAcc, snowI);
      if (hadWear) trampleSaver.markDirty();
      tAcc = 0;
    }
    if (tShow > 0.5) { tShow = 0; trampleView.upload(); trampleView.setNight(env.night); }
    trampleSaver.tick(dt);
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
    const d = rightNow(), m = d.getMinutes() + d.getSeconds() / 60, h = (d.getHours() % 12) + m / 60;
    hourHand.rotation.z = -(h / 12) * Math.PI * 2; minHand.rotation.z = -(m / 60) * Math.PI * 2;
  };
  tickClock();
  const wrap = (v, m) => ((v % m) + m) % m;
  const clock = { read: () => ({ hour: Math.floor(wrap(-hourHand.rotation.z / (Math.PI * 2) * 12, 12)), min: wrap(-minHand.rotation.z / (Math.PI * 2) * 60, 60) }) };

  // ------------------------------------------------------------------ chimney smoke: a few at a time, irregular (stepped after occupied-house occupancy below)
  const chims = layout.chimneys.map((c) => ({ x: c.x, y: c.z, z: -c.y, on: false, left: rnd(3, 150), gap: 0 }));
  let smoking = 0;
  const chimLived = new Uint8Array(chims.length);                     // chimneys an occupied house is already smoking (below): the idle drift leaves those alone

  // ------------------------------------------------------------------ where people stand, sit, sleep and leave
  const faceTo = (from, to) => faceYaw(from, to);
  const house = layout.doors.map((d) => ({ ...d, p: toEngine(d) }));
  const homeDoor = house.find((d) => d.house === layout.home) || house[0];
  const outward = (d) => Math.atan2(d.fx, -d.fy);                                           // the way a person faces when leaving the door
  const stepOut = (d, k) => ({ x: d.p.x + d.fx * k, z: d.p.z - d.fy * k });
  const rectByName = new Map(layout.rects.map((r) => [r.name, r]));
  const clearStatic = (q) => obstacles.every((o) => o.soft || (o.type === 'circle' ? Math.hypot(q.x - o.x, q.z - o.z) >= o.r + 0.24 : q.x <= o.x0 - 0.24 || q.x >= o.x1 + 0.24 || q.z <= o.z0 - 0.24 || q.z >= o.z1 + 0.24));
  // Physical doorway geometry for every house in layout.json: porch (outside clear of obstacles) -> threshold (exact facade plane)
  // -> mid (1.1 m inward perpendicular to door) -> interior (house center, verified 100% depth-occluded by depth.png across all 59 doors).
  const doors = house.map((d, id) => {
    const nlen = Math.hypot(d.fx, d.fy) || 1;
    const nx = d.fx / nlen, nz = -d.fy / nlen;
    const yaw = Math.atan2(nx, nz), yawIn = Math.atan2(-nx, -nz);
    const r = rectByName.get(d.house);
    let threshold, interior;
    if (r) {
      const x0 = r.x0, x1 = r.x1, z0 = -r.y1, z1 = -r.y0;
      threshold = Math.abs(nx) > 0.5
        ? { x: nx > 0 ? x1 : x0, z: d.p.z }
        : { x: d.p.x, z: nz > 0 ? z1 : z0 };
      interior = { x: (x0 + x1) * 0.5, z: (z0 + z1) * 0.5 };
    } else {
      threshold = { x: d.p.x - nx * 0.65, z: d.p.z - nz * 0.65 };
      interior = { x: threshold.x - nx * 2.0, z: threshold.z - nz * 2.0 };
    }
    // Pull `mid` partway toward house center along Z on side-facing doors (eliminating front-corner depth.png speckle),
    // and add a subtle 0.42 m shoulder-angle lead inside front-facing doorways so the torso crosses the facade plane progressively.
    const mid = {
      x: threshold.x - nx * 0.95 + (Math.abs(nz) > 0.5 ? (interior.x >= threshold.x ? 0.42 : -0.42) : 0),
      z: threshold.z - nz * 0.95 + (Math.abs(nx) > 0.5 ? (interior.z - threshold.z) * 0.60 : 0),
    };
    // Porch standing spot: ~0.95 m outside wall plane (clear of 0.4 m nav inflation & 0.2 m resolve radius), avoiding nearby lamps/barrels
    let porch = { x: threshold.x + nx * 0.95, z: threshold.z + nz * 0.95 };
    if (!clearStatic(porch)) {
      const tx = -nz, tz = nx;
      const cands = [
        [0.85, 0], [1.1, 0], [1.3, 0], [1.55, 0],
        [1.05, 0.35], [1.05, -0.35], [1.3, 0.45], [1.3, -0.45],
      ];
      for (const [fn, ft] of cands) {
        const q = { x: threshold.x + nx * fn + tx * ft, z: threshold.z + nz * fn + tz * ft };
        if (clearStatic(q)) { porch = q; break; }
      }
    }
    return { id, house: d.house, nx, nz, yaw, yawIn, porch, threshold, mid, interior, busyBy: null, busySince: 0 };
  });
  const homeDoorSpec = doors[house.indexOf(homeDoor)] || doors[0];
  const doorFor = (ref) => {
    if (ref == null) return homeDoorSpec;
    if (typeof ref === 'number') return doors[ref] || homeDoorSpec;
    if (typeof ref === 'string') return doors.find((d) => d.house === ref) || homeDoorSpec;
    if (ref.doorSpec) return ref.doorSpec;
    if (ref.threshold && ref.interior && ref.porch) return ref;
    if (ref.doorIdx != null && doors[ref.doorIdx]) return doors[ref.doorIdx];
    if (ref.id != null && typeof ref.id === 'number' && doors[ref.id]) return doors[ref.id];
    if (typeof ref.house === 'string') { const f = doors.find((d) => d.house === ref.house); if (f) return f; }
    const pt = ref.porch || ref.door || ref.p || ref;
    if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.z)) {
      let best = homeDoorSpec, bd = 1e9;
      for (const d of doors) {
        const dd = Math.min(Math.hypot(d.porch.x - pt.x, d.porch.z - pt.z), Math.hypot(d.threshold.x - pt.x, d.threshold.z - pt.z));
        if (dd < bd) { bd = dd; best = d; }
      }
      return best;
    }
    return homeDoorSpec;
  };
  const home = { x: homeDoorSpec.porch.x, z: homeDoorSpec.porch.z, yaw: homeDoorSpec.yaw, shared: true, doorIdx: homeDoorSpec.id, doorSpec: homeDoorSpec };
  // Bonfire standing ring: placed at r = 2.38 m (outside campfire's 1.615 m obstacle + 0.5 m steering repulsion and 0.4 m nav inflation)
  // plus outer-gap spots between the fire benches so crowded evenings never wedge walkers against the fire ring.
  const fireStand = [], ringN = 10;
  for (let i = 0; i < ringN; i++) {
    const a = (i / ringN) * Math.PI * 2 + 0.16, p = { x: FP.x + Math.cos(a) * 2.38, z: FP.z + Math.sin(a) * 2.38 };
    fireStand.push({ ...p, yaw: faceTo(p, FP), tol: 0.28 });
  }
  const clockLook = [{ x: -6.8, z: -33.2 }, { x: -10.0, z: -34.4 }, { x: -12.6, z: -33.0 }, { x: -4.4, z: -32.4 }, { x: -2.6, z: -28.0 }].map((p) => ({ ...p, yaw: faceTo(p, ckPos) }));
  const spots = { home: [home], fireStand, fireSeat: S.fireSeat || [], clockLook, parkBench: S.parkBench || [], skateBench: S.skateBench || [], iceFish: S.iceFish || [], pondEdge: S.pondEdge || [],
    tree: S.tree || [], birdFeeder: S.birdFeeder || [], stall: S.stall || [], well: S.well || [], snowman: S.snowman || [], sledSpot: S.sledSpot || [] };

  // every bench is three soft circles along its length (found from its seats): walked around, but never blocking the seats themselves
  for (const kind of ['fireSeat', 'parkBench', 'skateBench']) {
    const seats = spots[kind], used = new Set();
    for (let i = 0; i < seats.length; i++) {
      if (used.has(i)) continue; let j = -1, best = 1.2;
      for (let k = i + 1; k < seats.length; k++) { const d = Math.hypot(seats[i].x - seats[k].x, seats[i].z - seats[k].z); if (!used.has(k) && d < best) { best = d; j = k; } }
      const a = seats[i], b = j >= 0 ? seats[j] : a; used.add(i); used.add(j);
      const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2, dx = j >= 0 ? (b.x - a.x) / best : 1, dz = j >= 0 ? (b.z - a.z) / best : 0;
      for (const k of [-0.6, 0, 0.6]) obstacles.push({ type: 'circle', x: cx + dx * k, z: cz + dz * k, r: 0.36, soft: true });
      a.bench = b.bench = { cx, cz, dx, dz };                                          // seats know their bench: people walk round to the front of it to sit
    }
  }
  // Add outer-ring fireStand spots in the open cobble gaps between the three fire benches (well clear of soft bench circles).
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.26, p = { x: FP.x + Math.cos(a) * 3.25, z: FP.z + Math.sin(a) * 3.25 };
    const clearOfBenches = obstacles.every((o) => (o.type === 'circle' ? Math.hypot(p.x - o.x, p.z - o.z) >= o.r + (o.soft ? 0.95 : 0.45) : p.x <= o.x0 - 0.45 || p.x >= o.x1 + 0.45 || p.z <= o.z0 - 0.45 || p.z >= o.z1 + 0.45));
    const spaced = fireStand.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= 1.2);
    if (clearOfBenches && spaced && fireStand.length < 14) fireStand.push({ ...p, yaw: faceTo(p, FP), tol: 0.28 });
  }
  // ------------------------------------------------------------------ a house with somebody in it: a chimney smoking, a lamp at the step
  // the door each person went in at keeps its own chimney lit while they are indoors (and a faint warm halo on the step), so a
  // quiet evening reads as a lived-in street. Six houses at most, and the light fades over about ten seconds when they come out.
  const doorAt = house.map((d) => stepOut(d, 1.15));
  const doorChim = house.map((d) => { let bi = -1, bd = 4; for (let i = 0; i < chims.length; i++) { const q = chims[i], dd = Math.hypot(q.x - d.p.x, q.z - d.p.z); if (dd < bd) { bd = dd; bi = i; } } return bi; });
  const doorLamp = house.map((d, i) => { const g = glowSprite('#ffb35c', 1.5); g.position.set(doorAt[i].x, 0.55 + STREET_Y, doorAt[i].z); g.material.opacity = 0; g.visible = false; group.add(g); return g; });
  const homeState = house.map(() => ({ glow: 0, gap: 0 }));
  const seenAt = new Map();                                           // where each person was last seen out of doors (their door)
  
  // ------------------------------------------------------------------ house state visualization (weathered, needs-repair, repairing)
  // Initialize houses in director state if not already present; create repair spots for each house
  const initHouses = () => {
    const dir = world.director, houses = dir.s.houses;
    for (let i = 0; i < house.length; i++) {
      const houseId = `house_${i}`;
      if (!houses[houseId]) {
        houses[houseId] = { state: 'pristine', daysInState: 0, weatherDamageAccum: 0, lastRepaired: null, repairProgress: 0, occupant: null };
      }
      // Add repair spot: a position on the side of each house where repairs happen
      const d = house[i], repPt = { x: d.p.x - 0.8, z: d.p.z + 0.6 };  // offset from door
      houses[houseId].repairSpot = { x: repPt.x, z: repPt.z, yaw: faceTo(repPt, d.p) };
      houses[houseId].lastNeedsSince = dir.s.days;  // track when it entered needs-repair
    }
  };
  initHouses();
  const occ = new Uint8Array(house.length);
  updaters.push((dt, env) => {
    if (seenAt.size !== world.characters.length) { seenAt.clear(); for (const c of world.characters) seenAt.set(c, { x: c.x, z: c.z }); }
    occ.fill(0);
    for (const c of world.characters) {
      const s = seenAt.get(c); if (!s) continue;
      if (!c.hidden) {
        if (c.brain.state !== 'doorEnter' && c.brain.state !== 'doorExit') { s.x = c.x; s.z = c.z; }
        continue;
      }
      if (c.brain.hiddenKind !== 'home') continue;
      let bi = (c.brain.doorIdx != null && c.brain.doorIdx >= 0 && c.brain.doorIdx < house.length) ? c.brain.doorIdx : -1;
      if (bi < 0) {
        let bd = 2.8;                                         // fallback for tests that hide characters manually at doorAt[i]
        for (let i = 0; i < doorAt.length; i++) { const dd = Math.hypot(doorAt[i].x - s.x, doorAt[i].z - s.z); if (dd < bd) { bd = dd; bi = i; } }
      }
      if (bi >= 0) occ[bi] = 1;
    }
    let litN = 0;
    for (let i = 0; i < house.length; i++) if (occ[i] && ++litN > 6) occ[i] = 0;      // six smoking houses is a town, not a bonfire
    chimLived.fill(0); for (let i = 0; i < house.length; i++) if (occ[i] && doorChim[i] >= 0) chimLived[doorChim[i]] = 1;
    for (let i = 0; i < house.length; i++) {
      const st = homeState[i], on = occ[i] === 1;
      st.glow += ((on ? 1 : 0) - st.glow) * Math.min(1, dt * (on ? 2.6 : 0.1));
      const g = doorLamp[i]; g.visible = st.glow > 0.01;
      if (g.visible) g.material.opacity = st.glow * (0.12 + 0.06 * (0.5 + 0.5 * Math.sin(env.t * 2.1 + i)));
      if (!on) { st.gap = 0; continue; }
      const ci = doorChim[i]; if (ci < 0) continue;
      st.gap -= dt; if (st.gap > 0) continue; st.gap = rnd(0.9, 1.7);
      const h = chims[ci];
      world.fx.puff(h.x, h.y, h.z, { color: '#dde4ee', nightColor: '#4e5976', size: 0.2, grow: 2.6, life: 3.5, vy: 0.5, opacity: 0.48, nightOpacity: 0.24, gravity: -0.03, tag: 'homeSmoke' });
    }
    // Idle chimney drift runs AFTER chimLived is refreshed from current occupancy, so a house entering occupancy never emits both plumes on tick 0.
    for (let ci = 0; ci < chims.length; ci++) {
      const h = chims[ci];
      h.left -= dt;
      if (h.left <= 0) { if (h.on) { h.on = false; smoking--; h.left = rnd(60, 300); } else if (smoking < 5) { h.on = true; smoking++; h.left = rnd(30, 120); h.gap = 0; } else h.left = rnd(15, 60); }
      if (!h.on || chimLived[ci]) continue;
      h.gap -= dt; if (h.gap > 0) continue; h.gap = rnd(1.4, 3.6);
      world.fx.puff(h.x, h.y, h.z, { color: '#dde4ee', nightColor: '#4e5976', size: 0.3, grow: 3.2, life: 4.6, vx: 0.1 + env.wind * 0.8, vy: 0.5, vz: 0, opacity: 0.38, nightOpacity: 0.20, gravity: -0.03 });
    }
    // Track house state transitions for visualization
    const dir = world.director, houses = dir.s.houses;
    for (let i = 0; i < house.length; i++) {
      const houseId = `house_${i}`, hState = houses[houseId];
      if (!hState) continue;
      if (hState.state === 'needs-repair' && !hState.lastNeedsSince) hState.lastNeedsSince = env.t ?? 0;
    }
  });

  const P = layout.pond, pondAt = { x: P.x, z: -P.y }, onIce = (x, z) => ((x - pondAt.x) / (P.rx + 0.15)) ** 2 + ((z - pondAt.z) / (P.ry + 0.15)) ** 2 < 1;
  const W = layout.walk, BOUNDS = { minX: W[0], maxX: W[1], minZ: -W[3], maxZ: -W[2] };
  const inWalk = (q) => q && q.x > BOUNDS.minX + 0.4 && q.x < BOUNDS.maxX - 0.4 && q.z > BOUNDS.minZ + 0.4 && q.z < BOUNDS.maxZ - 0.4;
  const clearSolid = (q) => obstacles.every((o) => o.soft || (o.type === 'circle' ? Math.hypot(q.x - o.x, q.z - o.z) >= o.r + 0.22 : q.x <= o.x0 - 0.22 || q.x >= o.x1 + 0.22 || q.z <= o.z0 - 0.22 || q.z >= o.z1 + 0.22));
  const pois = [...fireStand.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw })), ...clockLook.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw })), ...spots.pondEdge, ...spots.stall, ...spots.well, ...spots.tree,
    ...house.map((d) => { const p = stepOut(d, 0.8); return { x: p.x, z: p.z, yaw: outward(d) }; }),
    ...[-2.4, 2.4].flatMap((x) => [8, -6, -18, -26, -38, -50].map((z) => ({ x, z, yaw: pick([0, Math.PI / 2, -Math.PI / 2, Math.PI]) })))].filter((q) => inWalk(q) && clearSolid(q));
  const gates = [
    { id: 'front', approach: { x: 1.0, z: BOUNDS.maxZ - 1.2 }, edge: { x: 1.0, z: BOUNDS.maxZ + 4.5 }, far: { x: 1.0, z: BOUNDS.maxZ + 12 } },
    // Far lane walks past the west corner of the church (x = -3.2) then turns horizontally behind the church wall to (-0.6, -94.8) (100% plate-occluded even with tall hats & log bundles, immune to far-Z quantization)
    { id: 'far', approach: { x: -3.2, z: BOUNDS.minZ + 1.2, bypass: 'church' }, edge: { x: -3.2, z: -94.0, bypass: 'church' }, far: { x: -0.6, z: -94.8, bypass: 'church' } },
  ];
  const walkways = [{ axis: 'z', x0: 0.2, x1: 1.8, z0: BOUNDS.maxZ - 1.5, z1: BOUNDS.maxZ + 14 }, { axis: 'z', x0: -3.9, x1: -0.2, z0: -98, z1: BOUNDS.minZ + 1.5 }];

  // ------------------------------------------------------------------ live set pieces: the snow folk, the old shed, skating, marshmallows
  // Shift slightly forward of the raw layout marker (-28, -23) so the shed's 3.8 m footprint clears house ca_s2 (z1 = -24.24)
  const rawShed = S.shed?.[0] || { x: -30.5, z: -26.5 };
  const shedAt = { x: rawShed.x === -28 ? -27.8 : rawShed.x, z: Math.max(rawShed.z, -21.8) };
  const shed = makeShed(shedAt.x, shedAt.z); group.add(shed.shadow, shed.group); obstacles.push({ type: 'rect', x0: shed.x - 1.9, x1: shed.x + 1.9, z0: shed.z - 1.9, z1: shed.z + 1.9 });
  const AT_FIRE = new Set(['warm', 'cocoa', 'stokeFire', 'roast', 'evening-read']);
  const fireCrowd = (me) => {
    const n = world.characters.filter((o) => o !== me && !o.hidden && AT_FIRE.has(o.brain.task?.id)).length;
    return n >= 7 ? 0.12 : n >= 5 ? 0.45 : 1;
  };
  const setpieces = makeSetPieces({ world, group, obstacles, pond: { x: pondAt.x, z: pondAt.z, rx: P.rx, rz: P.ry }, benchAt: null, fireAt: { x: FP.x, z: FP.z }, shed, trail: () => {}, fireCrowd });

  const snow = makeSnowBuilding({ world, group, obstacles, updaters, sites: spots.snowman, streetY: STREET_Y, saved: VIC.folk, save: (arr) => { VIC.folk = arr; dir.dirty = true; } });
  const folk = snow.folk;

  // ------------------------------------------------------------------ over several days the village raises a greenhouse, then a gazebo, on open ground in the front meadow
  const liveSledSpots = [{ x: -19.4, z: 11.0, yaw: 0.55 }, { x: -18.8, z: 9.2, yaw: 0.72 }];
  const keepOpen = [{ x: 0, z: 6, r: 9 }, { x: 0, z: -20, r: 5 }, ...spots.snowman.map((s) => ({ x: s.x, z: s.z, r: 3.2 })), ...spots.sledSpot.map((s) => ({ x: s.x, z: s.z, r: 2.6 })), ...liveSledSpots.map((s) => ({ x: s.x, z: s.z, r: 2.6 })), { x: -15, z: 10.5, r: 3.4 }, { x: 14, z: 8.5, r: 3 }, { x: 0.5, z: -6, r: 5 }];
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
    const prevLantern = arcOf(ARCSTATE, 'lantern');
    const lanternWasHung = !!prevLantern && lanternHung(prevLantern);
    const r = tickArcs(ARCSTATE, d, Math.random);
    for (const id of r.finished) { if (id === 'soup') { showBowls(0); stepLamp.visible = false; } if (id === 'lantern' && lanternWasHung) VIC.lantern = d + 8; }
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
    // an appointment is kept: the one-person clockwork habits (Nana's birds, Otto's bell) happen at that person's first free moment inside
    // their window, once a calendar day. A weight boost alone let a visit indoors or a walk to town now and then eat the whole window.
    const hNow = rightNow();
    const dKey = `${hNow.getFullYear()}-${hNow.getMonth()}-${hNow.getDate()}`, appt = (VIC.appt ||= {});
    for (const r of RITUALS) {
      if (r.boost < 60 || !Array.isArray(r.who) || r.who.length !== 1 || appt[r.id] === dKey) continue;
      const c = world.characters.find((q) => q.name === r.who[0]); if (!c) continue;
      if (activeRitual(c.name, c.kid, hNow)?.id !== r.id) continue;
      if (c.brain.task?.id === r.task) { appt[r.id] = dKey; dir.dirty = true; continue; }                 // kept
      if (!c.hidden && c.brain.state === 'idle' && !c.brain.frozen && !c.brain.forceNext) { c.brain.forceNext = r.task; c.brain.timer = Math.min(c.brain.timer, 0.3); }
    }
  });
  const bowlItem = () => { const g = new THREE.Group(), bowl = cyl(0.14, 0.1, 0.12, '#b86a4a', 12), cloth = ball(0.14, '#f7f1e4', { ws: 10, hs: 8 }); cloth.scale.set(1, 0.55, 1); cloth.position.y = 0.09; g.add(bowl, cloth); g.position.set(0, 0.0, 0.22); return g; };
  const arcTasks = [
    { id: 'convalesce', spot: 'home', hide: true, dur: [150, 260], micro: false, weight: (c) => (c.ch.name === 'Bram' && sickBram() ? 95 : 0) },
    { id: 'bringSoup', errand: true, pose: 'bow', travelPose: 'carry', dur: [2.6, 3.6], item: bowlItem, hand: 'both', outdoor: true, micro: false,
      weight: (c) => { const a = sickBram(); return a && c.daylight > 0.3 && c.pI < 0.85 && !c.ch.skatesOn && canBringSoup(a, c.ch.name, today()) ? 45 : 0; },
      waypoints: () => [{ x: doorStep.x, z: doorStep.z + 0.3, yaw: stepYaw + Math.PI, tol: 0.35 }],
      enter(ch) { const a = sickBram(); if (a) { noteBowl(a, ch.name, today()); a.count = (a.count || 0) + 1; for (let i = 0; i < 4; i++) world.fx.puff(doorStep.x + rnd(-0.2, 0.2), 0.5 + rnd(0, 0.3), doorStep.z + rnd(-0.2, 0.2), { color: '#ffffff', size: 0.1, grow: 1.0, life: 1.4, vy: 0.5, opacity: 0.6 }); dir.dirty = true; } ch.holdItem(null, 'both', { toWorld: { x: doorStep.x, y: STREET_Y + 0.12, z: doorStep.z }, dur: 0.30 }); },
      exit(ch) { ch.pose = 'idle'; } },
    { id: 'benchTalk', errand: true, pose: 'sit', dur: [26, 40], outdoor: true, micro: false,
      weight: (c) => {
        const a = arcOf(ARCSTATE, 'lantern'); if (!a || lanternHung(a) || !ARCS.lantern.cast.includes(c.ch.name) || c.daylight <= 0.3 || c.pI >= 0.6 || c.ch.skatesOn) return 0;
        const other = world.characters.find((o) => o !== c.ch && ARCS.lantern.cast.includes(o.name) && !o.hidden);
        if (!other) return 0;                                                               // only head to the bench when the other neighbour is actually out in town
        const seatFree = (s) => !s.by && !world.characters.some((o) => o !== c.ch && !o.hidden && !o.dragged && Math.hypot(o.root.position.x - s.x, o.root.position.z - s.z) < (o === other ? 0.5 : 0.75));
        const seats = spots.parkBench.filter(seatFree);
        if (!seats.length) return 0;
        if (other.brain?.task?.id === 'benchTalk') {
          const otherAt = other.brain.wps?.at(-1) || other.root.position;
          return seats.some((s) => Math.hypot(s.x - otherAt.x, s.z - otherAt.z) < 2.2) ? 220 : 0; // only join if a seat beside partner is actually open
        }
        return seats.some((s) => seats.some((q) => q !== s && Math.hypot(q.x - s.x, q.z - s.z) < 1.2)) ? 65 : 0;
      },
      waypoints: (c, w, ch) => {
        const other = world.characters.find((o) => o !== ch && ARCS.lantern.cast.includes(o.name) && !o.hidden);
        if (!other) return null;
        // Paired seats on a Victorian park bench sit 0.80 m apart, so allow the partner on the adjacent seat while rejecting strangers on top of a seat.
        const seatFree = (s) => !s.by && !world.characters.some((o) => o !== ch && !o.hidden && !o.dragged && Math.hypot(o.root.position.x - s.x, o.root.position.z - s.z) < (o === other ? 0.5 : 0.75));
        const seats = spots.parkBench.filter(seatFree);
        if (!seats.length) return null;
        if (other.brain?.task?.id === 'benchTalk') {
          const otherAt = other.brain.wps?.at(-1) || other.root.position;
          const near = seats.filter((s) => Math.hypot(s.x - otherAt.x, s.z - otherAt.z) < 2.2).sort((a, b) => Math.hypot(a.x - otherAt.x, a.z - otherAt.z) - Math.hypot(b.x - otherAt.x, b.z - otherAt.z))[0];
          if (!near) return null;                                                           // never fall back to a different bench across town when joining partner
          near.by = ch;
          return [near];
        }
        // When arriving first, pick a bench that also has its paired seat open so the partner can sit right beside them.
        const pairReady = seats.filter((s) => seats.some((q) => q !== s && Math.hypot(q.x - s.x, q.z - s.z) < 1.2));
        if (!pairReady.length) return null;
        const s = pairReady[0];
        s.by = ch;
        return [s];
      },
      update(dt, ch, w, br) {
        br.st.t = (br.st.t || 0) + dt;
        const a = arcOf(ARCSTATE, 'lantern'), other = world.characters.find((o) => o !== ch && ARCS.lantern.cast.includes(o.name));
        if (other && other.brain.task?.id === 'benchTalk' && !br.st.met && br.st.t < 55) {
          const otherGoal = other.brain.wps?.at(-1) || other.root.position;
          const sameBench = Math.hypot(otherGoal.x - ch.x, otherGoal.z - ch.z) < 2.6;
          const nearNow = Math.hypot(other.x - ch.x, other.z - ch.z) < 2.6;
          if (sameBench && (other.brain.state === 'travel' || (nearNow && !other.brain.st?.met))) br.timer = Math.max(br.timer, 12);
        }
        if (a && other && !br.st.met && br.st.t > 6 && other.brain.task?.id === 'benchTalk' && Math.hypot(other.x - ch.x, other.z - ch.z) < 2.6) { br.st.met = true; noteMeeting(a, today()); dir.dirty = true; ch.say('heart', 1.6); }
      } },
  ];

  // ------------------------------------------------------------------ errands with a purpose (visits, market runs, a walk up the street and away)
  const doorList = doors.map((d) => ({ x: d.porch.x, z: d.porch.z, yaw: d.yaw, doorIdx: d.id, doorSpec: d, house: d.house }));
  // Live interactive sleds live on the left front snow meadow beside the snow fort (away from the two baked plate sleds on the right meadow)
  const sleds = liveSledSpots.map((s) => {
    const g = new THREE.Group(), yaw = s.yaw ?? 0.6;
    const board = rbox(0.86, 0.07, 0.4, '#c8553d', { r: 0.03 }); board.position.y = 0.16; g.add(board);
    for (const k of [-1, 1]) { const r = rbox(0.96, 0.04, 0.04, '#6f6a73', { r: 0.014 }); r.position.set(0, 0.07, k * 0.17); g.add(r); }
    const rope = rbox(0.5, 0.02, 0.02, '#e8dcc2', { r: 0.008 }); rope.position.set(0.62, 0.15, 0); rope.rotation.z = 0.18; g.add(rope);
    g.position.set(s.x, STREET_Y + 0.02, s.z); g.rotation.y = yaw; group.add(g);
    return { group: g, x: s.x, z: s.z, yaw, by: null, home: { x: s.x, z: s.z } };
  });
  const parcels = makeParcels({ world, group, doors: doorList, save: (arr) => { VIC.parcels = arr; dir.dirty = true; dir.save?.(); } /* rare, so written at once: a reload right after keeps them */, load: () => VIC.parcels });
  updaters.push(parcels.update);
  const sky = makeSky({ world, group, updaters });
  const wildlife = makeWildlife({ world, group, updaters, spots });
  const townLife = makeTownLife({ world, doors: doorList, ownDoor: doorList[house.indexOf(homeDoor)], stalls: spots.stall, gates, bounds: BOUNDS, parcels, sleds });

  // ------------------------------------------------------------------ tasks
  const mug = () => { const g = new THREE.Group(); g.add(cyl(0.055, 0.05, 0.1, '#fffaf0', 12)); g.position.set(0, -0.02, 0.07); return g; };
  const bookItem = () => PROPS.storyBook(THREE, { cyl, rbox });
  const libTasks = [];
  for (const def of LIBRARY) {
    try {
      const t = compileActivity(def, { THREE, shapes: { cyl, rbox }, spots, fxPuff: (x, y, z, n, color) => { for (let i = 0; i < n; i++) world.fx.puff(x + rnd(-0.3, 0.3), y, z + rnd(-0.3, 0.3), { color, size: 0.08, grow: 1.1, life: 1.0, vy: 0.8, opacity: 0.8 }); } });
      if (t.id === 'bird-feeding') {
        const origEnter = t.enter, origUpdate = t.update;
        t.enter = (ch, w, br) => { origEnter?.(ch, w, br); br.st.seeded = false; };
        t.update = (dt, ch, w, br) => {
          origUpdate?.(dt, ch, w, br);
          if (!br.st.seeded && br.st.t >= 3) { br.st.seeded = true; wildlife.addSeed(4); VIC.seedDay = today(); dir.dirty = true; }
        };
      }
      libTasks.push(t);
    } catch (e) { console.warn('[activities] skipped:', e.message); }
  }
  const dayish = (c) => (c.daylight > 0.3 && c.pI < 0.8 && !c.ch.skatesOn);

  const snowball = makePairTask({
    id: 'snowball', dur: [12, 20], gap: 2.6,
    weight: (c) => (c.daylight > 0.45 && c.pI < 0.8 && !c.ch.skatesOn ? (c.kid ? 2.2 : 1.0) + c.lively * 2.5 : 0),
    partnerPick: (ch, w, br) => {
      const f = br.forceTarget; br.forceTarget = null;
      if (f && !f.hidden && !f.dragged && !f.brain?.task?.errand && !f.brain?.task?.noAbort && !f.brain?.cargo && !f.item) return f;
      return findPartner(w, ch, { maxDist: 16, kidOnly: ch.kid });
    },
    enter(ch, w, br) { if (br.st.role !== 'partner') { br.st.phase = 0; br.st.t2 = 0; } },
    perform(dt, ch, other, w, br, leader) {
      const foe = leader ? other : ch, face = faceYaw(ch.root.position, other.root.position);
      ch.lookAtYaw(face);
      const lt = leader ? br.timer : other.brain.timer;
      if (lt < 2.1) {                                                                    // the last two seconds: hands up, then they go their ways
        ch.pose = 'cheer';
        if (!br.st.endSaid) { br.st.endSaid = true; ch.say('heart', 1.6); }
        return;
      }
      if (!leader) {
        const st = br.st;
        if (st.hitT > 0) { st.hitT -= dt; ch.pose = 'stumble'; }                          // one got through: knocked back a step
        else if (st.dodgeT > 0) {
          const stepDt = Math.min(dt, st.dodgeT);
          st.dodgeT -= stepDt; ch.pose = 'shiver';                                       // it slapped past: a smooth sidestep (never a single-tick teleport)
          if (st.dodgeV) {
            const u = 1 - st.dodgeT / (st.dodgeDur || 0.45);
            const ease = Math.sin(Math.PI * clamp(u, 0, 1)) * (Math.PI / 2);             // smooth bell velocity curve (integral = 1, zero start/stop snap)
            const dx = st.dodgeV.x * stepDt * ease, dz = st.dodgeV.z * stepDt * ease;
            const maxStep = ch.pace() * 1.45 * stepDt;
            const d = Math.hypot(dx, dz), k = d > maxStep && d > 1e-6 ? maxStep / d : 1;
            ch.root.position.x += dx * k; ch.root.position.z += dz * k; w.resolve(ch.root.position, 0.2);
          }
        }
        else { st.dodgeV = null; ch.pose = other.brain.st.phase === 0 && other.brain.task?.id === 'snowball' ? 'shrug' : 'idle'; }
        return;
      }
      const st = br.st; st.t2 += dt;
      if (!st.lenSet) { st.lenSet = true; st.throws = 0; br.timer = rnd(22, 30); other.brain.timer = br.timer + 0.6; }   // one clock for the pair: room for four to eight throws, and both cheer at the end
      if (st.phase === 0) { ch.pose = 'crouch'; if (st.t2 > 1.4 && st.throws < 8) { st.phase = 1; st.t2 = 0; st.throws++; ch.holdItem(makeBall('snow'), 'both'); } }
      else if (st.phase === 1) {
        ch.pose = 'toss'; ch.pt = Math.min(1, st.t2 / 0.7);
        if (st.t2 >= 0.72) {
          st.phase = 2; st.t2 = 0; ch.pt = 0; ch.holdItem(null);
          const from = ch.j.handA.getWorldPosition(new THREE.Vector3()), to = foe.root.position.clone();
          to.y = 0.7 + rnd(0, 0.35); to.x += rnd(-0.5, 0.5); to.z += rnd(-0.5, 0.5);
          const d2 = from.distanceTo(to), flight = clamp(d2 / 9, 0.45, 1.3), hit = Math.random() < 0.16;
          // the ball drags a line of snow through the air: small puffs follow the arc it takes
          const n = 6 + Math.floor(Math.random() * 4);
          for (let k = 0; k < n; k++) {
            const u = k / (n - 1), x = from.x + (to.x - from.x) * u, y = from.y + (to.y - from.y) * u + Math.sin(u * Math.PI) * 0.85, z = from.z + (to.z - from.z) * u;
            w.later(u * 0.4, () => world.fx.puff(x, y, z, { color: '#ffffff', size: 0.055, grow: 0.6, life: 0.55, vx: (to.x - from.x) / flight * 0.3, vy: 0.1, vz: (to.z - from.z) / flight * 0.3, opacity: 0.85, gravity: 6, tag: 'snowball' }));
          }
          w.launch(makeBall('snow'), from, to, flight, { arc: 0.5 + d2 * 0.05, onLand: () => {
            w.fx.puff(to.x, 0.3, to.z, { color: '#ffffff', size: 0.34, grow: 2.1, life: 0.9, vy: 0.5, opacity: 0.85, gravity: 2.5, tag: 'snowball' });
            const fb = foe.brain;
            if (hit) { fb.st.hitT = 0.5; foe.say('!', 0.8); ch.say('star', 1.6); fb.revenge = { who: ch, until: w.t + 45 }; }
            else {                                                                          // it flies past: a smooth sidestep over dodgeT (never a single-frame teleport)
              const dur = 0.45, off = rnd(0.35, 0.55);
              const rx = Math.cos(ch.root.rotation.y), rz = -Math.sin(ch.root.rotation.y);
              let side = Math.random() < 0.5 ? -1 : 1;
              if (!w.free({ x: foe.x + rx * side * off, z: foe.z + rz * side * off }) && w.free({ x: foe.x - rx * side * off, z: foe.z - rz * side * off })) side = -side;
              fb.st.dodgeT = dur; fb.st.dodgeDur = dur;
              fb.st.dodgeV = { x: rx * side * (off / dur), z: rz * side * (off / dur) };
            }
          } });
        }
      } else { ch.pose = 'idle'; if (st.t2 > (st.pause ??= rnd(1.0, 2.2))) { st.phase = 0; st.t2 = 0; st.pause = null; } }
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
    { id: 'wellChat', spot: 'well', pose: 'idle', dur: [6, 12], outdoor: true, weight: (c) => (c.daylight > 0.25 && c.pI < 0.7 && !c.ch.skatesOn ? 0.9 : 0) },
    { id: 'decorate', spot: 'tree', pose: 'decorate', dur: [8, 15], weight: (c) => (c.daylight > 0.25 && c.pI < 0.85 && !c.ch.skatesOn ? 2.0 : 0) },
    ...snow.tasks,
    ...townLife.tasks,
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
  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i];
    if (t.id === 'wander') tasks[i] = { ...t, weight: () => 0.3 };                                    // a stroll is the exception: people go somewhere
    if (t.id === 'chat') { const w0 = t.weight; tasks[i] = { ...t, weight: (c, ...r) => w0(c, ...r) * 2.6 }; }   // ...and stop to talk
  }
  for (const t of tasks) { if (typeof t.weight !== 'function') continue; const w0 = t.weight; t.weight = function (c, ...rest) { const base = w0.call(t, c, ...rest); return base > 0 ? base * ritualMul(c.ch.name, c.ch.kid, t.id, rightNow()) : base; }; }

  // ------------------------------------------------------------------ the time of day: which plate shows
  const weights = (d) => { if (d >= 0.5) { const t = sstep((d - 0.5) / 0.5); return [t, 1 - t, 0]; } const t = sstep(d / 0.5); return [0, t, 1 - t]; };
  const fitPlate = () => {                                                                   // the screen may be any shape: crop the plate like the camera crops the world
    const a = world.camera.aspect, ar = PLATE_CAM.frameW / PLATE_CAM.frameH;
    plateMat.uniforms.uScale.value.set(a >= ar ? 1 : a / ar, a >= ar ? ar / a : 1);
  };
  world.onResizeTheme = fitPlate;

  // ------------------------------------------------------------------ rain geometry context: warm lights, eave runoff lines, roof ridges, and covered stall/house shelter zones
  const sortedLamps = lampList.slice().sort((a, b) => Math.hypot(a.x, a.y - 2) - Math.hypot(b.x, b.y - 2));
  const rainWarmLights = [{ x: FP.x, y: STREET_Y + 1.1, z: FP.z }];
  for (const c of sortedLamps.slice(0, 15)) { const p = toEngine(c); rainWarmLights.push({ x: p.x, y: 2.55, z: p.z }); }
  // Populate plate shader reflection light sources (bonfire + 11 nearest street/plaza lamps)
  plateLights[0].set(FP.x, FP.z, 1.0);
  for (let i = 0; i < Math.min(PLATE_LIGHT_MAX - 1, sortedLamps.length); i++) {
    const p = toEngine(sortedLamps[i]);
    plateLights[i + 1].set(p.x, p.z, 0.72);
  }
  const HOUSE_EAVES = [
    ['sq_w1', 4.65, 6.65], ['sq_e1', 4.55, 6.65], ['sq_w2', 4.35, 5.90], ['sq_e2', 4.10, 5.20],
    ['sq_w3', 3.95, 5.10], ['sq_e3', 3.85, 4.45], ['ml0', 3.85, 4.70], ['mr0', 4.45, 5.80],
    ['ml1', 4.25, 5.20], ['mr1', 4.65, 5.80],
  ];
  const rainEaveLines = [], rainRidgeLines = [], rainRoofZones = [];
  for (const [name, eaveY, ridgeY] of HOUSE_EAVES) {
    const r = rectByName.get(name); if (!r) continue;
    const x0 = r.x0, x1 = r.x1, z0 = -r.y1, z1 = -r.y0;
    // Front overhang eave line (slightly forward of wall so drips clear depth.png cleanly)
    rainEaveLines.push({ x0: x0 + 0.15, x1: x1 - 0.15, z0: z1 + 0.32, z1: z1 + 0.32, y: eaveY });
    // Street-facing side eave line
    const sideX = (x0 + x1) < 0 ? x1 + 0.28 : x0 - 0.28;
    rainEaveLines.push({ x0: sideX, x1: sideX, z0: z0 + 0.2, z1: z1 - 0.2, y: eaveY });
    if (z1 > -24) rainRidgeLines.push({ x0: x0 + 0.3, x1: x1 - 0.3, z0: (z0 + z1) * 0.5, z1: (z0 + z1) * 0.5, y: ridgeY });
    rainRoofZones.push({ x0: x0 - 0.1, x1: x1 + 0.1, z0: z0 - 0.1, z1: z1 + 0.1, y: eaveY });
  }
  // Market stall canopies: shelter rain underneath + drip off front awning edge
  for (const r of layout.rects) {
    if (!r.name.startsWith('stall')) continue;
    const x0 = r.x0, x1 = r.x1, z0 = -r.y1, z1 = -r.y0;
    rainRoofZones.push({ x0: x0 - 0.15, x1: x1 + 0.15, z0: z0 - 0.15, z1: z1 + 0.15, y: 2.55 });
    rainEaveLines.push({ x0: x0 + 0.1, x1: x1 - 0.1, z0: z1 + 0.18, z1: z1 + 0.18, y: 2.42 });
  }
  // Live shed front eave
  rainEaveLines.push({ x0: shedAt.x - 1.3, x1: shedAt.x + 1.3, z0: shedAt.z + 1.45, z1: shedAt.z + 1.45, y: 2.25 });
  world.fx.setRainContext({ warmLights: rainWarmLights, eaveLines: rainEaveLines, ridgeLines: rainRidgeLines, roofZones: rainRoofZones });

  // Restore saved wetness decayed by elapsed real wall-clock time (never stuck wet across sessions)
  if (VIC.wet && world.rainStorm) world.rainStorm.decode(VIC.wet, Date.now());
  let wetSaveT = 0, lastSavedWet = world.rainStorm?.wetness ?? 0;

  const update = (dt, env) => {
    for (const u of updaters) u(dt, env);
    setpieces.update(dt, env);
    const d = 1 - env.night, w3 = weights(d); plateMat.uniforms.uW.value.set(w3[0], w3[1], w3[2]); plateMat.uniforms.uCool.value = w3[1] * 0.12 + w3[2] * 0.2;
    plateMat.uniforms.uHiRoll.value = clamp(w3[1] + w3[2], 0, 1);
    // Single-pass overcast calibration (CSS overcast filter is disabled for plate themes in world.js): muted wintry sky/town, not gloomy grey.
    const wx = world.weather, dark = clamp((wx.clouds || 0) * 0.19 + (wx.intensity || 0) * (wx.precip !== 'none' ? 0.15 : 0), 0, 0.34);
    const lt = env.lightning;
    // Cool-tinted bounded ambient lightning lift on walls/ground (stays well below photosensitivity cap while lighting the plate visibly)
    // Photosensitivity headroom: a flash lifts a dark frame by a bigger share of its own brightness, and soaked night cobbles are the darkest
    // frame the town has (qa/lightning-wet.mjs measures it). So the flash is trimmed with darkness, and a little more with wetness: up to -22%.
    const flashK = 1 - env.night * (0.15 + 0.07 * clamp(env.wetness || 0, 0, 1));
    const gFl = (lt ? lt.groundFlash : (env.flash || 0) * 0.35) * flashK;
    const sFl = (lt ? lt.skyFlash : (env.flash || 0) * 0.65) * flashK;
    plateMat.uniforms.uTint.value.set(1 - dark + gFl * 1.44, 1 - dark * 0.96 + gFl * 1.52, 1 - dark * 0.74 + gFl * 1.72);
    plateMat.uniforms.uDesat.value = clamp(dark * 0.75, 0, 0.24);
    plateMat.uniforms.uFog.value = clamp((wx.fog || 0) * 0.55, 0, 0.7);
    const fc = d > 0.5 ? [0.58, 0.63, 0.70] : d > 0.2 ? [0.42, 0.40, 0.54] : [0.12, 0.15, 0.3]; plateMat.uniforms.uFogCol.value.set(fc[0], fc[1], fc[2]);

    // Wetness, shallow puddles, depth rain haze & lightning cloud glow uniforms (all 0 on dry clear days)
    const wet = env.wetness || 0, pud = env.puddles || 0, rHaze = env.precipKind === 'rain' ? (env.rainHaze || 0) : 0;
    const pu = plateMat.uniforms;
    pu.uWet.value = wet;
    pu.uPuddle.value = pud;
    pu.uRainI.value = env.precipKind === 'rain' ? (env.rainState?.intensity ?? env.precipI) : 0;
    pu.uRainHaze.value = rHaze;
    pu.uTime.value = env.t;
    pu.uNight.value = w3[2];
    pu.uDusk.value = w3[1];
    pu.uBolt.value.set(lt?.skyX ?? 0.5, lt?.skyY ?? 0.88, sFl, gFl);
    // Rain haze and sky reflection colors follow time of day (day cool mist -> dusk plum-slate -> night deep indigo)
    const hzDay = [0.60, 0.65, 0.72], hzDusk = [0.36, 0.35, 0.48], hzNight = [0.10, 0.13, 0.24];
    pu.uHazeCol.value.set(
      hzDay[0] * w3[0] + hzDusk[0] * w3[1] + hzNight[0] * w3[2],
      hzDay[1] * w3[0] + hzDusk[1] * w3[1] + hzNight[1] * w3[2],
      hzDay[2] * w3[0] + hzDusk[2] * w3[1] + hzNight[2] * w3[2]
    );
    const rfDay = [0.56, 0.63, 0.74], rfDusk = [0.48, 0.38, 0.52], rfNight = [0.11, 0.16, 0.32];
    pu.uSkyReflCol.value.set(
      rfDay[0] * w3[0] + rfDusk[0] * w3[1] + rfNight[0] * w3[2],
      rfDay[1] * w3[0] + rfDusk[1] * w3[1] + rfNight[1] * w3[2],
      rfDay[2] * w3[0] + rfDusk[2] * w3[1] + rfNight[2] * w3[2]
    );
    plateLights[0].z = fire.lit ? (0.85 + 0.15 * Math.sin(env.t * 11.7)) : 0;

    // Persist wetness lazily when changed significantly so reloads reflect recent rain without excessive writes
    wetSaveT += dt;
    if (wetSaveT > 20 && Math.abs(wet - lastSavedWet) > 0.08 && world.rainStorm) {
      wetSaveT = 0; lastSavedWet = wet;
      VIC.wet = world.rainStorm.encode(Date.now());
      dir.dirty = true;
    }

    shed.setPlateAmbient?.(w3[1], w3[2], env.overcast || 0);
    for (const f of folk) f.sm.setPlateAmbient?.(w3[1], w3[2]);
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

  // ------------------------------------------------------------------ happenings: the things that go right, wrong or strange (src/happenings.js)
  // ?happen=0 turns the scheduler off, ?happen=watch plays as if somebody is always at the frame, ?happen=1 keeps it on under sensors=0 (the QA default is off so the older soaks stay hermetic)
  const qpar = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null, hpar = qpar?.get('happen');
  const happenMode = hpar === '0' ? 'off' : hpar === 'watch' ? 'watch' : (qpar?.get('sensors') === '0' && hpar !== '1') ? 'off' : 'auto';
  const happenings = makeHappenings({
    world, group, updaters, streetY: STREET_Y, params: { mode: happenMode },
    geo: {
      bounds: BOUNDS, street: { x0: -3.3, x1: 3.3, z0: -60, z1: 13 }, plazaPt: { x: 0, z: -7 }, plaza: { x: 0, z: -7, rx: 11, rz: 8 }, fire: { x: FP.x, z: FP.z }, pond: { x: pondAt.x, z: pondAt.z, rx: P.rx, rz: P.ry },
      houses: house.map((d, i) => ({ id: i, house: d.house, p: d.p, door: doors[i].porch, doorSpec: doors[i], yaw: doors[i].yaw })),
      slabs: layout.slabs.map(([x0, y0, x1, y1]) => ({ x0, x1, z0: -y1, z1: -y0 })), spots, obstacles,
    },
  });

  const onDayRoll = () => {
    arcTick();
    // Daily floor so unattended birds never starve silently across days; Nana's bird-feeding adds +4 h.
    const curSeed = wildlife.stats.seedHours ?? 0;
    if (curSeed < 1.5) wildlife.addSeed(1.5 - curSeed);
    dir.dirty = true;
  };

  const flushSave = () => {
    if (world.rainStorm) { VIC.wet = world.rainStorm.encode(Date.now()); dir.dirty = true; }
    projects.flushSave?.();
    trampleSaver.flush();
    dir.save?.();
  };

  return {
    id: 'victorian', name: 'Victorian town', group, obstacles, spots, doors, doorFor, gates, walkways, arriveTask, pois, tasks,
    onDayRoll, flushSave, coldByDefault: true,
    micros: [...commonMicros(),
      { id: 'shiver', dur: [1.8, 2.6], pose: 'shiver', moving: true, weight: (c) => 0.9 + c.nightness * 1.6 },
      { id: 'blowHands', dur: [1.6, 2.4], pose: 'blowHands', moving: false, weight: (c) => 0.7 + c.nightness * 1.8 },
      { id: 'sneeze', dur: [1.1, 1.5], pose: 'sneeze', moving: true, weight: () => 0.5 },
      { id: 'brushSnow', dur: [1.6, 2.2], pose: 'scratch', moving: true, weight: (c) => (c.pI > 0.3 ? 1.6 : 0.5),
        enter(ch, w) { for (let i = 0; i < 3; i++) w.fx.puff(ch.x + rnd(-0.2, 0.2), 1.3 + rnd(0, 0.3), ch.z + rnd(-0.2, 0.2), { color: '#ffffff', size: 0.1, grow: 0.6, life: 1.3, vy: -0.5, vx: rnd(-0.2, 0.2), opacity: 0.9, gravity: 1.6 }); } }],
    chatLen: [26, 58], pairReach: 26, pathfind: true, trampleAt: (x, z) => trample.at(x, z), bounds: BOUNDS, focus: { minZ: -52, maxZ: 12 }, precipMap: { rain: 'rain', snow: 'snow' },   // what the sky over the viewer is doing is what falls here: rain is rain, snow is snow
    splashZones: [
      { x0: -3.5, x1: 3.5, z0: -12, z1: 17.0, y: STREET_Y + 0.015, w: 0.65 },      // foreground + near main street cobbles
      { x0: -3.5, x1: 3.5, z0: -56, z1: -12, y: STREET_Y + 0.015, w: 0.35 },      // mid-to-far street toward church
      { x0: -11.2, x1: 11.2, z0: -14.5, z1: 2.5, y: STREET_Y + 0.015, w: 0.70 },  // central plaza cobbles
      { x0: 14.0, x1: 28.5, z0: -20.5, z1: -1.5, y: STREET_Y + 0.015, w: 0.30 },  // market square cobbles (stalls sheltered)
      { x0: -27.2, x1: -18.0, z0: -16.2, z1: -9.8, y: STREET_Y + 0.015, w: 0.25 },// pond surface ripples
    ],
    sky: { day: ['#6fa8e8', '#fff0d8'], dusk: ['#3a58b8', '#ffa05c'], night: ['#0a1148', '#27305e'] },
    lightMul: { hemi: 0.5, sun: 0.8, env: 0.3, ground: '#8f9cc4' },
    props: { happenings, fire, home, clock, setpieces, folk, shed, projects, trample, trampleSaver, arcs: ARCSTATE, bowlStack, stepLamp, wildlife, sky, parcels, sleds, meltRateFor, choirAt: townLife.choirAt, houseDoors: doorAt, occupied: () => Array.from(occ) }, events: [], groundY() { return STREET_Y; }, cloudColor: '#f4f7fb', outfits,
    onEnterHome: undefined, onExitHome: undefined,
    view: { pos: PLATE_CAM.pos, target: PLATE_CAM.target, frameW: PLATE_CAM.frameW, frameH: PLATE_CAM.frameH, cover: true },
    cast, stageZone: { x0: -22, x1: 22, z0: -26, z1: 12 }, sleepCap: 6, charScale: 0.92, toneMapping: 'none',
    fxVolume: { x0: -38, x1: 38, z0: -84, z1: 12, top: 26, density: 3.6, flake: 1.42, flakeFar: 0.62, flakeNear: 0.55, nearSoft: 1.0, flakeOpacity: 0.84, rainW: 1.8, rainL: 1.35 }, noClouds: true, wallBg: '#0a1148', plateOvercast: true,
    outlineMul: 0.9, outlineColor: '#1a2040', blobMul: 1.9,       // a fine dark line: the plate behind is rich enough that a pale rim only reads as a sticker edge
    sunPos: () => [-26, 38, 14], sunTarget: [0, 0, -22], shadowExtent: 42, fogRange: { n0: 400, f0: 900, n1: 400, f1: 900 },
    postCfg: { sat: 1.0, contrast: 1.04, bloom: 0.42, threshold: 1.05, maxBlur: 2.0, falloff: 0.28, focusPad: 0.03 },
    update,
    onBlow(s) { fire.blow(s); const sp = setpieces.state; if (s > 1.7 && sp.standing && !sp.anim && Math.random() < 0.5) setpieces.poke.collapse(); },   // a strong real gust may take the old shed early
    onQuake() {},
  };
}
