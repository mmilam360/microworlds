import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MotionAnalyzer, LightSensor, LightStepDetector, BlowDetector, estimateAudience, lumaFromRGBA, tileMeans } from '../src/analysis.js';
import { mapWeather, daylightFactor, fallbackSun, mapWWO, sunTimes } from '../src/live.js';

const W = 64, H = 48;
function frame(bg, blob) {
  const f = new Uint8Array(W * H).fill(bg);
  if (blob) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = (x - blob.x) / blob.rx, dy = (y - blob.y) / blob.ry;
      if (dx * dx + dy * dy <= 1) f[y * W + x] = blob.v ?? 230;
    }
  }
  return f;
}

test('luma conversion', () => {
  const out = lumaFromRGBA(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]), 2, 1);
  assert.ok(out[0] >= 254 && out[1] === 0);
});

test('lights: a room that is already dark when the camera opens flips off after a dwell; hysteresis; bright flips on', () => {
  const ls = new LightSensor({ offLevel: 38, onLevel: 58, dwellMs: 900 });
  const ev = []; let t = 0;
  for (let i = 0; i < 70; i++, t += 100) { const e = ls.update(t, 20); if (e) ev.push(e); }       // settles for 3.5 s, then a 0.9 s dwell
  assert.deepEqual(ev.map((e) => e.lightsOn), [false]);
  for (let i = 0; i < 20; i++, t += 100) { const e = ls.update(t, 48); if (e) ev.push(e); } // between thresholds: stays off
  assert.deepEqual(ev.map((e) => e.lightsOn), [false]);
  for (let i = 0; i < 20; i++, t += 100) { const e = ls.update(t, 130); if (e) ev.push(e); }
  assert.deepEqual(ev.map((e) => e.lightsOn), [false, true]);
});

// A webcam with auto-exposure: when the room goes dark the picture drops to almost black, then the camera brightens it
// back toward a middle value within a couple of seconds. The old absolute threshold never saw this.
const autoExposure = (t, off, onAt, { from = 120, dark = 6, settled = 58, tau = 1.3, noise = 2 } = {}) => {
  const n = (Math.random() - 0.5) * 2 * noise;
  if (t < off) return from + n;
  if (t < onAt) return dark + (settled - dark) * (1 - Math.exp(-(t - off) / tau)) + n;
  return from * 1.08 + n;
};
const run = (ls, f, t0, t1, step = 55) => { const ev = []; for (let t = t0; t < t1; t += step) { const e = ls.update(t, f(t / 1000)); if (e) ev.push({ ...e, at: t / 1000 }); } return ev; };

test('lights: turning the room lights off is detected even when the webcam auto-exposes back up, and on again later', () => {
  const ls = new LightSensor(); const f = (s) => autoExposure(s, 10, 24);
  const ev = run(ls, f, 0, 40000);
  assert.deepEqual(ev.map((e) => e.lightsOn), [false, true], JSON.stringify(ev));
  assert.ok(ev[0].at > 10.2 && ev[0].at < 13.5, `off detected at ${ev[0].at}s`);
  assert.ok(ev[1].at > 24 && ev[1].at < 26, `on detected at ${ev[1].at}s`);
});

test('lights: works for a dim room too (baseline 55 -> dark 5 -> settles at 24)', () => {
  const ls = new LightSensor(); const f = (s) => autoExposure(s, 8, 99, { from: 55, dark: 4, settled: 24, noise: 1 });
  const ev = run(ls, f, 0, 25000); assert.deepEqual(ev.map((e) => e.lightsOn), [false], JSON.stringify(ev));
});

test('lights: slow natural change (dusk, clouds) never flips; a hand over the lens for a second is ignored', () => {
  const dusk = new LightSensor(); assert.deepEqual(run(dusk, (s) => 120 - 55 * Math.min(1, s / 300), 0, 320000), []);
  const hand = new LightSensor(); const f = (s) => (s > 12 && s < 12.7 ? 8 : s > 20 && s < 20.8 ? 14 : 118);
  assert.deepEqual(run(hand, f, 0, 40000), []);
});

