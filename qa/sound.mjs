// The sound of the box is OFF unless asked for, and when on it is alive (fire, wind, footsteps), hushed at night, and silent while
// the browser has not allowed audio. Chrome's fake microphone plays the room; the page's own output is read from its master analyser.
// (Whether the frame startles at its OWN sound is proven in tests/ambient.test.js with a modelled speaker->mic coupling; a headless
// browser has no speaker to loop back, so this suite checks the sound itself.)      node qa/sound.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), media = path.join(here, 'out', 'fakemedia');
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const flags = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(media, 'clap.wav')}`];
const errs = [];
async function open(query, autoplay = true) {
  const b = await chromium.launch({ args: autoplay ? [...flags, '--autoplay-policy=no-user-gesture-required'] : flags });
  const ctx = await b.newContext({ viewport: { width: 640, height: 360 }, permissions: ['microphone'] }); const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${BASE}?live=0&post=0${query}`, { waitUntil: 'load' }); // post=0: WebAudio graph check, no rendering needed
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
  return { b, p };
}

// 1. off by default
{ const { b, p } = await open('&sensors=1'); await p.waitForTimeout(1500);
  assert.equal(await p.evaluate(() => typeof window.__sound), 'undefined', 'sound must be OFF unless ?sound=1'); await b.close(); }

// 2. on: it plays, it follows the weather, it hushes at night
{ const { b, p } = await open('&sound=1&sensors=1'); await p.waitForTimeout(1200);
  const state = await p.evaluate(() => ({ theme: window.__mw.world.themeId, ctx: window.__sound?.ctx.state, has: !!window.__sound }));
  assert.equal(state.theme, 'victorian');
  assert.ok(state.has && state.ctx === 'running', 'sound did not start with autoplay allowed: ' + JSON.stringify(state));
  const meas = (secs) => p.evaluate(async (secs) => { const s = window.__sound; let sum = 0, n = 0, peak = 0; const t0 = performance.now();
    while (performance.now() - t0 < secs * 1000) { s.update(0.05); await new Promise((r) => setTimeout(r, 50)); sum += s.level; n++; peak = Math.max(peak, s.level); } return { mean: sum / n, peak }; }, secs);
  await p.evaluate(() => { const w = window.__mw.world; w.director.nextEventIn = 1e9; w.setTimeMode('day'); w.settleHour(); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.0 }); for (let i = 0; i < 100; i++) window.__mw.world.update(0.05); });
  const calm = await meas(3);
  await p.evaluate(() => { window.__mw.world.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.5, wind: 1.1 }); for (let i = 0; i < 200; i++) window.__mw.world.update(0.05); });
  const windy = await meas(3);
  await p.evaluate(() => { const w = window.__mw.world; w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 }); w.setTimeMode('night'); w.settleHour(); for (let i = 0; i < 200; i++) w.update(0.05); });
  const night = await meas(3);
  const out = await p.evaluate(() => ({ master: window.__sound.master.gain.value }));
  console.log('sound level (RMS at master):', JSON.stringify({ calm, windy, night, masterAtNight: +out.master.toFixed(3) }));
  assert.ok(calm.peak > 0.0015, 'the box is silent in a calm day (no fire/steps heard): ' + JSON.stringify(calm));
  assert.ok(windy.mean > calm.mean * 1.3, `wind did not make the soundscape louder (${windy.mean.toFixed(4)} vs ${calm.mean.toFixed(4)})`);
  assert.ok(night.peak < 0.2 && calm.peak < 0.2, 'it must stay quiet - never a loud sound from a wall frame');
  assert.ok(out.master < 0.5 * 0.5, `deep night should be hushed (master gain ${out.master})`);
  await b.close(); }

// 3. without permission to play audio it is silent but harmless
{ const { b, p } = await open('&sound=1&sensors=0', false); await p.waitForTimeout(800);
  const r = await p.evaluate(() => ({ state: window.__sound?.ctx.state, level: (() => { window.__sound?.update(0.05); return window.__sound?.level; })() }));
  console.log('autoplay blocked:', JSON.stringify(r)); assert.ok(r.state !== 'running' ? r.level === 0 : true, 'sound must be silent while the browser has not allowed audio');
  await b.close(); }

assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
console.log('SOUND_PASS');
