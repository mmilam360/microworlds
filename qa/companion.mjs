// End-to-end Playwright QA for Fire TV (/tv) + iPhone Sensor Companion (/sensor) + Zero-Overlay Paired Diorama (/?room=XXXX&tv=1).
// Verifies:
//   1. /tv renders local SVG QR code + 4-char code with zero errors and connects to /ws/relay
//   2. /sensor?room=XXXX opens in iPhone viewport, pairs to the same room, and triggers /tv auto-handoff to /?room=XXXX&tv=1
//   3. Paired TV diorama renders with ZERO DOM overlays, ZERO text, ZERO local getUserMedia calls, TV perf tier active, fixed camera locked
//   4. Remote sensor packets (motion sweep -> gust, audio spike -> noise, heavy low audio -> tremor, presence -> greet, test triggers)
//      flow over the real WebSocket relay into AmbientMapper and visibly drive the villagers
//   5. Stealth blackout veil hides controls behind #000 and wakes on double-tap
//   node qa/companion.mjs          (needs local server on :5173)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = (process.env.MW_URL || 'http://127.0.0.1:5173/').replace(/\/?$/, '/');

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const errs = [];

// 1. Open /tv on a 1280x720 living-room viewport (spy on getUserMedia so we prove paired TV never requests camera/mic)
const tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await tvCtx.addInitScript(() => {
  window.__tvGumCalls = 0;
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      async getUserMedia() { window.__tvGumCalls++; throw new Error('TV should not call getUserMedia in paired mode'); },
    },
  });
});
const tvPage = await tvCtx.newPage();
tvPage.on('pageerror', (e) => errs.push('tv: ' + e.message));
tvPage.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errs.push('tv console: ' + m.text()); });

await tvPage.goto(BASE + 'tv', { waitUntil: 'load' });
await tvPage.waitForFunction(() => window.__mwTv?.room && window.__mwTv?.relay?.connected, null, { timeout: 15000 });

const tvInit = await tvPage.evaluate(() => ({
  room: window.__mwTv.room,
  hasSvgQr: !!document.querySelector('#qrBox svg path'),
  codeText: document.getElementById('roomCode')?.textContent?.trim(),
  pairUrl: document.getElementById('pairUrl')?.textContent?.trim(),
}));
console.log('tvInit', JSON.stringify(tvInit));
assert.match(tvInit.room, /^[A-HJ-NP-Z2-9]{4}$/, 'valid 4-char room code');
assert.equal(tvInit.codeText, tvInit.room, 'displayed code matches room');
assert.equal(tvInit.hasSvgQr, true, 'local SVG QR code rendered');
assert.ok(tvInit.pairUrl.includes(`/sensor?room=${tvInit.room}`), 'pair URL points to /sensor?room=');

// 2. Open /sensor?room=XXXX in an iPhone viewport -> /tv must auto-handoff to /?room=XXXX&tv=1
const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const phonePage = await phoneCtx.newPage();
phonePage.on('pageerror', (e) => errs.push('phone: ' + e.message));
phonePage.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errs.push('phone console: ' + m.text()); });

await phonePage.goto(`${BASE}sensor?room=${tvInit.room}`, { waitUntil: 'load' });
await tvPage.waitForURL((u) => u.pathname === '/' && u.searchParams.get('room') === tvInit.room && u.searchParams.get('tv') === '1', { timeout: 15000 });
await tvPage.waitForFunction(() => window.__mw?.world?.characters?.length === 18 && window.__mw?.relay?.peerConnected, null, { timeout: 90000 });

// 3. Verify paired TV diorama obeys ZERO DOM overlays, ZERO local getUserMedia, TV perf tier, locked camera
const tvPaired = await tvPage.evaluate(() => {
  const mw = window.__mw, w = mw.world;
  w._camera(); w.render();
  const visibleUi = [...document.querySelectorAll('body > *')]
    .filter((el) => el.id !== 'wall' && el.tagName !== 'SCRIPT' && getComputedStyle(el).display !== 'none' && getComputedStyle(el).opacity !== '0' && el.getBoundingClientRect().width > 0).length;
  const bodyText = (document.body.innerText || '').trim();
  return {
    visibleUi,
    bodyText,
    gumCalls: window.__tvGumCalls,
    isTV: mw.perf.isTV,
    dprCap: mw.perf.dprCap,
    relayConnected: mw.relay?.connected,
    peerConnected: mw.relay?.peerConnected,
    cam: [w.camera.position.x, w.camera.position.y, w.camera.position.z],
  };
});
console.log('tvPaired', JSON.stringify(tvPaired));
assert.equal(tvPaired.visibleUi, 0, 'paired TV diorama must have zero DOM overlays');
assert.equal(tvPaired.bodyText, '', 'paired TV diorama must have zero text');
assert.equal(tvPaired.gumCalls, 0, 'paired TV diorama must not call local getUserMedia');
assert.equal(tvPaired.isTV, true, 'tv=1 activates Fire TV performance tier');
assert.equal(tvPaired.relayConnected, true, 'TV relay connected');
assert.equal(tvPaired.peerConnected, true, 'iPhone peer paired');
assert.deepEqual(tvPaired.cam, [0, 17, 56], 'camera stays locked');

