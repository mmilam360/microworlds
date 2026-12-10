// iPhone Front-of-TV Room Sensor Companion (/sensor).
// 100% local on-device perception: camera frames are downscaled to 80x60 luma in memory and discarded;
// mic samples produce only RMS + low-frequency ratio. Nothing is uploaded or stored — only tiny numeric
// sensor telemetry packets cross the WebSocket relay to the paired TV diorama.
import { MotionAnalyzer, LightSensor, LightStepDetector, BlowDetector, lumaFromRGBA, tileMeans } from '../src/analysis.js';
import { RelayClient, normalizeRoomCode } from '../src/relay-client.js';
import { createKeepAwake } from '../src/keepawake.js';

const W = 80, H = 60;
const ROOM_KEY = 'mw-sensor-room';

const connDot = document.getElementById('connDot');
const connText = document.getElementById('connText');
const roomInput = document.getElementById('roomInput');
const connectBtn = document.getElementById('connectBtn');
const errBox = document.getElementById('errBox');
const startBtn = document.getElementById('startBtn');
const startLabel = document.getElementById('startLabel');
const camSwitchBtn = document.getElementById('camSwitchBtn');
const calibrateBtn = document.getElementById('calibrateBtn');
const stealthBtn = document.getElementById('stealthBtn');
const tvSoundBtn = document.getElementById('tvSoundBtn');
const flipWindEl = document.getElementById('flipWind');
const autoStealthEl = document.getElementById('autoStealth');
const calibStatus = document.getElementById('calibStatus');
const barPresence = document.getElementById('barPresence');
const valPresence = document.getElementById('valPresence');
const barMotion = document.getElementById('barMotion');
const valMotion = document.getElementById('valMotion');
const barMic = document.getElementById('barMic');
const valMic = document.getElementById('valMic');
const barLight = document.getElementById('barLight');
const valLight = document.getElementById('valLight');
const tvMeta = document.getElementById('tvMeta');
const stealthVeil = document.getElementById('stealthVeil');
const stealthDot = document.getElementById('stealthDot');

const params = new URLSearchParams(location.search);
let room = normalizeRoomCode(params.get('room'));
if (!room) {
  try { room = normalizeRoomCode(localStorage.getItem(ROOM_KEY)); } catch { room = null; }
}
if (room) roomInput.value = room;

let relay = null;
let running = false;
let facingMode = 'user'; // 'user' = front camera (screen facing room), 'environment' = rear camera
let tvSoundOn = false;
let videoStream = null, micStream = null, videoEl = null, audioCtx = null, analyser = null;
let freqBuf = null, tdFloat = null, tdByte = null;
let loopTimer = null;
let autoStealthTimer = null;

// Signal analyzers (same pure math as src/sensors.js)
const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const luma = new Uint8Array(W * H);
const tiles = new Float32Array(12);
let motionAn = new MotionAnalyzer(W, H, { threshold: 22 });
let lightAn = new LightSensor({ offLevel: 38, onLevel: 58 });
let lightStepAn = new LightStepDetector();
let blowAn = new BlowDetector({ sensitivity: 1 });

let camT0 = null, quietUntil = 0, lastMotionAt = 0, lastAudioAt = 0, lastMotionSend = 0, lastSeenAt = -1e9;
let present = false, lastLightsOn = true;
let calibrating = false, calibSamples = [];
let localFloorDb = -60;

const keepAwake = createKeepAwake({ enableVideoFallback: true });

function showErr(msg) {
  if (!msg) { errBox.hidden = true; errBox.textContent = ''; return; }
  errBox.textContent = msg;
  errBox.hidden = false;
}

function updateConnUi(st) {
  if (!st || !st.room) {
    connDot.className = 'dot err';
    connText.textContent = 'Enter 4-letter TV code';
    return;
  }
  if (st.connected && st.peerConnected) {
    connDot.className = 'dot ok';
    connText.textContent = st.latencyMs != null ? `TV ${st.room} (${st.latencyMs} ms)` : `TV ${st.room} linked`;
    stealthDot.style.background = 'rgba(78, 199, 136, 0.35)';
  } else if (st.connected) {
    connDot.className = 'dot wait';
    connText.textContent = `Room ${st.room} waiting for TV`;
    stealthDot.style.background = 'rgba(230, 162, 71, 0.32)';
  } else {
    connDot.className = 'dot err';
    connText.textContent = 'Reconnecting...';
    stealthDot.style.background = 'rgba(224, 102, 90, 0.35)';
  }
}

