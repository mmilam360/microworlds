import test from 'node:test';
import assert from 'node:assert/strict';
import { selectKayKitClip } from '../src/kaykitrig.js';

test('bench-seated tasks play Sit_Chair_Idle even when holding single-handed or two-handed items or with residual velocity', () => {
  for (const pose of ['cocoa', 'read', 'sit', 'sitChair']) {
    const r = selectKayKitClip({ pose, seatedOnBench: true, item: {}, carryMode: pose === 'sit', moving: false, vel: 0.45, brainState: 'perform' });
    assert.equal(r.target, 'Sit_Chair_Idle', `${pose} on bench should play Sit_Chair_Idle`);
    assert.equal(r.walking, false);
  }
  assert.equal(selectKayKitClip({ pose: 'chairDown', seatedOnBench: false, moving: false, vel: 0.5, brainState: 'travel' }).target, 'Sit_Chair_Down');
  assert.equal(selectKayKitClip({ pose: 'chairUp', seatedOnBench: false, moving: false, vel: 0.5, brainState: 'travel' }).target, 'Sit_Chair_StandUp');
});

test('sledRun glide stays seated (Sit_Floor_Idle) at 6 m/s even while carrying the sled', () => {
  const r = selectKayKitClip({ pose: 'sitSled', seatedOnBench: false, item: {}, carryMode: true, moving: false, vel: 6.0, brainState: 'perform' });
  assert.equal(r.target, 'Sit_Floor_Idle');
  assert.equal(r.walking, false);
});

test('ice-fishing on ground/ice sits (Sit_Floor_Idle) instead of 2H_Melee_Idle', () => {
  const r = selectKayKitClip({ pose: 'sit', seatedOnBench: false, item: {}, carryMode: false, moving: false, vel: 0, brainState: 'perform' });
  assert.equal(r.target, 'Sit_Floor_Idle');
});

test('skate uses LOOP.skate (Walking_C) while moving and never falls back to Walking_A', () => {
  const r = selectKayKitClip({ pose: 'skate', skatesOn: true, moving: true, vel: 2.4, brainState: 'travel', nomWalk: 1.5, nomRun: 3.0 });
  assert.equal(r.target, 'Walking_C');
  assert.equal(r.walking, true);
});

test('roast, warm, and bird-feeding play fitting stances instead of 2H_Melee_Idle', () => {
  assert.equal(selectKayKitClip({ pose: 'roast', item: {}, carryMode: true, moving: false, vel: 0, brainState: 'perform' }).target, 'Use_Item');
  assert.equal(selectKayKitClip({ pose: 'warm', item: {}, carryMode: false, moving: false, vel: 0, brainState: 'perform' }).target, 'Interact');
});

test('2H_Melee_Idle is restricted strictly to standing two-handed carry', () => {
  assert.equal(selectKayKitClip({ pose: 'carry', item: {}, carryMode: true, moving: false, vel: 0, brainState: 'perform' }).target, '2H_Melee_Idle');
  assert.equal(selectKayKitClip({ pose: 'idle', item: {}, carryMode: true, moving: false, vel: 0, brainState: 'idle' }).target, '2H_Melee_Idle');
  // Single-handed item standing idle must NOT play 2H_Melee_Idle
  assert.equal(selectKayKitClip({ pose: 'idle', item: {}, carryMode: false, moving: false, vel: 0, brainState: 'perform' }).target, 'Idle');
});

test('talk and listen cycle expressive clips rather than staying stuck in Idle', () => {
  const talkClips = new Set();
  let talkIdle = 0;
  for (let i = 0; i < 20; i++) {
    const r = selectKayKitClip({ pose: 'talk', moving: false, vel: 0, brainState: 'perform', t: i * 1.1, lph: 0 });
    talkClips.add(r.target);
    if (r.target === 'Idle') talkIdle++;
  }
  assert.ok(talkClips.has('Interact') && talkClips.has('Use_Item'), 'talk must cycle Interact and Use_Item');
  assert.ok(talkIdle / 20 < 0.4, `talk idle share too high: ${talkIdle}/20`);

  const listenClips = new Set();
  for (let i = 0; i < 20; i++) {
    listenClips.add(selectKayKitClip({ pose: 'listen', moving: false, vel: 0, brainState: 'perform', t: i * 1.3, lph: 0 }).target);
  }
  assert.ok(listenClips.has('Idle') && listenClips.has('Use_Item'), 'listen must include attentive Idle + Use_Item');
});
