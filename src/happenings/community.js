// COMMUNITY - warm social gatherings: townMeeting, wedding, funeralBell, bakeSale, fireSongs, snowAngels,
// lanternWalk, danceInPlaza, storytimeAtFire, argueAtMarket, giftExchange, toast.
// Physical conservation: every manufactured prop is ordered up out of a real house door (or lifted off the real
// market stand) and carried back inside when the gathering breaks up. Snow angels stay pure body play.
import { openStreetSpot, recruitSpectators, watchPlay } from '../curiosity.js';

export default function register(R) {
  const { kit, geo } = R;

  // ---- townMeeting (65): speaker fetches the ledger from a door while the crowd gathers, addresses plaza, returns it
  R.scenario({
    id: 'townMeeting', cat: 'community', maxDur: 195, cooldown: 900, watch: 1.1, dormant: 0.1,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 4 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(4 + Math.floor(Math.random() * 2), { near: geo.plazaPt, fuzz: 8 });
      if (!people) return;
      const [speaker, ...listeners] = people;
      const gather = { x: 0, z: 2.7 };
      const audience = listeners.slice(1);
      const seats = audience.map((person, i) => {
        const angle = (i - (audience.length - 1) / 2) * .68;
        return [person, { x: gather.x + Math.sin(angle) * 2.6, z: gather.z + Math.cos(angle) * 2.6 }, { tol: .25 }];
      });
      const house = H.nearestHouse(speaker.root.position) || H.randomHouse();

      // A clerk brings a reading light so the speaker can consult the ledger.
      const lanternBearer = listeners[0];
      const [ledger, lantern] = yield [
        H.fetchFromDoor(speaker, () => kit.tool.clipboard(), { house, hand: 'A' }),
        H.fetchFromDoor(lanternBearer, () => kit.tool.lantern(), { house, hand: 'A' }),
        H.walkAll(seats),
      ];
      yield H.walkAll([
        [speaker, gather, { tol: 0.25, travelPose: 'carry' }],
        [lanternBearer, { x: gather.x + 1.45, z: gather.z + 0.2 }, { tol: 0.25, travelPose: 'carry' }],
      ]);
      const readingLight = new H.THREE.PointLight('#ffce83', 1.2, 4);
      readingLight.position.set(0, 0.15, 0);
      lantern.prop.add(readingLight);
      H.face(lanternBearer, speaker);
      H.pose(lanternBearer, 'reach');
      H.pose(speaker, 'reach');
      yield H.wait(1.2);

      H.face(speaker, { x: gather.x, z: gather.z + 3 });
      H.pose(speaker, 'point');
      for (const l of listeners) { H.face(l, speaker); if (Math.random() < 0.5) H.pose(l, 'watch'); }
      yield H.wait(1.6);

      H.pose(speaker, 'wave');
      yield H.wait(2 + Math.random() * 3);

      for (const l of listeners) if (Math.random() < 0.6) H.pose(l, 'cheer');
      H.pose(speaker, 'cheer');
      yield H.wait(1.4 + Math.random() * 1.2);

      // Closes the ledger, and the meeting breaks up.
      H.pose(speaker, 'reach');
      yield H.wait(0.8);
      for (const p of people) H.pose(p, 'idle');
      readingLight.intensity = 0;
      yield [H.returnToOrigin(speaker, ledger), H.returnToOrigin(lanternBearer, lantern)];
      yield H.wait(0.6);
    },
  });

  // ---- wedding (66, watched): bride brings the bouquet out of a door, bow at the gazebo, confetti, return it
  R.scenario({
    id: 'wedding', cat: 'community', maxDur: 225, cooldown: 1800, watch: 1, dormant: 0, major: true,
    weight: (c) => (c.night > 0.6 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 4 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(4 + Math.floor(Math.random() * 2), { near: geo.plazaPt, fuzz: 10 });
      if (!people) return;
      const [bride, groom, ...guests] = people;
      const gazebo = { x: geo.plazaPt.x + 1.2, z: geo.plazaPt.z - 2 };
      const house = H.nearestHouse(bride.root.position) || H.randomHouse();

      // Bride fetches the bouquet from the nearest door while groom & guests gather at the gazebo.
      const [bouquet] = yield [
        H.fetchFromDoor(bride, () => kit.tool.bouquet(), { house, hand: 'A' }),
        H.walkAll([
          [groom, { x: gazebo.x + 0.6, z: gazebo.z }],
          ...guests.map((g) => [g, { x: gazebo.x + (Math.random() - 0.5) * 3, z: gazebo.z + 1.5 + (Math.random() - 0.5) * 1.5 }]),
        ]),
      ];
      yield H.walk(bride, gazebo, { tol: 0.45, travelPose: 'carry' });

      H.face(bride, groom); H.face(groom, bride);
      H.pose(bride, 'bow'); H.pose(groom, 'bow');
      yield H.wait(1.8);

      H.pose(bride, 'reach');  // raises the bouquet
      yield H.wait(0.9);

      // confetti falls
      for (let i = 0; i < 15; i++) {
        const p = { x: gazebo.x + (Math.random() - 0.5) * 2, z: gazebo.z + (Math.random() - 0.5) * 1.5 };
        H.puff(p.x, 2 + Math.random() * 1, p.z, { color: '#f0e6d2', size: 0.08 + Math.random() * 0.08, grow: 1.2, life: 2.5 + Math.random(), vy: -0.4 - Math.random() * 0.3 });
        yield H.wait(0.08);
      }

      H.pose(bride, 'cheer'); H.pose(groom, 'cheer');
      for (const g of guests) if (Math.random() < 0.7) H.pose(g, 'cheer');
      yield H.wait(2 + Math.random() * 1.5);

      // Tucks the bouquet away and slips back inside the house.
      H.pose(bride, 'reach');
      yield H.wait(0.7);
      for (const p of people) H.pose(p, 'idle');
      yield H.returnToOrigin(bride, bouquet);
      yield H.wait(0.6);
    },
  });

  // ---- funeralBell (67, watched): lead mourner brings a lantern out of a door, three quiet tolls, returns it
  R.scenario({
    id: 'funeralBell', cat: 'community', maxDur: 165, cooldown: 1200, watch: 1, dormant: 0, major: true,
    weight: (c) => (c.night > 0.4 || c.precipI > 0.3 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(3 + Math.floor(Math.random() * 3), { near: geo.plazaPt, fuzz: 8 });
      if (!people) return;
      const [lead, ...mourners] = people;
      const gather = { x: geo.plazaPt.x, z: geo.plazaPt.z - 1.2 };
      const house = H.nearestHouse(lead.root.position) || H.randomHouse();

      // One mourner brings flowers for a bereaved neighbor; the lead keeps the lantern.
      const flowerBearer = mourners[0], bereaved = mourners[1];
      const [lantern, flowers] = yield [
        H.fetchFromDoor(lead, () => kit.tool.lantern(), { house, hand: 'A' }),
        H.fetchFromDoor(flowerBearer, () => kit.tool.bouquet(), { house, hand: 'A' }),
        H.walkAll(mourners.slice(1).map((m) => [m, { x: gather.x + (Math.random() - 0.5) * 2, z: gather.z + (Math.random() - 0.5) * 1.5 }])),
      ];
      yield H.walkAll([
        [lead, { x: gather.x + 0.9, z: gather.z + 0.4 }, { tol: 0.45, travelPose: 'carry' }],
        [flowerBearer, { x: gather.x - 0.9, z: gather.z + 0.4 }, { tol: 0.4, travelPose: 'carry' }],
        [bereaved, { x: gather.x - 0.3, z: gather.z + 0.4 }, { tol: 0.3 }],
      ]);
      H.face(lead, { x: gather.x, z: gather.z - 1.5 });
      H.face(flowerBearer, bereaved); H.face(bereaved, flowerBearer);
      H.pose(flowerBearer, 'reach'); H.pose(bereaved, 'reach');
      yield H.wait(1.2);
      const offeredFlowers = yield H.stageProp(flowerBearer, flowers, { x: gather.x - 0.6, z: gather.z + 0.4 });
      const receivedFlowers = yield H.pickupProp(bereaved, offeredFlowers, { hand: 'A' });
      H.pose(bereaved, 'reach');
      yield H.wait(0.8);

      for (const p of people) H.pose(p, 'bow');
      yield H.wait(0.8);

      // Three quiet tolls: heads stay bowed, only a hush of pale air drifts off the bell.
      for (let toll = 0; toll < 3; toll++) {
        H.puff(gather.x, 0.55, gather.z - 0.4, { color: '#e8dcc0', size: 0.09, grow: 1.1, life: 1.3, vy: 0.12, opacity: 0.35 });
        yield H.wait(2.4 + Math.random());
      }

      // Lifts the lantern and walks it back inside.
      H.pose(lead, 'reach');
      yield H.wait(0.9);
      for (const p of people) H.pose(p, 'idle');
      yield [H.returnToOrigin(lead, lantern), H.returnToOrigin(bereaved, receivedFlowers)];
      yield H.wait(0.6);
    },
  });

  // ---- bakeSale (68): seller brings the basket from a door, stages it on a real stall, buyers inspect, basket back inside
  R.scenario({
    id: 'bakeSale', cat: 'community', maxDur: 280, cooldown: 600, watch: 1, dormant: 0.3,
    weight: (c) => (c.night > 0.6 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(3 + Math.floor(Math.random() * 3), { near: geo.plazaPt, fuzz: 6 });
      if (!people) return;
      const [seller, ...buyers] = people;
      const stand = H.supplyStand(geo.plazaPt);
      const house = H.nearestHouse(seller.root.position) || H.randomHouse();
      const counter = geo.snap({ x: stand.x + 0.55, z: stand.z + 0.35 }, 2) || { x: stand.x + 0.55, z: stand.z + 0.35 };

      // Seller fetches the goods basket while the queue walks up to the stall.
      const [basketCarry] = yield [
        H.fetchFromDoor(seller, () => kit.tool.marketBasket(), { house, hand: 'both' }),
        H.walkAll(buyers.map((b, i) => [b, { x: stand.x - 1.1 - i * 0.7, z: stand.z + 1.4 }])),
      ];
      // Real supply stand gets the basket set down on it.
      const basket = yield H.stageProp(seller, basketCarry, counter, {
        stagedMesh: kit.marketBasket(), y: geo.streetY + 0.45, yaw: stand.yaw || 0,
      });
      // With the basket on the counter, the seller has a free hand for a fresh loaf.
      const loafCarry = yield H.fetchFromDoor(seller, () => kit.tool.picnicLoaf(), { house, hand: 'A' });
      const loaf = yield H.stageProp(seller, loafCarry, { x: counter.x + 0.35, z: counter.z }, { y: geo.streetY + 0.62 });
      H.face(seller, stand);
      H.pose(seller, 'reach');
      yield H.wait(0.8);

      for (const b of buyers) {
        if (b === buyers[0]) {
          yield H.walk(b, { x: counter.x + 0.35, z: counter.z + 0.65 }, { tol: 0.35 });
          H.face(seller, b); H.face(b, seller);
          H.pose(seller, 'reach'); H.pose(b, 'reach');
          yield H.wait(0.8);
          const purchase = yield H.pickupProp(b, loaf, { hand: 'A' });
          H.pose(b, 'cheer');
          yield H.wait(0.8);
          yield H.returnToOrigin(b, purchase, { kind: 'door', house: H.nearestHouse(b.root.position) || house });
          continue;
        }
        H.face(b, basket);
        if (Math.random() < 0.6) H.pose(b, 'reach');
        yield H.wait(1.3 + Math.random());
        if (Math.random() < 0.6) H.pose(b, 'cheer');
        yield H.wait(0.6);
      }

      // Seller packs the basket back up and carries it inside the door.
      for (const p of people) H.pose(p, 'idle');
      const picked = yield H.pickupProp(seller, basket, { hand: 'both', carryMesh: kit.tool.marketBasket() });
      yield H.returnToOrigin(seller, picked);
      yield H.wait(0.6);
    },
  });

  // ---- fireSongs (69): rare evening circle at the fire, with a small variable curiosity crowd drawn in
  R.scenario({
    id: 'fireSongs', cat: 'community', maxDur: 205, cooldown: 1200, watch: 1.2, dormant: 0.12,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 3 ? 1 : 0)
      * (c.mood === 'cozy' || c.mood === 'festive' ? 1 : 0.55),
    *run(H, c) {
      const people = H.actors(3 + Math.floor(Math.random() * 3), { near: geo.fire, fuzz: 8 });
      if (!people) return;
      const [singer, ...clapping] = people;
      const fireC = geo.fire;
      const house = H.nearestHouse(singer.root.position) || H.randomHouse();

      // Circle marks are open street points clear of real obstacles; ring spots stay around the fire.
      const ringSpot = (angle, r0 = 1.8) => {
        const dAs = [0, 0.3, -0.3, 0.65, -0.65, 1.0, -1.0, 1.4, -1.4];
        for (const r of [r0, r0 + 0.35, r0 + 0.75]) for (const da of dAs) {
          const q = { x: fireC.x + Math.cos(angle + da) * r, z: fireC.z + Math.sin(angle + da) * r };
          if (openStreetSpot(H, q)) return q;
        }
        return geo.snap({ x: fireC.x + Math.cos(angle) * r0, z: fireC.z + Math.sin(angle) * r0 }, 1.0)
          || { x: fireC.x + Math.cos(angle) * r0, z: fireC.z + Math.sin(angle) * r0 };
      };
      const singerSpot = ringSpot(Math.atan2(0.6, -2.0), Math.hypot(2.0, 0.6));
      const clapSpots = clapping.slice(1).map((p, i) =>
        ringSpot(((i + 1.5) / Math.max(1, clapping.length)) * Math.PI * 2));
      const drinkSpot = ringSpot(Math.PI / clapping.length);

      // A listener brings a warm drink; the singer keeps both attention and lute.
      const drinker = clapping[0];
      // Most evenings a few passers-by notice and drift over; never more than two, never a mass order.
      const interestRoll = Math.random();
      const wantOnlookers = interestRoll < 0.35 ? 0 : interestRoll < 0.8 ? 1 : 2;
      const onlookers = recruitSpectators(H, {
        mid: fireC, ring: [...clapSpots, drinkSpot, singerSpot], kids: [], home: house,
        want: wantOnlookers, minRadius: 3.0, pitchClear: 2.6,
      });
      const play = onlookers.actors.length
        ? watchPlay(H, {
          actors: onlookers.actors, spots: onlookers.spots, center: fireC,
          target: () => singer.root.position,
        })
        : null;

      const [lute] = yield [
        H.fetchFromDoor(singer, () => kit.tool.lute(), { house, hand: 'A' }),
        H.walkAll(clapping.slice(1).map((p, i) => [p, clapSpots[i]])),
      ];
      // Let the singer clear the doorway before the listener fetches the cup.
      yield H.walk(singer, singerSpot, { tol: 0.45, travelPose: 'carry' });
      const mug = yield H.fetchFromDoor(drinker, () => kit.tool.mug(), {
        house: H.nearestHouse(drinker.root.position) || house, hand: 'A',
      });
      yield H.walk(drinker, drinkSpot, { tol: 0.4, travelPose: 'carry' });

      for (const p of people) H.face(p, singer.root.position);
      H.face(singer, { x: fireC.x + 1.2, z: fireC.z + 2.4 });
      H.pose(singer, 'reach');
      yield H.wait(0.9);
      play?.start();

      for (let verse = 0; verse < 2 + Math.floor(Math.random() * 2); verse++) {
        H.pose(singer, verse % 2 ? 'wave' : 'reach');  // strums, then lifts the neck of the lute
        for (const c2 of clapping.slice(1)) H.pose(c2, 'cheer');
        H.pose(drinker, 'drink');
        yield H.wait(2 + Math.random() * 1.5);
        for (const c2 of clapping) H.pose(c2, 'idle');
        yield H.wait(0.5);
      }

      for (const p of people) H.pose(p, 'cheer');
      yield H.wait(1.5);

      H.pose(singer, 'reach');
      yield H.wait(0.6);
      for (const p of people) H.pose(p, 'idle');
      play?.stop();
      yield [H.returnToOrigin(singer, lute), H.returnToOrigin(drinker, mug)];
      yield H.wait(0.6);
    },
  });

  // ---- snowAngels (70): a group lies and swishes - pure body play, no manufactured props
  R.scenario({
    id: 'snowAngels', cat: 'community', maxDur: 100, cooldown: 480, watch: 1, dormant: 0.4,
    weight: (c) => (c.snowy < 0.3 || c.night > 0.6 ? 0 : 1) * (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(2 + Math.floor(Math.random() * 3), { kid: true, min: 1, near: geo.plazaPt, fuzz: 10 });
      if (!people) return;

      yield H.walkAll(people.map(p => [p, { x: geo.plazaPt.x + (Math.random() - 0.5) * 4, z: geo.plazaPt.z + (Math.random() - 0.5) * 4 }]));

      for (const p of people) H.pose(p, 'angel');  // uses existing 'angel' lying pose (snowAngel is a loop)
      yield H.wait(2 + Math.random() * 2.5);

      for (const p of people) H.pose(p, 'standUp');
      yield H.wait(0.8);
      for (const p of people) H.pose(p, 'idle');
      yield H.wait(0.6);
    },
  });

  // ---- lanternWalk (71): every procession villager fetches a lantern from a door in parallel, walks the circuit, returns them
  R.scenario({
    id: 'lanternWalk', cat: 'community', maxDur: 195, cooldown: 700, watch: 1.1, dormant: 0.1,
    weight: (c) => (c.night < 0.4 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(3 + Math.floor(Math.random() * 3), { near: geo.plazaPt, fuzz: 8 });
      if (!people) return;

      // Everyone lights up out of their own nearest house door, all at once.
      const carries = yield people.map((p) => H.fetchFromDoor(p, () => kit.tool.lantern(), {
        house: H.nearestHouse(p.root.position) || H.randomHouse(), hand: 'A',
      }));

      // Attach light to the actual lantern, not the actor. One small additive halo per lamp, no extra point lights.
      for (const {prop} of carries) {
        const halo = new H.THREE.Mesh(new H.THREE.SphereGeometry(.32, 12, 8), new H.THREE.MeshBasicMaterial({
          color: '#ffb34e', transparent: true, opacity: .29, depthWrite: false, blending: H.THREE.AdditiveBlending,
        }));
        halo.name = 'lampGlow'; halo.position.y = .14; prop.add(halo);
      }
      const line = at => people.map((p,i) => [p, { x: at.x + (i - (people.length - 1) / 2) * 1.3, z: at.z }, { tol: .24, travelPose: 'carry' }]);
      const start = { x: -3, z: 3.5 };
      yield H.walkAll(line(start));

      // process around plaza
      const path = [
        { x: geo.plazaPt.x + 2, z: geo.plazaPt.z + 2 },
        { x: geo.plazaPt.x + 2, z: geo.plazaPt.z - 4 },
      ];
      for (const p of path) {
        yield H.walkAll(line(p));
        yield H.wait(0.5);
      }

      // gather at the plaza with lanterns held high
      const gather = { x: 0, z: 3.5 };
      yield H.walkAll(line(gather));
      for (const p of people) H.pose(p, 'wave');
      yield H.wait(1.2);
      for (const p of people) H.pose(p, 'idle');

      // Blow out and stow every lantern back behind its own door, in parallel.
      yield people.map((p, i) => H.returnToOrigin(p, carries[i]));
      yield H.wait(0.5);
    },
  });

  // ---- danceInPlaza (72): a villager brings a lute from a door, plays beside the plaza, pairs dance, lute back inside
  R.scenario({
    id: 'danceInPlaza', cat: 'community', maxDur: 185, cooldown: 600, watch: 1.2, dormant: 0.3,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 4 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(4 + Math.floor(Math.random() * 2) * 2, { near: geo.plazaPt, fuzz: 6 });  // even number: 4 or 6
      if (!people || people.length < 4) return;

      // Prefer a spare villager as musician; otherwise the first dancer picks up the lute.
      const spare = H.actors(1, { near: geo.plazaPt, fuzz: 6, exclude: people });
      const musician = spare ? spare[0] : people[0];
      const dancers = spare ? people : people.slice(1);
      const house = H.nearestHouse(musician.root.position) || H.randomHouse();
      const musicSpot = geo.snap({ x: geo.plazaPt.x - 2.4, z: geo.plazaPt.z + 0.4 }, 2.5) || { x: geo.plazaPt.x - 2.4, z: geo.plazaPt.z + 0.4 };

      const pairs = [];
      const spots = [];
      for (let i = 0; i + 1 < dancers.length; i += 2) {
        const a = dancers[i], b = dancers[i + 1];
        const pt = { x: geo.plazaPt.x + (i % 4 ? 1.15 : -1.15), z: geo.plazaPt.z + (Math.random() - 0.5) * 1.6 };
        spots.push([a, pt], [b, { x: pt.x + 0.55, z: pt.z }]);
        pairs.push([a, b]);
      }
      if (!pairs.length) return;
      if (dancers.length % 2) spots.push([dancers[dancers.length - 1], { x: geo.plazaPt.x, z: geo.plazaPt.z + 1.95 }]);

      // Lute comes out of the door while the pairs take the floor.
      const [lute] = yield [
        H.fetchFromDoor(musician, () => kit.tool.lute(), { house, hand: 'A' }),
        H.walkAll(spots),
      ];
      yield H.walk(musician, musicSpot, { tol: 0.45, travelPose: 'carry' });

      H.face(musician, geo.plazaPt);
      H.pose(musician, 'reach');
      for (const [a, b] of pairs) { H.face(a, b); H.face(b, a); }
      yield H.wait(0.9);

      for (const d of dancers) H.pose(d, 'dance');
      yield H.wait(2 + Math.random() * 3);

      H.pose(musician, 'wave');
      yield H.wait(1.2);
      for (let round = 0; round < 2; round++) {
        for (const d of dancers) H.pose(d, round ? 'cheer' : 'dance');
        yield H.wait(1.8 + Math.random());
      }

      // Pack the lute away and carry it back inside.
      H.pose(musician, 'reach');
      yield H.wait(0.6);
      for (const p of [...dancers, musician]) H.pose(p, 'idle');
      yield H.returnToOrigin(musician, lute);
      yield H.wait(0.6);
    },
  });

  // ---- storytimeAtFire (73): storyteller brings the storybook from a door while kids gather, sits & tells, returns it
  R.scenario({
    id: 'storytimeAtFire', cat: 'community', maxDur: 185, cooldown: 600, watch: 1, dormant: 0.4,
    weight: (c) => (c.night > 0.6 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const kids = H.actors(2 + Math.floor(Math.random() * 2), { kid: true, near: geo.fire, fuzz: 4 });
      if (!kids || kids.length < 2) return;
      const grown = H.actors(1, { kid: false, near: geo.fire, fuzz: 6, exclude: kids });
      if (!grown) return;
      const storyteller = grown[0];
      const fireC = geo.fire;
      const house = H.nearestHouse(storyteller.root.position) || H.randomHouse();

      // One child brings a warm cup to sip while listening; the book stays with the storyteller.
      const drinker = kids[0];
      const [book, mug] = yield [
        H.fetchFromDoor(storyteller, () => kit.tool.clipboard(), { house, hand: 'A' }),
        H.fetchFromDoor(drinker, () => kit.tool.mug(), { house, hand: 'A' }),
        H.walkAll(kids.slice(1).map((k, i) => {
          const angle = ((i + 1.5) / kids.length) * Math.PI * 2 + 0.3;
          return [k, { x: fireC.x + Math.cos(angle) * 1.5, z: fireC.z + Math.sin(angle) * 1.5 }];
        })),
      ];
      const cupAngle = (0.5 / kids.length) * Math.PI * 2 + 0.3;
      yield H.walkAll([
        [storyteller, { x: fireC.x + 1.35, z: fireC.z + 0.45 }, { tol: 0.4, travelPose: 'carry' }],
        [drinker, { x: fireC.x + Math.cos(cupAngle) * 1.5, z: fireC.z + Math.sin(cupAngle) * 1.5 }, { tol: 0.4, travelPose: 'carry' }],
      ]);

      for (const k of kids) H.pose(k, 'sit');
      H.face(storyteller, fireC);
      for (const k of kids) H.face(k, storyteller);
      H.pose(storyteller, 'sit');
      yield H.wait(0.6);

      // Opens the book and tells it.
      H.pose(storyteller, 'reach');
      H.pose(drinker, 'drink');
      yield H.wait(2 + Math.random() * 1.5);
      H.pose(drinker, 'sit');

      for (const l of kids) if (Math.random() < 0.5) H.pose(l, 'reach');
      yield H.wait(1.5 + Math.random());

      for (const k of kids) if (Math.random() < 0.6) H.pose(k, 'watch');
      yield H.wait(1.5);

      // Story over: everyone gets back to their feet.
      for (const k of kids) H.pose(k, 'floorUp');
      H.pose(storyteller, 'floorUp');
      yield H.wait(0.5);
      for (const k of kids) H.pose(k, 'idle');
      H.pose(storyteller, 'idle');
      yield [H.returnToOrigin(storyteller, book), H.returnToOrigin(drinker, mug)];
      yield H.wait(0.6);
    },
  });

  // ---- argueAtMarket (74): dispute over a basket lifted off a real stall, peacekeeper settles it, basket goes back
  R.scenario({
    id: 'argueAtMarket', cat: 'community', maxDur: 175, cooldown: 500, watch: 1, dormant: 0.2,
    weight: (c) => (c.precipI > 0.5 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(3, { near: geo.plazaPt, fuzz: 8 });
      if (!people) return;
      const [a, b, peacekeeper] = people;
      const stand = H.supplyStand(geo.plazaPt);
      const stallFront = geo.snap({ x: stand.x + 0.9, z: stand.z + 1.1 }, 2.5) || { x: stand.x + 0.9, z: stand.z + 1.1 };

      // a lifts the basket off the real stand while b waits at the stall and the peacekeeper hangs back.
      const [basketCarry] = yield [
        H.fetchFromStand(a, () => kit.tool.marketBasket(), { stand, hand: 'both' }),
        H.walkAll([
          [b, { x: stallFront.x + 1.0, z: stallFront.z }],
          [peacekeeper, { x: geo.plazaPt.x + 2.2, z: geo.plazaPt.z + 1.2 }],
        ]),
      ];
      yield H.walk(a, stallFront, { tol: 0.45, travelPose: 'carry' });

      H.face(a, b); H.face(b, a);
      H.pose(a, 'point'); H.pose(b, 'point');
      yield H.wait(1.5 + Math.random());

      H.pose(a, 'shrug'); H.pose(b, 'shrug');
      yield H.wait(0.9);

      // Peacekeeper steps in.
      yield H.walk(peacekeeper, { x: stallFront.x + 0.5, z: stallFront.z + 0.8 }, { tol: 0.4 });
      H.face(peacekeeper, a);
      H.pose(peacekeeper, 'point');
      yield H.wait(0.9);

      for (const p of people) H.pose(p, 'idle');
      H.face(a, peacekeeper); H.face(b, peacekeeper);
      yield H.wait(1.0);

      // Hands are shaken; basket is set back on the stand.
      yield H.walkAll([[a, { x: stallFront.x + 0.35, z: stallFront.z }], [b, { x: stallFront.x + 0.75, z: stallFront.z }]]);
      for (const p of people) H.pose(p, 'wave');  // peace gesture
      yield H.wait(1.4);
      for (const p of people) H.pose(p, 'idle');
      yield H.wait(0.6);
      yield H.returnToOrigin(a, basketCarry);
      yield H.wait(0.5);
    },
  });

  // ---- giftExchange (75): everyone brings a wrapped parcel from a door in parallel, reveals it, carries it back
  R.scenario({
    id: 'giftExchange', cat: 'community', maxDur: 185, cooldown: 600, watch: 1.1, dormant: 0.3,
    weight: (c) => (c.night > 0.6 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(3 + Math.floor(Math.random() * 2), { near: geo.plazaPt, fuzz: 6 });
      if (!people) return;
      const gather = { x: 0, z: 4.5 };

      // Every villager fetches their own parcel from their nearest door, all at once.
      const parcels = yield people.map((p) => H.fetchFromDoor(p, () => {
        const gift = kit.tool.wrappedParcel();
        gift.userData.authoredScale = (gift.userData.authoredScale ?? 1) * 1.65;
        gift.scale.setScalar(gift.userData.authoredScale);
        return gift;
      }, {
        house: H.nearestHouse(p.root.position) || H.randomHouse(), hand: 'both',
      }));

      yield H.walkAll(people.map((p, i) => [p, {
        x: (i - (people.length - 1) / 2) * 1.65,
        z: 3.3 + (i % 2) * .45,
      }, {tol:.22}]));
      for (const p of people) H.face(p, gather);

      // Reveal gifts
      for (let i = 0; i < 3; i++) {
        const pt = { x: gather.x + (Math.random() - 0.5) * 1.5, z: gather.z + (Math.random() - 0.5) * 1.5 };
        H.puff(pt.x, 0.3, pt.z, { color: '#ffc2d1', size: 0.12, grow: 1.5, life: 1.5, vy: 0.3 });
        yield H.wait(0.3);
      }

      for (const p of people) if (Math.random() < 0.7) H.pose(p, 'cheer');
      yield H.wait(2 + Math.random() * 1.5);

      for (const p of people) H.pose(p, 'reach');  // holds the parcel up to show it
      yield H.wait(1.3);
      for (const p of people) H.pose(p, 'idle');

      // Set the real gifts down, then each neighbour picks up the next person's parcel.
      // No hand-slot replacement or mesh cloning: the exchange changes the physical bearer.
      const gifts = yield people.map((p, i) => H.stageProp(p, parcels[i],
        geo.snap({ x: p.x, z: p.z + 0.65 }, 2) || { x: p.x, z: p.z }));
      const received = yield people.map((p, i) => H.pickupProp(p, gifts[(i + 1) % gifts.length], { hand: 'both' }));
      for (const p of people) H.pose(p, 'cheer');
      yield H.wait(0.8);
      // The recipient takes the new gift to their own house, not back to the giver.
      yield people.map((p, i) => H.returnToOrigin(p, received[i], { kind: 'door', house: parcels[i].origin.house }));
      yield H.wait(0.5);
    },
  });

  // ---- toast (76): everyone brings a mug from a door in parallel, toasts by the pub door, mugs back inside
  R.scenario({
    id: 'toast', cat: 'community', maxDur: 165, cooldown: 500, watch: 1, dormant: 0.3,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(3 + Math.floor(Math.random() * 2), { near: geo.plazaPt, fuzz: 10 });
      if (!people) return;
      const [leader, ...drinkers] = people;
      const pubHouse = H.nearestHouse(geo.plazaPt) || H.randomHouse();
      const pub = pubHouse
        ? (geo.snap({ x: pubHouse.door.x + 1.6, z: pubHouse.door.z + 0.5 }, 2.5) || { x: pubHouse.door.x + 1.6, z: pubHouse.door.z + 0.5 })
        : { x: geo.plazaPt.x - 2.5, z: geo.plazaPt.z + 1 };

      // Each drinker fetches a mug from their nearest door, all at once.
      const rounds = yield people.map((p) => H.fetchFromDoor(p, () => kit.tool.mug(), {
        house: H.nearestHouse(p.root.position) || H.randomHouse(), hand: 'A',
      }));

      yield H.walkAll(people.map((p, i) => [p, {
        x: pub.x + (i - (people.length - 1) / 2) * 0.6,
        z: pub.z + (Math.random() - 0.5) * 0.8,
      }]));
      H.face(leader, pubHouse ? pubHouse.door : pub);

      // Raise.
      H.pose(leader, 'reach');
      yield H.wait(0.9);
      for (const d of drinkers) H.pose(d, 'reach');
      yield H.wait(1.1);

      // Sip.
      H.pose(leader, 'drink');
      for (const d of drinkers) if (Math.random() < 0.7) H.pose(d, 'drink');
      yield H.wait(1.6 + Math.random());

      // Cheers.
      for (const p of people) if (Math.random() < 0.6) H.pose(p, 'cheer');
      yield H.wait(1.3);

      for (const p of people) H.pose(p, 'idle');
      // Mugs go back inside their own doors, in parallel.
      yield people.map((p, i) => H.returnToOrigin(p, rounds[i]));
      yield H.wait(0.5);
    },
  });
}
