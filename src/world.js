// World = renderer + fixed shift-lens camera + lighting + time-of-day + weather + Victorian theme + cast.
// It owns no sensors: main.js feeds it events (quake/gust/wave/lights/viewer) so the same world
// runs from a webcam, from keyboard/UI triggers, or from real device sensors.
import { MiniaturePost } from './post.js';
import { Stage } from './stage.js';
import * as THREE from 'three';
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
import { clamp, lerp, damp, rnd, pick, smoothstep } from './shapes.js';

const DEG = Math.PI / 180;
const C = (h) => new THREE.Color(h);

// lighting keyframes (night / dusk / day); theme.sky supplies the sky gradient per phase
const LIGHT = {
  night: { hemiSky: '#3a4a92', hemiGround: '#141a38', hemiI: 0.36, sun: '#7e96ff', sunI: 0.8, fillI: 0.04, env: 0.05, exposure: 1.0 },
  dusk:  { hemiSky: '#ffd2b0', hemiGround: '#6a5a7e', hemiI: 0.9, sun: '#ff9d5c', sunI: 1.7, fillI: 0.25, env: 0.18, exposure: 1.05 },
  day:   { hemiSky: '#ffffff', hemiGround: '#cdd7e4', hemiI: 1.35, sun: '#fff1d6', sunI: 2.2, fillI: 0.6, env: 0.3, exposure: 1.05 },
};
const mixLight = (d) => {
  const a = d >= 0.5 ? LIGHT.dusk : LIGHT.night, b = d >= 0.5 ? LIGHT.day : LIGHT.dusk, t = d >= 0.5 ? (d - 0.5) * 2 : d * 2;
  const o = {};
  for (const k of Object.keys(a)) o[k] = typeof a[k] === 'number' ? lerp(a[k], b[k], t) : C(a[k]).lerp(C(b[k]), t);
  return o;
};

const BOOT_GRACE = 45;   // seconds of world time after opening during which a change of hour is taken at once, not walked into

