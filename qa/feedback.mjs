// End-to-end sensor -> world latency through the REAL pipeline (getUserMedia -> SensorHub -> AmbientMapper -> World -> villagers).
// Chrome's fake capture devices play a generated room: the lights flip dark <-> lit every 4 s (y4m) and a clap rings out
// every 6 s (wav). Nothing is mocked inside the page; we only timestamp what the page already does.
//   node qa/feedback.mjs            (needs the local server on :5173)
//   NO_AUTOPLAY=1 node qa/feedback.mjs   -> no user gesture / autoplay flag: proves the mic still works on a wall display
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const media = path.join(here, 'out', 'fakemedia');
if (!existsSync(path.join(media, 'lights.y4m')) || !existsSync(path.join(media, 'clap.wav'))) {
  mkdirSync(media, { recursive: true });
  execFileSync('python3', [path.join(here, 'make-fakemedia.py'), media], { stdio: 'inherit' });
}
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const URL = (process.env.MW_URL || 'http://127.0.0.1:5173/') + '?live=0'; // default Victorian + default post=2
const SECONDS = +(process.env.SECONDS || 26);
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl',
  '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
  `--use-file-for-fake-video-capture=${path.join(media, 'lights.y4m')}`, `--use-file-for-fake-audio-capture=${path.join(media, 'clap.wav')}`];
