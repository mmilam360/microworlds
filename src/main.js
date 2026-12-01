import * as THREE from 'three';
import { World } from './world.js';
import { SensorHub } from './sensors.js';
import { getLocation, fetchLiveWeather, sunTimes, DEFAULT_LOCATION } from './live.js';
import { clamp } from './shapes.js';
import { AmbientMapper } from './ambient.js';

const $ = (s) => document.querySelector(s);
const glass = $('#glass');

// ------------------------------------------------------------------ world
const world = new World(glass);
const RIG = new URLSearchParams(location.search).get('rig') === 'kenney';
document.body.classList.toggle('box3d', false); // set properly once the theme lands (the rig may need a preload first)
if (RIG) { world.rigMode = 'kenney'; await worldPreload(); }
world.setTheme('winterbox');
document.body.classList.toggle('box3d', !!world.theme.view); // the first theme event fires before onEvent is attached, so set page mode explicitly

async function worldPreload() { const { preloadRigs } = await import('./kenneyrig.js'); await preloadRigs(); }
// no pointer controls: the little people cannot be clicked, dragged or sent anywhere. They only respond to the environment.
const sensors = new SensorHub();

// ------------------------------------------------------------------ event log + badge
const logEl = $('#log'); const events = [];
function log(msg, detail = '') {
  events.push({ t: Date.now(), msg, detail });
  const li = document.createElement('li'); li.innerHTML = `<b>${msg}</b> ${detail}`;
  logEl.prepend(li); while (logEl.children.length > 9) logEl.lastChild.remove();
}
const badge = () => {}; // the frame never shows UI text; events go to the side-panel log only
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 5500); } // errors only
const gear = $('#panelShow'); let gearT = 0;
const wakeGear = () => { gear.classList.remove('idle'); clearTimeout(gearT); gearT = setTimeout(() => gear.classList.add('idle'), 3500); };
['pointermove', 'pointerdown', 'keydown'].forEach((ev) => addEventListener(ev, wakeGear, { passive: true }));
world.onEvent = (e) => {
  if (e.type === 'theme') document.body.classList.toggle('box3d', !!world.theme.view);
  if (e.type === 'quake') { log('Earthquake'); badge('Earthquake'); }
  else if (e.type === 'gust') { log('Gust', `level ${e.level.toFixed(2)}`); badge('Gust of wind'); }
  else if (e.type === 'lightning') log('Lightning');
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
    // transient outages: try again shortly
    clearTimeout(live.retry); live.retry = setTimeout(() => { if (live.mode === 'live') refreshLive(); }, 45000);
    if (!live.data) $('#liveInfo').textContent = `Live weather unavailable (${e.message}). Retrying.`;
    log('Live weather failed', e.message);
    if (!live.data) toast('Could not reach a weather service, so the frame is using its own weather and will keep trying.');
  }
}
function applyLive() {
  const d = live.data; if (!d) return;
  world.setWeather(d.weather); world.setLiveSun({ sunrise: d.sunrise, sunset: d.sunset });
  $('#liveInfo').textContent = `${live.loc.label}: ${d.weather.label}, ${Math.round(d.tempC)} C. Sunrise ${new Date(d.sunrise).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, sunset ${new Date(d.sunset).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`;
}
async function setWeatherMode(v) {
  setSeg('#wxSeg', v);
  if (v === 'live') {
    live.mode = 'live';
    if (!live.loc) { $('#liveInfo').textContent = 'Finding your location...'; live.loc = await getLocation(); }
    { const st = sunTimes(live.loc.lat, live.loc.lon); if (st) world.setLiveSun(st); } // daylight follows the real sun even if the weather lookup fails
    if (!live.data) await refreshLive();
    applyLive(); clearInterval(live.timer); live.timer = setInterval(refreshLive, 10 * 60 * 1000);
  } else { live.mode = 'preset'; world.setWeather(PRESETS[v]); $('#liveInfo').textContent = live.data ? 'Live weather paused. Click Live to resume.' : 'Live weather off.'; world.setLiveSun(live.loc ? sunTimes(live.loc.lat, live.loc.lon) : null); }
}

