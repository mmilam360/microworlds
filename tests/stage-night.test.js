import test from 'node:test';
import assert from 'node:assert/strict';
import { Stage } from '../src/stage.js';

test('night shift rewards joining another villager, not staying alone', () => {
  const stage = new Stage({env: {night: 1}, theme: {spots: {fire: [{x: 0, z: 0}]}}});
  const task = {id: 'roast', spot: 'fire'};
  const actor = {root: {position: {x: 0, z: 0}}};
  const empty = stage.factor(actor, task);
  stage.loners = [{x: 0, z: 0}];
  assert.equal(stage.factor(actor, task), empty);
  actor.root.position.x = 10;
  assert.ok(stage.factor(actor, task) > empty);
});
