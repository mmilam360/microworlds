// World = renderer + fixed shift-lens camera + lighting + time-of-day + weather + Victorian theme + cast.
// It owns no sensors: main.js feeds it events (quake/gust/wave/lights/viewer) so the same world
// runs from a webcam, from a paired iPhone sensor companion, or from real device sensors.
import { MiniaturePost } from './post.js';
import { Stage } from './stage.js';
import { detectPerfProfile, FrameBudget, renderPixelRatio } from './perf.js';
import * as THREE from 'three';
import { makeTownGrowth } from './growth.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildVictorian } from './victorian.js';
import { buildGrid, planRoute, clampToWalkable } from './nav.js';
import { WeatherFX } from './weather.js';
import { RainStorm } from './rainstate.js';
import { LightningStorm, LightningBoltFX } from './lightning.js';
import { Character, CAST } from './characters.js';
import { Brain } from './brain.js';
import { KayKitCharacter, rigReady as kaykitReady } from './kaykitrig.js';
import { Director } from './director.js';
import { fallbackSun, daylightFactor, isColdForBreath } from './live.js';
import { clamp, lerp, damp, rnd, pick, smoothstep, blobTexture } from './shapes.js';

const DEG = Math.PI / 180;
const C = (h) => new THREE.Color(h);

// Pre-allocated lighting keyframes (zero per-frame THREE.Color allocations)
const LIGHT_SRC = {
  night: { hemiSky: C('#3a4a92'), hemiGround: C('#141a38'), hemiI: 0.36, sun: C('#7e96ff'), sunI: 0.8, fillI: 0.04, env: 0.05, exposure: 1.0 },
  dusk:  { hemiSky: C('#ffd2b0'), hemiGround: C('#6a5a7e'), hemiI: 0.9,  sun: C('#ff9d5c'), sunI: 1.7, fillI: 0.25, env: 0.18, exposure: 1.05 },
  day:   { hemiSky: C('#ffffff'), hemiGround: C('#cdd7e4'), hemiI: 1.35, sun: C('#fff1d6'), sunI: 2.2, fillI: 0.6,  env: 0.3,  exposure: 1.05 },
};
const _mixOut = { hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), sun: new THREE.Color(), hemiI: 1, sunI: 1, fillI: 0.3, env: 0.2, exposure: 1 };
const _stormTopBase = C('#6f7a89'), _stormBotBase = C('#a9b2bd');
const _tmpColA = new THREE.Color(), _tmpColB = new THREE.Color(), _tmpColC = new THREE.Color();

function mixLight(d) {
  const a = d >= 0.5 ? LIGHT_SRC.dusk : LIGHT_SRC.night;
  const b = d >= 0.5 ? LIGHT_SRC.day : LIGHT_SRC.dusk;
  const t = d >= 0.5 ? (d - 0.5) * 2 : d * 2;
  _mixOut.hemiSky.copy(a.hemiSky).lerp(b.hemiSky, t);
  _mixOut.hemiGround.copy(a.hemiGround).lerp(b.hemiGround, t);
  _mixOut.sun.copy(a.sun).lerp(b.sun, t);
  _mixOut.hemiI = lerp(a.hemiI, b.hemiI, t);
  _mixOut.sunI = lerp(a.sunI, b.sunI, t);
  _mixOut.fillI = lerp(a.fillI, b.fillI, t);
  _mixOut.env = lerp(a.env, b.env, t);
  _mixOut.exposure = lerp(a.exposure, b.exposure, t);
  return _mixOut;
}

function setFlatShadowMatrix(arr, idx, x, y, z, s) {
  const b = idx * 16;
  arr[b] = s; arr[b + 1] = 0; arr[b + 2] = 0;  arr[b + 3] = 0;
  arr[b + 4] = 0; arr[b + 5] = 0; arr[b + 6] = -s; arr[b + 7] = 0;
  arr[b + 8] = 0; arr[b + 9] = 1; arr[b + 10] = 0; arr[b + 11] = 0;
  arr[b + 12] = x; arr[b + 13] = y; arr[b + 14] = z; arr[b + 15] = 1;
}

const BOOT_GRACE = 45;   // seconds of world time after opening during which a change of hour is taken at once, not walked into

