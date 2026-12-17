import test from 'node:test';
import assert from 'node:assert/strict';
import { planAvoid } from '../src/pedestrians.js';

const walker = (over = {}) => ({ x: 0, z: 0, speed: 1.3, r: 0.28, pri: 1, prevOff: 0, ...over });
const wall = { type: 'rect', x0: -1.2, x1: 1.2, z0: 1.2, z1: 1.7 };

test('a wall straight ahead bends the path around it without slowing down', () => {
  const res = planAvoid(walker(), 0, [], { obstacles: [wall] });
  assert.notEqual(res.off, 0);
  assert.ok(Math.abs(res.off) >= 0.3, `steered only ${res.off} rad`);
  assert.equal(res.speedF, 1);
  assert.ok(res.conflict);
  assert.equal(res.conflict.kind, 'obstacle');
  // The chosen heading actually clears the wall rather than just being nonzero.
  const dx = Math.sin(res.off), dz = Math.cos(res.off);
  const t = (wall.z0 - 0) / dz;
  const xAtWall = dx * t;
  assert.ok(Math.abs(xAtWall) > wall.x1 || Math.abs(dx * ((wall.z1) / dz)) > wall.x1);
});

test('crossing people trigger an avoidance plan that keeps the walker moving', () => {
  const peer = { x: -1.6, z: 2.0, vx: 1.0, vz: 0, r: 0.28, moving: true, pri: 5 };
  const res = planAvoid(walker(), 0, [peer]);
  assert.ok(res.conflict);
  assert.equal(res.conflict.kind, 'peer');
  assert.ok(res.off !== 0 || res.speedF < 1, 'crossing pedestrian should change steering or speed');
  assert.ok(res.speedF > 0 && res.speedF <= 1);
  assert.ok(res.conflict.dmin < res.conflict.D);
  // Conflict is predicted ahead, not at t=0.
  assert.ok(res.conflict.tc >= 0 && res.conflict.tc <= 3.6);
});

test('a snow pile ahead is steered around as a static obstacle', () => {
  const snowPile = { type: 'circle', x: 0, z: 1.5, r: 0.6 };
  const res = planAvoid(walker(), 0, [], { obstacles: [snowPile] });
  assert.notEqual(res.off, 0);
  assert.equal(res.speedF, 1);
  assert.ok(res.conflict);
  assert.equal(res.conflict.kind, 'obstacle');
  assert.equal(res.conflict.obstacle, snowPile);
});

test('the side already chosen stays stable instead of mirror-bouncing', () => {
  const left = planAvoid(walker({ prevOff: -0.5 }), 0, [], { obstacles: [wall] });
  assert.ok(left.off < 0, `expected negative/right side, got ${left.off}`);
  const right = planAvoid(walker({ prevOff: 0.5 }), 0, [], { obstacles: [wall] });
  assert.ok(right.off > 0, `expected positive/left side, got ${right.off}`);
  const again = planAvoid(walker({ prevOff: right.off }), 0, [], { obstacles: [wall] });
  assert.ok(again.off > 0, `flipped to ${again.off} despite prevOff ${right.off}`);
  assert.equal(Math.sign(again.off), Math.sign(right.off));
});

test('a clear nearby destination is not deflected by an obstacle beyond it', () => {
  const goal = { x: 0, z: 0.8 };
  const res = planAvoid(walker(), 0, [], { obstacles: [wall], goal, goalDist: 0.8 });
  assert.equal(res.off, 0);
  assert.equal(res.speedF, 1);
  assert.equal(res.conflict, null);
  assert.equal(res.worst, null);
});
