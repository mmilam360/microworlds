// World = renderer + isometric camera + lighting + time-of-day + weather + theme + cast.
// It owns no sensors: main.js feeds it events (quake/gust/wave/lights/viewer) so the same world
// runs from a webcam, from keyboard/UI triggers, or from real device sensors.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { THEMES } from './themes.js';
import { buildWinterBox } from './winterbox.js';
import { WeatherFX } from './weather.js';
import { Character, CAST } from './characters.js';
import { Brain } from './brain.js';
import { fallbackSun, daylightFactor } from './live.js';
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

// Art-pass sky/cloud overrides keyed by theme id: day + night gradients and the warm day cloud
// tint. Dusk keys are NOT overridden, and any theme without an entry here falls back to its own
// sky / cloudColor entirely.
const SKY_OVERRIDES = {
  island: { day: ['#cfe4f2', '#f3efe6'], night: ['#0a0f26', '#1c2750'], cloud: '#fffdf8' },
  winter: { day: ['#bcd6ea', '#eef3f7'], night: ['#0a0f26', '#1c2750'], cloud: '#fffdf8' },
};

export class World {
  constructor(container) {
    this.container = container;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(r.domElement);
    r.domElement.style.display = 'block';

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog('#dfe9f4', 400, 800);
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.3;

    this.ortho = new THREE.OrthographicCamera(-10, 10, 8, -8, -100, 200);
    this.persp = new THREE.PerspectiveCamera(30, 4 / 3, 0.5, 220);
    this.camera = this.ortho;
    this.camTarget = new THREE.Vector3(0, -0.55, 0);
    this.view = { px: 0, py: 0, tx: 0, ty: 0 }; // head-tracked parallax (-1..1)
    this.camYaw = 45 * DEG;

    this.hemi = new THREE.HemisphereLight('#ffffff', '#cccccc', 1);
    this.sun = new THREE.DirectionalLight('#ffffff', 2);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 90 });
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03; this.sun.shadow.radius = 4;
    this.fill = new THREE.DirectionalLight('#cfe0ff', 0.4); this.fill.position.set(14, 8, 18);
    this.flashLight = new THREE.AmbientLight('#dfe8ff', 0);
    this.scene.add(this.hemi, this.sun, this.sun.target, this.fill, this.flashLight);

    this.diorama = new THREE.Group(); this.scene.add(this.diorama);
    this.charGroup = new THREE.Group(); this.diorama.add(this.charGroup);
    this.fx = new WeatherFX(this.diorama);

    this.characters = []; this.obstacles = []; this.theme = null; this.sky = null; this.cloudDay = '#fffdf8'; this.projectiles = [];
    this.time = { mode: 'auto', roomDark: false, sun: null };
    this.daylight = 1;
    this.weather = { precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.2, wind: 0.15 };
    this.weatherTarget = { ...this.weather };
    this.gustVal = 0; this.q = null; this.flash = 0; this.nextFlash = rnd(4, 9);
    this.t = 0; this._viewerT = 6; this._viewerWas = false; this._kidShown = false;
    this.env = {
      t: 0, night: 0, overcast: 0, wind: 0, quake: 0, precipKind: 'none', precipI: 0, thunder: false, clouds: 0.2, fog: 0, flash: 0, cloudColor: '#fff',
      viewer: { present: false, people: 0, audience: 'unknown', x: 0.5, y: 0.5 },
    };
    this.onEvent = null; this._skyCss = '';
    this.selected = null; this._selT = 0;

    this._resize = () => this.resize();
    new ResizeObserver(this._resize).observe(container);
    this.resize();
  }

  emit(type, data = {}) { this.onEvent?.({ type, ...data }); }

  // ---------------------------------------------------------------- theme / cast
  setTheme(id) {
    const def = id === 'winterbox' ? { build: buildWinterBox } : THEMES[id];
    if (!def) return;
    if (this.theme) { this.diorama.remove(this.theme.group); }
    for (const c of this.characters) this.charGroup.remove(c.root);
    this.characters = []; this.obstacles = [];
    this.theme = def.build(this);
    this.diorama.add(this.theme.group);
    this.diorama.remove(this.charGroup); this.diorama.add(this.charGroup); // chars draw after theme
    this.obstacles = this.theme.obstacles;
    this.themeId = id;
    // art pass: theme-agnostic sky/cloud layer — overrides replace day/night, theme dusk survives
    const { cloud: cloudDay, ...skyKeys } = SKY_OVERRIDES[id] || {};
    this.sky = { ...this.theme.sky, ...skyKeys };
    this.cloudDay = cloudDay || this.theme.cloudColor;
    // camera + environment mode: shadow-box themes look through a perspective lens at a deep box
    this.camera = this.theme.view ? this.persp : this.ortho;
    this.renderer.toneMapping = this.theme.toneMapping === 'neutral' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
    const se = this.theme.shadowExtent || 11;
    Object.assign(this.sun.shadow.camera, { left: -se, right: se, top: se, bottom: -se });
    this.sun.shadow.camera.updateProjectionMatrix();
    const st = this.theme.sunTarget || [0, 0, 0]; this.sun.target.position.set(st[0], st[1], st[2]);
    this.fx.setVolume(this.theme.fxVolume); this.fx.cloudsOn = !this.theme.noClouds;
    this.skyTop = null; this.skyBot = null; this._skyCss = '';
    if (this.theme.wallBg) this.container.style.background = this.theme.wallBg;
    this.resize();
    const owl = pick(CAST.filter((c) => !c.kid)).name;
    for (const spec of CAST) {
      const ch = new Character(spec, this.theme.outfits[spec.name]);
      ch.nightOwl = spec.name === owl;
      if (this.theme.charScale) ch.baseScale *= this.theme.charScale;
      const p = this.randomPoint() || { x: 0, z: 0 };
      ch.root.position.set(p.x, 0, p.z); ch.root.rotation.y = rnd(-3, 3);
      new Brain(ch, this); this.characters.push(ch); this.charGroup.add(ch.root);
    }
    this.emit('theme', { id });
  }

  // ---------------------------------------------------------------- world queries used by Brain
  groundY(x, z) { return this.theme.groundY(x, z); }
  resolve(p, rad = 0.16) {
    const b = this.theme.bounds;
    // walkways run off the slab edge to beyond the frame: inside one, only the cross-axis is constrained
    let lane = null;
    if (this.theme.walkways) for (const r of this.theme.walkways) if (p.x > r.x0 - rad && p.x < r.x1 + rad && p.z > r.z0 - rad && p.z < r.z1 + rad) { lane = r; break; }
    if (lane) { if (lane.axis === 'x') p.z = clamp(p.z, lane.z0 + rad, lane.z1 - rad); else p.x = clamp(p.x, lane.x0 + rad, lane.x1 - rad); }
    else { p.x = clamp(p.x, b.minX + rad, b.maxX - rad); p.z = clamp(p.z, b.minZ + rad, b.maxZ - rad); }
    for (const o of this.obstacles) {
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
  free(p) { const q = { x: p.x, z: p.z }; this.resolve(q, 0.2); return Math.hypot(q.x - p.x, q.z - p.z) < 0.02; }
  randomPoint() {
    const b = this.theme.bounds;
    for (let i = 0; i < 14; i++) { const p = { x: rnd(b.minX + 0.4, b.maxX - 0.4), z: rnd(b.minZ + 0.4, b.maxZ - 0.4) }; if (this.free(p)) return p; }
    return null;
  }
  hasFree(name) { const s = this.theme.spots[name]; return !!s && s.some((x) => x.shared || !x.by); }
  claim(name, ch) {
    const s = (this.theme.spots[name] || []).filter((x) => x.shared || !x.by);
    if (!s.length) return null;
    const slot = pick(s); if (!slot.shared) slot.by = ch; return slot;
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
  setViewer(v) { Object.assign(this.env.viewer, v); }
  setViewerHead(x, y, valid) { this.view.tx = valid ? clamp((x - 0.5) * 2, -1, 1) : 0; this.view.ty = valid ? clamp((y - 0.5) * 2, -1, 1) : 0; }
  setRoomDark(dark) { this.time.roomDark = dark; this.emit('lights', { on: !dark }); }
  setTimeMode(mode) { this.time.mode = mode; }
  setLiveSun(sun) { this.time.sun = sun; }
  setWeather(target) { Object.assign(this.weatherTarget, target); }

  quake(strength = 1) {
    this.q = { t: 0, dur: 3.4, amp: strength };
    for (const c of this.characters) c.brain.reactTo('quake');
    this.theme.onQuake?.(strength);
    for (let i = 0; i < 14; i++) {
      const edge = Math.random() < 0.5; const x = edge ? pick([-5.8, 5.8]) : rnd(-5.5, 5.5), z = edge ? rnd(-5.5, 5.5) : pick([-5.8, 5.8]);
      this.fx.puff(x, 0.15, z, { color: this.themeId === 'winter' ? '#f4f8fc' : '#e6d2a8', size: 0.28, grow: 2.2, life: 1.8, vy: 0.45, vx: (Math.random() - 0.5) * 0.5, vz: (Math.random() - 0.5) * 0.5, opacity: 0.55 });
    }
    this.emit('quake', { strength });
  }
  gust(i = 1) {
    this.gustVal = Math.max(this.gustVal, i);
    this.theme.onBlow?.(i);
    if (i > 0.45) for (const c of this.characters) if (Math.random() < 0.7) c.brain.reactTo('gust');
    for (let k = 0; k < 10; k++) this.fx.puff(rnd(-6, -2), rnd(0.3, 2.4), rnd(-5, 5), { color: this.themeId === 'winter' ? '#ffffff' : '#f6ecd0', size: 0.07, grow: 0.4, life: 2.2, vx: 5 + i * 3, vy: rnd(-0.1, 0.3), opacity: 0.8 });
    this.emit('gust', { level: i });
  }
  waveAtViewer() {
    const kid = this.env.viewer.audience === 'kid';
    const near = this.characters.filter((c) => !c.hidden && !c.dragged).sort((a, b) => a.root.position.x + a.root.position.z < b.root.position.x + b.root.position.z ? 1 : -1).slice(0, 3);
    for (const c of near) c.brain.reactTo('wave', { kidAudience: kid });
    this.emit('waveback');
  }
  startle() { for (const c of this.characters) if (!c.hidden && Math.random() < 0.7) c.brain.reactTo('startle'); this.emit('startle'); }
  cheer() { for (const c of this.characters) if (!c.hidden && Math.random() < 0.8) c.brain.reactTo('cheer'); }

  // ---------------------------------------------------------------- frame
  resize() {
    const w = this.container.clientWidth || 800, h = this.container.clientHeight || 600;
    this.renderer.setSize(w, h, true);
    const aspect = w / h;
    if (this.theme?.view) { // fit the whole bezel + a little wall into the canvas, whatever its aspect
      const v = this.theme.view, D = v.pos[2] - v.target[2];
      const tight = Math.min(w, h) < 520 ? 0.55 : 0; // phones: shave the wall margin around the bezel
      const fh = v.frameH - tight, fw = v.frameW - tight;
      const halfH = Math.max(fh / 2, fw / 2 / aspect);
      this.camera.aspect = aspect; this.camera.fov = 2 * Math.atan(halfH / D) / DEG; this.camera.updateProjectionMatrix();
      return;
    }
    const HW = 9.15, HH = 7.3;
    const hh = Math.max(HH, HW / aspect), hw = hh * aspect;
    Object.assign(this.camera, { left: -hw, right: hw, top: hh, bottom: -hh }); this.camera.updateProjectionMatrix();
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
    const env = this.env; env.t = this.t;
    this.daylight = damp(this.daylight, this._targetDaylight(), 1.4, dt); env.night = 1 - this.daylight;

    // weather easing (precip kind swaps only when the old one has faded out)
    const w = this.weather, tg = this.weatherTarget;
    if (w.precip !== tg.precip) { w.intensity = damp(w.intensity, 0, 2.2, dt); if (w.intensity < 0.03) { w.precip = tg.precip; } }
    else w.intensity = damp(w.intensity, tg.intensity, 1.5, dt);
    w.fog = damp(w.fog, tg.fog, 1.4, dt); w.clouds = damp(w.clouds, tg.clouds, 1.6, dt); w.wind = damp(w.wind, tg.wind, 1.2, dt); w.thunder = tg.thunder;
    this.gustVal = Math.max(0, this.gustVal - dt * 0.38);
    const pmap = this.theme.precipMap;
    env.precipKind = w.intensity < 0.03 ? 'none' : (pmap[w.precip] || w.precip); env.precipI = w.intensity;
    env.thunder = w.thunder && w.intensity > 0.3; env.clouds = w.clouds; env.fog = w.fog; env.cloudColor = this.cloudDay;
    env.wind = clamp(w.wind * 0.85 + this.gustVal * 1.1, 0, 1.4);

    // lightning
    if (env.thunder) {
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) { this.flash = 1; this.nextFlash = rnd(5, 12); setTimeout(() => { for (const c of this.characters) if (!c.hidden && Math.random() < 0.45) c.brain.reactTo('startle'); }, 350); this.emit('lightning'); }
    }
    this.flash = Math.max(0, this.flash - dt * 3.2); env.flash = this.flash;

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

    // viewer presence behaviours
    const v = env.viewer;
    if (v.present && !this._viewerWas) { this._viewerT = 0.7; this._kidShown = false; }
    this._viewerWas = v.present;
    if (v.present) {
      this._viewerT -= dt;
      if (this._viewerT <= 0) {
        const pool = this.characters.filter((c) => !c.hidden && !c.dragged && c.brain.state !== 'react');
        if (pool.length) {
          const c = pick(pool);
          if (v.audience === 'kid') { c.brain.reactTo(this._kidShown ? 'wave' : 'cheer', { kidAudience: true }); this._kidShown = true; }
          else c.brain.reactTo(Math.random() < 0.7 ? 'wave' : 'bow');
        }
        this._viewerT = rnd(8, 14);
      }
    }

    // parallax + selection timeout
    this.view.px = damp(this.view.px, this.view.tx, 5, dt); this.view.py = damp(this.view.py, this.view.ty, 5, dt);
    if (this.selected) { this._selT -= dt; if (this._selT <= 0) this.select(null); }

    this.theme.update(dt, env);
    this._projectiles(dt);
    this.fx.update(dt, { ...env, bounds: this.theme.bounds, splashZones: this.theme.splashZones });
    for (const c of this.characters) c.brain.update(dt);
    for (const c of this.characters) c.update(dt, this.camYaw);

    this._camera(); this._light(dt);
  }

  _camera() {
    const vw = this.theme.view;
    if (vw) { // shadow box: head-coupled off-axis projection - the camera moves with the viewer's head but the bezel stays a perfect rectangle
      const cx = vw.pos[0] + this.view.px * vw.parallax[0], cy = vw.pos[1] - this.view.py * vw.parallax[1], cz = vw.pos[2];
      this.camera.position.set(cx, cy + (this.q ? Math.sin(this.t * 71) * 0.02 * this.env.quake : 0), cz);
      this.camera.quaternion.identity(); this.camera.updateMatrixWorld(true);
      this.camera.updateProjectionMatrix();
      const P = this.camera.projectionMatrix.elements, D = cz - vw.target[2];
      P[8] = P[0] * (vw.target[0] - cx) / D; P[9] = P[5] * (vw.target[1] - cy) / D;
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
      this.camYaw = 0; return;
    }
    const A = (45 + this.view.px * 9) * DEG, E = (33 - this.view.py * 3.5) * DEG, R = 60;
    this.camYaw = A;
    const t = this.camTarget;
    this.camera.position.set(t.x + R * Math.cos(E) * Math.sin(A), t.y + R * Math.sin(E), t.z + R * Math.cos(E) * Math.cos(A));
    if (this.q) this.camera.position.y += Math.sin(this.t * 71) * 0.03 * this.env.quake;
    this.camera.lookAt(t);
  }

  _light() {
    const d = this.daylight, L = mixLight(d), env = this.env, sky = this.sky;
    const lm = this.theme.lightMul; // per-theme grade: tames the generic hemisphere/env so lit forms keep contrast
    if (lm) { L.hemiI *= lm.hemi; L.sunI *= lm.sun; L.env *= lm.env; if (lm.ground) L.hemiGround.lerp(C(lm.ground), 0.55); }
    // overcast 0..1: cloud cover + precipitation + fog + thunder
    const oc = clamp(env.clouds * 0.5 + env.precipI * 0.6 + env.fog * 0.25 + (env.thunder ? 0.15 : 0), 0, 1);
    this.hemi.color.copy(L.hemiSky); this.hemi.groundColor.copy(L.hemiGround); this.hemi.intensity = L.hemiI * (1 - oc * 0.38) + env.flash * 1.4;
    this.sun.color.copy(L.sun); this.sun.intensity = L.sunI * (1 - oc * 0.9);
    this.fill.intensity = L.fillI * (1 - oc * 0.4);
    this.sun.shadow.intensity = 1 - oc * 0.8; // overcast: shadows soften to a faint ambient hint
    this.scene.environmentIntensity = L.env * (1 - oc * 0.3);
    this.flashLight.intensity = env.flash * 1.6;
    const elev = lerp(7, 22, smoothstep(0.15, 0.95, d)), flip = d < 0.35 ? 1 : -1; // moon from the other side
    if (this.theme.sunPos) { const sp = this.theme.sunPos(d); this.sun.position.set(sp[0], sp[1], sp[2]).normalize().multiplyScalar(40).add(this.sun.target.position); }
    else this.sun.position.set(-9 * flip, elev, -7 * (d < 0.35 ? -0.6 : 1)).normalize().multiplyScalar(40);
    this.renderer.toneMappingExposure = L.exposure * (1 - env.night * 0.12);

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
    this.renderer.domElement.style.filter = oc > 0.02 ? `saturate(${(1 - oc * 0.55).toFixed(3)}) brightness(${(1 - oc * 0.16).toFixed(3)}) contrast(${(1 - oc * 0.06).toFixed(3)})` : '';
    env.overcast = oc;
    // fog is real scene fog (depth-based on the orthographic camera, ~60 units from the eye), tinted to the sky
    const fg = this.scene.fog;
    const fr = this.theme.fogRange || { n0: 400, f0: 800, n1: 40, f1: 76 }, fk = Math.min(1, env.fog * 1.1);
    fg.color.copy(bot); fg.near = lerp(fr.n0, fr.n1, fk); fg.far = lerp(fr.f0, fr.f1, fk);
  }

  render() { this.renderer.render(this.scene, this.camera); }

  // ---------------------------------------------------------------- pointer: click to select/poke, drag to carry, tap ground to send
  select(ch) {
    if (this.selected) this.selected.setSelected(false);
    this.selected = ch; if (ch) { ch.setSelected(true); this._selT = 9; }
  }

  attachPointer(el) {
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), pt = new THREE.Vector3();
    let drag = null;
    const aim = (e) => { const r = el.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, this.camera); };
    const hitChar = () => { const h = ray.intersectObjects(this.characters.filter((c) => !c.hidden).map((c) => c.hitMesh), false); return h.length ? h[0].object.userData.character : null; };
    el.addEventListener('pointerdown', (e) => {
      aim(e); const c = hitChar();
      if (c) { drag = { c, x: e.clientX, y: e.clientY, moved: false }; el.setPointerCapture(e.pointerId); return; }
      if (this.selected && ray.ray.intersectPlane(plane, pt)) {
        const p = { x: pt.x, z: pt.z };
        if (this.free(p)) { this.selected.brain.command(p.x, p.z); this.emit('command', { name: this.selected.name }); }
      }
    });
    el.addEventListener('pointermove', (e) => {
      aim(e);
      if (!drag) { el.style.cursor = hitChar() ? 'grab' : 'default'; return; }
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) {
        drag.moved = true; drag.c.dragged = true; this.release(drag.c); drag.c.holdItem(null); drag.c.say('!', 1.2); el.style.cursor = 'grabbing';
      }
      if (drag.moved && ray.ray.intersectPlane(plane, pt)) {
        const b = this.theme.bounds; drag.c.root.position.set(clamp(pt.x, b.minX + 0.2, b.maxX - 0.2), 0.8, clamp(pt.z, b.minZ + 0.2, b.maxZ - 0.2));
      }
    });
    const up = () => {
      if (!drag) return; const { c, moved } = drag; drag = null; el.style.cursor = 'default';
      if (moved) {
        c.dragged = false; this.resolve(c.root.position, 0.2); c.squash = 1; c.brain.afterDrop(); c.say('heart', 1.4);
        this.emit('drop', { name: c.name });
      } else { this.select(this.selected === c ? null : c); c.brain.reactTo('poke'); this.emit('poke', { name: c.name }); }
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  snapshot() {
    return {
      theme: this.themeId, daylight: +this.daylight.toFixed(2), weather: { ...this.weather }, env: { precipKind: this.env.precipKind, precipI: +this.env.precipI.toFixed(2), wind: +this.env.wind.toFixed(2), thunder: this.env.thunder, quake: +this.env.quake.toFixed(2) },
      fireLit: this.theme.props.fire?.lit, viewer: { ...this.env.viewer },
      chars: this.characters.map((c) => ({ name: c.name, x: +c.x.toFixed(2), z: +c.z.toFixed(2), pose: c.pose, state: c.brain.state, task: c.brain.task?.id || null, micro: c.brain.micro?.def.id || null, visible: c.root.visible, hidden: c.hidden, where: c.brain.hiddenKind })),
    };
  }
}
