// The product: a page that is only the world. No start card, no settings, no buttons, no text, no pointer controls.
//   - sensors (camera, microphone) and live weather start by themselves; denied or missing ones are simply skipped
//   - the very first touch/click/key anywhere also arms the microphone (browsers refuse to run audio before a gesture)
//   - ?dev=1 adds a developer panel (used by the QA harnesses); ?sensors=0 / ?live=0 switch those subsystems off; ?rig=toy uses the old procedural bodies
import * as THREE from 'three';
import { World } from './world.js';
import { preloadVictorian } from './victorian.js';
import { SensorHub } from './sensors.js';
import { getLocation, fetchLiveWeather, sunTimes } from './live.js';
import { clamp } from './shapes.js';
import { AmbientMapper } from './ambient.js';
import { WorldSound } from './sound.js';

const params = new URLSearchParams(location.search);
const SOUND = params.get('sound') === '1' || (() => { try { return localStorage.getItem('mw-sound') === '1'; } catch { return false; } })();
let sound = null;                                     // OFF unless asked for (?sound=1): a wall frame must never surprise a room
const DEV = params.has('dev'), SENSORS = params.get('sensors') !== '0', LIVE = params.get('live') !== '0', RIG = params.get('rig') || 'kaykit';
const RAIN_SEED = DEV && params.has('rainseed') ? Number(params.get('rainseed')) : null;
const glass = document.querySelector('#glass');

// ------------------------------------------------------------------ world
const world = new World(glass, { post: params.get('post'), stage: params.get('stage'), rainSeed: Number.isFinite(RAIN_SEED) ? RAIN_SEED : null });
if (RIG === 'kaykit') {
  try { const { preloadKaykit } = await import('./kaykitrig.js'); await preloadKaykit(); world.rigMode = 'kaykit'; }
  catch (e) { console.warn('[microworlds] kaykit rig unavailable:', e); }
}
// Victorian is the sole runtime theme; any unknown or removed ?theme= falls back to victorian cleanly.
const requestedTheme = params.get('theme');
if (requestedTheme && requestedTheme !== 'victorian') console.debug('[microworlds] falling back to victorian for theme:', requestedTheme);
await preloadVictorian();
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
    clearTimeout(live.retry); live.retry = setTimeout(() => { if (live.mode === 'live') refreshLive(); }, 45000); // transient outages: try again shortly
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
    { const st = sunTimes(live.loc.lat, live.loc.lon); if (st) world.setLiveSun(st); } // daylight follows the real sun even if the weather lookup fails
    if (!live.data) await refreshLive();
    applyLive(); clearInterval(live.timer); live.timer = setInterval(refreshLive, 10 * 60 * 1000);
  } else { live.mode = 'preset'; world.setWeather(PRESETS[v]); world.setLiveSun(live.loc ? sunTimes(live.loc.lat, live.loc.lon) : null); }
}
world.setWeather(PRESETS.clear);

// ------------------------------------------------------------------ sensors -> world
// Nothing here recognises a gesture. The AmbientMapper turns raw motion and sound into physical forces (wind, noise, a rare
// tremor) and the little people decide for themselves how to react.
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

