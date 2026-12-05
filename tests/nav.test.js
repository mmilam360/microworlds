import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGrid, findPath, planRoute, lineClear, clampToWalkable } from '../src/nav.js';

const bounds = { minX: -20, maxX: 20, minZ: -40, maxZ: 5 };

test('a clear line needs no route', () => {
  const g = buildGrid(bounds, [{ type: 'circle', x: 10, z: -10, r: 1 }]);
  assert.deepEqual(findPath(g, { x: -5, z: 0 }, { x: -5, z: -30 }), []);
});

test('a house in the way is walked around, and every leg of the route is clear', () => {
  const g = buildGrid(bounds, [{ type: 'rect', x0: -6, x1: 6, z0: -22, z1: -18 }]);
  const a = { x: 0, z: 2 }, b = { x: 0, z: -30 };
  assert.equal(lineClear(g, a, b), false);
  const mid = findPath(g, a, b); assert.ok(mid && mid.length >= 1, 'a route exists');
  const pts = [a, ...mid, b]; for (let i = 0; i + 1 < pts.length; i++) assert.ok(lineClear(g, pts[i], pts[i + 1]), `leg ${i} crosses the house`);
  const len = pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0), 0); assert.ok(len < 44, `the detour is sensible (${len.toFixed(1)} m for a 32 m trip)`);
});

test('a long wall with a gap: the route goes through the gap', () => {
  const g = buildGrid(bounds, [{ type: 'rect', x0: -20, x1: -2, z0: -21, z1: -19 }, { type: 'rect', x0: 2, x1: 20, z0: -21, z1: -19 }]);
  const mid = findPath(g, { x: -15, z: 0 }, { x: -15, z: -30 }); assert.ok(mid, 'found');
  assert.ok(mid.some((p) => Math.abs(p.x) < 3 && p.z < -17 && p.z > -23) || lineClear(g, { x: -15, z: 0 }, mid[0]), 'passes the opening');
  const pts = [{ x: -15, z: 0 }, ...mid, { x: -15, z: -30 }]; for (let i = 0; i + 1 < pts.length; i++) assert.ok(lineClear(g, pts[i], pts[i + 1]));
});

test('a walled-in goal has no route (null), not an endless search', () => {
  const g = buildGrid(bounds, [{ type: 'rect', x0: -20, x1: 20, z0: -21, z1: -19 }]);
  assert.equal(findPath(g, { x: 0, z: 0 }, { x: 0, z: -30 }), null);
});

test('planRoute keeps the task waypoints and splices in marked detours; gate legs are left alone', () => {
  const g = buildGrid(bounds, [{ type: 'rect', x0: -6, x1: 6, z0: -22, z1: -18 }]);
  const wps = [{ x: 0, z: -30, tol: 0.4, yaw: 1 }, { x: 0, z: 2 }, { x: 0, z: 12, gate: {} }];
  const out = planRoute(g, { x: 0, z: 2 }, wps);
  assert.ok(out.includes(wps[0]) && out.includes(wps[1]) && out.includes(wps[2]), 'originals kept (same objects)');
  const real = out.filter((p) => !p.detour); assert.equal(real.length, 3); assert.ok(out.some((p) => p.detour), 'a detour was spliced in');
  assert.equal(out.indexOf(wps[2]), out.length - 1);
  const i0 = out.indexOf(wps[0]); assert.ok(out.slice(0, i0).every((p) => p.detour));
});

test('start or goal squeezed against a wall still routes (nearest free cell)', () => {
  const g = buildGrid(bounds, [{ type: 'rect', x0: -6, x1: 6, z0: -22, z1: -18 }, { type: 'circle', x: 10, z: -30, r: 1.2 }]);
  const mid = findPath(g, { x: 0, z: -17.8 }, { x: 10, z: -28.6 }); assert.ok(mid, 'found a route from the doorstep');
});