export class World {
  constructor(container, opts = {}) {
    this.container = container;
    this.perf = opts.perf || detectPerfProfile();
    this.frameBudget = new FrameBudget();

    // Post can step down to direct rendering. Keep edge AA on the default surface then, too.
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: this.perf.mode !== 'tvlite', alpha: true, powerPreference: 'high-performance' });
    r.setPixelRatio(renderPixelRatio(this.perf, container.clientWidth || 800, container.clientHeight || 600, window.devicePixelRatio));
    // Victorian's town shadows are path-traced in the plate + grounded by instanced blobShadows;
    // on Fire TV / Mali GPUs, skipping the extra shadow-map render pass cuts an entire GPU pass + ~30 shadow calls.
    r.shadowMap.enabled = !this.perf.isTV; r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = this.perf.shadowEvery <= 1;
    r.shadowMap.needsUpdate = true;
    this._shadowFrame = 0;
    this._shadowEvery = this.perf.shadowEvery;
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(r.domElement);
    r.domElement.style.display = 'block';

    this.post = new MiniaturePost(r, {
      maxDim: this.perf.postMaxDim,
      maxSamples: this.perf.postMsaa,
      highTaps: this.perf.postTaps,
      bloomPasses: this.perf.postBloomPasses,
      onLevelChange: (lvl) => {
        if (this.perf.isTV) {
          this._shadowEvery = lvl >= 2 ? 2 : lvl === 1 ? 3 : 4;
          this.renderer.shadowMap.autoUpdate = false;
        }
      },
    });
    if (opts.post != null) this.post.setLevel(+opts.post, true);
    this._lastRender = performance.now();
    this.stage = new Stage(this, { on: opts.stage !== '0' && opts.stage !== 0 });

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog('#dfe9f4', 400, 800);
    const pm = new THREE.PMREMGenerator(r);
    const roomEnv = new RoomEnvironment();
    this.scene.environment = pm.fromScene(roomEnv, 0.04).texture;
    this.scene.environmentIntensity = 0.3;
    roomEnv.dispose();
    pm.dispose();

    this.persp = new THREE.PerspectiveCamera(30, 4 / 3, 0.5, 220);
    this.camera = this.persp;
    this.camYaw = 0;

    this.hemi = new THREE.HemisphereLight('#ffffff', '#cccccc', 1);
    this.sun = new THREE.DirectionalLight('#ffffff', 2);
    this.sun.castShadow = !this.perf.isTV; this.sun.shadow.mapSize.set(this.perf.shadowSize, this.perf.shadowSize);
    Object.assign(this.sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 90 });
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03; this.sun.shadow.radius = this.perf.isTV ? 2 : 4;
    this.fill = new THREE.DirectionalLight('#cfe0ff', 0.4); this.fill.position.set(14, 8, 18);
    this.flashLight = new THREE.AmbientLight('#dfe8ff', 0);
    this.roomLamp = new THREE.DirectionalLight('#fff0d4', 0); this.roomLamp.position.set(0, 30, 70);
    this.scene.add(this.hemi, this.sun, this.sun.target, this.fill, this.flashLight, this.roomLamp, this.roomLamp.target);

    this.diorama = new THREE.Group(); this.scene.add(this.diorama);
    this.charGroup = new THREE.Group(); this.diorama.add(this.charGroup);
    // Visiting strangers (src/guests.js) are bodies too, but not part of the 18-villager cast: they live in their own group and list.
    // THREE UUID creation advances the simulation RNG. Do not perturb town initialization for unused visitors.
    Object.defineProperty(this, 'guestGroup', { get: () => {
      if (!this._guestGroup) { this._guestGroup = new THREE.Group(); this.diorama.add(this._guestGroup); }
      return this._guestGroup;
    } });
    this.extraBodies = [];
    this.keepouts = [];                   // standing scenario props people walk round ({x,z,r,crew}): registered and kept in step by src/happenings.js
    // Single InstancedMesh for all KayKit villagers' ground contact shadows (18 draws -> 1 draw; lives in diorama, not charGroup, to preserve charGroup child count checks)
    this._charShadowMat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, opacity: 0.35, depthWrite: false });
    this._charShadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.52, 0.52), this._charShadowMat, 32);
    this._charShadows.frustumCulled = false; this._charShadows.renderOrder = 1; this._charShadows.visible = false; this._charShadows.count = 0;
    this.diorama.add(this._charShadows);

    this.fx = new WeatherFX(this.diorama);
    this.fx.setQualityScale(this.perf.particleScale);
    this.rainStorm = new RainStorm({ seed: opts.rainSeed ?? null });
    this.lightning = new LightningStorm({ seed: opts.rainSeed ?? null });
    this.boltFx = new LightningBoltFX(this.diorama);
    if (opts.rainSeed != null) this.fx.setSeed(opts.rainSeed);

    this.characters = []; this._bodies = this.characters; this.obstacles = []; this.theme = null; this.sky = null; this.cloudDay = '#fffdf8'; this.projectiles = [];
    this._navVersion = 0;
    this.time = { mode: 'auto', roomDark: false, sun: null };
    this.daylight = 1;
    this.weather = { precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.2, wind: 0.15 };
    this.weatherTarget = { ...this.weather };
    this.gustVal = 0; this.gustDir = 1; this.gustDirT = 0; this.baseDir = 1; this.baseDirT = rnd(40, 120); this.breeze = 0; this.q = null; this.flash = 0; this.nextFlash = rnd(4, 9);
    this.t = 0; this._viewerT = 6; this._viewerWas = false; this._kidShown = false;
    this.env = {
      t: 0, night: 0, overcast: 0, wind: 0, quake: 0, precipKind: 'none', precipI: 0, thunder: false, clouds: 0.2, fog: 0, flash: 0, cloudColor: '#fff',
      wetness: 0, puddles: 0, rainHaze: 0, rainState: null, lightning: null,
      viewer: { present: false, people: 0, audience: 'unknown', x: 0.5, y: 0.5 }, windDir: 1, lively: 0, audio: 0,
    };
    this._skyTop = new THREE.Color(); this._skyBot = new THREE.Color();
    this._skyPal = null; this._lmGround = null;
    this._fxEnv = null;
    this.director = new Director(this, { storage: (() => { try { return window.localStorage; } catch { return null; } })() });
    this.director.onDayRoll = (info) => this._onDayRoll(info);
    this.onEvent = null; this.onTaskAbort = null; this._skyCss = '';
    this.resetTelemetry();

    this._resize = () => this.resize();
    new ResizeObserver(this._resize).observe(container);
    this.resize();
  }

  emit(type, data = {}) { this.onEvent?.({ type, ...data }); }

  resetTelemetry() {
    this._telemetry = { starts: {}, startsByAnchor: {}, abortsByTask: {}, abortsByAnchor: {}, abortsByReason: {}, abortEvents: [] };
  }
  noteTaskStart(task, anchor = 'none') {
    const m = this._telemetry, id = task?.id; if (!m || !id) return;
    m.starts[id] = (m.starts[id] || 0) + 1;
    m.startsByAnchor[anchor] = (m.startsByAnchor[anchor] || 0) + 1;
  }
  noteTaskAbort(info) {
    const m = this._telemetry; if (!m || !info?.task) return;
    m.abortsByTask[info.task] = (m.abortsByTask[info.task] || 0) + 1;
    m.abortsByAnchor[info.anchor] = (m.abortsByAnchor[info.anchor] || 0) + 1;
    m.abortsByReason[info.reason] = (m.abortsByReason[info.reason] || 0) + 1;
    if (m.abortEvents.length < 2000) m.abortEvents.push(info);
    this.onTaskAbort?.(info);
  }
  getTelemetry() {
    const m = this._telemetry || { starts: {}, startsByAnchor: {}, abortsByTask: {}, abortsByAnchor: {}, abortsByReason: {}, abortEvents: [] };
    const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    return {
      starts: { ...m.starts }, startsByAnchor: { ...m.startsByAnchor },
      abortsByTask: { ...m.abortsByTask }, abortsByAnchor: { ...m.abortsByAnchor },
      abortsByReason: { ...m.abortsByReason },
      totalStarts: sum(m.starts), totalAborts: sum(m.abortsByTask),
      abortEvents: m.abortEvents.slice(),
    };
  }

  _onDayRoll(info) {
    if (this.theme?.outfits) {
      for (const ch of this.characters) {
        const base = this.theme.outfits[ch.name];
        if (base) ch.applyOutfit?.(this.director.dayOutfit(ch.name, base));
      }
    }
    this.theme?.onDayRoll?.(info);
    this.director.save?.();
    this.emit('dayRoll', info);
  }

  flushSave() {
    this.theme?.flushSave?.();
    this.director?.save?.();
  }

  /** Everybody who takes up room in the street: the cast plus any visiting guests. Same array as `characters` when nobody is visiting. */
  get bodies() { return this._bodies; }
  _rebuildBodies() { this._bodies = this.extraBodies.length ? this.characters.concat(this.extraBodies) : this.characters; }
  addBody(b) { if (!this.extraBodies.includes(b)) { this.extraBodies.push(b); this._rebuildBodies(); } }
  removeBody(b) { const i = this.extraBodies.indexOf(b); if (i >= 0) { this.extraBodies.splice(i, 1); this._rebuildBodies(); } }

  // ---------------------------------------------------------------- theme / cast
  setTheme() {
    const resolvedId = 'victorian';
    this.onResizeTheme = null;
    if (this.theme) { this.diorama.remove(this.theme.group); }
    for (const c of this.characters) this.charGroup.remove(c.root);
    this._guestGroup?.clear(); this.extraBodies.length = 0;
    this.characters = []; this._bodies = this.characters; this.obstacles = [];
    this._later = [];
    this.theme = buildVictorian(this);
    this.diorama.add(this.theme.group);
    this.diorama.remove(this.charGroup); this.diorama.add(this.charGroup);
    if (this._guestGroup) this.diorama.add(this._guestGroup);
    this.diorama.remove(this._charShadows); this.diorama.add(this._charShadows);
    this.obstacles = this.theme.obstacles;
    this.theme.props.growth = makeTownGrowth(this, this.theme);
    this.themeId = resolvedId;
    this.sky = { ...this.theme.sky };
    this._skyPal = {
      day: [C(this.sky.day[0]), C(this.sky.day[1])],
      dusk: [C(this.sky.dusk[0]), C(this.sky.dusk[1])],
      night: [C(this.sky.night[0]), C(this.sky.night[1])],
    };
    this._lmGround = this.theme.lightMul?.ground ? C(this.theme.lightMul.ground) : null;
    this.cloudDay = this.theme.cloudColor;
    this.camera = this.persp;
    this.renderer.toneMapping = this.theme.toneMapping === 'neutral' ? THREE.NeutralToneMapping : this.theme.toneMapping === 'none' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    if (this.post) { this.post.cfg = { ...this.post.baseCfg, ...(this.theme.postCfg || {}) }; this.post.dirty = true; }
    const se = this.theme.shadowExtent || 11;
    Object.assign(this.sun.shadow.camera, { left: -se, right: se, top: se, bottom: -se });
    this.sun.shadow.camera.updateProjectionMatrix();
    const st = this.theme.sunTarget || [0, 0, 0]; this.sun.target.position.set(st[0], st[1], st[2]);
    this.fx.setVolume(this.theme.fxVolume); this.fx.cloudsOn = !this.theme.noClouds;
    this.skyTop = null; this.skyBot = null; this._skyCss = '';
    this.container.style.background = this.theme.wallBg || '';
    this.resize();
    const owl = pick(CAST.filter((c) => !c.kid)).name;
    for (const spec of (this.theme.cast || CAST)) {
      const outfit = this.director.dayOutfit(spec.name, this.theme.outfits[spec.name]);
      const ch = (this.rigMode === 'kaykit' && kaykitReady(spec.name))
        ? new KayKitCharacter(spec, outfit)
        : new Character(spec, outfit);
      ch.nightOwl = spec.name === owl;
      if (this.theme.charScale) ch.baseScale *= this.theme.charScale;
      const p = this.randomPoint(true) || { x: 0, z: 0 };
      ch.root.position.set(p.x, 0, p.z); ch.root.rotation.y = rnd(-3, 3);
      new Brain(ch, this); this.characters.push(ch); this.charGroup.add(ch.root);
    }
    this.theme.onDirector?.(this.director);
    this.emit('theme', { id: resolvedId });
  }

  // ---------------------------------------------------------------- world queries used by Brain
  groundY(x, z) { return this.theme.groundY(x, z); }
  invalidateNav() { this._navVersion = (this._navVersion || 0) + 1; this._nav = null; }
  resolve(p, rad = 0.16, to = null, solidSoft = false, opts = null) {
    if (!opts?.skipBounds) clampToWalkable(p, rad, this.theme.movementBounds ?? this.theme.bounds, this.theme.walkways);
    const ignoreRect = opts?.ignoreRect || ((p.z < -88 && p.x > -3.9 && p.x < 0.5) ? 'church' : null);
    const skipSoft = !!opts?.skipSoft;
    for (const o of this.obstacles) {
      if (ignoreRect && o.type === 'rect' && o.name === ignoreRect) continue;
      if (o.soft && !solidSoft && (skipSoft || (to && Math.hypot(to.x - o.x, to.z - o.z) < o.r + 0.8) || (!to && Math.hypot(p.x - o.x, p.z - o.z) < o.r))) continue;
      if (o.type === 'circle') {
        let dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz); const m = o.r + rad;
        if (d < m) { if (d < 1e-4) { dx = 1; dz = 0; d = 1; } p.x = o.x + (dx / d) * m; p.z = o.z + (dz / d) * m; }
      } else if (p.x > o.x0 - rad && p.x < o.x1 + rad && p.z > o.z0 - rad && p.z < o.z1 + rad) {
        const l = p.x - (o.x0 - rad), r2 = (o.x1 + rad) - p.x, u = p.z - (o.z0 - rad), dn = (o.z1 + rad) - p.z, m = Math.min(l, r2, u, dn);
        if (m === l) p.x = o.x0 - rad; else if (m === r2) p.x = o.x1 + rad; else if (m === u) p.z = o.z0 - rad; else p.z = o.z1 + rad;
      }
    }
    return p;
  }

  door(ch, houseOrDoor = null) {
    const w = this;
    const spec = w.theme?.doorFor ? w.theme.doorFor(houseOrDoor) : null;
    const enter = (opts = {}) => {
      if (!ch?.brain || !spec) return { value: false, tick: () => true };
      const b = ch.brain;
      let done = false, started = false, t = 0;
      const dist0 = Math.hypot(ch.root.position.x - spec.porch.x, ch.root.position.z - spec.porch.z);
      const timeout = opts.timeout ?? Math.max(45, (dist0 / Math.max(0.5, ch.pace?.() || 1.2)) * 2.2 + 24);
      const start = () => {
        started = true;
        b.timer = opts.dur ?? 1e9;
        b.beginDoorEnter(spec, { sleep: !!opts.sleep, onDone: () => { done = true; opts.onDone?.(); } });
      };
      const waiter = {
        value: false,
        spec,
        tick(dt) {
          if (done) { waiter.value = true; return true; }
          if (!started) { start(); return false; }
          t += dt;
          if (ch.hidden && b.state === 'hidden') { done = true; waiter.value = true; return true; }
          if (t > timeout || (b.state !== 'doorEnter' && b.state !== 'hidden')) {
            waiter.value = ch.hidden;
            return true;
          }
          return false;
        },
      };
      waiter.tick(0);
      return waiter;
    };
    const exit = (opts = {}) => {
      if (!ch?.brain || !spec) return { value: false, tick: () => true };
      const b = ch.brain;
      let done = false, started = false, t = 0;
      const timeout = opts.timeout ?? 25;
      const start = () => {
        started = true;
        if (!ch.hidden && b.state !== 'doorExit') { done = true; return; }
        b.exitHome({
          door: spec,
          afterReact: opts.afterReact,
          afterTask: opts.afterTask,
          onDone: () => { done = true; opts.onDone?.(); },
        });
      };
      const waiter = {
        value: false,
        spec,
        tick(dt) {
          if (done) { waiter.value = true; return true; }
          if (!started) { start(); if (done) { waiter.value = true; return true; } return false; }
          t += dt;
          if (!ch.hidden && b.state !== 'doorExit') { done = true; waiter.value = true; return true; }
          if (t > timeout) { waiter.value = !ch.hidden; return true; }
          return false;
        },
      };
      waiter.tick(0);
      return waiter;
    };
    return {
      spec,
      porch: spec?.porch || null,
      threshold: spec?.threshold || null,
      interior: spec?.interior || null,
      yaw: spec?.yaw ?? 0,
      enter,
      exit,
    };
  }
  free(p) { const q = { x: p.x, z: p.z }; this.resolve(q, 0.2, null, true); return Math.hypot(q.x - p.x, q.z - p.z) < 0.02; }
  route(from, wps) {
    const th = this.theme; if (!th.pathfind) return wps;
    const sig = th.obstacles.length + ':' + (this._navVersion || 0);
    if (!this._nav || this._nav.sig !== sig || this._nav.theme !== th) { this._nav = { sig, theme: th, grid: buildGrid(th.movementBounds ?? th.bounds, th.obstacles) }; }
    try { return planRoute(this._nav.grid, from, wps, th.trampleAt ? { trample: th.trampleAt } : undefined); } catch (e) { console.warn('[nav]', e.message); return wps; }
  }
  randomPoint(front = false) {
    const b = this.theme.bounds;
    const deep = !front && b.deepZ != null && Math.random() < 0.14;
    const z0 = deep ? b.minZ + 0.4 : (b.deepZ ?? b.minZ) + 0.4, z1 = deep ? b.deepZ - 0.2 : b.maxZ - 0.4;
    for (let i = 0; i < 14; i++) { const p = { x: rnd(b.minX + 0.4, b.maxX - 0.4), z: rnd(z0, z1) }; if (this.free(p)) return p; }
    return null;
  }
  hasFree(name) { const s = this.theme.spots[name]; return !!s && s.some((x) => x.shared || !x.by); }
  spotClearDist(s, ch) {
    let best = 1e9;
    for (const o of this.characters) {
      if (o === ch || o.hidden || o.dragged) continue;
      const d = Math.hypot(o.root.position.x - s.x, o.root.position.z - s.z);
      if (d < best) best = d;
    }
    return best;
  }
  spotClear(s, ch) { return this.spotClearDist(s, ch) >= 1.0; }
  claim(name, ch) {
    const s = (this.theme.spots[name] || []).filter((x) => x.shared || !x.by);
    if (!s.length) return null;
    if (s[0].shared) return pick(s);
    const clear = s.filter((x) => this.spotClear(x, ch));
    let pool = clear;
    if (!pool.length) {
      const soft = s.filter((x) => this.spotClearDist(x, ch) >= 0.7);
      pool = soft.length ? soft : [s.slice().sort((a, b) => this.spotClearDist(b, ch) - this.spotClearDist(a, ch))[0]];
    }
    const staged = this.stage?.preferSlots?.(pool, ch);
    if (staged?.length) pool = staged;
    else if (pool.length > 3 && ch?.root?.position) {
      const px = ch.root.position.x, pz = ch.root.position.z;
      pool = pool.slice().sort((a, b) => Math.hypot(a.x - px, a.z - pz) - Math.hypot(b.x - px, b.z - pz)).slice(0, Math.min(4, pool.length));
    }
    const slot = pick(pool); if (!slot.shared) slot.by = ch; return slot;
  }
  release(ch) { for (const k in this.theme.spots) for (const s of this.theme.spots[k]) if (s.by === ch) s.by = null; }

  launch(mesh, from, to, dur, { arc = 0.8, ease = 'linear', onLand } = {}) {
    const v3 = (v) => (v?.isVector3 ? v.clone() : new THREE.Vector3(v?.x ?? 0, v?.y ?? 0, v?.z ?? 0));
    const A = v3(from), B = v3(to);
    mesh.position.copy(A); this.charGroup.add(mesh);
    this.projectiles.push({ mesh, from: A, to: B, dur, t: 0, arc, ease, onLand });
  }
  _projectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i]; p.t += dt; const u = Math.min(1, p.t / p.dur);
      const e = p.ease === 'fall' ? u * u : u;
      p.mesh.position.set(lerp(p.from.x, p.to.x, e), lerp(p.from.y, p.to.y, e) + Math.sin(u * Math.PI) * p.arc, lerp(p.from.z, p.to.z, e));
      p.mesh.rotation.x += dt * 6; p.mesh.rotation.z += dt * 4;
      if (u >= 1) { this.projectiles.splice(i, 1); this.charGroup.remove(p.mesh); p.onLand?.(p.mesh); }
    }
  }

  // ---------------------------------------------------------------- external controls (physical room -> living world)
  setViewer(v) {
    const was = this.env.viewer.present;
    Object.assign(this.env.viewer, v);
    if (!was && v.present) this.viewerArrived(); else if (was && !v.present) this.viewerLeft();
  }
  /** Someone walked up to the frame: kids-first porch greeting from indoors, plus 2-3 free foreground villagers
   *  noticing and greeting warmly with natural staggered timing (never interrupting errands/happenings). */
  viewerArrived({ force = false } = {}) {
    if (!force && this.t < BOOT_GRACE) return;
    if (!force && this._greetT && this.t - this._greetT < 25) return;
    this._greetT = this.t;
    const porch = this.theme.spots.home?.[0]; if (!porch) return;
    const greetTask = this.theme.tasks.find?.((t) => t.id === 'greetViewer') || this.theme.tasks[0];
    const inside = this.characters.filter((c) => c.hidden && c.brain.hiddenKind === 'home');
    const kids = inside.filter((c) => c.kid), grown = inside.filter((c) => !c.kid);
    const picks = [...kids, ...grown].slice(0, 3);
    picks.forEach((c, k) => this.later(0.4 + k * 1.1, () => {
      if (c.hidden && c.brain.hiddenKind === 'home') c.brain.exitHome({ afterTask: greetTask });
    }));
    // Outdoor villagers in the front square notice the viewer naturally (kids first, varied glances & waves)
    const frontFree = this.characters
      .filter((c) => !c.hidden && !c.dragged && c.brain.state !== 'doorEnter' && c.brain.state !== 'doorExit' && c.brain.state !== 'react' && !c.brain.frozen && !c.brain.scripted && c.z > -22)
      .sort((a, b) => (b.kid ? 1 : 0) - (a.kid ? 1 : 0) || b.z - a.z);
    const wantGreet = Math.max(0, 3 - picks.length);
    let greeted = 0;
    for (const c of frontFree) {
      if (greeted < wantGreet && !c.brain.task?.errand && !c.brain.task?.noAbort) {
        const delay = 0.25 + greeted * 0.55 + ((c.t * 2.13) % 0.35);
        const doWave = greeted < 2 || c.kid;
        this.later(delay, () => {
          if (!c.hidden && c.brain.state !== 'doorEnter' && c.brain.state !== 'doorExit' && !c.brain.frozen) {
            c.brain.reactTo(doWave ? 'wave' : 'notice', { toward: 'camera', wave: doWave, kidAudience: this.env.viewer.audience === 'kid' });
          }
        });
        greeted++;
      } else if (Math.random() < 0.35) {
        const delay = 0.4 + ((c.t * 3.71) % 0.9);
        this.later(delay, () => {
          if (!c.hidden && c.brain.state !== 'doorEnter' && c.brain.state !== 'doorExit') c.brain.reactTo('notice', { toward: 'camera', wave: false });
        });
      }
    }
    this.emit('viewerArrived', { porchCount: picks.length, outdoorCount: greeted });
  }
  viewerLeft() { /* they drift back to their day on their own */ }
  setRoomDark(dark) { if (dark !== this.time.roomDark) this._switchT = 2.5; this.time.roomDark = dark; if (this.t < BOOT_GRACE) this.settleHour(); this.emit('lights', { on: !dark }); }

  lightStep(dir, mag = 0.6) {
    const night = this.env.night > 0.5;
    if (dir > 0) { this.glare = Math.max(this.glare || 0, 0.55 + 0.45 * mag); this.glareHold = 0.5; }
    else this.dim = Math.max(this.dim || 0, 0.5 + 0.5 * mag);
    const awake = this.characters.filter((c) => !c.hidden && !c.dragged);
    const p = dir > 0 ? clamp(0.55 + mag * 0.4 + (night ? 0.1 : 0), 0, 0.95) : clamp(0.45 + mag * 0.35, 0, 0.85);
    for (const c of awake) if (Math.random() < p) this.later(0.02 + Math.random() * (dir > 0 ? 0.22 : 0.4), () => c.brain.reactTo(dir > 0 ? 'glare' : 'dimmed', { level: mag }));
    if (dir > 0 && night) {
      const inside = this.characters.filter((c) => c.hidden && c.brain.hiddenKind === 'home');
      const who = inside.find((c) => c.kid) || inside[0];
      if (who && Math.random() < 0.55) this.later(0.6 + Math.random() * 0.8, () => { if (who.hidden) who.brain.exitHome({ afterReact: ['glare', { level: mag }] }); });
    }
    this.emit('lightStep', { dir, mag });
  }
  setTimeMode(mode) { this.time.mode = mode; if (this.t < BOOT_GRACE) this.settleHour(); }
  setLiveSun(sun) { this.time.sun = sun; if (this.t < BOOT_GRACE) this.settleHour(); }

  settleHour() {
    this._switchT = 0; this.daylight = this._targetDaylight(); this.env.night = 1 - this.daylight;
    const inBed = (c) => c.hidden && c.brain.hiddenKind === 'home' && c.brain.task?.sleep;
    if (this.env.night > 0.65) {
      const cap = this.theme.sleepCap ?? 6, pool = this.characters.filter((c) => !c.nightOwl && !c.dragged && !c.brain.cmd);
      for (let i = pool.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [pool[i], pool[j]] = [pool[j], pool[i]]; }
      let n = this.characters.filter(inBed).length;
      for (const c of pool) { if (n >= cap) break; if (!inBed(c) && c.brain.tuckIn()) n++; }
      for (const c of this.characters) if (!c.hidden && c.brain.task?.sleep) c.brain.endTask('sleepCap');
    } else if (this.env.night < 0.4) this.characters.filter(inBed).forEach((c, k) => this.later(k * 1.5 + Math.random() * 0.6, () => { if (inBed(c)) c.brain.exitHome(); }));
  }
  setWeather(target) { Object.assign(this.weatherTarget, target); }
  setRainRegime(name, opts) { this.rainStorm?.setRegime(name, opts); }
  setWetness(v) { this.rainStorm?.setWetness(v); }
  setRainSeed(seed) {
    this.rainStorm?.setSeed(seed);
    this.lightning?.setSeed(seed);
    this.fx?.setSeed(seed);
  }
  triggerLightning(kind = 'mid', opts = {}) {
    const strike = this.lightning?.trigger(kind, opts);
    if (strike) this._onLightningStrike(strike);
    return strike;
  }
  _onLightningStrike(strike) {
    this.boltFx?.buildForStrike(strike);
    this.emit('lightning', {
      id: strike.id, kind: strike.kind, distM: strike.distM, delay: strike.delay,
      x: +strike.x.toFixed(1), z: +strike.z.toFixed(1), hasBolt: strike.hasBolt,
    });
    const intensity = strike.kind === 'near' ? 0.92 : strike.kind === 'mid' ? 0.60 : 0.32;
    this.later(strike.delay, () => {
      this.emit('thunder', {
        id: strike.id, kind: strike.kind, distM: strike.distM, delay: strike.delay,
        x: +strike.x.toFixed(1), intensity,
      });
      const prob = strike.kind === 'near' ? 0.62 : strike.kind === 'mid' ? 0.38 : 0.16;
      const startleRatio = strike.kind === 'near' ? 0.58 : strike.kind === 'mid' ? 0.36 : 0.10;
      const spread = strike.kind === 'near' ? 0.45 : strike.kind === 'mid' ? 0.65 : 0.85;
      const lookPt = { x: strike.x, z: strike.z };
      for (const c of this.characters) {
        if (c.hidden || c.dragged || c.brain?.frozen) continue;
        if (Math.random() > prob) continue;
        const kind = Math.random() < startleRatio ? 'startle' : 'notice';
        this.later(0.03 + Math.random() * spread, () => {
          if (!c.hidden && !c.dragged && !c.brain?.frozen) c.brain.reactTo(kind, { toward: lookPt });
        });
      }
    });
  }

  /** A real shake of the miniature world itself (camera stays 100% locked!). Only a heavy thump from the room causes this. */
  quake(strength = 1) {
    this.q = { t: 0, dur: 1.8 + strength * 1.6, amp: strength };
    for (const c of this.characters) { if (strength > 0.65 || Math.random() < 0.5) c.brain.reactTo(strength > 0.65 ? 'quake' : (Math.random() < 0.5 ? 'startle' : 'notice')); }
    this.theme.onQuake?.(strength);
    this.theme?.props?.wildlife?.scatter?.();
    if (strength >= 0.55) this.theme?.props?.wildlife?.spookCat?.();
    for (let i = 0; i < 8 + Math.round(strength * 8); i++) {
      const b = this.theme.bounds, x = rnd(b.minX, b.maxX), z = rnd(b.minZ, b.maxZ);
      this.fx.puff(x, 0.15, z, { color: '#f4f8fc', size: 0.26, grow: 2.2, life: 1.8, vy: 0.45, vx: (Math.random() - 0.5) * 0.5, vz: (Math.random() - 0.5) * 0.5, opacity: 0.5 });
    }
    this.emit('quake', { strength });
  }
  /** A directional push of air sweeping across the street from upwind to downwind. `dir` is +1 (right) or -1 (left). */
  gust(i = 1, dir = 0) {
    const d = dir || (Math.random() < 0.5 ? -1 : 1);
    this.gustVal = Math.max(this.gustVal, i); this.gustDir = d; this.gustDirT = 3.2 + i * 1.6;
    this.theme.onBlow?.(i, d);
    const p = clamp(0.3 + i * 0.5, 0, 0.95);
    const b = this.theme.bounds, spanX = Math.max(1, b.maxX - b.minX);
    // Wave propagation: upwind villagers feel the gust first, downwind villagers ~0.5s later
    for (const c of this.characters) {
      if (!c.hidden && Math.random() < p) {
        const u = clamp((d > 0 ? c.x - b.minX : b.maxX - c.x) / spanX, 0, 1);
        const waveDelay = u * 0.48 + ((c.t * 3.17) % 0.14);
        this.later(waveDelay, () => { if (!c.hidden) c.brain.reactTo('gust', { dir: d, level: i }); });
      }
    }
    // Crisp directional spindrift ribbons sweeping across the street & square
    const x0 = d > 0 ? Math.max(b.minX - 0.5, -26) : Math.min(b.maxX + 0.5, 26);
    const count = Math.min(18, 10 + Math.round(i * 6));
    for (let k = 0; k < count; k++) {
      const low = k < Math.ceil(count * 0.55);
      this.fx.puff(
        x0 - d * rnd(0, 6),
        low ? rnd(0.14, 0.85) : rnd(1.0, 3.2),
        rnd(Math.max(b.minZ, -36), Math.min(b.maxZ, 12)),
        { color: '#ffffff', size: low ? rnd(0.11, 0.22) : rnd(0.08, 0.14), grow: low ? 1.1 : 0.45, life: rnd(1.8, 2.7), vx: d * (5.5 + i * 3.8), vy: low ? rnd(0.02, 0.22) : rnd(-0.1, 0.3), opacity: low ? 0.65 : 0.8 }
      );
    }
    if (i >= 1.15) this.theme?.props?.wildlife?.scatter?.();
    this.emit('gust', { level: i, dir: d });
  }
  /** Something loud and sudden in the room: villagers react naturally in varied ways, birds flutter up, loud bangs spook the cat. */
  noise(level = 0.6) {
    for (const c of this.characters) if (!c.hidden && Math.random() < 0.3 + level * 0.45) c.brain.reactTo(Math.random() < 0.6 ? 'startle' : 'notice', { toward: 'camera' });
    if (level >= 0.45) this.theme?.props?.wildlife?.scatter?.();
    if (level >= 0.72) this.theme?.props?.wildlife?.spookCat?.();
    this.emit('noise', { level });
  }
  notice(pos, { radius = 9, prob = 0.7, emote = null } = {}) {
    for (const c of this.characters) {
      if (c.hidden || c.dragged || ['react', 'hidden', 'doorEnter', 'doorExit'].includes(c.brain.state)) continue;
      if (Math.hypot(c.x - pos.x, c.z - pos.z) > radius || Math.random() > prob) continue;
      this.later(0.15 + Math.random() * 0.9, () => c.brain.reactTo('notice', { toward: pos, emote }));
    }
  }
  later(sec, fn) { (this._later ||= []).push({ t: sec, fn }); }
  setLively(v) { this.livelyTarget = clamp(v, 0, 1); }
  setAudioLevel(v) { this.env.audio = clamp(v, 0, 1); }
  setBreeze(v) { this.breeze = clamp(v, 0, 0.5); }
  waveAtViewer() { this.notice({ x: 0, z: 6 }, { prob: 0.6, radius: 99 }); }
  startle() { this.noise(0.7); }
  cheer() { for (const c of this.characters) if (!c.hidden && Math.random() < 0.8) c.brain.reactTo('cheer'); }

  // ---------------------------------------------------------------- frame
  resize() {
    const w = this.container.clientWidth || 800, h = this.container.clientHeight || 600;
    const ratio = renderPixelRatio(this.perf, w, h, window.devicePixelRatio);
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, true); this.post?.resize();
    const aspect = w / h;
    if (!this.theme?.view) return;
    const v = this.theme.view, D = v.pos[2] - v.target[2];
    const openA = v.frameW / v.frameH;
    const halfH = v.fit === 'width' ? v.frameW / 2 / Math.max(aspect, v.minAspect ?? 1.25)
      : v.cover ? (aspect >= openA ? v.frameW / 2 / aspect : v.frameH / 2) : Math.max(v.frameH / 2, v.frameW / 2 / aspect);
    this.camera.aspect = aspect; this.camera.fov = 2 * Math.atan(halfH / D) / DEG; this.camera.updateProjectionMatrix();
    this.onResizeTheme?.();
  }

  _targetDaylight() {
    const m = this.time.mode; let d;
    if (m === 'day') d = 1; else if (m === 'dusk') d = 0.5; else if (m === 'night') d = 0;
    else { const s = this.time.sun || fallbackSun(); d = daylightFactor(Date.now(), s.sunrise, s.sunset); }
    if (this.time.roomDark) d = Math.min(d, 0.04);
    return d;
  }

  _syncCharShadows() {
    const arr = this._charShadows.instanceMatrix.array;
    let count = 0;
    const op = Math.min(0.45, 0.35 * (this.theme?.blobMul ?? 1));
    if (op <= 0.01) {
      this._charShadows.count = 0;
      this._charShadows.visible = false;
      return;
    }
    this._charShadowMat.opacity = op;
    const list = this._bodies;
    for (let i = 0; i < list.length && count < 32; i++) {
      const c = list[i];
      if (!c.shadowBlob?.isInstancedProxy || c.hidden || !c.root.visible || !c.shadowBlob.visible) continue;
      const p = c.root.position;
      setFlatShadowMatrix(arr, count, p.x, p.y + 0.012 * c.baseScale, p.z, c.baseScale);
      count++;
    }
    this._charShadows.count = count;
    this._charShadows.visible = count > 0;
    if (count > 0) this._charShadows.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    dt = Math.min(dt, 0.05); this.t += dt;
    if (!this._settled) { this._settled = true; this.settleHour(); }
    const env = this.env; env.t = this.t;
    this._switchT = Math.max(0, (this._switchT || 0) - dt);
    this.daylight = damp(this.daylight, this._targetDaylight(), this._switchT > 0 ? 4.5 : 1.4, dt); env.night = 1 - this.daylight;
    if (this.glareHold > 0) this.glareHold -= dt; else this.glare = Math.max(0, (this.glare || 0) - dt * (0.18 + (this.glare || 0) * 0.3));
    this.dim = Math.max(0, (this.dim || 0) - dt * 0.6); env.glare = this.glare || 0; env.dim = this.dim;

    const w = this.weather, tg = this.weatherTarget;
    if (w.precip !== tg.precip) { w.intensity = damp(w.intensity, 0, 2.2, dt); if (w.intensity < 0.03) { w.precip = tg.precip; } }
    else w.intensity = damp(w.intensity, tg.intensity, 1.5, dt);
    w.fog = damp(w.fog, tg.fog, 1.4, dt); w.clouds = damp(w.clouds, tg.clouds, 1.6, dt); w.wind = damp(w.wind, tg.wind, 1.2, dt); w.thunder = tg.thunder;
    if (this._later?.length) { for (let i = this._later.length - 1; i >= 0; i--) { const j = this._later[i]; j.t -= dt; if (j.t <= 0) { this._later.splice(i, 1); j.fn(); } } }
    this.gustVal = Math.max(0, this.gustVal - dt * 0.38);
    this.stage.update(dt);

    this._breathT = (this._breathT ?? 0) - dt;
    if (this._breathT <= 0) {
      this._breathT = 0.3 + Math.random() * 0.4;
      const cold = isColdForBreath(this.tempC, this.theme);
      const c = cold ? this.characters[(Math.random() * this.characters.length) | 0] : null;
      if (c && !c.hidden && !c.hatFlying && c.j?.head && c.brain.state !== 'react') {
        const v = c.j.head.getWorldPosition(this._bp || (this._bp = new THREE.Vector3())), yaw = c.root.rotation.y;
        this.fx.puff(v.x + Math.sin(yaw) * 0.16, v.y - 0.02, v.z + Math.cos(yaw) * 0.16, { color: '#ffffff', size: 0.075, grow: 1.1, life: 1.1, vx: Math.sin(yaw) * 0.12, vz: Math.cos(yaw) * 0.12, vy: 0.2, opacity: 0.3, gravity: -0.05 });
        this.breaths = (this.breaths || 0) + 1;
      }
    }
    this.director.update(dt, { night: env.night, daylight: 1 - env.night, cold: this.tempC != null ? this.tempC < 3 : true, precip: env.precipKind, lively: env.lively, overcast: env.overcast });
    const pmap = this.theme.precipMap;
    env.precipKind = w.intensity < 0.03 ? 'none' : (pmap[w.precip] || w.precip); env.precipI = w.intensity;
    env.thunder = !!w.thunder && w.intensity > 0.25; env.clouds = w.clouds; env.fog = w.fog; env.cloudColor = this.cloudDay;
    this.baseDirT -= dt; if (this.baseDirT <= 0) { this.baseDir = Math.random() < 0.5 ? -1 : 1; this.baseDirT = rnd(50, 160); }
    this.gustDirT = Math.max(0, this.gustDirT - dt);
    env.windDir = damp(env.windDir, this.gustDirT > 0 ? this.gustDir : this.baseDir, 3, dt);
    env.wind = clamp(w.wind * 0.85 + this.gustVal * 1.1 + this.breeze, 0, 1.4);
    env.lively = damp(env.lively, this.livelyTarget ?? env.lively, 0.5, dt);

    const rainState = this.rainStorm.update(dt, {
      precipKind: env.precipKind, baseI: env.precipI, wind: env.wind, windDir: env.windDir,
      thunder: env.thunder, daylight: this.daylight, gustVal: this.gustVal,
    });
    env.rainState = rainState;
    env.wetness = rainState.wetness;
    env.puddles = rainState.puddles;
    env.rainHaze = rainState.haze;
    if (env.precipKind === 'rain' && rainState.windBoost > 0) {
      env.wind = clamp(env.wind + rainState.windBoost * 0.35, 0, 1.5);
    }

    const firedStrike = this.lightning.update(dt, { thunder: env.thunder, intensity: w.intensity });
    if (firedStrike) this._onLightningStrike(firedStrike);
    this.boltFx.sync(this.lightning);
    const lState = this.lightning.state;
    env.lightning = lState;
    this.flash = lState.groundFlash;
    env.flash = this.flash;

    if (this.post) {
      const q = (this.post.level >= 2 ? 1.0 : this.post.level === 1 ? 0.72 : 0.48) * this.perf.particleScale;
      this.fx.setQualityScale(q);
    }

    // earthquake (world shakes, camera window stays 100% locked!)
    if (this.q) {
      this.q.t += dt; const u = this.q.t / this.q.dur;
      if (u >= 1) { this.q = null; env.quake = 0; this.diorama.position.set(0, 0, 0); this.diorama.rotation.set(0, 0, 0); }
      else {
        const e = Math.pow(1 - u, 1.3) * this.q.amp, t = this.q.t; env.quake = e;
        this.diorama.position.set((Math.sin(t * 53) + Math.sin(t * 31) * 0.6) * 0.045 * e, Math.sin(t * 67) * 0.03 * e, (Math.sin(t * 47 + 1) + Math.sin(t * 29) * 0.5) * 0.045 * e);
        this.diorama.rotation.set(Math.sin(t * 41) * 0.004 * e, 0, Math.sin(t * 59) * 0.005 * e);
      }
    }

    const v = env.viewer;
    if (!v.present) this._viewerT = Math.max(this._viewerT, 6);
    else {
      this._viewerT -= dt;
      if (this._viewerT <= 0) {
        const pool = this.characters.filter((c) => !c.hidden && !c.dragged && c.brain.state !== 'react' && c.brain.state !== 'hidden');
        if (pool.length) pick(pool).brain.reactTo('notice', { toward: 'camera', wave: Math.random() < (v.audience === 'kid' ? 0.6 : 0.25), emote: v.audience === 'kid' ? 'star' : (Math.random() < 0.5 ? 'heart' : '?') });
        this._viewerT = rnd(25, 110) * (v.audience === 'kid' ? 0.6 : 1);
      }
    }

    this.theme.update(dt, env);
    this.theme.props.growth?.update(dt);
    this._projectiles(dt);
    env.bounds = this.theme.bounds;
    env.splashZones = this.theme.splashZones;
    this.fx.update(dt, env);
    for (let i = 0; i < this.characters.length; i++) this.characters[i].brain.trackMotion(dt);
    for (let i = 0; i < this.characters.length; i++) this.characters[i].brain.update(dt);
    for (let i = 0; i < this.characters.length; i++) this.characters[i].update(dt, this.camYaw);
    this._syncCharShadows();

    this._camera(); this._light();
  }

  _camera() {
    const vw = this.theme?.view;
    if (!vw) return;
    // Fixed window into the town: the camera never moves (not with a viewer's head, not in a tremor — the world shakes, the frame does not).
    const cx = vw.pos[0], cy = vw.pos[1], cz = vw.pos[2];
    this.camera.position.set(cx, cy, cz);
    this.camera.quaternion.identity(); this.camera.updateMatrixWorld(true);
    this.camera.updateProjectionMatrix();
    const P = this.camera.projectionMatrix.elements, D = cz - vw.target[2];
    P[8] = P[0] * (vw.target[0] - cx) / D; P[9] = P[5] * (vw.target[1] - cy) / D;
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    this.camYaw = 0;
  }

  _light() {
    const d = this.daylight, L = mixLight(d), env = this.env;
    const lm = this.theme.lightMul;
    if (lm) { L.hemiI *= lm.hemi; L.sunI *= lm.sun; L.env *= lm.env; if (this._lmGround) L.hemiGround.lerp(this._lmGround, 0.55); }
    const oc = clamp(env.clouds * 0.5 + env.precipI * 0.6 + env.fog * 0.25 + (env.thunder ? 0.15 : 0), 0, 1);
    const gl = env.glare || 0, dm = env.dim || 0;
    this.hemi.color.copy(L.hemiSky); this.hemi.groundColor.copy(L.hemiGround); this.hemi.intensity = (L.hemiI * (1 - oc * 0.38) + env.flash * 1.4 + gl * 1.3) * (1 - dm * 0.55);
    // Keep the figures separated from the painted background without another shadow pass.
    const tv = this.perf.mode === 'tv';
    this.sun.color.copy(L.sun);
    this.sun.intensity = L.sunI * (1 - oc * 0.9) * (tv ? 1.10 : 1);
    this.fill.intensity = L.fillI * (1 - oc * 0.4) * (tv ? .86 : 1);
    this.sun.shadow.intensity = 1 - oc * 0.8;
    this.scene.environmentIntensity = L.env * (1 - oc * 0.3);
    this.flashLight.intensity = env.flash * 1.6 + gl * 0.6;
    this.roomLamp.intensity = gl * 2.2;
    const elev = lerp(7, 22, smoothstep(0.15, 0.95, d)), flip = d < 0.35 ? 1 : -1;
    if (this.theme.sunPos) { const sp = this.theme.sunPos(d); this.sun.position.set(sp[0], sp[1], sp[2]).normalize().multiplyScalar(40).add(this.sun.target.position); }
    else this.sun.position.set(-9 * flip, elev, -7 * (d < 0.35 ? -0.6 : 1)).normalize().multiplyScalar(40);
    this.renderer.toneMappingExposure = L.exposure * (1 - env.night * 0.12) * (1 + gl * 0.45) * (1 - dm * 0.35);

    const pal = this._skyPal;
    if (pal) {
      const pa = d >= 0.5 ? pal.dusk : pal.night, pb = d >= 0.5 ? pal.day : pal.dusk, t = d >= 0.5 ? (d - 0.5) * 2 : d * 2;
      const top = this._skyTop.copy(pa[0]).lerp(pb[0], t);
      const bot = this._skyBot.copy(pa[1]).lerp(pb[1], t);
      const dark = 0.1 + d * 0.9;
      _tmpColA.copy(_stormTopBase).multiplyScalar(dark);
      _tmpColB.copy(_stormBotBase).multiplyScalar(dark);
      top.lerp(_tmpColA, oc * 0.92); bot.lerp(_tmpColB, oc * 0.92);
      this.skyTop = top; this.skyBot = bot;
      if (!this.theme.wallBg) {
        const css = `linear-gradient(180deg,#${top.getHexString()} 0%,#${bot.getHexString()} 100%)`;
        if (css !== this._skyCss) { this._skyCss = css; this.container.style.background = css; }
      }
      const fg = this.scene.fog;
      const fr = this.theme.fogRange || { n0: 400, f0: 800, n1: 40, f1: 76 }, fk = Math.min(1, env.fog * 1.1);
      fg.color.copy(bot); fg.near = lerp(fr.n0, fr.n1, fk); fg.far = lerp(fr.f0, fr.f1, fk);
    }
    const cssOc = this.theme?.plateOvercast ? 0 : oc;
    const grade = cssOc > 0.02 || gl > 0.01 || dm > 0.01;
    const filter = grade ? `saturate(${(1 - cssOc * 0.55 - gl * 0.2).toFixed(3)}) brightness(${((1 - cssOc * 0.16) * (1 + gl * 0.45) * (1 - dm * 0.32)).toFixed(3)}) contrast(${(1 - cssOc * 0.06 - gl * 0.1).toFixed(3)})` : '';
    if (filter !== this._filter) { this._filter = filter; this.renderer.domElement.style.filter = filter; }
    env.overcast = oc;
    void _tmpColC;
  }

  render() {
    const now = performance.now(), gap = now - this._lastRender; this._lastRender = now;
    this.frameBudget.record(gap);
    // Sync any external visibility toggles (e.g., QA harnesses hiding puffs or characters right before render)
    if (this.fx?._puffDirty) this.fx.syncPuffs();
    this._syncCharShadows();
    if (!this.renderer.shadowMap.autoUpdate) {
      if (this._shadowFrame % this._shadowEvery === 0) this.renderer.shadowMap.needsUpdate = true;
      this._shadowFrame++;
    }
    if (this.theme?.view && this.post && this.post.level > 0) { this.post.adapt(gap); this.post.render(this.scene, this.camera, this.theme, this.env.night, Math.min(0.1, gap / 1000)); }
    else this.renderer.render(this.scene, this.camera);
  }

  snapshot() {
    return {
      theme: this.themeId, daylight: +this.daylight.toFixed(2), weather: { ...this.weather }, env: { precipKind: this.env.precipKind, precipI: +this.env.precipI.toFixed(2), wind: +this.env.wind.toFixed(2), thunder: this.env.thunder, quake: +this.env.quake.toFixed(2) },
      fireLit: this.theme.props.fire?.lit, viewer: { ...this.env.viewer },
      chars: this.characters.map((c) => ({ name: c.name, x: +c.x.toFixed(2), z: +c.z.toFixed(2), pose: c.pose, state: c.brain.state, task: c.brain.task?.id || null, micro: c.brain.micro?.def.id || null, visible: c.root.visible, hidden: c.hidden, where: c.brain.hiddenKind })),
    };
  }
}
