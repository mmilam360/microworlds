// World-space lightning & thunder system:
//   - Stateful storm cadence (clusters + irregular 12-115s gaps, thunderstorm only, never periodic)
//   - Three strike types: distant sheet glow, mid-distance forked bolt behind hills/trees, rare near strike
//   - Hard photosensitivity limiter: max 3 flashes in any 1.0-second sliding window, bounded luminance lift, cool blue-white tint
//   - Single-draw-call branching world-space ribbon bolt depth-tested against the baked Victorian depth map
import * as THREE from 'three';
import { clamp } from './shapes.js';
import { makeRng } from './rainstate.js';

const SPEED_OF_SOUND = 343; // m/s
const MAX_FLASHES_PER_SEC = 3; // hard wall-display photosensitivity ceiling

/**
 * Pure lightning state machine (no WebGL required; directly unit-testable).
 */
export class LightningStorm {
  constructor({ seed = null } = {}) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.t = 0;
    this.enabled = true;
    this._wasThunder = false;
    this._stormAge = 0;
    this._onsetMidDone = false;
    this._clusterLeft = 0;
    this.nextStrikeIn = 999;

    // Sliding 1.0 s window of flash peaks for hard photosensitivity enforcement
    this._flashPeaks = [];

    // Active strike state
    this.active = null; // { kind, t, dur, strokes, boltSeed, x, z, target, distM, delay, boltX, boltY, ... }
    this.skyFlash = 0;
    this.groundFlash = 0;
    this.boltIntensity = 0;
    this.skyX = 0.5;   // screen UV x of cloud glow center (0..1)
    this.skyY = 0.88;  // screen UV y of cloud glow center (0..1, top=1)
    this.lastStrike = null;
    this.strikeCount = 0;
    this.suppressedCount = 0;
  }

  _rnd(a, b) { return a + this.rng() * (b - a); }

  setSeed(seed) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this._wasThunder = false;
    this._stormAge = 0;
    this._onsetMidDone = false;
    this._clusterLeft = 0;
    this.nextStrikeIn = 999;
    this._flashPeaks.length = 0;
    this.active = null;
    this.skyFlash = 0;
    this.groundFlash = 0;
    this.boltIntensity = 0;
  }

  setEnabled(v) { this.enabled = !!v; }

  /** Count flash peaks in the trailing 1.0 s window and prune older timestamps. */
  flashesInLastSecond(now = this.t) {
    const cutoff = now - 1.0;
    while (this._flashPeaks.length && this._flashPeaks[0] < cutoff) this._flashPeaks.shift();
    return this._flashPeaks.length;
  }

  _canFlash(now = this.t) {
    return this.flashesInLastSecond(now) < MAX_FLASHES_PER_SEC;
  }

  _recordFlashPeak(now = this.t) {
    this.flashesInLastSecond(now);
    this._flashPeaks.push(now);
  }

  _scheduleNext(firstInStorm = false) {
    if (firstInStorm) {
      // Initial storm onset: first strike arrives irregularly in 3.5-8.5 s
      this._stormAge = 0;
      this._onsetMidDone = false;
      this._clusterLeft = Math.floor(this._rnd(1, 3.0));
      this.nextStrikeIn = this._rnd(3.5, 8.5);
      return;
    }
    if (!this._onsetMidDone) {
      // Opening build-up stays active with irregular 4.5-9.0 s spacing until a visible forked bolt lands in the 9-26 s window
      this.nextStrikeIn = this._rnd(4.5, 9.0);
      return;
    }
    if (this._clusterLeft > 0) {
      this._clusterLeft--;
      // Within a storm cluster: irregular 4.5-11s spacing
      this.nextStrikeIn = this._rnd(4.5, 11.0);
    } else {
      // Inter-cluster lull: long irregular gap 14-115s, never periodic
      this._clusterLeft = Math.floor(this._rnd(0, 2.8)); // 0..2 follow-ups next cluster
      this.nextStrikeIn = this._rnd(14.0, 115.0);
    }
  }

  /**
   * Trigger a lightning strike immediately (or suppress if it would violate <= 3 flashes / 1 s).
   * kind: 'sheet' | 'mid' | 'near' | null (random weighted)
   * opts: { target?: { x, z }, onStrike?: fn }
   */
  trigger(kind = null, opts = {}) {
    if (!this._canFlash(this.t)) {
      this.suppressedCount++;
      return null;
    }
    let k = kind;
    if (!k) {
      const u = this.rng();
      k = u < 0.44 ? 'sheet' : u < 0.87 ? 'mid' : 'near';
    }
    const target = opts.target || null;

    // World coordinates & distance scaling
    let x, z, distM, dur, skyPeak, groundPeak, nStrokes;
    if (k === 'sheet') {
      x = this._rnd(-62, 62);
      z = this._rnd(-150, -142);
      distM = this._rnd(1500, 2800);
      dur = this._rnd(0.14, 0.24);
      skyPeak = this._rnd(0.20, 0.30);
      groundPeak = this._rnd(0.08, 0.12);
      nStrokes = this.rng() < 0.55 ? 2 : 1;
    } else if (k === 'mid') {
      x = this._rnd(-54, 54);
      z = this._rnd(-150, -134); // behind pine treeline (z_cam 140..180) and in front of sky (220)
      distM = this._rnd(560, 1320);
      dur = this._rnd(0.12, 0.21);
      skyPeak = this._rnd(0.38, 0.48);
      groundPeak = this._rnd(0.27, 0.30);
      nStrokes = this.rng() < 0.6 ? 2 : 3;
    } else {
      // 'near' (rare storm strike or targeted happening strike)
      if (target) {
        x = target.x;
        z = target.z;
        distM = this._rnd(140, 260);
      } else {
        x = this._rnd(-36, 36);
        z = this._rnd(-112, -96); // behind church & town roofs, ahead of far hills
        distM = this._rnd(180, 420);
      }
      dur = this._rnd(0.15, 0.24);
      skyPeak = this._rnd(0.52, 0.64);
      groundPeak = this._rnd(0.30, 0.34); // bounded so full-frame mean luma delta stays <= +35% relative AND of 255
      nStrokes = this.rng() < 0.5 ? 2 : 3;
    }

    // Clamp return strokes so total peaks in this 1 s window NEVER exceed MAX_FLASHES_PER_SEC (3)
    const remainingBudget = Math.max(1, MAX_FLASHES_PER_SEC - this.flashesInLastSecond(this.t));
    nStrokes = Math.min(nStrokes, remainingBudget);

    // Build return-stroke timings within dur (60-240 ms)
    const strokes = [];
    for (let i = 0; i < nStrokes; i++) {
      const at = i === 0 ? 0 : clamp((i / nStrokes) * dur * 0.72 + this._rnd(0.015, 0.035), 0.045, dur - 0.04);
      const amp = i === 0 ? 1.0 : i === 1 ? this._rnd(0.55, 0.82) : this._rnd(0.32, 0.52);
      strokes.push({ at, amp, decay: this._rnd(0.042, 0.072), fired: false });
    }
    strokes[0].fired = true;
    this._recordFlashPeak(this.t);

    const delay = clamp(distM / SPEED_OF_SOUND, 0.38, 8.2);
    const boltSeed = Math.floor(this.rng() * 0x7fffffff) || 1;
    // Approximate screen UV for cloud glow (camera at x=0, z=56, half-width ~31 at z=-10 -> scales with dz/66)
    const dz = Math.max(20, 56 - z);
    const halfW = 31.26 * (dz / 66);
    const screenU = clamp(0.5 + (x / (halfW * 2)), 0.08, 0.92);
    const screenV = k === 'near' && target ? 0.86 : this._rnd(0.84, 0.94);

    const strike = {
      id: ++this.strikeCount,
      kind: k,
      t: 0,
      dur,
      strokes,
      x,
      z,
      target,
      distM: Math.round(distM),
      delay: +delay.toFixed(2),
      skyPeak,
      groundPeak,
      screenU,
      screenV,
      boltSeed,
      hasBolt: k !== 'sheet',
      firedAt: this.t,
    };
    this.active = strike;
    this.lastStrike = strike;
    this.skyX = screenU;
    this.skyY = screenV;
    return strike;
  }

  /**
   * Step storm timer and active flash envelope.
   * Returns newly fired strike object (if any) so World can schedule delayed thunder & villager reactions.
   */
  update(dt, { thunder = false, intensity = 0 } = {}) {
    this.t += dt;
    let fired = null;
    const stormActive = this.enabled && !!thunder && intensity > 0.25;

    if (stormActive) {
      if (!this._wasThunder) {
        this._wasThunder = true;
        this._scheduleNext(true);
      }
      this._stormAge += dt;
      this.nextStrikeIn -= dt;
      if (this.nextStrikeIn <= 0) {
        // Ensure a newly started thunderstorm reliably produces a plate-illuminating forked bolt in the 9-26 s post-onset build-up,
        // then hands off to fully irregular randomized clusters and 14-115 s lulls.
        let forceKind = null;
        if (!this._onsetMidDone && this._stormAge >= 9.0) {
          forceKind = this.rng() < 0.80 ? 'mid' : 'near';
        }
        fired = this.trigger(forceKind);
        if (fired && this._stormAge >= 9.0 && fired.kind !== 'sheet') {
          this._onsetMidDone = true;
        }
        this._scheduleNext(false);
      }
    } else {
      this._wasThunder = false;
      this._stormAge = 0;
      this._onsetMidDone = false;
      this.nextStrikeIn = 999;
    }

    // Evaluate active strike return strokes
    if (this.active) {
      const s = this.active;
      s.t += dt;
      let env = 0;
      for (const st of s.strokes) {
        if (s.t >= st.at) {
          if (!st.fired) {
            if (this._canFlash(this.t)) {
              st.fired = true;
              this._recordFlashPeak(this.t);
            } else {
              // Suppress excess return-stroke peak if 1 s budget is full
              st.fired = true;
              st.amp = 0;
              this.suppressedCount++;
            }
          }
          // Brief 52ms peak hold before exponential decay so both 60fps frames and 50ms sim ticks see the true peak cleanly
          const age = Math.max(0, (s.t - st.at) - 0.052);
          if (st.amp > 0) env = Math.max(env, st.amp * Math.exp(-age / (st.decay * 1.15)));
        }
      }
      // Subtle fade out over tail after dur
      const tailFade = s.t > s.dur ? Math.exp(-(s.t - s.dur) / 0.045) : 1.0;
      const e = clamp(env * tailFade, 0, 1);

      this.skyFlash = e * s.skyPeak;
      this.groundFlash = e * s.groundPeak;
      this.boltIntensity = s.hasBolt ? clamp(e * 1.15, 0, 1) : 0;

      if (s.t > s.dur + 0.16 && e < 0.01) {
        this.active = null;
        this.skyFlash = 0;
        this.groundFlash = 0;
        this.boltIntensity = 0;
      }
    } else {
      this.skyFlash = Math.max(0, this.skyFlash - dt * 10);
      this.groundFlash = Math.max(0, this.groundFlash - dt * 10);
      this.boltIntensity = Math.max(0, this.boltIntensity - dt * 14);
    }

    return fired;
  }

  get state() {
    return {
      boltActive: this.boltIntensity > 0.02,
      kind: this.active?.kind || this.lastStrike?.kind || null,
      skyFlash: this.skyFlash,
      groundFlash: this.groundFlash,
      boltIntensity: this.boltIntensity,
      skyX: this.skyX,
      skyY: this.skyY,
      flashesLastSec: this.flashesInLastSecond(this.t),
      strikeCount: this.strikeCount,
      suppressedCount: this.suppressedCount,
    };
  }
}