// 4. Stream real sensor telemetry & test triggers from iPhone over WebSocket relay -> verify TV world reacts
await tvPage.evaluate(() => {
  const w = window.__mw.world;
  w.director.nextEventIn = 1e9;
  w.setTimeMode('day');
  w.settleHour();
  w.t = 60; // past BOOT_GRACE so presence greetings fire
  window.__relayEvs = [];
  const prev = w.onEvent;
  w.onEvent = (e) => { window.__relayEvs.push(e); prev?.(e); };
});

// 4a. Click "Gust Right" and "Greet" and "Tremor" test buttons on iPhone UI
await phonePage.click('[data-test="gust"][data-dir="1"]');
await phonePage.click('[data-test="greet"]');
await phonePage.click('[data-test="tremor"]');
await tvPage.waitForFunction(() => {
  const evs = window.__relayEvs || [];
  return evs.some((e) => e.type === 'gust' && e.dir === 1) && evs.some((e) => e.type === 'viewerArrived') && evs.some((e) => e.type === 'quake');
}, null, { timeout: 10000 });

// 4b. Stream raw motion sweep + quiet-to-clap audio over relay from phonePage -> must drive TV AmbientMapper -> gust & noise
await phonePage.evaluate(async () => {
  const r = window.__mwSensor.relay;
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  // Motion sweep right-to-left (cover 0.25 -> person crossing, not camera shake)
  for (let i = 0; i < 12; i++) {
    r.send({ type: 'motion', energy: 0.14, cx: +(0.9 - i * 0.068).toFixed(3), cy: 0.5, cover: 0.25 });
    await sleep(45);
  }
  // Quiet audio baseline then sudden clap
  r.send({ type: 'calibrate', floorDb: -56 });
  for (let i = 0; i < 8; i++) {
    r.send({ type: 'audio', level: 0.003, low: 0.1 });
    await sleep(35);
  }
  r.send({ type: 'audio', level: 0.22, low: 0.12 });
});

await tvPage.waitForFunction(() => {
  const evs = window.__relayEvs || [];
  return evs.some((e) => e.type === 'gust' && e.dir === -1) && evs.some((e) => e.type === 'noise');
}, null, { timeout: 10000 });

const relayEvs = await tvPage.evaluate(() => ({
  types: window.__relayEvs.map((e) => e.type + (e.dir ? ':' + e.dir : '')),
  camAfter: [window.__mw.world.camera.position.x, window.__mw.world.camera.position.y, window.__mw.world.camera.position.z],
}));
console.log('relayEvs', JSON.stringify(relayEvs));
assert.deepEqual(relayEvs.camAfter, [0, 17, 56], 'camera stayed locked through remote gust + tremor');

// 5. Stealth blackout veil on iPhone: enters pure black veil and wakes on double-tap
await phonePage.click('#stealthBtn');
const stealthOn = await phonePage.evaluate(() => !document.getElementById('stealthVeil').hidden);
assert.equal(stealthOn, true, 'Blackout screen activates');
// both taps are dispatched inside the page: playwright's click() actionability waits can stretch past the 450 ms double-tap window on a loaded host
await phonePage.evaluate(async () => {
  const veil = document.getElementById('stealthVeil'), tap = () => veil.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
  tap(); tap();
});
const stealthOff = await phonePage.evaluate(() => document.getElementById('stealthVeil').hidden);
assert.equal(stealthOff, true, 'Double-tap wakes controls from blackout screen');

// 6. Health endpoint reachable
const health = await tvPage.evaluate(async () => (await fetch('/api/relay/health')).json());
console.log('health', JSON.stringify(health));
assert.equal(health.ok, true);
assert.ok(health.rooms >= 1 && health.tvPeers >= 1 && health.sensorPeers >= 1, 'relay health tracks active paired room');

await phoneCtx.close();
await tvCtx.close();
await browser.close();
assert.equal(errs.length, 0, 'page/console errors: ' + errs.join(' | '));
console.log('COMPANION_PASS');
