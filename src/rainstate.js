// Variable rain weather-state machine, sweeping rain curtains, and ground wetness/puddle hysteresis.
// Pure simulation module (no WebGL/DOM required) so unit tests and QA can simulate long storms deterministically.
import { clamp, lerp } from './shapes.js';

/** Mulberry32 deterministic PRNG when seed != null; session-random Math.random otherwise. */
export function makeRng(seed = null) {
  if (seed == null || !Number.isFinite(Number(seed))) return Math.random;
  let a = (Math.floor(Number(seed)) >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Distinct rain regimes. Multipliers modulate the base world.weather.intensity so the storm
 * breathes naturally across minutes while still respecting light vs heavy weather feeds.
 */
export const REGIMES = {
  drizzle:  { iMul: 0.42, iAdd: 0.04, windMul: 0.65, gustAmp: 0.14, dropSize: 0.62, hazeMul: 0.38, curtainAmt: 0.25, dur: [22, 52] },
  steady:   { iMul: 0.92, iAdd: 0.05, windMul: 1.00, gustAmp: 0.26, dropSize: 0.98, hazeMul: 0.72, curtainAmt: 0.55, dur: [20, 48] },
  downpour: { iMul: 1.38, iAdd: 0.14, windMul: 1.28, gustAmp: 0.45, dropSize: 1.34, hazeMul: 1.18, curtainAmt: 0.85, dur: [14, 34] },
  squall:   { iMul: 1.48, iAdd: 0.12, windMul: 1.65, gustAmp: 0.72, dropSize: 1.26, hazeMul: 1.25, curtainAmt: 1.00, dur: [10, 26] },
  lull:     { iMul: 0.30, iAdd: 0.03, windMul: 0.54, gustAmp: 0.22, dropSize: 0.60, hazeMul: 0.32, curtainAmt: 0.22, dur: [10, 22] },
  clearing: { iMul: 0.24, iAdd: 0.03, windMul: 0.60, gustAmp: 0.24, dropSize: 0.68, hazeMul: 0.24, curtainAmt: 0.24, dur: [10, 20] },
};

const REGIME_NAMES = Object.keys(REGIMES);

export class RainStorm {
  constructor({ seed = null } = {}) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.t = 0;
    this.regime = 'steady';
    this.lockedRegime = null;
    this.regimeLeft = 0;
    this.regimeAge = 0;

    // Session-random multi-timescale oscillation phases & frequencies so no two runs repeat
    this._initOscillators();

    // Smoothly tracked outputs
    this.intensity = 0;      // effective instantaneous rain intensity 0..1.35
    this.density = 0;        // effective streak density factor 0..1.25
    this.windBoost = 0;      // extra gust wind speed from squalls/surges
    this.slant = 0;          // coherent horizontal slant speed (m/s, signed by windDir)
    this.dropSize = 1.0;     // 0.55..1.40 drop thickness/length mix
    this.haze = 0;           // 0..1 aerial rain mist factor
    this.gustSurge = 0;      // 0..1 short-term gust surge
    this.sway = 0;           // -1..1 gust sway

    // Wetness & shallow puddles (hysteresis state: ~3-6 min to saturate, ~6-10 min to dry)
    this.wetness = 0;        // 0..1 dampness/darkening/sheen
    this.puddles = 0;        // 0..1 standing low-spot puddle coverage

    // Two sweeping rain curtains traveling across the street in the wind direction
    this.curtains = [
      this._spawnCurtain(-24),
      this._spawnCurtain(14),
    ];

    this._wasRaining = false;
    this._history = new Set();
  }

  _initOscillators() {
    const r = this.rng;
    this._osc = {
      fastF1: 0.42 + r() * 0.38, fastP1: r() * Math.PI * 2,
      fastF2: 0.19 + r() * 0.21, fastP2: r() * Math.PI * 2,
      midF1:  0.055 + r() * 0.045, midP1: r() * Math.PI * 2,
      midF2:  0.028 + r() * 0.025, midP2: r() * Math.PI * 2,
      slowF:  0.011 + r() * 0.011, slowP: r() * Math.PI * 2,
      swayF1: 0.31 + r() * 0.28, swayP1: r() * Math.PI * 2,
      swayF2: 0.12 + r() * 0.14, swayP2: r() * Math.PI * 2,
    };
  }

  _rnd(a, b) { return a + this.rng() * (b - a); }

  _spawnCurtain(xInit = null) {
    return {
      x: xInit ?? this._rnd(-44, 44),
      z: this._rnd(-54, 4),
      width: this._rnd(7.5, 16.0),
      depth: this._rnd(14.0, 28.0),
      speed: this._rnd(3.2, 7.8),
      strength: this._rnd(0.45, 1.0),
      age: 0,
      life: this._rnd(10, 22),
      active: 0,
    };
  }

  setSeed(seed) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this._initOscillators();
    this.t = 0;
    this.regime = 'steady';
    this.lockedRegime = null;
    this.regimeLeft = 0;
    this.regimeAge = 0;
    this.intensity = 0;
    this.density = 0;
    this.windBoost = 0;
    this.slant = 0;
    this.dropSize = 1.0;
    this.haze = 0;
    this.gustSurge = 0;
    this.sway = 0;
    this._wasRaining = false;
    this._history.clear();
    this.curtains = [this._spawnCurtain(-24), this._spawnCurtain(14)];
  }

  setRegime(name, { lock = false } = {}) {
    if (!name) {
      this.lockedRegime = null;
      return;
    }
    if (!REGIMES[name]) return;
    this.regime = name;
    this.lockedRegime = lock ? name : null;
    const d = REGIMES[name].dur;
    this.regimeLeft = this._rnd(d[0], d[1]);
    this.regimeAge = 0;
    this._history.add(name);
  }

  setWetness(v) {
    const w = clamp(Number(v) || 0, 0, 1);
    this.wetness = w;
    this.puddles = clamp((w - 0.18) / 0.82, 0, 1);
  }

  /** Serialize wetness so reload recovers recent rain state without ever getting stuck wet. */
  encode(nowMs = Date.now()) {
    return { w: +this.wetness.toFixed(4), p: +this.puddles.toFixed(4), t: nowMs };
  }

  /** Restore wetness decayed by elapsed wall-clock seconds since save. */
  decode(blob, nowMs = Date.now()) {
    if (!blob || typeof blob !== 'object') return;
    const elapsedSec = Math.max(0, (nowMs - (Number(blob.t) || nowMs)) / 1000);
    // Dry over ~480 s (8 min) when away; after ~20 min it is guaranteed fully dry
    const dryRate = 1 / 480;
    this.wetness = clamp((Number(blob.w) || 0) - elapsedSec * dryRate, 0, 1);
    this.puddles = clamp((Number(blob.p) || 0) - elapsedSec * (dryRate * 1.15), 0, 1);
  }

  /** Pick the next regime weighted by base weather intensity, thunder, and avoiding immediate repeats. */
  _pickRegime(baseI, thunder) {
    const weights = {
      drizzle:  baseI < 0.45 ? 2.6 : baseI < 0.72 ? 1.15 : 0.45,
      steady:   baseI < 0.40 ? 1.5 : 2.2,
      downpour: baseI > 0.72 ? 2.6 : baseI > 0.45 ? 1.35 : 0.35,
      squall:   (thunder ? 2.4 : 1.0) * (baseI > 0.50 ? 1.55 : 0.55),
      lull:     1.05,
      clearing: baseI < 0.55 ? 1.15 : 0.55,
    };
    // Avoid staying in the exact same regime back-to-back so rain visibly evolves
    if (this.regime in weights) weights[this.regime] *= 0.12;
    let total = 0;
    for (const k of REGIME_NAMES) total += weights[k];
    let r = this.rng() * total;
    for (const k of REGIME_NAMES) {
      r -= weights[k];
      if (r <= 0) return k;
    }
    return 'steady';
  }

  /**
   * Step the rain state machine by dt simulated seconds.
   * input: { precipKind, baseI, wind, windDir, thunder, daylight, gustVal }
   */
  update(dt, input) {
    const {
      precipKind = 'none',
      baseI = 0,
      wind = 0.2,
      windDir = 1,
      thunder = false,
      daylight = 1,
      gustVal = 0,
    } = input || {};

    this.t += dt;
    const raining = precipKind === 'rain' && baseI > 0.02;

    if (raining) {
      if (!this._wasRaining) {
        this._wasRaining = true;
        if (!this.lockedRegime) {
          this.regime = this._pickRegime(baseI, thunder);
          const d = REGIMES[this.regime].dur;
          this.regimeLeft = this._rnd(d[0] * 0.65, d[1] * 0.9);
          this.regimeAge = 0;
        }
        this._history.add(this.regime);
      }
      this.regimeAge += dt;
      if (!this.lockedRegime) {
        this.regimeLeft -= dt;
        if (this.regimeLeft <= 0) {
          this.regime = this._pickRegime(baseI, thunder);
          const d = REGIMES[this.regime].dur;
          this.regimeLeft = this._rnd(d[0], d[1]);
          this.regimeAge = 0;
          this._history.add(this.regime);
        }
      }
    } else {
      this._wasRaining = false;
    }

    const reg = REGIMES[this.regime] || REGIMES.steady;
    const o = this._osc, t = this.t;

    // Multi-timescale wander: fast surges (seconds), mid waves (tens of sec), slow swell (minutes)
    const fastWave = 0.5 + 0.30 * Math.sin(t * o.fastF1 + o.fastP1) + 0.20 * Math.sin(t * o.fastF2 + o.fastP2);
    const midWave  = 0.5 + 0.32 * Math.sin(t * o.midF1 + o.midP1) + 0.18 * Math.cos(t * o.midF2 + o.midP2);
    const slowWave = 0.5 + 0.50 * Math.sin(t * o.slowF + o.slowP);
    const swayRaw  = 0.60 * Math.sin(t * o.swayF1 + o.swayP1) + 0.40 * Math.cos(t * o.swayF2 + o.swayP2);

    // Smooth gust surge (peaks sharply in squalls/downpours, gentle in drizzle/lulls)
    const surgeTarget = raining ? clamp(Math.pow(clamp(fastWave, 0, 1), 1.65) * reg.gustAmp + gustVal * 0.65, 0, 1.1) : 0;
    const kSmooth = Math.min(1, dt * 1.4);
    const kSlow = Math.min(1, dt * 0.45);
    this.gustSurge = lerp(this.gustSurge, surgeTarget, Math.min(1, dt * 2.2));
    this.sway = lerp(this.sway, swayRaw, kSmooth);

    // Sweeping rain curtains
    const dir = windDir >= 0 ? 1 : -1;
    let curtainBoost = 0;
    for (const c of this.curtains) {
      c.age += dt;
      const move = (c.speed + wind * 4.5 + this.gustSurge * 5.0) * dir * dt;
      c.x += move;
      const envFade = Math.sin(clamp(c.age / c.life, 0, 1) * Math.PI);
      c.active = raining ? envFade * c.strength * reg.curtainAmt : lerp(c.active, 0, Math.min(1, dt * 2.0));
      if (raining && (c.age >= c.life || (dir > 0 && c.x > 46) || (dir < 0 && c.x < -46))) {
        c.x = dir > 0 ? this._rnd(-46, -26) : this._rnd(26, 46);
        c.z = this._rnd(-56, 6);
        c.width = this._rnd(7.5, 16.5);
        c.depth = this._rnd(14.0, 28.0);
        c.speed = this._rnd(3.2, 8.2);
        c.strength = this._rnd(0.45, 1.0);
        c.age = 0;
        c.life = this._rnd(9, 21);
      }
      // Center-street contribution of this curtain (for scalar telemetry)
      const nearCenter = Math.exp(-((c.x * c.x) / (2 * c.width * c.width)));
      curtainBoost += c.active * nearCenter * 0.22;
    }

    // Effective instantaneous intensity & density
    let targetI = 0, targetDens = 0, targetDrop = 1.0, targetHaze = 0, targetWindBoost = 0;
    if (raining) {
      const waveMod = 0.62 + 0.34 * midWave + 0.18 * slowWave + 0.24 * fastWave + 0.26 * this.gustSurge + curtainBoost;
      targetI = clamp((baseI * reg.iMul + reg.iAdd) * waveMod, 0.08, 1.35);
      targetDens = clamp(targetI * (0.85 + 0.25 * reg.hazeMul), 0.10, 1.25);
      targetDrop = clamp(reg.dropSize * (0.85 + 0.30 * fastWave), 0.50, 1.45);
      targetHaze = clamp(targetI * 0.62 * reg.hazeMul + (thunder ? 0.12 : 0), 0.05, 1.0);
      targetWindBoost = clamp((reg.windMul - 1.0) * wind * 0.5 + this.gustSurge * 0.55, -0.15, 0.65);
    }

    // Responsive enough to show seconds-long gust surges while staying smooth across frames
    const kInt = raining ? Math.min(1, dt * 1.15) : Math.min(1, dt * 2.0);
    this.intensity = lerp(this.intensity, targetI, kInt);
    this.density = lerp(this.density, targetDens, kInt);
    this.dropSize = lerp(this.dropSize, targetDrop, kSlow * 1.4);
    this.haze = lerp(this.haze, targetHaze, kSlow * 1.1);
    this.windBoost = lerp(this.windBoost, targetWindBoost, kSmooth);

    // Coherent wind slant speed (m/s): follows world windDir + gust sway
    const effWind = clamp(wind + this.windBoost + gustVal * 0.85, 0, 1.8);
    const swayAngle = this.sway * (0.35 + this.gustSurge * 0.65);
    const targetSlant = (effWind * 4.8 * windDir) + swayAngle * (1.2 + effWind * 1.6);
    this.slant = lerp(this.slant, targetSlant, Math.min(1, dt * 2.6));

    // Wetness & shallow puddles with real hysteresis:
    // Build: steady rain (I≈0.65) reaches 0.85 wet in ~3.5-4.5 min (240s); downpour faster (~2 min); drizzle slower (~7 min).
    // Dry: after rain stops, dries from 1.0 to 0.0 in ~6-9 min (faster in daytime + wind, slower at night).
    if (raining) {
      const buildRate = (0.0022 + this.intensity * 0.0048); // ~0.0053/s at steady => ~0.85 in 160-200s
      const targetWet = clamp(0.42 + this.intensity * 0.65, 0.35, 1.0);
      if (this.wetness < targetWet) this.wetness = Math.min(targetWet, this.wetness + buildRate * dt);
      else this.wetness = Math.max(targetWet, this.wetness - 0.0005 * dt);

      const puddleRate = 0.0014 + Math.max(0, this.intensity - 0.15) * 0.0038;
      const targetPud = clamp((this.wetness - 0.22) * 1.25 * clamp(0.45 + this.intensity * 0.65, 0.35, 1.0), 0, 1);
      if (this.puddles < targetPud) this.puddles = Math.min(targetPud, this.puddles + puddleRate * dt);
      else this.puddles = Math.max(targetPud, this.puddles - 0.0006 * dt);
    } else {
      // Dry gradually: ~360-540s (6-9 simulated minutes)
      const dryMul = 0.72 + daylight * 0.42 + clamp(wind, 0, 1) * 0.28;
      this.wetness = Math.max(0, this.wetness - (1 / 460) * dryMul * dt);
      this.puddles = Math.max(0, this.puddles - (1 / 380) * dryMul * dt);
    }

    return this.snapshot();
  }

  /** Local curtain density multiplier at world (x, z), used for splash spawning & telemetry. */
  curtainAt(x, z) {
    let m = 1.0;
    for (const c of this.curtains) {
      if (c.active < 0.02) continue;
      const dx = (x - c.x) / c.width, dz = (z - c.z) / c.depth;
      const g = Math.exp(-0.5 * (dx * dx + dz * dz));
      m += g * c.active * 0.75;
    }
    return m;
  }

  snapshot() {
    return {
      regime: this.regime,
      intensity: this.intensity,
      density: this.density,
      slant: this.slant,
      dropSize: this.dropSize,
      haze: this.haze,
      gustSurge: this.gustSurge,
      wetness: this.wetness,
      puddles: this.puddles,
      curtains: this.curtains,
      regimesSeen: Array.from(this._history),
    };
  }
}
