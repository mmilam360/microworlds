// Browser sensor hub. Everything runs locally in the page: webcam frames are downscaled to 80x60,
// analysed, and discarded. Nothing is uploaded or recorded. On the real device this module is the
// swap point for hardware (mmWave radar, ambient-light sensor, MEMS mic, ToF) emitting the same events.
import { MotionAnalyzer, LightSensor, LightStepDetector, BlowDetector, lumaFromRGBA, tileMeans, estimateAudience } from './analysis.js';

const W = 80, H = 60;

export class SensorHub {
  constructor() {
    this.handlers = {};
    this.settings = { motionThreshold: 22, lightOff: 38, lightOn: 58, blowSens: 1, audienceMode: 'auto', kidFaceY: 0.62 };
    this.state = {
      camera: false, mic: false, cameraDenied: false, micDenied: false, vision: 'off', visionError: null,
      presence: false, people: 0, head: { valid: false, x: 0.5, y: 0.5, size: 0 },
      motion: { energy: 0, cx: 0.5, cy: 0.5 }, lightsOn: true, brightness: 0,
      blow: 0, volume: 0, audience: 'unknown', lastGesture: null, faceBoxes: [],
    };
    this.motion = new MotionAnalyzer(W, H, { threshold: this.settings.motionThreshold });
    this.light = new LightSensor({ offLevel: this.settings.lightOff, onLevel: this.settings.lightOn });
    this.lightStep = new LightStepDetector(); this._tiles = new Float32Array(12); this._quietUntil = 0;
    this.blow = new BlowDetector({ sensitivity: this.settings.blowSens });
    this._lastMotionAt = 0; this._lastFaceAt = 0; this._lastSeenAt = -1e9; this._lastAudience = 'unknown';
    this._canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
    this._ctx = this._canvas.getContext('2d', { willReadFrequently: true });
    this._luma = new Uint8Array(W * H);
  }

  on(type, fn) { (this.handlers[type] ||= []).push(fn); return this; }
  emit(type, data = {}) { for (const fn of this.handlers[type] || []) fn(data); }

  applySettings() {
    this.motion.threshold = this.settings.motionThreshold;
    this.light.offLevel = this.settings.lightOff; this.light.onLevel = this.settings.lightOn;
    this.blow.sensitivity = this.settings.blowSens;
  }

  /** Call synchronously from the user's tap: creates + unlocks the audio context before any await. */
  primeAudio() {
    try {
      if (!this.audioCtx) this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (this.audioCtx.state === 'suspended') return this.audioCtx.resume().catch(() => {});
    } catch { /* no audio on this device */ }
    return Promise.resolve();
  }