function connectRoom(rawCode) {
  const code = normalizeRoomCode(rawCode);
  if (!code) {
    showErr('Enter the 4-character room code shown on your TV.');
    updateConnUi(null);
    return;
  }
  showErr('');
  room = code;
  roomInput.value = room;
  try { localStorage.setItem(ROOM_KEY, room); } catch {}
  relay?.stop();
  relay = new RelayClient({
    room,
    role: 'sensor',
    onState: updateConnUi,
    onMessage: (msg) => {
      if (msg.type === 'status') {
        tvSoundOn = !!msg.sound;
        tvSoundBtn.textContent = tvSoundOn ? 'TV Sound: On' : 'TV Sound: Off';
        tvSoundBtn.setAttribute('aria-pressed', String(tvSoundOn));
        tvSoundBtn.classList.toggle('active', tvSoundOn);
        const parts = [];
        if (msg.fps != null) parts.push(`TV ${Math.round(msg.fps)} fps`);
        if (msg.tvTier) parts.push(msg.tvTier);
        if (msg.weather) parts.push(msg.weather);
        if (msg.night != null) parts.push(msg.night > 0.55 ? 'night' : msg.night > 0.2 ? 'dusk' : 'day');
        if (parts.length) {
          tvMeta.innerHTML = parts.map((p) => `<span>${p.replace(/[<>&]/g, '')}</span>`).join('');
          tvMeta.hidden = false;
        }
      }
    },
  });
  relay.start();
}

function resetAnalyzers() {
  motionAn = new MotionAnalyzer(W, H, { threshold: 22 });
  lightAn = new LightSensor({ offLevel: 38, onLevel: 58 });
  lightStepAn = new LightStepDetector();
  blowAn = new BlowDetector({ sensitivity: 1 });
  camT0 = null;
  quietUntil = 0;
}

async function openCamera() {
  if (videoStream) { videoStream.getTracks().forEach((t) => t.stop()); videoStream = null; }
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires HTTPS in Safari.');
  videoStream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: { ideal: facingMode } },
    audio: false,
  });
  if (!videoEl) {
    videoEl = document.createElement('video');
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.autoplay = true;
    videoEl.setAttribute('muted', '');
    videoEl.setAttribute('playsinline', '');
    videoEl.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none;';
    document.body.appendChild(videoEl);
  }
  videoEl.srcObject = videoStream;
  await videoEl.play();
  resetAnalyzers();
}

async function openMic() {
  if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access requires HTTPS in Safari.');
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    });
  } catch {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!audioCtx) audioCtx = new AC();
  if (audioCtx.state === 'suspended') await audioCtx.resume();
  const src = audioCtx.createMediaStreamSource(micStream);
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.25;
  src.connect(analyser);
  freqBuf = new Uint8Array(analyser.frequencyBinCount);
  tdFloat = typeof analyser.getFloatTimeDomainData === 'function' ? new Float32Array(analyser.fftSize) : null;
  tdByte = new Uint8Array(analyser.fftSize);
}

