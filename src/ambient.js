// Turns raw room sensing into PHYSICAL forces on the little world. Nothing here recognises a gesture or a command:
// the frame only reacts to what the environment does to it, the way a real object on a wall would.
//
//   motion  -> a body moving fast across the sensor pushes air: a directional GUST (direction = which way you moved);
//              ordinary movement around the room is just a faint breeze. Waving hands, jumping and pacing in place move no
//              net distance, so they never gust.
//   sound   -> a sudden loud noise (door slam, clap, bark) STARTLES; a heavy low thump is a rare small TREMOR;
//              sustained room noise (music, a party) makes the world lively.
//   light   -> handled elsewhere (day/night).
//
// Pure logic, no DOM: unit-tested in tests/ambient.test.js.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class AmbientMapper {
  constructor(opts = {}) {
    this.o = {
      windowMs: 650,          // how far back we measure net travel of the moving mass
      minTravel: 0.3,         // fraction of the frame width crossed within the window
      minEnergy: 0.025,       // fraction of pixels changing (a body, not sensor noise)
      gustCooldownMs: 2400,
      noiseCooldownMs: 3200,
      thumpCooldownMs: 120000,
      noiseRise: 0.2,         // absolute level jump over the adaptive floor
      thumpRise: 0.5,
      ...opts,
    };
    this.hist = [];           // {t, cx, e}
    this.lastGust = -1e9; this.lastNoise = -1e9; this.lastThump = -1e9;
    this.energy = 0;          // smoothed motion energy
    this.breeze = 0;          // 0..0.5, continuous
    this.floor = 0.02;        // adaptive noise floor of the room
    this.level = 0;           // smoothed sound level
    this.prevLevel = 0; this.prevAudioT = null;
    this.avg = 0;             // slow average above the floor -> lively
    this.lively = 0;          // 0..1
  }

  /** m = { energy, cx } (cx null when nothing moved); returns [{type:'gust', level, dir}] */
  pushMotion(t, m) {
    const o = this.o, out = [];
    const e = m.cx == null ? 0 : m.energy;
    this.energy += (e - this.energy) * 0.3;
    this.breeze = clamp(this.energy * 2.2, 0, 0.5);
    if (m.cx != null && e >= o.minEnergy) this.hist.push({ t, cx: m.cx, e });
    while (this.hist.length && t - this.hist[0].t > o.windowMs) this.hist.shift();
    if (t - this.lastGust < o.gustCooldownMs || this.hist.length < 4) return out;

    const first = this.hist[0], last = this.hist[this.hist.length - 1];
    const travel = last.cx - first.cx;
    // net travel must be consistent: most steps go the same way (an oscillating hand fails this)
    let same = 0, steps = 0;
    for (let i = 1; i < this.hist.length; i++) { const d = this.hist[i].cx - this.hist[i - 1].cx; if (Math.abs(d) > 0.004) { steps++; if (Math.sign(d) === Math.sign(travel)) same++; } }
    const consistent = steps >= 3 && same / steps >= 0.75;
    if (Math.abs(travel) >= o.minTravel && consistent) {
      const peakE = Math.max(...this.hist.map((h) => h.e));
      const speed = Math.abs(travel) / ((last.t - first.t) / 1000 || 1);            // frame-widths per second
      const level = clamp(0.35 + (speed - 0.45) * 0.9 + peakE * 1.6, 0.3, 1.45);
      this.lastGust = t; this.hist.length = 0;
      out.push({ type: 'gust', level, dir: Math.sign(travel) });
    }
    return out;
  }

  /** a = { level } overall loudness 0..1 (RMS), low = optional low-band loudness 0..1; returns [{type:'noise'|'thump', level}] */
  pushAudio(t, a) {
    const o = this.o, out = [];
    const L = a.level;
    this.level += (L - this.level) * 0.5;
    const dt = this.prevAudioT == null ? 0.05 : Math.max(0.01, (t - this.prevAudioT) / 1000);
    const rise = (L - this.prevLevel) / dt;                                          // level units per second
    this.prevLevel = L; this.prevAudioT = t;
    const over = L - this.floor;
    // adaptive floor: tracks the room's ambient loudness, ignores spikes
    // fast down (the room got quieter), very slow up (~20 min), so a party stays a party instead of becoming the new normal
    if (L < this.floor) this.floor += (L - this.floor) * 0.01; else this.floor += (L - this.floor) * 0.00005;
    this.floor = clamp(this.floor, 0.005, 0.4);
    // sustained loudness over the floor = a lively room
    this.avg += (clamp(L - this.floor, 0, 1) - this.avg) * 0.0035;
    this.lively = clamp((this.avg - 0.03) / 0.16, 0, 1);

    if (over > o.noiseRise && rise > 1.2 && t - this.lastNoise > o.noiseCooldownMs) {
      this.lastNoise = t; out.push({ type: 'noise', level: clamp(over * 1.6, 0.3, 1) });
      if ((a.low ?? 0) > 0.45 && over > o.thumpRise && t - this.lastThump > o.thumpCooldownMs) { this.lastThump = t; out.push({ type: 'thump', level: clamp(over, 0.4, 1) }); }
    }
    return out;
  }
}
