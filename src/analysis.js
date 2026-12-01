// Pure signal processing for the Microworlds sensors. No DOM, no three.js —
// everything here is unit-tested in Node (tests/analysis.test.js) and then
// driven by real webcam/mic frames in the browser (sensors.js).

export function lumaFromRGBA(rgba, w, h, out) {
  const n = w * h;
  out = out || new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) out[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return out;
}

/** Frame-differencing motion analysis on a small grayscale frame. */
export class MotionAnalyzer {
  constructor(w, h, { threshold = 22, minEnergy = 0.004 } = {}) {
    this.w = w; this.h = h; this.threshold = threshold; this.minEnergy = minEnergy;
    this.prev = null;
  }
  analyze(luma) {
    const { w, h } = this;
    const n = w * h;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += luma[i];
    const brightness = sum / n;
    if (!this.prev) {
      this.prev = Uint8Array.from(luma);
      return { energy: 0, cx: null, cy: null, top: null, brightness };
    }
    const prev = this.prev;
    let count = 0, sx = 0, sy = 0, top = h;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        const d = luma[i] - prev[i];
        if ((d < 0 ? -d : d) > this.threshold) {
          count++; sx += x; sy += y;
          if (y < top) top = y;
        }
        prev[i] = luma[i];
      }
    }
    const energy = count / n;
    if (energy < this.minEnergy) return { energy: 0, cx: null, cy: null, top: null, brightness };
    return { energy, cx: sx / count / (w - 1), cy: sy / count / (h - 1), top: top / (h - 1), brightness };
  }
}

/**
 * Turns a stream of motion samples into discrete gestures:
 *   jump  — centroid goes up then comes back down, mostly vertical
 *   wave  — centroid oscillates horizontally (>= 3 reversals)
 *   burst — sudden large motion out of stillness (a quick movement / startle)
 * Times are in milliseconds.
 */
export class GestureDetector {
  constructor(opts = {}) {
    this.o = {
      windowMs: 900, minEnergy: 0.01,
      jumpAmp: 0.07, jumpMinEnergy: 0.02,
      waveReversals: 3, waveRange: 0.06, waveStep: 0.008,
      burstEnergy: 0.14, burstFromBelow: 0.05,
      cooldownMs: 1500, burstCooldownMs: 1200,
      ...opts,
    };
    this.hist = [];
    this.lastEnergy = 0;
    this.lastGestureAt = -1e9;
    this.lastBurstAt = -1e9;
  }
  push(t, m) {
    const o = this.o, out = [];
    // burst: big jump in energy out of near-stillness
    if (m.energy >= o.burstEnergy && this.lastEnergy <= o.burstFromBelow && t - this.lastBurstAt > o.burstCooldownMs) {
      this.lastBurstAt = t;
      out.push({ type: 'burst', energy: m.energy });
    }
    this.lastEnergy = m.energy;

    if (m.cx != null && m.energy >= o.minEnergy) this.hist.push({ t, cx: m.cx, cy: m.cy, e: m.energy });
    while (this.hist.length && t - this.hist[0].t > o.windowMs) this.hist.shift();
    if (t - this.lastGestureAt < o.cooldownMs) return out;

    const jump = this._jump(), wave = jump ? null : this._wave();
    if (jump) { this.lastGestureAt = t; this.hist.length = 0; out.push(jump); }
    else if (wave) { this.lastGestureAt = t; this.hist.length = 0; out.push(wave); }
    return out;
  }
  _jump() {
    const h = this.hist, o = this.o;
    if (h.length < 5) return null;
    let peak = 0;
    for (let i = 1; i < h.length; i++) if (h[i].cy < h[peak].cy) peak = i;
    if (peak < 1 || peak > h.length - 2) return null; // peak must be interior: up THEN down
    const start = h[0].cy, end = h[h.length - 1].cy, top = h[peak].cy;
    const amp = Math.min(start - top, end - top);
    if (amp < o.jumpAmp) return null;
    let minX = 1, maxX = 0, eSum = 0;
    for (const s of h) { if (s.cx < minX) minX = s.cx; if (s.cx > maxX) maxX = s.cx; eSum += s.e; }
    if (eSum / h.length < o.jumpMinEnergy) return null;
    if (maxX - minX > amp * 1.6) return null; // mostly vertical, not a wave/walk
    return { type: 'jump', amp };
  }
  _wave() {
    const h = this.hist, o = this.o;
    if (h.length < 6) return null;
    let rev = 0, dir = 0, minX = 1, maxX = 0, minY = 1, maxY = 0;
    for (let i = 1; i < h.length; i++) {
      const dx = h[i].cx - h[i - 1].cx;
      if (h[i].cx < minX) minX = h[i].cx; if (h[i].cx > maxX) maxX = h[i].cx;
      if (h[i].cy < minY) minY = h[i].cy; if (h[i].cy > maxY) maxY = h[i].cy;
      if (Math.abs(dx) < o.waveStep) continue;
      const d = dx > 0 ? 1 : -1;
      if (dir !== 0 && d !== dir) rev++;
      dir = d;
    }
    const range = maxX - minX;
    if (rev >= o.waveReversals && range >= o.waveRange && (maxY - minY) <= range * 1.3) return { type: 'wave', reversals: rev, range };
    return null;
  }
}

