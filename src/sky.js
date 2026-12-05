// Sky events over the town: a line of geese crossing the view by day, a falling star now and then at night. They live high in the
// frame, above the roofline, drawn over the plate without a depth test, and they never touch the ground or the people.
// CONTRACT (wired in victorian.js):  const sky = makeSky({ world, group, updaters });  updaters.push(sky.update);
// sky.update(dt, env) — env has { t, night, daylight, wind, ... }; sky.stats() is plain data for tests; forceGeese()/forceStar() exist so qa can trigger them.
import * as THREE from 'three';

// The plate camera, from assets/victorian/layout.json 'cam' laid into engine space (layout y runs toward -z): the lens sits at
// (0, 17, 56) and is shifted onto a target 3.62 m up and 66 m away. world.js does that with P[8]/P[9] instead of turning the
// camera, so verticals stay vertical, and a point at height y and depth z lands at
//   ndcY = p5 * ((y - camY) / (camZ - z) + (camY - tgtY) / D)
// with p5 = 1/tan(fov/2) and the fov fitted to the frame height (world.js resize: fov = 2 atan((frameH/2)/D)). The top 12% of the
// frame is ndcY 0.76..1; solving for y gives the band the geese and the stars fly in. That band is worked out from the live camera
// when the world has one, so a wide screen (which crops the plate to 'cover' and narrows the fov) keeps them in the band too.
const PLATE = { camY: 17, camZ: 56, tgtY: 3.62, tgtZ: -10, frameH: 35.17 };
const D = PLATE.camZ - PLATE.tgtZ;                    // 66 m, lens to the target plane
const PITCH = (PLATE.camY - PLATE.tgtY) / D;          // 0.2027, the lens shift in lens units
const P5 = D / (PLATE.frameH / 2);                    // 3.75, 1/tan(fov/2) for the fitted frame

const CHEVRON = [                                     // two thin triangles making a bird, wings swept back and up, in the picture plane
  0, 0, 0, -0.62, 0.2, 0, -0.5, 0.11, 0,
  0, 0, 0, 0.5, 0.11, 0, 0.62, 0.2, 0,
];

