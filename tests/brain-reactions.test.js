import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Brain } from '../src/brain.js';

function walker() {
  let exits = 0, releases = 0;
  const ch = { root: new THREE.Group(), item: { uuid: 'conserved' }, holdItem(v) { this.item = v; }, lookAtYaw() {}, say() {} };
  const world = { release() { releases++; }, camYaw: 0 };
  const brain = new Brain(ch, world);
  const task = { id: 'walking', pose: 'idle', dur: [2, 2], exit() { exits++; } };
  brain.task = task; brain.state = 'travel'; brain.wps = [{ x: 1, z: 0 }];
  return { brain, ch, task, counts: () => ({ exits, releases }) };
}

test('the authored flinch reaction enters an actual reaction, never task-less travel', () => {
  const { brain, ch, counts } = walker();
  brain.reactTo('flinch');
  assert.equal(brain.state, 'react');
  assert.equal(brain.react?.type, 'flinch');
  assert.equal(ch.pose, 'flinch');
  assert.deepEqual(counts(), { exits: 1, releases: 1 });
});

test('unknown reactions preserve the current task and physical inventory', () => {
  const { brain, ch, task, counts } = walker(), item = ch.item;
  brain.reactTo('notARealReaction');
  assert.equal(brain.task, task);
  assert.equal(brain.state, 'travel');
  assert.equal(ch.item, item);
  assert.deepEqual(counts(), { exits: 0, releases: 0 });
  assert.doesNotThrow(() => brain.arrive());
  assert.equal(brain.state, 'perform');
});

test('a hard room reaction preserves inventory owned by an outer physical routine', () => {
  const { brain, ch } = walker(), item = ch.item;
  brain.scripted = 'daily:carry'; brain.task.hap = true;
  ch.__hapHeld = { mesh: item, hand: 'both' };
  brain.reactTo('startle');
  assert.equal(brain.state, 'react');
  assert.equal(ch.item, item, 'a reaction may interrupt walking, not erase the conserved prop');
});

test('a paused clamped clip still contributes its full pose; stopping it does not', () => {
  const root = new THREE.Group(), mixer = new THREE.AnimationMixer(root);
  const clip = new THREE.AnimationClip('Sit', 1, [new THREE.NumberKeyframeTrack('.position[x]', [0, 1], [0, 2])]);
  const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true; action.play(); mixer.update(2);
  assert.equal(action.isRunning(), false);
  assert.equal(action.isScheduled(), true);
  assert.equal(action.getEffectiveWeight(), 1);
  assert.equal(root.position.x, 2);
  action.stop(); mixer.update(.1);
  assert.equal(action.isScheduled(), false);
  assert.equal(root.position.x, 0);
});
