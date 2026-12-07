// ACCIDENTS & RESCUE - emergency scenarios: slips, falls, fires, lost children, medical visits, etc.
import * as THREE from 'three';

export default function register(R) {
  const { kit, geo } = R;

  // ---- #13: slipOnIce - someone falls, passers help them up (minor, quick)
  R.scenario({
    id: 'slipOnIce', cat: 'emergency', maxDur: 60, cooldown: 300, watch: 1, dormant: 0.5,
    weight: (c) => (c.snowy && c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const pt = H.streetPt({ z0: -20, z1: 10 });
      const fallen = H.actors(1, { near: pt, fuzz: 8 }) || H.actors(1);
      if (!fallen) return;
      const witness = H.actors(1, { exclude: fallen, near: pt, fuzz: 12 });
      if (!witness) return;

      yield H.walk(fallen[0], pt);
      H.pose(fallen[0], 'idle');
      yield H.wait(0.3);

      // slips
      H.pose(fallen[0], 'dodgeL');
      H.kick(fallen[0].x, fallen[0].z, 2);
      yield H.wait(0.4);

      // falls to the ground
      H.pose(fallen[0], 'collapsed');
      yield H.wait(0.5);

      // witness notices, hurries over
      if (witness) {
        H.react(witness[0], 'startle');
        yield H.walk(witness[0], fallen[0]);
        H.face(witness[0], fallen[0]);
      }
      yield H.wait(1);

      // helps up
      if (witness) H.pose(witness[0], 'lift');
      yield H.wait(0.4);
      H.pose(fallen[0], 'standUp');
      yield H.wait(0.5);
      H.pose(fallen[0], 'idle');
      if (witness) H.pose(witness[0], 'idle');
      yield H.wait(0.5);
    },
  });

  // ---- #14: slipAmbulance - bad fall with crowd, doctor called, stretcher cart arrives, person carried away
  R.scenario({
    id: 'slipAmbulance', cat: 'emergency', maxDur: 150, cooldown: 600, watch: 1.4, dormant: 0,
    weight: (c) => (c.snowy && c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const pt = H.streetPt({ z0: -18, z1: 8 });
      const victim = H.actors(1, { near: pt, fuzz: 8 });
      if (!victim) return;

      const crowd = H.actors(1, { exclude: victim, near: pt, fuzz: 14, min: 1 });
      if (!crowd) return;

      const carriers = H.actors(2, { exclude: [...victim, ...crowd], near: pt, fuzz: 20, min: 2 });
      if (!carriers) return;

      // victim walks to location
      yield H.walk(victim[0], pt);
      H.pose(victim[0], 'idle');
      yield H.wait(0.3);

      // slips and falls hard
      H.pose(victim[0], 'jump');
      yield H.wait(0.3);
      H.pose(victim[0], 'collapse');
      yield H.wait(0.3);
      H.pose(victim[0], 'collapsed');
      yield H.wait(0.2);

      // crowd gathers
      yield H.walk(crowd[0], pt);
      H.react(crowd[0], 'startle');
      H.face(crowd[0], victim[0]);
      yield H.wait(0.5);

      // some gestures
      if (Math.random() < 0.6) {
        H.pose(crowd[0], 'wave');
        yield H.wait(0.3);
        H.pose(crowd[0], 'idle');
      }
      yield H.wait(0.5);

      // stretcher cart rolls in from off-screen front street gate right up beside the victim
      const cartStart = { x: 1.0, z: 25 };
      const besidePt = H.geo.snap({ x: pt.x + 0.85, z: pt.z }, 3) || pt;
      const cart = H.prop(kit.cart(), { at: cartStart, yaw: Math.PI });
      const stretcher = H.prop(kit.stretcher(false), { at: cartStart, yaw: Math.PI });
      stretcher.position.y = 0.52;

      yield H.drive(cart, [cartStart, { x: 0.6, z: Math.min(12, pt.z + 6) }, besidePt], { speed: 2.6, onStep: () => {
        stretcher.position.set(cart.position.x, cart.position.y + 0.52, cart.position.z);
        stretcher.rotation.y = cart.rotation.y;
      } });

      yield H.walkAll([
        [carriers[0], { x: besidePt.x + 0.7, z: besidePt.z + 0.5 }],
        [carriers[1], { x: besidePt.x - 0.7, z: besidePt.z - 0.5 }],
      ], { tol: 0.6 });
      H.face(carriers[0], victim[0]);
      H.face(carriers[1], victim[0]);
      yield H.wait(0.25);

      // smoothly lift victim onto stretcher
      H.pose(victim[0], 'lie');
      H.pose(carriers[0], 'lift');
      H.pose(carriers[1], 'lift');
      yield H.ease(victim[0], { x: cart.position.x, y: cart.position.y + 0.58, z: cart.position.z }, 0.55, { keepRide: true });
      H.pose(carriers[0], 'idle');
      H.pose(carriers[1], 'idle');

      // crowd watches
      H.pose(crowd[0], 'point');

      // carry victim smoothly ON the stretcher to the nearest house door
      const awayPt = H.nearestHouse(pt);
      const destPt = H.geo.snap({ x: awayPt.door.x + Math.sin(awayPt.yaw || 0) * 0.9, z: awayPt.door.z + Math.cos(awayPt.yaw || 0) * 0.9 }, 3) || awayPt.door;
      yield H.drive(cart, [cart.position.clone(), destPt], { speed: 1.5, onStep: () => {
        stretcher.position.set(cart.position.x, cart.position.y + 0.52, cart.position.z);
        stretcher.rotation.y = cart.rotation.y;
        victim[0].root.position.set(cart.position.x, cart.position.y + 0.58, cart.position.z);
        victim[0].root.rotation.y = cart.rotation.y;
      } });

      // smoothly lower victim onto the doorstep, walk them inside the house through the door, then back out recovered
      yield H.ease(victim[0], { x: awayPt.door.x, y: geo.streetY, z: awayPt.door.z }, 0.55);
      H.pose(victim[0], 'idle');
      H.pose(crowd[0], 'idle');
      for (const c of carriers) H.pose(c, 'idle');
      yield H.door(victim[0], awayPt).enter();
      yield H.wait(1.0);
      yield H.door(victim[0], awayPt).exit();
      // cart rolls off-screen
      yield H.drive(cart, [cart.position.clone(), { x: 1.0, z: 25 }], { speed: 3.0, onStep: () => {
        stretcher.position.set(cart.position.x, cart.position.y + 0.52, cart.position.z);
        stretcher.rotation.y = cart.rotation.y;
      } });
    },
  });

  // ---- #15: fainting - someone faints at the market, others comfort them
  R.scenario({
    id: 'fainting', cat: 'emergency', maxDur: 90, cooldown: 400, watch: 1, dormant: 0.4,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const pt = geo.plazaPt || { x: 0, z: 0 };
      const person = H.actors(1, { near: pt, fuzz: 6 }) || H.actors(1);
      if (!person) return;

      const helpers = H.actors(1, { exclude: person, near: pt, fuzz: 10, min: 1 });
      if (!helpers) return;

      yield H.walk(person[0], pt);
      H.pose(person[0], 'idle');
      yield H.wait(0.5);

      // dizziness
      H.pose(person[0], 'dodgeL');
      yield H.wait(0.3);

      // collapse
      H.pose(person[0], 'collapse');
      yield H.wait(0.5);
      H.pose(person[0], 'collapsed');

      // helper rushes over
      H.react(helpers[0], 'startle');
      yield H.walk(helpers[0], person[0]);
      H.face(helpers[0], person[0]);
      yield H.wait(0.3);

      // comforts them, gestures care
      H.pose(helpers[0], 'point');
      yield H.wait(2);

      // person stirs
      H.pose(person[0], 'standUp');
      yield H.wait(0.6);
      H.pose(person[0], 'idle');
      H.pose(helpers[0], 'idle');
      yield H.wait(0.5);
    },
  });

  // ---- #16: chimneyFire - smoke from a house, bucket chain from pond
  R.scenario({
    id: 'chimneyFire', cat: 'emergency', maxDur: 120, cooldown: 500, watch: 1, dormant: 0.3,
    weight: (c) => (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const house = H.randomHouse();
      const chain = H.actors(3, { near: { x: house.p.x, z: house.p.z }, fuzz: 20, min: 2 });
      if (!chain) return;

      // smoke puffs from chimney
      const chimneyX = house.p.x + 0.5;
      const chimneyZ = house.p.z - 1.2;
      H.puff(chimneyX, 2.5, chimneyZ, { color: '#8a8a8a', size: 0.3, grow: 1.5, life: 2, vy: 1.2, opacity: 0.5 });
      yield H.wait(1);

      // workers gather at the pond edge and form a bucket chain toward the house in parallel
      const pond = geo.pond || { x: 0, z: -30 };
      const pondEdge = H.geo.snap({ x: pond.x + (pond.rx || 0) + 1.0, z: pond.z }, 4) || pond;
      const bucket = H.prop(kit.tool.bucket(), { at: pondEdge });

      // form chain: 1st at pond edge, rest toward house door
      const positions = [pondEdge];
      for (let i = 1; i < chain.length; i++) {
        positions.push({
          x: pondEdge.x + (house.door.x - pondEdge.x) * (i / chain.length),
          z: pondEdge.z + (house.door.z - pondEdge.z) * (i / chain.length),
        });
      }

      yield H.walkAll(chain.map((ch, i) => [ch, positions[i]]), { tol: 0.6 });

      // bucket passing motion
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 0; i < chain.length; i++) {
          H.face(chain[i], chain[(i + 1) % chain.length]);
          H.pose(chain[i], 'reach');
          yield H.wait(0.2);
          H.pose(chain[i], 'idle');
        }
        H.puff(chimneyX, 2.5, chimneyZ, { color: '#8a8a8a', size: 0.3, grow: 1.5, life: 2, vy: 1.2, opacity: 0.4 });
      }

      // smoke clears, drop bucket
      H.drop(bucket);
      yield H.wait(1);
      for (const ch of chain) H.pose(ch, 'idle');
    },
  });

  // ---- #17: runawayCart - empty cart rolls down street, people dive aside, one catches it
  R.scenario({
    id: 'runawayCart', cat: 'emergency', maxDur: 100, cooldown: 400, watch: 1, dormant: 0.3,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -20, z1: 8 });
      const people = H.actors(2, { near: street, fuzz: 12, min: 2 });
      if (!people) return;

      const catcher = H.actors(1, { exclude: people, near: street, fuzz: 15 });
      if (!catcher) return;

      // set up cart off-screen
      const cartStart = { x: street.x - 8, z: street.z + 15 };
      const cart = H.prop(kit.cart(), { at: cartStart, yaw: 0 });

      // people standing in street
      for (const p of people) {
        yield H.walk(p, { x: street.x + (Math.random() - 0.5) * 4, z: street.z });
        H.pose(p, 'idle');
      }

      // cart rolls toward them (pushed by wind/gravity)
      const cartPath = [
        cartStart,
        { x: street.x, z: street.z + 10 },
        { x: street.x, z: street.z },
      ];
      yield H.drive(cart, cartPath, { speed: 3.5 });

      // people notice and dodge
      for (const p of people) {
        H.react(p, 'startle');
        if (Math.random() < 0.5) H.pose(p, 'dodgeL');
        else H.pose(p, 'dodgeR');
      }

      // catcher intercepts and grabs cart
      if (catcher) {
        yield H.walk(catcher[0], { x: street.x, z: street.z - 2 }, { run: true });
        H.pose(catcher[0], 'reach');
        yield H.wait(0.3);
        H.pose(catcher[0], 'idle');
        yield H.wait(0.5);
      }

      // people recover
      yield H.wait(1);
      for (const p of people) H.pose(p, 'idle');
      if (catcher) H.pose(catcher[0], 'idle');
    },
  });

  // ---- #18: lostChild - kid cries on street, adult comforts, parent runs up
  R.scenario({
    id: 'lostChild', cat: 'emergency', maxDur: 110, cooldown: 450, watch: 1.2, dormant: 0.4,
    weight: (c) => (c.free >= 2 && c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -15, z1: 10 });
      const child = H.actors(1, { kid: true, near: street, fuzz: 10 }) || H.actors(1, { near: street });
      if (!child) return;

      const adult = H.actors(1, { exclude: child, near: street, fuzz: 12 });
      if (!adult) return;

      const parent = H.actors(1, { exclude: [...child, adult], near: street, fuzz: 20 });
      if (!parent) return;

      // child alone on street, distressed
      yield H.walk(child[0], street);
      H.pose(child[0], 'idle');
      yield H.wait(0.5);
      H.pose(child[0], 'jump'); // distressed gesture
      yield H.wait(0.8);

      // adult hears and hurries over
      H.react(adult[0], 'startle');
      yield H.walk(adult[0], child[0]);
      H.face(adult[0], child[0]);
      H.pose(adult[0], 'point');
      yield H.wait(0.5);

      // parent comes running
      H.pose(parent[0], 'point');
      yield H.walk(parent[0], child[0], { run: true });
      H.react(parent[0], 'notice');
      yield H.wait(0.3);

      // reunion, all calm down
      H.pose(child[0], 'idle');
      H.pose(adult[0], 'idle');
      H.pose(parent[0], 'idle');
      yield H.wait(1);

      // adult & parent exchange words
      H.face(adult[0], parent[0]);
      H.face(parent[0], adult[0]);
      H.pose(adult[0], 'point');
      H.pose(parent[0], 'point');
      yield H.wait(2);

      H.pose(adult[0], 'idle');
      H.pose(parent[0], 'idle');
      yield H.wait(0.5);
    },
  });

  // ---- #19: fallenFromLadder - painter on ladder falls, groans, carried away
  R.scenario({
    id: 'fallenFromLadder', cat: 'emergency', maxDur: 150, cooldown: 500, watch: 1.3, dormant: 0,
    weight: (c) => (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const house = H.randomHouse();
      const painter = H.actors(1, { near: { x: house.p.x, z: house.p.z }, fuzz: 10 });
      if (!painter) return;

      const helpers = H.actors(2, { exclude: painter, near: { x: house.p.x, z: house.p.z }, fuzz: 15, min: 2 });
      if (!helpers) return;

      // set up ladder outside the house along its front wall tangent (never inside the house footprint)
      const tx = Math.cos(house.yaw || 0), tz = -Math.sin(house.yaw || 0);
      const ladderPt = H.geo.snap({ x: house.door.x + tx * 1.1, z: house.door.z + tz * 1.1 }, 3) || house.door;
      const ladder = H.prop(kit.ladder(), { at: ladderPt, yaw: house.yaw || 0 });

      // painter climbs and works
      yield H.walk(painter[0], ladderPt, { tol: 0.5 });
      H.pose(painter[0], 'crouch');
      yield H.wait(1.5);
      H.pose(painter[0], 'point');
      yield H.wait(0.5);

      // falls
      H.pose(painter[0], 'jump');
      yield H.wait(0.3);
      H.pose(painter[0], 'collapse');
      yield H.wait(0.3);
      H.pose(painter[0], 'collapsed');
      H.pose(painter[0], 'hurt'); // groans
      yield H.wait(0.5);

      // helpers rush over together
      for (const h of helpers) H.react(h, 'startle');
      yield H.walkAll(helpers.map((h, i) => [h, { x: painter[0].x + (i ? 0.9 : -0.9), z: painter[0].z + 0.5 }]), { tol: 0.6 });
      const nearHelpers = helpers.filter((h) => H.dist(h.root.position, painter[0].root.position) <= 2.6);
      if (!nearHelpers.length) {
        // Nobody reached the painter in time: recover gently on the spot without teleporting
        H.pose(painter[0], 'standUp');
        yield H.wait(0.6);
        H.pose(painter[0], 'idle');
        return;
      }
      for (const h of nearHelpers) H.face(h, painter[0]);
      yield H.wait(0.5);

      // smoothly lift painter between arrived helpers and carry them continuously with clamped per-tick speed (never teleporting)
      for (const h of nearHelpers) H.pose(h, 'lift');
      H.pose(painter[0], 'lie');
      const liftX = nearHelpers.reduce((s, h) => s + h.x, 0) / nearHelpers.length;
      const liftZ = nearHelpers.reduce((s, h) => s + h.z, 0) / nearHelpers.length;
      yield H.ease(painter[0], { x: liftX, y: 0.35, z: liftZ }, 0.5, { keepRide: true, maxSpeed: 2.2 });

      // carry to nearest house (doctor's) while painter rides continuously with bounded speed
      const doctorHouse = H.nearestHouse({ x: house.p.x + 10, z: house.p.z }) || house;
      let carrying = true;
      H.each((dt) => {
        if (!carrying) return true;
        let mx, mz;
        if (nearHelpers.length >= 2 && H.dist(nearHelpers[0].root.position, nearHelpers[1].root.position) <= 3.2) {
          mx = (nearHelpers[0].x + nearHelpers[1].x) * 0.5;
          mz = (nearHelpers[0].z + nearHelpers[1].z) * 0.5;
        } else {
          // If helpers split around an obstacle, track the closer arrived helper so painter is never flung across a wall
          const lead = nearHelpers.reduce((best, h) => (H.dist(h.root.position, painter[0].root.position) < H.dist(best.root.position, painter[0].root.position) ? h : best), nearHelpers[0]);
          mx = lead.x; mz = lead.z;
        }
        const dx = mx - painter[0].root.position.x, dz = mz - painter[0].root.position.z;
        const d = Math.hypot(dx, dz);
        const maxStep = 2.4 * dt;
        if (d > 1e-4) {
          const step = Math.min(d, maxStep);
          painter[0].root.position.x += (dx / d) * step;
          painter[0].root.position.z += (dz / d) * step;
        }
        const dy = 0.35 - painter[0].root.position.y;
        painter[0].root.position.y += Math.sign(dy) * Math.min(Math.abs(dy), 1.5 * dt);
        return false;
      });
      yield H.walkAll(nearHelpers.map((h, i) => [h, { x: doctorHouse.door.x + (i ? -0.7 : 0.7), z: doctorHouse.door.z + 0.7 }]), { tol: 0.55 });
      carrying = false;

      // smoothly lower painter onto the doorstep (H.ease scales duration by distance if trailing), then rest indoors through the physical doorway
      const arrivedNearDoor = H.dist(painter[0].root.position, doctorHouse.door) <= 2.6;
      const lowerTo = arrivedNearDoor ? { x: doctorHouse.door.x, y: geo.streetY, z: doctorHouse.door.z } : { x: painter[0].x, y: geo.streetY, z: painter[0].z };
      yield H.ease(painter[0], lowerTo, 0.5, { maxSpeed: 2.2 });
      for (const h of helpers) H.pose(h, 'idle');
      H.pose(painter[0], 'idle');
      yield H.door(painter[0], doctorHouse).enter();
      yield H.wait(1.0);
      yield H.door(painter[0], doctorHouse).exit();
    },
  });

  // ---- #20: iceCrack - someone cracks through pond ice, pulled out with plank
  R.scenario({
    id: 'iceCrack', cat: 'emergency', maxDur: 110, cooldown: 500, watch: 1, dormant: 0.3,
    weight: (c) => (c.snowy && c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const pond = geo.pond || { x: 0, z: -30 };
      const person = H.actors(1, { near: pond, fuzz: 6 });
      if (!person) return;

      const rescuer = H.actors(1, { exclude: person, near: pond, fuzz: 15 });
      if (!rescuer) return;

      // person walks on ice
      yield H.walk(person[0], pond);
      H.pose(person[0], 'idle');
      yield H.wait(0.5);

      // ice cracks! person falls through
      H.kick(person[0].x, person[0].z, 3);
      H.puff(person[0].x, 0.5, person[0].z, { color: '#e8f4f8', size: 0.4, grow: 2, life: 1.5, vy: 2 });
      H.pose(person[0], 'collapse');
      yield H.wait(0.3);
      H.pose(person[0], 'hurt');
      yield H.wait(0.5);

      // rescuer reacts and grabs plank
      H.react(rescuer[0], 'startle');
      const plank = H.prop(kit.plank(1.8), { at: { x: rescuer[0].x, z: rescuer[0].z }, yaw: 0 });
      yield H.walk(rescuer[0], { x: pond.x, z: pond.z - 1 });
      H.pose(rescuer[0], 'point');
      yield H.wait(0.3);

      // extends plank to person
      plank.position.lerp(new THREE.Vector3(person[0].x + 0.3, 0.1, person[0].z), 1);
      H.pose(person[0], 'kneel'); // reaching
      yield H.wait(0.5);

      // pulls person out
      H.pose(rescuer[0], 'lift');
      H.pose(person[0], 'standUp');
      yield H.walk(person[0], { x: rescuer[0].x + 1, z: rescuer[0].z + 1 });
      yield H.wait(0.5);

      H.pose(rescuer[0], 'idle');
      H.pose(person[0], 'idle');
      yield H.wait(1);
    },
  });

  // ---- #21: dogSnatch - dog steals food/hat, chase ensues
  R.scenario({
    id: 'dogSnatch', cat: 'emergency', maxDur: 100, cooldown: 350, watch: 0.8, dormant: 0.5,
    weight: (c) => (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -20, z1: 8 });
      const person = H.actors(1, { near: street, fuzz: 10 });
      if (!person) return;

      // person holding something (food/snack)
      const food = H.prop(kit.crate(), { at: person[0], yaw: 0 });
      food.position.y = 0.2;
      yield H.walk(person[0], street);
      H.pose(person[0], 'idle');
      H.item(person[0], food, 'A');
      yield H.wait(0.5);

      // dog prop appears and snatches - simple prop movement
      const dogStart = { x: street.x - 6, z: street.z - 2 };
      let chaseDir = { x: street.x + 10, z: street.z + 5 };

      // person reacts
      H.react(person[0], 'startle');
      H.pose(person[0], 'point');
      yield H.wait(0.3);

      // chase sequence
      H.pose(person[0], 'run');
      const chasePath = [
        street,
        { x: street.x + 4, z: street.z + 3 },
        { x: street.x + 8, z: street.z - 1 },
        { x: street.x + 10, z: street.z - 5 },
      ];
      yield H.drive(H.prop(kit.crate(), { at: dogStart }), chasePath, { speed: 2 });
      yield H.walk(person[0], chasePath[chasePath.length - 1], { run: true });
      yield H.wait(0.5);

      // catches (or gives up and laughs)
      if (Math.random() < 0.6) {
        H.pose(person[0], 'point');
        yield H.wait(0.5);
        H.pose(person[0], 'cheer');
      } else {
        H.pose(person[0], 'dodgeL');
      }
      yield H.wait(0.5);
      H.pose(person[0], 'idle');
      H.drop(food);
    },
  });

  // ---- #22: frozenPump - crowd hacks at frozen pump, it bursts
  R.scenario({
    id: 'frozenPump', cat: 'emergency', maxDur: 130, cooldown: 500, watch: 1, dormant: 0.3,
    weight: (c) => (c.snowy && c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -15, z1: 8 });
      const workers = H.actors(2, { near: street, fuzz: 10, min: 2 });
      if (!workers) return;

      // pump is frozen, workers gather with tools
      const hammer = H.prop(kit.tool.hammer(), { at: street });
      H.pose(workers[0], 'idle');
      H.pose(workers[1], 'idle');

      yield H.walkAll(workers.map((w) => [w, street]));
      for (const w of workers) {
        H.face(w, street);
      }
      yield H.wait(0.5);

      // hack at pump
      for (let i = 0; i < 3; i++) {
        H.pose(workers[0], 'hammer');
        H.pose(workers[1], 'hammer');
        yield H.wait(0.5);
        H.pose(workers[0], 'idle');
        H.pose(workers[1], 'idle');
        yield H.wait(0.3);
      }

      // pump bursts!
      H.puff(street.x, 0.5, street.z, { color: '#e8f4f8', size: 0.6, grow: 2.5, life: 2, vy: 2 });
      H.kick(street.x, street.z, 4);
      for (const w of workers) {
        H.react(w, 'startle');
        yield H.wait(0.2);
      }
      yield H.wait(1);

      for (const w of workers) H.pose(w, 'idle');
    },
  });

  // ---- #23: lanternSpill - spilled oil flares, stamped out
  R.scenario({
    id: 'lanternSpill', cat: 'emergency', maxDur: 80, cooldown: 350, watch: 0.8, dormant: 0.4,
    weight: (c) => (c.night > 0.5 && c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -20, z1: 8 });
      const person = H.actors(1, { near: street, fuzz: 10 });
      if (!person) return;

      // person carries lantern
      const lantern = H.prop(kit.lantern(), { at: person[0] });
      H.item(person[0], lantern, 'A');
      yield H.walk(person[0], street);
      H.pose(person[0], 'idle');
      yield H.wait(0.3);

      // lantern falls and spills!
      H.pose(person[0], 'jump');
      H.puff(street.x, 0.3, street.z, { color: '#ffaa44', size: 0.4, grow: 2, life: 1.5, vy: 1.5, opacity: 0.7 });
      yield H.wait(0.5);

      // fire spreads a bit
      H.puff(street.x + 0.5, 0.3, street.z, { color: '#ffaa44', size: 0.3, grow: 2, life: 1.2, vy: 1.5, opacity: 0.6 });
      yield H.wait(0.3);

      // person reacts quickly - stamps it out
      H.pose(person[0], 'crouch');
      yield H.wait(0.2);
      H.pose(person[0], 'kick'); // stamping
      yield H.wait(0.3);
      H.kick(street.x, street.z, 2);
      H.drop(lantern);
      yield H.wait(0.5);

      // fire out
      H.pose(person[0], 'idle');
      yield H.wait(1);
    },
  });

  // ---- #24: doctorVisit - doctor walks with bag to house, knocks and tends at the doorstep
  R.scenario({
    id: 'doctorVisit', cat: 'emergency', maxDur: 120, cooldown: 400, watch: 0.7, dormant: 0.5,
    weight: (c) => (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const house = H.randomHouse();
      if (!house) return;
      const doctor = H.actors(1, { near: house.door, fuzz: 10 });
      if (!doctor) return;

      const docBag = H.prop(kit.tool.bucket(), { at: doctor[0] }); // doctor's bag
      const ox = Math.sin(house.yaw || 0), oz = Math.cos(house.yaw || 0);
      const startPt = H.geo.snap({ x: house.door.x + ox * 3.5, z: house.door.z + oz * 3.5 }, 4) || house.door;

      // doctor approaches house with bag along the street outside the door
      H.item(doctor[0], docBag, 'A');
      yield H.walk(doctor[0], startPt, { tol: 0.6, travelPose: 'carry' });
      yield H.wait(0.3);

      // walks to door, knocks, physically enters through the facade, tends patient inside, and walks back out
      yield H.walk(doctor[0], house.door, { tol: 0.45, travelPose: 'carry' });
      H.face(doctor[0], house.p || house.door);
      H.pose(doctor[0], 'point'); // knocking gesture
      yield H.wait(0.8);

      yield H.door(doctor[0], house).enter();
      yield H.wait(2.5 + Math.random() * 1.5);
      yield H.door(doctor[0], house).exit();

      // steps back out onto the street and finishes the call
      H.pose(doctor[0], 'idle');
      yield H.walk(doctor[0], startPt, { tol: 0.6 });
      H.drop(docBag);
      H.pose(doctor[0], 'idle');
    },
  });
}
