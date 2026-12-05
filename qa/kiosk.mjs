// Kiosk resilience, Victorian default post=2 cold boot, synthetic permission-denial sensor wiring, and offline cold breath.
//   1. Cold boot at default post=2: first render nonblank, 18 villagers, zero errors, time-to-first-frame recorded
//   2. Wake lock acquired on boot, re-acquired on sentinel 'release', and re-acquired on visibilitychange
//   3. Hidden tab pauses the 25 ms sensor interval and rAF loop; returning catches up with bounded dt (<= 0.5 s) and no teleports
//   4. Synthetic getUserMedia permission denial: no re-prompt storm on clicks/keys/touches; world keeps running cleanly
//   5. Trample persistence cadence: drastically fewer writes than every 30 s, plus immediate pagehide flush
//   6. Offline (live=0) Victorian villagers emit cold-breath puffs
//   node qa/kiosk.mjs          (needs the local server on :5173)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });

// Inject synthetic wakeLock + denied getUserMedia + controllable document.hidden + localStorage write counter
await ctx.addInitScript(() => {
  window.__kioskTest = { wakeSentinels: [], gumCalls: [], storageWrites: [] };

  // Controllable document.hidden for testing visibilitychange without OS-level tab minimization
  let fakeHidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => fakeHidden });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (fakeHidden ? 'hidden' : 'visible') });
  window.__setHidden = (h) => { fakeHidden = !!h; document.dispatchEvent(new Event('visibilitychange')); };

  // Synthetic WakeLock API
  const wakeLock = {
    async request(type) {
      const listeners = [];
      const sentinel = {
        type, released: false,
        addEventListener(ev, fn) { if (ev === 'release') listeners.push(fn); },
        async release() { if (this.released) return; this.released = true; for (const fn of listeners.splice(0)) fn(new Event('release')); },
      };
      window.__kioskTest.wakeSentinels.push(sentinel);
      return sentinel;
    },
  };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: wakeLock });

  // Synthetic getUserMedia that explicitly denies permissions (NotAllowedError)
  const deniedMedia = {
    async getUserMedia(constraints) {
      window.__kioskTest.gumCalls.push({ t: performance.now(), constraints });
      const err = new DOMException('Permission denied by test', 'NotAllowedError');
      throw err;
    },
  };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: deniedMedia });

  // Count localStorage writes
  const origSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    window.__kioskTest.storageWrites.push({ key: k, bytes: String(v).length, t: performance.now() });
    return origSetItem.call(this, k, v);
  };
});