// ---- the instant a lamp is switched (LightStepDetector): whole-picture steps fire on the first frame, sweeps never do
const room = (level, cover = null) => { const f = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f[y * W + x] = cover && x < cover ? 9 : Math.max(0, Math.min(255, level + ((x * 7 + y * 13) % 11) - 5)); return f; };
const stepRun = (frames, step = 55) => { const d = new LightStepDetector(); const ev = []; frames.forEach((f, i) => { const e = d.update(i * step, tileMeans(f, W, H)); if (e) ev.push({ ...e, i }); }); return ev; };

test('light switch: lamp on is caught on the very frame it happens, lamp off too', () => {
  const on = stepRun([...Array(10).fill(room(22)), ...Array(10).fill(room(150))]);
  assert.deepEqual(on.map((e) => [e.dir, e.i]), [[1, 10]]);
  assert.ok(on[0].mag > 0.8, 'a big step is a strong glare: ' + on[0].mag);
  const off = stepRun([...Array(10).fill(room(150)), ...Array(10).fill(room(14))]);
  assert.deepEqual(off.map((e) => [e.dir, e.i]), [[-1, 10]]);
});

test('light switch: a switch that lands across two frames (rolling shutter / exposure) still fires once', () => {
  const ev = stepRun([...Array(8).fill(room(20)), room(48), ...Array(10).fill(room(160))]);
  assert.equal(ev.length, 1); assert.equal(ev[0].dir, 1); assert.ok(ev[0].i <= 9);
});

test('light switch: a body or hand sweeping across the lens, auto-exposure drift and the exposure rebound never fire', () => {
  const sweep = []; for (let i = 0; i < 12; i++) sweep.push(room(120)); for (let c = 0; c <= W; c += 6) sweep.push(room(120, c)); for (let i = 0; i < 8; i++) sweep.push(room(120, W));
  assert.deepEqual(stepRun(sweep), [], 'a sweep is not a switch');
  const drift = []; for (let i = 0; i < 60; i++) drift.push(room(20 + i * 2));
  assert.deepEqual(stepRun(drift), [], 'auto-exposure ramps are not switches');
  const rebound = stepRun([...Array(6).fill(room(20)), ...Array(4).fill(room(230)), ...Array(10).fill(room(120))]);
  assert.deepEqual(rebound.map((e) => e.dir), [1], 'the camera re-exposing after the lamp came on is not the lamp going off');
});

test('lights: a webcam that opens black and ramps up its exposure is NOT a dark room', () => {
  const ls = new LightSensor(); const ev = [];
  for (let t = 0; t < 12000; t += 55) { const e = ls.update(t, t < 1800 ? 3 : Math.min(110, 3 + (t - 1800) * 0.06)); if (e) ev.push({ ...e, t }); }
  assert.deepEqual(ev, [], JSON.stringify(ev));
});

test('light switch: the LightSensor flips immediately on a step and does not flip back while the webcam re-exposes', () => {
  const ls = new LightSensor(); const ev = []; let t = 0;
  for (let i = 0; i < 80; i++, t += 55) { const e = ls.update(t, 120); if (e) ev.push(e); }
  const off = ls.update(t, 10, { dir: -1, mag: 1 }); assert.equal(off.lightsOn, false); t += 55;
  for (let i = 0; i < 60; i++, t += 55) { const e = ls.update(t, 10 + Math.min(40, i * 2)); if (e) ev.push(e); }   // auto-exposure brightens the dark room back up
  const on = ls.update(t, 200, { dir: 1, mag: 1 }); assert.equal(on.lightsOn, true); t += 55;
  for (let i = 0; i < 80; i++, t += 55) { const e = ls.update(t, 200 - Math.min(90, i * 4)); if (e) ev.push(e); }   // re-exposing down to a lit 110
  assert.deepEqual(ev, [], JSON.stringify(ev));
});

function spectrum(fn, n = 512) { const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = Math.max(0, Math.min(255, fn(i))); return a; }
const SR = 48000; // bin = 46.9 Hz

