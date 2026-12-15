// The product: a page that is only the world. No start card, no settings, no buttons, no text, no pointer controls.
//   - sensors (camera, microphone) and live weather start by themselves; denied or missing ones are simply skipped
//   - when paired with an iPhone companion (?room=XXXX), local getUserMedia is skipped and the room relay feeds the exact
//     same AmbientMapper -> World physical-forces pipeline with zero DOM overlays
//   - the very first touch/click/key anywhere also arms the microphone (browsers refuse to run audio before a gesture)
//   - ?dev=1 adds a developer panel (used by the QA harnesses); ?sensors=0 / ?live=0 switch those subsystems off; ?tv=1 enables Fire TV tier
import * as THREE from 'three';
import { World } from './world.js';
import { preloadVictorian } from './victorian.js';
import { preloadProps, makeProp, propLibraryStats, PROP_META, propsLoaded } from './props.js';
import { SensorHub } from './sensors.js';
import { getLocation, fetchLiveWeather, sunTimes } from './live.js';
import { clamp } from './shapes.js';
import { AmbientMapper } from './ambient.js';
import { WorldSound } from './sound.js';
import { detectPerfProfile } from './perf.js';
import { createKeepAwake } from './keepawake.js';
import { RelayClient, normalizeRoomCode } from './relay-client.js';

const params = new URLSearchParams(location.search);
const perf = detectPerfProfile({ search: location.search, userAgent: navigator.userAgent });
const ROOM = normalizeRoomCode(params.get('room'));
const REMOTE_SENSORS = !!ROOM;
let soundEnabled = params.get('sound') === '1' || (() => { try { return localStorage.getItem('mw-sound') === '1'; } catch { return false; } })();
let sound = null;                                     // OFF unless asked for (?sound=1): a wall frame must never surprise a room
const DEV = params.has('dev'), SENSORS = !REMOTE_SENSORS && params.get('sensors') !== '0', LIVE = params.get('live') !== '0', RIG = params.get('rig') || 'kaykit';
const RAIN_SEED = DEV && params.has('rainseed') ? Number(params.get('rainseed')) : null;
const glass = document.querySelector('#glass');

if (ROOM) {
  try { localStorage.setItem('mw-tv-room', ROOM); } catch { /* ignore */ }
}

// ------------------------------------------------------------------ world
const world = new World(glass, { post: params.get('post'), stage: params.get('stage'), rainSeed: Number.isFinite(RAIN_SEED) ? RAIN_SEED : null, perf });
const requestedTheme = params.get('theme');
if (requestedTheme && requestedTheme !== 'victorian') console.debug('[microworlds] falling back to victorian for theme:', requestedTheme);
await Promise.all([
  RIG === 'kaykit'
    ? import('./kaykitrig.js').then(({ preloadKaykit }) => preloadKaykit()).then(() => { world.rigMode = 'kaykit'; }).catch((e) => console.warn('[microworlds] kaykit rig unavailable:', e))
    : Promise.resolve(),
  // Sample the existing 1440p masters at 1080p on capable TVs. Retain the smaller plates on constrained devices.
  preloadVictorian('./assets/victorian/', { prefer1080: perf.prefer1080Plates &&
    !(perf.mode === 'tv' && world.renderer.capabilities.maxTextureSize >= 2560 && (navigator.deviceMemory || 0) >= 4) }),
  preloadProps('./assets/props/town-props.glb'),
]);
world.setTheme('victorian');
document.body.classList.toggle('box3d', !!world.theme.view);
const sensors = new SensorHub();
const ambient = new AmbientMapper();

// ------------------------------------------------------------------ log (console + dev panel only; never on screen)
const events = []; let dev = null;
function log(msg, detail = '') { events.push({ t: Date.now(), msg, detail }); if (events.length > 200) events.shift(); console.debug('[mw]', msg, detail); dev?.log(msg, detail); }
world.onEvent = (e) => {
  if (e.type === 'theme') document.body.classList.toggle('box3d', !!world.theme.view);
  if (e.type === 'dayRoll' && live.loc) { const st = sunTimes(live.loc.lat, live.loc.lon); if (st) world.setLiveSun(st); log('New day', `${e.dayKey} (day ${e.days}, ${e.mood})`); }
  if (e.type === 'quake') log('Heavy thump');
  else if (e.type === 'gust') log('Gust', `${e.dir > 0 ? 'blowing right' : 'blowing left'}, force ${e.level.toFixed(2)}`);
  else if (e.type === 'lightning') log('Lightning', `${e.kind || 'mid'} (${e.distM ?? '?'} m, thunder in ${e.delay ?? '?'} s)`);
  else if (e.type === 'thunder') { sound?.thunder?.(e); log('Thunder', `${e.kind || 'mid'} (${e.distM ?? '?'} m)`); }
};

