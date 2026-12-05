import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeWildlife } from '../src/wildlife.js';

// the engine-space spots victorian.js hands over, taken from assets/victorian/layout.json (layout y runs toward -z)
const SPOTS = {
  birdFeeder: [{ x: -32.4, z: -16.2 }],
  tree: [{ x: -19.9, z: -21.3 }, { x: -17.4, z: -19.0 }, { x: -14.2, z: -19.7 }, { x: -12.9, z: -22.8 }, { x: -14.7, z: -25.6 }],
  parkBench: [{ x: -24.95, z: -7.76 }, { x: -25.65, z: -8.14 }, { x: -30.5, z: -9.1 }, { x: -30.5, z: -9.9 }],
  fireSeat: [{ x: 3.4, z: -8.0 }],
  home: [{ x: -10.5, z: -0.7 }],
};
const DAY = { t: 0, night: 0, daylight: 1, wind: 0 };

/** A plain object that quacks like the world: a list of people we can plant wherever the test needs them. */
function stage() {
  const world = { characters: [] };
  const group = new THREE.Group();
  const wildlife = makeWildlife({ world, group, updaters: [], spots: SPOTS });
  const person = (x, z) => { const c = { x, z, hidden: false, root: { visible: true } }; world.characters.push(c); return c; };
  return { world, group, wildlife, person };
}
const birdsOf = (group) => group.children.filter((c) => c.userData.mw === 'bird');
const run = (w, secs, dt = 0.1, env = DAY) => { for (let t = 0; t < secs; t += dt) w.update(dt, env); };

test('seed: two hours in, one hour is left; the tin holds six', () => {
  const { wildlife } = stage();
  wildlife.addSeed(2);
  assert.ok(Math.abs(wildlife.stats.seedHours - 2) < 1e-9);
  for (let i = 0; i < 3600; i++) wildlife.update(1, DAY);                        // 3600 s of sim: an hour of seed is eaten every hour
  assert.ok(Math.abs(wildlife.stats.seedHours - 1) < 0.02, `seed left ${wildlife.stats.seedHours.toFixed(3)}`);
  wildlife.addSeed(20);
  assert.equal(wildlife.stats.seedHours, 6, 'the feeder only holds six hours');
  const { wildlife: w2 } = stage();
  w2.addSeed(1.5); w2.addSeed(1.5);
  assert.ok(Math.abs(w2.stats.seedHours - 3) < 1e-9);
});

test('a person at the feeder sends every bird up into the trees; with seed gone they sulk there', () => {
  const { wildlife, group, person } = stage();
  assert.ok(wildlife.stats.birdsOut >= 6, `the birds start out at the feeder (${wildlife.stats.birdsOut})`);
  person(SPOTS.birdFeeder[0].x + 0.8, SPOTS.birdFeeder[0].z + 0.4);
  run(wildlife, 3);
  assert.equal(wildlife.stats.birdsOut, 0, 'nobody is left on the ground');
  assert.ok(wildlife.stats.birdsInTree >= 6, `most of them are in the canopy (${wildlife.stats.birdsInTree})`);
  run(wildlife, 40);
  assert.ok(wildlife.stats.birdsOut <= 1, `and with an empty feeder they stay up there (one brief dip allowed: ${wildlife.stats.birdsOut})`);
  assert.ok(wildlife.stats.birdsInTree >= 6, 'the rest keep to the canopy');
});

test('the crowd leaves and the feeder is filled: they drift back down a couple at a time', () => {
  const { world, wildlife, group, person } = stage();
  const p = person(SPOTS.birdFeeder[0].x + 0.8, SPOTS.birdFeeder[0].z + 0.4);
  run(wildlife, 3);
  assert.ok(wildlife.stats.birdsInTree >= 6);
  world.characters.length = 0;                                                  // the person walks off
  wildlife.addSeed(3);
  let out = 0;
  for (let t = 0; t < 40; t += 0.1) {
    wildlife.update(0.1, DAY);
    out = Math.max(out, wildlife.stats.birdsOut);
    if (out >= 2) break;
  }
  assert.ok(out >= 1, `somebody came back down once there was seed (${out})`);
  assert.ok(wildlife.stats.birdsInTree >= 1, 'not all of them at once');
  void p;
});

