// VISITORS & MYSTERIES - strangers passing through the village, bringing curiosity and small events.
import * as THREE from 'three';
import { rbox, cyl, ball, cone, rnd, pick, clamp } from '../shapes.js';

export default function register(R) {
  const { kit, geo } = R;

  // ---- Shared stranger figure builder ----
  // A simple low-poly humanoid from shapes: coat, hat, arms, legs. Animates with H.each for walk bob and arm swing.
  function makeStranger({ coat = '#4a5a8a', hat = '#3a4a7a', skin = '#e9b48c' } = {}) {
    const g = new THREE.Group();
    
    // Body (coat) - about 0.6 tall
    const body = rbox(0.3, 0.6, 0.2, coat, { r: 0.04 });
    body.position.y = 0.3;
    g.add(body);
    
    // Head - small ball
    const head = ball(0.15, skin, { ws: 10, hs: 8 });
    head.position.y = 0.75;
    g.add(head);
    
    // Hat - cone on top
    const hatPart = cone(0.12, 0.2, hat, 8);
    hatPart.position.y = 0.92;
    g.add(hatPart);
    
    // Arms - cylinders that swing
    const armL = cyl(0.04, 0.04, 0.3, coat, 6);
    armL.rotation.z = Math.PI / 2;
    armL.position.set(-0.2, 0.5, 0);
    armL.userData.isArmL = true;
    g.add(armL);
    
    const armR = cyl(0.04, 0.04, 0.3, coat, 6);
    armR.rotation.z = Math.PI / 2;
    armR.position.set(0.2, 0.5, 0);
    armR.userData.isArmR = true;
    g.add(armR);
    
    // Legs - simple boxes
    const legL = rbox(0.08, 0.35, 0.08, '#3a3a3a', { r: 0.02 });
    legL.position.set(-0.1, 0.17, 0);
    legL.userData.isLegL = true;
    g.add(legL);
    
    const legR = rbox(0.08, 0.35, 0.08, '#3a3a3a', { r: 0.02 });
    legR.position.set(0.1, 0.17, 0);
    legR.userData.isLegR = true;
    g.add(legR);
    
    g.scale.setScalar(1.4); // Roughly villager size ~1.5 tall
    return g;
  }

  // Helper: get entry/exit points on the visible street (called with H and geo as params)
  function streetEntry(H, geo) { return { x: (Math.random() < 0.5 ? -1 : 1) * 1.6, z: geo.street.z1 + 2 }; }                 // in from the bottom of the street
  function streetExit(H, geo) { return { x: (Math.random() < 0.5 ? -1 : 1) * 1.6, z: -44 }; }                                // and away up the far end

  // ---- SCENARIO 53: peddlerCart ----
  R.scenario({
    id: 'peddlerCart', cat: 'visitor', maxDur: 230, cooldown: 600, watch: 1.0, dormant: 0.3,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const peddler = H.prop(makeStranger({ coat: '#8a6440', hat: '#c19a68' }), { at: streetEntry(H, geo) });
      const cart = H.prop(kit.cart(), { at: { x: peddler.position.x, z: peddler.position.z + 0.5 } });
      
      const street = H.streetPt({ z0: -24, z1: 6 });
      const route = [streetEntry(H, geo), { x: street.x, z: street.z }, streetExit(H, geo)];
      
      // Drive peddler and cart together
      const drivePed = H.drive(peddler, route, { speed: 1.7, turn: 3 });
      const driveCart = H.drive(cart, route, { speed: 1.7, turn: 3 });
      
      yield [drivePed, driveCart];
      
      // Set up at street center
      peddler.position.copy(street);
      cart.position.set(street.x + 0.8, geo.streetY, street.z);
      H.pose(peddler, 'idle');
      
      // Nearby villagers gather and "buy"
      const buyers = H.actors(2, { near: street, within: 6, fuzz: 3 }) || [];
      for (const b of buyers) {
        yield H.walk(b, { x: street.x + (Math.random() - 0.5) * 2, z: street.z + 1 });
        H.pose(b, 'chat');
      }
      
      yield H.wait(8 + Math.random() * 6);
      
      // Peddler leaves
      for (const b of buyers) H.pose(b, 'idle');
      peddler.position.copy(street);
      const exitRoute = [street, streetExit(H, geo)];
      yield H.drive(peddler, exitRoute, { speed: 1.7 });
      yield H.drive(cart, exitRoute, { speed: 1.7 });
    },
  });

  // ---- SCENARIO 54: travelingMusician ----
  R.scenario({
    id: 'travelingMusician', cat: 'visitor', maxDur: 140, cooldown: 700, watch: 1.2, dormant: 0.25,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.6 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const musician = H.prop(makeStranger({ coat: '#d9a070', hat: '#b8860b' }), { at: streetEntry(H, geo) });
      const street = H.streetPt({ z0: -20, z1: 0 });
      
      // Walk musician to center
      yield H.drive(musician, [streetEntry(H, geo), street], { speed: 1.7 });
      H.pose(musician, 'point'); // Gesture like playing
      
      // Crowd gathers
      const crowd = H.actors(3, { near: street, within: 8, fuzz: 4, min: 1 }) || [];
      const positions = crowd.map((_, i) => ({
        x: street.x + Math.cos((i / Math.max(1, crowd.length)) * Math.PI * 2) * 2.5,
        z: street.z + Math.sin((i / Math.max(1, crowd.length)) * Math.PI * 2) * 2.5,
      }));
      yield H.walkAll(crowd.map((c, i) => [c, positions[i]]));
      for (const c of crowd) H.pose(c, 'listen');
      
      // Music time
      H.notice(street, { radius: 15, prob: 0.8 });
      yield H.wait(10 + Math.random() * 8);
      
      // Crowd reacts
      for (const c of crowd) { H.pose(c, 'cheer'); yield H.wait(0.3); }
      yield H.wait(2);
      
      // Musician leaves
      for (const c of crowd) H.pose(c, 'idle');
      yield H.drive(musician, [street, streetExit(H, geo)], { speed: 1.7 });
    },
  });

  // ---- SCENARIO 55: mysteryParcel ----
  R.scenario({
    id: 'mysteryParcel', cat: 'visitor', maxDur: 120, cooldown: 500, watch: 1.1, dormant: 0.4,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -24, z1: 6 });
      const parcel = H.prop(kit.crate({ color: '#a89060' }), { at: street });
      
      // Villagers discover it
      const discoverers = H.actors(3, { near: street, fuzz: 10, min: 2 });
      if (!discoverers) return;
      
      const positions = discoverers.map((_, i) => ({
        x: street.x + (i - 1) * 1.2,
        z: street.z + 1,
      }));
      yield H.walkAll(discoverers.map((c, i) => [c, positions[i]]));
      
      // Gather and examine
      for (const c of discoverers) { H.face(c, parcel.position); H.pose(c, 'crouch'); }
      H.notice(street, { radius: 12, prob: 0.7 });
      yield H.wait(6 + Math.random() * 4);
      
      // One opens it
      const opener = discoverers[0];
      H.pose(opener, 'lift');
      yield H.wait(1);
      H.pose(opener, 'cheer');
      
      for (const c of discoverers) { H.pose(c, 'cheer'); yield H.wait(0.2); }
      yield H.wait(3);
      
      // Examine continues then leave
      for (const c of discoverers) H.pose(c, 'idle');
      yield H.walk(opener, { x: street.x + 3, z: street.z });
    },
  });

  // ---- SCENARIO 56: lostTraveler ----
  R.scenario({
    id: 'lostTraveler', cat: 'visitor', maxDur: 130, cooldown: 650, watch: 1.0, dormant: 0.35,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const traveler = H.prop(makeStranger({ coat: '#7a8a9a', hat: '#5a6a7a' }), { at: streetEntry(H, geo) });
      const street = H.streetPt({ z0: -24, z1: 6 });
      
      // Traveler walks in, confused
      yield H.drive(traveler, [streetEntry(H, geo), street], { speed: 1.7 });
      H.pose(traveler, 'point'); // Looking at map
      
      // Local stops to help
      const local = H.actors(1, { near: street, within: 7 });
      if (!local) return;
      
      const ch = local[0];
      yield H.walk(ch, street);
      H.face(ch, traveler);
      H.pose(ch, 'chat');
      
      H.face(traveler, ch);
      H.pose(traveler, 'listen');
      yield H.wait(4 + Math.random() * 3);
      
      // Local points them somewhere
      H.pose(ch, 'point');
      H.pose(traveler, 'wave');
      yield H.wait(2);
      
      // They walk together briefly
      const targetHouse = H.nearestHouse(street, { visible: true });
      const goal = targetHouse ? targetHouse.door : streetExit(H, geo);
      H.pose(ch, 'idle');
      yield [H.drive(traveler, [{ x: traveler.position.x, z: traveler.position.z }, goal], { speed: 1.2, from: true }), H.walk(ch, { x: goal.x + 1.1, z: goal.z + 0.9 }, { tol: 0.8 })];
      H.pose(ch, 'wave'); yield H.wait(1.2);
      yield H.drive(traveler, [{ x: traveler.position.x, z: traveler.position.z }, streetExit(H, geo)], { speed: 1.7 });
    },
  });

  // ---- SCENARIO 57: theStatue ----
  R.scenario({
    id: 'theStatue', cat: 'visitor', maxDur: 160, cooldown: 800, watch: 1.3, dormant: 0.1,
    weight: (c) => (c.free >= 2 ? 1 : 0) * (c.snowy ? 1 : 0.4),
    *run(H, c) {
      const street = H.streetPt({ z0: -24, z1: 6 });
      
      // Build a "statue" - a tall figure with neutral pose
      const statue = makeStranger({ coat: '#d0d0d0', hat: '#b0b0b0', skin: '#d0d0d0' });
      statue.scale.setScalar(1.2);
      H.prop(statue, { at: street });
      
      // Apply a neutral standing pose
      H.pose(statue, 'idle');
      
      // Villagers discover it
      const observers = H.actors(3, { near: street, within: 7, fuzz: 2, min: 2 });
      if (!observers) return;
      
      const positions = observers.map((_, i) => ({
        x: street.x + Math.cos((i / observers.length) * Math.PI * 2) * 2,
        z: street.z + Math.sin((i / observers.length) * Math.PI * 2) * 2,
      }));
      yield H.walkAll(observers.map((c, i) => [c, positions[i]]));
      
      // Puzzle over it
      for (const c of observers) { H.face(c, statue.position); H.pose(c, 'chat'); }
      H.notice(street, { radius: 14, prob: 0.9 });
      yield H.wait(8 + Math.random() * 5);
      
      // One approaches closer
      const closer = observers[0];
      yield H.walk(closer, { x: street.x, z: street.z + 0.5 });
      H.pose(closer, 'point');
      yield H.wait(2);
      
      // Then they leave
      for (const c of observers) H.pose(c, 'idle');
      yield H.walk(observers[0], H.streetPt({ z0: -24, z1: 6 }));
    },
  });

  // ---- SCENARIO 58: fortuneTeller (W) ----
  R.scenario({
    id: 'fortuneTeller', cat: 'visitor', maxDur: 150, cooldown: 750, watch: 1.4, dormant: 0,
    weight: (c) => (c.watched ? 1 : 0) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -24, z1: 6 });
      
      // Stranger with colorful robes
      const teller = H.prop(makeStranger({ coat: '#8a3a6a', hat: '#6a1a4a' }), { at: street });
      teller.position.z -= 2;
      H.pose(teller, 'point');
      
      // Curious visitors
      const curious = H.actors(2, { near: street, within: 8, fuzz: 3, min: 1 }) || [];
      
      for (const c of curious) {
        yield H.walk(c, { x: street.x + (Math.random() - 0.5) * 1.5, z: street.z - 1 });
        H.pose(c, 'listen');
        yield H.wait(2 + Math.random() * 2);
      }
      
      H.notice(street, { radius: 12, prob: 0.6 });
      yield H.wait(10 + Math.random() * 6);
      
      // They leave mystified
      for (const c of curious) {
        H.pose(c, 'idle');
        yield H.walk(c, H.streetPt({ z0: -24, z1: 6 }));
      }
      
      // Teller vanishes
      yield H.drive(teller, [street, streetExit(H, geo)], { speed: 1.7 });
    },
  });

  // ---- SCENARIO 59: puppetShow ----
  R.scenario({
    id: 'puppetShow', cat: 'visitor', maxDur: 140, cooldown: 700, watch: 1.2, dormant: 0.25,
    weight: (c) => (c.free >= 2 ? 1 : 0) * (c.kids ? 1.5 : 0.8),
    *run(H, c) {
      const street = H.streetPt({ z0: -20, z1: 0 });
      
      // Showman arrives
      const showman = H.prop(makeStranger({ coat: '#a0602a', hat: '#805a2a' }), { at: streetEntry(H, geo) });
      yield H.drive(showman, [streetEntry(H, geo), street], { speed: 1.7 });
      H.pose(showman, 'point');
      
      // Build a simple stage prop (box)
      const stage = H.prop(kit.crate({ color: '#8a6440' }), { at: { x: street.x + 1, z: street.z - 0.5 } });
      stage.scale.set(0.8, 1.2, 0.5);
      
      // Kids gather (or curious kids + adults)
      const kids = H.actors(2, { kid: true, near: street, within: 7, fuzz: 3, min: 1 }) || H.actors(2, { near: street, within: 7 });
      if (!kids) return;
      
      const positions = kids.map((_, i) => ({
        x: street.x + (i - 0.5) * 1.5,
        z: street.z + 1.5,
      }));
      yield H.walkAll(kids.map((c, i) => [c, positions[i]]));
      
      // Kids sit and watch
      for (const k of kids) H.pose(k, 'sit');
      H.notice(street, { radius: 12, prob: 0.7 });
      yield H.wait(10 + Math.random() * 6);
      
      // Show ends
      for (const k of kids) { H.pose(k, 'cheer'); yield H.wait(0.2); }
      yield H.wait(2);
      
      // Kids leave
      for (const k of kids) {
        H.pose(k, 'idle');
        yield H.walk(k, H.streetPt({ z0: -24, z1: 6 }));
      }
      
      // Showman packs up and leaves
      yield H.drive(showman, [street, streetExit(H, geo)], { speed: 1.7 });
    },
  });

  // ---- SCENARIO 60: mailCoach ----
  R.scenario({
    id: 'mailCoach', cat: 'visitor', maxDur: 150, cooldown: 600, watch: 1.0, dormant: 0.3,
    weight: (c) => (c.night > 0.7 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -24, z1: 6 });
      
      // Coach arrives
      const coach = H.prop(kit.cart(), { at: streetEntry(H, geo) });
      yield H.drive(coach, [streetEntry(H, geo), street], { speed: 2.0 });
      
      coach.position.copy(street);
      
      // Mail sacks appear on the coach
      const sack1 = H.prop(kit.crate({ color: '#8a7050' }), { at: { x: street.x + 0.5, z: street.z } });
      const sack2 = H.prop(kit.barrel(), { at: { x: street.x - 0.5, z: street.z } });
      
      // Villagers collect mail
      const collectors = H.actors(2, { near: street, within: 6, fuzz: 2 }) || [];
      
      for (let i = 0; i < collectors.length; i++) {
        const c = collectors[i];
        const target = i === 0 ? { x: street.x + 0.5, z: street.z } : { x: street.x - 0.5, z: street.z };
        yield H.walk(c, target);
        H.pose(c, 'lift');
        yield H.wait(1 + Math.random());
        H.pose(c, 'carry');
        yield H.walk(c, H.nearestHouse(target) ? H.nearestHouse(target).door : H.streetPt({ z0: -24, z1: 6 }));
      }
      
      yield H.wait(4);
      
      // Coach leaves
      yield H.drive(coach, [street, streetExit(H, geo)], { speed: 2.0 });
    },
  });

  // ---- SCENARIO 61: bearAtTheEdge ----
  R.scenario({
    id: 'bearAtTheEdge', cat: 'visitor', maxDur: 140, cooldown: 800, watch: 1.0, dormant: 0.1,
    weight: (c) => (c.free >= 2 ? 1 : 0) * (c.snowy ? 1 : 0.5),
    *run(H, c) {
      // A large, distant bear-like figure at the edge of frame
      const bear = H.prop(makeStranger({ coat: '#3a2a1a', hat: '#1a1a1a', skin: '#4a3a2a' }), {
        at: { x: H.streetPt({ z0: -24, z1: 6 }).x - 10, z: geo.viewZ.far + 3 },
      });
      bear.scale.setScalar(1.8); // Larger, distant
      
      // Villagers nearby notice and react calmly
      const watchers = H.actors(2, { near: H.streetPt({ z0: -24, z1: 6 }), within: 10, fuzz: 3, min: 1 }) || [];
      
      for (const w of watchers) {
        H.face(w, bear.position);
        H.pose(w, 'notice');
        yield H.wait(0.5);
      }
      
      // They back away slowly
      for (const w of watchers) {
        yield H.walk(w, { x: w.x + (Math.random() - 0.5) * 3, z: w.z + 2 }, { speed: 0.8 });
      }
      
      // Bear wanders off slowly
      yield H.drive(bear, [
        { x: H.streetPt({ z0: -24, z1: 6 }).x - 10, z: geo.viewZ.far + 3 },
        { x: H.streetPt({ z0: -24, z1: 6 }).x + 5, z: geo.viewZ.far - 2 },
      ], { speed: 0.6 });
      
      for (const w of watchers) H.pose(w, 'idle');
    },
  });

  // ---- SCENARIO 62: strangeLights ----
  R.scenario({
    id: 'strangeLights', cat: 'visitor', maxDur: 120, cooldown: 650, watch: 1.3, dormant: 0,
    weight: (c) => (c.watched && c.night > 0.6 ? 1 : 0) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -24, z1: 6 });
      
      // Create floating lights (use lanterns from kit)
      const lights = [];
      for (let i = 0; i < 3; i++) {
        const light = H.prop(kit.lantern(), {
          at: { x: street.x + (i - 1) * 2, z: street.z - 5 },
        });
        lights.push(light);
      }
      
      // Villagers gather and point up
      const gazers = H.actors(2, { near: street, within: 8, fuzz: 3, min: 1 }) || [];
      
      for (const g of gazers) {
        yield H.walk(g, street);
        H.pose(g, 'point');
      }
      
      H.notice(street, { radius: 14, prob: 0.9, emote: 'point' });
      
      // Lights move slowly
      for (const light of lights) {
        yield H.drive(light, [
          { x: light.position.x, z: light.position.z },
          { x: light.position.x + rnd(-2, 2), z: light.position.z - 8 },
        ], { speed: 0.5 });
      }
      
      // Lights fade away
      yield H.wait(6 + Math.random() * 4);
      
      for (const g of gazers) H.pose(g, 'idle');
      for (const light of lights) H.drop(light);
    },
  });

  // ---- SCENARIO 63: tinkerAndKettle ----
  R.scenario({
    id: 'tinkerAndKettle', cat: 'visitor', maxDur: 160, cooldown: 700, watch: 1.1, dormant: 0.3,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -20, z1: -5 });
      
      // Tinker arrives with a tool
      const tinker = H.prop(makeStranger({ coat: '#7a6a4a', hat: '#6a5a3a' }), { at: streetEntry(H, geo) });
      yield H.drive(tinker, [streetEntry(H, geo), street], { speed: 1.7 });
      H.pose(tinker, 'point');
      
      // Set up a stall
      const stall = H.prop(kit.crate(), { at: { x: street.x + 1, z: street.z } });
      
      // A line forms - villagers wait
      const waiters = H.actors(2, { near: street, within: 7, fuzz: 3, min: 1 }) || [];
      
      const positions = waiters.map((_, i) => ({
        x: street.x - 1 - i * 1.2,
        z: street.z,
      }));
      yield H.walkAll(waiters.map((w, i) => [w, positions[i]]));
      
      // Tinker "sharpens" for each
      for (let i = 0; i < waiters.length; i++) {
        const w = waiters[i];
        H.pose(w, 'chat');
        yield H.wait(3 + Math.random() * 2);
        
        // Next one steps up
        if (i < waiters.length - 1) {
          yield H.walk(waiters[i + 1], positions[i]);
        }
      }
      
      // All leave
      for (const w of waiters) {
        H.pose(w, 'idle');
        yield H.walk(w, H.streetPt({ z0: -24, z1: 6 }));
      }
      
      // Tinker packs up and leaves
      yield H.drive(tinker, [street, streetExit(H, geo)], { speed: 1.7 });
    },
  });

  // ---- SCENARIO 64: wanderingPhotographer ----
  R.scenario({
    id: 'wanderingPhotographer', cat: 'visitor', maxDur: 230, cooldown: 750, watch: 1.2, dormant: 0.2,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -24, z1: 6 });
      
      // Photographer arrives with a camera prop
      const photographer = H.prop(makeStranger({ coat: '#8a7a6a', hat: '#6a5a4a' }), { at: streetEntry(H, geo) });
      const camera = H.prop(kit.crate({ color: '#3a3a3a' }), { at: streetEntry(H, geo) });
      camera.scale.set(0.6, 0.4, 0.5);
      
      yield H.drive(photographer, [streetEntry(H, geo), street], { speed: 1.7 });
      yield H.drive(camera, [streetEntry(H, geo), { x: street.x, z: street.z + 1 }], { speed: 1.7 });
      
      H.pose(photographer, 'point');
      
      // Gather a group for the photo
      const group = H.actors(2, { near: street, within: 7, fuzz: 3, min: 1 }) || [];
      
      const positions = group.map((_, i) => ({
        x: street.x + (i - 0.5) * 1.5,
        z: street.z + 1.2,
      }));
      yield H.walkAll(group.map((c, i) => [c, positions[i]]));
      
      // Line them up
      for (const c of group) H.pose(c, 'wave');
      
      yield H.wait(2);
      
      // Flash effect (a puff)
      H.puff(street.x, 0.8, street.z, { color: '#ffffff', size: 0.6, grow: 1.2, life: 0.3, opacity: 0.8 });
      H.kick(street.x, street.z, 2);
      
      yield H.wait(1);
      
      // Group reacts with cheer
      for (const c of group) H.pose(c, 'cheer');
      yield H.wait(2);
      
      // Everyone disperses
      for (const c of group) {
        H.pose(c, 'idle');
        yield H.walk(c, H.streetPt({ z0: -24, z1: 6 }));
      }
      
      // Photographer leaves
      yield H.drive(photographer, [street, streetExit(H, geo)], { speed: 1.7 });
      yield H.drive(camera, [{ x: street.x, z: street.z + 1 }, streetExit(H, geo)], { speed: 1.7 });
    },
  });
}