test('on a long leg people lean toward worn snow: the route bends onto a path that already exists', () => {
  const g = buildGrid(bounds, []); const worn = (x, z) => (Math.abs(x - 4) < 0.9 && z < 3 && z > -38 ? 1 : 0);
  const a = { x: 0, z: 2 }, b = { x: 0, z: -34 };
  assert.deepEqual(findPath(g, a, b), [], 'with no memory the straight line is used');
  const mid = findPath(g, a, b, { trample: worn }); assert.ok(mid && mid.length >= 1, 'a route is planned');
  assert.ok(mid.some((p) => p.x > 2.2), `the route leans onto the worn path (x up to ${Math.max(...mid.map((p) => p.x)).toFixed(1)})`);
  const pts = [a, ...mid, b]; for (let i = 0; i + 1 < pts.length; i++) assert.ok(lineClear(g, pts[i], pts[i + 1]));
  const len = pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0), 0); assert.ok(len < 36 * 1.45, `and the detour stays reasonable (${len.toFixed(1)} m for 36 m)`);
});

test('clampToWalkable: zero sideways snap when crossing walkway aprons inside town bounds, while keeping off-slab corridors open', () => {
  const b = { minX: -34, maxX: 34, minZ: -66, maxZ: 16 };
  const walkways = [
    { axis: 'z', x0: 0.2, x1: 1.8, z0: 14.5, z1: 30 },
    { axis: 'z', x0: -1.8, x1: -0.2, z0: -88, z1: -64.5 },
  ];
  const rad = 0.2;
  // Sweep laterally across both front (z=15.0) and far (z=-65.0) walkway edges inside town bounds: zero snap anywhere
  for (const z of [15.0, 15.79, -65.0, -65.79]) {
    for (let x = -3; x <= 3; x += 0.05) {
      const p = { x, z };
      clampToWalkable(p, rad, b, walkways);
      assert.ok(Math.abs(p.x - x) < 1e-9 && Math.abs(p.z - z) < 1e-9, `unexpected snap at (${x.toFixed(2)}, ${z}) -> (${p.x.toFixed(3)}, ${p.z.toFixed(3)})`);
    }
  }
  // Brushing past the slab edge just outside the walkway throat does not teleport sideways into the lane
  const outsideThroat = { x: 0.21, z: 15.85 };
  clampToWalkable(outsideThroat, rad, b, walkways);
  assert.ok(Math.abs(outsideThroat.x - 0.21) < 1e-9, `sideways snap at edge: ${outsideThroat.x}`);
  assert.ok(Math.abs(outsideThroat.z - 15.8) < 1e-9, 'clamped cleanly to slab edge');

  // Walking straight down the front and far gate corridors beyond slab bounds remains smooth and clamped to the corridor
  for (const [x, z] of [[1.0, 15.85], [1.0, 20.5], [1.0, 28.0], [-1.0, -65.85], [-1.0, -74.0], [-1.0, -86.0]]) {
    const p = { x, z };
    clampToWalkable(p, rad, b, walkways);
    assert.ok(Math.abs(p.x - x) < 1e-9 && Math.abs(p.z - z) < 1e-9, `corridor blocked at (${x}, ${z})`);
  }
  // Inside the off-slab corridor, lateral drift past the corridor wall clamps cleanly to [x0+rad, x1-rad]
  const wallDrift = { x: 1.75, z: 22.0 };
  clampToWalkable(wallDrift, rad, b, walkways);
  assert.ok(Math.abs(wallDrift.x - 1.6) < 1e-9 && Math.abs(wallDrift.z - 22.0) < 1e-9);
  // Returning from far gate diagonally along the corridor wall just outside minZ must clamp laterally to -1.6 (never forward-snap z to -65.8)
  const farWallReturn = { x: -1.628, z: -66.14 };
  clampToWalkable(farWallReturn, rad, b, walkways);
  assert.ok(Math.abs(farWallReturn.x - (-1.6)) < 1e-9 && Math.abs(farWallReturn.z - (-66.14)) < 1e-9);
});