// ------------------------------------------------------------------ panel wiring
function setSeg(sel, v) { document.querySelectorAll(`${sel} button`).forEach((b) => b.classList.toggle('on', b.dataset.v === v)); }
document.querySelectorAll('#themeSeg button').forEach((b) => b.addEventListener('click', () => { world.setTheme(b.dataset.v); setSeg('#themeSeg', b.dataset.v); badge(b.textContent); log('Theme', b.textContent); }));
document.querySelectorAll('#timeSeg button').forEach((b) => b.addEventListener('click', () => { world.setTimeMode(b.dataset.v); setSeg('#timeSeg', b.dataset.v); log('Time', b.textContent); }));
document.querySelectorAll('#wxSeg button').forEach((b) => b.addEventListener('click', () => { setWeatherMode(b.dataset.v); log('Weather', b.textContent); }));
document.querySelectorAll('#audSeg button').forEach((b) => b.addEventListener('click', () => { sensors.setAudienceMode(b.dataset.v); setSeg('#audSeg', b.dataset.v); world.setViewer({ audience: sensors.state.audience }); log('Audience', b.dataset.v); }));
const actions = {
  quake: () => world.quake(1), gustL: () => world.gust(1, -1), gustR: () => world.gust(1, 1), gust: () => world.gust(1),
  visitor: () => { world.setViewer({ present: true }); world.waveAtViewer(); }, wave: () => actions.visitor(),
  startle: () => world.noise(0.8), cheer: () => world.cheer(), event: () => { const e = world.director.pickEvent({ night: world.env.night, daylight: 1 - world.env.night, precip: world.env.precipKind, overcast: world.env.overcast, lively: 0 }); if (e) world.director.trigger(e.id); },
  lights: () => { world.setRoomDark(!world.time.roomDark); log('Lights', world.time.roomDark ? 'off' : 'on'); },
};
document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => actions[b.dataset.act]()));
const KEYS = { e: 'quake', g: 'gust', a: 'gustL', d: 'gustR', w: 'visitor', x: 'startle', v: 'event', l: 'lights' };
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (KEYS[k]) actions[KEYS[k]]();
  else if (k === '1') { world.setTheme('winterbox'); setSeg('#themeSeg', 'winterbox'); }
  else if (k === '2') { world.setTheme('winter'); setSeg('#themeSeg', 'winter'); }
  else if (k === '3') { world.setTheme('island'); setSeg('#themeSeg', 'island'); }
  else if (k === 'h') document.body.classList.toggle('nopanel');
  else if (k === 'f') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); }
  else if (k === 'r') setWeatherMode('rain'); else if (k === 's') setWeatherMode('snow'); else if (k === 't') setWeatherMode('storm'); else if (k === 'o') setWeatherMode('fog'); else if (k === 'n') { const m = world.time.mode === 'night' ? 'auto' : 'night'; world.setTimeMode(m); setSeg('#timeSeg', m); }
  else if (k === 'k') { sensors.setAudienceMode('kid'); setSeg('#audSeg', 'kid'); world.setViewer({ present: true, audience: 'kid' }); }
});
$('#panelHide').addEventListener('click', () => { document.body.classList.add('nopanel'); $('#panelShow').hidden = false; wakeGear(); });
$('#panelShow').addEventListener('click', () => { document.body.classList.remove('nopanel'); $('#panelShow').hidden = true; });

$('#rngMotion').addEventListener('input', (e) => { sensors.settings.motionThreshold = 58 - Number(e.target.value); sensors.applySettings(); });
$('#rngBlow').addEventListener('input', (e) => { sensors.settings.blowSens = Number(e.target.value) / 100; sensors.applySettings(); });
$('#rngDark').addEventListener('input', (e) => { const v = Number(e.target.value); sensors.settings.lightOff = v; sensors.settings.lightOn = v + 20; sensors.applySettings(); });
$('#chkParallax').addEventListener('change', (e) => { sensors.settings.parallax = e.target.checked; });

