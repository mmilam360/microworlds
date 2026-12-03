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
    const tiles = this._tiles || (this._tiles = new Uint16Array(12)); tiles.fill(0);          // changed pixels per cell of a 4 x 3 grid
    const tw = w / 4, th = h / 3;
    for (let y = 0; y < h; y++) {
      const row = y * w, ty = Math.min(2, (y / th) | 0) * 4;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        const d = luma[i] - prev[i];
        if ((d < 0 ? -d : d) > this.threshold) {
          count++; sx += x; sy += y; tiles[ty + Math.min(3, (x / tw) | 0)]++;
          if (y < top) top = y;
        }
        prev[i] = luma[i];
      }
    }
    const energy = count / n;
    if (energy < this.minEnergy) return { energy: 0, cx: null, cy: null, top: null, brightness, cover: 0 };
    // cover = share of the picture's cells with real change in them. A person is a few cells; the CAMERA moving (a phone in a hand,
    // a bumped frame) changes nearly every cell at once.
    const cellN = (w / 4) * (h / 3); let cells = 0; for (let k = 0; k < 12; k++) if (tiles[k] / cellN > 0.08) cells++;
    return { energy, cx: sx / count / (w - 1), cy: sy / count / (h - 1), top: top / (h - 1), brightness, cover: cells / 12 };
  }
}

/** Mean luma of each cell of a gx x gy grid (row-major). */
export function tileMeans(luma, w, h, gx = 4, gy = 3, out) {
  out = out || new Float32Array(gx * gy); out.fill(0);
  const cw = w / gx, chh = h / gy;
  for (let y = 0; y < h; y++) {
    const ty = Math.min(gy - 1, (y / chh) | 0), row = y * w;
    for (let x = 0; x < w; x++) out[ty * gx + Math.min(gx - 1, (x / cw) | 0)] += luma[row + x];
  }
  const n = (w * h) / (gx * gy);
  for (let i = 0; i < out.length; i++) out[i] /= n;
  return out;
}

/**
 * The instant a lamp is switched: the WHOLE picture brightens (or darkens) together within a frame or two. That is what
 * separates a light switch from a body or a hand passing the lens (which covers one part of the picture first and sweeps
 * across over several frames) and from auto-exposure (smooth, a few percent per frame). Fires on the first frame that
 * shows it, so the world can answer immediately. `update(t, tiles)` -> { dir: +1 | -1, mag: 0..1 } | null
 */
export class LightStepDetector {
  constructor({ ratio = 0.35, share = 0.8, lag = 2, sameMs = 1500, oppositeMs = 2500 } = {}) {
    this.ratio = ratio; this.share = share; this.lag = lag; this.sameMs = sameMs; this.oppositeMs = oppositeMs;
    this.hist = []; this.last = null;
  }
  update(t, tiles) {
    this.hist.push(Float32Array.from(tiles)); if (this.hist.length > this.lag + 1) this.hist.shift();
    if (this.hist.length < 2) return null;
    let best = null;
    for (let k = 0; k < this.hist.length - 1; k++) {                       // against each of the last `lag` frames
      const old = this.hist[k]; let up = 0, down = 0; const logs = [];
      for (let i = 0; i < tiles.length; i++) {
        const r = (tiles[i] + 4) / (old[i] + 4); logs.push(Math.log(r));
        if (r >= 1 + this.ratio) up++; else if (r <= 1 - this.ratio * 0.8) down++;
      }
      const n = tiles.length, dir = up >= n * this.share ? 1 : down >= n * this.share ? -1 : 0;
      if (dir) { logs.sort((a, b) => a - b); best = { dir, mag: Math.min(1, Math.max(0.3, Math.abs(logs[logs.length >> 1]) / Math.log(4))) }; break; }
    }
    if (!best) return null;
    if (this.last && t - this.last.t < (this.last.dir === best.dir ? this.sameMs : this.oppositeMs)) return null; // exposure settling after a switch
    this.last = { t, dir: best.dir }; this.hist.length = 0; this.hist.push(Float32Array.from(tiles));
    return best;
  }
}

