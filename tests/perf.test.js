import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectPerfProfile, FrameBudget } from '../src/perf.js';
import { normalizeRoomCode, relayWsUrl } from '../src/relay-client.js';

test('detectPerfProfile preserves desktop defaults for normal browsers and QA', () => {
  const d = detectPerfProfile({ search: '?sensors=0&live=0', userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36' });
  assert.equal(d.mode, 'desktop');
  assert.equal(d.isTV, false);
  assert.equal(d.dprCap, 2);
  assert.equal(d.postMaxDim, 2880);
  assert.equal(d.postMsaa, 4);
  assert.equal(d.postTaps, 22);
  assert.equal(d.shadowSize, 2048);
  assert.equal(d.shadowEvery, 1);
  assert.equal(d.prefer1080Plates, false);
});

test('detectPerfProfile activates Fire TV / Amazon Silk tier on Silk UA or ?tv=1', () => {
  const silk = detectPerfProfile({
    search: '',
    userAgent: 'Mozilla/5.0 (Linux; Android 11; AFTKA) AppleWebKit/537.36 (KHTML, like Gecko) Silk/124.2.1 like Chrome/124.0.0.0 Safari/537.36',
  });
  assert.equal(silk.mode, 'tv');
  assert.equal(silk.isTV, true);
  assert.equal(silk.isSilk, true);
  assert.equal(silk.dprCap, 1.0);
  assert.equal(silk.postMaxDim, 1920);   // TV renders the scene natively at 1080p
  assert.equal(silk.postMsaa, 2);
  assert.equal(silk.postTaps, 12);
  assert.equal(silk.shadowSize, 1024);
  assert.equal(silk.shadowEvery, 2);
  assert.equal(silk.prefer1080Plates, true);

  for (const tier of ['tvlite', 'low']) {   // the explicit lower-GPU fallback is the previous 1280x720 / no-MSAA look, never chosen silently
    const lite = detectPerfProfile({ search: `?tier=${tier}`, userAgent: 'Chrome/130' });
    assert.equal(lite.mode, 'tvlite'); assert.equal(lite.isTV, true); assert.equal(lite.postMaxDim, 1280); assert.equal(lite.postMsaa, 0);
  }

  const forced = detectPerfProfile({ search: '?room=K7M2&tv=1', userAgent: 'Chrome/130' });
  assert.equal(forced.isTV, true);

  const overrideDesktop = detectPerfProfile({ search: '?tier=high', userAgent: 'Silk/124.0 AFTKA' });
  assert.equal(overrideDesktop.isTV, false);
});

test('FrameBudget tracks smoothed FPS and ignores hidden-tab gaps > 250ms', () => {
  const fb = new FrameBudget();
  for (let i = 0; i < 30; i++) fb.record(33.33);
  assert.ok(fb.fps >= 28 && fb.fps <= 32, `expected ~30 fps, got ${fb.fps}`);
  fb.record(8000); // hidden tab pause must be ignored
  assert.ok(fb.fps >= 28 && fb.fps <= 32, `hidden gap corrupted fps: ${fb.fps}`);
});

test('relay-client normalizes room codes and builds ws/wss URLs', () => {
  assert.equal(normalizeRoomCode('k7m2'), 'K7M2');
  assert.equal(normalizeRoomCode(' 01OL '), null);
  assert.equal(normalizeRoomCode('ABC'), null);
  assert.equal(
    relayWsUrl({ room: 'K7M2', role: 'tv', origin: 'https://microworlds.159.195.14.37.sslip.io' }),
    'wss://microworlds.159.195.14.37.sslip.io/ws/relay?room=K7M2&role=tv'
  );
  assert.equal(
    relayWsUrl({ room: 'K7M2', role: 'sensor', origin: 'http://127.0.0.1:5173' }),
    'ws://127.0.0.1:5173/ws/relay?room=K7M2&role=sensor'
  );
});
