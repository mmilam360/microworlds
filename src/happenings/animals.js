// ANIMALS - small wildlife happenings where villagers react to animals in the street.
// Physical conservation of objects: every wild animal enters and leaves through the off-screen frame
// (x <= -28 / x >= 28) and is driven all the way back out before it is dropped; pond ducks, the roof cat and
// the night owl are natural wildlife (`origin: 'natural'`). Every manufactured prop (broom, bread loaf,
// extension ladder, lead rope, brass lantern, football) is fetched from a real house door or supply stand and
// carried back to that same origin before the scene ends. Ladder work stays on H.climbLadder / H.descendLadder
// and H.ease (no mid-street pop-in, no 2 m sky steps).
import * as THREE from 'three';
import { rbox, cyl, ball, cone, pivot } from '../shapes.js';

export default function register(R) {
  const { kit, geo } = R;

  // ---- animal builders: each returns a fresh Group at the origin, facing +Z
  const makeAnimal = {
    fox() {
      const g = new THREE.Group();
      const fur = '#d4653a', furDark = '#8b4513', tail = '#d4653a';
      const body = rbox(0.3, 0.2, 0.5, fur, { r: 0.08 });
      body.position.y = 0.15;
      g.add(body);
      const head = pivot(0, 0.28, 0.24);
      g.add(head);
      const skull = ball(0.12, fur, { ws: 12, hs: 10 });
      skull.position.y = 0.02;
      head.add(skull);
      for (const sx of [-1, 1]) {
        const ear = cone(0.045, 0.085, furDark, 5);
        ear.position.set(sx * 0.07, 0.11, 0);
        ear.rotation.z = -sx * 0.25;
        head.add(ear);
      }
      const snout = rbox(0.08, 0.08, 0.12, fur, { r: 0.03 });
      snout.position.set(0, -0.03, 0.14);
      head.add(snout);
      const tailPart = rbox(0.08, 0.08, 0.35, tail, { r: 0.04 });
      tailPart.position.set(0, 0.1, -0.28);
      g.add(tailPart);
      for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
        const leg = cyl(0.025, 0.025, 0.2, furDark, 6);
        leg.position.set(sx * 0.08, 0.1, sz * 0.12);
        g.add(leg);
      }
      return g;
    },
    deer() {
      const g = new THREE.Group();
      const tan = '#c9a86a', darkTan = '#8b7355';
      const body = rbox(0.25, 0.22, 0.6, tan, { r: 0.08 });
      body.position.y = 0.18;
      g.add(body);
      const head = pivot(0, 0.35, 0.28);
      g.add(head);
      const skull = ball(0.1, tan, { ws: 12, hs: 10 });
      skull.scale.set(0.9, 1.0, 1.1);
      head.add(skull);
      for (const sx of [-1, 1]) {
        const antler = cyl(0.02, 0.012, 0.3, darkTan, 4);
        antler.position.set(sx * 0.055, 0.14, -0.03);
        antler.rotation.z = -sx * 0.4;
        head.add(antler);
      }
      for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
        const leg = cyl(0.02, 0.02, 0.28, darkTan, 6);
        leg.position.set(sx * 0.08, 0.14, sz * 0.14);
        g.add(leg);
      }
      const tail = cyl(0.015, 0.015, 0.1, darkTan, 4);
      tail.position.set(0, 0.15, -0.3);
      tail.rotation.z = 0.3;
      g.add(tail);
      return g;
    },
    goat() {
      const g = new THREE.Group();
      const white = '#f5f5dc', dark = '#8b8680';
      const body = rbox(0.22, 0.18, 0.45, white, { r: 0.07 });
      body.position.y = 0.14;
      g.add(body);
      const head = pivot(0, 0.28, 0.2);
      g.add(head);
      const skull = ball(0.09, white, { ws: 10, hs: 8 });
      skull.scale.set(0.95, 1.0, 1.05);
      head.add(skull);
      for (const sx of [-1, 1]) {
        const horn = cyl(0.015, 0.012, 0.18, dark, 4);
        horn.position.set(sx * 0.045, 0.12, 0.04);
        horn.rotation.z = -sx * 0.5;
        head.add(horn);
      }
      const beard = rbox(0.06, 0.08, 0.06, dark, { r: 0.02 });
      beard.position.set(0, -0.06, 0.05);
      head.add(beard);
      for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
        const leg = cyl(0.018, 0.018, 0.22, dark, 5);
        leg.position.set(sx * 0.07, 0.11, sz * 0.1);
        g.add(leg);
      }
      return g;
    },
    duck() {
      const g = new THREE.Group();
      const yellow = '#f4d03f', darkYellow = '#d4a500';
      const body = rbox(0.12, 0.1, 0.2, yellow, { r: 0.05 });
      body.position.y = 0.1;
      g.add(body);
      const head = pivot(0, 0.15, 0.1);
      g.add(head);
      const skull = ball(0.07, yellow, { ws: 10, hs: 8 });
      head.add(skull);
      const beak = cone(0.02, 0.08, darkYellow, 4);
      beak.rotation.z = Math.PI / 2;
      beak.position.set(0, 0, 0.12);
      head.add(beak);
      const eye = ball(0.015, '#000000', { ws: 6, hs: 6 });
      eye.position.set(0, 0.02, 0.055);
      head.add(eye);
      return g;
    },
    squirrel() {
      const g = new THREE.Group();
      const red = '#c86a4a', grayRed = '#8b5a3c';
      const body = rbox(0.14, 0.14, 0.26, red, { r: 0.06 });
      body.position.y = 0.1;
      g.add(body);
      const head = pivot(0, 0.2, 0.12);
      g.add(head);
      const skull = ball(0.08, red, { ws: 10, hs: 8 });
      head.add(skull);
      for (const sx of [-1, 1]) {
        const ear = cone(0.03, 0.06, grayRed, 4);
        ear.position.set(sx * 0.05, 0.08, -0.01);
        ear.rotation.z = -sx * 0.2;
        head.add(ear);
      }
      const tail = rbox(0.06, 0.08, 0.3, grayRed, { r: 0.03 });
      tail.position.set(0, 0.1, -0.18);
      tail.rotation.z = 0.5;
      g.add(tail);
      for (const [sx, sz] of [[-1, 0.5], [1, 0.5], [-1, -0.3], [1, -0.3]]) {
        const leg = cyl(0.015, 0.015, 0.12, grayRed, 5);
        leg.position.set(sx * 0.055, 0.06, sz * 0.08);
        g.add(leg);
      }
      return g;
    },
    owl() {
      const g = new THREE.Group();
      const brown = '#5a4a3a', tan = '#8b7355';
      const body = rbox(0.16, 0.26, 0.14, brown, { r: 0.06 });
      body.position.y = 0.15;
      g.add(body);
      const head = pivot(0, 0.25, 0);
      g.add(head);
      const skull = ball(0.12, brown, { ws: 12, hs: 10 });
      skull.scale.set(1.0, 1.1, 0.95);
      head.add(skull);
      for (const sx of [-1, 1]) {
        const ear = cone(0.035, 0.07, tan, 4);
        ear.position.set(sx * 0.07, 0.15, 0.02);
        ear.rotation.z = -sx * 0.3;
        head.add(ear);
        const eye = ball(0.025, '#ffd700', { ws: 8, hs: 8 });
        eye.position.set(sx * 0.055, 0.03, 0.08);
        head.add(eye);
      }
      for (const sz of [1, -1]) {
        const wing = rbox(0.08, 0.14, 0.1, tan, { r: 0.03 });
        wing.position.set(sz > 0 ? -0.09 : 0.09, 0.08, 0);
        g.add(wing);
      }
      return g;
    },
  };

  // Small roof cat: natural wildlife that lives on the village roofs (kept primitive — no cat prop in the GLB).
  const makeCat = () => {
    const g = new THREE.Group();
    const fur = '#96745c', dark = '#6b5442';
    const body = rbox(0.14, 0.12, 0.3, fur, { r: 0.05 });
    body.position.y = 0.1;
    g.add(body);
    const head = pivot(0, 0.17, 0.15);
    g.add(head);
    head.add(ball(0.075, fur, { ws: 10, hs: 8 }));
    for (const sx of [-1, 1]) {
      const ear = cone(0.026, 0.055, dark, 4);
      ear.position.set(sx * 0.045, 0.085, -0.005);
      ear.rotation.z = -sx * 0.22;
      head.add(ear);
    }
    const tail = cyl(0.012, 0.012, 0.26, dark, 4);
    tail.position.set(0, 0.15, -0.22);
    tail.rotation.x = -0.9;
    g.add(tail);
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const leg = cyl(0.018, 0.018, 0.1, dark, 5);
      leg.position.set(sx * 0.05, 0.05, sz * 0.1);
      g.add(leg);
    }
    return g;
  };

  // ------------------------------------------------------------------ #1 foxInTheCoop
  // A fox raids in from the left tree-line, the nearest pair raises the alarm, the first chaser fetches a
  // push broom out of a real house door and chases with a partner, then carries the broom back inside.
  R.scenario({
    id: 'foxInTheCoop', cat: 'animals', maxDur: 165, cooldown: 480, watch: 1.2, dormant: 0.1,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const start = H.offscreenPt('left');                 // x = -32 (outside the frame)
      const raid = { x: -7, z: 2.5 };
      const flee = { x: 12, z: 2.6 };
      const exit = H.offscreenPt('right');                 // x = 32 (outside the frame)
      const fox = H.prop(makeAnimal.fox(), { at: start, yaw: 1.4, origin: 'offscreen' });
      const villagers = H.actors(2, { near: { x: 0, z: 2 }, fuzz: 9, min: 2 });
      if (!villagers) { H.drop(fox, { returned: true }); return; }
      const [a, b] = villagers;
      const house = H.nearestHouse(a.root.position) || H.randomHouse();
      if (!house) { H.drop(fox, { returned: true }); return; }

      // Fox trots all the way in from off-screen to the coop run.
      yield H.drive(fox, [start, raid], { speed: 2.8 });
      H.face(a, fox); H.react(a, 'startle');
      yield H.wait(0.5);
      H.face(b, fox); H.react(b, 'notice');
      yield H.wait(1.1);

      // Feathers fly while the first chaser brings a real broom out of the nearest door.
      let raiding = true, nextPuff = H.t;
      H.each((dt) => {
        if (!raiding) return true;
        if (H.t >= nextPuff) {
          nextPuff = H.t + 1.1;
          H.puff(raid.x + H.rnd(-0.55, 0.55), geo.streetY + 0.22, raid.z + H.rnd(-0.4, 0.4), {
            color: '#efe2c8', size: 0.1, grow: 1.1, life: 0.85, vy: 0.55, opacity: 0.65,
          });
        }
        return false;
      });
      const broomCarry = yield H.fetchFromDoor(a, () => kit.tool.broom(), { house, hand: 'A' });
      raiding = false;

      // Chase: the fox bolts across the street and straight out the far side.
      H.face(a, fox);
      yield [
        H.drive(fox, [raid, flee, exit], { speed: 2.7 }),
        H.walkAll([[a, flee, { run: true }], [b, { x: 2.5, z: 3.6 }, { run: true }]]),
      ];
      for (const v of villagers) { H.pose(v, 'idle'); }
      H.drop(fox, { returned: true });
      if (b !== a) H.pose(b, 'shrug');
      yield H.wait(0.7);

      // Bring the broom back inside the door it came from.
      yield H.returnToOrigin(a, broomCarry);
      H.pose(a, 'idle');
    },
  });

  // ------------------------------------------------------------------ #2 deerCrossing
  // A deer walks calmly across the whole street: in from off-screen left, out off-screen right.
  R.scenario({
    id: 'deerCrossing', cat: 'animals', maxDur: 130, cooldown: 600, watch: 1.4, dormant: 0.08,
    weight: (c) => (c.precipI > 0.6 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const leftEdge = H.offscreenPt('left');              // x = -32
      const rightEdge = H.offscreenPt('right');            // x = 32
      const deer = H.prop(makeAnimal.deer(), { at: leftEdge, yaw: 0, origin: 'offscreen' });
      const watchers = H.actors(1 + Math.floor(Math.random() * 3), { near: H.geo.plazaPt, fuzz: 12 }) || [];
      for (const v of watchers) { H.pose(v, 'watch'); H.face(v, deer); }

      // Watchers keep the deer in view (head/body turn) instead of freezing on one spot.
      let watchingOn = true;
      H.each(() => {
        if (!watchingOn) return true;
        for (const v of watchers) H.look(v, deer);
        return false;
      });
      const beats = H.sub(function* () {
        yield H.wait(5.5);
        if (watchers[0]) { H.react(watchers[0], 'notice'); yield H.wait(1.8); H.pose(watchers[0], 'watch'); }
        yield H.wait(6);
        if (watchers[1]) { H.react(watchers[1], 'notice'); yield H.wait(1.8); H.pose(watchers[1], 'watch'); }
        yield H.wait(7);
        for (const v of watchers) H.pose(v, 'watch');
      });

      yield [
        H.drive(deer, [leftEdge, { x: 0, z: 3.4 }, rightEdge], { speed: 1.1 }),
        beats,
      ];
      watchingOn = false;
      for (const v of watchers) { H.pose(v, 'idle'); H.look(v, null); }
      H.drop(deer, { returned: true });
    },
  });

  // ------------------------------------------------------------------ #3 ducksAtThePond
  // Natural pond ducks; kids bring a picnic loaf out of a real door, feed crumbs from the shore, carry it back.
  R.scenario({
    id: 'ducksAtThePond', cat: 'animals', maxDur: 140, cooldown: 540, watch: 1.0, dormant: 0.1,
    weight: (c) => (c.snowy ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const pd = geo.pond;
      const pondPt = { x: pd.x, z: pd.z };
      const shore = H.geo.snap({ x: pd.x + pd.rx + 1.2, z: pd.z + 0.5 }, 3) || { x: pd.x + pd.rx + 1.0, z: pd.z + 0.5 };
      const duckCount = 3 + Math.floor(Math.random() * 3);
      const ducks = [];
      let bobbing = true;
      for (let i = 0; i < duckCount; i++) {
        const off = { x: (Math.random() - 0.5) * pd.rx * 1.2, z: (Math.random() - 0.5) * pd.rz * 1.1 };
        const duck = H.prop(makeAnimal.duck(), {
          at: { x: pondPt.x + off.x, z: pondPt.z + off.z },
          yaw: Math.random() * 6.28, origin: 'natural',
        });
        ducks.push(duck);
        const idx = i;
        H.each((dt) => {
          if (!bobbing) return true;
          duck.position.y = geo.streetY + 0.03 + Math.sin(H.t * 1.8 + idx * 0.7) * 0.035;
          duck.rotation.y += dt * 0.16 * (idx % 2 ? 1 : -1);
          return false;
        });
      }

      const kids = H.actors(1 + Math.floor(Math.random() * 2), { kid: true, near: pondPt, fuzz: 8 });
      const house = H.nearestHouse(shore) || H.randomHouse();
      const loaves = [];
      if (kids && house) {
        // Each kid fetches a real picnic loaf out through the nearest house door.
        loaves.push(...(yield kids.map((k) => H.fetchFromDoor(k, () => kit.tool.picnicLoaf(), { house, hand: 'A' }))));
        yield kids.map((k, i) => H.walk(k, { x: shore.x + i * 0.85, z: shore.z - i * 0.4 }, { tol: 0.55, travelPose: 'carry' }));

        // Crouch at the shore and toss real crumb puffs over the ducks.
        for (let round = 0; round < 3; round++) {
          for (const k of kids) { H.face(k, ducks[round % ducks.length]); H.pose(k, 'crouch'); }
          yield H.wait(0.55);
          for (const k of kids) H.pose(k, 'throw');
          yield H.wait(0.2);
          for (const d of ducks) {
            H.puff(d.position.x + H.rnd(-0.12, 0.12), d.position.y + 0.16, d.position.z + H.rnd(-0.12, 0.12), {
              color: '#e8cfa0', size: 0.055, grow: 0.7, life: 0.7, vy: -0.25, opacity: 0.75,
            });
          }
          yield H.wait(0.6);
        }
        for (const k of kids) { H.pose(k, 'idle'); H.face(k, pondPt); }
        yield H.wait(0.6);
        // Carry the remaining loaf back inside the same door.
        yield kids.map((k, i) => H.returnToOrigin(k, loaves[i]));
      } else {
        for (const k of kids || []) { H.pose(k, 'watch'); H.face(k, pondPt); }
        yield H.wait(4);
        for (const k of kids || []) H.pose(k, 'idle');
      }

      // Ducks dip and settle back onto the pond (natural wildlife, so they simply remain waterfowl).
      bobbing = false;
      for (const d of ducks) d.position.y = geo.streetY + 0.03;
      yield H.wait(0.5);
      for (const d of ducks) H.drop(d, { returned: true });
    },
  });

  // ------------------------------------------------------------------ #4 catOnTheRoof
  // A villager notices the roof cat, fetches the real Blender extension ladder from the house door, stages and
  // leans it, climbs smoothly, lowers the cat to the snow, then picks the ladder up and carries it back inside.
  R.scenario({
    id: 'catOnTheRoof', cat: 'animals', maxDur: 150, cooldown: 420, watch: 1.1, dormant: 0.1,
    weight: (c) => (c.night > 0.7 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const house = H.nearestHouse(H.geo.plazaPt, { visible: true });
      if (!house) return;
      const yaw = house.yaw || 0;
      const ox = Math.sin(yaw), oz = Math.cos(yaw);
      const tx = Math.cos(yaw), tz = -Math.sin(yaw);
      const roofBase = H.geo.snap({ x: house.door.x + tx * 0.9, z: house.door.z + tz * 0.9 }, 3) || { x: house.door.x, z: house.door.z };
      const roofTop = { x: roofBase.x - ox * 0.55, z: roofBase.z - oz * 0.55, y: geo.streetY + 2.2 };
      const cat = H.prop(makeCat(), { at: roofTop, yaw: yaw + Math.PI, origin: 'natural' });
      const standPt = H.geo.snap({ x: roofBase.x + ox * 0.5, z: roofBase.z + oz * 0.5 }, 3) || roofBase;

      const villager = H.actors(1, { near: house.door, fuzz: 6 });
      if (!villager) { H.drop(cat, { returned: true }); return; }
      const v = villager[0];

      // Spot the cat up on the eave.
      yield H.walk(v, standPt, { tol: 0.45 });
      H.face(v, cat); H.react(v, 'notice');
      yield H.wait(1.5);
      H.pose(v, 'idle');

      // Real Blender ladder out of the house door, then staged and leaned against the wall smoothly.
      H.pose(v, 'reach');
      const ladderCarry = yield H.fetchFromDoor(v, () => kit.tool.ladder(), { house, hand: 'both' });
      const ladder = yield H.stageProp(v, ladderCarry, roofBase, { stagedMesh: kit.ladder(2.5), yaw: yaw + Math.PI });
      const ladderPt = { x: ladder.position.x, z: ladder.position.z };
      yield H.each((dt, t) => {
        const u = Math.min(1, t / 0.5);
        ladder.rotation.x = -0.18 * u;
        return u >= 1;
      });

      // Smooth rung-by-rung climb (climbLadder + short eases — never a 2 m sky step).
      yield H.climbLadder(v, ladderPt, 0.62, { yaw: yaw + Math.PI, dur: 0.9 });
      yield H.ease(v, { x: ladderPt.x, y: geo.streetY + 1.28, z: ladderPt.z }, 0.85, { keepRide: true, maxSpeedY: 1.3, yaw: yaw + Math.PI });
      yield H.ease(v, { x: ladderPt.x, y: geo.streetY + 1.92, z: ladderPt.z }, 0.8, { keepRide: true, maxSpeedY: 1.3, yaw: yaw + Math.PI });
      H.face(v, cat); H.pose(v, 'reach');
      yield H.wait(0.35);

      // Lift the cat into both arms and carry it down smoothly.
      H.item(v, cat, 'both', { fromWorld: cat.position, dur: 0.35 });
      H.pose(v, 'carry');
      yield H.wait(0.3);
      yield H.ease(v, { x: ladderPt.x, y: geo.streetY + 1.28, z: ladderPt.z }, 0.85, { keepRide: true, maxSpeedY: 1.3 });
      yield H.ease(v, { x: ladderPt.x, y: geo.streetY + 0.62, z: ladderPt.z }, 0.8, { keepRide: true, maxSpeedY: 1.3 });
      yield H.descendLadder(v, standPt, { dur: 0.9 });

      // Set the cat down on the snow: lower it out of the arms, then it trots away to the porch.
      const catWorld = cat.getWorldPosition(new THREE.Vector3());
      H.pose(v, 'crouch');
      yield H.wait(0.3);
      H.item(v, null, 'both', { instant: true });
      H.root.add(cat);
      cat.position.copy(catWorld);
      const catDrop = new THREE.Vector3(standPt.x + ox * 0.42, geo.streetY + 0.02, standPt.z + oz * 0.42);
      yield H.each((dt, t) => {
        const u = Math.min(1, t / 0.5), e = u * u * (3 - 2 * u);
        cat.position.lerpVectors(catWorld, catDrop, e);
        return u >= 1;
      });
      const catDoor = new THREE.Vector3(house.door.x + ox * 0.15, geo.streetY + 0.02, house.door.z + oz * 0.15);
      const trotFrom = cat.position.clone();
      cat.rotation.y = Math.atan2(catDoor.x - trotFrom.x, catDoor.z - trotFrom.z);
      yield H.each((dt, t) => {
        const u = Math.min(1, t / 0.7);
        cat.position.lerpVectors(trotFrom, catDoor, u);
        return u >= 1;
      });
      H.drop(cat, { returned: true });
      H.pose(v, 'idle');

      // THEN pick the ladder back up and carry it inside the house door.
      ladder.rotation.x = 0;
      yield H.returnToOrigin(v, ladder, { kind: 'door', house });
      H.pose(v, 'idle');
    },
  });

  // ------------------------------------------------------------------ #5 goatEscapes
  // A goat bolts in from the right tree-line; the lead chaser grabs a braided lead rope from the supply stand,
  // gives chase with a partner, and carries the rope back to the stand once the goat is gone.
  R.scenario({
    id: 'goatEscapes', cat: 'animals', maxDur: 140, cooldown: 480, watch: 1.2, dormant: 0.1,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const start = { x: 30, z: 3 };                       // off-screen right
      const hold = { x: 8.5, z: 2.2 };
      const flee = { x: -9, z: 3 };
      const exit = { x: -32, z: 3 };                       // off-screen left
      const goat = H.prop(makeAnimal.goat(), { at: start, yaw: -Math.PI / 2, origin: 'offscreen' });
      const chasers = H.actors(2, { near: { x: 8, z: 3 }, fuzz: 10, min: 2 });
      if (!chasers) { H.drop(goat, { returned: true }); return; }
      const [lead, mate] = chasers;
      const stand = H.supplyStand({ x: 7, z: 3 });

      // The goat darts in and stalls at the edge of the plaza.
      yield H.drive(goat, [start, hold], { speed: 2.6 });
      H.face(lead, goat); H.react(lead, 'startle');
      yield H.wait(0.6);
      H.face(mate, goat); H.pose(mate, 'watch');
      yield H.wait(1.0);

      // Lead rope is a real jump rope fetched from the nearest supply stand.
      const ropeCarry = yield H.fetchFromStand(lead, () => kit.tool.jumpRope(), { stand, hand: 'A' });
      H.pose(lead, 'carry');

      yield [
        H.drive(goat, [hold, flee, exit], { speed: 2.7 }),
        H.walkAll([[lead, flee, { run: true }], [mate, { x: 1, z: 3.2 }, { run: true }]]),
      ];
      for (const v of chasers) { H.pose(v, 'idle'); H.face(v, exit); }
      H.drop(goat, { returned: true });
      H.pose(lead, 'shrug');
      yield H.wait(0.8);

      // Coil the rope back onto the stand.
      H.pose(lead, 'idle');
      yield H.returnToOrigin(lead, ropeCarry);
    },
  });

  // ------------------------------------------------------------------ #6 owlWatcher
  // Night-only: a natural owl watches from a high perch; a villager brings a brass lantern out of a door,
  // stands pointing up at it, and carries the lantern back inside once the owl glides off.
  R.scenario({
    id: 'owlWatcher', cat: 'animals', maxDur: 105, cooldown: 600, watch: 1.0, dormant: 0,
    weight: (c) => (c.night < 0.5 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const perch = { x: 12, z: 2, y: geo.streetY + 2.45 };
      const owl = H.prop(makeAnimal.owl(), { at: perch, yaw: -Math.PI / 2, origin: 'natural' });
      const watcher = H.actors(1, { near: H.geo.plazaPt, fuzz: 12 });
      if (!watcher) { H.drop(owl, { returned: true }); return; }
      const v = watcher[0];
      const house = H.nearestHouse(perch) || H.randomHouse();
      const spot = H.geo.snap({ x: perch.x - 6, z: perch.z + 1.7 }, 3) || { x: perch.x - 5, z: perch.z + 1.5 };

      if (house) {
        const lanternCarry = yield H.fetchFromDoor(v, () => kit.tool.lantern(), { house, hand: 'A' });
        yield H.walk(v, spot, { tol: 0.6, travelPose: 'carry' });
        H.face(v, owl); H.look(v, owl); H.pose(v, 'watch');
        yield H.wait(1.4);
        H.pose(v, 'reach'); H.face(v, owl);
        yield H.wait(2.6);
        H.pose(v, 'watch'); H.look(v, owl);
        yield H.wait(1.6);
        H.pose(v, 'idle');
        // Owl glides up off the perch into the night sky (natural origin — no manufactured prop).
        const from = owl.position.clone();
        yield H.each((dt, t) => {
          const u = Math.min(1, t / 1.8);
          owl.position.set(from.x + u * 2.4, from.y + u * 3.1, from.z - u * 0.6);
          return u >= 1;
        });
        H.drop(owl, { returned: true });
        yield H.returnToOrigin(v, lanternCarry);
        H.pose(v, 'idle');
      } else {
        // No door available: just watch the owl (no manufactured prop is created).
        yield H.walk(v, spot, { tol: 0.6 });
        H.face(v, owl); H.look(v, owl); H.pose(v, 'watch');
        yield H.wait(4.5);
        H.pose(v, 'idle');
        H.drop(owl, { returned: true });
      }
    },
  });

  // ------------------------------------------------------------------ #7 squirrelRaid
  // Villager buys a picnic loaf at the supply stand and sits down with it; a squirrel zips in from off-screen,
  // snatches crumbs as it passes, and exits off-screen right. Brief chase, then the loaf goes back to the stand.
  R.scenario({
    id: 'squirrelRaid', cat: 'animals', maxDur: 130, cooldown: 420, watch: 1.1, dormant: 0.1,
    weight: (c) => (c.snowy ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const stand = H.supplyStand({ x: 0, z: -2 });
      const villager = H.actors(1, { near: stand, fuzz: 8 });
      if (!villager) return;
      const v = villager[0];

      const loafCarry = yield H.fetchFromStand(v, () => kit.tool.picnicLoaf(), { stand, hand: 'A' });
      const sitPt = H.geo.snap({ x: stand.x + 1.9, z: stand.z + 1.5 }, 3) || { x: stand.x + 1.6, z: stand.z + 1.2 };
      yield H.walk(v, sitPt, { tol: 0.5, travelPose: 'carry' });
      H.face(v, { x: sitPt.x, z: sitPt.z - 1.2 });
      H.pose(v, 'sit');
      yield H.wait(1.4);
      H.puff(sitPt.x + H.rnd(-0.15, 0.15), geo.streetY + 0.45, sitPt.z + 0.3, {
        color: '#e8cfa0', size: 0.06, grow: 0.8, life: 0.7, vy: -0.2, opacity: 0.7,
      });

      // Squirrel enters from off-screen left and streaks past the seated villager to off-screen right.
      const squirrel = H.prop(makeAnimal.squirrel(), { at: { x: -30, z: 2 }, yaw: 0, origin: 'offscreen' });
      const dash = { x: sitPt.x - 0.85, z: sitPt.z + 0.15 };
      const startle = H.sub(function* () {
        yield H.wait(1.2);
        H.pose(v, 'idle'); H.face(v, squirrel); H.react(v, 'startle');
        yield H.wait(1.5);
        H.pose(v, 'idle');
        yield H.walk(v, { x: sitPt.x + 3.6, z: sitPt.z + 1.2 }, { run: true, tol: 0.8 });
        H.pose(v, 'shrug');
      });
      yield [
        H.drive(squirrel, [{ x: -30, z: 2 }, { x: -8, z: 2.2 }, dash, { x: 8, z: 2.6 }, { x: 30, z: 2.5 }], { speed: 2.8 }),
        startle,
      ];
      H.drop(squirrel, { returned: true });
      H.pose(v, 'idle');
      yield H.wait(0.6);

      // Give up the chase and take the loaf back to the stand.
      yield H.returnToOrigin(v, loafCarry);
    },
  });

  // ------------------------------------------------------------------ #8 snowDog
  // A real Blender dog trots in from off-screen, digs a snow hole; a kid brings a football out of a door, plays,
  // carries the ball back inside, while the dog trots cleanly off the far side of the frame.
  R.scenario({
    id: 'snowDog', cat: 'animals', maxDur: 160, cooldown: 540, watch: 1.3, dormant: 0.15,
    weight: (c) => (c.snowy ? 1 : 0) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const digSpot = H.streetPt({ z0: -20, z1: 0 });
      if (!digSpot) return;
      const entry = H.offscreenPt('left');                 // x = -32
      const exit = H.offscreenPt('right');                 // x = 32
      const dog = H.prop(kit.dog(), { at: entry, yaw: Math.PI / 2, origin: 'offscreen' });
      const kids = H.actors(1, { kid: true, near: digSpot, fuzz: 10 });
      const house = H.nearestHouse(digSpot) || H.randomHouse();
      const kid = kids ? kids[0] : null;

      // Dog trots in from off-screen while the kid fetches a real football out of the nearest door.
      const trotPath = [entry, { x: digSpot.x - 1.6, z: digSpot.z + 1.1 }, digSpot];
      let ballCarry = null;
      if (kid && house) {
        const res = yield [H.drive(dog, trotPath, { speed: 2.4 }), H.fetchFromDoor(kid, () => kit.ball(), { house, hand: 'A' })];
        ballCarry = res[1];
      } else {
        yield H.drive(dog, trotPath, { speed: 2.4 });
      }

      // Dog digs a proper snow hole with puffs timed to the scrape, then the kid plays with it.
      let digging = true, nextDig = H.t;
      H.each((dt) => {
        if (!digging) return true;
        if (H.t >= nextDig) {
          nextDig = H.t + 0.45;
          H.puff(digSpot.x + H.rnd(-0.28, 0.28), geo.streetY + 0.1, digSpot.z + H.rnd(-0.22, 0.22), {
            color: '#f4f8fc', size: 0.12, grow: 1.1, life: 0.7, vy: H.rnd(0.3, 0.8), opacity: 0.8,
          });
          dog.rotation.z = Math.sin(H.t * 11) * 0.16;
        }
        return false;
      });
      yield H.wait(2.6);
      H.kick(digSpot.x, digSpot.z, 6, '#f4f8fc');
      yield H.wait(kid ? 1.2 : 2.4);
      digging = false;
      dog.rotation.z = 0;

      if (kid && ballCarry) {
        yield H.walk(kid, { x: digSpot.x + 1.5, z: digSpot.z + 0.5 }, { tol: 0.6, travelPose: 'carry' });
        H.face(kid, dog); H.pose(kid, 'crouch');
        yield H.wait(0.6);
        H.pose(kid, 'throw'); H.face(kid, dog);
        H.puff(kid.x + Math.sin(kid.root.rotation.y) * 0.4, geo.streetY + 0.5, kid.z + Math.cos(kid.root.rotation.y) * 0.4, {
          color: '#e9e1cf', size: 0.07, grow: 0.7, life: 0.6, vy: -0.2, opacity: 0.6,
        });
        yield H.wait(0.5);
        H.pose(kid, 'idle');
        // The dog bounds after the ball and comes back to the dig spot.
        yield H.drive(dog, [digSpot, { x: digSpot.x + 1.8, z: digSpot.z - 1.2 }, { x: digSpot.x - 0.5, z: digSpot.z + 1.0 }], { speed: 2.1 });
        H.pose(kid, 'cheer');
        yield H.wait(1.0);
        H.pose(kid, 'idle');
      }

      // Kid carries the ball back inside the door while the dog trots cleanly off the far side of the frame.
      const outPath = [{ x: dog.position.x, z: dog.position.z }, exit];
      if (kid && ballCarry) {
        yield [H.returnToOrigin(kid, ballCarry), H.drive(dog, outPath, { speed: 2.3 })];
      } else {
        yield H.drive(dog, outPath, { speed: 2.3 });
      }
      H.drop(dog, { returned: true });
    },
  });
}