// ------------------------------------------------------------------ sensors -> world
// Nothing here recognises a gesture. The AmbientMapper turns raw motion and sound into physical forces (wind, noise, a rare
// tremor) and the little people decide for themselves how to react.
const ambient = new AmbientMapper();
sensors.on('motion', (m) => {
  for (const ev of ambient.pushMotion(m.t, { energy: m.energy, cx: m.energy > 0.003 ? m.cx : null })) if (ev.type === 'gust') { log('Rushed past', `${ev.dir > 0 ? 'to the right' : 'to the left'}, force ${ev.level.toFixed(2)}`); world.gust(ev.level, ev.dir); }
  world.setBreeze(ambient.breeze);
});
sensors.on('audio', (a) => {
  for (const ev of ambient.pushAudio(a.t, a)) {
    if (ev.type === 'noise') { log('Loud noise', `level ${ev.level.toFixed(2)}`); world.noise(ev.level); }
    else if (ev.type === 'thump') { log('Heavy thump', `level ${ev.level.toFixed(2)}`); world.quake(clamp(0.45 + ev.level * 0.5, 0.45, 0.95)); }
  }
  world.setLively(ambient.lively); world.setAudioLevel(ambient.level);
});
sensors.on('blow', (b) => { log('Air on the microphone', `level ${b.level.toFixed(2)}`); world.gust(clamp(0.55 + b.level * 0.9, 0.55, 1.4)); }); // blowing on the frame is a real physical push
sensors.on('lights', (e) => { log('Room lights', e.on ? 'on' : 'off'); world.setRoomDark(!e.on); badge(e.on ? 'Good morning' : 'Lights out'); });
sensors.on('presence', (p) => { log('Presence', p.present ? `someone is here (${p.people})` : 'nobody'); world.setViewer({ present: p.present, people: p.people }); });
sensors.on('audience', (a) => { log('Audience', a.value); world.setViewer({ audience: a.value }); setSeg('#audSeg', sensors.settings.audienceMode); });

async function enableCamera() {
  try { await sensors.startCamera({ vision: true }); $('#btnCam').classList.add('on'); $('#btnCam').textContent = 'Camera on'; log('Camera', 'started'); }
  catch (e) { log('Camera failed', e.message); toast(/denied|NotAllowed|Permission/i.test(e.message || e.name || '') ? 'Camera is blocked. Allow it in your browser settings to let the frame see the room.' : `Camera unavailable: ${e.message}`); }
}
async function enableMic() {
  try { await sensors.startMic(); $('#btnMic').classList.add('on'); $('#btnMic').textContent = 'Microphone on'; log('Microphone', 'started'); }
  catch (e) { log('Microphone failed', e.message); toast(/denied|NotAllowed|Permission/i.test(e.message || e.name || '') ? 'Microphone is blocked, so blowing on the frame will not work.' : `Microphone unavailable: ${e.message}`); }
}
$('#btnCam').addEventListener('click', enableCamera);
$('#btnMic').addEventListener('click', enableMic);

// ------------------------------------------------------------------ start overlay
async function start({ cam, mic, liveWx }) {
  sensors.primeAudio(); // iOS only lets an AudioContext start inside the tap that began everything, so create it before any await
  $('#start').classList.add('gone');
  document.body.classList.add('nopanel'); $('#panelShow').hidden = false; gear.classList.add('idle'); // observe mode: nothing on screen but the world; moving the mouse / tapping reveals the settings button
  if (cam) await enableCamera();
  if (mic) await enableMic();
  if (liveWx) await setWeatherMode('live'); else setWeatherMode('clear');
}
$('#go').addEventListener('click', () => start({ cam: $('#optCam').checked, mic: $('#optMic').checked, liveWx: $('#optLive').checked }));
$('#goNoSensors').addEventListener('click', () => start({ cam: false, mic: false, liveWx: $('#optLive').checked }));
setSeg('#themeSeg', 'winterbox'); setSeg('#timeSeg', 'auto'); setSeg('#wxSeg', 'clear'); setSeg('#audSeg', 'auto');
world.setWeather(PRESETS.clear);

