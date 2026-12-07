// ANIMALS - small wildlife happenings where villagers interact with animal props.
// Unlike the ambient wildlife (src/wildlife.js, the resident cat and birds),
// these are authored scenes with villagers reacting.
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
    dog() {
      const g = new THREE.Group();
      const tan = '#d9a583', darkTan = '#8b6f47';
      const body = rbox(0.26, 0.18, 0.5, tan, { r: 0.08 });
      body.position.y = 0.14;
      g.add(body);
      const head = pivot(0, 0.26, 0.26);
      g.add(head);
      const skull = ball(0.11, tan, { ws: 12, hs: 10 });
      skull.scale.set(1.0, 0.95, 1.1);
      head.add(skull);
      const snout = rbox(0.08, 0.07, 0.1, tan, { r: 0.03 });
      snout.position.set(0, -0.03, 0.12);
      head.add(snout);
      for (const sx of [-1, 1]) {
        const ear = rbox(0.04, 0.08, 0.05, darkTan, { r: 0.02 });
        ear.position.set(sx * 0.07, 0.08, 0.02);
        ear.rotation.z = -sx * 0.3;
        head.add(ear);
      }
      const tail = rbox(0.05, 0.05, 0.3, tan, { r: 0.025 });
      tail.position.set(0, 0.1, -0.3);
      g.add(tail);
      for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
        const leg = cyl(0.025, 0.025, 0.22, darkTan, 6);
        leg.position.set(sx * 0.09, 0.11, sz * 0.14);
        g.add(leg);
      }
      return g;
    },
  };



  // ---- #77 foxInTheCoop: a fox raids and villagers chase
  R.scenario({
    id: 'foxInTheCoop', cat: 'animals', maxDur: 120, cooldown: 480, watch: 1.2, dormant: 0.1,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const start = { x: -32, z: 2 };
      const chase1 = { x: -12, z: 2 };
      const chase2 = { x: 4, z: 3 };
      const exit = { x: 32, z: 2 };
      const fox = H.prop(makeAnimal.fox(), { at: start, yaw: 0.4 });
      const villagers = H.actors(2, { near: H.geo.plazaPt, fuzz: 10, min: 2 });
      if (!villagers) return;
      const [a, b] = villagers;
      H.face(a, fox); H.react(a, 'startle'); yield H.wait(0.3);
      H.face(b, fox); H.react(b, 'notice'); yield H.wait(0.5);
      yield H.drive(fox, [start, chase1, chase2, exit], { speed: 2.8 });
      yield H.walkAll([[a, chase1, { run: true }], [b, chase2, { run: true }]]);
      for (const v of villagers) { H.pose(v, 'idle'); }
      H.drop(fox);
    },
  });

  // ---- #78 deerCrossing: a deer walks slowly across, everyone stops and watches
  R.scenario({
    id: 'deerCrossing', cat: 'animals', maxDur: 100, cooldown: 600, watch: 1.4, dormant: 0.08,
    weight: (c) => (c.precipI > 0.6 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const leftEdge = { x: -32, z: 3 };
      const rightEdge = { x: 32, z: 3 };
      const deer = H.prop(makeAnimal.deer(), { at: leftEdge, yaw: 0 });
      const watchers = H.actors(H.rnd(1, 3), { near: H.geo.plazaPt, fuzz: 12 });
      if (!watchers) { H.drop(deer); return; }
      for (const v of watchers) { H.pose(v, 'idle'); H.face(v, { x: 0, z: 3 }); }
      yield H.drive(deer, [leftEdge, rightEdge], { speed: 1.0 });
      for (const v of watchers) { H.react(v, 'notice'); H.look(v, { x: 0, z: 3 }); }
      yield H.wait(2.0);
      for (const v of watchers) { H.pose(v, 'idle'); }
      H.drop(deer);
    },
  });

  // ---- #79 ducksAtThePond: ducks bob at the pond, kids gather and toss breadcrumbs
  R.scenario({
    id: 'ducksAtThePond', cat: 'animals', maxDur: 95, cooldown: 540, watch: 1.0, dormant: 0.1,
    weight: (c) => (c.snowy ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const pd = H.geo.pond, pondPt = { x: pd.x, z: pd.z }, shore = { x: pd.x + pd.rx + 1.2, z: pd.z + 0.5 };
      const duckCount = 3 + Math.floor(Math.random() * 3);
      const ducks = [];
      for (let i = 0; i < duckCount; i++) {
        const off = { x: (Math.random() - 0.5) * pd.rx * 1.2, z: (Math.random() - 0.5) * pd.rz * 1.1 };
        const duck = H.prop(makeAnimal.duck(), { at: { x: pondPt.x + off.x, z: pondPt.z + off.z }, yaw: Math.random() * 6.28 });
        ducks.push(duck);
        const baseY = pondPt.z * 0.001 + 0.05;
        const idx = i;
        H.each((dt) => {
          duck.position.y = baseY + Math.sin(H.t * 2 + idx * 0.5) * 0.08;
          return false;
        });
      }
      const kids = H.actors(1 + Math.floor(Math.random() * 2), { kid: true, near: pondPt, fuzz: 8 });
      if (kids) {
        for (const k of kids) {
          yield H.walk(k, shore);
          H.pose(k, 'crouch');
          yield H.wait(0.3 + Math.random() * 0.5);
          H.react(k, 'notice');
        }
        yield H.wait(2 + Math.random() * 1.5);
        for (const k of kids) H.pose(k, 'idle');
      }
      yield H.wait(1);
      for (const d of ducks) H.drop(d);
    },
  });

  // ---- #80 catOnTheRoof: a small cat prop is on a roof edge, a villager fetches a ladder and climbs up
  R.scenario({
    id: 'catOnTheRoof', cat: 'animals', maxDur: 110, cooldown: 420, watch: 1.1, dormant: 0.1,
    weight: (c) => (c.night > 0.7 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const house = H.nearestHouse(H.geo.plazaPt, { visible: true });
      if (!house) return;
      const ox = Math.sin(house.yaw || 0), oz = Math.cos(house.yaw || 0);
      const tx = Math.cos(house.yaw || 0), tz = -Math.sin(house.yaw || 0);
      const roofBase = H.geo.snap({ x: house.door.x + tx * 0.9, z: house.door.z + tz * 0.9 }, 3) || { x: house.door.x, z: house.door.z };
      const roofTop = { x: roofBase.x - ox * 0.55, z: roofBase.z - oz * 0.55, y: 2.3 };
      // Build a small cat from primitives
      const catSmall = new THREE.Group();
      const fur = '#96745c';
      const body = rbox(0.14, 0.12, 0.28, fur, { r: 0.05 });
      body.position.y = 0.08;
      catSmall.add(body);
      const head = pivot(0, 0.15, 0.14);
      catSmall.add(head);
      const skull = ball(0.07, fur, { ws: 10, hs: 8 });
      head.add(skull);
      const cat = H.prop(catSmall, { at: roofTop, yaw: 0 });
      const villager = H.actors(1, { near: house.door, fuzz: 6 });
      if (!villager) { H.drop(cat); return; }
      const v = villager[0];
      const standPt = H.geo.snap({ x: roofBase.x + ox * 0.45, z: roofBase.z + oz * 0.45 }, 3) || roofBase;
      yield H.walk(v, standPt, { tol: 0.4 });
      H.face(v, roofTop); H.pose(v, 'point'); yield H.wait(0.7);
      const ladder = H.prop(kit.ladder(2.5), { at: roofBase, y: geo.streetY, yaw: (house.yaw || 0) + Math.PI });
      // Smoothly lean ladder into place against the wall (no 2 m sky teleport)
      yield H.each((dt, t) => {
        const u = Math.min(1, t / 0.5);
        ladder.rotation.x = -0.18 * u;
        return u >= 1;
      });
      // Smoothly climb UP the ladder to reach the cat
      H.pose(v, 'reach');
      yield H.ease(v, { x: roofBase.x - ox * 0.25, y: geo.streetY + 1.55, z: roofBase.z - oz * 0.25 }, 1.2, { keepRide: true });
      yield H.wait(0.45);
      // Grasp the cat and smoothly climb back DOWN the ladder carrying it
      const catFrom = cat.position.clone();
      H.item(v, cat, 'both', { fromWorld: catFrom, dur: 0.35 });
      H.pose(v, 'carry');
      yield H.ease(v, { x: standPt.x, y: geo.streetY, z: standPt.z }, 1.2);
      // Set the cat down gently on the snow before stepping back
      H.pose(v, 'crouch');
      yield H.wait(0.35);
      H.item(v, null, 'both', { toWorld: { x: standPt.x + ox * 0.4, y: geo.streetY + 0.08, z: standPt.z + oz * 0.4 }, dur: 0.3 });
      H.drop(cat); H.drop(ladder);
      H.pose(v, 'idle');
      yield H.walk(v, house.door);
      H.pose(v, 'idle');
    },
  });

  // ---- #81 goatEscapes: a goat bolts and villagers chase with H.walk({run:true})
  R.scenario({
    id: 'goatEscapes', cat: 'animals', maxDur: 95, cooldown: 480, watch: 1.2, dormant: 0.1,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const start = { x: 6, z: 3 };
      const pt1 = { x: -6, z: 2 };
      const pt2 = { x: -16, z: 3 };
      const exit = { x: -32, z: 3 };
      const goat = H.prop(makeAnimal.goat(), { at: start, yaw: 1.5 });
      const chasers = H.actors(2, { near: start, fuzz: 10 });
      if (!chasers) { H.drop(goat); return; }
      H.react(chasers[0], 'startle'); yield H.wait(0.4);
      yield H.drive(goat, [start, pt1, pt2, exit], { speed: 2.5 });
      yield H.walkAll([[chasers[0], pt1, { run: true }], [chasers[1], pt2, { run: true }]]);
      for (const v of chasers) H.pose(v, 'idle');
      H.drop(goat);
    },
  });

  // ---- #82 owlWatcher: night-only. a villager points and watches an owl silhouette on a distant perch
  R.scenario({
    id: 'owlWatcher', cat: 'animals', maxDur: 60, cooldown: 600, watch: 1.0, dormant: 0,
    weight: (c) => (c.night < 0.5 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const perch = { x: 12, z: 2, y: 2.5 };
      const owl = H.prop(makeAnimal.owl(), { at: perch, yaw: 0 });
      const watcher = H.actors(1, { near: H.geo.plazaPt, fuzz: 12 });
      if (!watcher) { H.drop(owl); return; }
      const v = watcher[0];
      yield H.walk(v, { x: perch.x - 8, z: perch.z - 2 });
      H.face(v, perch);
      H.pose(v, 'point');
      yield H.wait(2 + Math.random() * 1);
      H.react(v, 'notice');
      yield H.wait(1.5);
      H.pose(v, 'idle');
      H.drop(owl);
    },
  });

  // ---- #83 squirrelRaid: a squirrel steals a villager's snack, they chase briefly then give up
  R.scenario({
    id: 'squirrelRaid', cat: 'animals', maxDur: 85, cooldown: 420, watch: 1.1, dormant: 0.1,
    weight: (c) => (c.snowy ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const start = { x: -5, z: 2 };
      const chase1 = { x: 2, z: 3 };
      const exit = { x: 26, z: 3 };
      const villager = H.actors(1, { near: start, fuzz: 8 });
      if (!villager) return;
      const v = villager[0];
      const squirrel = H.prop(makeAnimal.squirrel(), { at: start, yaw: 0 });
      H.pose(v, 'sit');
      yield H.wait(1.5);
      H.react(v, 'startle');
      yield H.wait(0.3);
      H.pose(v, 'standUp');
      yield H.wait(0.3);
      H.pose(v, 'idle');
      yield H.drive(squirrel, [start, chase1, exit], { speed: 2.2 });
      yield H.walk(v, chase1, { run: true, tol: 0.8 });
      yield H.wait(0.5);
      H.pose(v, 'idle');
      H.drop(squirrel);
    },
  });

  // ---- #84 snowDog: a dog digs and buries a toy; kids watch or join
  R.scenario({
    id: 'snowDog', cat: 'animals', maxDur: 100, cooldown: 540, watch: 1.3, dormant: 0.15,
    weight: (c) => (c.snowy ? 1 : 0) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const digSpot = H.streetPt({ z0: -20, z1: 0 });
      if (!digSpot) return;
      const dog = H.prop(makeAnimal.dog(), { at: digSpot, yaw: 0 });
      const kids = H.actors(1 + Math.floor(Math.random() * 2), { kid: true, near: digSpot, fuzz: 10 });
      if (kids) {
        for (const k of kids) yield H.walk(k, { x: digSpot.x + 1.5, z: digSpot.z });
      }
      H.each((dt) => {
        dog.rotation.z = Math.sin(H.t * 3) * 0.1;
        return false;
      });
      yield H.wait(2 + Math.random());
      H.kick(digSpot.x, digSpot.z, 5);
      const toy = kit.ball('#c8553d');
      H.prop(toy, { at: digSpot, y: geo.streetY + 0.1, keep: false });
      if (kids) {
        for (const k of kids) {
          H.react(k, 'notice');
          yield H.wait(0.3);
        }
        yield H.wait(1.5);
        for (const k of kids) H.pose(k, 'crouch');
        yield H.wait(1 + Math.random());
        for (const k of kids) H.pose(k, 'idle');
      }
      yield H.wait(0.5);
      H.drop(dog);
      H.drop(toy);
    },
  });
}
