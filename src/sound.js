// The sound of the box: fire crackle, wind that follows the weather, soft footsteps in snow, and a distant chime now and then
// after dark. Entirely synthesized (no files), all through ONE master bus so the room-noise detector can know exactly what the
// frame itself is playing (see AmbientMapper.pushAudio `self`) and never mistake its own footsteps for a clap in the room.
//
// OFF by default. Turn on with ?sound=1 (or localStorage mw-sound=1). It stays quiet at night, and silent until the browser
// lets audio run (a kiosk launched with --autoplay-policy=no-user-gesture-required never needs a tap).
import * as THREE from 'three';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const PENTA = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];      // C major pentatonic: any two chimes sound right together

export class WorldSound {
  constructor(ctx, world, { volume = 0.5 } = {}) {
    this.ctx = ctx; this.w = world; this.volume = volume; this.level = 0; this.t = 0; this.chimeT = 20 + Math.random() * 30; this.crackT = 0.2; this.stepBudget = 0;
    const c = ctx;
    this.master = c.createGain(); this.master.gain.value = 0;
    this.comp = c.createDynamicsCompressor(); this.comp.threshold.value = -24; this.comp.ratio.value = 6; this.comp.attack.value = 0.003; this.comp.release.value = 0.2;
    this.master.connect(this.comp); this.comp.connect(c.destination);
    this.an = c.createAnalyser(); this.an.fftSize = 1024; this.comp.connect(this.an); this._td = new Float32Array(this.an.fftSize);
    // two seconds of noise, looped (brown for rumble, white for crackle and steps)
    const sr = c.sampleRate, mk = (brown) => { const b = c.createBuffer(1, sr * 2, sr), d = b.getChannelData(0); let l = 0; for (let i = 0; i < d.length; i++) { const wn = Math.random() * 2 - 1; l = brown ? (l + 0.02 * wn) / 1.02 : wn; d[i] = brown ? l * 3.5 : wn; } return b; };
    this.white = mk(false); this.brown = mk(true);
    const loop = (buf) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    // wind: brown noise through a moving band
    this.windBand = c.createBiquadFilter(); this.windBand.type = 'bandpass'; this.windBand.frequency.value = 380; this.windBand.Q.value = 0.55;
    this.windGain = c.createGain(); this.windGain.gain.value = 0; loop(this.white).connect(this.windBand); this.windBand.connect(this.windGain); this.windGain.connect(this.master);
    // fire rumble under the crackle
    this.rumbleLp = c.createBiquadFilter(); this.rumbleLp.type = 'lowpass'; this.rumbleLp.frequency.value = 160;
    this.rumbleGain = c.createGain(); this.rumbleGain.gain.value = 0; loop(this.brown).connect(this.rumbleLp); this.rumbleLp.connect(this.rumbleGain); this.rumbleGain.connect(this.master);
    // soft rain patter bed (filtered white noise, scaled by rain intensity, quiet at night)
    this.rainBp = c.createBiquadFilter(); this.rainBp.type = 'bandpass'; this.rainBp.frequency.value = 1350; this.rainBp.Q.value = 0.45;
    this.rainGain = c.createGain(); this.rainGain.gain.value = 0; loop(this.white).connect(this.rainBp); this.rainBp.connect(this.rainGain); this.rainGain.connect(this.master);
    this.stepDist = new Map();
    this.thunderCount = 0;
  }

  /** Distance-shaped thunder roll through the shared master bus (always bounded so AmbientMapper self-subtraction holds). */
  thunder({ intensity = 0.6, distM = 900, x = 0 } = {}) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    this.thunderCount++;
    const now = c.currentTime;
    const nearness = clamp(1 - (distM - 150) / 2400, 0.15, 1.0);
    const amp = clamp(0.035 + intensity * nearness * 0.085, 0.025, 0.125); // strictly bounded (< 0.13 pre-compressor)
    const dur = 2.0 + (1 - nearness) * 2.6 + Math.random() * 0.8;
    const pan = this._panner(x * 0.4);
    const dest = pan || this.master;
    if (pan) pan.connect(this.master);

    // Deep rolling brown-noise rumble
    const s = c.createBufferSource(); s.buffer = this.brown; s.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(95 + nearness * 130, now);
    lp.frequency.exponentialRampToValueAtTime(52, now + dur);
    const g = c.createGain();
    const attack = 0.04 + (1 - nearness) * 0.45;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(amp, now + attack);
    g.gain.exponentialRampToValueAtTime(amp * 0.42, now + attack + dur * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    s.connect(lp); lp.connect(g); g.connect(dest);
    s.start(now, Math.random() * 1.2); s.stop(now + dur + 0.05);

    // Subtle mid-band crack only for closer strikes (< 650 m)
    if (distM < 650) {
      this.burst({ dur: 0.22, freq: 340, type: 'bandpass', q: 0.9, gain: clamp(amp * 0.55, 0.02, 0.065), x: x * 0.4, buf: this.brown });
    }
  }

