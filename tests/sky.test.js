import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeSky } from '../src/sky.js';

// the app's fixed plate camera: position and shift from assets/victorian/layout.json 'cam' (engine space), fov fitted to the frame
// height exactly as world.js does in resize(), and the lens shifted onto the target the way world.js _camera() writes P[8]/P[9].
function plateCamera(aspect = 16 / 9) {
  const cam = new THREE.PerspectiveCamera(30, aspect, 0.5, 220);
  cam.position.set(0, 17, 56); cam.quaternion.identity();
  const D = 56 - (-10);
  cam.fov = 2 * Math.atan((35.17 / 2) / D) * 180 / Math.PI;
  cam.updateProjectionMatrix();
  const P = cam.projectionMatrix.elements;
  P[8] = P[0] * (0 - 0) / D; P[9] = P[5] * (3.62 - 17) / D;                       // aim at [0, 3.62, -10] without turning the camera
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  cam.updateMatrixWorld(true);
  return cam;
}

const rig = () => { const group = new THREE.Group(); return { group, sky: makeSky({ world: {}, group, updaters: [] }) }; };
const ndcY = (obj, cam) => { const v = new THREE.Vector3(); obj.getWorldPosition(v); v.project(cam); return v; };

test('at night only the falling stars come out; in the day only the geese', () => {
  const night = rig();
  for (let i = 0; i < 900; i++) night.sky.update(1, { night: 1, daylight: 0 });
  assert.ok(night.sky.stats.starsSeen >= 1, `a star turned up (${night.sky.stats.starsSeen})`);
  assert.equal(night.sky.stats.geeseSeen, 0, 'no geese after dark');

  const day = rig();
  for (let i = 0; i < 1300; i++) day.sky.update(1, { night: 0, daylight: 1 });
  assert.ok(day.sky.stats.geeseSeen >= 1, `geese crossed (${day.sky.stats.geeseSeen})`);
  assert.equal(day.sky.stats.starsSeen, 0, 'no stars in daylight');

  const dusk = rig();                                                            // neither: the sky is in between
  for (let i = 0; i < 600; i++) dusk.sky.update(1, { night: 0.55, daylight: 0.45 });
  assert.equal(dusk.sky.stats.geeseSeen, 0);
  assert.equal(dusk.sky.stats.starsSeen, 0);
});

test('the forced hooks put one on screen, count it, and it clears itself', () => {
  const { group, sky } = rig();
  sky.forceGeese();
  assert.equal(sky.stats.geeseSeen, 1);
  assert.equal(sky.stats.geeseActive, 1);
  assert.equal(group.children.find((c) => c.userData.mw === 'geese').visible, true);
  for (let i = 0; i < 120; i++) sky.update(0.1, { night: 0, daylight: 1 });      // 12 s: the crossing is over by then
  assert.equal(sky.stats.geeseActive, 0);
  assert.equal(sky.stats.geeseSeen, 1, 'and it is not re-counted as it goes');

  sky.forceStar();
  assert.equal(sky.stats.starsSeen, 1);
  assert.equal(sky.stats.starActive, 1);
  for (let i = 0; i < 8; i++) sky.update(0.1, { night: 1, daylight: 0 });
  assert.equal(sky.stats.starActive, 0, 'half a second and it is gone');
  assert.equal(sky.stats.starsSeen, 1);
});

test('every goose of the V stays in the top 12% of the frame for the whole crossing', () => {
  const cam = plateCamera();
  const { group, sky } = rig();
  const flock = group.children.find((c) => c.userData.mw === 'geese');
  let lo = 9, hi = -9, mid = 0;
  for (let run = 0; run < 40; run++) {                                            // many crossings: both directions, every random band it can pick
    sky.forceGeese();
    for (let i = 0; i < 130; i++) {
      sky.update(0.08, { night: 0, daylight: 1 });
      group.updateMatrixWorld(true);
      for (const g of flock.children) {
        if (!g.visible) continue;
        const p = ndcY(g, cam);
        lo = Math.min(lo, p.y); hi = Math.max(hi, p.y);
        if (Math.abs(p.x) < 1 && Math.abs(p.y - 0.83) < 0.09) mid++;             // and they do pass through the open frame
      }
    }
  }
  assert.ok(lo >= 0.76, `lowest goose at ndcY ${lo.toFixed(3)} (the band starts at 0.76)`);
  assert.ok(hi <= 1, `highest goose at ndcY ${hi.toFixed(3)}`);
  assert.ok(mid > 0, 'the flock crosses the frame rather than the off-screen edges');
});

test('the falling star is a short bright dash high in the frame, and it lives half a second', () => {
  const cam = plateCamera();
  const { group, sky } = rig();
  const star = group.children.find((c) => c.userData.mw === 'star');
  let seen = 0;
  for (let run = 0; run < 30; run++) {
    sky.forceStar();
    const x0 = star.position.x;
    for (let i = 0; i < 6; i++) {
      sky.update(0.07, { night: 1, daylight: 0 });
      const p = ndcY(star, cam);
      assert.ok(p.y > 0.76 && p.y <= 1, `star at ndcY ${p.y.toFixed(3)}`);
      assert.ok(Math.abs(p.x) < 1.2, 'and within the width of the frame');
      seen++;
    }
    assert.ok(Math.abs(star.position.x - x0) > 0.8, 'it draws a line, not a dot');
  }
  assert.ok(seen > 100);
  assert.equal(sky.stats.starsSeen, 30);
});
