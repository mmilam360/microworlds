// VISITORS & MYSTERIES - strangers passing through the village, bringing curiosity and small events.
//
// Physical conservation of objects (every scenario in this file):
//   * Every visiting stranger and every real Blender prop they bring enters from strictly off-screen
//     (streetEntry -> the front gate at z = 25, or the far tree-line) tagged origin: 'offscreen', so the
//     conservation ledger can prove nothing was manufactured in view.
//   * Anything they carry travels WITH them: parented straight into the stranger/cart group (strangers are
//     plain THREE.Groups with no rig bones, so H.item / H.pickupProp are villager-only), or driven in
//     lockstep beside them (cart, crystal table, puppet booth, mail coach, toolbox, camera tripod).
//   * Teardown always travels all the way back out past the gate (z >= 24) or the frame edge (|x| >= 26)
//     before H.drop(obj, { returned: true }). Anything handed to a villager is physically carried inside a
//     real house door with H.returnToOrigin(..., { kind: 'door', house }).
//   * Night-sky lights are natural phenomena: origin: 'natural'.
import * as THREE from 'three';
import { rbox, cyl, ball, cone } from '../shapes.js';

export default function register(R) {
  const { kit, geo } = R;
  const OFF_Z = 25;                                    // front gate: past the camera (viewZ.near = 13), beyond z >= 19
  const FAR_Z = (geo.viewZ && geo.viewZ.far) ?? -52;   // far tree-line plane

  // ---- Shared stranger figure builder ----
  // A simple low-poly humanoid from shapes: coat, hat, arms, legs. Plain THREE.Group (not a rigged villager),
  // so carried gear is parented into it and the whole figure is moved with H.drive.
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

  // ---- Off-screen travel gates ----
  // Entry and exit are the same physical gate past the camera at z = 25, comfortably beyond the conservation
  // line (isOffscreenPt: z >= 19), so visitors and their gear are provably out of frame at both ends.
  function streetEntry(H, g) { return { x: (Math.random() < 0.5 ? -1 : 1) * 1.4, z: OFF_Z }; }
  function streetExit(H, g) { return { x: (Math.random() < 0.5 ? -1 : 1) * 1.4, z: OFF_Z }; }

  // ---- Carried-gear helpers (strangers have no rig: H.item / H.pickupProp only work on villagers) ----
  // Parent a Blender prop into a stranger figure at hand/chest height, compensating the figure's 1.4x body
  // scale so the prop keeps its authored world size while it travels with them.
  function holdOn(H, host, prop, pos = {}, rot = {}, scaleMul = 1) {
    H.enrollCargo(host, prop);
    prop.userData._hostScale = prop.scale.clone();
    prop.position.set(pos.x ?? 0, pos.y ?? 0.46, pos.z ?? 0.2);
    prop.rotation.set(rot.x ?? 0, rot.y ?? 0, rot.z ?? 0);
    prop.scale.multiplyScalar((1 / (host.scale?.x || 1)) * scaleMul);
    host.add(prop);
    return prop;
  }

  // Set a carried prop down as a real staged ground prop (origin: 'staged'), restoring its native transform.
  function setDown(H, host, prop, at, yaw = 0) {
    host.remove(prop);
    prop.position.set(0, 0, 0);
    prop.rotation.set(0, yaw, 0);
    if (prop.userData._hostScale) prop.scale.copy(prop.userData._hostScale);
    return H.prop(prop, { at, yaw, origin: 'staged' });
  }

  // Yaw a plain Object3D toward a point (H.face only drives rigged villagers).
  function faceTo(obj, pt) {
    if (!obj || !pt) return;
    const x = pt.x ?? pt.position?.x, z = pt.z ?? pt.position?.z;
    if (Number.isFinite(x) && Number.isFinite(z)) obj.rotation.y = Math.atan2(x - obj.position.x, z - obj.position.z);
  }

  // Villager physically carries a hand-held prop inside the nearest real house door (stand fallback if the
  // town has no visible house free) - the parcel / mail-sack handoff at the end of mysteryParcel & mailCoach.
  function carryInside(H, ch, carried, nearPt) {
    const house = H.nearestHouse(nearPt || ch.root.position, { visible: true }) || H.randomHouse();
    const origin = house ? { kind: 'door', house } : { kind: 'stand', pt: H.supplyStand(nearPt || ch.root.position) };
    return H.returnToOrigin(ch, carried, origin);
  }

  // ---- SCENARIO 89: peddlerCart ----
  R.scenario({
    id: 'peddlerCart', cat: 'visitor', maxDur: 265, cooldown: 600, watch: 1.0, dormant: 0.3,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const street = H.streetPt({ z0: -20, z1: 6 });
      const buyers = H.actors(2, { near: street, within: 6, fuzz: 3 }) || [];

      // The cart arrives already loaded: the real Blender market basket and wrapped parcel ride in the bed
      // from the off-screen gate, so no merchandise is ever manufactured once the peddler is in view.
      const entry = streetEntry(H, geo);
      const cart = H.prop(kit.cart(), { at: entry, yaw: Math.PI, origin: 'offscreen' });
      const basket = kit.marketBasket();
      basket.position.set(0.16, 0.56, -0.52);
      basket.rotation.y = 0.35;
      basket.scale.setScalar(0.86);
      H.enrollCargo(cart, basket);
      cart.add(basket);
      const parcel = kit.wrappedParcel();
      parcel.position.set(-0.2, 0.58, 0.08);
      parcel.rotation.y = -0.35;
      parcel.scale.setScalar(0.8);
      H.enrollCargo(cart, parcel);
      cart.add(parcel);

      // The peddler walks in beside the shafts from the same off-screen gate.
      const peddler = H.prop(makeStranger({ coat: '#8a6440', hat: '#c19a68' }), {
        at: { x: entry.x - 0.8, z: entry.z + 0.5 }, yaw: Math.PI, origin: 'offscreen',
      });

      const spot = { x: street.x + 0.6, z: street.z - 1.6 };
      yield [
        H.drive(cart, [entry, spot], { speed: 2.0, turn: 3 }),
        H.drive(peddler, [{ x: entry.x - 0.8, z: entry.z + 0.5 }, { x: spot.x - 1.0, z: spot.z + 1.25 }], { speed: 2.0, turn: 4 }),
      ];
      faceTo(peddler, { x: spot.x - 2.4, z: spot.z + 2.6 });

      // Villagers browse the bed, pick over the basket and barter with the peddler.
      for (const b of buyers) {
        yield H.walk(b, { x: spot.x + (Math.random() - 0.5) * 1.6, z: spot.z + 1.5 });
        H.face(b, cart.position);
        H.pose(b, 'chat');
      }
      H.notice(spot, { radius: 10, prob: 0.7 });
      yield H.wait(7 + Math.random() * 5);

      for (let i = 0; i < buyers.length; i++) {
        H.pose(buyers[i], i === 0 ? 'lift' : 'cheer'); // haggling over a parcel from the bed
        yield H.wait(0.9);
      }
      H.puff(spot.x + 0.1, 0.78, spot.z + 0.9, { color: '#e8d9b0', size: 0.08, grow: 1.0, life: 0.5, opacity: 0.5 });
      yield H.wait(3.2);

      // Peddler and loaded cart drive all the way back off-screen (z = 25) before anything is dropped.
      for (const b of buyers) H.pose(b, 'idle');
      const exitPt = streetExit(H, geo);
      yield [
        H.drive(cart, [{ x: cart.position.x, z: cart.position.z }, exitPt], { speed: 2.1, turn: 3 }),
        H.drive(peddler, [{ x: peddler.position.x, z: peddler.position.z }, { x: exitPt.x - 0.8, z: OFF_Z + 0.5 }], { speed: 2.1 }),
      ];
      H.drop(peddler, { returned: true });
      H.drop(cart, { returned: true });
    },
  });

  // ---- SCENARIO 90: travelingMusician ----
  R.scenario({
    id: 'travelingMusician', cat: 'visitor', maxDur: 185, cooldown: 700, watch: 1.2, dormant: 0.25,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.6 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const street = H.streetPt({ z0: -20, z1: 0 });
      const crowd = H.actors(3, { near: street, within: 9, fuzz: 4, min: 1 }) || [];

      // Walks in from the off-screen gate ALREADY holding the real Blender lute: the instrument is parented
      // into the figure, so it enters, performs and leaves with them and is never spawned at the busking spot.
      const entry = streetEntry(H, geo);
      const musician = H.prop(makeStranger({ coat: '#d9a070', hat: '#b8860b' }), { at: entry, origin: 'offscreen' });
      holdOn(H, musician, kit.tool.lute(), { x: 0.26, y: 0.5, z: 0.24 }, { x: -0.5, y: 0.45, z: 0.35 });

      yield H.drive(musician, [entry, street], { speed: 1.8 });
      faceTo(musician, { x: street.x, z: street.z + 5 });

      // Crowd arcs around the busker.
      const positions = crowd.map((_, i) => ({
        x: street.x + Math.cos((i / Math.max(1, crowd.length)) * Math.PI * 2) * 2.6,
        z: street.z + Math.sin((i / Math.max(1, crowd.length)) * Math.PI * 2) * 2.6,
      }));
      yield H.walkAll(crowd.map((v, i) => [v, positions[i]]));
      for (const v of crowd) { H.face(v, musician.position); H.pose(v, 'listen'); }

      // Music time - warm little puffs off the strings as each phrase lands.
      H.notice(street, { radius: 15, prob: 0.85 });
      yield H.wait(4 + Math.random() * 3);
      for (let i = 0; i < 4; i++) {
        H.puff(musician.position.x + 0.25, 0.85, musician.position.z + 0.35, {
          color: '#f2d79a', size: 0.07, grow: 1.3, life: 0.55, vy: 0.45, opacity: 0.55,
        });
        yield H.wait(1.4 + Math.random() * 0.8);
      }
      yield H.wait(3 + Math.random() * 3);

      // Crowd reacts.
      for (const v of crowd) { H.pose(v, 'cheer'); yield H.wait(0.25); }
      yield H.wait(1.8);

      // Musician walks all the way to the gate at z = 25 still carrying the lute, then is released.
      for (const v of crowd) H.pose(v, 'idle');
      const exitPt = streetExit(H, geo);
      yield H.drive(musician, [{ x: musician.position.x, z: musician.position.z }, exitPt], { speed: 1.8 });
      H.drop(musician, { returned: true });
    },
  });

  // ---- SCENARIO 91: mysteryParcel ----
  R.scenario({
    id: 'mysteryParcel', cat: 'visitor', maxDur: 170, cooldown: 500, watch: 1.1, dormant: 0.4,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H) {
      const street = H.streetPt({ z0: -24, z1: 6 });
      const discoverers = H.actors(3, { near: street, fuzz: 10, min: 2 }) || [];

      // A hooded courier walks in from the gate carrying the real Blender parcel against their chest.
      const entry = streetEntry(H, geo);
      const courier = H.prop(makeStranger({ coat: '#3b4250', hat: '#232a34' }), { at: entry, origin: 'offscreen' });
      const parcel = holdOn(H, courier, kit.wrappedParcel(), { x: 0, y: 0.5, z: 0.26 }, { y: 0.18 });

      const stop = { x: street.x + 0.9, z: street.z + 1.3 };
      yield H.drive(courier, [entry, stop], { speed: 1.8 });
      faceTo(courier, { x: stop.x, z: stop.z + 3 });

      if (!discoverers.length) {
        // Nobody about: rather than stage a parcel the village can't deal with, the courier simply carries it
        // back out past the gate with them.
        yield H.wait(1.2);
        const exitPt = streetExit(H, geo);
        yield H.drive(courier, [{ x: courier.position.x, z: courier.position.z }, exitPt], { speed: 1.9 });
        H.drop(courier, { returned: true });
        return;
      }

      // Sets the parcel down physically on the cobbles (origin: 'staged'), then leaves the way they came.
      yield H.wait(0.9);
      const parcelPt = { x: street.x + 0.2, z: street.z + 0.6 };
      const staged = setDown(H, courier, parcel, parcelPt, 0.3);
      H.puff(parcelPt.x, 0.32, parcelPt.z, { color: '#cbbfa8', size: 0.1, grow: 1.2, life: 0.5, opacity: 0.5 });
      yield H.wait(0.5);

      const exitPt = streetExit(H, geo);
      yield H.drive(courier, [{ x: courier.position.x, z: courier.position.z }, exitPt], { speed: 1.9 });
      H.drop(courier, { returned: true });

      // Villagers discover the parcel and gather round.
      const positions = discoverers.map((_, i) => ({ x: parcelPt.x + (i - 1) * 1.15, z: parcelPt.z + 1.05 }));
      yield H.walkAll(discoverers.map((v, i) => [v, positions[i]]));
      for (const v of discoverers) { H.face(v, staged.position); H.pose(v, 'crouch'); }
      H.notice(parcelPt, { radius: 12, prob: 0.8 });
      yield H.wait(5 + Math.random() * 4);

      // One opens it: lift, then the whole knot of neighbours cheers.
      const opener = discoverers[0];
      H.pose(opener, 'lift');
      yield H.wait(0.9);
      H.pose(opener, 'cheer');
      for (const v of discoverers) { if (v !== opener) H.pose(v, 'cheer'); yield H.wait(0.25); }
      yield H.wait(2.4);

      // Opener physically picks the parcel up and carries it inside the nearest real house door.
      for (const v of discoverers) if (v !== opener) H.pose(v, 'idle');
      H.face(opener, staged.position);
      const carried = yield H.pickupProp(opener, staged, { hand: 'both' });
      yield carryInside(H, opener, carried, parcelPt);
      H.pose(opener, 'idle');
    },
  });

  // ---- SCENARIO 92: lostTraveler ----
  R.scenario({
    id: 'lostTraveler', cat: 'visitor', maxDur: 180, cooldown: 650, watch: 1.0, dormant: 0.35,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H) {
      const street = H.streetPt({ z0: -24, z1: 6 });
      const locals = H.actors(1, { near: street, within: 8 }) || [];

      // Traveler enters with the map and real travel trunk already attached to the figure.
      const entry = streetEntry(H, geo);
      const traveler = H.prop(makeStranger({ coat: '#7a8a9a', hat: '#5a6a7a' }), { at: entry, origin: 'offscreen' });
      holdOn(H, traveler, kit.tool.clipboard(), { x: 0.26, y: 0.54, z: 0.3 }, { x: -0.55, y: 0.15, z: 0.12 });
      holdOn(H, traveler, kit.travelTrunk(), { x: -0.32, y: 0.12, z: 0.02 }, { y: Math.PI / 2 }, 0.7);

      const spot = { x: street.x, z: street.z };
      yield H.drive(traveler, [entry, spot], { speed: 1.8 });
      faceTo(traveler, { x: spot.x, z: spot.z + 5 });

      const helper = locals[0] || null;
      if (helper) {
        // A local stops to help, points at the map and the road, then escorts them a little way.
        yield H.walk(helper, { x: spot.x + 1.25, z: spot.z + 1.0 });
        H.face(helper, traveler.position);
        H.pose(helper, 'chat');
        yield H.wait(1.0);
        H.pose(helper, 'point');
        yield H.wait(2.6 + Math.random() * 2.0);
        H.pose(helper, 'wave');
        yield H.wait(1.2);

        // Short escort toward the front gate, then the local waves them on.
        const escort = { x: spot.x + 1.6, z: Math.min(9, spot.z + 5) };
        yield [
          H.drive(traveler, [{ x: traveler.position.x, z: traveler.position.z }, escort], { speed: 1.2 }),
          H.walk(helper, { x: escort.x + 1.15, z: escort.z + 0.6 }, { tol: 0.8 }),
        ];
        H.pose(helper, 'wave');
        yield H.wait(1.0);
        H.pose(helper, 'idle');
      } else {
        // Nobody free: the traveler studies the map alone for a moment.
        yield H.wait(3.5);
      }

      // Traveler walks all the way off-screen to the gate at z = 25, still carrying map and pack.
      const exitPt = streetExit(H, geo);
      yield H.drive(traveler, [{ x: traveler.position.x, z: traveler.position.z }, exitPt], { speed: 1.8 });
      H.drop(traveler, { returned: true });
    },
  });

  // ---- SCENARIO 93: theStatue ----
  R.scenario({
    id: 'theStatue', cat: 'visitor', maxDur: 200, cooldown: 800, watch: 1.3, dormant: 0.1,
    weight: (c) => (c.free >= 2 ? 1 : 0) * (c.snowy ? 1 : 0.4),
    *run(H) {
      const street = H.streetPt({ z0: -24, z1: 6 });
      const observers = H.actors(3, { near: street, within: 8, fuzz: 2, min: 2 }) || [];

      // The living statue walks in from the gate like anyone else: a silver figure that only later goes still.
      const entry = streetEntry(H, geo);
      const statue = makeStranger({ coat: '#d6d8dc', hat: '#b9bcc2', skin: '#cfd2d6' });
      statue.scale.setScalar(1.25);
      H.prop(statue, { at: entry, origin: 'offscreen' });

      const spot = { x: street.x, z: street.z - 0.4 };
      yield H.drive(statue, [entry, spot], { speed: 1.5 });

      // Freezes stone-still while villagers gather, puzzle and point.
      H.puff(spot.x, 0.9, spot.z, { color: '#dfe4ea', size: 0.12, grow: 1.6, life: 0.8, vy: 0.3, opacity: 0.55 });
      const positions = observers.map((_, i) => ({
        x: spot.x + Math.cos((i / Math.max(1, observers.length)) * Math.PI * 2) * 2.2,
        z: spot.z + Math.sin((i / Math.max(1, observers.length)) * Math.PI * 2) * 2.2,
      }));
      yield H.walkAll(observers.map((v, i) => [v, positions[i]]));
      for (const v of observers) { H.face(v, statue.position); H.pose(v, 'chat'); }
      H.notice(spot, { radius: 14, prob: 0.9 });
      yield H.wait(7 + Math.random() * 4);

      // One comes closer, squints and points - still nothing. The statue holds the pose.
      const closer = observers[0] || null;
      if (closer) {
        yield H.walk(closer, { x: spot.x + 0.9, z: spot.z + 1.0 });
        H.face(closer, statue.position);
        H.pose(closer, 'point');
        yield H.wait(2.4);
        H.pose(closer, 'cheer');
      }
      yield H.wait(1.6);

      // Show over: the statue calmly walks back out past the gate at z = 25, then is released.
      for (const v of observers) H.pose(v, 'idle');
      const exitPt = streetExit(H, geo);
      yield H.drive(statue, [{ x: statue.position.x, z: statue.position.z }, exitPt], { speed: 1.6 });
      H.drop(statue, { returned: true });
    },
  });

  // ---- SCENARIO 94: fortuneTeller ----
  R.scenario({
    id: 'fortuneTeller', cat: 'visitor', maxDur: 195, cooldown: 750, watch: 1.4, dormant: 0,
    weight: (c) => (c.watched ? 1 : 0) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const street = H.streetPt({ z0: -24, z1: 6 });
      const curious = H.actors(2, { near: street, within: 9, fuzz: 3, min: 1 }) || [];

      // Teller walks in from the off-screen gate with the real Blender crystal table driven in lockstep beside
      // them: the table enters out of frame and is never conjured at the reading spot.
      const entry = streetEntry(H, geo);
      const teller = H.prop(makeStranger({ coat: '#8a3a6a', hat: '#6a1a4a' }), { at: entry, origin: 'offscreen' });
      const table = H.prop(kit.crystalTable(), { at: { x: entry.x + 0.95, z: entry.z + 0.3 }, origin: 'offscreen' });

      const spot = { x: street.x, z: street.z - 0.9 };
      yield [
        H.drive(teller, [entry, { x: spot.x + 0.15, z: spot.z + 1.05 }], { speed: 1.7 }),
        H.drive(table, [{ x: entry.x + 0.95, z: entry.z + 0.3 }, { x: spot.x + 1.15, z: spot.z - 0.35 }], { speed: 1.7 }),
      ];
      faceTo(teller, { x: spot.x + 0.2, z: spot.z + 4 });

      // Curious villagers come for a reading, palms out, one at a time.
      for (const v of curious) {
        yield H.walk(v, { x: spot.x + 0.85, z: spot.z + 1.85 });
        H.face(v, teller.position);
        H.pose(v, 'reach');
        yield H.wait(0.8);
        H.pose(v, 'listen');
        H.puff(spot.x + 1.05, 0.95, spot.z + 0.35, {
          color: '#c9a6e8', size: 0.08, grow: 1.5, life: 0.7, vy: 0.35, opacity: 0.5,
        });
        yield H.wait(2.4 + Math.random() * 2.2);
        H.pose(v, 'cheer');
        yield H.wait(0.8);
      }

      H.notice(spot, { radius: 12, prob: 0.65 });
      yield H.wait(6 + Math.random() * 5);

      for (const v of curious) H.pose(v, 'idle');

      // Teller and table drive all the way back off-screen to the gate (z = 25) before either is dropped.
      const exitPt = streetExit(H, geo);
      yield [
        H.drive(teller, [{ x: teller.position.x, z: teller.position.z }, { x: exitPt.x + 0.15, z: OFF_Z }], { speed: 1.8 }),
        H.drive(table, [{ x: table.position.x, z: table.position.z }, { x: exitPt.x + 1.15, z: OFF_Z + 0.3 }], { speed: 1.8 }),
      ];
      H.drop(teller, { returned: true });
      H.drop(table, { returned: true });
    },
  });

  // ---- SCENARIO 95: puppetShow ----
  R.scenario({
    id: 'puppetShow', cat: 'visitor', maxDur: 185, cooldown: 700, watch: 1.2, dormant: 0.25,
    weight: (c) => (c.free >= 2 ? 1 : 0) * (c.kids ? 1.5 : 0.8),
    *run(H) {
      const street = H.streetPt({ z0: -20, z1: 0 });
      const kids = H.actors(2, { kid: true, near: street, within: 8, fuzz: 3, min: 1 })
        || H.actors(2, { near: street, within: 8 })
        || [];

      // Showman AND the real Blender puppet booth both enter from the off-screen gate and drive together to
      // the pitch - nothing is built on the street once children are watching.
      const entry = streetEntry(H, geo);
      const showman = H.prop(makeStranger({ coat: '#a0602a', hat: '#805a2a' }), { at: entry, origin: 'offscreen' });
      const booth = H.prop(kit.puppetBooth(), { at: { x: entry.x + 0.85, z: entry.z + 0.2 }, origin: 'offscreen' });

      const spot = { x: street.x, z: street.z - 1.2 };
      yield [
        H.drive(showman, [entry, { x: spot.x, z: spot.z + 1.05 }], { speed: 1.7 }),
        H.drive(booth, [{ x: entry.x + 0.85, z: entry.z + 0.2 }, spot], { speed: 1.7 }),
      ];
      faceTo(showman, { x: spot.x, z: spot.z + 4 });

      // Kids gather in front of the booth and sit down.
      const positions = kids.map((_, i) => ({ x: spot.x + (i - 0.5) * 1.45, z: spot.z + 2.1 }));
      yield H.walkAll(kids.map((v, i) => [v, positions[i]]));
      for (const v of kids) { H.face(v, booth.position); H.pose(v, 'sit'); }

      // Show time: little puppet beats pop above the booth.
      H.notice(spot, { radius: 12, prob: 0.8 });
      yield H.wait(3 + Math.random() * 2);
      for (let i = 0; i < 5; i++) {
        H.puff(spot.x + (i % 2 ? 0.28 : -0.28), 1.55, spot.z + 0.1, {
          color: '#e8c46a', size: 0.09, grow: 1.4, life: 0.55, vy: 0.5, opacity: 0.6,
        });
        yield H.wait(1.6 + Math.random() * 0.9);
      }
      yield H.wait(2.5);

      // Big finish: the kids cheer, then drift off.
      for (const v of kids) { H.pose(v, 'cheer'); yield H.wait(0.25); }
      yield H.wait(1.8);
      for (const v of kids) {
        H.pose(v, 'idle');
        yield H.walk(v, H.streetPt({ z0: -24, z1: 6 }));
      }

      // Showman and booth drive all the way back off-screen (z = 25) before both are dropped.
      const exitPt = streetExit(H, geo);
      yield [
        H.drive(showman, [{ x: showman.position.x, z: showman.position.z }, { x: exitPt.x, z: OFF_Z }], { speed: 1.8 }),
        H.drive(booth, [{ x: booth.position.x, z: booth.position.z }, { x: exitPt.x + 0.85, z: OFF_Z + 0.2 }], { speed: 1.8 }),
      ];
      H.drop(showman, { returned: true });
      H.drop(booth, { returned: true });
    },
  });

  // ---- SCENARIO 96: mailCoach ----
  R.scenario({
    id: 'mailCoach', cat: 'visitor', maxDur: 195, cooldown: 600, watch: 1.0, dormant: 0.3,
    weight: (c) => (c.night > 0.7 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const street = H.streetPt({ z0: -24, z1: 6 });
      const collectors = H.actors(2, { near: street, within: 7, fuzz: 2 }) || [];

      // The coach rolls in from the off-screen gate ALREADY loaded: two real Blender mail sacks and a parcel
      // ride on the bed as children of the coach, so no mail is manufactured in the street.
      const entry = streetEntry(H, geo);
      const coach = H.prop(kit.cart(), { at: entry, yaw: Math.PI, origin: 'offscreen' });
      const sacks = [kit.tool.mailSack(), kit.tool.mailSack()];
      sacks[0].position.set(0.18, 0.56, -0.5);
      sacks[0].rotation.y = 0.4;
      sacks[1].position.set(-0.18, 0.56, -0.08);
      sacks[1].rotation.y = -0.3;
      for (const s of sacks) {
        H.enrollCargo(coach, s);
        coach.add(s);
      }
      const parcel = kit.wrappedParcel();
      parcel.position.set(0.02, 0.58, 0.38);
      parcel.rotation.y = 0.2;
      parcel.scale.setScalar(0.85);
      H.enrollCargo(coach, parcel);
      coach.add(parcel);

      const stop = { x: street.x + 0.4, z: street.z - 1.4 };
      yield H.drive(coach, [entry, stop], { speed: 2.0 });
      faceTo(coach, { x: stop.x, z: stop.z - 3 });

      // Villagers walk up to the coach and lift real mail sacks off the bed into their hands.
      const held = [];
      for (let i = 0; i < collectors.length; i++) {
        const v = collectors[i];
        yield H.walk(v, { x: stop.x + 1.05 + i * 0.55, z: stop.z + 1.15 });
        H.face(v, coach.position);
        H.pose(v, 'lift');
        yield H.wait(0.5);
        // Hand over the exact sack that rode in on the bed, from its current world position.
        const cargo = sacks[i];
        const fromWorld = cargo.getWorldPosition(new THREE.Vector3());
        cargo.position.set(0, 0, 0);
        cargo.rotation.set(0, 0, 0);
        const sack = H.item(v, cargo, 'A', { fromWorld, dur: 0.3, origin: 'carried' });
        H.pose(v, 'carry');
        held.push([v, sack]);
        yield H.wait(0.4);
      }
      yield H.wait(1.2);

      // Each collector carries their sack inside the nearest real house door, in parallel.
      if (held.length) yield held.map(([v, sack]) => carryInside(H, v, sack, stop));
      else yield H.wait(2.0);

      // Coach rolls all the way back off-screen to the gate (z = 25) before it is dropped.
      const exitPt = streetExit(H, geo);
      yield H.drive(coach, [{ x: coach.position.x, z: coach.position.z }, exitPt], { speed: 2.1 });
      H.drop(coach, { returned: true });
    },
  });

  // ---- SCENARIO 97: bearAtTheEdge ----
  R.scenario({
    id: 'bearAtTheEdge', cat: 'visitor', maxDur: 175, cooldown: 800, watch: 1.0, dormant: 0.1,
    weight: (c) => (c.free >= 2 ? 1 : 0) * (c.snowy ? 1 : 0.5),
    *run(H) {
      const street = H.streetPt({ z0: -20, z1: 4 });
      const watchers = H.actors(2, { near: street, within: 11, fuzz: 3, min: 1 }) || [];

      // A large, distant bear figure spawns beyond the left frame edge (|x| = 28) and ambles across the far
      // tree-line to beyond the right frame edge (x = 28), so it is off-screen at both ends.
      const start = { x: -28, z: FAR_Z + 3 };
      const bear = H.prop(makeStranger({ coat: '#3a2a1a', hat: '#1a1a1a', skin: '#4a3a2a' }), { at: start, origin: 'offscreen' });
      bear.scale.setScalar(1.9); // Larger, distant

      // Villagers nearby notice and react calmly.
      for (const v of watchers) {
        H.face(v, bear.position);
        H.pose(v, 'notice');
        yield H.wait(0.6);
      }
      for (const v of watchers) H.pose(v, 'point');
      yield H.wait(2.4);

      // They back away slowly while the bear ambles along the tree-line.
      for (const v of watchers) {
        H.pose(v, 'idle');
        yield H.walk(v, { x: v.x + (Math.random() - 0.5) * 3, z: v.z + 2 }, { speed: 0.8 });
      }

      // Bear wanders all the way off the right edge of the frame.
      yield H.drive(bear, [
        start,
        { x: -8, z: FAR_Z + 1.4 },
        { x: 28, z: FAR_Z - 2 },
      ], { speed: 0.65 });

      for (const v of watchers) H.pose(v, 'idle');
      H.drop(bear, { returned: true });
    },
  });

  // ---- SCENARIO 98: strangeLights ----
  R.scenario({
    id: 'strangeLights', cat: 'visitor', maxDur: 150, cooldown: 650, watch: 1.3, dormant: 0,
    weight: (c) => (c.watched && c.night > 0.6 ? 1 : 0) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const street = H.streetPt({ z0: -24, z1: 6 });
      const gazers = H.actors(2, { near: street, within: 9, fuzz: 3, min: 1 }) || [];

      // Mysterious night-sky lights: natural phenomena, so they carry origin: 'natural' - no craft, no gate.
      const lights = [];
      for (let i = 0; i < 3; i++) {
        const light = H.prop(ball(0.16, '#bce8d7', { material: new THREE.MeshBasicMaterial({ color: '#bce8d7', transparent: true, opacity: 0.7, toneMapped: false }), ws: 8, hs: 6 }), {
          at: { x: street.x + (i - 1) * 2.2, z: street.z - 4 },
          y: 5.8 + i * 0.55,
          origin: 'natural',
        });
        light.scale.setScalar(1.6);
        lights.push(light);
      }

      // Villagers gather and point up at the drifting lights.
      for (const v of gazers) {
        yield H.walk(v, { x: street.x + (Math.random() - 0.5) * 2.2, z: street.z + 1.4 });
        H.pose(v, 'point');
      }
      for (const v of gazers) H.face(v, lights[0].position);
      H.notice(street, { radius: 14, prob: 0.9, emote: 'point' });

      // Lights drift slowly overhead, then fade away.
      yield lights.map((light, i) => H.drive(light, [
        { x: light.position.x, z: light.position.z },
        { x: light.position.x + (i - 1) * 1.6, z: light.position.z - 7 - i * 1.5 },
      ], { speed: 0.5 }));

      yield H.wait(5 + Math.random() * 4);

      for (const v of gazers) H.pose(v, 'idle');
      for (const light of lights) H.drop(light, { returned: true });
    },
  });

  // ---- SCENARIO 99: tinkerAndKettle ----
  R.scenario({
    id: 'tinkerAndKettle', cat: 'visitor', maxDur: 205, cooldown: 700, watch: 1.1, dormant: 0.3,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H) {
      const street = H.streetPt({ z0: -20, z1: -4 });
      const waiters = H.actors(2, { near: street, within: 9, fuzz: 3, min: 1 }) || [];

      // Tinker and the real Blender toolbox enter together from the off-screen gate and set up in the street.
      const entry = streetEntry(H, geo);
      const tinker = H.prop(makeStranger({ coat: '#7a6a4a', hat: '#6a5a3a' }), { at: entry, origin: 'offscreen' });
      const toolbox = H.prop(kit.toolbox(), { at: { x: entry.x + 0.8, z: entry.z + 0.25 }, origin: 'offscreen' });
      // Use the actual hammer stocked by the engine, never a replacement made at the repair spot.
      const hammer = toolbox.children.find((child) => child.userData.propName === 'hammer');
      hammer.position.set(0.08, 0.24, 0);
      hammer.rotation.z = -0.4;
      hammer.visible = true;
      H.enrollCargo(toolbox, hammer);

      const spot = { x: street.x, z: street.z };
      yield [
        H.drive(tinker, [entry, { x: spot.x - 0.25, z: spot.z + 1.0 }], { speed: 1.8 }),
        H.drive(toolbox, [{ x: entry.x + 0.8, z: entry.z + 0.25 }, { x: spot.x + 0.75, z: spot.z + 0.85 }], { speed: 1.8 }),
      ];
      faceTo(tinker, { x: spot.x - 0.25, z: spot.z + 4 });

      // Meanwhile the waiting villagers fetch their real kettles from their nearest house doors in parallel.
      const kettles = waiters.length
        ? yield waiters.map((v) => H.fetchFromDoor(v, () => kit.tool.kettle(), { hand: 'A' }))
        : [];

      // Queue up beside the toolbox to have kettles mended.
      const queue = waiters.map((_, i) => ({ x: spot.x - 0.9 - i * 1.2, z: spot.z + 0.9 }));
      if (waiters.length) yield H.walkAll(waiters.map((v, i) => [v, queue[i]]), { travelPose: 'carry' });

      // Put each real kettle on the work spot and swing the same incoming hammer over it.
      for (let i = 0; i < waiters.length; i++) {
        const v = waiters[i];
        yield H.walk(v, { x: spot.x - 0.35, z: spot.z + 0.95 }, { travelPose: 'carry' });
        const kettle = yield H.stageProp(v, kettles[i], { x: spot.x + 0.12, z: spot.z + 0.85 });
        const target = new THREE.Box3().setFromObject(kettle).getCenter(new THREE.Vector3());
        faceTo(tinker, target);
        H.face(v, target);
        H.pose(v, 'listen');
        tinker.attach(hammer);
        const from = hammer.position.clone();
        const hand = tinker.worldToLocal(target.clone().add(new THREE.Vector3(0, 0.22, 0)));
        const arm = tinker.children.find((child) => child.userData.isArmR);
        const shoulder = new THREE.Vector3(0.2, 0.5, 0), armAxis = new THREE.Vector3(0, 1, 0);
        const reachHammer = () => {
          const reach = hammer.position.clone().sub(shoulder);
          arm.position.copy(shoulder).add(hammer.position).multiplyScalar(0.5);
          arm.scale.y = reach.length() / 0.3;
          arm.quaternion.setFromUnitVectors(armAxis, reach.normalize());
        };
        let liftT = 0;
        yield { tick(dt) {
          liftT += dt;
          const k = Math.min(1, liftT / 0.4);
          hammer.position.lerpVectors(from, hand, k * k * (3 - 2 * k));
          reachHammer();
          return k >= 1;
        } };
        for (let beat = 0; beat < 3; beat++) {
          let swingT = 0;
          yield { tick(dt) {
            swingT += dt;
            const k = Math.min(1, swingT / 0.65), swing = Math.sin(k * Math.PI);
            hammer.position.copy(hand);
            hammer.position.y += swing * 0.16;
            hammer.rotation.set(-0.8 + swing * 1.2, 0, -0.25);
            reachHammer();
            return k >= 1;
          } };
          H.puff(target.x, target.y, target.z, {
            color: '#ffd27a', size: 0.09, grow: 1.4, life: 0.4, vy: 0.55, opacity: 0.85,
          });
          yield H.wait(0.15);
        }
        arm.position.copy(shoulder);
        arm.scale.y = 1;
        arm.rotation.set(0, 0, Math.PI / 2);
        // Return the hammer to its incoming toolbox without changing mesh identity or size.
        toolbox.attach(hammer);
        const handFrom = hammer.position.clone();
        const packed = new THREE.Vector3(0.08, 0.24, 0);
        let packT = 0;
        yield { tick(dt) {
          packT += dt;
          const k = Math.min(1, packT / 0.4);
          hammer.position.lerpVectors(handFrom, packed, k * k * (3 - 2 * k));
          return k >= 1;
        } };
        hammer.rotation.set(0, 0, -0.4);
        kettles[i] = yield H.pickupProp(v, kettle, { hand: 'A' });
        H.pose(v, 'cheer');
        yield H.wait(0.7);
        if (i < waiters.length - 1) yield H.walk(v, queue[i + 1]);
      }
      yield H.wait(1.0);

      // Mended kettles are carried back inside their own house doors, in parallel.
      if (kettles.length) yield kettles.map((k) => H.returnToOrigin(k.ch, k));
      else yield H.wait(1.2);
      for (const v of waiters) H.pose(v, 'idle');

      // Tinker and toolbox leave together, all the way off-screen to the gate (z = 25).
      const exitPt = streetExit(H, geo);
      yield [
        H.drive(tinker, [{ x: tinker.position.x, z: tinker.position.z }, { x: exitPt.x - 0.25, z: OFF_Z }], { speed: 1.8 }),
        H.drive(toolbox, [{ x: toolbox.position.x, z: toolbox.position.z }, { x: exitPt.x + 0.8, z: OFF_Z + 0.25 }], { speed: 1.8 }),
      ];
      H.drop(tinker, { returned: true });
      H.drop(toolbox, { returned: true });
    },
  });

  // ---- SCENARIO 100: wanderingPhotographer ----
  R.scenario({
    id: 'wanderingPhotographer', cat: 'visitor', maxDur: 265, cooldown: 750, watch: 1.2, dormant: 0.2,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H) {
      const street = H.streetPt({ z0: -24, z1: 6 });
      const group = H.actors(2, { near: street, within: 8, fuzz: 3, min: 1 }) || [];

      // Photographer and the real Blender camera tripod enter together from the off-screen gate.
      const entry = streetEntry(H, geo);
      const photographer = H.prop(makeStranger({ coat: '#8a7a6a', hat: '#6a5a4a' }), { at: entry, origin: 'offscreen' });
      const tripod = H.prop(kit.cameraTripod(), { at: { x: entry.x + 0.9, z: entry.z + 0.3 }, origin: 'offscreen' });

      const stage = { x: street.x, z: street.z + 1.4 };
      yield [
        H.drive(photographer, [entry, { x: stage.x + 0.35, z: stage.z + 1.45 }], { speed: 1.8 }),
        H.drive(tripod, [{ x: entry.x + 0.9, z: entry.z + 0.3 }, { x: stage.x + 1.0, z: stage.z + 0.9 }], { speed: 1.8 }),
      ];
      faceTo(photographer, { x: stage.x, z: stage.z - 5 });
      faceTo(tripod, { x: stage.x, z: stage.z - 5 });

      // Villagers are lined up in front of the tripod.
      const positions = group.map((_, i) => ({ x: stage.x + (i - 0.5) * 1.35, z: stage.z - 0.4 }));
      yield H.walkAll(group.map((v, i) => [v, positions[i]]));
      for (const v of group) { H.face(v, tripod.position); H.pose(v, 'wave'); }
      H.notice(stage, { radius: 12, prob: 0.75 });
      yield H.wait(2.2);

      // Two exposures: flash puff, then the group cheers for the second one.
      for (let shot = 0; shot < 2; shot++) {
        H.puff(stage.x + 1.0, 1.15, stage.z + 0.9, {
          color: '#ffffff', size: 0.6, grow: 1.5, life: 0.3, opacity: 0.85,
        });
        H.kick(stage.x + 0.9, stage.z + 0.8, 2);
        yield H.wait(0.6);
        if (shot === 0) {
          for (const v of group) H.pose(v, 'cheer');
          yield H.wait(1.4);
          for (const v of group) H.pose(v, 'wave');
        }
        yield H.wait(1.2);
      }

      // Everyone disperses.
      for (const v of group) {
        H.pose(v, 'idle');
        yield H.walk(v, H.streetPt({ z0: -24, z1: 6 }));
      }

      // Photographer and tripod depart together, all the way off-screen to the gate (z = 25).
      const exitPt = streetExit(H, geo);
      yield [
        H.drive(photographer, [{ x: photographer.position.x, z: photographer.position.z }, { x: exitPt.x + 0.35, z: OFF_Z }], { speed: 2.0 }),
        H.drive(tripod, [{ x: tripod.position.x, z: tripod.position.z }, { x: exitPt.x + 1.0, z: OFF_Z + 0.3 }], { speed: 2.0 }),
      ];
      H.drop(photographer, { returned: true });
      H.drop(tripod, { returned: true });
    },
  });
}