  _panner(x) { const p = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null; if (p) p.pan.value = clamp(x / 20, -0.9, 0.9); return p; }

  /** One short filtered burst of noise (a crackle pop, a footstep). */
  burst({ dur = 0.03, freq = 3000, type = 'highpass', q = 0.7, gain = 0.05, x = 0, buf = this.white }) {
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(); s.buffer = buf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + Math.min(0.006, dur * 0.3)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const pan = this._panner(x); s.connect(f); f.connect(g); if (pan) { g.connect(pan); pan.connect(this.master); } else g.connect(this.master);
    s.start(t, Math.random() * 1.5, dur + 0.02);
  }

  chime() {
    const c = this.ctx, t = c.currentTime, f = PENTA[(Math.random() * PENTA.length) | 0] * (Math.random() < 0.3 ? 2 : 1), x = (Math.random() - 0.5) * 30;
    for (const [mult, amp, dec] of [[1, 0.5, 3.2], [2.01, 0.18, 1.8], [3.99, 0.06, 0.9]]) {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f * mult; const g = c.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.035 * amp, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
      const pan = this._panner(x); o.connect(g); if (pan) { g.connect(pan); pan.connect(this.master); } else g.connect(this.master); o.start(t); o.stop(t + dec + 0.05);
    }
  }

  /** Call every frame with the sim dt. */
  update(dt) {
    const w = this.w, env = w.env, c = this.ctx; this.t += dt;
    const running = c.state === 'running';
    const night = env.night, quiet = 1 - 0.62 * clamp((night - 0.55) / 0.4, 0, 1);                  // deep night is hushed
    this.master.gain.setTargetAtTime(running ? this.volume * quiet : 0, c.currentTime, 0.8);
    if (!running) { this.level = 0; return; }
    const now = c.currentTime, tc = 0.35;
    const wind = clamp(env.wind, 0, 1.4);
    this.windGain.gain.setTargetAtTime(0.004 + wind * 0.075 * (0.65 + 0.35 * Math.sin(this.t * 0.37 + 1)), now, tc);
    this.windBand.frequency.setTargetAtTime(260 + wind * 520, now, 0.6);
    const rainI = env.precipKind === 'rain' ? clamp(env.rainState?.intensity ?? env.precipI ?? 0, 0, 1.3) : 0;
    this.rainGain.gain.setTargetAtTime(rainI > 0.02 ? clamp(0.006 + rainI * 0.036, 0, 0.052) : 0, now, 0.4);
    this.rainBp.frequency.setTargetAtTime(1050 + rainI * 750, now, 0.5);
    const fire = w.theme?.props?.fire, fl = fire ? clamp(fire.fuel, 0, 1) * (fire.lit ? 1 : 0) : 0;
    this.rumbleGain.gain.setTargetAtTime(fl * 0.05, now, 0.5);
    this.crackT -= dt;
    if (fl > 0.05 && this.crackT <= 0) {                                                            // pops: more and louder in a big fire
      this.crackT = (0.07 + Math.random() * 0.4) / (0.35 + fl);
      const big = Math.random() < 0.12;
      this.burst({ dur: big ? 0.05 : 0.018 + Math.random() * 0.02, freq: big ? 1500 : 2800 + Math.random() * 2500, type: 'highpass', gain: (big ? 0.09 : 0.03 + Math.random() * 0.03) * (0.4 + fl), x: (fire.group.position.x || 0) });
    }
    // footsteps: a soft crunch per stride, from whoever is walking, panned by where they are, quieter far back
    this.stepBudget = Math.min(3, this.stepBudget + dt * 14);
    const ps = env.precipKind === 'snow' ? 0.8 : 1;
    for (const ch of w.characters) {
      if (ch.hidden || !ch.moving || ch.vel < 0.3) { continue; }
      const d = (this.stepDist.get(ch) || 0) + ch.vel * dt, stride = 0.62 * (ch.baseScale || 1);
      if (d >= stride && this.stepBudget >= 1) {
        this.stepBudget--; this.stepDist.set(ch, d - stride);
        const front = clamp((ch.z + 12) / 20, 0.15, 1);
        this.burst({ dur: 0.07, freq: 900 + Math.random() * 500, type: 'lowpass', q: 0.4, gain: 0.07 * front * ps * clamp(ch.vel, 0.4, 1.4), x: ch.x, buf: this.white });
      } else this.stepDist.set(ch, Math.min(d, stride));
    }
    // a distant chime, rarely, from dusk into the night
    this.chimeT -= dt;
    if (this.chimeT <= 0) { this.chimeT = 40 + Math.random() * 90; if (night > 0.4) this.chime(); }
    // what the frame itself is playing right now (linear RMS at the master): the microphone logic subtracts it
    this.an.getFloatTimeDomainData(this._td); let s = 0; for (let i = 0; i < this._td.length; i++) s += this._td[i] * this._td[i];
    this.level = Math.sqrt(s / this._td.length);
  }
}
