// The Victorian town must be wired to the REAL world the way the old box was: the weather outside, the sun, the room's light and noise.
// Everything here goes through the production code path (live.js fetches, main.js applies, world.js shows) with the network answers mocked,
// so what is proven is the wiring and what it does to the picture, not the weather service.
//   1. real rain over the viewer's location (mocked Open-Meteo answer, weather code 63 at 4 C) turns the sky wet: rain falls (not snow), it is
//      overcast, the plate darkens, the splash rain hits the street
//   2. real snow (code 73 at -3 C) falls as snow; a real thunderstorm flashes the WHOLE picture (plate too); fog thickens the plate
//   3. the sun: sunrise/sunset computed for the located place drive day/dusk/night (the plate crossfade follows)
//   4. a light switch in the room dims/floods the picture; a clap startles some villagers
//   5. a phone in a hand (whole picture moving) does not blow the village around; a person walking across it still does
//   node qa/weather-live.mjs      (needs the local server on :5173)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await b.newContext({ viewport: { width: 640, height: 360 } });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_FAILED|net::/.test(m.text())) errs.push(m.text().slice(0, 200)); });
let code = 63, temp = 4, cloud = 90, wind = 14;
await p.route('**/api.open-meteo.com/**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ current: { temperature_2m: temp, weather_code: code, wind_speed_10m: wind, cloud_cover: cloud, is_day: 1 } }) }));
await p.route('**/wttr.in/**', (r) => r.abort());
await p.route('**/get.geojs.io/**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ latitude: '41.4993', longitude: '-81.6944', city: 'Cleveland' }) }));
await p.goto(BASE + '?theme=victorian&sensors=0', { waitUntil: 'load' });              // live weather ON (no live=0)
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 120000 });
await p.waitForFunction(() => window.__mw.live?.data?.weather, null, { timeout: 30000 });

const sim = (sec) => p.evaluate((s) => { const w = window.__mw.world; w.setTimeMode('day'); const up = w.update.bind(w); for (let i = 0; i < Math.round(s / 0.05); i++) up(0.05); return null; }, sec);
const read = () => p.evaluate(() => { const w = window.__mw.world, u = w.theme.group.children.find((c) => c.material?.uniforms?.uTint)?.material.uniforms; return { kind: w.env.precipKind, I: +w.env.precipI.toFixed(2), clouds: +w.env.clouds.toFixed(2), thunder: w.env.thunder, fog: +w.env.fog.toFixed(2), label: window.__mw.live.data.weather.label, temp: window.__mw.live.data.tempC, tint: u ? +u.uTint.value.x.toFixed(3) : null, uFog: u ? +u.uFog.value.toFixed(3) : null, rainOn: w.fx.rain.visible, rainN: w.fx.rain.count, snowOn: w.fx.snow.visible, tempC: w.tempC }; });

// ---- 1. real rain
await sim(8); const rain = await read(); console.log('rain', JSON.stringify(rain));
assert.equal(rain.label, 'Rain'); assert.equal(rain.temp, 4); assert.equal(rain.tempC, 4, 'the located temperature must reach the world');
assert.equal(rain.kind, 'rain', 'real rain must fall as rain'); assert.ok(rain.I > 0.4, 'intensity ' + rain.I); assert.ok(rain.rainOn && rain.rainN > 100, 'rain streaks must be drawn'); assert.ok(!rain.snowOn);
assert.ok(rain.clouds > 0.7, 'overcast'); assert.ok(rain.tint < 0.95, `the plate must darken under rain (tint ${rain.tint})`);

// ---- 2. real snow, then a storm, then fog (the same code path the ten-minute refresh uses)
const apply = (c, t, cl, wd) => p.evaluate(async ([c, t, cl, wd]) => { const { mapWeather } = await import('./src/live.js'); const w = window.__mw.world; w.tempC = t; w.setWeather(mapWeather(c, { cloudCover: cl, windKmh: wd })); }, [c, t, cl, wd]);
await apply(73, -3, 95, 20); await sim(10); const snow = await read(); console.log('snow', JSON.stringify(snow));
assert.equal(snow.kind, 'snow'); assert.ok(snow.snowOn && !snow.rainOn, 'snow falls, not rain');
await apply(95, 18, 100, 40); await sim(10); const storm = await read(); console.log('storm', JSON.stringify(storm));
assert.equal(storm.kind, 'rain'); assert.ok(storm.thunder && storm.I > 0.5, 'a thunderstorm');
const flash = await p.evaluate(() => { const w = window.__mw.world, u = w.theme.group.children.find((c) => c.material?.uniforms?.uTint).material.uniforms; let max = 0; for (let i = 0; i < 400; i++) { w.update(0.05); max = Math.max(max, u.uTint.value.x); } return +max.toFixed(2); });
console.log('lightning peak tint', flash); assert.ok(flash > 1.05, `lightning must light the plate too (peak ${flash})`);
await apply(45, 1, 60, 5); await sim(10); const fog = await read(); console.log('fog', JSON.stringify(fog));
assert.ok(fog.fog > 0.5 && fog.uFog > 0.15, `fog must thicken the plate (fog ${fog.fog}, plate ${fog.uFog})`);
await apply(0, 8, 5, 5); await sim(10); const clear = await read(); assert.equal(clear.kind, 'none'); assert.ok(clear.tint > 0.97 && clear.uFog < 0.05, `clear again: ${JSON.stringify(clear)}`);