function tickSensors() {
  if (!running || document.hidden) return;
  const now = performance.now();

  // ---- Camera: 80x60 local grayscale motion + light switch + presence
  if (videoEl && videoEl.readyState >= 2 && now - lastMotionAt >= 55) {
    lastMotionAt = now;
    ctx.drawImage(videoEl, 0, 0, W, H);
    const rgba = ctx.getImageData(0, 0, W, H).data;
    lumaFromRGBA(rgba, W, H, luma);
    const m = motionAn.analyze(luma);
    if (camT0 == null) camT0 = now;
    const warm = now - camT0 < 4000;
    tileMeans(luma, W, H, 4, 3, tiles);
    const step = warm ? (lightStepAn.update(now, tiles), null) : lightStepAn.update(now, tiles);
    if (step) {
      quietUntil = now + 700;
      relay?.send({ type: 'lightStep', dir: step.dir, mag: +step.mag.toFixed(3) });
    }
    const energy = now < quietUntil ? 0 : m.energy;
    const rawCx = now < quietUntil ? null : m.cx;
    const mirror = !flipWindEl.checked;
    const cx = rawCx == null ? null : (mirror ? 1 - rawCx : rawCx);
    const cy = now < quietUntil ? null : m.cy;
    const cover = m.cover ?? 0;

    // Send motion frames at ~18 Hz when active, or 2 Hz idle heartbeat so TV AmbientMapper decays cleanly
    if (energy > 0.003 || now - lastMotionSend >= 450) {
      lastMotionSend = now;
      relay?.send({
        type: 'motion',
        energy: +Math.min(1, Math.max(0, energy)).toFixed(4),
        cx: cx == null ? null : +Math.min(1, Math.max(0, cx)).toFixed(4),
        cy: cy == null ? null : +Math.min(1, Math.max(0, cy)).toFixed(4),
        cover: +Math.min(1, Math.max(0, cover)).toFixed(3),
      });
    }

    const l = lightAn.update(now, m.brightness, step);
    if (l) {
      lastLightsOn = !!l.lightsOn;
      relay?.send({ type: 'lights', on: lastLightsOn, brightness: Math.round(l.brightness) });
    }

    // Presence (reject whole-frame camera shake via cover < 0.7)
    if (energy > 0.014 && cover < 0.7) lastSeenAt = now;
    const nextPresent = now - lastSeenAt < 3200;
    if (nextPresent !== present) {
      present = nextPresent;
      relay?.send({ type: 'presence', present, people: present ? 1 : 0 });
    }

    // Update visible UI meters only while blackout veil is hidden
    if (stealthVeil.hidden) {
      const mPct = Math.min(100, Math.round(energy * 420));
      barMotion.style.width = mPct + '%';
      valMotion.textContent = mPct + '%';
      barPresence.style.width = present ? '100%' : '0%';
      valPresence.textContent = present ? 'Here' : 'Empty';
      const lPct = Math.min(100, Math.round((m.brightness / 255) * 100));
      barLight.style.width = lPct + '%';
      valLight.textContent = lastLightsOn ? `${lPct}%` : 'Dark';
    }
  }

  // ---- Mic: local RMS + bass energy ratio + blow detector
  if (analyser && audioCtx?.state === 'running' && now - lastAudioAt >= 50) {
    lastAudioAt = now;
    analyser.getByteFrequencyData(freqBuf);
    const blow = blowAn.update(now, freqBuf, audioCtx.sampleRate);
    if (blow.fired) relay?.send({ type: 'blow', level: +Math.min(1, blow.level).toFixed(3) });

    let sum = 0;
    if (tdFloat) {
      analyser.getFloatTimeDomainData(tdFloat);
      for (let i = 0; i < tdFloat.length; i++) sum += tdFloat[i] * tdFloat[i];
      sum /= tdFloat.length;
    } else {
      analyser.getByteTimeDomainData(tdByte);
      for (let i = 0; i < tdByte.length; i++) { const v = (tdByte[i] - 128) / 128; sum += v * v; }
      sum /= tdByte.length;
    }
    const rms = Math.sqrt(sum);
    const binHz = audioCtx.sampleRate / (freqBuf.length * 2);
    let low = 0, all = 0;
    for (let i = 1; i < freqBuf.length; i++) {
      const e = freqBuf[i] * freqBuf[i];
      all += e;
      if (i * binHz < 180) low += e;
    }
    const lowRatio = all > 0 ? low / all : 0;

    const db = 20 * Math.log10(Math.max(rms, 1e-5));
    if (calibrating) {
      calibSamples.push(db);
      if (calibSamples.length >= 36) {
        calibrating = false;
        calibSamples.sort((a, b) => a - b);
        const medianDb = calibSamples[calibSamples.length >> 1];
        localFloorDb = Math.max(-78, Math.min(-34, medianDb + 2));
        calibStatus.textContent = `Floor ${Math.round(localFloorDb)} dB`;
        relay?.send({ type: 'calibrate', floorDb: +localFloorDb.toFixed(1) });
        calibrateBtn.textContent = 'Calibrate Quiet Room';
      }
    } else {
      const tau = db < localFloorDb ? 1.5 : 300;
      localFloorDb = Math.max(-78, Math.min(-34, localFloorDb + (db - localFloorDb) * (1 - Math.exp(-0.05 / tau))));
    }

    relay?.send({
      type: 'audio',
      level: +Math.min(1, Math.max(0, rms)).toFixed(5),
      low: +Math.min(1, Math.max(0, lowRatio)).toFixed(3),
    });

    if (stealthVeil.hidden) {
      const over = Math.max(0, db - localFloorDb);
      const aPct = Math.min(100, Math.round((over / 30) * 100));
      barMic.style.width = aPct + '%';
      valMic.textContent = over < 2 ? 'Quiet' : `+${Math.round(over)} dB`;
    }
  }
}

function scheduleAutoStealth() {
  clearTimeout(autoStealthTimer);
  if (!running || !autoStealthEl.checked || !stealthVeil.hidden) return;
  autoStealthTimer = setTimeout(() => { if (running && autoStealthEl.checked) enterStealth(); }, 45000);
}

function enterStealth() {
  clearTimeout(autoStealthTimer);
  stealthVeil.hidden = false;
}

