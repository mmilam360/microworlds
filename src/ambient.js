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
      minTravel: 0.5,         // at least half the frame, not a nearby head/shoulder shift
      minSpeed: 1,            // frame-widths per second: ordinary walk-bys stay a breeze
      minEnergy: 0.035,       // fraction of pixels changing (a body, not sensor noise)
      egoCover: 0.7,          // when this much of the picture changes at once the CAMERA moved (a phone in a hand, a bumped frame), not a person
      breezeDead: 0.02,       // below this much motion the air is still
      breezeGain: 0.7, breezeMax: 0.15,
      gustCooldownMs: 2400,
      noiseCooldownMs: 3200,
      thumpCooldownMs: 120000,
      noiseOverDb: 18,        // a bang must be at least this many dB above the room's own noise floor...
      noiseRiseDb: 14,        // ...and have risen at least this fast (dB within ~300 ms)
      thumpOverDb: 24,        // a heavy thump: much louder AND mostly low-frequency
      minDb: -52,             // never trigger on digital silence (anything quieter than this is mic hiss)
      ...opts,
    };
    this.hist = [];           // motion: {t, cx, e}
    this.ahist = [];          // sound:  {t, db}   (kept apart: one shared list made every clap during movement read as NaN and vanish)
    this.lastGust = -1e9; this.lastNoise = -1e9; this.lastThump = -1e9;
    this.energy = 0;          // smoothed motion energy
    this.breeze = 0;          // 0..0.5, continuous
    this.floorDb = null;      // the room's own noise floor, in dBFS (adaptive: falls fast, rises very slowly)
    this.level = 0;           // current loudness above the floor, 0..1 (for display / debugging)
    this.prevAudioT = null;
    this.avgOver = 0;         // slow average of "how far above the floor the room is" -> lively
    this.lively = 0;          // 0..1
  }

  /** m = { energy, cx, cover } (cx null when nothing moved); returns [{type:'gust', level, dir}] */
  pushMotion(t, m) {
    const o = this.o, out = [];
    const ego = (m.cover ?? 0) >= o.egoCover;              // the whole picture moved together: that is the camera, so it is no wind at all
    const e = m.cx == null || ego ? 0 : m.energy;
    if (ego) this.hist.length = 0;
    this.energy += (e - this.energy) * 0.15;
    this.breeze = clamp((this.energy - o.breezeDead) * o.breezeGain, 0, o.breezeMax);
    if (m.cx != null && e >= o.minEnergy) this.hist.push({ t, cx: m.cx, e });
    while (this.hist.length && t - this.hist[0].t > o.windowMs) this.hist.shift();
    if (t - this.lastGust < o.gustCooldownMs || this.hist.length < 4) return out;

    const first = this.hist[0], last = this.hist[this.hist.length - 1];
    const travel = last.cx - first.cx;
    // net travel must be consistent: most steps go the same way (an oscillating hand fails this)
    let same = 0, steps = 0;
    for (let i = 1; i < this.hist.length; i++) { const d = this.hist[i].cx - this.hist[i - 1].cx; if (Math.abs(d) > 0.004) { steps++; if (Math.sign(d) === Math.sign(travel)) same++; } }
    const consistent = steps >= 3 && same / steps >= 0.75;
    const speed = Math.abs(travel) / ((last.t - first.t) / 1000 || 1); // frame-widths per second
    if (Math.abs(travel) >= o.minTravel && speed >= o.minSpeed && consistent) {
      const peakE = Math.max(...this.hist.map((h) => h.e));
      const level = clamp(0.35 + (speed - 0.45) * 0.9 + peakE * 1.6, 0.3, 1.45);
      this.lastGust = t; this.hist.length = 0;
      out.push({ type: 'gust', level, dir: Math.sign(travel) });
    }
    return out;
  }

  /**
   * a = { level: linear RMS 0..1 of the waveform, low: share (0..1) of the energy below ~180 Hz }.
   * Everything is judged in dB relative to the room's own noise floor, so it works the same in a silent flat and a noisy
   * kitchen, and does not depend on how loud the microphone happens to be.
   * Returns [{type:'noise'|'thump', level}].
   */
  pushAudio(t, a) {
    const o = this.o, out = [];
    const dt = this.prevAudioT == null ? 0.05 : clamp((t - this.prevAudioT) / 1000, 0.005, 1); this.prevAudioT = t;
    // The frame may be playing sound of its own (footsteps, crackle, chimes). `a.self` is the linear RMS of what it is playing right now.
    // Speaker -> air -> microphone adds a fraction of that power to what the mic hears, so subtract a (deliberately generous) estimate of it:
    // the coupling is learned as the SMALLEST mic/self power ratio seen (it can only be that small if the room was quiet), starts cautious
    // (0.3) and may drift up slowly. The playback level is peak-held ~150 ms because air and buffers delay it. With no self sound, nothing changes.
    this.selfHold = Math.max(a.self ?? 0, (this.selfHold ?? 0) * Math.exp(-dt / 0.15));
    const selfPow = this.selfHold * this.selfHold, micPow = a.level * a.level;
    if ((a.self ?? 0) > 0.004) { const r = micPow / ((a.self) * (a.self)); this.coupling = this.coupling == null ? Math.min(0.3, r) : Math.min(this.coupling * (1 + dt * 0.02), r); this.coupling = clamp(this.coupling, 0.002, 0.5); }
    const echo = selfPow > 1e-9 ? (this.coupling ?? 0.3) * selfPow * 1.6 : 0;
    const level = echo ? Math.sqrt(Math.max(micPow - echo, 1e-10)) : a.level;
    const db = 20 * Math.log10(Math.max(level, 1e-5));
    if (this.floorDb == null) this.floorDb = db;
    const tau = db < this.floorDb ? 1.5 : 400;                       // seconds: follows a quieter room quickly, a louder one very slowly
    this.floorDb = clamp(this.floorDb + (db - this.floorDb) * (1 - Math.exp(-dt / tau)), -78, -34);
    const over = db - this.floorDb;
    this.level = clamp(over / 30, 0, 1);
    // how far this moment rose above the previous ~300 ms
    this.ahist.push({ t, db }); while (this.ahist.length && t - this.ahist[0].t > 420) this.ahist.shift();
    let prevMin = db; for (const h of this.ahist) if (t - h.t >= 60) prevMin = Math.min(prevMin, h.db);
    const rise = db - prevMin;
    // sustained loudness over the floor = a lively room (music, a party, company)
    this.avgOver += (clamp(over, 0, 30) / 30 - this.avgOver) * (1 - Math.exp(-dt / 25));
    this.lively = clamp((this.avgOver - 0.2) / 0.4, 0, 1);

    if (over >= o.noiseOverDb && rise >= o.noiseRiseDb && db > o.minDb && t - this.lastNoise > o.noiseCooldownMs) {
      this.lastNoise = t; out.push({ type: 'noise', level: clamp((over - o.noiseOverDb) / 24 + 0.35, 0.3, 1) });
      if ((a.low ?? 0) > 0.45 && over >= o.thumpOverDb && t - this.lastThump > o.thumpCooldownMs) { this.lastThump = t; out.push({ type: 'thump', level: clamp((over - o.thumpOverDb) / 20 + 0.45, 0.45, 1) }); }
    }
    return out;
  }
}
