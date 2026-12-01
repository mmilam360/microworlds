import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MotionAnalyzer, GestureDetector, LightSensor, BlowDetector, estimateAudience, lumaFromRGBA } from '../src/analysis.js';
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
function run(det, motion, samples) {
  const events = [];
  samples.forEach((b, i) => {
    const m = motion.analyze(frame(b.bg ?? 90, b.blob));
    for (const e of det.push(i * 66, m)) events.push({ ...e, at: i });
  });
  return events;
}

test('luma conversion', () => {
  const out = lumaFromRGBA(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]), 2, 1);
  assert.ok(out[0] >= 254 && out[1] === 0);
});

test('still room produces no motion and no gestures', () => {
  const ma = new MotionAnalyzer(W, H), gd = new GestureDetector();
  const ev = run(gd, ma, Array.from({ length: 40 }, () => ({})));
  assert.deepEqual(ev, []);
});

test('a person jumping (blob goes up then down) is a jump, not a wave', () => {
  const ma = new MotionAnalyzer(W, H), gd = new GestureDetector();
  const s = [];
  for (let i = 0; i < 6; i++) s.push({ blob: { x: 32, y: 30, rx: 8, ry: 14 } });
  // 12 frames: rise ~13 px then fall
  for (let i = 0; i < 12; i++) { const k = Math.sin((i / 11) * Math.PI); s.push({ blob: { x: 32, y: 30 - 13 * k, rx: 8, ry: 14 } }); }
  for (let i = 0; i < 6; i++) s.push({ blob: { x: 32, y: 30, rx: 8, ry: 14 } });
  const ev = run(gd, ma, s).filter((e) => e.type !== 'burst');
  assert.equal(ev.length, 1, JSON.stringify(ev));
  assert.equal(ev[0].type, 'jump');
});

test('a waving hand (horizontal oscillation) is a wave, not a jump', () => {
  const ma = new MotionAnalyzer(W, H), gd = new GestureDetector();
  const s = [];
  for (let i = 0; i < 4; i++) s.push({});
  for (let i = 0; i < 18; i++) s.push({ blob: { x: 32 + 8 * Math.sin(i * 1.15), y: 20, rx: 5, ry: 7 } });
  const ev = run(gd, ma, s).filter((e) => e.type !== 'burst');
  assert.equal(ev.length, 1, JSON.stringify(ev));
  assert.equal(ev[0].type, 'wave');
});

test('walking sideways across the frame is neither jump nor wave', () => {
  const ma = new MotionAnalyzer(W, H), gd = new GestureDetector();
  const s = [];
  for (let i = 0; i < 4; i++) s.push({});
  for (let i = 0; i < 20; i++) s.push({ blob: { x: 10 + i * 2.2, y: 28, rx: 7, ry: 13 } });
  const ev = run(gd, ma, s).filter((e) => e.type !== 'burst');
  assert.deepEqual(ev, []);
});

test('sudden big motion out of stillness is a burst', () => {
  const ma = new MotionAnalyzer(W, H), gd = new GestureDetector();
  const s = Array.from({ length: 8 }, () => ({}));
  s.push({ blob: { x: 32, y: 24, rx: 26, ry: 20 } });
  const ev = run(gd, ma, s);
  assert.ok(ev.some((e) => e.type === 'burst'));
});

test('lights: dark room flips off after dwell; hysteresis stops flicker; bright flips on', () => {
  const ls = new LightSensor({ offLevel: 38, onLevel: 58, dwellMs: 900 });
  const ev = [];
  let t = 0;
  for (let i = 0; i < 20; i++, t += 100) { const e = ls.update(t, 120); if (e) ev.push(e); }
  assert.equal(ev.length, 0);
  for (let i = 0; i < 20; i++, t += 100) { const e = ls.update(t, 20); if (e) ev.push(e); }
  assert.deepEqual(ev.map((e) => e.lightsOn), [false]);
  for (let i = 0; i < 20; i++, t += 100) { const e = ls.update(t, 48); if (e) ev.push(e); } // between thresholds: stays off
  assert.deepEqual(ev.map((e) => e.lightsOn), [false]);
  for (let i = 0; i < 20; i++, t += 100) { const e = ls.update(t, 130); if (e) ev.push(e); }
  assert.deepEqual(ev.map((e) => e.lightsOn), [false, true]);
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