// ------------------------------------------------------------------ World-space branching bolt ribbon renderer (1 draw call)
const MAX_SEGS = 320;
const BOLT_VERT = `
attribute float aWidth;
attribute float aWeight;
varying vec2 vUv;
varying float vWeight;
void main() {
  vUv = uv;
  vWeight = aWeight;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const BOLT_FRAG = `
precision highp float;
uniform float uIntensity;
varying vec2 vUv;
varying float vWeight;
void main() {
  float across = abs(vUv.x - 0.5) * 2.0; // 0 at center, 1 at ribbon edge
  float core = exp(-across * across * 26.0);
  float halo = exp(-across * across * 3.8) * 0.55;
  // Taper softly at tip/cloud ends
  float endFade = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.90, vUv.y);
  float glow = (core * 1.15 + halo) * vWeight * uIntensity * endFade;
  if (glow < 0.004) discard;
  // Hot blue-white core -> electric violet-blue corona (never red)
  vec3 col = mix(vec3(0.56, 0.72, 1.0), vec3(0.95, 0.98, 1.0), clamp(core * 1.1, 0.0, 1.0));
  gl_FragColor = vec4(col * glow * 1.65, clamp(glow, 0.0, 1.0));
}`;

export class LightningBoltFX {
  constructor(parent) {
    this.geo = new THREE.BufferGeometry();
    this.posArr = new Float32Array(MAX_SEGS * 4 * 3);
    this.uvArr = new Float32Array(MAX_SEGS * 4 * 2);
    this.weightArr = new Float32Array(MAX_SEGS * 4);
    const idx = new Uint16Array(MAX_SEGS * 6);
    for (let i = 0; i < MAX_SEGS; i++) {
      const b = i * 4, k = i * 6;
      idx[k] = b; idx[k + 1] = b + 1; idx[k + 2] = b + 2;
      idx[k + 3] = b + 2; idx[k + 4] = b + 1; idx[k + 5] = b + 3;
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(this.uvArr, 2));
    this.geo.setAttribute('aWeight', new THREE.BufferAttribute(this.weightArr, 1));
    this.geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geo.setDrawRange(0, 0);

    this.mat = new THREE.ShaderMaterial({
      vertexShader: BOLT_VERT,
      fragmentShader: BOLT_FRAG,
      transparent: true,
      depthTest: true,   // occluded naturally by plate depth (houses, church, clock tower, pine hills)
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
      uniforms: {
        uIntensity: { value: 0 },
      },
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 24;
    parent.add(this.mesh);
    this._builtId = -1;
  }

  /** Build jagged main channel + primary & secondary forks in world space for the given strike. */
  buildForStrike(strike) {
    if (!strike || !strike.hasBolt) {
      this.mesh.visible = false;
      this.geo.setDrawRange(0, 0);
      return;
    }
    this._builtId = strike.id;
    const rng = makeRng(strike.boltSeed);
    const r = (a, b) => a + rng() * (b - a);

    const z = strike.z;
    const dz = Math.max(25, 56 - z);
    const scale = dz / 66; // perspective compensation so mid/far bolts stay crisply readable
    const topY = strike.target ? 34.0 : 17.0 + (1.08 / 3.75 - 0.2027) * dz + 14.0 * scale;
    const botY = strike.target ? 0.08 : Math.max(-2.0, 17.0 + (-0.05 / 3.75 - 0.2027) * dz);
    const x0 = strike.x + (strike.target ? r(-4.5, 4.5) : r(-9.0, 9.0) * scale);
    const x1 = strike.target ? strike.x : strike.x + r(-8.0, 8.0) * scale;

    const segs = []; // { ax, ay, az, bx, by, bz, w, weight, u0, u1 }

    // Recursive jagged polyline builder
    const buildChain = (p0, p1, steps, jitter, baseW, weight, depth) => {
      let pts = [p0, p1];
      let j = jitter;
      for (let iter = 0; iter < steps; iter++) {
        const next = [pts[0]];
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          const mx = (a.x + b.x) * 0.5 + r(-j, j);
          const my = (a.y + b.y) * 0.5 + r(-j * 0.22, j * 0.22);
          const mz = (a.z + b.z) * 0.5 + r(-j * 0.15, j * 0.15);
          next.push({ x: mx, y: my, z: mz }, b);
        }
        pts = next;
        j *= 0.54;
      }
      const n = pts.length - 1;
      for (let i = 0; i < n; i++) {
        const u0 = i / n, u1 = (i + 1) / n;
        const taper = 1.0 - 0.42 * u0;
        segs.push({
          ax: pts[i].x, ay: pts[i].y, az: pts[i].z,
          bx: pts[i + 1].x, by: pts[i + 1].y, bz: pts[i + 1].z,
          w: baseW * taper,
          weight,
          u0: depth === 0 ? 0.1 + u0 * 0.85 : u0,
          u1: depth === 0 ? 0.1 + u1 * 0.85 : u1,
        });
      }
      // Spawn sharp downward forks off interior vertices
      if (depth < 2) {
        const forkN = depth === 0 ? Math.floor(r(4, 7.2)) : Math.floor(r(1, 2.5));
        for (let f = 0; f < forkN; f++) {
          const idx = Math.floor(r(0.12, 0.78) * n);
          const origin = pts[idx];
          const side = (f % 2 === 0 ? 1 : -1) * (rng() < 0.75 ? 1 : -1);
          const span = (p0.y - p1.y) * (depth === 0 ? r(0.24, 0.46) : r(0.14, 0.28));
          const end = {
            x: origin.x + side * span * r(0.28, 0.62),
            y: origin.y - span * r(0.75, 0.96),
            z: origin.z + r(-1.2, 1.2),
          };
          buildChain(origin, end, depth === 0 ? 3 : 2, jitter * 0.46, baseW * (depth === 0 ? 0.52 : 0.38), weight * (depth === 0 ? 0.62 : 0.44), depth + 1);
        }
      }
    };

    const trunkW = (strike.kind === 'near' ? 0.36 : 0.32) * scale;
    const jitter = (strike.kind === 'near' ? 2.4 : 3.2) * scale;
    buildChain(
      { x: x0, y: topY, z: z },
      { x: x1, y: botY, z: z },
      5, // 32 sharp lightning kinks along main channel
      jitter,
      trunkW,
      1.0,
      0
    );

    // Emit camera-facing quads (camera sits at (0, 17, 56), looking along -Z, so screen-plane perp is in XY)
    const count = Math.min(MAX_SEGS, segs.length);
    for (let i = 0; i < count; i++) {
      const s = segs[i];
      let dx = s.bx - s.ax, dy = s.by - s.ay;
      const len = Math.hypot(dx, dy) || 1;
      // Perpendicular in XY plane
      const px = (-dy / len) * s.w;
      const py = (dx / len) * s.w;

      const vb = i * 4 * 3;
      // v0 (a - p), v1 (a + p), v2 (b - p), v3 (b + p)
      this.posArr[vb]     = s.ax - px; this.posArr[vb + 1]  = s.ay - py; this.posArr[vb + 2]  = s.az;
      this.posArr[vb + 3] = s.ax + px; this.posArr[vb + 4]  = s.ay + py; this.posArr[vb + 5]  = s.az;
      this.posArr[vb + 6] = s.bx - px; this.posArr[vb + 7]  = s.by - py; this.posArr[vb + 8]  = s.bz;
      this.posArr[vb + 9] = s.bx + px; this.posArr[vb + 10] = s.by + py; this.posArr[vb + 11] = s.bz;

      const ub = i * 4 * 2;
      this.uvArr[ub]     = 0; this.uvArr[ub + 1] = s.u0;
      this.uvArr[ub + 2] = 1; this.uvArr[ub + 3] = s.u0;
      this.uvArr[ub + 4] = 0; this.uvArr[ub + 5] = s.u1;
      this.uvArr[ub + 6] = 1; this.uvArr[ub + 7] = s.u1;

      const wb = i * 4;
      this.weightArr[wb] = this.weightArr[wb + 1] = this.weightArr[wb + 2] = this.weightArr[wb + 3] = s.weight;
    }

    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.uv.needsUpdate = true;
    this.geo.attributes.aWeight.needsUpdate = true;
    this.geo.setDrawRange(0, count * 6);
    this.mesh.visible = count > 0;
  }

  sync(storm) {
    const s = storm.active;
    if (s && s.hasBolt && storm.boltIntensity > 0.015) {
      if (this._builtId !== s.id) this.buildForStrike(s);
      this.mat.uniforms.uIntensity.value = storm.boltIntensity;
      this.mesh.visible = true;
    } else {
      this.mat.uniforms.uIntensity.value = 0;
      this.mesh.visible = false;
    }
  }
}