if (!process.env.NO_AUTOPLAY) args.push('--autoplay-policy=no-user-gesture-required');
const b = await chromium.launch({ args });
const ctx = await b.newContext({ viewport: { width: 640, height: 360 }, permissions: ['camera', 'microphone'] });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(URL, { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18 && window.__mw.sensors.state.camera && window.__mw.sensors.state.mic, null, { timeout: 120000 });
await p.evaluate(() => {
  const mw = window.__mw, w = mw.world, s = mw.sensors, rec = (window.__fb = { steps: [], ev: [], audio: [], reacts: [], frames: 0, cutoffAt: 0, cutoffFrames: 0 });
  w.setTimeMode('night');
  // Drawing is switched off for the measurement: under SwiftShader each frame blocks the page ~400 ms (a real GPU takes a few),
  // which would time the software rasteriser, not the sensing. Everything else - sensors, sim, villagers - runs as shipped.
  if (!window.__fbRender) w.render = () => {};
  const stamp = (type, extra = {}) => rec.ev.push({ type, t: performance.now(), sim: w.t, ...extra });
  // every camera frame the sensors analyse, with the brightness they saw (the ground truth for "when did the light change")
  const ms = s._motionStep.bind(s); s._motionStep = (now) => { ms(now); rec.steps.push({ t: now, br: s.state.brightness }); };
  s.on('lights', (e) => stamp('lights', { on: e.on }));
  s.on('lightStep', (e) => stamp('lightStep', { dir: e.dir }));
  // Record when the page had that 40 ms window in hand BEFORE main.js handles it: appending via s.on('audio') runs AFTER
  // world.noise() finishes (which can exceed 1 ms on a cold first clap across 18 villagers), shifting t0 after world.noise.
  (s.handlers.audio ||= []).unshift((a) => rec.audio.push({ t: performance.now(), level: a.level }));
  for (const fn of ['noise', 'lightStep', 'setRoomDark']) { const orig = w[fn]?.bind(w); if (orig) w[fn] = (...a) => { stamp('world.' + fn, { a: a[0] }); return orig(...a); }; }
  for (const c of w.characters) { const r = c.brain.reactTo.bind(c.brain); c.brain.reactTo = (type, o) => { rec.reacts.push({ type, t: performance.now(), sim: w.t, name: c.name }); return r(type, o); }; }
  const loop = () => { rec.frames++; requestAnimationFrame(loop); }; requestAnimationFrame(loop);
});
await p.waitForTimeout(SECONDS * 1000);
// Mark the end of the observation window and drain 1 s so any light switch or clap detected right before the cutoff
// gets its full scheduled reaction window (world.lightStep schedules reactions up to 420 ms later) before teardown.
await p.evaluate(() => { window.__fb.cutoffAt = performance.now(); window.__fb.cutoffFrames = window.__fb.frames; });
await p.waitForTimeout(1000);
const R = await p.evaluate(() => ({ theme: window.__mw.world.themeId, ...window.__fb, mic: window.__mw.sensors.state.mic, micPath: window.__mw.sensors.state.micPath, ctxState: window.__mw.sensors.audioCtx?.state }));
await b.close();

// light: the first analysed camera frame whose brightness jumped >40% against the one before it
const steps = [], warmEnd = (R.steps[0]?.t ?? 0) + 5000;      // the page ignores the camera's first ~4 s (a webcam opens black and ramps its exposure)
for (let i = 1; i < R.steps.length; i++) {
  if (R.steps[i].t > R.cutoffAt) break;
  if (R.steps[i].t < warmEnd) continue;
  const a = R.steps[i - 1].br, c = R.steps[i].br;
  if (a > 0 && c > 0 && (c / a > 1.4 || c / a < 0.6) && (!steps.length || R.steps[i].t - steps[steps.length - 1].t > 1500)) steps.push({ t: R.steps[i].t, dir: c > a ? 1 : -1 });
}
const evAfter = (t0, pred, within = 6000) => R.ev.find((x) => x.t >= t0 - 1 && x.t - t0 < within && pred(x));
const lightRows = steps.map((st) => {
  const e = evAfter(st.t, (x) => x.type === 'world.lightStep' || x.type === 'world.setRoomDark');
  const want = st.dir > 0 ? 'glare' : 'dimmed';
  const r = e && R.reacts.find((x) => x.type === want && x.t >= e.t);
  return { dir: st.dir > 0 ? 'on' : 'off', sensedMs: e ? Math.round(e.t - st.t) : null, via: e?.type, reactSimMs: r ? Math.round((r.sim - e.sim) * 1000) : null, reactors: e ? R.reacts.filter((x) => x.type === want && x.t >= e.t && x.sim - e.sim < 1).length : 0 };
});
// sound: the first 40 ms window that rose >20 dB over the previous second's median
const claps = [];
for (let i = 10; i < R.audio.length; i++) {
  if (R.audio[i].t > R.cutoffAt) break;
  const prev = R.audio.slice(Math.max(0, i - 25), i).map((a) => a.level).sort((x, y) => x - y), md = prev[prev.length >> 1] || 1e-5;
  if (R.audio[i].level / md > 10 && (!claps.length || R.audio[i].t - claps[claps.length - 1] > 2500)) claps.push(R.audio[i].t);
}
const clapRows = claps.map((t) => {
  // onset: the earliest window of this clap (a clap can straddle two 40 ms windows; the first may already be loud enough)
  const i = R.audio.findIndex((a) => a.t === t), base = R.audio.slice(Math.max(0, i - 30), Math.max(1, i - 5)).map((a) => a.level).sort((x, y) => x - y)[0] || 1e-5;
  let k = i; while (k > 0 && t - R.audio[k - 1].t < 200 && R.audio[k - 1].level / base > 3) k--;
  const t0 = R.audio[k].t;
  const e = R.ev.find((x) => x.type === 'world.noise' && x.t >= t0 && x.t - t0 < 3000);
  const r = e && R.reacts.find((x) => (x.type === 'startle' || x.type === 'notice') && x.t >= e.t);
  return { heardMs: e ? Math.round(e.t - t0) : null, reactSimMs: r ? Math.round((r.sim - e.sim) * 1000) : null };
});
const audioInWindow = R.audio.filter((a) => a.t <= R.cutoffAt).length;
const fps = +((R.cutoffFrames || R.frames) / SECONDS).toFixed(1);
console.log(JSON.stringify({ fps, mic: R.mic, micPath: R.micPath, audioCtx: R.ctxState, audioWindows: audioInWindow, lights: lightRows, claps: clapRows, errs }));

const med = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : null; };
const frameMs = Math.min(100, 1000 / Math.max(0.5, fps));
assert.equal(R.theme, 'victorian', 'expected victorian theme');
assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
const on = lightRows.filter((r) => r.dir === 'on'), off = lightRows.filter((r) => r.dir === 'off');
assert.ok(on.length >= 2 && off.length >= 2, 'the fake room never switched its lights: ' + JSON.stringify(lightRows));
for (const r of lightRows) {
  assert.equal(r.via, 'world.lightStep', 'the switch went through the slow path: ' + JSON.stringify(r));
  assert.ok(r.sensedMs != null && r.sensedMs <= 120, `light ${r.dir} sensed after ${r.sensedMs} ms (two camera samples allowed)`);
  assert.ok(r.reactSimMs != null && r.reactSimMs <= 260 && r.reactors >= 3, 'villagers too slow / too few: ' + JSON.stringify(r));
}
assert.ok(R.mic && audioInWindow > SECONDS * 15, `microphone delivered too little audio: ${audioInWindow} windows (${R.micPath}, AudioContext ${R.ctxState})`);
assert.ok(clapRows.length >= Math.floor(SECONDS / 6) - 1, 'claps were missed: ' + JSON.stringify(clapRows));
for (const r of clapRows) {
  assert.ok(r.heardMs != null && r.heardMs <= 60 + frameMs, 'clap heard too late: ' + JSON.stringify(r));
  assert.ok(r.reactSimMs != null && r.reactSimMs <= 60, 'clap reaction too slow: ' + JSON.stringify(r));
}
console.log('FEEDBACK_PASS');