test('blowing (loud low-frequency broadband rumble) is detected after the sustain window', () => {
  const bd = new BlowDetector();
  const blow = spectrum((i) => (i < 8 ? 215 : i < 80 ? 150 - i : 40));
  let fired = 0;
  for (let t = 0; t < 600; t += 20) { const r = bd.update(t, blow, SR); if (r.fired) fired++; }
  assert.equal(fired, 1);
  assert.ok(bd.level > 0.3);
});

test('speech (peaky mid-band harmonics) is NOT a blow', () => {
  const bd = new BlowDetector();
  const speech = spectrum((i) => (i === 3 ? 160 : 0) + (i > 5 && i < 70 ? (i % 5 === 0 ? 210 : 40) : 20));
  let fired = 0;
  for (let t = 0; t < 1000; t += 20) { if (bd.update(t, speech, SR).fired) fired++; }
  assert.equal(fired, 0);
});

test('silence and a single-frame clap are NOT a blow', () => {
  const bd = new BlowDetector();
  const silence = spectrum(() => 5);
  const clap = spectrum((i) => (i < 8 ? 220 : 150 - i * 0.3));
  let fired = 0;
  for (let t = 0; t < 400; t += 20) { if (bd.update(t, silence, SR).fired) fired++; }
  if (bd.update(420, clap, SR).fired) fired++;
  for (let t = 440; t < 800; t += 20) { if (bd.update(t, silence, SR).fired) fired++; }
  assert.equal(fired, 0);
});

test('blow can fire again after releasing', () => {
  const bd = new BlowDetector();
  const blow = spectrum((i) => (i < 8 ? 215 : i < 80 ? 150 - i : 40));
  const silence = spectrum(() => 5);
  let fired = 0, t = 0;
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < 30; i++, t += 20) if (bd.update(t, blow, SR).fired) fired++;
    for (let i = 0; i < 40; i++, t += 20) bd.update(t, silence, SR);
  }
  assert.equal(fired, 2);
});

test('audience estimate is explicit about unknown', () => {
  assert.equal(estimateAudience(null), 'unknown');
  assert.equal(estimateAudience({ cy: 0.4 }), 'adult');
  assert.equal(estimateAudience({ cy: 0.75 }), 'kid');
});

test('WMO weather mapping', () => {
  assert.equal(mapWeather(0).precip, 'none');
  const r = mapWeather(65, { cloudCover: 100, windKmh: 20 });
  assert.equal(r.precip, 'rain'); assert.ok(r.intensity > 0.8); assert.ok(r.wind > 0.4 && r.wind < 0.5);
  assert.equal(mapWeather(75).precip, 'snow');
  assert.equal(mapWeather(95).thunder, true);
  assert.ok(mapWeather(45).fog > 0.5);
});

test('daylight factor: night, noon, and dusk blend', () => {
  const day = new Date('2026-12-01T12:00:00').getTime();
  const { sunrise, sunset } = fallbackSun(new Date(day));
  assert.ok(daylightFactor(new Date('2026-12-01T03:00:00').getTime(), sunrise, sunset) < 0.01);
  assert.ok(daylightFactor(day, sunrise, sunset) > 0.99);
  const dusk = daylightFactor(sunset, sunrise, sunset);
  assert.ok(dusk > 0.3 && dusk < 0.7, String(dusk));
});