// ------------------------------------------------------------------ weather: live vs presets
const PRESETS = {
  clear: { precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.15 },
  rain:  { precip: 'rain', intensity: 0.65, thunder: false, fog: 0, clouds: 0.85, wind: 0.3 },
  storm: { precip: 'rain', intensity: 0.95, thunder: true, fog: 0.1, clouds: 1, wind: 0.75 },
  snow:  { precip: 'snow', intensity: 0.7, thunder: false, fog: 0.1, clouds: 0.8, wind: 0.25 },
  fog:   { precip: 'none', intensity: 0, thunder: false, fog: 0.85, clouds: 0.6, wind: 0.1 },
};
const live = { data: null, loc: null, timer: null, mode: 'preset' };
async function refreshLive() {
  try {
    live.data = await fetchLiveWeather(live.loc);
    if (live.mode === 'live') applyLive();
    log('Live weather', `${live.data.weather.label}, ${Math.round(live.data.tempC)} C via ${live.data.source}`);
  } catch (e) {
    clearTimeout(live.retry); live.retry = setTimeout(() => { if (live.mode === 'live') refreshLive(); }, 45000);
    log('Live weather failed', e.message);
  }
}
function applyLive() {
  const d = live.data; if (!d) return;
  world.tempC = d.tempC; world.setWeather(d.weather); world.setLiveSun({ sunrise: d.sunrise, sunset: d.sunset });
  dev?.info(`${live.loc.label}: ${d.weather.label}, ${Math.round(d.tempC)} C. Sunrise ${new Date(d.sunrise).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, sunset ${new Date(d.sunset).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`);
}
async function setWeatherMode(v) {
  if (v === 'live') {
    live.mode = 'live';
    if (!live.loc) live.loc = await getLocation();
    { const st = sunTimes(live.loc.lat, live.loc.lon); if (st) world.setLiveSun(st); }
    if (!live.data) await refreshLive();
    applyLive(); clearInterval(live.timer); live.timer = setInterval(refreshLive, 10 * 60 * 1000);
  } else { live.mode = 'preset'; world.setWeather(PRESETS[v]); world.setLiveSun(live.loc ? sunTimes(live.loc.lat, live.loc.lon) : null); }
}
world.setWeather(PRESETS.clear);

// ------------------------------------------------------------------ sensors -> world
sensors.on('motion', (m) => {
  for (const ev of ambient.pushMotion(m.t, { energy: m.energy, cx: m.energy > 0.003 ? m.cx : null, cover: m.cover })) if (ev.type === 'gust') { log('Rushed past', `${ev.dir > 0 ? 'to the right' : 'to the left'}, force ${ev.level.toFixed(2)}`); world.gust(ev.level, ev.dir); }
  world.setBreeze(ambient.breeze);
});
sensors.on('audio', (a) => {
  for (const ev of ambient.pushAudio(a.t, { ...a, self: sound ? sound.level : 0 })) {
    if (ev.type === 'noise') { log('Loud noise', `level ${ev.level.toFixed(2)}`); world.noise(ev.level); }
    else if (ev.type === 'thump') { log('Heavy thump', `level ${ev.level.toFixed(2)}`); world.quake(clamp(0.45 + ev.level * 0.5, 0.45, 0.95)); }
  }
  world.setLively(ambient.lively); world.setAudioLevel(ambient.level);
});
sensors.on('blow', (b) => { log('Air on the microphone', `level ${b.level.toFixed(2)}`); world.gust(clamp(0.55 + b.level * 0.9, 0.55, 1.4)); });
sensors.on('lights', (e) => { log('Room lights', e.on ? 'on' : 'off'); world.setRoomDark(!e.on); });
sensors.on('lightStep', (e) => { log('Light switched', `${e.dir > 0 ? 'on' : 'off'}, strength ${e.mag.toFixed(2)}`); world.lightStep(e.dir, e.mag); });
sensors.on('presence', (p) => { log('Presence', p.present ? `someone is here (${p.people})` : 'nobody'); world.setViewer({ present: p.present, people: p.people }); });
sensors.on('audience', (a) => { log('Audience', a.value); world.setViewer({ audience: a.value }); });

