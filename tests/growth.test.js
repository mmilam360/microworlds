import test from 'node:test';
import assert from 'node:assert/strict';
import { createGrowthState } from '../src/growth-state.js';

test('a deployment starts half built, keeps its home and survives a reload', () => {
  const ids = ['home', 'b', 'c', 'd', 'e', 'f'];
  const state = createGrowthState(null, ids, 'home', 'deployment-a');
  assert.equal(Object.values(state.work).filter(v => v === 4).length, 3);
  assert.equal(state.work.home, 4);
  const target = ids.find(id => state.work[id] === 0);
  state.work[target] = 2;
  assert.deepEqual(createGrowthState(JSON.parse(JSON.stringify(state)), ids, 'home', 'deployment-a'), state);
  const fresh = createGrowthState(state, ids, 'home', 'deployment-b');
  assert.equal(Object.values(fresh.work).filter(v => v === 4).length, 3);
  assert.equal(Object.values(fresh.work).filter(v => v === 2).length, 0);
});
