import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { screen, similarity, READABLE, compatError } from '../scripts/agent-rules.mjs';
import LIBRARY from '../src/activities-data.js';
import { validateLibrary } from '../src/activities.js';

const base = { id: 'ice-fishing', kind: 'spot', spot: 'iceFish', pose: 'sit', item: 'fishingRod', nightOk: false, outdoor: true, dur: [10, 20], weight: 1.5 };
test('a copy of an existing activity under a new name is turned away', () => {
  const { keep, rejected } = screen([{ ...base, id: 'ice-fishing-2', dur: [12, 24] }], [base]);
  assert.equal(keep.length, 0); assert.match(rejected[0], /too close to ice-fishing/);
});
test('a genuinely different activity is kept', () => {
  const { keep } = screen([{ ...base, id: 'bird-watch', spot: 'birdFeeder', pose: 'crouch', item: 'birdSeedBag', nightOk: true }], [base]);
  assert.equal(keep.length, 1);
});
test('a pose that reads as standing still is turned away', () => {
  const { keep, rejected } = screen([{ ...base, id: 'just-standing', spot: 'tree', pose: 'idle', item: undefined }], [base]);
  assert.equal(keep.length, 0); assert.match(rejected[0], /reads as standing still/);
});
test('malformed proposals never reach the simulation', () => {
  const bad = [{ id: 'X', dur: [1, 2] }, { id: 'ok-id', dur: [10, 200] }, null, { id: 'ok-id2', dur: [20, 10] }, { ...base, id: 'w', weight: 99, dur: [8, 16] }];
  const { keep, rejected } = screen(bad, []); assert.equal(keep.length, 0); assert.equal(rejected.length, 5);
});
test('two near-identical proposals in one batch: only the first survives', () => {
  const a = { ...base, id: 'warm-up-a', spot: 'fireSeat', pose: 'warm', item: undefined }, b = { ...a, id: 'warm-up-b' };
  const { keep } = screen([a, b], []); assert.deepEqual(keep.map((c) => c.id), ['warm-up-a']);
});
test('similarity counts the defining fields', () => { assert.equal(similarity(base, base), 1); assert.ok(similarity(base, { ...base, spot: 'tree', pose: 'warm' }) < 0.84); assert.ok(READABLE.has('sit')); });

test('incompatible held props and spot/pose pairings are rejected', () => {
  const junk = [
    { ...base, id: 'tree-rod', spot: 'tree', pose: 'decorate', item: 'fishingRod' },
    { ...base, id: 'fire-rod', spot: 'fireStand', pose: 'crouch', item: 'fishingRod' },
    { ...base, id: 'fire-seed', spot: 'fireStand', pose: 'warm', item: 'birdSeedBag' },
    { ...base, id: 'seat-seed', spot: 'fireSeat', pose: 'decorate', item: 'birdSeedBag' },
    { ...base, id: 'tree-book', spot: 'tree', pose: 'decorate', item: 'storyBook' },
    { ...base, id: 'skate-dec', spot: 'skateBench', pose: 'decorate', item: undefined },
  ];
  for (const c of junk) assert.ok(compatError(c), `expected incompatible: ${c.id}`);
  const { keep, rejected } = screen(junk, []);
  assert.equal(keep.length, 0, 'none of the nonsense pairings should survive screen()');
  assert.equal(rejected.length, junk.length);
});

test('shipped activities-data.js has zero agent-mutate entries and every activity pairs compatible props/spots/poses', () => {
  validateLibrary(LIBRARY);
  assert.ok(LIBRARY.length >= 3, 'core authored library entries must remain');
  for (const def of LIBRARY) {
    assert.notEqual(def.author, 'agent-mutate', `agent-mutate entry must not ship: ${def.id}`);
    assert.equal(compatError(def), null, `incompatible activity ${def.id}: ${compatError(def)}`);
  }
});

test('activity-agent --mutate refuses to run without explicit --allow-mutate opt-in', () => {
  assert.throws(() => execFileSync('node', ['scripts/activity-agent.mjs', '--mutate'], { stdio: 'pipe' }), (e) => e.status === 2 && /disabled by default/i.test(String(e.stderr)));
});