// ------------------------------------------------------------------ remote iPhone sensor relay (when ?room=XXXX)
let relay = null;
let relayStatusTimer = null;
let remoteAudioClock = 0;

function ensureSound(on) {
  soundEnabled = !!on;
  try { localStorage.setItem('mw-sound', soundEnabled ? '1' : '0'); } catch { /* ignore */ }
  if (soundEnabled && !sound) {
    sensors.primeAudio();
    if (sensors.audioCtx) { sound = new WorldSound(sensors.audioCtx, world); window.__sound = sound; }
  }
  if (sound) sound.volume = soundEnabled ? 0.5 : 0;
}

if (REMOTE_SENSORS) {
  relay = new RelayClient({
    room: ROOM,
    role: 'tv',
    onState: (st) => {
      log('Relay', st.connected ? (st.peerConnected ? `room ${st.room} paired` : `room ${st.room} waiting`) : 'reconnecting');
    },
    onMessage: (msg) => {
      const now = performance.now();
      if (msg.type === 'motion') {
        sensors.state.motion = { energy: msg.energy, cx: msg.cx ?? sensors.state.motion.cx, cy: msg.cy ?? sensors.state.motion.cy };
        sensors.emit('motion', { t: now, energy: msg.energy, cx: msg.cx, cy: msg.cy, cover: msg.cover ?? 0 });
      } else if (msg.type === 'audio') {
        // Strictly monotonic local sample clock so remote network jitter never sends AmbientMapper backwards
        remoteAudioClock = Math.max(now, remoteAudioClock + 10);
        sensors.state.level = msg.level;
        sensors.emit('audio', { t: remoteAudioClock, level: msg.level, low: msg.low ?? 0 });
      } else if (msg.type === 'blow') {
        sensors.emit('blow', { level: msg.level });
      } else if (msg.type === 'lights') {
        sensors.state.lightsOn = !!msg.on;
        sensors.state.brightness = msg.brightness ?? sensors.state.brightness;
        sensors.emit('lights', { on: !!msg.on, brightness: msg.brightness ?? 0 });
      } else if (msg.type === 'lightStep') {
        sensors.emit('lightStep', { dir: msg.dir, mag: msg.mag });
      } else if (msg.type === 'presence') {
        sensors.state.presence = !!msg.present;
        sensors.state.people = msg.people ?? (msg.present ? 1 : 0);
        sensors.emit('presence', { present: !!msg.present, people: sensors.state.people });
      } else if (msg.type === 'audience') {
        sensors.state.audience = msg.value;
        sensors.emit('audience', { value: msg.value });
      } else if (msg.type === 'calibrate') {
        if (Number.isFinite(msg.floorDb)) ambient.floorDb = clamp(msg.floorDb, -78, -34);
        ambient.ahist.length = 0;
        log('Calibrated quiet room', ambient.floorDb != null ? `${ambient.floorDb.toFixed(1)} dB` : 'reset');
      } else if (msg.type === 'test') {
        const k = msg.kind;
        if (k === 'gust') world.gust(clamp(msg.level ?? 1.15, 0.3, 1.5), msg.dir || 1);
        else if (k === 'greet') world.viewerArrived({ force: true });
        else if (k === 'noise') world.noise(clamp(msg.level ?? 0.75, 0.3, 1.0));
        else if (k === 'tremor') world.quake(clamp(msg.level ?? 0.8, 0.45, 0.95));
        else if (k === 'lightOn') { world.setRoomDark(false); world.lightStep(1, 0.8); }
        else if (k === 'lightOff') { world.setRoomDark(true); world.lightStep(-1, 0.8); }
      } else if (msg.type === 'tvCmd') {
        if (msg.cmd === 'sound') ensureSound(msg.value);
        else if (msg.cmd === 'reload') location.reload();
        else if (msg.cmd === 'repair') location.href = `/tv?room=${encodeURIComponent(ROOM)}`;
      }
    },
  });
  relay.start();
  relayStatusTimer = setInterval(() => {
    if (!relay?.connected || !relay.peerConnected || document.hidden) return;
    relay.send({
      type: 'status',
      night: +world.env.night.toFixed(2),
      weather: String(world.env.precipKind || 'clear').slice(0, 24),
      sound: !!soundEnabled,
      fps: world.frameBudget.fps,
      tvTier: `${perf.mode}:p${world.post?.level ?? 0}`,
    });
  }, 3000);
}

