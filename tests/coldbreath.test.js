import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isColdForBreath } from '../src/live.js';

test('cold breath: offline Victorian and winter themes default to cold; island does not', () => {
  assert.equal(isColdForBreath(null, { id: 'victorian' }), true);
  assert.equal(isColdForBreath(undefined, { id: 'victorian', coldByDefault: true }), true);
  assert.equal(isColdForBreath(null, { id: 'winterbox' }), true);
  assert.equal(isColdForBreath(null, { id: 'winter' }), true);
  assert.equal(isColdForBreath(null, { id: 'island' }), false);
  assert.equal(isColdForBreath(null, { id: 'custom', coldByDefault: false }), false);
});

test('cold breath: live temperature overrides theme default (< 6 C emits breath, >= 6 C does not)', () => {
  assert.equal(isColdForBreath(2, { id: 'victorian' }), true);
  assert.equal(isColdForBreath(5.9, { id: 'island' }), true);
  assert.equal(isColdForBreath(6, { id: 'victorian' }), false);
  assert.equal(isColdForBreath(18, { id: 'victorian', coldByDefault: true }), false);
});
