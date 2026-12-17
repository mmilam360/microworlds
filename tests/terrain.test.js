import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import layout from '../assets/victorian/layout.json' with { type: 'json' };
import { makeTerrainSurface, makeTerrainObstacles, normalizeSlab, SLAB_Y, SNOW_Y, ICE_TOP, SLAB_RAMP } from '../src/terrain.js';

const surface = () => makeTerrainSurface({ slabs: layout.slabs, pond: layout.pond });

test('terrain heights follow the real cobble slabs, snow and pond ice', () => {
  const t = surface();
  assert.equal(t.height(0, -10), SLAB_Y, 'cobbled plaza/street sits at 5 cm');
  assert.equal(t.height(-10, 9.5), SNOW_Y, 'open snow sits at 0');
  assert.equal(t.height(-32, -12), SNOW_Y, 'snowman snow site sits at 0');
  assert.equal(t.height(-22.6, -13), ICE_TOP, 'pond centre rides the ice top');
  assert.ok(Math.abs(ICE_TOP - (SLAB_Y + 0.075)) < 1e-9);
  assert.equal(t.height(Number.NaN, 0), SNOW_Y);
  assert.equal(t.height(undefined, 0), SNOW_Y);
});

test('overlapping cobble rectangles form one continuous raised union (no inside seams)', () => {
  const t = surface();
  // street x[-3.7,3.7] overlaps plaza x[-12,12] z[-15,3]: x=3.5,z=-10 is well inside the union.
  assert.equal(t.height(3.5, -10), SLAB_Y);
  assert.equal(t.height(0, -20), SLAB_Y);
  assert.equal(t.height(20, -10), SLAB_Y, 'market slab');
  assert.equal(t.height(-20, -4), SLAB_Y, 'park lane slab');
  assert.equal(normalizeSlab(layout.slabs[0]).z0, -90, 'Blender y rows flip onto engine z');
});

test('curb edges ramp smoothly both ways; no pop or invisible step', () => {
  const t = surface();
  // z=-20 only the main street slab exists; cross its east curb x=3.7 from x=2.8 to 4.8.
  let prev = t.height(2.8, -20), maxStep = 0, minStep = 1;
  for (let x = 2.8; x <= 4.8 + 1e-9; x += 0.005) {
    const h = t.height(x, -20), d = h - prev;
    maxStep = Math.max(maxStep, Math.abs(d));
    minStep = Math.min(minStep, d);
    prev = h;
  }
  assert.ok(maxStep < 0.0012, `curb height jumped ${maxStep} m over 5 mm`);
  assert.ok(minStep <= 0, 'descending east should never rise');
  assert.ok(t.height(2.8, -20) - t.height(4.8, -20) > 0.049);
  assert.ok(t.height(4.05, -20) === 0 && t.height(3.35, -20) === SLAB_Y, `ramp should fit inside ${SLAB_RAMP} m`);
  // and climbing the west curb is the mirror image
  assert.ok(t.height(-4.8, -20) === 0 && t.height(-2.8, -20) === SLAB_Y);
});

test('pond rim eases from snow to the ice top without a lip', () => {
  const t = surface();
  let prev = t.height(-22.6, -7.0);
  let maxStep = 0;
  for (let z = -7.0; z >= -13; z -= 0.005) {
    const h = t.height(-22.6, z);
    maxStep = Math.max(maxStep, Math.abs(h - prev));
    prev = h;
  }
  assert.ok(maxStep < 0.0011, `pond rim jumped ${maxStep} m over 5 mm`);
  assert.ok(Math.abs(t.height(-22.6, -13) - ICE_TOP) < 1e-9);
  assert.equal(t.height(-22.6, -7.0), SNOW_Y);
  // the existing bank spot is outside the pond and must be back on snow (no lift)
  const bank = layout.spots.find((s) => s.kind === 'pondEdge');
  assert.equal(t.height(bank.x, -bank.y), SNOW_Y);
});