const isPermissionDenied = (e) => !!e && (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError' || /denied|not allowed/i.test(String(e.message || '')));
let camPending = null, micPending = null;
async function enableCamera({ manual = false } = {}) {
  if (!manual && sensors.state.cameraDenied) return false;
  if (manual) sensors.state.cameraDenied = false;
  if (camPending) return camPending;
  camPending = (async () => {
    try { await sensors.startCamera({ vision: true }); sensors.state.cameraDenied = false; log('Camera', 'started'); return true; }
    catch (e) { if (isPermissionDenied(e)) sensors.state.cameraDenied = true; log('Camera unavailable', e.message || e.name); return false; }
    finally { camPending = null; }
  })();
  return camPending;
}
async function enableMic({ manual = false } = {}) {
  if (!manual && sensors.state.micDenied) return false;
  if (manual) sensors.state.micDenied = false;
  if (micPending) return micPending;
  micPending = (async () => {
    try { await sensors.startMic(); sensors.state.micDenied = false; log('Microphone', 'started'); return true; }
    catch (e) { if (isPermissionDenied(e)) sensors.state.micDenied = true; log('Microphone unavailable', e.message || e.name); return false; }
    finally { micPending = null; }
  })();
  return micPending;
}

// ------------------------------------------------------------------ kiosk resilience: wake lock, hidden-tab pause, pagehide flush
const kiosk = { wakeRequests: 0, wakeActive: false, sensorTicksWhileHidden: 0, catchups: 0, lastCatchupSec: 0, sensorLoopRunning: false, rafRunning: false };
const keepAwake = createKeepAwake({ kiosk, mount: document.getElementById('wall'), enableVideoFallback: perf.isTV || REMOTE_SENSORS });
keepAwake.request();

// ------------------------------------------------------------------ start by itself
const audioState = () => sensors.audioCtx?.state || 'none';
const arm = () => {
  keepAwake.arm();
  const pending = [sensors.primeAudio()];
  if (SENSORS && !sensors.state.camera && !sensors.state.cameraDenied) pending.push(enableCamera());
  if (SENSORS && !sensors.state.mic && !sensors.state.micDenied) pending.push(enableMic());
  Promise.allSettled(pending).then(() => {
    const sensorsSettled = !SENSORS || ((sensors.state.camera || sensors.state.cameraDenied) && (sensors.state.mic || sensors.state.micDenied));
    const needAudio = soundEnabled || sensors.state.mic;
    const soundSettled = !needAudio || !sensors.audioCtx || audioState() === 'running';
    if (soundSettled && sensorsSettled) for (const ev of ['pointerdown', 'keydown', 'touchend', 'click']) removeEventListener(ev, arm);
  });
};
for (const ev of ['pointerdown', 'keydown', 'touchend', 'click']) addEventListener(ev, arm, { passive: true });
(async function boot() {
  sensors.primeAudio();
  if (soundEnabled && sensors.audioCtx) { sound = new WorldSound(sensors.audioCtx, world); window.__sound = sound; }
  if (SENSORS) await Promise.allSettled([enableCamera(), enableMic()]);
  await setWeatherMode(LIVE ? 'live' : 'clear').catch((e) => log('Weather', e.message));
  if (DEV) {
    const rReg = params.get('rainregime'), rInt = params.get('raini'), rWet = params.get('wetness');
    if (rReg || rInt != null) {
      const intensity = rInt != null ? clamp(Number(rInt), 0, 1) : 0.65;
      world.setWeather({ precip: 'rain', intensity, thunder: params.get('thunder') === '1', fog: 0.05, clouds: 0.9, wind: 0.35 });
      if (rReg) world.setRainRegime(rReg, { lock: true });
    }
    if (rWet != null && Number.isFinite(Number(rWet))) world.setWetness(Number(rWet));
  }
})();

if (DEV) {
  const { mountDevPanel } = await import('./devpanel.js');
  dev = mountDevPanel({ world, sensors, ambient, setWeatherMode, enableCamera: () => enableCamera({ manual: true }), enableMic: () => enableMic({ manual: true }), log, audioContextState: audioState });
}

// ------------------------------------------------------------------ main loop
const MAX_RETURN_CATCHUP_S = 0.5;
let last = performance.now(), sensorTimer = null, rafId = 0, hiddenAt = null;
function startSensorLoop() {
  if (sensorTimer || document.hidden) return;
  sensorTimer = setInterval(() => {
    if (document.hidden) { kiosk.sensorTicksWhileHidden++; return; }
    sensors.tick(performance.now());
  }, 25);
  kiosk.sensorLoopRunning = true;
}
function stopSensorLoop() {
  if (!sensorTimer) return;
  clearInterval(sensorTimer); sensorTimer = null; kiosk.sensorLoopRunning = false;
}
function frame(now) {
  rafId = 0;
  if (document.hidden) { kiosk.rafRunning = false; return; }
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
  for (let left = dt; left > 1e-4; left -= 0.05) world.update(Math.min(0.05, left));
  sound?.update(dt);
  world.render(); dev?.tick(now);
  rafId = requestAnimationFrame(frame);
  kiosk.rafRunning = true;
}
function startRenderLoop() {
  if (rafId || document.hidden) return;
  last = performance.now();
  rafId = requestAnimationFrame(frame);
  kiosk.rafRunning = true;
}
function stopRenderLoop() {
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  kiosk.rafRunning = false;
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = performance.now();
    keepAwake.pause();
    stopSensorLoop();
    stopRenderLoop();
    world.flushSave?.();
  } else {
    const awaySec = hiddenAt != null ? Math.max(0, (performance.now() - hiddenAt) / 1000) : 0;
    hiddenAt = null;
    const catchup = Math.min(MAX_RETURN_CATCHUP_S, awaySec);
    if (catchup > 1e-4) {
      for (let left = catchup; left > 1e-4; left -= 0.05) world.update(Math.min(0.05, left));
      kiosk.catchups++; kiosk.lastCatchupSec = +catchup.toFixed(3);
    }
    keepAwake.resume();
    startSensorLoop();
    startRenderLoop();
  }
});
window.addEventListener('pagehide', () => {
  world.flushSave?.();
  if (relayStatusTimer) clearInterval(relayStatusTimer);
  relay?.stop();
});
if (!document.hidden) { startSensorLoop(); startRenderLoop(); }

