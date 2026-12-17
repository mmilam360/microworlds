// ACCIDENTS & RESCUE - emergency scenarios: slips, falls, fires, lost children, medical visits, etc.
// Physical Conservation of Objects: every manufactured prop enters through a real house door occluded by the facade
// (H.fetchFromDoor), a real market stall/shed supply point (H.fetchFromStand) or the off-screen gate
// (H.offscreenPt + origin:'offscreen'), and is carried/stowed back to that same origin before the scene ends.
export default function register(R) {
  const { kit, geo } = R;

  // A real, visible door other than `skip` — two villagers never fight over the same doorway in a parallel fetch.
  const spareDoor = (H, ref, skip = null) => {
    const b = geo.bounds;
    const houses = (geo.houses || []).filter((h) => h !== skip && h.door
      && h.door.z > geo.viewZ.far && h.door.z < geo.viewZ.near + 4
      && (!b || (h.door.x > b.minX + 0.6 && h.door.x < b.maxX - 0.6 && h.door.z > b.minZ + 0.6 && h.door.z < b.maxZ - 0.6)));
    houses.sort((a, c) => H.dist(a.door, ref) - H.dist(c.door, ref));
    return houses[0] || null;
  };

  // ---- #49: slipOnIce - someone falls, passers help them up (minor, quick, no props at all)
  R.scenario({
    id: 'slipOnIce', cat: 'emergency', maxDur: 60, cooldown: 300, watch: 1, dormant: 0.5,
    weight: (c) => (c.snowy && c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const pt = H.streetPt({ z0: -20, z1: 10 });
      const fallen = H.actors(1, { near: pt, fuzz: 8 }) || H.actors(1);
      if (!fallen) return;
      const witness = H.actors(1, { exclude: fallen, near: pt, fuzz: 12 });
      if (!witness) return;
      const F = fallen[0], W = witness[0];

      yield H.walk(F, pt);
      H.pose(F, 'idle');
      yield H.wait(0.3);

      // heel skids out on the ice
      H.pose(F, 'dodgeL');
      H.kick(F.x, F.z, 2);
      yield H.wait(0.35);

      // down hard
      H.pose(F, 'collapsed');
      yield H.wait(0.45);
      H.pose(F, 'lie');

      // a passer-by notices and hurries over
      H.react(W, 'startle');
      yield H.walk(W, { x: F.x + 0.75, z: F.z + 0.45 }, { tol: 0.45 });
      H.face(W, F);
      H.pose(W, 'crouch');
      yield H.wait(0.4);

      // offers a hand and hauls them up
      H.pose(W, 'reach');
      H.pose(F, 'reach');
      yield H.wait(0.5);
      H.pose(W, 'lift');
      H.pose(F, 'standUp');
      yield H.wait(0.6);
      H.pose(F, 'idle');
      H.pose(W, 'idle');

      // brushes the slush off a coat, both a bit shaken
      H.face(F, W);
      H.pose(W, 'reach');
      H.pose(F, 'reach');
      yield H.wait(0.7);
      H.pose(W, 'idle');
      H.pose(F, 'idle');
      yield H.wait(0.4);
    },
  });

  // ---- #50: slipAmbulance - bad fall, crowd, the stretcher cart (red crosses) rolls in from z=25 off-screen,
  // lifts the patient with H.ease, wheels them to a house door and rolls all the way back out to z=25.
  R.scenario({
    id: 'slipAmbulance', cat: 'emergency', maxDur: 225, cooldown: 600, watch: 1.4, dormant: 0,
    weight: (c) => (c.snowy && c.free >= 4 ? 1 : 0),
    *run(H, c) {
      // Occasionally a big natural onlooker crowd turns out for the rescue; otherwise the small variant keeps
      // the original single witness. Roll first so QA can force either branch with one seeded RNG call.
      const bigRoll = Math.random();
      const pt = H.streetPt({ z0: -18, z1: 8 });
      const victim = H.actors(1, { near: pt, fuzz: 8 });
      if (!victim) return;
      const crowd = H.actors(1, { exclude: victim, near: pt, fuzz: 14, min: 1 });
      if (!crowd) return;
      const carriers = H.actors(2, { exclude: [...victim, ...crowd], near: pt, fuzz: 20, min: 2 });
      if (!carriers) return;
      const awayPt = H.nearestHouse(pt) || H.randomHouse();
      if (!awayPt) return;
      const V = victim[0], K = crowd[0], C0 = carriers[0], C1 = carriers[1];
      const besidePt = geo.snap({ x: pt.x + 0.85, z: pt.z }, 3) || pt;
      const c0Spot = { x: besidePt.x + 0.7, z: besidePt.z + 0.5 };
      const c1Spot = { x: besidePt.x - 0.7, z: besidePt.z - 0.5 };
      const treatmentPt = { x: pt.x + 0.65, z: pt.z + 0.55 };
      const destPt = geo.snap({ x: awayPt.door.x + Math.sin(awayPt.yaw || 0) * 0.9, z: awayPt.door.z + Math.cos(awayPt.yaw || 0) * 0.9 }, 3) || awayPt.door;
      const cartLane = [
        { x: 1.0, z: 25 },
        { x: 0.6, z: Math.min(12, pt.z + 6) },
        besidePt,
        destPt,
        { x: 1.0, z: Math.max(destPt.z + 8, 14) },
        { x: 1.0, z: 25 },
      ];
      const segDist = (q, a, b) => {
        const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
        const t = l2 ? H.clamp(((q.x - a.x) * dx + (q.z - a.z) * dz) / l2, 0, 1) : 0;
        return Math.hypot(q.x - (a.x + dx * t), q.z - (a.z + dz * t));
      };
      const laneDist = (q) => {
        let md = Infinity;
        for (let i = 0; i < cartLane.length - 1; i++) md = Math.min(md, segDist(q, cartLane[i], cartLane[i + 1]));
        return md;
      };
      const spotOpen = (q) => {
        if (!q || !H.world.free(q)) return false;
        const s = geo.street;
        if (q.x < s.x0 + 0.15 || q.x > s.x1 - 0.15 || q.z < s.z0 + 0.3 || q.z > s.z1 - 0.3) return false;
        for (const o of H.world.obstacles || []) {
          let d;
          if (o.type === 'circle') d = Math.hypot(q.x - o.x, q.z - o.z) - o.r;
          else { const dx = Math.max(o.x0 - q.x, 0, q.x - o.x1), dz = Math.max(o.z0 - q.z, 0, q.z - o.z1); d = Math.hypot(dx, dz); }
          if (d < 0.55) return false;
        }
        return true;
      };
      // Safe onlooker spots: distinct, reachable open cobbles, spaced apart, facing the patient, and clear
      // of the patient/carrier work area, cart lane (in, transfer and exit) and the away-house doorway.
      const MIN_EXTRAS = 3, MAX_EXTRAS = 12;
      const spots = [];
      if (bigRoll < 0.35) {
        const reserved = [pt, besidePt, treatmentPt, c0Spot, c1Spot, destPt, C0.root.position, C1.root.position];
        const raw = [];
        const radii = [2.3, 2.8, 3.35, 3.9, 4.55, 5.15];
        for (let ring = 0; ring < radii.length; ring++) {
          const r = radii[ring], nAng = 32;
          for (let k = 0; k < nAng; k++) {
            const a = (k / nAng) * Math.PI * 2 + ring * 0.17;
            const q = { x: pt.x + Math.sin(a) * r, z: pt.z + Math.cos(a) * r };
            if (!spotOpen(q)) continue;
            if (H.dist(q, pt) < 1.55 || H.dist(q, besidePt) < 1.5) continue;
            if (reserved.some((rs) => H.dist(q, rs) < 2.2)) continue;
            if (laneDist(q) < 1.6 || segDist(q, C0.root.position, c0Spot) < 1.6 || segDist(q, C1.root.position, c1Spot) < 1.6) continue;
            raw.push({ x: q.x, z: q.z, r });
          }
        }
        const SPOT_SEP = 1.8; // 1 m clear even when both walkers stop short by their arrival tolerance
        while (raw.length && spots.length < MAX_EXTRAS + 1) {
          let best = null, bestScore = -Infinity;
          for (const q of raw) {
            let md = Infinity;
            for (const s of spots) md = Math.min(md, H.dist(q, s));
            if (spots.length && md < SPOT_SEP) continue;
            const score = spots.length ? md * 4 - Math.abs(q.r - 2.35) * 0.35 : -Math.abs(q.r - 2.1);
            if (score > bestScore) { bestScore = score; best = q; }
          }
          if (!best) break;
          spots.push(best);
          raw.splice(raw.indexOf(best), 1);
        }
      }
      // Most available bystanders, only when there are enough distinct places for a genuinely large crowd.
      const extras = spots.length >= MIN_EXTRAS + 1
        ? H.actors(Math.min(MAX_EXTRAS, spots.length - 1), {
            exclude: [...victim, ...crowd, ...carriers], near: pt, fuzz: 2, min: MIN_EXTRAS,
          })
        : null;
      const large = !!extras?.length;
      // Staggered natural arrivals are driven by a per-frame hook so the rescue is never held up waiting
      // for onlookers. All are claimed through H.actors, so cancel/end release them with the rest of the run.
      const onlookers = large ? extras.map((ch, i) => ({
        ch, spot: spots[i + 1], delay: 0.2 + i * 0.55 + H.rnd(0, 0.3), speed: 1.2 + (i % 3) * 0.05,
        state: 'wait', t: 0, waiter: null, watchT: 0,
      })) : [];
      let crowdGo = false;
      if (onlookers.length) {
        H.each((dt) => {
          if (!crowdGo) return false;
          if (K.pose === 'watch' || K.pose === 'point') H.face(K, V);
          for (const [i, o] of onlookers.entries()) {
            if (o.state === 'failed') continue;
            o.t += dt;
            if (o.state === 'wait') {
              if (o.t < o.delay) continue;
              const prev = onlookers[i - 1];
              if (prev?.state === 'wait' || (prev?.state === 'walk' && prev.t - prev.started < 1.5 && H.dist(prev.ch.root.position, prev.origin) < 0.25)) continue;
              o.started = o.t;
              o.origin = o.ch.root.position.clone();
              const yaw = Math.atan2(V.root.position.x - o.spot.x, V.root.position.z - o.spot.z);
              o.waiter = H.walk(o.ch, o.spot, { tol: 0.35, speed: o.speed, yaw, timeout: 120 });
              o.state = 'walk';
            }
            if (o.state === 'walk') {
              if (!o.waiter.tick(dt)) continue;
              if (!o.waiter.value) { o.state = 'failed'; H.release(o.ch); continue; }
              o.state = 'watch'; o.watchT = 0;
              H.face(o.ch, V);
              H.pose(o.ch, 'watch');
            }
            if (o.state === 'watch' && !V.hidden) H.face(o.ch, V);
          }
          return false;
        });
      }

      // the patient walks on, then goes down hard on the ice
      yield H.walk(V, pt);
      H.pose(V, 'idle');
      yield H.wait(0.3);
      H.pose(V, 'jump');
      yield H.wait(0.3);
      H.pose(V, 'collapse');
      yield H.wait(0.3);
      H.pose(V, 'collapsed');
      crowdGo = true;
      yield H.wait(0.2);

      // a crowd gathers round
      if (large) {
        const yaw = Math.atan2(V.root.position.x - spots[0].x, V.root.position.z - spots[0].z);
        yield H.walk(K, spots[0], { tol: 0.4, yaw });
        H.face(K, V);
        H.pose(K, 'watch');
        yield H.wait(0.4);
      } else {
        yield H.walk(K, { x: pt.x + 0.9, z: pt.z + 0.7 }, { tol: 0.5 });
        H.react(K, 'startle');
        H.face(K, V);
        yield H.wait(0.5);
        if (Math.random() < 0.6) {
          H.pose(K, 'wave');
          yield H.wait(0.3);
          H.pose(K, 'idle');
        }
        yield H.wait(0.4);
      }

      // the ambulance cart rolls in from beyond the frame, red crosses on both boards
      const cartStart = { x: 1.0, z: 25 };
      const cart = H.prop(kit.cart(), { at: cartStart, yaw: Math.PI, origin: 'offscreen' });
      const bag = H.enrollCargo(cart, kit.tool.doctorBag());
      cart.add(bag);
      bag.position.set(0.3, 0.63, -0.35);
      for (const side of [-1, 1]) {
        const cross = kit.cross(0.26);
        cross.position.set(side * 0.545, 0.67, -0.1);
        cross.rotation.y = side * Math.PI * 0.5;
        cart.add(cross);
      }
      const stretcher = H.prop(kit.stretcher(false), { at: cartStart, yaw: Math.PI, origin: 'offscreen' });
      stretcher.position.y = 0.52;
      const ride = () => {
        stretcher.position.set(cart.position.x, cart.position.y + 0.52, cart.position.z);
        stretcher.rotation.y = cart.rotation.y;
      };

      yield H.drive(cart, [cartStart, { x: 0.6, z: Math.min(12, pt.z + 6) }, besidePt], { speed: 2.6, onStep: ride });

      yield H.walkAll([
        [C0, { x: besidePt.x + 0.7, z: besidePt.z + 0.5 }],
        [C1, { x: besidePt.x - 0.7, z: besidePt.z - 0.5 }],
      ], { tol: 0.6 });
      H.face(C0, V);
      H.face(C1, V);
      yield H.wait(0.25);

      // Check the injury with the bag brought on the cart, then stow that same bag for the ride home.
      H.item(C0, bag, 'A', { origin: 'carried', fromWorld: bag.getWorldPosition(new H.THREE.Vector3()), dur: 0.3 });
      yield H.wait(0.32);
      const treatmentBag = yield H.stageProp(C0, { prop: bag }, { x: pt.x + 0.65, z: pt.z + 0.55 });
      H.face(C0, treatmentBag);
      H.pose(C0, 'kneel');
      yield H.wait(0.4);
      H.face(C0, V);
      H.work(C0, { x: V.x, y: geo.streetY + 0.3, z: V.z }, { rate: 2.2, amp: 0.03 });
      yield H.wait(1.2);
      H.stopWork(C0);
      yield H.pickupProp(C0, treatmentBag, { hand: 'A' });
      yield H.packInto(C0, cart);

      // the two of them lift the patient onto the stretcher
      H.pose(V, 'lie');
      H.pose(C0, 'lift');
      H.pose(C1, 'lift');
      yield H.ease(V, { x: cart.position.x, y: cart.position.y + 0.58, z: cart.position.z }, 0.55, { keepRide: true });
      H.pose(C0, 'idle');
      H.pose(C1, 'idle');
      H.pose(K, 'point');

      // wheeled smoothly to the nearest house door, the patient riding the stretcher
      yield H.drive(cart, [cart.position.clone(), destPt], { speed: 1.5, onStep: () => {
        ride();
        V.root.position.set(cart.position.x, cart.position.y + 0.58, cart.position.z);
        V.root.rotation.y = cart.rotation.y;
      } });

      // down off the stretcher, across the doorstep and inside for treatment
      yield H.ease(V, { x: awayPt.door.x, y: geo.streetY, z: awayPt.door.z }, 0.55);
      H.pose(V, 'idle');
      H.pose(K, 'idle');
      for (const ch of carriers) H.pose(ch, 'idle');
      yield H.door(V, awayPt).enter();
      yield H.wait(1.0);
      yield H.door(V, awayPt).exit();

      // the empty cart and its stretcher roll back out beyond the frame, all the way to z = 25
      const exitPt = { x: 1.0, z: 25 };
      yield H.drive(cart, [cart.position.clone(), { x: 1.0, z: Math.max(destPt.z + 8, 14) }, exitPt], { speed: 3.0, onStep: ride });
      H.drop(bag);
      H.drop(stretcher);
      H.drop(cart);
    },
  });

  // ---- #51: fainting - someone faints at the market; a neighbour fetches a warm mug from the nearest door
  // and brings them round, then carries the cup back inside.
  R.scenario({
    id: 'fainting', cat: 'emergency', maxDur: 150, cooldown: 400, watch: 1, dormant: 0.4,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const pt = geo.plazaPt || { x: 0, z: 0 };
      const person = H.actors(1, { near: pt, fuzz: 6 }) || H.actors(1);
      if (!person) return;
      const helpers = H.actors(1, { exclude: person, near: pt, fuzz: 10, min: 1 });
      if (!helpers) return;
      const home = H.nearestHouse(pt) || H.randomHouse();
      if (!home) return;
      const P = person[0], A = helpers[0];

      yield H.walk(P, pt);
      H.pose(P, 'idle');
      yield H.wait(0.5);

      // the colour drains, the knees buckle
      H.pose(P, 'dodgeL');
      yield H.wait(0.3);
      H.pose(P, 'collapse');
      yield H.wait(0.45);
      H.pose(P, 'collapsed');

      // a neighbour sees it and runs over
      H.react(A, 'startle');
      yield H.walk(A, { x: P.x + 0.7, z: P.z + 0.45 }, { tol: 0.45 });
      H.face(A, P);
      H.pose(A, 'kneel');
      yield H.wait(0.6);
      H.pose(A, 'point');
      yield H.wait(0.4);

      // nothing for it but something warm — out of the nearest house and back
      const mugCarry = yield H.fetchFromDoor(A, () => kit.tool.mug(), { house: home, hand: 'A' });
      yield H.walk(A, { x: P.x + 0.7, z: P.z + 0.45 }, { tol: 0.5, travelPose: 'carry' });
      H.face(A, P);
      H.pose(A, 'kneel');
      yield H.wait(0.4);

      // the warm cup is held out and the neighbour comes round
      H.pose(A, 'carry');
      yield H.wait(1.2);
      H.pose(A, 'kneel');
      H.pose(P, 'standUp');
      yield H.wait(0.9);
      H.pose(P, 'idle');
      H.pose(A, 'idle');
      yield H.wait(0.4);

      // a sip, a nod of thanks, a steadying hand on the shoulder
      H.pose(P, 'reach');
      yield H.wait(0.8);
      H.pose(P, 'idle');
      H.pose(A, 'crouch');
      yield H.wait(0.4);
      H.pose(A, 'idle');
      yield H.wait(0.4);

      // the cup goes back where it came from
      yield H.returnToOrigin(A, mugCarry);
      H.pose(P, 'idle');
    },
  });

  // ---- #52: chimneyFire - smoke pours from a flue; the crew fetches buckets from the nearest stand in parallel,
  // runs a bucket brigade from the pond edge to the house door, then carries every bucket back to the stand.
  R.scenario({
    id: 'chimneyFire', cat: 'emergency', maxDur: 195, cooldown: 500, watch: 1, dormant: 0.3,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const pond = geo.pond || { x: 0, z: -30 };
      const house = H.nearestHouse(pond) || H.randomHouse();
      if (!house) return;
      const chain = H.actors(3, { near: { x: house.p.x, z: house.p.z }, fuzz: 20, min: 2 });
      if (!chain) return;
      const stand = H.supplyStand(house.door);

      const chimneyX = house.p.x + 0.5;
      const chimneyZ = house.p.z - 1.2;
      const smoke = (color, opacity, size = 0.3) => H.puff(chimneyX, 2.55, chimneyZ, { color, size, grow: 1.7, life: 1.8, vy: 1.35, opacity });
      smoke('#7d8087', 0.55);
      yield H.wait(0.8);

      // buckets out of the nearest stall/shed, all hands at once
      const buckets = yield chain.map((ch) => H.fetchFromStand(ch, () => kit.tool.bucket(), { stand, hand: 'A' }));

      // the line runs from the pond edge up to the smoking house door
      const pondEdge = geo.snap({ x: pond.x + (pond.rx || 0) + 1.1, z: pond.z }, 4) || pond;
      const doorPt = geo.snap({ x: house.door.x + Math.sin(house.yaw || 0) * 0.95, z: house.door.z + Math.cos(house.yaw || 0) * 0.95 }, 2.5) || house.door;
      const spots = chain.map((ch, i) => {
        const k = chain.length > 1 ? i / (chain.length - 1) : 0;
        return { x: pondEdge.x + (doorPt.x - pondEdge.x) * k, z: pondEdge.z + (doorPt.z - pondEdge.z) * k };
      });
      yield H.walkAll(chain.map((ch, i) => [ch, spots[i]]), { tol: 0.75 });

      // dip, pass, throw — four relays of water up the line
      for (let pass = 0; pass < 4; pass++) {
        const first = chain[0];
        H.face(first, pondEdge);
        H.pose(first, 'crouch');
        H.puff(pondEdge.x, 0.18, pondEdge.z, { color: '#dff0fb', size: 0.15, grow: 1.5, life: 0.6, vy: 0.55, opacity: 0.55 });
        yield H.wait(0.32);
        H.pose(first, 'carry');

        for (let i = 0; i < chain.length; i++) {
          const ch = chain[i];
          H.face(ch, i === chain.length - 1 ? doorPt : chain[i + 1]);
          H.pose(ch, 'reach');
          yield H.wait(0.15);
          H.pose(ch, 'carry');
        }

        const last = chain[chain.length - 1];
        H.face(last, doorPt);
        H.pose(last, 'reach');
        H.puff(doorPt.x, 1.15, doorPt.z, { color: '#cfe8ff', size: 0.16, grow: 1.9, life: 0.8, vy: 0.55, opacity: 0.5 });
        H.puff(doorPt.x, 0.45, doorPt.z, { color: '#eef6fb', size: 0.22, grow: 1.4, life: 0.9, vy: 0.9, opacity: 0.3 });
        smoke(pass < 2 ? '#7d8087' : '#b9c0c7', 0.5 - pass * 0.09, 0.32);
        yield H.wait(0.5);
      }

      // the flue catches, the smoke thins to steam, the crew cheers
      smoke('#e3e9ee', 0.22, 0.4);
      H.puff(chimneyX, 2.9, chimneyZ, { color: '#f2f6f9', size: 0.5, grow: 2.4, life: 2.4, vy: 1.0, opacity: 0.2 });
      for (const ch of chain) H.pose(ch, 'cheer');
      yield H.wait(1.0);
      for (const ch of chain) H.pose(ch, 'idle');

      // buckets back to the stall, in parallel
      yield chain.map((ch, i) => H.returnToOrigin(ch, buckets[i]));
    },
  });

  // ---- #53: runawayCart - an empty cart gets away beyond the frame, rolls down the street, people scatter,
  // a carter stops it and then wheels it (with him jogging alongside) clean off the street to z = 25.
  R.scenario({
    id: 'runawayCart', cat: 'emergency', maxDur: 150, cooldown: 400, watch: 1, dormant: 0.3,
    weight: (c) => (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -20, z1: 8 });
      const people = H.actors(2, { near: street, fuzz: 12, min: 2 });
      if (!people) return;
      const catcher = H.actors(1, { exclude: people, near: street, fuzz: 15 });
      if (!catcher) return;
      const C = catcher[0];

      // the empty cart got away from its owner beyond the frame and is rolling straight into town
      const entry = H.offscreenPt('front');
      const cart = H.prop(kit.cart(), { at: entry, yaw: Math.PI, origin: 'offscreen' });

      for (const p of people) {
        yield H.walk(p, { x: street.x + (Math.random() - 0.5) * 3.4, z: street.z + (Math.random() - 0.5) * 1.6 });
        H.pose(p, 'idle');
      }
      yield H.wait(0.4);

      const cartPath = [entry, { x: (entry.x + street.x) * 0.5, z: street.z + 13 }, { x: street.x, z: street.z + 1.2 }];
      yield H.drive(cart, cartPath, { speed: 3.6, onStep: (dt) => {
        if (Math.random() < dt * 6) H.kick(cart.position.x, cart.position.z, 1, '#cfd6dd');
      } });

      // they see it coming and scatter
      for (const p of people) {
        H.react(p, 'startle');
        H.pose(p, Math.random() < 0.5 ? 'dodgeL' : 'dodgeR');
      }
      H.kick(street.x, street.z, 2, '#dfe5ea');
      yield H.wait(0.5);

      // the carter sprints, gets a shoulder to the tailgate and stops it dead
      yield H.walk(C, { x: street.x - 1.15, z: street.z - 1.5 }, { run: true });
      H.face(C, cart);
      H.pose(C, 'reach');
      yield H.wait(0.35);
      H.pose(C, 'lift');
      yield H.wait(0.9);

      // with the wheel braced it rolls back out of town, the carter jogging along beside it
      const exitPt = H.offscreenPt('front');
      const midPt = { x: (cart.position.x + exitPt.x) * 0.5, z: (cart.position.z + exitPt.z) * 0.5 };
      yield [
        H.drive(cart, [cart.position.clone(), midPt, exitPt], { speed: 2.1 }),
        H.walk(C, { x: street.x + 0.55, z: street.z + 7.5 }, { speed: 1.6 }),
      ];
      H.pose(C, 'point');
      yield H.wait(0.4);
      H.drop(cart, { returned: true });

      // everyone gets their breath back
      for (const p of people) H.pose(p, 'idle');
      H.pose(C, 'idle');
    },
  });

  // ---- #54: lostChild - a child cries in the street, a stranger comforts them, the parent bursts out of the
  // family house door with a lantern, and carries it back inside once the child is home on the doorstep.
  R.scenario({
    id: 'lostChild', cat: 'emergency', maxDur: 165, cooldown: 450, watch: 1.2, dormant: 0.4,
    weight: (c) => (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -15, z1: 10 });
      const child = H.actors(1, { kid: true, near: street, fuzz: 10 }) || H.actors(1, { near: street });
      if (!child) return;
      const adult = H.actors(1, { exclude: child, near: street, fuzz: 12 });
      if (!adult) return;
      const parent = H.actors(1, { exclude: [...child, ...adult], near: street, fuzz: 20 });
      if (!parent) return;
      const home = H.nearestHouse(child[0].root.position) || H.randomHouse();
      if (!home) return;
      const yaw = home.yaw || 0;
      const tx = Math.cos(yaw), tz = -Math.sin(yaw);
      const childSpot = geo.snap({ x: home.door.x + tx * 0.9, z: home.door.z + tz * 0.9 }, 2.5) || home.door;
      const C = child[0], A = adult[0], P = parent[0];

      // the child is alone in the crowd and starting to cry
      yield H.walk(C, street);
      H.pose(C, 'idle');
      yield H.wait(0.45);
      H.pose(C, 'jump');
      yield H.wait(0.7);
      H.pose(C, 'idle');

      // a stranger kneels down to keep them calm
      H.react(A, 'startle');
      yield H.walk(A, { x: C.x + 0.75, z: C.z + 0.45 }, { tol: 0.5 });
      H.face(A, C);
      H.pose(A, 'kneel');
      H.pose(C, 'reach');
      yield H.wait(0.9);
      H.pose(C, 'idle');

      // the parent comes out of the house with a lantern, calling down the street
      const lantern = yield H.fetchFromDoor(P, () => kit.tool.lantern(), { house: home, hand: 'A' });
      H.pose(P, 'point');
      yield H.walk(P, { x: C.x + 1.0, z: C.z + 0.7 }, { run: true, travelPose: 'carry' });
      H.react(P, 'notice');
      yield H.wait(0.35);

      // reunion
      H.pose(C, 'cheer');
      H.pose(P, 'kneel');
      H.pose(A, 'idle');
      yield H.wait(1.3);
      H.pose(C, 'idle');
      H.pose(P, 'idle');

      // thanks all round
      H.face(P, A);
      H.face(A, P);
      H.pose(A, 'bow');
      H.pose(P, 'bow');
      yield H.wait(1.1);
      H.pose(A, 'idle');
      H.pose(P, 'idle');

      // the two of them head for their own doorstep
      yield H.walkAll([[P, home.door], [C, childSpot]], { tol: 0.6 });
      H.face(P, C);
      H.pose(P, 'reach');
      H.pose(C, 'reach');
      yield H.wait(0.7);

      // the lantern is put away inside, then the parent is straight back out to the child
      yield H.returnToOrigin(P, lantern);
      yield H.walk(P, { x: C.x + 0.55, z: C.z + 0.25 }, { tol: 0.5 });
      H.face(P, C);
      H.pose(P, 'reach');
      yield H.wait(0.6);
      H.pose(P, 'idle');
      H.pose(C, 'idle');
    },
  });

  // ---- #55: fallenFromLadder - the painter fetches the real extension ladder out of the house door, stages it,
  // climbs two rungs, slips and tumbles (smooth H.ease to street level), is carried to the doctor's door and
  // helped inside; while that happens a helper carries the fallen ladder back into the house door.
  R.scenario({
    id: 'fallenFromLadder', cat: 'emergency', maxDur: 300, cooldown: 500, watch: 1.3, dormant: 0,
    weight: (c) => (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const house = H.randomHouse();
      if (!house) return;
      const painter = H.actors(1, { near: { x: house.p.x, z: house.p.z }, fuzz: 10 });
      if (!painter) return;
      const helpers = H.actors(2, { exclude: painter, near: { x: house.p.x, z: house.p.z }, fuzz: 15, min: 2 });
      if (!helpers) return;
      const P = painter[0];
      const yaw = house.yaw || 0;
      const ox = Math.sin(yaw), oz = Math.cos(yaw);
      const tx = Math.cos(yaw), tz = -Math.sin(yaw);
      const ladderPt = geo.snap({ x: house.door.x + tx * 1.1, z: house.door.z + tz * 1.1 }, 3) || house.door;
      const standPt = geo.snap({ x: house.door.x + ox * 1.15, z: house.door.z + oz * 1.15 }, 2.5) || ladderPt;

      // the painter carries the extension ladder out of the house door himself and sets it against the wall,
      // outside the front wall tangent (never inside the footprint)
      const ladCarry = yield H.fetchFromDoor(P, () => kit.tool.ladder(), { house, hand: 'both' });
      const lad = yield H.stageProp(P, ladCarry, ladderPt, { stagedMesh: kit.ladder(2.3), yaw: yaw + Math.PI });

      // Fetch a stocked paint can in a second trip; draw its real brush and dip before painting the trim.
      const paintCarry = yield H.fetchFromDoor(P, () => kit.tool.paintPot(), { house, hand: 'A' });
      const paintCan = yield H.stageProp(P, paintCarry, standPt, { yaw });
      const brush = H.item(P, kit.tool.paintbrush(), 'A', {
        origin: 'carried', fromWorld: paintCan.getWorldPosition(new H.THREE.Vector3()), dur: 0.3,
      });
      yield H.wait(0.32);
      H.pose(P, 'crouch');
      H.work(P, { x: paintCan.position.x, y: paintCan.position.y + 0.18, z: paintCan.position.z }, { kind: 'dip', rate: 2.5 });
      yield H.wait(0.8);
      H.stopWork(P);

      // two rungs up, painting the trim with the brush carried from the can
      yield H.climbLadder(P, ladderPt, 0.55, { yaw: yaw + Math.PI, dur: 0.9 });
      H.face(P, house.p || house.door);
      H.pose(P, 'reach');
      H.work(P, { x: house.door.x, y: 1.72, z: house.door.z }, { kind: 'paint', mode: 'vertical', rate: 2.8, amp: 0.05 });
      yield H.wait(1.5);
      H.stopWork(P);
      yield H.descendLadder(P, standPt);
      yield H.packInto(P, paintCan);
      // With the brush safely in its can, climb back up to inspect the fresh paint.
      yield H.climbLadder(P, ladderPt, 0.55, { yaw: yaw + Math.PI, dur: 0.9 });
      H.pose(P, 'reach');
      yield H.wait(0.4);

      // the foot of the ladder skates out on the cobbles
      H.pose(P, 'jump');
      H.kick(ladderPt.x, ladderPt.z, 2, '#e6dfd2');
      const fallPt = geo.snap({ x: ladderPt.x - tx * 0.6, z: ladderPt.z - tz * 0.6 }, 2) || ladderPt;
      yield H.ease(P, { x: fallPt.x, y: geo.streetY, z: fallPt.z }, 0.5, { maxSpeed: 2.0 });
      P.__onLadder = false;
      H.pose(P, 'collapsed');
      yield H.wait(0.4);
      H.pose(P, 'lie');
      yield H.wait(0.4);

      // helpers rush over together
      for (const h of helpers) H.react(h, 'startle');
      yield H.walkAll(helpers.map((h, i) => [h, { x: fallPt.x + (i ? 0.9 : -0.9), z: fallPt.z + 0.5 }]), { tol: 0.6 });
      const nearHelpers = helpers.filter((h) => H.dist(h.root.position, P.root.position) <= 2.6);
      if (!nearHelpers.length) {
        // nobody reached him: he picks himself up and takes his paint gear and ladder back inside
        H.pose(P, 'standUp');
        yield H.wait(0.6);
        H.pose(P, 'idle');
        yield H.returnToOrigin(P, paintCan);
        yield H.returnToOrigin(P, lad, { kind: 'door', house });
        return;
      }
      for (const h of nearHelpers) H.face(h, P);
      yield H.wait(0.5);

      // smoothly lift the painter between the arrived helpers and carry them continuously with a clamped
      // per-tick speed (never teleporting)
      for (const h of nearHelpers) H.pose(h, 'lift');
      H.pose(P, 'lie');
      const liftX = nearHelpers.reduce((s, h) => s + h.x, 0) / nearHelpers.length;
      const liftZ = nearHelpers.reduce((s, h) => s + h.z, 0) / nearHelpers.length;
      yield H.ease(P, { x: liftX, y: 0.35, z: liftZ }, 0.5, { keepRide: true, maxSpeed: 2.2 });

      // carried to the doctor's house — never the house the ladder came from, so no doorway pile-ups
      const doctorHouse = spareDoor(H, { x: house.p.x + 10, z: house.p.z }, house) || house;
      let carrying = true;
      H.each((dt) => {
        if (!carrying) return true;
        let mx, mz;
        if (nearHelpers.length >= 2 && H.dist(nearHelpers[0].root.position, nearHelpers[1].root.position) <= 3.2) {
          mx = (nearHelpers[0].x + nearHelpers[1].x) * 0.5;
          mz = (nearHelpers[0].z + nearHelpers[1].z) * 0.5;
        } else {
          // If helpers split around an obstacle, track the closer arrived helper so the painter is never flung across a wall
          const lead = nearHelpers.reduce((best, h) => (H.dist(h.root.position, P.root.position) < H.dist(best.root.position, P.root.position) ? h : best), nearHelpers[0]);
          mx = lead.x; mz = lead.z;
        }
        const dx = mx - P.root.position.x, dz = mz - P.root.position.z;
        const d = Math.hypot(dx, dz);
        const maxStep = 2.4 * dt;
        if (d > 1e-4) {
          const step = Math.min(d, maxStep);
          P.root.position.x += (dx / d) * step;
          P.root.position.z += (dz / d) * step;
        }
        const dy = 0.35 - P.root.position.y;
        P.root.position.y += Math.sign(dy) * Math.min(Math.abs(dy), 1.5 * dt);
        return false;
      });
      yield H.walkAll(nearHelpers.map((h, i) => [h, { x: doctorHouse.door.x + (i ? -0.7 : 0.7), z: doctorHouse.door.z + 0.7 }]), { tol: 0.6 });
      carrying = false;

      // lower onto the doorstep (H.ease scales duration by distance if trailing), then rest indoors
      const arrivedNearDoor = H.dist(P.root.position, doctorHouse.door) <= 2.6;
      const lowerTo = arrivedNearDoor ? { x: doctorHouse.door.x, y: geo.streetY, z: doctorHouse.door.z } : { x: P.x, y: geo.streetY, z: P.z };
      yield H.ease(P, lowerTo, 0.5, { maxSpeed: 2.2 });
      for (const h of helpers) H.pose(h, 'idle');
      H.pose(P, 'idle');
      yield H.door(P, doctorHouse).enter();

      // while the painter is being seen to, one helper stows the paint can (brush inside) and ladder
      const ladderHand = nearHelpers[0];
      yield [
        H.sub(function* () {
          yield H.returnToOrigin(ladderHand, paintCan);
          yield H.returnToOrigin(ladderHand, lad, { kind: 'door', house });
        }),
        H.sub(function* () {
          yield H.wait(2.2);
          yield H.door(P, doctorHouse).exit();
        }),
      ];
      H.pose(P, 'idle');
      for (const h of helpers) H.pose(h, 'idle');
    },
  });

  // ---- #56: iceCrack - someone goes through the pond ice; the rescuer runs to the nearest stand for the real
  // rescue plank, lays it across the broken edge, hauls them out and carries the plank back to the stand.
  R.scenario({
    id: 'iceCrack', cat: 'emergency', maxDur: 210, cooldown: 500, watch: 1, dormant: 0.3,
    weight: (c) => (c.snowy && c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const pond = geo.pond || { x: 0, z: -30 };
      const person = H.actors(1, { near: pond, fuzz: 6 });
      if (!person) return;
      const rescuer = H.actors(1, { exclude: person, near: pond, fuzz: 15 });
      if (!rescuer) return;
      const stand = H.supplyStand(pond);
      const P = person[0], R2 = rescuer[0];

      // out onto the ice
      yield H.walk(P, pond);
      H.pose(P, 'idle');
      yield H.wait(0.5);

      // the sheet gives way
      H.kick(P.x, P.z, 3);
      H.puff(P.x, 0.4, P.z, { color: '#e8f4f8', size: 0.4, grow: 2.1, life: 1.4, vy: 1.9, opacity: 0.6 });
      H.pose(P, 'jump');
      yield H.wait(0.25);
      H.pose(P, 'hurt');
      yield H.ease(P, { x: P.x, y: geo.streetY - 0.26, z: P.z }, 0.45, { keepRide: true, maxSpeedY: 1.2 });
      H.pose(P, 'reach');
      yield H.wait(0.35);

      // a passer-by runs for the rescue plank at the stall
      H.react(R2, 'startle');
      H.pose(R2, 'point');
      yield H.wait(0.3);
      const plankCarry = yield H.fetchFromStand(R2, () => kit.tool.plankCarry(1.6), { stand, hand: 'both', speed: 1.5 });

      // laid out across the broken edge, one end at the rescuer's boots
      const bankPt = geo.snap({ x: P.x + 1.5, z: P.z + 0.7 }, 3) || { x: P.x + 1.5, z: P.z + 0.7 };
      const plank = yield H.stageProp(R2, plankCarry, bankPt, {
        stagedMesh: kit.plank(1.7),
        yaw: Math.atan2(P.x - bankPt.x, P.z - bankPt.z),
      });

      H.face(R2, P);
      H.pose(R2, 'kneel');
      yield H.wait(0.5);
      H.pose(P, 'reach');
      yield H.wait(0.6);

      // hauled up over the lip onto solid ground
      H.pose(R2, 'lift');
      yield H.ease(P, { x: bankPt.x + 0.35, y: geo.streetY, z: bankPt.z + 0.35 }, 0.9, { maxSpeed: 2.0, maxSpeedY: 1.2 });
      H.pose(P, 'crouch');
      yield H.wait(0.5);
      H.pose(P, 'standUp');
      yield H.wait(0.7);
      H.pose(P, 'idle');
      H.pose(R2, 'idle');

      // both shiver on the bank, catching their breath
      H.face(P, R2);
      H.face(R2, P);
      yield H.wait(0.6);
      H.pose(P, 'idle');
      H.pose(R2, 'idle');

      // the plank goes back to the stall it came from
      const picked = yield H.pickupProp(R2, plank, { hand: 'both', carryMesh: kit.tool.plankCarry(1.6) });
      yield H.returnToOrigin(R2, picked);
    },
  });

  // ---- #57: dogSnatch - a villager gets a real loaf from the market stand; a real terrier runs in from the
  // left off-screen edge, snatches it out of their hand and carries it clean off the right edge.
  R.scenario({
    id: 'dogSnatch', cat: 'emergency', maxDur: 155, cooldown: 350, watch: 0.8, dormant: 0.5,
    weight: (c) => (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -20, z1: 8 });
      const person = H.actors(1, { near: street, fuzz: 10 });
      if (!person) return;
      const P = person[0];
      const stand = H.supplyStand(street);

      // a fresh loaf from the stall, carried out into the street
      const loafCarry = yield H.fetchFromStand(P, () => kit.tool.picnicLoaf(), { stand, hand: 'A' });
      yield H.walk(P, street, { tol: 0.5, travelPose: 'carry' });
      H.pose(P, 'idle');
      yield H.wait(0.4);
      H.pose(P, 'reach');
      yield H.wait(0.5);
      H.pose(P, 'idle');

      // a terrier comes pelting in from beyond the left edge
      const entry = H.offscreenPt('left');
      const dog = H.prop(kit.dog(), { at: entry, yaw: Math.PI * 0.5, origin: 'offscreen' });
      let gait = 0;
      const bound = (dt) => {
        gait += dt * 13;
        dog.position.y = geo.streetY + Math.abs(Math.sin(gait)) * 0.05;
      };
      yield H.drive(dog, [entry, { x: street.x - 5.5, z: street.z + 2.4 }, { x: P.x - 1.0, z: P.z + 0.15 }], { speed: 3.4, onStep: bound });

      H.react(P, 'startle');
      H.pose(P, 'dodgeL');
      H.kick(P.x, P.z, 2, '#e9dfc8');
      yield H.wait(0.3);

      // SNATCH: the loaf leaves the hand straight into the terrier's jaws
      const loaf = loafCarry.prop;
      H.item(P, null, 'A', { instant: true });
      dog.add(loaf);
      loaf.position.set(0, 0.33, 0.44);
      loaf.rotation.set(0, 0, 0.2);
      H.puff(P.x, 0.62, P.z, { color: '#e9dfc8', size: 0.08, grow: 1.0, life: 0.5, vy: 0.4, opacity: 0.5 });
      yield H.wait(0.25);

      H.pose(P, 'point');
      yield H.wait(0.2);

      // the dog bolts for the far edge, the villager gives chase
      const exitPt = H.offscreenPt('right');
      const midPt = { x: (dog.position.x + exitPt.x) * 0.5, z: street.z + 4.5 };
      yield [
        H.drive(dog, [dog.position.clone(), midPt, exitPt], { speed: 4.2, onStep: bound }),
        H.walk(P, { x: street.x + 8, z: street.z + 2.0 }, { run: true }),
      ];

      // no catching that terrier — hands on knees, then a shrug and a laugh
      H.pose(P, 'crouch');
      yield H.wait(0.8);
      H.pose(P, 'dodgeR');
      yield H.wait(0.5);
      H.pose(P, 'idle');

      // the dog is clean off the street with the loaf: let it go there
      loaf.parent?.remove(loaf);
      loaf.position.copy(dog.position);
      H.drop(loaf, { returned: true });
      H.drop(dog, { returned: true });
    },
  });

  // ---- #58: frozenPump - two workers fetch a hammer and a bucket from two different house doors in parallel,
  // chip the ice off the pump, get drenched when it bursts, then carry both tools back inside.
  R.scenario({
    id: 'frozenPump', cat: 'emergency', maxDur: 225, cooldown: 500, watch: 1, dormant: 0.3,
    weight: (c) => (c.snowy && c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -15, z1: 8 });
      const workers = H.actors(2, { near: street, fuzz: 10, min: 2 });
      if (!workers) return;
      const [a, b] = workers;
      const houseA = H.nearestHouse(street) || H.randomHouse();
      if (!houseA) return;
      const houseB = spareDoor(H, { x: street.x + 5.5, z: street.z }, houseA) || houseA;

      // A stocked toolbox out of one door, bucket out of another, both at once.
      const [toolboxCarry, bucketCarry] = yield [
        H.fetchFromDoor(a, () => kit.tool.toolbox(), { house: houseA, hand: 'A' }),
        H.fetchFromDoor(b, () => kit.tool.bucket(), { house: houseB, hand: 'A' }),
      ];

      yield H.walkAll([
        [a, { x: street.x - 0.65, z: street.z + 0.35 }],
        [b, { x: street.x + 0.75, z: street.z + 0.3 }],
      ], { tol: 0.5, travelPose: 'carry' });
      const toolbox = yield H.stageProp(a, toolboxCarry, { x: street.x - 0.85, z: street.z + 0.4 });
      const hammer = H.item(a, kit.tool.hammer(), 'A', {
        origin: 'carried', fromWorld: toolbox.getWorldPosition(new H.THREE.Vector3()), dur: 0.3,
      });
      yield H.wait(0.32);
      H.face(a, street);
      H.face(b, street);
      yield H.wait(0.3);

      // hammer the ice off the pump head
      H.pose(a, 'hammer');
      H.pose(b, 'watch');
      H.work(a, { x: street.x, y: 0.62, z: street.z }, {
        kind: 'hammer', rate: 5.2,
        onStrike: (p) => H.puff(p.x, p.y + 0.05, p.z, { color: '#dce9f2', size: 0.07, grow: 1.0, life: 0.5, vy: 0.35, opacity: 0.6 }),
      });
      yield H.wait(3.4);
      H.stopWork(a);
      yield H.packInto(a, toolbox);
      H.pose(a, 'idle');

      // a bucket of water down the head to thaw it
      H.pose(b, 'reach');
      H.work(b, { x: street.x, y: 0.95, z: street.z }, { rate: 3.2, amp: 0.05 });
      H.puff(street.x, 0.98, street.z, { color: '#cfe8ff', size: 0.09, grow: 1.2, life: 0.7, vy: -0.6, opacity: 0.6 });
      yield H.wait(1.7);
      H.stopWork(b);
      const bucket = yield H.stageProp(b, bucketCarry, { x: street.x + 0.85, z: street.z + 0.4 });

      // it bursts!
      H.puff(street.x, 0.62, street.z, { color: '#e8f4f8', size: 0.55, grow: 3.0, life: 2.2, vy: 2.4, opacity: 0.75 });
      H.kick(street.x, street.z, 5, '#cfe8ff');
      for (const w of workers) {
        H.react(w, 'startle');
        H.pose(w, 'jump');
        yield H.wait(0.18);
      }
      yield H.wait(0.9);
      for (const w of workers) H.pose(w, 'idle');

      // soaked but pleased with themselves — tools back inside their doors
      H.pose(a, 'cheer');
      H.pose(b, 'cheer');
      yield H.wait(0.8);
      H.pose(a, 'idle');
      H.pose(b, 'idle');
      yield [
        H.returnToOrigin(a, toolbox),
        H.returnToOrigin(b, bucket),
      ];
    },
  });

  // ---- #59: lanternSpill - a villager brings a brass lantern out of the nearest door, trips on the cobbles,
  // spills burning oil, stamps the flames out, then picks the lantern up and carries it back inside.
  R.scenario({
    id: 'lanternSpill', cat: 'emergency', maxDur: 140, cooldown: 350, watch: 0.8, dormant: 0.4,
    weight: (c) => (c.night > 0.5 && c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const street = H.streetPt({ z0: -20, z1: 8 });
      const person = H.actors(1, { near: street, fuzz: 10 });
      if (!person) return;
      const P = person[0];
      const home = H.nearestHouse(P.root.position) || H.randomHouse();
      if (!home) return;

      // the lantern comes out of the house with them
      const lanternCarry = yield H.fetchFromDoor(P, () => kit.tool.lantern(), { house: home, hand: 'A' });
      yield H.walk(P, street, { tol: 0.5, travelPose: 'carry' });
      H.pose(P, 'idle');
      yield H.wait(0.35);

      // a cobble turns under the boot
      H.pose(P, 'jump');
      H.kick(P.x, P.z, 2);
      yield H.wait(0.4);

      // the lantern goes down and the oil flares up
      H.pose(P, 'crouch');
      const spillPt = { x: P.x + 0.55, z: P.z + 0.4 };
      const lantern = yield H.stageProp(P, lanternCarry, spillPt, { y: geo.streetY + 0.24, yaw: Math.random() * Math.PI * 2 });
      H.puff(spillPt.x, 0.3, spillPt.z, { color: '#ffaa44', size: 0.4, grow: 2.0, life: 1.5, vy: 1.5, opacity: 0.7 });
      yield H.wait(0.45);

      // the fire creeps a little way across the spill
      H.puff(spillPt.x + 0.45, 0.28, spillPt.z, { color: '#ff9d3a', size: 0.3, grow: 2.0, life: 1.2, vy: 1.4, opacity: 0.6 });
      H.pose(P, 'dodgeL');
      yield H.wait(0.35);

      // stamped out, boot heel first
      H.pose(P, 'kick');
      H.kick(spillPt.x, spillPt.z, 2, '#ffc46a');
      yield H.wait(0.3);
      H.pose(P, 'kick');
      H.kick(spillPt.x + 0.35, spillPt.z, 2, '#ffc46a');
      yield H.wait(0.3);
      H.kick(spillPt.x, spillPt.z, 2, '#8b8f96');
      H.pose(P, 'crouch');
      yield H.wait(0.5);

      // flames are out — retrieve the lantern and carry it back inside
      H.pose(P, 'idle');
      yield H.wait(0.3);
      const picked = yield H.pickupProp(P, lantern, { hand: 'A' });
      yield H.returnToOrigin(P, picked);
    },
  });

  // ---- #60: doctorVisit - the doctor takes the real leather bag out of one house door, knocks at the
  // patient's door, goes inside to tend them, comes back out and carries the bag home.
  R.scenario({
    id: 'doctorVisit', cat: 'emergency', maxDur: 175, cooldown: 400, watch: 0.7, dormant: 0.5,
    weight: (c) => (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const house = H.randomHouse();
      if (!house) return;
      const doctor = H.actors(1, { near: house.door, fuzz: 10 });
      if (!doctor) return;
      const D = doctor[0];
      const bagHouse = spareDoor(H, house.door, house) || house;

      // bag out of its own house door
      const bagCarry = yield H.fetchFromDoor(D, () => kit.tool.doctorBag(), { house: bagHouse, hand: 'A' });

      // strides to the patient's door along the street outside it
      const yaw = house.yaw || 0;
      const callPt = geo.snap({ x: house.door.x + Math.sin(yaw) * 3.2 + Math.cos(yaw) * 0.4, z: house.door.z + Math.cos(yaw) * 3.2 - Math.sin(yaw) * 0.4 }, 4) || house.door;
      yield H.walk(D, callPt, { tol: 0.6, travelPose: 'carry' });
      yield H.wait(0.25);
      yield H.walk(D, house.door, { tol: 0.45, travelPose: 'carry' });

      // knocks, is let in, tends the patient, and comes back out
      H.face(D, house.p || house.door);
      H.pose(D, 'point');
      yield H.wait(0.9);
      yield H.door(D, house).enter();
      yield H.wait(2.6 + Math.random() * 1.4);
      yield H.door(D, house).exit();
      H.pose(D, 'idle');
      yield H.wait(0.5);
      H.pose(D, 'bow');
      yield H.wait(0.7);
      H.pose(D, 'idle');

      // steps back out onto the street and carries the bag home to its own door
      yield H.walk(D, callPt, { tol: 0.6, travelPose: 'carry' });
      yield H.returnToOrigin(D, bagCarry);
    },
  });
}