test('the scatter hook is the same flinch a person causes', () => {
  const { wildlife } = stage();
  wildlife.scatter();
  run(wildlife, 2.5);
  assert.equal(wildlife.stats.birdsOut, 0);
  assert.ok(wildlife.stats.birdsInTree >= 5);
});

test('ground birds never wander off the seed patch', () => {
  const { wildlife, group, person } = stage();
  wildlife.addSeed(4);
  let worst = 0;
  for (let t = 0; t < 90; t += 0.5) {
    if (t === 40) person(SPOTS.birdFeeder[0].x + 0.6, SPOTS.birdFeeder[0].z);    // one scare in the middle of the spell
    if (t === 42.5) wildlife.addSeed(4);
    wildlife.update(0.5, DAY);
    const { x, z } = SPOTS.birdFeeder[0];
    for (const b of birdsOf(group)) {
      if (b.position.y > 0.2) continue;                                          // up in the tree: the feeder does not hold it
      worst = Math.max(worst, Math.hypot(b.position.x - x, b.position.z - z));
    }
  }
  assert.ok(worst <= 1.85, `a ground bird was ${worst.toFixed(2)} m from the feeder`);
});

test('the cat strolls when the town is empty, and bolts when somebody stands on top of it', () => {
  const { wildlife, person } = stage();
  let moved = 0, fastest = 0, px = wildlife.stats.catX, pz = wildlife.stats.catZ;
  for (let i = 0; i < 4000; i++) {
    wildlife.update(0.1, DAY);
    const d = Math.hypot(wildlife.stats.catX - px, wildlife.stats.catZ - pz);
    moved += d; fastest = Math.max(fastest, d / 0.1); px = wildlife.stats.catX; pz = wildlife.stats.catZ;
  }
  assert.ok(moved > 4, `it does go between the warm corners (${moved.toFixed(1)} m in 400 s)`);
  assert.ok(fastest <= 1.05, `never faster than a stroll on its own (${fastest.toFixed(2)} m/s)`);

  const cx = wildlife.stats.catX, cz = wildlife.stats.catZ;
  const p = person(cx + 1.2, cz);
  wildlife.update(0.1, DAY);
  let away = 0;
  for (let i = 0; i < 25; i++) {
    const before = Math.hypot(wildlife.stats.catX - cx, wildlife.stats.catZ - cz);
    wildlife.update(0.1, DAY);
    away = Math.hypot(wildlife.stats.catX - cx, wildlife.stats.catZ - cz);
    assert.ok(away >= before - 1e-6, 'it only ever goes further from the person');
  }
  assert.ok(away > 2.6, `it put ${away.toFixed(1)} m between them`);
  assert.ok(Math.hypot(wildlife.stats.catX - p.x, wildlife.stats.catZ - p.z) > 2.5, 'and it is clear of the person');
});

test('a cat that is chased around the town still never leaves its rectangle', () => {
  const { wildlife, person } = stage();
  const p = person(0, 0);
  let minX = 99, maxX = -99, minZ = 99, maxZ = -99;
  for (let i = 0; i < 3000; i++) {
    if (i % 10 === 0) { p.x = wildlife.stats.catX + (Math.random() - 0.5) * 2; p.z = wildlife.stats.catZ + (Math.random() - 0.5) * 2; }
    wildlife.update(0.2, DAY);
    const { catX: x, catZ: z, catPresent } = wildlife.stats;
    assert.equal(catPresent, true);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  assert.ok(minX >= -32 && maxX <= 32, `x stayed inside: ${minX.toFixed(1)}..${maxX.toFixed(1)}`);
  assert.ok(minZ >= -14 && maxZ <= 40, `z stayed inside: ${minZ.toFixed(1)}..${maxZ.toFixed(1)}`);
});
