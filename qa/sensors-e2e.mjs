// End-to-end sensor test in real Chromium: a fake camera streams a REAL face video through getUserMedia, the page runs its
// actual pipeline (80x60 frame analysis + MediaPipe WASM face detector + mic analyser + geolocation + Open-Meteo),
// and we assert what the world did with it.
//   VIDEO=lit  -> expects: camera+mic started, face detected, adult audience, presence, live weather, lights stay ON
//   VIDEO=dark -> expects: lights-off detected and the world pushed into night
import assert from 'node:assert/strict';
import { sunTimes, daylightFactor } from '../src/live.js';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const URL_ = process.env.MW_URL || 'http://127.0.0.1:5173/';
const mode = process.env.VIDEO || 'lit';
const file = `/home/mm/.cache/tmp/mwcam/face-${mode}.y4m`;
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${file}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1100, height: 760 }, permissions: ['camera', 'microphone', 'geolocation'], geolocation: { latitude: 41.4993, longitude: -81.6944 }, serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(URL_ + '?dev=1', { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.theme, null, { timeout: 60000 });
const t0 = Date.now(); // sensors start on their own now; the dev flag only buys the diagnostic panel
const sample = () => page.evaluate(() => {
  const s = window.__mw.sensors.state, w = window.__mw.world;
  return { camera: s.camera, mic: s.mic, vision: s.vision, visionError: s.visionError, people: s.people, presence: s.presence, audience: s.audience, head: s.head.valid, brightness: Math.round(s.brightness), lightsOn: s.lightsOn,
    roomDark: w.time.roomDark, daylight: +w.daylight.toFixed(2), live: window.__mw.live.data ? { label: window.__mw.live.data.weather.label, temp: window.__mw.live.data.tempC } : null, liveMode: window.__mw.live.mode, audioState: window.__mw.sensors.audioCtx?.state };
});
const want = mode === 'lit' ? (s) => s.camera && s.mic && s.vision === 'on' && s.people >= 1 && s.live : (s) => s.camera && s.roomDark && s.daylight < 0.22;
let s, last = '';
for (let i = 0; i < 90; i++) {
  await page.waitForTimeout(1500); s = await sample();
  const line = JSON.stringify(s); if (line !== last) { console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, line); last = line; }
  if (want(s)) break;
}
// let it settle a little longer so we also see steady-state behaviour
await page.waitForTimeout(6000); s = await sample(); console.log('final', JSON.stringify(s));
const events = await page.evaluate(() => [...document.querySelectorAll('#log li')].map((li) => li.textContent));
console.log('log', JSON.stringify(events.slice(0, 8)));
await page.screenshot({ path: `/home/mm/microworlds/qa/out/e2e-${mode}.png` });
await browser.close();

assert.ok(s.camera, 'camera did not start');
if (mode === 'lit') {
  assert.ok(s.mic, 'microphone did not start');
  assert.equal(s.vision, 'on', `face detector not running: ${s.visionError}`);
  assert.ok(s.people >= 1 && s.head, 'no face detected in the real face video');
  assert.ok(s.presence, 'presence not detected');
  assert.ok(['adult', 'kid'].includes(s.audience), 'audience not classified');
  assert.ok(s.live && s.liveMode === 'live', 'live weather not loaded');
  assert.equal(s.roomDark, false, 'a lit room must not read as lights-off');
  const sun = sunTimes(41.4993, -81.6944, new Date()); const expected = daylightFactor(Date.now(), sun.sunrise, sun.sunset);
  assert.ok(Math.abs(s.daylight - expected) < 0.25, `world daylight ${s.daylight} does not match the real sun (${expected.toFixed(2)})`);
  assert.ok(s.daylight <= 1.0001, 'daylight must never exceed 1');
} else {
  assert.ok(s.roomDark, 'dark room was not detected as lights-off');
  assert.ok(s.daylight < 0.25, 'world did not go to night when the lights went out');
}
const real = errors.filter((e) => !/favicon|swiftshader|GPU stall|Automatic fallback|TensorFlow Lite XNNPACK|status of 503/i.test(e));
console.log('errors', JSON.stringify(real));
assert.equal(real.length, 0, 'console errors');
console.log(`E2E_${mode.toUpperCase()}_PASS`);