export class World {
  constructor(container, opts = {}) {
    this.container = container;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(r.domElement);
    r.domElement.style.display = 'block';
    this.post = new MiniaturePost(r); if (opts.post != null) this.post.setLevel(+opts.post, true);         // ?post=0 plain, 1 blur only, 2 full
    this._lastRender = performance.now();
    this.stage = new Stage(this, { on: opts.stage !== '0' && opts.stage !== 0 });                       // ?stage=0 switches the scene director off (QA baseline)

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog('#dfe9f4', 400, 800);
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.3;

    this.persp = new THREE.PerspectiveCamera(30, 4 / 3, 0.5, 220);
    this.camera = this.persp;
    this.camYaw = 0;

    this.hemi = new THREE.HemisphereLight('#ffffff', '#cccccc', 1);
    this.sun = new THREE.DirectionalLight('#ffffff', 2);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 90 });
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03; this.sun.shadow.radius = 4;
    this.fill = new THREE.DirectionalLight('#cfe0ff', 0.4); this.fill.position.set(14, 8, 18);
    this.flashLight = new THREE.AmbientLight('#dfe8ff', 0);
    this.roomLamp = new THREE.DirectionalLight('#fff0d4', 0); this.roomLamp.position.set(0, 30, 70);   // the room's own lamp, shining in from out front
    this.scene.add(this.hemi, this.sun, this.sun.target, this.fill, this.flashLight, this.roomLamp, this.roomLamp.target);

    this.diorama = new THREE.Group(); this.scene.add(this.diorama);
    this.charGroup = new THREE.Group(); this.diorama.add(this.charGroup);
    this.fx = new WeatherFX(this.diorama);
    this.rainStorm = new RainStorm({ seed: opts.rainSeed ?? null });
    this.lightning = new LightningStorm({ seed: opts.rainSeed ?? null });
    this.boltFx = new LightningBoltFX(this.diorama);
    if (opts.rainSeed != null) this.fx.setSeed(opts.rainSeed);

    this.characters = []; this.obstacles = []; this.theme = null; this.sky = null; this.cloudDay = '#fffdf8'; this.projectiles = [];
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

  // ---------------------------------------------------------------- theme / cast
  setTheme(id = 'victorian') {
    const resolvedId = 'victorian';
    this.onResizeTheme = null;
    if (this.theme) { this.diorama.remove(this.theme.group); }
    for (const c of this.characters) this.charGroup.remove(c.root);
    this.characters = []; this.obstacles = [];
    this._later = []; // pending reactions belong to the old cast
    this.theme = buildVictorian(this);
    this.diorama.add(this.theme.group);
    this.diorama.remove(this.charGroup); this.diorama.add(this.charGroup); // chars draw after theme
    this.obstacles = this.theme.obstacles;
    this.themeId = resolvedId;
    this.sky = { ...this.theme.sky };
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
    for (const spec of (this.theme.cast || CAST)) {                               // a wide town can have a bigger population than the box
      const outfit = this.director.dayOutfit(spec.name, this.theme.outfits[spec.name]);
      const ch = (this.rigMode === 'kaykit' && kaykitReady(spec.name))
        ? new KayKitCharacter(spec, outfit)
        : new Character(spec, outfit);
      ch.nightOwl = spec.name === owl;
      if (this.theme.charScale) ch.baseScale *= this.theme.charScale;
      const p = this.randomPoint(true) || { x: 0, z: 0 };                          // everyone starts in the town, never offstage
      ch.root.position.set(p.x, 0, p.z); ch.root.rotation.y = rnd(-3, 3);
      new Brain(ch, this); this.characters.push(ch); this.charGroup.add(ch.root);
    }
    this.theme.onDirector?.(this.director);
    this.emit('theme', { id: resolvedId });
  }

  // ---------------------------------------------------------------- world queries used by Brain
  groundY(x, z) { return this.theme.groundY(x, z); }
  resolve(p, rad = 0.16, to = null, solidSoft = false, opts = null) {
    if (!opts?.skipBounds) clampToWalkable(p, rad, this.theme.bounds, this.theme.walkways);
    const ignoreRect = opts?.ignoreRect || ((p.z < -88 && p.x > -3.9 && p.x < 0.5) ? 'church' : null);
    const skipSoft = !!opts?.skipSoft;
    for (const o of this.obstacles) {
      if (ignoreRect && o.type === 'rect' && o.name === ignoreRect) continue;
      // Furniture people sit on: only skipped when walking directly to/from a seat on that bench (or standing idle on it after rising), never for free() checks or distant travel.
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

  /** Reusable physical doorway API for Brain tasks and Happenings generators:
   *  `world.door(ch, houseOrDoor).enter(opts)` walks ch through the facade until 100% occluded and hides them.
   *  `world.door(ch, houseOrDoor).exit(opts)` reveals ch at the occluded interior point and walks them out onto the porch.
   *  Both return a yieldable waiter `{ value, tick(dt) }` usable directly with `yield` in happening generators. */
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
  /** Themes with real streets (theme.pathfind) get routes around houses and stalls; the open snow box walks straight as ever. */
  route(from, wps) {
    const th = this.theme; if (!th.pathfind) return wps;
    const sig = th.obstacles.length;
    if (!this._nav || this._nav.sig !== sig || this._nav.theme !== th) { this._nav = { sig, theme: th, grid: buildGrid(th.bounds, th.obstacles) }; }
    try { return planRoute(this._nav.grid, from, wps, th.trampleAt ? { trample: th.trampleAt } : undefined); } catch (e) { console.warn('[nav]', e.message); return wps; }
  }
  randomPoint(front = false) {
    const b = this.theme.bounds;
    // a theme with a back country (deepZ) sends only some of the wandering out into it: most strolls stay near the village
    const deep = !front && b.deepZ != null && Math.random() < 0.14;
    const z0 = deep ? b.minZ + 0.4 : (b.deepZ ?? b.minZ) + 0.4, z1 = deep ? b.deepZ - 0.2 : b.maxZ - 0.4;
    for (let i = 0; i < 14; i++) { const p = { x: rnd(b.minX + 0.4, b.maxX - 0.4), z: rnd(z0, z1) }; if (this.free(p)) return p; }
    return null;
  }
  hasFree(name) { const s = this.theme.spots[name]; return !!s && s.some((x) => x.shared || !x.by); }
  /** Minimum clearance from a spot to any other visible character. */
  spotClearDist(s, ch) {
    let best = 1e9;
    for (const o of this.characters) {
      if (o === ch || o.hidden || o.dragged) continue;
      const d = Math.hypot(o.root.position.x - s.x, o.root.position.z - s.z);
      if (d < best) best = d;
    }
    return best;
  }
  /** A spot is clear when nobody (else) is standing on it: a task that just ended releases its spot while its person is still there. */
  spotClear(s, ch) { return this.spotClearDist(s, ch) >= 1.0; }
  claim(name, ch) {
    const s = (this.theme.spots[name] || []).filter((x) => x.shared || !x.by);
    if (!s.length) return null;
    if (s[0].shared) return pick(s);
    const clear = s.filter((x) => this.spotClear(x, ch));
    let pool = clear;
    if (!pool.length) {
      const soft = s.filter((x) => this.spotClearDist(x, ch) >= 0.7);
      // Always honor hasFree(name): if every unclaimed slot has a recent bystander within 0.7 m (e.g. a 1-slot anchor like birdFeeder),
      // pick the slot with maximum clearance rather than returning null; Brain.separate() clears bystanders as the claimant arrives.
      pool = soft.length ? soft : [s.slice().sort((a, b) => this.spotClearDist(b, ch) - this.spotClearDist(a, ch))[0]];
    }
    // When the scene director is active and scenes are scarce, prefer an open slot that actually pairs with a loner (e.g. adjacent bench seat / pond edge) instead of scattering across town.
    const staged = this.stage?.preferSlots?.(pool, ch);
    if (staged?.length) pool = staged;
    // For multi-slot anchors (like the bonfire ring), prefer one of the nearer open slots so walkers don't cut across a crowd to the opposite side.
    else if (pool.length > 3 && ch?.root?.position) {
      const px = ch.root.position.x, pz = ch.root.position.z;
      pool = pool.slice().sort((a, b) => Math.hypot(a.x - px, a.z - pz) - Math.hypot(b.x - px, b.z - pz)).slice(0, Math.min(4, pool.length));
    }
    const slot = pick(pool); if (!slot.shared) slot.by = ch; return slot;
  }
  release(ch) { for (const k in this.theme.spots) for (const s of this.theme.spots[k]) if (s.by === ch) s.by = null; }

  /** Throw/drop a mesh along an arc. onLand runs once when it arrives. ease:'fall' = pure gravity drop. */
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

  // ---------------------------------------------------------------- external controls
  setViewer(v) {
    const was = this.env.viewer.present;
    Object.assign(this.env.viewer, v);
    if (!was && v.present) this.viewerArrived(); else if (was && !v.present) this.viewerLeft();
  }
  /** Someone walked up to the frame: a few villagers walk out through the door to greet, kids first, and everyone nearby turns. */
  viewerArrived() {
    if (this.t < BOOT_GRACE) return;                                                // the page just opened: whoever is at the screen is not 'walking up' to it
    if (this._greetT && this.t - this._greetT < 25) return;                        // not every footstep in the room
    this._greetT = this.t;
    const porch = this.theme.spots.home?.[0]; if (!porch) return;
    const greetTask = this.theme.tasks.find?.((t) => t.id === 'greetViewer') || this.theme.tasks[0];
    const inside = this.characters.filter((c) => c.hidden && c.brain.hiddenKind === 'home');
    const kids = inside.filter((c) => c.kid), grown = inside.filter((c) => !c.kid);
    const picks = [...kids, ...grown].slice(0, 3);
    picks.forEach((c, k) => this.later(0.4 + k * 1.1, () => {
      if (c.hidden && c.brain.hiddenKind === 'home') c.brain.exitHome({ afterTask: greetTask });
    }));
    const door = { x: porch.x + 0.1, z: porch.z + 1.6 };
    for (const c of this.characters) if (!c.hidden && c.brain.state !== 'doorEnter' && c.brain.state !== 'doorExit' && Math.random() < 0.5) this.later(0.3 + Math.random(), () => c.brain.reactTo('wave', { toward: door }));
  }
  viewerLeft() { /* they drift back to their day on their own */ }
  setRoomDark(dark) { if (dark !== this.time.roomDark) this._switchT = 2.5; this.time.roomDark = dark; if (this.t < BOOT_GRACE) this.settleHour(); this.emit('lights', { on: !dark }); }
  /**
   * A lamp in the room was just switched (sensed on the frame it happened). On: the light floods into the box - a glare
   * that blooms at once and fades as eyes adjust, and the villagers squint up at it, shade their eyes, flinch, point.
   * Off: the box drops into shadow and they look up and around for where the light went. Never everyone the same way.
   */
  lightStep(dir, mag = 0.6) {
    const night = this.env.night > 0.5;
    if (dir > 0) { this.glare = Math.max(this.glare || 0, 0.55 + 0.45 * mag); this.glareHold = 0.5; }
    else this.dim = Math.max(this.dim || 0, 0.5 + 0.5 * mag);
    const awake = this.characters.filter((c) => !c.hidden && !c.dragged);
    const p = dir > 0 ? clamp(0.55 + mag * 0.4 + (night ? 0.1 : 0), 0, 0.95) : clamp(0.45 + mag * 0.35, 0, 0.85);
    for (const c of awake) if (Math.random() < p) this.later(0.02 + Math.random() * (dir > 0 ? 0.22 : 0.4), () => c.brain.reactTo(dir > 0 ? 'glare' : 'dimmed', { level: mag }));
    if (dir > 0 && night) {                                                   // the light woke someone: a face stepping out of the door to see what it is
      const inside = this.characters.filter((c) => c.hidden && c.brain.hiddenKind === 'home');
      const who = inside.find((c) => c.kid) || inside[0];
      if (who && Math.random() < 0.55) this.later(0.6 + Math.random() * 0.8, () => { if (who.hidden) who.brain.exitHome({ afterReact: ['glare', { level: mag }] }); });
    }
    this.emit('lightStep', { dir, mag });
  }
  setTimeMode(mode) { this.time.mode = mode; if (this.t < BOOT_GRACE) this.settleHour(); }
  setLiveSun(sun) { this.time.sun = sun; if (this.t < BOOT_GRACE) this.settleHour(); }
  /**
   * The world opens AT the hour it is, not at noon falling into it: daylight snaps to the clock (and the live sun when it
   * arrives a moment later), and at night the villagers who sleep are already in bed - nobody sets off for the door when the
   * page starts. Only runs in the first seconds of a session; real dusk later in the run is a gentle, staggered bedtime.
   */
  settleHour() {
    this._switchT = 0; this.daylight = this._targetDaylight(); this.env.night = 1 - this.daylight;
    const inBed = (c) => c.hidden && c.brain.hiddenKind === 'home' && c.brain.task?.sleep;
    if (this.env.night > 0.65) {
      const cap = this.theme.sleepCap ?? 6, pool = this.characters.filter((c) => !c.nightOwl && !c.dragged && !c.brain.cmd);
      for (let i = pool.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [pool[i], pool[j]] = [pool[j], pool[i]]; }
      let n = this.characters.filter(inBed).length;
      for (const c of pool) { if (n >= cap) break; if (!inBed(c) && c.brain.tuckIn()) n++; }
      for (const c of this.characters) if (!c.hidden && c.brain.task?.sleep) c.brain.endTask('sleepCap');      // bound for bed past the cap: carries on with the night
    } else if (this.env.night < 0.4) this.characters.filter(inBed).forEach((c, k) => this.later(k * 1.5 + Math.random() * 0.6, () => { if (inBed(c)) c.brain.exitHome(); }));   // staggered: one after another through the door
  }
  setWeather(target) { Object.assign(this.weatherTarget, target); }
  setRainRegime(name, opts) { this.rainStorm?.setRegime(name, opts); }
  setWetness(v) { this.rainStorm?.setWetness(v); }
  setRainSeed(seed) {
    this.rainStorm?.setSeed(seed);
    this.lightning?.setSeed(seed);
    this.fx?.setSeed(seed);
  }
  /** Force a real world-space lightning strike (used by happenings & dev/QA). Obeys photosensitivity caps. */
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
    // Thunder arrives after distance-scaled acoustic delay (0.38..8.2 s), with staggered, varied villager reactions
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

  /** A real shake of the frame itself. Only a heavy thump from the room ever causes this (rare); `strength` 0..1 scales how much. */
  quake(strength = 1) {
    this.q = { t: 0, dur: 1.8 + strength * 1.6, amp: strength };
    for (const c of this.characters) { if (strength > 0.65 || Math.random() < 0.5) c.brain.reactTo(strength > 0.65 ? 'quake' : (Math.random() < 0.5 ? 'startle' : 'notice')); }
    this.theme.onQuake?.(strength);
    for (let i = 0; i < 8 + Math.round(strength * 8); i++) {
      const b = this.theme.bounds, x = rnd(b.minX, b.maxX), z = rnd(b.minZ, b.maxZ);
      this.fx.puff(x, 0.15, z, { color: '#f4f8fc', size: 0.26, grow: 2.2, life: 1.8, vy: 0.45, vx: (Math.random() - 0.5) * 0.5, vz: (Math.random() - 0.5) * 0.5, opacity: 0.5 });
    }
    this.emit('quake', { strength });
  }
  /** A push of air. `dir` is +1 (toward screen right) or -1 (left); 0 picks a side at random. Characters react in different, random ways. */
  gust(i = 1, dir = 0) {
    const d = dir || (Math.random() < 0.5 ? -1 : 1);
    this.gustVal = Math.max(this.gustVal, i); this.gustDir = d; this.gustDirT = 3 + i * 1.6;
    this.theme.onBlow?.(i);
    const p = clamp(0.3 + i * 0.5, 0, 0.95);
    for (const c of this.characters) if (!c.hidden && Math.random() < p) this.later(Math.random() * 0.45, () => c.brain.reactTo('gust', { dir: d, level: i })); // the wave reaches them one after another
    const b = this.theme.bounds, x0 = d > 0 ? b.minX - 0.5 : b.maxX + 0.5;
    for (let k = 0; k < 12; k++) this.fx.puff(x0, rnd(0.3, 2.8), rnd(b.minZ, b.maxZ), { color: '#ffffff', size: 0.08, grow: 0.4, life: 2.4, vx: d * (5 + i * 3), vy: rnd(-0.1, 0.3), opacity: 0.8 });
    this.emit('gust', { level: i, dir: d });
  }
  /** Something loud and sudden in the room: some of them jump, some just look around. Never everyone, never the same way twice. */
  noise(level = 0.6) {
    for (const c of this.characters) if (!c.hidden && Math.random() < 0.3 + level * 0.45) c.brain.reactTo(Math.random() < 0.6 ? 'startle' : 'notice', { toward: 'camera' });
    this.emit('noise', { level });
  }
  /** Something happened at (x, z): characters nearby may turn to look, with an emote. */
  notice(pos, { radius = 9, prob = 0.7, emote = null } = {}) {
    for (const c of this.characters) {
      if (c.hidden || c.dragged || ['react', 'hidden', 'doorEnter', 'doorExit'].includes(c.brain.state)) continue;
      if (Math.hypot(c.x - pos.x, c.z - pos.z) > radius || Math.random() > prob) continue;
      this.later(0.15 + Math.random() * 0.9, () => c.brain.reactTo('notice', { toward: pos, emote }));
    }
  }
  /** Run `fn` after `sec` seconds of SIMULATED time (unlike setTimeout it follows fast-forward, pauses and throttled tabs). */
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

  update(dt) {
    dt = Math.min(dt, 0.05); this.t += dt;
    if (!this._settled) { this._settled = true; this.settleHour(); }
    const env = this.env; env.t = this.t;
    this._switchT = Math.max(0, (this._switchT || 0) - dt);
    this.daylight = damp(this.daylight, this._targetDaylight(), this._switchT > 0 ? 4.5 : 1.4, dt); env.night = 1 - this.daylight;
    // glare: blooms at once, holds a beat, then fades as eyes adjust; a switched-off lamp leaves a brief extra dark
    if (this.glareHold > 0) this.glareHold -= dt; else this.glare = Math.max(0, (this.glare || 0) - dt * (0.18 + (this.glare || 0) * 0.3));
    this.dim = Math.max(0, (this.dim || 0) - dt * 0.6); env.glare = this.glare || 0; env.dim = this.dim;

    // weather easing (precip kind swaps only when the old one has faded out)
    const w = this.weather, tg = this.weatherTarget;
    if (w.precip !== tg.precip) { w.intensity = damp(w.intensity, 0, 2.2, dt); if (w.intensity < 0.03) { w.precip = tg.precip; } }
    else w.intensity = damp(w.intensity, tg.intensity, 1.5, dt);
    w.fog = damp(w.fog, tg.fog, 1.4, dt); w.clouds = damp(w.clouds, tg.clouds, 1.6, dt); w.wind = damp(w.wind, tg.wind, 1.2, dt); w.thunder = tg.thunder;
    if (this._later?.length) { for (let i = this._later.length - 1; i >= 0; i--) { const j = this._later[i]; j.t -= dt; if (j.t <= 0) { this._later.splice(i, 1); j.fn(); } } }
    this.gustVal = Math.max(0, this.gustVal - dt * 0.38);
    this.stage.update(dt);
    // breath: in the cold a standing or strolling villager breathes out a little cloud now and then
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
    // wind direction: a slow random drift of its own, overridden for a few seconds by a gust
    this.baseDirT -= dt; if (this.baseDirT <= 0) { this.baseDir = Math.random() < 0.5 ? -1 : 1; this.baseDirT = rnd(50, 160); }
    this.gustDirT = Math.max(0, this.gustDirT - dt);
    env.windDir = damp(env.windDir, this.gustDirT > 0 ? this.gustDir : this.baseDir, 3, dt);
    env.wind = clamp(w.wind * 0.85 + this.gustVal * 1.1 + this.breeze, 0, 1.4);
    env.lively = damp(env.lively, this.livelyTarget ?? env.lively, 0.5, dt);

    // variable rain state machine + wetness hysteresis
    const rainState = this.rainStorm.update(dt, {
      precipKind: env.precipKind, baseI: env.precipI, wind: env.wind, windDir: env.windDir,
      thunder: env.thunder, daylight: this.daylight, gustVal: this.gustVal,
    });
    env.rainState = rainState;
    env.wetness = rainState.wetness;
    env.puddles = rainState.puddles;
    env.rainHaze = rainState.haze;
    // Coherent gust coupling: squall surges gently lift world wind so trees/smoke/rain slant agree
    if (env.precipKind === 'rain' && rainState.windBoost > 0) {
      env.wind = clamp(env.wind + rainState.windBoost * 0.35, 0, 1.5);
    }

    // world-space lightning & delayed thunder (replaces uniform white screen flash)
    const firedStrike = this.lightning.update(dt, { thunder: env.thunder, intensity: w.intensity });
    if (firedStrike) this._onLightningStrike(firedStrike);
    this.boltFx.sync(this.lightning);
    const lState = this.lightning.state;
    env.lightning = lState;
    this.flash = lState.groundFlash;
    env.flash = this.flash;

    // adaptive quality coupling: slow-frame post step-downs also step down rain/splash particle budgets
    if (this.post) {
      const q = this.post.level >= 2 ? 1.0 : this.post.level === 1 ? 0.72 : 0.48;
      this.fx.setQualityScale(q);
    }

    // earthquake
    if (this.q) {
      this.q.t += dt; const u = this.q.t / this.q.dur;
      if (u >= 1) { this.q = null; env.quake = 0; this.diorama.position.set(0, 0, 0); this.diorama.rotation.set(0, 0, 0); }
      else {
        const e = Math.pow(1 - u, 1.3) * this.q.amp, t = this.q.t; env.quake = e;
        this.diorama.position.set((Math.sin(t * 53) + Math.sin(t * 31) * 0.6) * 0.045 * e, Math.sin(t * 67) * 0.03 * e, (Math.sin(t * 47 + 1) + Math.sin(t * 29) * 0.5) * 0.045 * e);
        this.diorama.rotation.set(Math.sin(t * 41) * 0.004 * e, 0, Math.sin(t * 59) * 0.005 * e);
      }
    }

    // someone is in the room: now and then (never on a timer you could predict) one of them notices and may wave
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
    this._projectiles(dt);
    this.fx.update(dt, { ...env, bounds: this.theme.bounds, splashZones: this.theme.splashZones });
    for (const c of this.characters) c.brain.trackMotion(dt);
    for (const c of this.characters) c.brain.update(dt);
    for (const c of this.characters) c.update(dt, this.camYaw);

    this._camera(); this._light(dt);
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
    const d = this.daylight, L = mixLight(d), env = this.env, sky = this.sky;
    const lm = this.theme.lightMul; // per-theme grade: tames the generic hemisphere/env so lit forms keep contrast
    if (lm) { L.hemiI *= lm.hemi; L.sunI *= lm.sun; L.env *= lm.env; if (lm.ground) L.hemiGround.lerp(C(lm.ground), 0.55); }
    // overcast 0..1: cloud cover + precipitation + fog + thunder
    const oc = clamp(env.clouds * 0.5 + env.precipI * 0.6 + env.fog * 0.25 + (env.thunder ? 0.15 : 0), 0, 1);
    const gl = env.glare || 0, dm = env.dim || 0;
    this.hemi.color.copy(L.hemiSky); this.hemi.groundColor.copy(L.hemiGround); this.hemi.intensity = (L.hemiI * (1 - oc * 0.38) + env.flash * 1.4 + gl * 1.3) * (1 - dm * 0.55);
    this.sun.color.copy(L.sun); this.sun.intensity = L.sunI * (1 - oc * 0.9);
    this.fill.intensity = L.fillI * (1 - oc * 0.4);
    this.sun.shadow.intensity = 1 - oc * 0.8; // overcast: shadows soften to a faint ambient hint
    this.scene.environmentIntensity = L.env * (1 - oc * 0.3);
    this.flashLight.intensity = env.flash * 1.6 + gl * 0.6;
    this.roomLamp.intensity = gl * 2.2;
    const elev = lerp(7, 22, smoothstep(0.15, 0.95, d)), flip = d < 0.35 ? 1 : -1; // moon from the other side
    if (this.theme.sunPos) { const sp = this.theme.sunPos(d); this.sun.position.set(sp[0], sp[1], sp[2]).normalize().multiplyScalar(40).add(this.sun.target.position); }
    else this.sun.position.set(-9 * flip, elev, -7 * (d < 0.35 ? -0.6 : 1)).normalize().multiplyScalar(40);
    this.renderer.toneMappingExposure = L.exposure * (1 - env.night * 0.12) * (1 + gl * 0.45) * (1 - dm * 0.35);

    // sky gradient (css)
    const pa = d >= 0.5 ? sky.dusk : sky.night, pb = d >= 0.5 ? sky.day : sky.dusk, t = d >= 0.5 ? (d - 0.5) * 2 : d * 2;
    const top = C(pa[0]).lerp(C(pb[0]), t), bot = C(pa[1]).lerp(C(pb[1]), t);
    const dark = 0.1 + d * 0.9; // storm grey follows the time of day, so a night storm is nearly black
    top.lerp(C('#6f7a89').multiplyScalar(dark), oc * 0.92); bot.lerp(C('#a9b2bd').multiplyScalar(dark), oc * 0.92);
    this.skyTop = top.clone(); this.skyBot = bot.clone();
    if (!this.theme.wallBg) {
      const css = `linear-gradient(180deg,#${top.getHexString()} 0%,#${bot.getHexString()} 100%)`;
      if (css !== this._skyCss) { this._skyCss = css; this.container.style.background = css; }
    }
    // overcast grade: desaturate + dim the whole picture (cheaper and more convincing than re-tinting every material)
    // Plate themes (e.g. Victorian) already apply calibrated overcast tint/desaturation in the plate shader, so skip CSS overcast darkening there to prevent double darkening; keep CSS filter for room-lamp glare/dim.
    const cssOc = this.theme?.plateOvercast ? 0 : oc;
    const grade = cssOc > 0.02 || gl > 0.01 || dm > 0.01;
    const filter = grade ? `saturate(${(1 - cssOc * 0.55 - gl * 0.2).toFixed(3)}) brightness(${((1 - cssOc * 0.16) * (1 + gl * 0.45) * (1 - dm * 0.32)).toFixed(3)}) contrast(${(1 - cssOc * 0.06 - gl * 0.1).toFixed(3)})` : '';
    if (filter !== this._filter) { this._filter = filter; this.renderer.domElement.style.filter = filter; }
    env.overcast = oc;
    // fog is real scene fog (depth-based on the orthographic camera, ~60 units from the eye), tinted to the sky
    const fg = this.scene.fog;
    const fr = this.theme.fogRange || { n0: 400, f0: 800, n1: 40, f1: 76 }, fk = Math.min(1, env.fog * 1.1);
    fg.color.copy(bot); fg.near = lerp(fr.n0, fr.n1, fk); fg.far = lerp(fr.f0, fr.f1, fk);
  }

  render() {
    const now = performance.now(), gap = now - this._lastRender; this._lastRender = now;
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