// ------------------------------------------------------------------ start by itself
const audioState = () => sensors.audioCtx?.state || 'none';
// Browsers will not run audio until the page has had one user gesture. The first touch/click/key anywhere arms it silently;
// a kiosk Chrome launched with --autoplay-policy=no-user-gesture-required never needs this.
const arm = () => {
  const pending = [sensors.primeAudio()];
  if (SENSORS && !sensors.state.camera && !sensors.state.cameraDenied) pending.push(enableCamera());
  if (SENSORS && !sensors.state.mic && !sensors.state.micDenied) pending.push(enableMic());
  Promise.allSettled(pending).then(() => {
    const sensorsSettled = !SENSORS || ((sensors.state.camera || sensors.state.cameraDenied) && (sensors.state.mic || sensors.state.micDenied));
    const needAudio = SOUND || sensors.state.mic;
    const soundSettled = !needAudio || !sensors.audioCtx || audioState() === 'running';
    if (soundSettled && sensorsSettled) for (const ev of ['pointerdown', 'keydown', 'touchend', 'click']) removeEventListener(ev, arm);
  });
};
for (const ev of ['pointerdown', 'keydown', 'touchend', 'click']) addEventListener(ev, arm, { passive: true });
(async function boot() {
  sensors.primeAudio();
  if (SOUND && sensors.audioCtx) { sound = new WorldSound(sensors.audioCtx, world); window.__sound = sound; }
  if (SENSORS) await Promise.allSettled([enableCamera(), enableMic()]);
  await setWeatherMode(LIVE ? 'live' : 'clear').catch((e) => log('Weather', e.message));
  // Dev-only rain/lightning QA query overrides (never active in product mode without ?dev=1)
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

// ------------------------------------------------------------------ kiosk resilience: wake lock, hidden-tab pause, pagehide flush
const kiosk = { wakeRequests: 0, wakeActive: false, sensorTicksWhileHidden: 0, catchups: 0, lastCatchupSec: 0, sensorLoopRunning: false, rafRunning: false };
let wakeSentinel = null, wakePending = false, wakeRetryTimer = null;
async function requestWakeLock() {
  if (document.hidden || wakeSentinel || wakePending || !navigator.wakeLock?.request) return;
  wakePending = true;
  try {
    kiosk.wakeRequests++;
    const s = await navigator.wakeLock.request('screen');
    wakeSentinel = s; kiosk.wakeActive = true;
    s.addEventListener?.('release', () => {
      if (wakeSentinel === s) { wakeSentinel = null; kiosk.wakeActive = false; }
      if (!document.hidden) { clearTimeout(wakeRetryTimer); wakeRetryTimer = setTimeout(() => { requestWakeLock(); }, 250); }
    }, { once: true });
  } catch { kiosk.wakeActive = false; }
  finally { wakePending = false; }
}
requestWakeLock();

if (DEV) {
  const { mountDevPanel } = await import('./devpanel.js');
  dev = mountDevPanel({ world, sensors, ambient, setWeatherMode, enableCamera: () => enableCamera({ manual: true }), enableMic: () => enableMic({ manual: true }), log, audioContextState: audioState });
}

// ------------------------------------------------------------------ main loop
const MAX_RETURN_CATCHUP_S = 0.5;
let last = performance.now(), sensorTimer = null, rafId = 0, hiddenAt = null;
// The room is sensed on its own clock, not the render's: a slow frame never delays noticing a light switch or a bang.
// Both the 25 ms sensor interval and rAF pause while the page is hidden so an occluded tab burns no CPU.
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
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now; // a long stall (hidden tab) must not teleport anyone
  // The picture NEVER changes perspective: the camera is a fixed window into the world. People in the room affect the
  // villagers (wind, noise, light, greetings) but nothing the sensors see ever steers the view.
  for (let left = dt; left > 1e-4; left -= 0.05) world.update(Math.min(0.05, left));   // keep real time on a slow screen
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
    clearTimeout(wakeRetryTimer);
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
    requestWakeLock();
    startSensorLoop();
    startRenderLoop();
  }
});
window.addEventListener('pagehide', () => { world.flushSave?.(); });
if (!document.hidden) { startSensorLoop(); startRenderLoop(); }

// test / debug hook (read-only helpers for the QA harnesses; there is no way to control anyone from the page)
window.__mw = { THREE, 
  world, sensors, ambient, events, live, kiosk, snapshot: () => world.snapshot(), get happenings() { return world.theme?.props?.happenings; },
  telemetry: () => world.getTelemetry(), resetTelemetry: () => world.resetTelemetry(),
  // deterministic fast-forward for tests (no rendering): advance(seconds) steps the sim in 50 ms ticks
  advance(sec) { for (let i = 0; i < Math.round(sec / 0.05); i++) world.update(0.05); },
  extent() { // projected bounds of the diorama in NDC (-1..1), for framing checks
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
