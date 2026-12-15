// VISITORS & MYSTERIES - strangers passing through the village, bringing curiosity and small events.
//
// Visitors are real people (src/guests.js): the same KayKit rig, walk cycle and Brain as the villagers, so they path round houses,
// benches and the fire and villagers steer round them. Each one comes in through a side gate at the edge of town (H.guest), carries
// their gear in their hands or pulls it behind them, stops in the open foreground, DOES something for long enough to read it, shows a
// result, waves, and walks out of the OTHER gate (H.leave). qa/guests.mjs holds every scenario here to that.
//
// Physical conservation of objects (every scenario in this file):
//   * Every real Blender prop a visitor brings enters strictly off-screen (tagged origin: 'offscreen') in their hands or on a cart
//     that trails them, so the conservation ledger can prove nothing was manufactured in view.
//   * Teardown always travels all the way back out past the frame edge (|x| >= 24) before H.drop(obj, { returned: true }).
//     Anything handed to a villager changes custody with H.handOver and is physically carried inside a real house door
//     (H.returnToOrigin / carryInside).
//   * Night-sky lights are natural phenomena: origin: 'natural'.
import * as THREE from 'three';
import { rbox, cyl, ball } from '../shapes.js';

export default function register(R) {
  const { kit, geo } = R;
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

  // ---- Visitors are real people now (src/guests.js): they walk in through a side gate with a real walk cycle, carry their gear in their
  // hands (or pull it behind them), stop somewhere that explains itself, DO something there for long enough to read it, show a result,
  // wave, and leave through the OTHER gate. Nothing here glides, snaps round, or retraces its steps.
  const DWELL = 3.0;                                     // seconds a visitor's main action stays on screen, standing still, at the very least
  /** Walk a guest to `spot` and settle there: stop, turn (smoothly) to `face`, take a breath. */
  function* arrive(H, g, spot, { face = null, speed = 1.15 } = {}) {
    const yaw = face ? Math.atan2(face.x - spot.x, face.z - spot.z) : undefined;
    yield H.walk(g, spot, { tol: 0.35, speed, timeout: 240, yaw, travelPose: g.item ? 'carry' : 'idle' });
    yield H.wait(0.7);
  }
  /** Look left, look right, look at the street: a stranger who does not know where they are. */
  function* lookAround(H, g, base = 0) {
    for (const d of [-0.9, 0.9, 0]) { H.look(g, base + d); yield H.wait(0.9); }
    H.look(g, null);
  }
  /** Gear that comes in WITH the visitor: put in their hand while they are still off-screen at the gate, so nothing is ever conjured in the street. */
  function carryIn(H, g, prop, hand = 'A', scale = 1) { if (scale !== 1) prop.scale.multiplyScalar(scale); return H.item(g, prop, hand, { instant: true, origin: 'offscreen' }); }
  /** A wheeled prop comes in off-screen next to the visitor's gate and follows them from then on. */
  function wheeled(H, g, obj, { back = 1.5, side = 0, yawOff = 0 } = {}) {
    const e = H.offscreenPt(g.__entrySide), sgn = g.__entrySide === 'left' ? -1 : 1;
    H.prop(obj, { at: { x: e.x + sgn * back, z: e.z + side }, yaw: g.root.rotation.y + yawOff, origin: 'offscreen' });
    obj.userData.follow = H.follow(obj, g, { back, side, yawOff });
    return obj;
  }

  // ---- SCENARIO 89: peddlerCart ----
  R.scenario({
    id: 'peddlerCart', cat: 'visitor', maxDur: 265, cooldown: 600, watch: 1.0, dormant: 0.3,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const spot = { x: 0, z: 3.2 };
      const buyers = H.actors(2, { near: spot, within: 18, fuzz: 2, min: 2 }) || [];
      if (buyers.length < 2) return;
      const peddler = H.guest(['pedlar']); if (!peddler) return;
      for (const b of buyers) if (b.item) H.item(b, null);

      // Both wares board the cart at the side gate, before the rig walks into town.
      const cart = wheeled(H, peddler, kit.cart(), { back: 1.4 });
      const basket = kit.marketBasket(), parcel = kit.wrappedParcel();
      for (const [prop, x, z] of [[basket, 0.18, -0.45], [parcel, -0.2, 0.15]]) {
        prop.userData.authoredScale = (prop.userData.authoredScale ?? 1) * 2;
        prop.scale.setScalar(prop.userData.authoredScale);
        prop.position.set(x, 0.58, z);
        H.enrollCargo(cart, prop); cart.add(prop);
      }
      yield* arrive(H, peddler, spot, { face: { x: 0, z: 7 } });
      yield H.wait(0.5);
      cart.userData.follow.stop = true;                       // park: turning to customers must not spin the cart

      // Lift each real ware off the bed and visibly lay it on the cobbles.
      for (const [prop, at] of [[basket, { x: -0.65, z: 4.05 }], [parcel, { x: 0.65, z: 4.05 }]]) {
        H.face(peddler, cart.position); H.pose(peddler, 'lift');
        H.item(peddler, prop, 'both', { origin: 'carried' });
        yield H.wait(0.8);
        yield H.stageProp(peddler, { prop }, at);
      }
      yield H.walk(peddler, spot, { tol: 0.3 });
      H.pose(peddler, 'wave'); H.notice(spot, { radius: 12, prob: 0.7 });
      yield H.walkAll(buyers.map((b, i) => [b, { x: i ? -1.2 : 1.2, z: 4.95 }]));
      for (const b of buyers) { H.face(b, { x: 0, z: 4 }); H.pose(b, 'look'); }
      H.face(peddler, buyers[0].root.position); H.pose(peddler, 'chat');
      yield H.wait(DWELL + 2);                               // the basket and parcel are an unmistakable street display
      H.pose(buyers[0], 'point'); yield H.wait(1.3);

      // A sale changes custody: pedlar lifts the chosen parcel and gives it to the buyer.
      yield H.pickupProp(peddler, parcel, { hand: 'both' });
      yield H.handOver(peddler, buyers[0], parcel, { hand: 'both', house: H.nearestHouse(spot, { visible: true }) });
      H.pose(buyers[1], 'wave'); yield H.wait(DWELL);
      H.pose(buyers[1], 'idle');
      yield [H.returnToOrigin(buyers[0], parcel), H.pickupProp(peddler, basket, { hand: 'both' })];
      yield H.packInto(peddler, cart, { offset: [0.18, 0.58, -0.45], visible: true });
      H.pose(buyers[0], 'idle');
      cart.userData.follow = H.follow(cart, peddler, { back: 1.4 });
      yield H.leave(peddler);
      cart.userData.follow.stop = true; H.drop(cart, { returned: true });
    },
  });

  // ---- SCENARIO 90: travelingMusician ----
  R.scenario({
    id: 'travelingMusician', cat: 'visitor', maxDur: 300, cooldown: 700, watch: 1.2, dormant: 0.25,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.6 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const musician = H.guest(['minstrel']); if (!musician) return;
      const spot = { x: -0.4, z: 2.0 };
      const crowd = H.actors(3, { near: spot, within: 40, fuzz: 2, min: 2 }) || [];
      for (const v of crowd) if (v.item) H.item(v, null);
      const luteProp = kit.tool.lute();
      // The authored neck points along +Z; turn it across the chest, not into the camera.
      luteProp.rotation.set(-0.15, Math.PI / 2, -0.2);
      luteProp.position.set(-0.25, 0.05, 0.12);
      const lute = carryIn(H, musician, luteProp, 'both', 1.6);
      yield* arrive(H, musician, spot, { face: { x: spot.x, z: 6 } });
      H.pose(musician, 'chat');
      // A shallow semicircle leaves the instrument unobscured from the fixed camera.
      const seats = [{ x: -2.4, z: 3.6 }, { x: 0, z: 4.7 }, { x: 2.1, z: 3.5 }];
      yield H.walkAll(crowd.map((v, i) => [v, seats[i]]));
      for (const v of crowd) { H.face(v, musician.root.position); H.pose(v, 'listen'); }
      let playing = true;
      const sway = H.each((dt, t) => {
        if (!playing) return true;
        musician.brain.faceTo = Math.sin(t * 2.4) * 0.18;
        return false;
      });
      const note = new THREE.Vector3();
      // Six long, visibly articulated phrases: ten seconds of actual playing, not a silent wait.
      for (let phrase = 0; phrase < 6; phrase++) {
        H.pose(musician, ['chat', 'warm', 'cast'][phrase % 3]);
        for (let beat = 0; beat < 2; beat++) {
          lute.getWorldPosition(note);
          H.puff(note.x, note.y + 0.25, note.z, { color: phrase % 2 ? '#b9e8ee' : '#f9dc7a', size: 0.17, grow: 1.8, life: 1.1, vy: 0.8, opacity: 0.85 });
          yield H.wait(0.85);
        }
      }
      playing = false; sway.done = true; musician.brain.faceTo = 0;
      H.pose(musician, 'idle');
      for (const v of crowd) H.pose(v, 'cheer');
      yield H.wait(2);
      H.pose(musician, 'bow');
      let travelingMusicianBow = 0;
      yield { tick(dt) {
        travelingMusicianBow += dt;
        const t = travelingMusicianBow;
        musician.root.rotation.x = 0.65 * Math.min(1, t / 0.65, Math.max(0, (DWELL - t) / 0.65));
        return t >= DWELL;
      } };
      musician.root.rotation.x = 0;
      for (const v of crowd) H.pose(v, 'idle');
      yield H.leave(musician);
    },
  });

  // ---- SCENARIO 91: mysteryParcel ----
  R.scenario({
    id: 'mysteryParcel', cat: 'visitor', maxDur: 300, cooldown: 500, watch: 1.1, dormant: 0.4,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H) {
      const courier = H.guest(['wayfarer']); if (!courier) return;
      const stop = { x: -0.8, z: 3.0 }, parcelPt = { x: 0, z: 3.8 };
      const discoverers = H.actors(3, { near: stop, fuzz: 10, min: 1 }) || [];
      for (const v of discoverers) if (v.item) H.item(v, null);
      const parcel = carryIn(H, courier, kit.wrappedParcel(), 'both', 1.8);
      // Keep its enlarged silhouette on the ground and on pickup too: stageProp uses authoredScale.
      parcel.userData.authoredScale = parcel.scale.x;
      yield* arrive(H, courier, stop, { face: { x: stop.x, z: 8 } });
      yield* lookAround(H, courier);
      H.pose(courier, 'carry'); yield H.wait(DWELL);
      if (!discoverers.length) { yield H.leave(courier); return; }

      // The exact chest-held parcel lands in the open foreground, never a replacement mesh.
      const staged = yield H.stageProp(courier, { prop: parcel }, parcelPt, { yaw: 0.3 });
      H.face(courier, staged.position); H.pose(courier, 'look'); yield H.wait(DWELL);
      yield H.walk(courier, { x: -1.8, z: 2.5 }, { tol: 0.3 });
      H.face(courier, staged.position); yield* lookAround(H, courier);
      yield H.leave(courier, { farewell: false });

      H.notice(parcelPt, { radius: 12, prob: 0.8 });
      // An open arc leaves the parcel visible to the camera rather than burying it behind bodies.
      const positions = [{ x: -1.0, z: 3.6 }, { x: 0, z: 2.6 }, { x: 1.0, z: 3.6 }];
      yield H.walkAll(discoverers.map((v, i) => [v, positions[i]]));
      for (const v of discoverers) { H.face(v, staged.position); H.pose(v, 'crouch'); }
      yield H.wait(Math.max(5, DWELL));
      const opener = discoverers[0];
      H.pose(opener, 'lift'); yield H.wait(2);
      for (const v of discoverers) H.pose(v, 'cheer');
      yield H.wait(DWELL);
      for (const v of discoverers) H.pose(v, 'idle');
      const carried = yield H.pickupProp(opener, staged, { hand: 'both' });
      H.pose(opener, 'lift'); yield H.wait(DWELL);
      yield carryInside(H, opener, carried, parcelPt);
      H.pose(opener, 'idle');
    },
  });

  // ---- SCENARIO 92: lostTraveler ----
  R.scenario({
    id: 'lostTraveler', cat: 'visitor', maxDur: 320, cooldown: 650, watch: 1.0, dormant: 0.35,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H) {
      const traveler = H.guest(['wayfarer']); if (!traveler) return;
      const spot = { x: -1.2, z: 3.2 };
      const house = geo.houses.filter((h) => {
        const d = Math.hypot(h.door.x - spot.x, h.door.z - spot.z);
        return d >= 8 && d <= 16 && h.door.z >= geo.viewZ.far && h.door.z <= geo.viewZ.near
          && Math.abs(h.door.z + 16) > 2;
      }).sort((a, b) => Math.abs(a.door.z - spot.z) - Math.abs(b.door.z - spot.z))[0];
      const helper = (H.actors(1, { near: spot, within: 14 }) || [])[0];
      if (helper?.item) H.item(helper, null);
      // The rig has two grips but the engine tracks one active item. Park the map in grip B
      // while the trunk is the active item, then restore map custody after the trunk hand-over.
      const map = carryIn(H, traveler, kit.tool.clipboard(), 'B', 2.35);
      map.rotation.set(-0.65, 0.15, 0.12); map.position.set(0, 0.12, 0.16);
      traveler.item = null; traveler.__hapHeld = null;
      const trunk = carryIn(H, traveler, kit.travelTrunk(), 'A', 1.0);
      yield* arrive(H, traveler, spot, { face: { x: spot.x, z: 8 } });
      yield* lookAround(H, traveler);
      H.pose(traveler, 'lift'); yield H.wait(Math.max(5, DWELL));
      if (helper && house) {
        yield H.walk(helper, { x: spot.x + 1.3, z: spot.z + 0.2 }, { tol: 0.35 });
        H.face(helper, traveler.root.position); H.face(traveler, helper.root.position);
        H.pose(helper, 'chat'); H.pose(traveler, 'listen'); yield H.wait(DWELL);
        H.face(helper, house.door); H.face(traveler, house.door);
        H.pose(helper, 'point'); yield H.wait(Math.max(5, DWELL));
        H.pose(helper, 'idle');
        // Both bodies use the guest/villager navigation, never a straight drive through plaza furniture.
        const yaw = house.door.yaw ?? 0, dx = Math.sin(yaw), dz = Math.cos(yaw);
        const porch = { x: house.door.x + dx * 1.3, z: house.door.z + dz * 1.3 };
        const beside = { x: porch.x + dz * 1.1, z: porch.z - dx * 1.1 };
        yield [H.walk(traveler, porch, { tol: 0.35, timeout: 120, travelPose: 'carry' }),
          H.walk(helper, beside, { tol: 0.35, timeout: 120 })];
        H.face(traveler, helper.root.position); H.face(helper, traveler.root.position);
        yield H.wait(DWELL);
        yield H.handOver(traveler, helper, trunk, { house, hand: 'both' });
        traveler.item = map; traveler.__hapHeld = { hand: 'B' };
        H.pose(traveler, 'wave'); yield H.wait(DWELL);
        yield H.returnToOrigin(helper, trunk);
        H.pose(helper, 'idle');
      } else {
        // No destination/helper: both physical pieces of luggage must still leave with the guest.
        // Nest the map into the carried trunk off the hand without replacing either mesh.
        trunk.attach(map);
      }
      yield H.leave(traveler);
    },
  });

  // ---- SCENARIO 93: theStatue ----
  R.scenario({
    id: 'theStatue', cat: 'visitor', maxDur: 240, cooldown: 800, watch: 1.3, dormant: 0.1,
    weight: (c) => (c.free >= 2 ? 1 : 0) * (c.snowy ? 1 : 0.4),
    *run(H) {
      const spot = { x: 0, z: 3.5 };
      const observers = H.actors(3, { near: spot, fuzz: 3, min: 2 }) || [];
      if (observers.length < 2) return;
      const statue = H.guest(['wayfarer']); if (!statue) return;
      for (const v of observers) if (v.item) H.item(v, null);
      yield* arrive(H, statue, spot, { face: { x: 0, z: 9 } });

      // Lock the actual guard clip, not merely the feet: absolutely no idle sway gives the prank away.
      H.pose(statue, 'guard');
      yield H.wait(0.7);
      // Rig.update resets mixer.timeScale and adds breathing every frame, so suspend this guest's
      // visual update only during the hold. Restore it on reveal AND cleanup; the Brain stays owned by H.
      const animateStatue = statue.update;
      statue.update = () => {};
      H.onEnd(() => { statue.update = animateStatue; });
      H.puff(spot.x, geo.streetY + 0.35, spot.z, { color: '#dfe4ea', size: 0.3, grow: 1.7, life: 1.0, vy: 0.3, opacity: 0.65 });
      const positions = [{ x: -1.8, z: 4.2 }, { x: 1.8, z: 4.2 }, { x: 0, z: 5.8 }];
      yield H.walkAll(observers.map((v, i) => [v, positions[i]]), { tol: 0.35 });
      for (const v of observers) { H.face(v, spot); H.pose(v, 'chat'); }
      yield H.wait(Math.max(6.5, DWELL));

      // An inquisitive neighbour leans in and points right at the rigid stranger. Still no movement.
      const closer = observers[0];
      yield H.walk(closer, { x: -0.85, z: 4.15 }, { tol: 0.25 });
      H.face(closer, spot); H.pose(closer, 'point');
      for (const v of observers.slice(1)) H.pose(v, 'listen');
      yield H.wait(2.4);

      // A big two-arm reveal, followed by a clear recoil, then shared laughter.
      statue.update = animateStatue;
      H.pose(statue, 'cheer');
      for (const v of observers) H.react(v, 'startle', { strength: 1 });
      yield H.wait(1.5);
      yield H.walkAll(observers.map((v, i) => [v, { x: positions[i].x * 1.25, z: positions[i].z + 0.7 }]), { speed: 1.6, tol: 0.25 });
      yield H.wait(1.0);
      for (const v of observers) { H.face(v, spot); H.pose(v, 'cheer'); }
      yield H.wait(3.2);
      H.pose(statue, 'bow');
      yield H.wait(3.2);
      H.pose(statue, 'idle');
      for (const v of observers) H.pose(v, 'idle');
      yield H.leave(statue);
    },
  });

  // ---- SCENARIO 94: fortuneTeller ----
  // A woman in a plum shawl wheels a crystal table in from the edge of town, sets up in the open street, beckons, and gives readings:
  // she raises her hands over the crystal, it flares, the customer reacts. Then she wheels the table out the other side.
  R.scenario({
    id: 'fortuneTeller', cat: 'visitor', maxDur: 260, cooldown: 750, watch: 1.4, dormant: 0,
    weight: (c) => (c.watched ? 1 : 0) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const street = H.streetPt({ z0: 1, z1: 6 });             // the open foreground: big on the screen, clear of the fire crowd and the string lights
      const curious = H.actors(2, { near: street, within: 14, fuzz: 3, min: 1 }) || [];
      const teller = H.guest(['madame']); if (!teller) return;
      const crystal = kit.crystalTable(); crystal.scale.multiplyScalar(1.3);
      const table = wheeled(H, teller, crystal, { back: 1.2 });
      const spot = { x: street.x, z: street.z };
      yield* arrive(H, teller, spot, { face: { x: spot.x, z: spot.z + 6 } });
      table.userData.follow.back = -1.05;                      // she stands behind her table: it swings round to the front
      // beckoning: arms up, a look to each side, a glint over the crystal so the street can see what she is selling
      H.pose(teller, 'wave'); H.notice(spot, { radius: 14, prob: 0.8 });
      H.puff(spot.x, 1.0, spot.z + 1.0, { color: '#c9a6e8', size: 0.1, grow: 1.5, life: 0.8, vy: 0.4, opacity: 0.55 });
      yield H.wait(1.6); H.pose(teller, 'idle');
      for (const v of curious) {
        yield H.walk(v, { x: spot.x + 0.9, z: spot.z + 1.7 }, { tol: 0.4 });
        H.face(v, spot); H.pose(v, 'reach');                    // palms out
        H.face(teller, v.root.position); H.pose(teller, 'cast'); // her hands over the crystal
        yield H.wait(1.2);
        for (let i = 0; i < 3; i++) { H.puff(spot.x + 0.1, 1.05, spot.z + 0.5, { color: '#d9b8ff', size: 0.16, grow: 1.7, life: 0.9, vy: 0.5, opacity: 0.7 }); yield H.wait(0.9); }
        yield H.wait(Math.max(0, DWELL - 3.9));
        H.pose(teller, 'idle'); H.pose(v, curious.indexOf(v) % 2 ? 'cheer' : 'shrug');
        yield H.wait(1.6);
        H.pose(v, 'idle');
      }
      table.userData.follow.back = 1.3;                        // packed up: the table trails her again
      yield H.leave(teller);
      table.userData.follow.stop = true; H.drop(table, { returned: true });
      for (const v of curious) H.pose(v, 'idle');
    },
  });

  // ---- SCENARIO 95: puppetShow ----
  R.scenario({
    id: 'puppetShow', cat: 'visitor', maxDur: 300, cooldown: 700, watch: 1.2, dormant: 0.25,
    weight: (c) => (c.free >= 2 ? 1 : 0) * (c.kids ? 1.5 : 0.8),
    *run(H) {
      const showman = H.guest(['pedlar']); if (!showman) return;
      const spot = { x: 0, z: 1.5 };
      const kids = H.actors(3, { kid: true, near: spot, within: 45, fuzz: 2, min: 2 }) || [];
      for (const v of kids) if (v.item) H.item(v, null);
      const theatre = kit.puppetBooth(); theatre.scale.multiplyScalar(1.35);
      const booth = wheeled(H, showman, theatre, { back: -1.4 });
      // The little glove puppets ride inside the incoming booth, then rise into its window.
      const puppetShowPuppets = ['#ef7059', '#65b7d7'].map((color, i) => {
        const puppet = new THREE.Group();
        puppet.add(rbox(0.22, 0.28, 0.16, color, { r: 0.05 }));
        const head = ball(0.13, '#f5d7b0'); head.position.y = 0.23; puppet.add(head);
        puppet.position.set(i ? 0.25 : -0.25, 0.45, 0.34);
        booth.add(puppet); return puppet;
      });
      yield* arrive(H, showman, spot, { face: { x: 0, z: 6 } });
      booth.userData.follow.back = -1.25;
      H.pose(showman, 'wave'); yield H.wait(1.5);
      const seats = [{ x: -1.6, z: 4.4 }, { x: 0, z: 5.2 }, { x: 1.6, z: 4.4 }];
      yield H.walkAll(kids.map((v, i) => [v, seats[i]]));
      for (const v of kids) { H.face(v, booth.position); H.pose(v, 'sit'); }
      H.pose(showman, 'cast');
      let performing = true;
      const puppetShowMotion = H.each((dt, t) => {
        if (!performing) return true;
        booth.rotation.z = Math.sin(t * 5) * 0.065;
        booth.position.y = geo.streetY + Math.abs(Math.sin(t * 4)) * 0.065;
        puppetShowPuppets.forEach((p, i) => {
          p.position.y = 1.08 + Math.sin(t * 5 + i * Math.PI) * 0.12;
          p.rotation.z = Math.sin(t * 6 + i * Math.PI) * 0.3;
        });
        return false;
      });
      // Six distinct exchanges lasting almost eleven seconds, with colour rising from the puppets.
      for (let beat = 0; beat < 6; beat++) {
        H.pose(showman, beat % 2 ? 'chat' : 'cast');
        H.puff(booth.position.x + (beat % 2 ? 0.3 : -0.3), 1.75, booth.position.z, { color: beat % 2 ? '#70d0f0' : '#ff9275', size: 0.2, grow: 1.8, life: 1.1, vy: 0.65, opacity: 0.85 });
        yield H.wait(1.8);
      }
      performing = false; puppetShowMotion.done = true;
      booth.rotation.z = 0; booth.position.y = geo.streetY;
      // Puppets sink back inside: the show is physically packed, not deleted in view.
      let packT = 0;
      yield { tick(dt) {
        packT += dt; const k = Math.min(1, packT / 1.1);
        for (const p of puppetShowPuppets) p.position.y = 1.08 - k * 0.63;
        return k >= 1;
      } };
      for (const v of kids) H.pose(v, 'cheer');
      booth.userData.follow.back = 0; booth.userData.follow.side = 1.5;
      yield H.wait(1.3);
      H.pose(showman, 'bow');
      let puppetShowBow = 0;
      yield { tick(dt) {
        puppetShowBow += dt;
        showman.root.rotation.x = 0.65 * Math.min(1, puppetShowBow / 0.65, Math.max(0, (DWELL - puppetShowBow) / 0.65));
        return puppetShowBow >= DWELL;
      } };
      showman.root.rotation.x = 0;
      for (const v of kids) H.pose(v, 'idle');
      booth.userData.follow.back = 1.4; booth.userData.follow.side = 0;
      yield H.wait(1.2);
      yield H.leave(showman);
      booth.userData.follow.stop = true; H.drop(booth, { returned: true });
    },
  });

  // ---- SCENARIO 96: mailCoach ----
  R.scenario({
    id: 'mailCoach', cat: 'visitor', maxDur: 195, cooldown: 600, watch: 1.0, dormant: 0.3,
    weight: (c) => (c.night > 0.7 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const stop = { x: 0, z: 3.2 };
      const collectors = H.actors(2, { near: stop, within: 18, fuzz: 2, min: 2 }) || [];
      if (collectors.length < 2) return;
      const driver = H.guest(['pedlar']); if (!driver) return;
      for (const v of collectors) if (v.item) H.item(v, null);

      // There is a person pulling this coach. Its whole manifest rides in from the gate.
      const coach = wheeled(H, driver, kit.cart(), { back: 1.4 });
      const sacks = [kit.tool.mailSack(), kit.tool.mailSack()];
      for (let i = 0; i < sacks.length; i++) {
        const sack = sacks[i];
        sack.userData.authoredScale = (sack.userData.authoredScale ?? 1) * 2;
        sack.scale.setScalar(sack.userData.authoredScale);
        sack.position.set(i ? -0.2 : 0.2, 0.56, i ? 0.05 : -0.5);
        H.enrollCargo(coach, sack); coach.add(sack);
      }
      const parcel = kit.wrappedParcel();
      parcel.position.set(0.02, 0.58, 0.5);
      H.enrollCargo(coach, parcel); coach.add(parcel);
      yield* arrive(H, driver, stop, { face: { x: 0, z: 7 } });
      yield H.wait(0.5); coach.userData.follow.stop = true;
      H.pose(driver, 'wave'); H.notice(stop, { radius: 12, prob: 0.7 });
      yield H.wait(1.5);
      yield H.walkAll(collectors.map((v, i) => [v, { x: i ? -1.15 : 1.15, z: 4.15 }]));
      for (const v of collectors) { H.face(v, stop); H.pose(v, 'listen'); }

      // The driver lifts each incoming sack from the bed and gives it to its collector.
      for (let i = 0; i < collectors.length; i++) {
        H.face(driver, coach.position); H.pose(driver, 'lift');
        H.item(driver, sacks[i], 'both', { origin: 'carried' });
        yield H.wait(1.0);
        yield H.handOver(driver, collectors[i], sacks[i], { hand: 'both', house: H.nearestHouse(collectors[i].root.position, { visible: true }) });
        yield H.wait(DWELL);
      }
      yield H.wait(DWELL + 1);                               // two collectors, two full sacks; parcel stays aboard
      yield collectors.map((v, i) => carryInside(H, v, sacks[i], v.root.position));
      for (const v of collectors) H.pose(v, 'idle');
      H.face(driver, coach.position); H.pose(driver, 'look');
      yield H.wait(DWELL);                                  // check the now-lighter bed before continuing the round
      coach.userData.follow = H.follow(coach, driver, { back: 1.4 });
      yield H.leave(driver);
      coach.userData.follow.stop = true; H.drop(coach, { returned: true });
    },
  });

  // ---- SCENARIO 97: bearAtTheEdge ----
  // Wildlife, NOT a visiting person: a heavy four-footed silhouette, round ears and a pale muzzle.
  // Authored facing +Z; hip pivots let the feet actually stride instead of sliding a rigid toy.
  function bearAtTheEdgeAnimal() {
    const root = new THREE.Group(), torso = new THREE.Group();
    root.name = 'brownBear'; root.add(torso);
    const fur = '#493024', dark = '#302018';
    const body = rbox(0.62, 0.56, 0.95, fur, { r: 0.22 });
    body.position.set(0, 0.67, -0.12); torso.add(body);
    const shoulders = ball(0.36, fur, { ws: 12, hs: 10 });
    shoulders.scale.set(1, 1.12, 0.9); shoulders.position.set(0, 0.77, 0.2); torso.add(shoulders);
    const head = new THREE.Group(); head.position.set(0, 0.88, 0.43); torso.add(head);
    const skull = ball(0.24, fur, { ws: 12, hs: 10 }); skull.scale.set(1, 0.9, 1.1); head.add(skull);
    const muzzle = rbox(0.26, 0.18, 0.25, '#aa8261', { r: 0.075 });
    muzzle.position.set(0, -0.07, 0.24); head.add(muzzle);
    const nose = ball(0.065, '#201a18', { ws: 8, hs: 6 }); nose.position.set(0, -0.035, 0.36); head.add(nose);
    for (const side of [-1, 1]) {
      const ear = ball(0.09, fur, { ws: 10, hs: 8 }); ear.position.set(side * 0.18, 0.2, -0.03); head.add(ear);
      const eye = ball(0.022, '#130f0d', { ws: 6, hs: 6 }); eye.position.set(side * 0.18, 0.035, 0.17); head.add(eye);
    }
    const legs = [];
    for (const [side, end] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const hip = new THREE.Group(); hip.position.set(side * 0.23, 0.52, end * 0.34 - 0.08);
      const leg = cyl(0.105, 0.09, 0.4, dark, 8); leg.position.y = -0.19; hip.add(leg);
      const paw = rbox(0.19, 0.13, 0.25, dark, { r: 0.05 }); paw.position.set(0, -0.43, 0.055); hip.add(paw);
      root.add(hip); legs.push({ hip, phase: side * end > 0 ? 0 : Math.PI });
    }
    const tail = ball(0.075, fur, { ws: 8, hs: 6 }); tail.position.set(0, 0.72, -0.61); torso.add(tail);
    return { root, torso, head, legs };
  }
  R.scenario({
    id: 'bearAtTheEdge', cat: 'visitor', maxDur: 240, cooldown: 800, watch: 1.0, dormant: 0.1,
    weight: (c) => (c.free >= 2 ? 1 : 0) * (c.snowy ? 1 : 0.5),
    *run(H) {
      const street = { x: 0, z: 0.5 };
      // Two adults: no child is cast, so nobody can be left unprotected at the edge of town.
      const watchers = H.actors(2, { kid: false, near: street, within: 14, fuzz: 2, min: 2 });
      if (!watchers) return;
      for (const v of watchers) if (v.item) H.item(v, null);
      const animal = bearAtTheEdgeAnimal();
      const start = { x: -32, z: -47 }, exit = { x: 32, z: -46.5 };
      const bear = H.prop(animal.root, { at: start, yaw: Math.PI / 2, origin: 'offscreen' });
      let ambling = true, sniffing = false, watching = false, settled = false, alive = true, phase = 0, lift = 0;
      H.each((dt, t) => {
        if (!alive) return true;
        if (ambling) phase += dt * 4.7;
        lift += ((sniffing ? 1 : 0) - lift) * Math.min(1, dt * 3);
        for (const leg of animal.legs) leg.hip.rotation.x = ambling ? Math.sin(phase + leg.phase) * 0.43 : 0;
        animal.torso.position.y = ambling ? Math.cos(phase * 2) * 0.026 : Math.sin(t * 2) * 0.009;
        animal.torso.rotation.z = ambling ? Math.sin(phase) * 0.035 : 0;
        animal.head.rotation.x = -lift * 0.55;
        animal.head.rotation.y = sniffing ? Math.sin(t * 1.7) * 0.2 : Math.sin(phase) * 0.09;
        if (watching) for (const v of watchers) { H.look(v, bear.position); if (settled) H.face(v, bear.position); }
        return false;
      });
      const reaction = H.sub(function* () {
        // Walk to the open street while the bear is still approaching from the far left.
        yield H.walkAll(watchers.map((v, i) => [v, { x: -1.1 + i * 2.2, z: 0.5 + i * 0.7 }]), { speed: 1, timeout: 65 });
        yield H.wait(14); // wait for the bear to reach the first open sightline, not an alarm at an empty gate
        watching = true; settled = true;
        for (const v of watchers) { H.face(v, bear.position); H.pose(v, 'look'); }
        yield H.wait(1.5); // the pair freezes, not a charge or a chase
        H.pose(watchers[0], 'point');
        yield H.wait(6);
        H.pose(watchers[0], 'guard'); H.pose(watchers[1], 'point');
        yield H.wait(1.4);
        // Slow retreat toward the plaza/houses, increasing the distance from the tree line.
        // Walk rather than teleport: the glances over their shoulders remain trained on the animal.
        settled = false;
        yield H.walkAll(watchers.map((v, i) => [v, { x: -1.5 + i * 3, z: 5 + i * 0.8 }]), { speed: 0.55, timeout: 55 });
        settled = true;
        for (const v of watchers) { H.face(v, bear.position); H.pose(v, 'look'); }
      });
      const crossing = H.sub(function* () {
        yield H.drive(bear, [start, { x: -14, z: -46.5 }], { speed: 0.8, raw: true });
        ambling = false; sniffing = true;
        yield H.wait(5); // all four feet planted; head lifts and scents the air for a readable dwell
        sniffing = false; ambling = true;
        yield H.drive(bear, [bear.position.clone(), { x: 0, z: -46 }], { speed: 0.8, raw: true });
        ambling = false; sniffing = true;
        yield H.wait(4);
        sniffing = false; ambling = true;
        yield H.drive(bear, [bear.position.clone(), exit], { speed: 0.8, raw: true });
        ambling = false;
      });
      yield [crossing, reaction];
      // Do not relax until the animal has left the frame; nothing vanishes on the tree line.
      watching = false; alive = false;
      H.drop(bear, { returned: true });
      for (const v of watchers) {
        H.look(v, null); H.pose(v, 'shrug');
        H.puff(v.x, v.root.position.y + 1.1, v.z + 0.25, { color: '#e8edf0', size: 0.12, grow: 1.5, life: 1.2, vy: 0.25, opacity: 0.55 });
      }
      yield H.wait(3.5);
      for (const v of watchers) H.pose(v, 'idle');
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
    id: 'tinkerAndKettle', cat: 'visitor', maxDur: 360, cooldown: 700, watch: 1.1, dormant: 0.3,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H) {
      const spot = { x: 0, z: 3.3 };
      const waiters = H.actors(2, { near: spot, fuzz: 3, min: 2 }) || [];
      if (waiters.length < 2) return;
      const tinker = H.guest(['pedlar']); if (!tinker) return;
      for (const v of waiters) if (v.item) H.item(v, null);
      const toolbox = wheeled(H, tinker, kit.toolbox(), { back: 1.2, side: -0.8 });
      // The stocked hammer is the only hammer: it rides in the box, then goes into a real rigged hand.
      const hammer = toolbox.children.find((child) => child.userData.propName === 'hammer');
      hammer.visible = true;
      hammer.userData.authoredScale = (hammer.userData.authoredScale ?? 1) * 1.8;
      hammer.scale.multiplyScalar(1.8);
      H.enrollCargo(toolbox, hammer);
      yield* arrive(H, tinker, spot, { face: { x: spot.x, z: spot.z + 5 } });
      toolbox.userData.follow.stop = true;
      H.pose(tinker, 'wave'); yield H.wait(1.3); H.pose(tinker, 'idle');

      const kettles = yield waiters.map((v) => H.fetchFromDoor(v, () => {
        const kettle = kit.tool.kettle();
        kettle.userData.authoredScale = (kettle.userData.authoredScale ?? 1) * 2;
        kettle.scale.multiplyScalar(2);
        return kettle;
      }, { hand: 'A', house: H.nearestHouse(v.root.position, { visible: true }) }));
      const queue = [{ x: -1.8, z: 4.5 }, { x: 1.8, z: 4.5 }];
      yield H.walkAll(waiters.map((v, i) => [v, queue[i]]), { travelPose: 'carry', tol: 0.4 });
      H.face(tinker, toolbox.position); H.pose(tinker, 'reach');
      yield H.wait(0.4);
      const hammerWorld = hammer.getWorldPosition(new THREE.Vector3());
      H.item(tinker, hammer, 'A', { fromWorld: hammerWorld, origin: 'carried', dur: 0.35 });
      yield H.wait(0.5);
      yield H.walk(tinker, spot, { tol: 0.2 });

      for (let i = 0; i < 2; i++) {
        const v = waiters[i];
        const workPt = { x: 0.65, z: 3.9 };
        yield H.walk(v, { x: i ? 1.8 : -1.2, z: 4.5 }, { tol: 0.25, travelPose: 'carry' });
        const kettle = yield H.stageProp(v, kettles[i], workPt);
        yield H.walk(v, { x: i ? 2 : -1.8, z: 4.6 }, { tol: 0.25 });
        H.face(v, spot); H.pose(v, 'listen');
        H.face(tinker, workPt); H.pose(tinker, 'hammer');
        const target = new THREE.Box3().setFromObject(kettle).getCenter(new THREE.Vector3());
        H.work(tinker, { x: target.x, y: target.y, z: target.z }, {
          kind: 'hammer', rate: 4.8, amp: 0.65, lean: 0.38,
          onStrike: (p) => H.puff(p.x, p.y, p.z, { color: '#ffd27a', size: 0.16, grow: 1.6, life: 0.5, vy: 0.65, opacity: 0.9 }),
        });
        yield H.wait(Math.max(5.2, DWELL));
        H.stopWork(tinker); H.pose(tinker, 'idle');
        kettles[i] = yield H.pickupProp(v, kettle, { hand: 'A' });
        H.pose(v, 'cheer'); yield H.wait(1.8);
        // The same kettle is carried home to its recorded source door, never swapped or discarded.
        yield H.returnToOrigin(v, kettles[i]);
        H.pose(v, 'idle');
      }
      yield H.packInto(tinker, toolbox, { offset: [0.08, 0.24, 0], visible: true });
      toolbox.userData.follow = H.follow(toolbox, tinker, { back: 1.3, side: -0.8 });
      yield H.leave(tinker);
      toolbox.userData.follow.stop = true;
      H.drop(toolbox, { returned: true });
    },
  });

  // ---- SCENARIO 100: wanderingPhotographer ----
  R.scenario({
    id: 'wanderingPhotographer', cat: 'visitor', maxDur: 265, cooldown: 750, watch: 1.2, dormant: 0.2,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H) {
      const photographer = H.guest(['madame']); if (!photographer) return;
      const stage = { x: 0, z: 4.8 };
      const group = H.actors(3, { near: stage, within: 45, fuzz: 2, min: 2 }) || [];
      for (const v of group) if (v.item) H.item(v, null);
      const camera = kit.cameraTripod(); camera.scale.multiplyScalar(1.4);
      const tripod = wheeled(H, photographer, camera, { back: 0.4, side: 1.0 });
      yield* arrive(H, photographer, stage, { face: { x: 0, z: 0 } });
      // Camera in front, photographer behind it; subjects remain visible beyond the lens.
      tripod.userData.follow.back = -0.9; tripod.userData.follow.side = 0;
      H.pose(photographer, 'reach'); yield H.wait(1.5);
      const marks = [{ x: -1.3, z: 1.4 }, { x: 0, z: 1.2 }, { x: 1.3, z: 1.4 }];
      yield H.walkAll(group.map((v, i) => [v, marks[i]]));
      for (const v of group) { H.face(v, stage); H.pose(v, 'wave'); }
      H.pose(photographer, 'wave'); yield H.wait(1.6);
      // PickUp is a shallow repeating clip on this rig: add an unmistakable held forward duck.
      let wanderingPhotographerDuck = false;
      const duck = H.each(() => {
        if (duck.done) return true;
        photographer.j.rig.rotation.x += ((wanderingPhotographerDuck ? 1.0 : 0) - photographer.j.rig.rotation.x) * 0.22;
        return false;
      });
      // Two held crouches, each followed by a broad white burst at the actual camera.
      for (let shot = 0; shot < 2; shot++) {
        wanderingPhotographerDuck = true;
        H.pose(photographer, 'crouch');
        yield H.wait(DWELL);
        H.puff(tripod.position.x, 1.65, tripod.position.z - 0.2, { color: '#ffffff', size: 1.3, grow: 2.0, life: 0.85, vy: 0.15, opacity: 1 });
        yield H.wait(0.9);
        wanderingPhotographerDuck = false;
        H.pose(photographer, 'idle');
        for (const v of group) H.pose(v, 'cheer');
        yield H.wait(1.6);
        if (!shot) { for (const v of group) H.pose(v, 'wave'); yield H.wait(1.2); }
      }
      duck.done = true; photographer.j.rig.rotation.x = 0;
      H.pose(photographer, 'wave'); yield H.wait(1.8);
      for (const v of group) H.pose(v, 'idle');
      H.pose(photographer, 'reach'); yield H.wait(1.3);
      tripod.userData.follow.back = 1.3; tripod.userData.follow.side = 0.8;
      yield H.wait(1.2);
      yield H.leave(photographer);
      tripod.userData.follow.stop = true; H.drop(tripod, { returned: true });
    },
  });

}