function snowPile({ r = 0.75, h = 0.4, color = '#f6f9fc' } = {}) {
  const g = new THREE.Group(); g.userData.snowPile = true;
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r * 0.6, 8, 6), new THREE.MeshStandardMaterial({ color }));
    const a = (i / 5) * Math.PI * 2;
    m.position.set(Math.cos(a) * r * 0.42, 0, Math.sin(a) * r * 0.42);
    m.scale.y = h / r * 0.85;
    g.add(m);
  }
  const top = new THREE.Mesh(new THREE.SphereGeometry(r * 0.62, 8, 6), new THREE.MeshStandardMaterial({ color: '#ffffff' }));
  top.scale.y = h / r;
  g.add(top);
  return g;
}
function fakeWorld() {
  const theme = new THREE.Group();
  const happenings = new THREE.Group(); happenings.name = 'happenings'; theme.add(happenings);
  const obstacles = [];
  let invalid = 0;
  return { theme, happenings, obstacles, world: { invalidateNav() { invalid++; } }, invalid: () => invalid };
}
function ground(x, z) { return makeTerrainSurface({ slabs: layout.slabs, pond: layout.pond }).height(x, z); }

test('large temporary snowPile becomes a true-world-coordinate obstacle and is cleaned up', () => {
  const f = fakeWorld();
  const tracker = makeTerrainObstacles({ root: f.theme, obstacles: f.obstacles, world: f.world, groundY: ground });
  const pile = snowPile();
  pile.position.set(4, 0.05, -12);
  pile.rotation.y = 1.1;
  f.happenings.add(pile);
  tracker.update(0.05);
  assert.equal(tracker.count(), 1);
  assert.equal(f.obstacles.length, 1);
  const ob = f.obstacles[0];
  const box = new THREE.Box3().setFromObject(pile);
  assert.ok(Math.abs(ob.x - (box.min.x + box.max.x) / 2) < 0.02);
  assert.ok(Math.abs(ob.z - (box.min.z + box.max.z) / 2) < 0.02);
  assert.ok(ob.r >= 0.32 && ob.r <= 0.9);
  assert.ok(f.invalid() >= 1);
  // removal (H.drop / ledger fix) takes the obstacle with it
  f.happenings.remove(pile);
  tracker.update(0.05);
  assert.equal(tracker.count(), 0);
  assert.equal(f.obstacles.length, 0);
  // hidden prop or prop moved into a hand is not a ground blocker
  f.happenings.add(pile); pile.visible = false;
  tracker.update(0.05); assert.equal(f.obstacles.length, 0);
  pile.visible = true; tracker.update(0.05); assert.equal(f.obstacles.length, 1);
  f.theme.add(pile); tracker.update(0.05); assert.equal(f.obstacles.length, 0, 'held prop leaves the happenings root');
  tracker.dispose();
});

test('small piles and mixed props are not promoted to terrain blockers', () => {
  const f = fakeWorld();
  const tracker = makeTerrainObstacles({ root: f.theme, obstacles: f.obstacles, world: f.world, groundY: ground });
  const small = snowPile({ r: 0.4, h: 0.25 });
  small.position.set(-4, 0, -12); f.happenings.add(small);
  const mixed = new THREE.Group();
  mixed.add(new THREE.Mesh(new THREE.BoxGeometry(1, 0.3, 1), new THREE.MeshStandardMaterial({ color: '#fff' })));
  mixed.add(snowPile()); mixed.position.set(2, 0, -12); f.happenings.add(mixed);
  tracker.update(0.05);
  assert.equal(tracker.count(), 0);
  assert.equal(f.obstacles.length, 0);
});

test('multi-pile damage drifts register as one world blocker and leave with cleanup', () => {
  const f = fakeWorld();
  const tracker = makeTerrainObstacles({ root: f.theme, obstacles: f.obstacles, world: f.world, groundY: ground });
  const drift = new THREE.Group();
  for (let i = 0; i < 3; i++) { const p = snowPile({ r: 0.6 + i * 0.15, h: 0.4 + i * 0.1 }); p.position.set((i - 1) * 0.3, 0, (i - 1) * 0.2); drift.add(p); }
  drift.position.set(-6, 0.05, -8); drift.rotation.y = 0.7; f.happenings.add(drift);
  tracker.update(0.05);
  assert.equal(tracker.count(), 1);
  const ob = f.obstacles[0];
  const box = new THREE.Box3().setFromObject(drift);
  assert.ok(Math.abs(ob.x - (box.min.x + box.max.x) / 2) < 0.03);
  assert.ok(Math.abs(ob.z - (box.min.z + box.max.z) / 2) < 0.03);
  drift.visible = false; tracker.update(0.05);
  assert.equal(f.obstacles.length, 0);
});