// ------------------------------------------------------------------ preview + status
const prev = $('#camPreview'), pctx = prev.getContext('2d');
function drawPreview() {
  const s = sensors.state, v = sensors.video;
  pctx.fillStyle = '#0d0f13'; pctx.fillRect(0, 0, prev.width, prev.height);
  if (!s.camera || !v || v.readyState < 2) { pctx.fillStyle = '#566'; pctx.font = '13px system-ui'; pctx.fillText('Camera off', 12, 22); return; }
  pctx.save(); pctx.translate(prev.width, 0); pctx.scale(-1, 1); pctx.drawImage(v, 0, 0, prev.width, prev.height); pctx.restore();
  pctx.strokeStyle = '#e0644f'; pctx.lineWidth = 2;
  for (const f of s.faceBoxes) pctx.strokeRect((f.cx - f.w / 2) * prev.width, (f.cy - f.h / 2) * prev.height, f.w * prev.width, f.h * prev.height);
  if (s.motion.energy > 0) { pctx.fillStyle = 'rgba(255,255,255,.85)'; pctx.beginPath(); pctx.arc(s.motion.cx * prev.width, s.motion.cy * prev.height, 6, 0, 7); pctx.fill(); }
}
let statT = 0;
function updateStatus(now) {
  if (now - statT < 120) return; statT = now;
  const s = sensors.state;
  $('#sPresence').textContent = s.camera ? (s.presence ? 'Someone is here' : 'Nobody') : '-';
  $('#sPeople').textContent = s.camera ? (sensors.faceDetector ? String(s.people) : (s.presence ? '1+ (motion only)' : '0')) : '-';
  $('#sVision').textContent = s.vision === 'unavailable' ? `unavailable: ${(s.visionError || '').slice(0, 60)}` : s.vision;
  $('#sLights').textContent = s.camera ? `${s.lightsOn ? 'On' : 'Off'} (${Math.round(s.brightness)})` : '-';
  $('#barMotion').style.width = `${Math.min(100, s.motion.energy * 500)}%`;
  $('#barBlow').style.width = `${Math.min(100, Math.max(s.blow, 0) * 100)}%`;
  drawPreview();
}

// ------------------------------------------------------------------ main loop
let last = performance.now();
function frame(now) {
  const dt = (now - last) / 1000; last = now;
  sensors.tick(now);
  const s = sensors.state;
  if (s.camera && sensors.settings.parallax && s.head.valid) world.setViewerHead(s.head.x, s.head.y, true);
  else if (s.camera && sensors.settings.parallax && s.presence && s.motion.energy > 0.01) world.setViewerHead(s.motion.cx, s.motion.cy, true);
  else world.setViewerHead(0.5, 0.5, false);
  world.update(dt); world.render(); updateStatus(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// test / debug hook
window.__mw = {
  world, sensors, events, live, snapshot: () => world.snapshot(), start,
  // deterministic fast-forward for tests (no rendering): advance(seconds) steps the sim in 50 ms ticks
  advance(sec) { for (let i = 0; i < Math.round(sec / 0.05); i++) world.update(0.05); },
  extent() { // projected bounds of the diorama in NDC (-1..1), for framing checks
    const box = new THREE.Box3().setFromObject(world.theme.group), xs = [], ys = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) { const p = new THREE.Vector3(x, y, z).project(world.camera); xs.push(p.x); ys.push(p.y); }
    return { minX: +Math.min(...xs).toFixed(2), maxX: +Math.max(...xs).toFixed(2), minY: +Math.min(...ys).toFixed(2), maxY: +Math.max(...ys).toFixed(2) };
  },
  groundAt(clientX, clientY) { // world (x, z) under a screen point
    const r = world.renderer.domElement.getBoundingClientRect(), v = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(v, world.camera); const p = new THREE.Vector3();
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? { x: +p.x.toFixed(2), z: +p.z.toFixed(2) } : null;
  },
  screenOf(name) {
    const ch = world.characters.find((c) => c.name === name); const v = ch.root.position.clone(); v.y += 0.55; v.project(world.camera);
    const r = world.renderer.domElement.getBoundingClientRect(); return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
  },
};