/**
 * Room lights on/off from the camera's mean brightness.
 *
 * Why not a plain threshold: webcams auto-expose. When the room goes dark the picture dips for a moment and then the
 * camera brightens it right back, so "brightness < 38" never fires in a real room. Instead this watches for a SUDDEN
 * drop relative to a slow baseline of the lit room and latches "lights off" even if auto-exposure recovers part of
 * the picture. A hand briefly covering the lens recovers fully and is ignored. A cold start in an already-dark room
 * still works through the absolute threshold. Lights-on is a clear rise back toward (or past) the lit baseline.
 */
export class LightSensor {
  constructor({ offLevel = 38, onLevel = 58, dwellMs = 900 } = {}) {
    this.offLevel = offLevel; this.onLevel = onLevel; this.dwellMs = dwellMs;
    this.lightsOn = true; this._since = null; this.smooth = null;
    this.base = null; this.recent = null; this.dipAt = null; this.upSince = null;
    this.offAt = -1e9; this.offBase = null; this.offByAbs = false; this.t0 = null;
  }
  _flip(t, on) {
    this.lightsOn = on; this._since = null; this.dipAt = null; this.upSince = null;
    if (!on) { this.offAt = t; this.offBase = this.base; }
    else this.base = this.recent;
    return { lightsOn: on, brightness: this.recent };
  }
  /** `step` (optional) is a LightStepDetector verdict for this frame: a real switch flips the state at once. */
  update(t, brightness, step = null) {
    if (this.t0 == null) { this.t0 = t; this.base = brightness; }
    if (step && (step.dir > 0) !== this.lightsOn) {                    // a switch: no dwell, and the averages jump with it
      this.smooth = this.recent = brightness; this.offByAbs = false;
      this.settleUntil = t + 1800;                                     // the webcam re-exposes for the new light: judge nothing until it has
      return this._flip(t, step.dir > 0);
    }
    this.smooth = this.smooth == null ? brightness : this.smooth * 0.8 + brightness * 0.2;
    this.recent = this.recent == null ? brightness : this.recent * 0.6 + brightness * 0.4;
    const settling = this.settleUntil != null && t < this.settleUntil;
    if (this.settleUntil != null && !settling) { if (this.lightsOn) this.base = this.recent; this.settleUntil = null; } // the lit room, as exposed now
    const warm = t - this.t0 < 3500 || settling; // exposure is still settling right after the camera opens (or a switch)
    if (this.lightsOn) {
      if (this.recent > this.base * 0.85) this.base += (this.recent - this.base) * 0.004; // the lit room, tracked slowly (never during a dip)
      if (!warm) {
        if (this.recent < this.base * 0.55) { if (this.dipAt == null) this.dipAt = t; }
        else if (this.recent >= this.base * 0.8) this.dipAt = null;
        if (this.dipAt != null && t - this.dipAt >= 1200 && this.recent < this.base * 0.8) { this.offByAbs = false; return this._flip(t, false); }
      }
      if (!warm && this.smooth < this.offLevel) {  // absolute rule: a room that was already dark when the camera opened (judged only once the exposure has settled: a webcam opens black)
        if (this._since == null) this._since = t;
        if (t - this._since >= this.dwellMs) { this.offByAbs = true; return this._flip(t, false); }
      } else this._since = null;
      return null;
    }
    // lights are off: wait for a clear rise
    let rising;
    if (this.offByAbs) rising = this.smooth > this.onLevel;
    else {
      const strong = this.recent >= this.offBase * 1.05 || this.smooth > this.onLevel * 1.6;      // back to (or brighter than) the lit room
      const settled = this.recent >= this.offBase * 0.88 && t - this.offAt > 5000;                    // exposure fully recovered long after the dip
      rising = strong || settled;
    }
    if (!rising) { this.upSince = null; return null; }
    if (this.upSince == null) this.upSince = t;
    return t - this.upSince >= 500 ? this._flip(t, true) : null;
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