function exitStealth() {
  stealthVeil.hidden = true;
  scheduleAutoStealth();
}

async function startSensors() {
  showErr('');
  if (!room) connectRoom(roomInput.value);
  if (!room) return;
  // Synchronously unlock AudioContext on the tap gesture (required on iOS Safari)
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!audioCtx && AC) audioCtx = new AC();
    if (audioCtx?.state === 'suspended') audioCtx.resume().catch(() => {});
  } catch {}
  keepAwake.arm();

  startLabel.textContent = 'Starting...';
  startBtn.disabled = true;
  const errs = [];
  try { await openCamera(); } catch (e) { errs.push(`Camera: ${e.message || e.name}`); }
  try { await openMic(); } catch (e) { errs.push(`Mic: ${e.message || e.name}`); }
  startBtn.disabled = false;

  if (!videoStream && !micStream) {
    showErr(errs.join(' | ') || 'Could not open camera or microphone.');
    startLabel.textContent = 'Start Camera & Mic';
    return;
  }
  if (errs.length) showErr(errs.join(' | '));
  running = true;
  startLabel.textContent = 'Stop Sensor';
  startBtn.classList.remove('primary');
  startBtn.classList.add('danger');
  if (!loopTimer) loopTimer = setInterval(tickSensors, 25);
  scheduleAutoStealth();
}

function stopSensors() {
  running = false;
  clearTimeout(autoStealthTimer);
  if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
  videoStream?.getTracks().forEach((t) => t.stop()); videoStream = null;
  micStream?.getTracks().forEach((t) => t.stop()); micStream = null;
  keepAwake.pause();
  startLabel.textContent = 'Start Camera & Mic';
  startBtn.classList.remove('danger');
  startBtn.classList.add('primary');
  valPresence.textContent = 'Off';
  barPresence.style.width = '0%';
}

startBtn.addEventListener('click', () => { if (running) stopSensors(); else startSensors(); });
connectBtn.addEventListener('click', () => connectRoom(roomInput.value));
roomInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') connectRoom(roomInput.value); });

camSwitchBtn.addEventListener('click', async () => {
  facingMode = facingMode === 'user' ? 'environment' : 'user';
  camSwitchBtn.textContent = facingMode === 'user' ? 'Lens: Front' : 'Lens: Rear';
  if (running) {
    try { await openCamera(); showErr(''); } catch (e) { showErr(`Camera switch failed: ${e.message || e.name}`); }
  }
  scheduleAutoStealth();
});

calibrateBtn.addEventListener('click', () => {
  if (!running || !analyser) { showErr('Start Camera & Mic first to calibrate room noise.'); return; }
  calibrating = true;
  calibSamples = [];
  calibrateBtn.textContent = 'Listening (2s)...';
  calibStatus.textContent = 'Calibrating...';
  scheduleAutoStealth();
});

stealthBtn.addEventListener('click', () => {
  keepAwake.arm();
  enterStealth();
});

tvSoundBtn.addEventListener('click', () => {
  tvSoundOn = !tvSoundOn;
  tvSoundBtn.textContent = tvSoundOn ? 'TV Sound: On' : 'TV Sound: Off';
  tvSoundBtn.setAttribute('aria-pressed', String(tvSoundOn));
  tvSoundBtn.classList.toggle('active', tvSoundOn);
  relay?.send({ type: 'tvCmd', cmd: 'sound', value: tvSoundOn });
  scheduleAutoStealth();
});

for (const btn of document.querySelectorAll('[data-test]')) {
  btn.addEventListener('click', () => {
    const kind = btn.getAttribute('data-test');
    const dir = btn.getAttribute('data-dir') ? Number(btn.getAttribute('data-dir')) : undefined;
    const payload = { type: 'test', kind };
    if (dir) payload.dir = dir;
    if (!relay?.send(payload)) showErr('Not linked to a TV yet. Check the 4-letter code above.');
    else showErr('');
    scheduleAutoStealth();
  });
}

// Double-tap anywhere on the blackout screen to wake controls
let lastTapAt = 0;
const handleVeilTap = () => {
  const now = performance.now();
  if (now - lastTapAt < 450) { lastTapAt = 0; exitStealth(); }
  else lastTapAt = now;
};
stealthVeil.addEventListener('pointerdown', handleVeilTap);
stealthVeil.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') exitStealth(); });

document.addEventListener('visibilitychange', () => {
  if (document.hidden) keepAwake.pause();
  else if (running) keepAwake.resume();
});

if (room) connectRoom(room);
else updateConnUi(null);

window.__mwSensor = { get relay() { return relay; }, get running() { return running; }, enterStealth, exitStealth };