/** Room lights on/off from mean webcam brightness, with hysteresis + dwell. */
export class LightSensor {
  constructor({ offLevel = 38, onLevel = 58, dwellMs = 900 } = {}) {
    this.offLevel = offLevel; this.onLevel = onLevel; this.dwellMs = dwellMs;
    this.lightsOn = true; this._since = null; this.smooth = null;
  }
  update(t, brightness) {
    this.smooth = this.smooth == null ? brightness : this.smooth * 0.8 + brightness * 0.2;
    const want = this.lightsOn ? this.smooth < this.offLevel : this.smooth > this.onLevel;
    if (!want) { this._since = null; return null; }
    if (this._since == null) this._since = t;
    if (t - this._since >= this.dwellMs) {
      this.lightsOn = !this.lightsOn; this._since = null;
      return { lightsOn: this.lightsOn, brightness: this.smooth };
    }
    return null;
  }
}

function bandMean(bytes, binHz, f0, f1) {
  const a = Math.max(0, Math.floor(f0 / binHz)), b = Math.min(bytes.length - 1, Math.ceil(f1 / binHz));
  let s = 0, n = 0;
  for (let i = a; i <= b; i++) { s += bytes[i]; n++; }
  return n ? s / n : 0;
}
function peakiness(bytes, binHz, f0, f1) {
  const a = Math.max(0, Math.floor(f0 / binHz)), b = Math.min(bytes.length - 1, Math.ceil(f1 / binHz));
  let s = 0, n = 0, pk = 0;
  for (let i = a; i <= b; i++) { s += bytes[i]; n++; if (bytes[i] > pk) pk = bytes[i]; }
  const mean = n ? s / n : 0;
  return mean > 1 ? pk / mean : 0;
}

/**
 * "Blowing on the frame" from an AnalyserNode byte spectrum (getByteFrequencyData).
 * Wind noise on a mic = loud broadband rumble weighted to LOW frequencies with no
 * harmonic peaks. Speech/music have strong mid-band harmonics (peaky); claps are
 * too short. Needs the mic opened with noiseSuppression/echoCancellation OFF.
 */
export class BlowDetector {
  constructor({ sensitivity = 1, minMs = 140, releaseMs = 260 } = {}) {
    this.sensitivity = sensitivity; this.minMs = minMs; this.releaseMs = releaseMs;
    this.level = 0; this.active = false; this._onset = null; this._lastBlow = -1e9; this._fired = false;
  }
  features(bytes, sampleRate) {
    const binHz = sampleRate / (bytes.length * 2);
    return {
      low: bandMean(bytes, binHz, 30, 280),
      mid: bandMean(bytes, binHz, 500, 3500),
      peaky: peakiness(bytes, binHz, 80, 1500),
    };
  }
  update(t, bytes, sampleRate) {
    const f = this.features(bytes, sampleRate);
    const thr = 150 / this.sensitivity;
    const isBlow = f.low >= thr && f.low > f.mid * 1.1 && f.peaky < 2.4;
    let fired = null;
    if (isBlow) {
      this._lastBlow = t;
      if (this._onset == null) this._onset = t;
      if (!this._fired && t - this._onset >= this.minMs) { this._fired = true; this.active = true; fired = true; }
    } else {
      this._onset = null;
      if (this.active && t - this._lastBlow > this.releaseMs) { this.active = false; this._fired = false; }
      if (!this.active) this._fired = false;
    }
    const raw = isBlow ? Math.min(1, Math.max(0, (f.low - thr) / (255 - thr)) + 0.25) : 0;
    this.level = this.active ? this.level * 0.7 + raw * 0.3 : this.level * 0.8;
    return { level: this.level, active: this.active, fired: !!fired, features: f };
  }
}

/** Experimental audience-size guess from where the face sits in a wall-mounted camera frame. */
export function estimateAudience(face, { kidFaceY = 0.62 } = {}) {
  if (!face) return 'unknown';
  return face.cy > kidFaceY ? 'kid' : 'adult';
}