const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('console', (m) => { if (m.type() === 'error' && !/favicon|AudioContext was not allowed/i.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });

// 1. Cold boot Victorian at DEFAULT post=2 with sensors=1 (denied) and live=0 (offline)
const t0 = Date.now();
await p.goto(`${BASE}?theme=victorian&sensors=1&live=0`, { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18 && window.__mw.world.t > 0, null, { timeout: 120000 });
const firstFrameMs = Date.now() - t0;

// Verify first render is nonblank at default post=2 and zero DOM UI overlay
const boot = await p.evaluate(() => {
  const mw = window.__mw, w = mw.world;
  w._camera(); w.render();
  const c = w.renderer.domElement, t = document.createElement('canvas'); t.width = 64; t.height = 36;
  const g = t.getContext('2d'); g.drawImage(c, 0, 0, 64, 36); const d = g.getImageData(0, 0, 64, 36).data;
  const seen = new Set(); let sum = 0;
  for (let i = 0; i < d.length; i += 4) { seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`); sum += (d[i] + d[i + 1] + d[i + 2]) / 3; }
  const visibleUi = [...document.querySelectorAll('body > *')].filter((el) => el.id !== 'wall' && el.tagName !== 'SCRIPT' && getComputedStyle(el).display !== 'none' && getComputedStyle(el).opacity !== '0' && el.getBoundingClientRect().width > 0).length;
  const bodyText = (document.body.innerText || '').trim();
  return {
    theme: w.themeId, chars: w.characters.length, postLevel: w.post?.level ?? null,
    distinctColors: seen.size, meanLuma: +(sum / (64 * 36)).toFixed(1),
    visibleUi, bodyText,
    cam: [w.camera.position.x, w.camera.position.y, w.camera.position.z],
    wakeCount: window.__kioskTest.wakeSentinels.length,
    wakeActive: mw.kiosk.wakeActive,
    gumCallsAtBoot: window.__kioskTest.gumCalls.length,
    camDenied: mw.sensors.state.cameraDenied,
    micDenied: mw.sensors.state.micDenied,
  };
});
console.log('boot', JSON.stringify({ ...boot, firstFrameMs }));
assert.equal(boot.theme, 'victorian');
assert.equal(boot.chars, 18, 'Victorian must boot with 18 villagers');
assert.equal(boot.postLevel, 2, 'default post level must be 2');
assert.ok(boot.distinctColors > 40 && boot.meanLuma > 5, 'first render must be nonblank: ' + JSON.stringify(boot));
assert.equal(boot.visibleUi, 0, 'zero visible DOM overlays in product view');
assert.equal(boot.bodyText, '', 'zero text in product view');
assert.deepEqual(boot.cam, [0, 17, 56], 'fixed camera preserved');
assert.ok(boot.wakeCount >= 1 && boot.wakeActive, 'wake lock requested on boot');
assert.equal(boot.gumCallsAtBoot, 2, 'boot attempts camera + mic once each');
assert.equal(boot.camDenied, true, 'camera denial tracked');
assert.equal(boot.micDenied, true, 'mic denial tracked');

// 2. Synthetic permission denial: user interactions must NOT re-prompt getUserMedia
await p.mouse.click(200, 200);
await p.keyboard.press('Space');
await p.mouse.click(400, 300);
await p.waitForTimeout(300);
const gumAfterClicks = await p.evaluate(() => window.__kioskTest.gumCalls.length);
console.log('gumAfterClicks', gumAfterClicks);
assert.equal(gumAfterClicks, 2, 'explicit getUserMedia denial must not re-prompt on user gestures');

// 3. WakeLock re-acquisition on sentinel 'release'
await p.evaluate(async () => { await window.__kioskTest.wakeSentinels[0].release(); });
await p.waitForTimeout(500);
const afterRelease = await p.evaluate(() => ({ count: window.__kioskTest.wakeSentinels.length, active: window.__mw.kiosk.wakeActive }));
console.log('wakeAfterRelease', JSON.stringify(afterRelease));
assert.ok(afterRelease.count >= 2 && afterRelease.active, 'wakeLock must re-acquire after sentinel release');

// 4. Hidden tab pauses 25 ms sensor interval & rAF, flushes saves; returning re-acquires wakeLock & runs bounded catch-up
const vis = await p.evaluate(async () => {
  const mw = window.__mw, w = mw.world;
  let sensorTicksWhileHidden = 0;
  const origTick = mw.sensors.tick.bind(mw.sensors);
  mw.sensors.tick = (now) => { if (document.hidden) sensorTicksWhileHidden++; return origTick(now); };

  // Hide the tab and simulate OS releasing wakeLock while hidden
  window.__setHidden(true);
  const lastSentinel = window.__kioskTest.wakeSentinels[window.__kioskTest.wakeSentinels.length - 1];
  await lastSentinel.release();
  const stateWhileHidden = {
    sensorLoopRunning: mw.kiosk.sensorLoopRunning,
    rafRunning: mw.kiosk.rafRunning,
    wakeActive: mw.kiosk.wakeActive,
  };
  const simT0 = w.t;
  await new Promise((r) => setTimeout(r, 400));                                    // 400 ms hidden (~16 intervals if it weren't paused)
  const simT1 = w.t;

  // Return to visible: check bounded catch-up, no teleport, wakeLock re-acquired, loops resumed
  const posBefore = new Map(w.characters.filter((c) => !c.hidden).map((c) => [c.name, { x: c.x, z: c.z }]));
  window.__setHidden(false);
  await new Promise((r) => setTimeout(r, 150));
  let maxJump = 0;
  for (const c of w.characters) {
    if (c.hidden) continue;
    const prev = posBefore.get(c.name);
    if (prev) maxJump = Math.max(maxJump, Math.hypot(c.x - prev.x, c.z - prev.z));
  }
  mw.sensors.tick = origTick;
  return {
    stateWhileHidden,
    sensorTicksWhileHidden,
    simDriftWhileHidden: +(simT1 - simT0).toFixed(3),
    resumed: {
      sensorLoopRunning: mw.kiosk.sensorLoopRunning,
      rafRunning: mw.kiosk.rafRunning,
      wakeActive: mw.kiosk.wakeActive,
      wakeCount: window.__kioskTest.wakeSentinels.length,
      catchups: mw.kiosk.catchups,
      lastCatchupSec: mw.kiosk.lastCatchupSec,
      maxJump: +maxJump.toFixed(3),
    },
  };
});
console.log('visibility', JSON.stringify(vis));
assert.equal(vis.stateWhileHidden.sensorLoopRunning, false, 'sensor 25 ms interval must pause when hidden');
assert.equal(vis.stateWhileHidden.rafRunning, false, 'rAF loop must pause when hidden');
assert.equal(vis.sensorTicksWhileHidden, 0, 'zero sensor ticks while hidden');
assert.equal(vis.simDriftWhileHidden, 0, 'simulation must not burn ticks while hidden');
assert.equal(vis.resumed.sensorLoopRunning, true, 'sensor loop resumes when visible');
assert.equal(vis.resumed.rafRunning, true, 'rAF loop resumes when visible');
assert.equal(vis.resumed.wakeActive, true, 'wake lock re-acquired on visibilitychange');
assert.ok(vis.resumed.lastCatchupSec > 0 && vis.resumed.lastCatchupSec <= 0.5, `catch-up dt must be bounded <= 0.5 s (got ${vis.resumed.lastCatchupSec})`);
assert.ok(vis.resumed.maxJump < 2.5, `no teleport storm on tab return (maxJump ${vis.resumed.maxJump} m)`);

// 5. Persistence cadence over 10 simulated minutes + hidden-villager snowfall decay + pagehide flush + offline Victorian cold breath
const kioskSim = await p.evaluate(() => {
  const mw = window.__mw, w = mw.world;
  const up = w.update.bind(w); w.update = () => {}; w.render = () => {};
  w.setTimeMode('day'); w.settleHour(); w.director.nextEventIn = 1e9;
  w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 });
  const shedSt = w.theme.props.setpieces?.state; if (shedSt) shedSt.nextBlow = 1e9;

  // Clear write log, step 600 simulated seconds (10 min) of normal 18-villager daytime walking:
  // old code wrote 41.8 KB 20 times in 10 min (every 30 s); with TRAMPLE_CHANGE_DELTA=0.035 normal walking rides the >= 5 min heartbeat
  window.__kioskTest.storageWrites.length = 0;
  const b0 = w.breaths || 0;
  for (let i = 0; i < 180 * 20; i++) up(0.05);
  const breathsIn3Min = (w.breaths || 0) - b0;
  for (let i = 0; i < 420 * 20; i++) up(0.05);
  const trampleWrites10Min = window.__kioskTest.storageWrites.filter((x) => x.key === 'mw-trample-v1').length;

  // Dispatch pagehide -> flushes any pending wear, then hide all villagers and run heavy snowfall decay:
  // snowfall decay must mark trampleSaver dirty even when no villagers are stamping!
  window.dispatchEvent(new Event('pagehide'));
  window.__kioskTest.storageWrites.length = 0;
  for (const c of w.characters) { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }
  w.setWeather({ precip: 'snow', intensity: 0.95, thunder: false, fog: 0, clouds: 0.9, wind: 0.1 });
  for (let i = 0; i < 10 * 20; i++) up(0.05);
  window.dispatchEvent(new Event('pagehide'));
  const snowFlushWrites = window.__kioskTest.storageWrites.filter((x) => x.key === 'mw-trample-v1').length;
  const savedLen = (localStorage.getItem('mw-trample-v1') || '').length;
  return { breathsIn3Min, trampleWrites10Min, snowFlushWrites, savedLen };
});
console.log('kioskSim', JSON.stringify(kioskSim));
assert.ok(kioskSim.breathsIn3Min >= 60, `offline Victorian must emit cold-breath puffs (${kioskSim.breathsIn3Min} in 3 min)`);
assert.ok(kioskSim.trampleWrites10Min >= 1 && kioskSim.trampleWrites10Min <= 3, `10 min normal walking must ride >=5 min heartbeat (1..3 writes, got ${kioskSim.trampleWrites10Min})`);
assert.ok(kioskSim.snowFlushWrites >= 1 && kioskSim.savedLen > 500, 'snowfall decay while villagers are hidden must mark dirty and flush on pagehide');

// 6. Audio unlock listener survival: non-activating keydown (Escape) on suspended AudioContext must NOT detach arm() before a real click
const pAudio = await ctx.newPage();
pAudio.on('pageerror', (e) => errs.push('audioPage: ' + e.message));
await pAudio.addInitScript(() => {
  // Simulate browser autoplay gate where non-activating keydown (Escape) fails to resume AudioContext, while a real click unlocks it
  let clickUnlocked = false;
  window.addEventListener('click', () => { clickUnlocked = true; }, true);
  const OrigAC = window.AudioContext || window.webkitAudioContext;
  class GatedAudioContext extends OrigAC {
    constructor(...args) {
      super(...args);
      this._gated = true;
      this._resumeCalls = 0;
    }
    get state() { return this._gated ? 'suspended' : 'running'; }
    resume() {
      this._resumeCalls++;
      if (clickUnlocked) this._gated = false;
      return Promise.resolve();
    }
  }
  window.AudioContext = GatedAudioContext;
  if (window.webkitAudioContext) window.webkitAudioContext = GatedAudioContext;
});
await pAudio.goto(`${BASE}?sound=1&sensors=0&live=0&post=0`, { waitUntil: 'load' });
await pAudio.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
await pAudio.keyboard.press('Escape');
await pAudio.waitForTimeout(150);
const afterEscape = await pAudio.evaluate(() => ({ state: window.__mw.sensors.audioCtx?.state, resumes: window.__mw.sensors.audioCtx?._resumeCalls || 0 }));
await pAudio.mouse.click(200, 200);
await pAudio.waitForTimeout(150);
const afterClick = await pAudio.evaluate(() => ({ state: window.__mw.sensors.audioCtx?.state, resumes: window.__mw.sensors.audioCtx?._resumeCalls || 0 }));
await pAudio.close();
console.log('audioArm', JSON.stringify({ afterEscape, afterClick }));
assert.equal(afterEscape.state, 'suspended', 'Escape key should leave gated AudioContext suspended');
assert.equal(afterClick.state, 'running', 'subsequent real click must still reach arm() and unlock AudioContext');
assert.ok(afterClick.resumes > afterEscape.resumes, 'arm() listener must remain attached after Escape until AudioContext runs');

// 7. Default SOUND=0 + active mic: non-activating Escape must NOT detach arm() while AudioContext is still suspended for mic/BlowDetector
const pMic = await ctx.newPage();
pMic.on('pageerror', (e) => errs.push('micPage: ' + e.message));
await pMic.addInitScript(() => {
  let clickUnlocked = false;
  window.addEventListener('click', () => { clickUnlocked = true; }, true);
  // Force analyser fallback path (no MediaStreamTrackProcessor) with an active mic stream + autoplay-gated AudioContext
  try { Object.defineProperty(window, 'MediaStreamTrackProcessor', { configurable: true, value: undefined }); } catch {}
  const OrigAC = window.AudioContext || window.webkitAudioContext;
  class GatedMicAudioContext extends OrigAC {
    constructor(...args) { super(...args); this._gated = true; this._resumeCalls = 0; }
    get state() { return this._gated ? 'suspended' : 'running'; }
    resume() { this._resumeCalls++; if (clickUnlocked) this._gated = false; return Promise.resolve(); }
    createMediaStreamSource() { return { connect() {} }; }
  }
  window.AudioContext = GatedMicAudioContext;
  if (window.webkitAudioContext) window.webkitAudioContext = GatedMicAudioContext;
  const fakeMicStream = { getAudioTracks: () => [{ kind: 'audio', stop() {} }], getTracks: () => [{ kind: 'audio', stop() {} }] };
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: async (constraints) => {
        if (constraints?.audio) return fakeMicStream;
        const e = new Error('Camera denied by user'); e.name = 'NotAllowedError'; throw e;
      },
    },
  });
});
await pMic.goto(`${BASE}?sensors=1&live=0&post=0`, { waitUntil: 'load' }); // default SOUND=0, SENSORS=1
await pMic.waitForFunction(() => window.__mw?.world?.characters?.length === 18 && window.__mw?.sensors?.state?.mic === true, null, { timeout: 120000 });
await pMic.keyboard.press('Escape');
await pMic.waitForTimeout(150);
const micAfterEscape = await pMic.evaluate(() => ({ mic: window.__mw.sensors.state.mic, micPath: window.__mw.sensors.state.micPath, state: window.__mw.sensors.audioCtx?.state, resumes: window.__mw.sensors.audioCtx?._resumeCalls || 0 }));
await pMic.mouse.click(200, 200);
await pMic.waitForTimeout(150);
const micAfterClick = await pMic.evaluate(() => ({ mic: window.__mw.sensors.state.mic, state: window.__mw.sensors.audioCtx?.state, resumes: window.__mw.sensors.audioCtx?._resumeCalls || 0 }));
await pMic.close();
console.log('audioArmMicDefault', JSON.stringify({ micAfterEscape, micAfterClick }));
assert.equal(micAfterEscape.mic, true, 'mic must be active in default SOUND=0 test');
assert.equal(micAfterEscape.state, 'suspended', 'Escape key should leave mic AudioContext suspended');
assert.equal(micAfterClick.state, 'running', 'subsequent real click must unlock AudioContext for active mic even when SOUND=0');
assert.ok(micAfterClick.resumes > micAfterEscape.resumes, 'arm() must stay attached after Escape when mic is active and SOUND=0');

assert.equal(errs.length, 0, 'page/console errors: ' + errs.join(' | '));
await b.close();
console.log('KIOSK_PASS');