// ---- 3. the sun: located sunrise/sunset drive the day/dusk/night mix
const sun = await p.evaluate(() => {
  const w = window.__mw.world, u = w.theme.group.children.find((c) => c.material?.uniforms?.uW).material.uniforms, out = {};
  const now = Date.now(), H = 3600000;
  for (const [name, rise, set] of [['noon', now - 5 * H, now + 6 * H], ['night', now + 5 * H, now + 17 * H], ['dusk', now - 11 * H, now + 0.05 * H]]) {
    w.setTimeMode('auto'); w.setLiveSun({ sunrise: rise, sunset: set }); for (let i = 0; i < 260; i++) w.update(0.05);
    out[name] = { daylight: +w.daylight.toFixed(2), mix: u.uW.value.toArray().map((v) => +v.toFixed(2)) };
  }
  return out;
});
console.log('sun', JSON.stringify(sun));
assert.ok(sun.noon.daylight > 0.9 && sun.noon.mix[0] > 0.8, 'noon shows the day plate'); assert.ok(sun.night.daylight < 0.1 && sun.night.mix[2] > 0.8, 'night shows the night plate');
assert.ok(sun.dusk.daylight > 0.2 && sun.dusk.daylight < 0.7 && sun.dusk.mix[1] > 0.4, 'sunset shows the dusk plate: ' + JSON.stringify(sun.dusk));

// ---- 4. the room: a light switch and a clap
const room = await p.evaluate(() => {
  const w = window.__mw.world; w.setTimeMode('day'); for (let i = 0; i < 40; i++) w.update(0.05);
  const before = w.renderer.domElement.style.filter; w.lightStep(-1, 0.7); for (let i = 0; i < 6; i++) w.update(0.05); const off = { dim: +(w.dim || 0).toFixed(2), filter: w.renderer.domElement.style.filter };
  for (let i = 0; i < 80; i++) w.update(0.05);
  w.lightStep(1, 0.7); for (let i = 0; i < 6; i++) w.update(0.05); const on = { glare: +(w.glare || 0).toFixed(2), filter: w.renderer.domElement.style.filter };
  let startled = 0; for (let k = 0; k < 6; k++) { w.noise(0.9); startled += w.characters.filter((c) => c.brain.state === 'react').length; }
  return { before, off, on, startled };
});
console.log('room', JSON.stringify(room));
assert.ok(room.off.dim > 0.3 && /brightness/.test(room.off.filter), 'lights off dims the whole picture'); assert.ok(room.on.glare > 0.2 && /brightness/.test(room.on.filter), 'lights on floods it'); assert.ok(room.startled > 0, 'a clap startles somebody');

// ---- 5. a phone in a hand does not blow the village around, a person walking past still does
const wind5 = await p.evaluate(() => {
  const mw = window.__mw, w = mw.world, a = mw.ambient; let gusts = 0; const prev = w.onEvent; w.onEvent = (e) => { if (e.type === 'gust') gusts++; prev?.(e); };
  let t = 5e6; const push = (m) => { for (const ev of a.pushMotion(t, m)) if (ev.type === 'gust') w.gust(ev.level, ev.dir); t += 55; w.setBreeze(a.breeze); };
  for (let i = 0; i < 160; i++) push({ energy: 0.4, cx: 0.5 + 0.35 * Math.sin(i * 0.25), cover: 0.95 });     // handheld: the whole picture changes
  const shake = { gusts, breeze: a.breeze }; for (let i = 0; i < 30; i++) push({ energy: 0, cx: null, cover: 0 }); const g0 = gusts;
  for (let i = 0; i < 14; i++) push({ energy: 0.12, cx: 0.1 + i * 0.065, cover: 0.25 });                      // a person striding across
  return { shake, walked: gusts - g0 };
});
console.log('wind', JSON.stringify(wind5));
assert.equal(wind5.shake.gusts, 0, 'a handheld camera must not gust'); assert.equal(wind5.shake.breeze, 0, 'a handheld camera must not stir a breeze'); assert.equal(wind5.walked, 1, 'a person walking across the frame still makes one gust');
assert.equal(errs.length, 0, 'page errors: ' + errs.slice(0, 3).join(' | '));
await b.close();
console.log('WEATHER_LIVE_OK'); console.log('WEATHER_LIVE_PASS');