// test / debug hook (read-only helpers for the QA harnesses; there is no way to control anyone from the page)
window.__mw = {
  THREE, world, sensors, ambient, events, live, kiosk, perf, relay, keepAwake,
  props: { makeProp, propLibraryStats, PROP_META, propsLoaded },
  snapshot: () => world.snapshot(), get happenings() { return world.theme?.props?.happenings; },
  growth: () => world.theme?.props?.growth?.snapshot(),
  telemetry: () => world.getTelemetry(), resetTelemetry: () => world.resetTelemetry(),
  advance(sec) { for (let i = 0; i < Math.round(sec / 0.05); i++) world.update(0.05); },
  extent() {
    const box = new THREE.Box3().setFromObject(world.theme.group), xs = [], ys = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) { const p = new THREE.Vector3(x, y, z).project(world.camera); xs.push(p.x); ys.push(p.y); }
    return { minX: +Math.min(...xs).toFixed(2), maxX: +Math.max(...xs).toFixed(2), minY: +Math.min(...ys).toFixed(2), maxY: +Math.max(...ys).toFixed(2) };
  },
  groundAt(x, z) {
    const y = world.groundY(x, z);
    const v = new THREE.Vector3(x, y, z).project(world.camera);
    const r = world.renderer.domElement.getBoundingClientRect();
    return { x, y, z, screenX: r.left + (v.x * 0.5 + 0.5) * r.width, screenY: r.top + (-v.y * 0.5 + 0.5) * r.height };
  },
  screenOf(nameOrPt) {
    let v;
    if (typeof nameOrPt === 'string') {
      const ch = world.characters.find((c) => c.name === nameOrPt);
      v = ch.root.position.clone(); v.y += 0.55;
    } else {
      v = new THREE.Vector3(nameOrPt.x, nameOrPt.y ?? world.groundY(nameOrPt.x, nameOrPt.z), nameOrPt.z);
    }
    v.project(world.camera);
    const r = world.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
  },
};