export function makeSky({ world, group, updaters }) {
  const stats = { geeseSeen: 0, starsSeen: 0, geeseActive: 0, starActive: 0 };

  // ---- where in the world a given height up the frame is, at a given depth
  let p5 = P5, camY = PLATE.camY, camZ = PLATE.camZ;
  const readCamera = () => {
    const cam = world?.camera, e = cam?.projectionMatrix?.elements;
    p5 = e && e[5] > 0.5 ? e[5] : P5;
    camY = Number.isFinite(cam?.position?.y) ? cam.position.y : PLATE.camY;
    camZ = Number.isFinite(cam?.position?.z) ? cam.position.z : PLATE.camZ;
  };
  const bandY = (ndc, z) => camY + (ndc / p5 - PITCH) * (camZ - z);

  // ------------------------------------------------------------------ geese
  const flock = new THREE.Group(); flock.userData.mw = 'geese'; flock.visible = false; flock.renderOrder = 30; group.add(flock);
  const chevron = new THREE.BufferGeometry();
  chevron.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CHEVRON), 3));
  const gooseMat = new THREE.MeshBasicMaterial({ color: '#2b303a', transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide });
  gooseMat.toneMapped = false;
  const geese = [];
  for (let i = 0; i < 7; i++) {
    const m = new THREE.Mesh(chevron, gooseMat);
    m.renderOrder = 30; m.visible = false; m.userData.ph = 0; m.userData.rate = 3.4; flock.add(m); geese.push(m);
  }
  const flight = { on: false, t: 0, dur: 7, x0: -38, x1: 38, z: -6, ndc: 0.87, n: 6 };

  const startGeese = () => {
    readCamera();
    flight.on = true; flight.t = 0;
    flight.n = 5 + Math.floor(Math.random() * 3);                       // five to seven birds
    flight.dur = 6 + Math.random() * 3;                                 // across the frame in six to nine seconds
    flight.z = -10 + Math.random() * 12;
    flight.ndc = 0.84 + Math.random() * 0.04;                           // sit them a touch under the very top edge
    const dir = Math.random() < 0.5 ? 1 : -1;
    flight.x0 = dir > 0 ? -38 : 38; flight.x1 = -flight.x0;
    flight.dir = dir;
    for (let i = 0; i < geese.length; i++) {
      const g = geese[i];
      if (i >= flight.n) { g.visible = false; continue; }
      const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1;              // a loose V: the leader out front, the rest drifting back
      g.position.set(-dir * row * 0.95, side * row * 0.22, side * row * 0.3);
      g.userData.ph = Math.random() * Math.PI * 2;
      g.userData.rate = 2.6 + Math.random() * 1.2;                      // 3-4 Hz, each bird a little off the beat
      g.visible = true;
    }
    flock.position.set(flight.x0, bandY(flight.ndc, flight.z), flight.z);
    flock.visible = true;
    gooseMat.opacity = 0;
    stats.geeseSeen++; stats.geeseActive = 1;
  };

  // ------------------------------------------------------------------ falling star
  const starGeo = new THREE.PlaneGeometry(1.9, 0.055, 8, 1);
  {
    const pos = starGeo.attributes.position, col = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) { const u = pos.getX(i) / 0.95, a = Math.cos(u * Math.PI / 2) ** 2; col[i * 4] = 1; col[i * 4 + 1] = 0.96; col[i * 4 + 2] = 0.85; col[i * 4 + 3] = a; }
    starGeo.setAttribute('color', new THREE.BufferAttribute(col, 4));   // a soft dash, bright in the middle and gone at both ends
  }
  const starMat = new THREE.MeshBasicMaterial({ color: '#fff6d8', vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, fog: false });
  starMat.toneMapped = false;
  const star = new THREE.Mesh(starGeo, starMat);
  star.userData.mw = 'star'; star.renderOrder = 31; star.visible = false; group.add(star);
  const fall = { on: false, t: 0, dur: 0.5, x0: 0, z: -2, dir: 1, y0: 0.92, y1: 0.83, span: 2.6 };

  const startStar = () => {
    readCamera();
    fall.on = true; fall.t = 0;
    fall.dir = Math.random() < 0.5 ? 1 : -1;
    fall.x0 = -14 + Math.random() * 28;
    fall.z = -12 + Math.random() * 16;
    fall.y0 = 0.93; fall.y1 = 0.84; fall.span = 2.2 + Math.random() * 1.4;
    star.position.set(fall.x0, bandY(fall.y0, fall.z), fall.z);
    const yTop = bandY(fall.y0, fall.z), yBot = bandY(fall.y1, fall.z);
    star.rotation.z = Math.atan2(yBot - yTop, fall.dir * fall.span);     // the streak points the way it is going
    star.visible = true; starMat.opacity = 0;
    stats.starsSeen++; stats.starActive = 1;
  };

  // ------------------------------------------------------------------ the loop
  let nextGeese = 300 + Math.random() * 600, nextStar = 60 + Math.random() * 180;

  const update = (dt, env) => {
    const night = Math.min(1, Math.max(0, env?.night ?? 0));
    const daylight = env?.daylight != null ? env.daylight : 1 - night;
    readCamera();

    if (flight.on) {
      flight.t += dt;
      const u = Math.min(1, flight.t / flight.dur);
      flock.position.x = flight.x0 + (flight.x1 - flight.x0) * u;
      flock.position.y = bandY(flight.ndc, flight.z) + Math.sin(flight.t * 0.9) * 0.12;
      const fade = Math.min(1, flight.t / 0.7) * Math.min(1, (flight.dur - flight.t) / 0.7);
      gooseMat.opacity = Math.max(0, fade) * 0.92;
      for (let i = 0; i < flight.n; i++) {
        const g = geese[i], flap = Math.sin(flight.t * Math.PI * 2 * g.userData.rate + g.userData.ph);
        g.scale.set(0.7, 0.7 * (1 + 0.3 * flap), 0.7);
        g.rotation.z = flap * 0.08;
      }
      if (u >= 1) { flight.on = false; flock.visible = false; gooseMat.opacity = 0; stats.geeseActive = 0; nextGeese = 300 + Math.random() * 600; }
    } else if (night < 0.35 || daylight > 0.6) {                        // only in the open part of the day
      nextGeese -= dt;
      if (nextGeese <= 0) startGeese();
    }

    if (fall.on) {
      fall.t += dt;
      const u = Math.min(1, fall.t / fall.dur);
      star.position.x = fall.x0 + fall.dir * fall.span * u;
      star.position.y = bandY(fall.y0 + (fall.y1 - fall.y0) * u, fall.z);
      starMat.opacity = Math.sin(Math.PI * u) * 0.95;
      if (u >= 1) { fall.on = false; star.visible = false; starMat.opacity = 0; stats.starActive = 0; nextStar = 60 + Math.random() * 180; }
    } else if (night > 0.75) {
      nextStar -= dt;
      if (nextStar <= 0) startStar();
    }
  };
  updaters.push(update);

  return {
    update,
    stats,
    forceGeese: startGeese,
    forceStar: startStar,
  };
}