  async startCamera({ vision = true } = {}) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This page needs HTTPS (or localhost) to use the camera.');
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false });
    const v = this.video = document.createElement('video');
    v.muted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.autoplay = true;
    v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none;'; document.body.appendChild(v); // iOS only keeps decoding frames for an element that is in the DOM
    v.srcObject = this.stream; await v.play();
    this.state.camera = true;
    if (vision) this._loadVision().catch(() => {});
  }

  async _loadVision() {
    this.state.vision = 'loading';
    try {
      const mp = await import('mediapipe-vision');
      const fileset = await mp.FilesetResolver.forVisionTasks(new URL('./vendor/mediapipe/wasm', document.baseURI).href);
      this.faceDetector = await mp.FaceDetector.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: new URL('./models/blaze_face_short_range.tflite', document.baseURI).href, delegate: 'CPU' },
        runningMode: 'VIDEO', minDetectionConfidence: 0.55,
      });
      this.state.vision = 'on';
    } catch (e) {
      this.state.vision = 'unavailable'; this.state.visionError = String(e?.message || e);
    }
  }

  async startMic() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This page needs HTTPS (or localhost) to use the microphone.');
    this.micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const ctx = this.audioCtx || (this.audioCtx = new (window.AudioContext || window.webkitAudioContext)());
    if (ctx.state === 'suspended') await ctx.resume();
    const src = ctx.createMediaStreamSource(this.micStream);
    const an = this.analyser = ctx.createAnalyser(); an.fftSize = 1024; an.smoothingTimeConstant = 0.25;
    src.connect(an); this._freq = new Uint8Array(an.frequencyBinCount); this._td = new Uint8Array(an.fftSize);
    this.state.mic = true; this.state.micPath = 'analyser';
    // Loudness comes straight off the microphone track when the browser allows it: every sample is seen (a clap between two
    // slow frames is never missed) and it needs no tap - a wall display never gets one, and browsers keep an AudioContext
    // suspended until then. The analyser still serves the spectrum (blowing on the frame) once the context may run.
    this._readTrack(this.micStream.getAudioTracks()[0]);
  }

  async _readTrack(track) {
    if (!track || typeof MediaStreamTrackProcessor === 'undefined') { if (this.audioCtx?.state !== 'running') this.state.micPath = 'waiting-for-gesture'; return; }
    this.state.micPath = 'track';
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    // 40 ms windows counted in SAMPLES on the microphone's own clock, so a busy main thread only delays a window, never smears it
    let buf = null, sum = 0, low = 0, n = 0, lp = 0, clock = null, win = 0;
    try {
      for (;;) {
        const { value: frame, done } = await reader.read(); if (done) break;
        if (typeof document !== 'undefined' && document.hidden) { frame.close(); sum = low = n = 0; clock = null; continue; }
        const len = frame.numberOfFrames, sr = frame.sampleRate, a = 1 - Math.exp(-2 * Math.PI * 180 / sr);
        if (!buf || buf.length < len) buf = new Float32Array(len);
        try { frame.copyTo(buf, { planeIndex: 0, format: 'f32-planar' }); } catch { frame.close(); continue; }
        frame.close();
        const now = performance.now();
        if (clock == null || now - clock > 4000) clock = now;            // anchor, or catch up after a real multi-second drop; never runs backwards
        win = Math.round(sr * 0.04);
        for (let i = 0; i < len; i++) {
          const x = buf[i]; sum += x * x; lp += a * (x - lp); low += lp * lp;
          if (++n >= win) {
            clock += (n / sr) * 1000;
            if (now - clock > 120) clock += Math.min(4, (now - clock) * 0.02); // gently slew startup/crystal drift without wiping ambient.ahist
            const rms = Math.sqrt(sum / n); this.state.level = rms; this.state.volume = Math.min(1, rms * 4);
            this.emit('audio', { t: clock, level: rms, low: sum > 0 ? low / sum : 0 });
            sum = low = n = 0;
          }
        }
      }
    } catch { this.state.micPath = this.audioCtx?.state === 'running' ? 'analyser' : 'waiting-for-gesture'; }
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop()); this.micStream?.getTracks().forEach((t) => t.stop());
    this.audioCtx?.close(); this.state.camera = this.state.mic = false;
  }

  /** Call once per animation frame. Work is internally throttled. */
  tick(now) {
    if (typeof document !== 'undefined' && document.hidden) return;
    const s = this.state, v = this.video;
    if (s.camera && v && v.readyState >= 2) {
      if (now - this._lastMotionAt >= 55) { this._lastMotionAt = now; this._motionStep(now); }
      if (this.faceDetector && now - this._lastFaceAt >= 100) { this._lastFaceAt = now; this._faceStep(now); }
      this._presenceStep(now);
    }
    if (s.mic && this.analyser && this.audioCtx?.state === 'running') {
      this.analyser.getByteFrequencyData(this._freq);
      const r = this.blow.update(now, this._freq, this.audioCtx.sampleRate);
      s.blow = r.level;
      let vol = 0; for (let i = 1; i < 80; i++) if (this._freq[i] > vol) vol = this._freq[i];
      s.volume = vol / 255;
      if (r.fired) this.emit('blow', { level: r.level });
      if (this.state.micPath !== 'track' && now - (this._lastAudioAt || 0) >= 50) { // loudness (RMS of the waveform) + how much of it is deep bass
        this._lastAudioAt = now; this.analyser.getByteTimeDomainData(this._td);
        let sum = 0; for (let i = 0; i < this._td.length; i++) { const v = (this._td[i] - 128) / 128; sum += v * v; }
        const rms = Math.sqrt(sum / this._td.length);
        const binHz = this.audioCtx.sampleRate / (this._freq.length * 2); let low = 0, all = 0;
        for (let i = 1; i < this._freq.length; i++) { const e = this._freq[i] * this._freq[i]; all += e; if (i * binHz < 180) low += e; }
        s.level = rms; this.emit('audio', { t: now, level: rms, low: all > 0 ? low / all : 0 }); // raw linear RMS: ambient.js judges it in dB vs the room's noise floor
      }
    }
  }

  _motionStep(now) {
    const s = this.state;
    this._ctx.drawImage(this.video, 0, 0, W, H);
    const rgba = this._ctx.getImageData(0, 0, W, H).data;
    lumaFromRGBA(rgba, W, H, this._luma);
    const m = this.motion.analyze(this._luma);
    s.brightness = m.brightness;
    // a lamp switched in the room: answer on this very frame (and do not mistake the whole picture changing for a person)
    if (this._camT0 == null) this._camT0 = now;
    const warm = now - this._camT0 < 4000;                              // a webcam opens black and ramps its exposure: not a switch, not a dark room
    const tiles = tileMeans(this._luma, W, H, 4, 3, this._tiles);
    const step = warm ? (this.lightStep.update(now, tiles), null) : this.lightStep.update(now, tiles);
    if (step) { this._quietUntil = now + 700; this.emit('lightStep', { dir: step.dir, mag: step.mag, brightness: m.brightness }); }
    if (now < this._quietUntil) { m.energy = 0; m.cx = m.cy = null; }
    const cx = m.cx == null ? null : 1 - m.cx; // mirror: user's right = +x
    s.motion = { energy: m.energy, cx: cx ?? s.motion.cx, cy: m.cy ?? s.motion.cy };
    this.emit('motion', { t: now, energy: m.energy, cx, cy: m.cy, cover: m.cover ?? 0 }); // raw physical signal; the AmbientMapper decides what it means
    const l = this.light.update(now, m.brightness, step);                 // (its own warm-up holds back the dark-room rule)
    if (l) { s.lightsOn = l.lightsOn; this.emit('lights', { on: l.lightsOn, brightness: l.brightness }); }
  }

  _faceStep(now) {
    const s = this.state, v = this.video;
    let res; try { res = this.faceDetector.detectForVideo(v, now); } catch { return; }
    const dets = (res?.detections || []).map((d) => {
      const b = d.boundingBox, vw = v.videoWidth || 640, vh = v.videoHeight || 480;
      return { cx: 1 - (b.originX + b.width / 2) / vw, cy: (b.originY + b.height / 2) / vh, w: b.width / vw, h: b.height / vh };
    }).sort((a, b) => b.h - a.h);
    s.faceBoxes = dets; s.people = dets.length;
    if (dets.length) {
      const f = dets[0]; this._lastSeenAt = now;
      s.head = { valid: true, x: f.cx, y: f.cy, size: f.h };
    } else s.head = { ...s.head, valid: false };
    this._updateAudience(dets[0] || null);
  }

  _updateAudience(face) {
    const s = this.state, mode = this.settings.audienceMode;
    const val = mode === 'kid' || mode === 'adult' ? mode : estimateAudience(face, { kidFaceY: this.settings.kidFaceY });
    if (val !== s.audience && (val !== 'unknown' || mode !== 'auto' || !s.presence)) {
      s.audience = val;
    }
    if (s.audience !== this._lastAudience) { this._lastAudience = s.audience; this.emit('audience', { value: s.audience }); }
  }

  _presenceStep(now) {
    const s = this.state;
    if (s.motion.energy > 0.015 || s.people > 0) this._lastSeenAt = now;
    const present = now - this._lastSeenAt < 2800;
    if (present !== s.presence) {
      s.presence = present; if (!present) { s.people = 0; s.head = { ...s.head, valid: false }; }
      else if (!this.faceDetector) s.people = 1;
      this.emit('presence', { present, people: s.people });
    }
    if (!this.faceDetector && present) { s.people = 1; this._updateAudience(null); }
    if (!present && this.settings.audienceMode !== 'auto') this._updateAudience(null);
  }

  setAudienceMode(mode) { this.settings.audienceMode = mode; this._updateAudience(this.state.faceBoxes[0] || null); }
}