test('on-device sun times: right day, right hour (Cleveland, 1 Dec 2026: sunrise ~07:33 EST, sunset ~16:58 EST)', () => {
  const noon = Date.parse('2026-12-01T17:00:00Z'); // 12:00 EST
  const s = sunTimes(41.4993, -81.6944, new Date(noon));
  assert.ok(s.sunrise < noon && noon < s.sunset, 'noon must fall between sunrise and sunset');
  assert.ok(noon - s.sunrise < 8 * 3600000 && s.sunset - noon < 8 * 3600000, 'the pair must be the same solar day as noon, not a neighbouring day');
  const est = (ms) => { const d = new Date(ms - 5 * 3600000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  assert.ok(Math.abs(est(s.sunrise) - (7 * 60 + 33)) <= 4, `sunrise ${est(s.sunrise)}`);
  assert.ok(Math.abs(est(s.sunset) - (16 * 60 + 58)) <= 4, `sunset ${est(s.sunset)}`);
});

test('the day/night factor is right at every hour for a west and an east longitude (the off-by-one-day regression)', () => {
  const check = (name, lat, lon, localOffsetH, expectDay, expectNight) => {
    for (let h = 0; h < 24; h++) {
      const base = Date.parse('2026-12-01T00:00:00Z') + (h - localOffsetH) * 3600000; // h = local hour
      const sun = sunTimes(lat, lon, new Date(base));
      const f = daylightFactor(base, sun.sunrise, sun.sunset);
      if (expectDay.includes(h)) assert.ok(f > 0.97, `${name} ${h}:00 local should be day, got ${f.toFixed(2)}`);
      if (expectNight.includes(h)) assert.ok(f < 0.03, `${name} ${h}:00 local should be night, got ${f.toFixed(2)}`);
    }
  };
  check('Cleveland', 41.4993, -81.6944, -5, [10, 12, 14, 15], [0, 2, 4, 18, 20, 23]);
  check('Sydney (Dec = summer)', -33.87, 151.2, 11, [8, 10, 12, 15, 18], [0, 2, 4, 22]);
  check('Tokyo', 35.68, 139.69, 9, [9, 12, 14], [0, 3, 19, 22]);
});

test('sun times: longer days in summer, polar night returns null', () => {
  const win = sunTimes(41.5, -81.7, new Date('2026-12-21T12:00:00Z')), sum = sunTimes(41.5, -81.7, new Date('2026-06-21T12:00:00Z'));
  assert.ok(sum.sunset - sum.sunrise > win.sunset - win.sunrise + 4 * 3600000);
  assert.equal(sunTimes(80, 0, new Date('2026-12-21T12:00:00Z')), null);
});

test('wttr.in / World Weather Online codes map to the same world states', () => {
  assert.equal(mapWWO(113).precip, 'none');
  assert.equal(mapWWO(119).clouds >= 0.9, true);
  assert.equal(mapWWO(302).precip, 'rain');
  assert.equal(mapWWO(338).precip, 'snow');
  assert.ok(mapWWO(338).intensity > 0.8);
  assert.equal(mapWWO(389).thunder, true);
  assert.ok(mapWWO(248).fog > 0.5);
  assert.equal(mapWWO(999).precip, 'none');
});

test('fetchLiveWeather falls back to wttr.in when Open-Meteo is down', async () => {
  const { fetchLiveWeather } = await import('../src/live.js');
  const calls = [];
  const fake = async (url) => {
    calls.push(String(url));
    if (String(url).includes('open-meteo')) return { ok: false, status: 503 };
    return { ok: true, status: 200, json: async () => ({ current_condition: [{ weatherCode: '326', cloudcover: '90', windspeedKmph: '12', temp_C: '-1' }] }) };
  };
  const r = await fetchLiveWeather({ lat: 41.5, lon: -81.7 }, fake);
  assert.equal(r.source, 'wttr.in'); assert.equal(r.weather.precip, 'snow'); assert.equal(calls.length, 2);
  assert.ok(r.sunrise < r.sunset);
});

test('fetchLiveWeather fails loudly when every provider is down and nothing is cached', async () => {
  const { fetchLiveWeather } = await import('../src/live.js');
  await assert.rejects(() => fetchLiveWeather({ lat: 10, lon: 10 }, async () => ({ ok: false, status: 503 })), /open-meteo 503/);
});

import { test as test2 } from 'node:test';
test2('motion cover: a person is a few cells, the camera moving is every cell', () => {
  const W = 64, H = 48, mk = (f) => { const a = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = f(x, y); return a; };
  const m = new MotionAnalyzer(W, H, { threshold: 22 }); const base = mk(() => 100); m.analyze(base);
  const person = mk((x, y) => (x > 24 && x < 36 && y > 10 && y < 40 ? 200 : 100)); const r1 = m.analyze(person);
  assert.ok(r1.energy > 0.05 && r1.cover < 0.6, `a person: cover ${r1.cover}`);
  m.analyze(base); const shifted = mk((x, y) => ((x + y) % 2 ? 160 : 60)); const r2 = m.analyze(shifted);
  assert.ok(r2.cover >= 0.9, `whole picture: cover ${r2.cover}`);
});
