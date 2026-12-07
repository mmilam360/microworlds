// TRANSPORT - bikes, carts, rides, sleds, boats. Themes: the cyclist is at the frame and central; the motion is visible and playful.
import * as THREE from 'three';
import { rbox, cyl, ball, pick, rnd, lerp } from '../shapes.js';

export default function register(R) {
  const { kit, geo } = R;

  // ---- bicycleRide: A villager rides a classic safety bicycle down the street and around the plaza
  R.scenario({
    id: 'bicycleRide', cat: 'transport', maxDur: 110, cooldown: 480,
    watch: 1.4, dormant: 0.15,
    weight: (c) => (c.night > 0.6 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      // Build the bike
      const makeBike = () => {
        const g = new THREE.Group();
        // frame: two triangles of tubing
        const frameColor = '#5a4a3a';
        g.add(makeTube(0.04, 1.6, frameColor, 0, 0.5, 0, 0, 0.3, 0)); // top tube
        g.add(makeTube(0.04, 1.6, frameColor, 0, 0.1, 0, 0, -0.3, 0)); // down tube
        g.add(makeTube(0.04, 0.6, frameColor, -0.6, 0.5, 0, 0.5, 0.0, 0)); // seat stays (left-ish)
        g.add(makeTube(0.04, 0.6, frameColor, 0.6, 0.5, 0, 0.5, 0.0, 0)); // seat stays (right-ish)
        // seat: a small brown saddle on top
        const seat = rbox(0.3, 0.08, 0.15, '#8a6440', { r: 0.02 });
        seat.position.set(0, 0.5, 0);
        g.add(seat);
        // handlebars: simple stem and bars
        const handlebarH = cyl(0.025, 0.025, 0.4, frameColor, 6);
        handlebarH.position.set(0, 0.5, -0.65);
        handlebarH.rotation.z = 0.2;
        g.add(handlebarH);
        const bars = rbox(0.6, 0.04, 0.05, frameColor, { r: 0.01 });
        bars.position.set(0, 0.72, -0.65);
        g.add(bars);
        // wheels: front and rear, both spun via userData.spin
        const wheel1 = kit.wheel(0.35, '#6f4e30');
        wheel1.position.set(0, 0.35, -0.8);
        wheel1.userData.spin = true;
        g.add(wheel1);
        const wheel2 = kit.wheel(0.35, '#6f4e30');
        wheel2.position.set(0, 0.35, 0.8);
        wheel2.userData.spin = true;
        g.add(wheel2);
        g.userData.wheels = [wheel1, wheel2];
        return g;
      };

      const makeTube = (r, len, color, x0, y0, z0, x1, y1, z1) => {
        const start = { x: x0, y: y0, z: z0 };
        const end = { x: x1, y: y1, z: z1 };
        const dist = Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z);
        const tube = cyl(r, r, dist, color, 8);
        tube.position.set((start.x + end.x) / 2, (start.y + end.y) / 2, (start.z + end.z) / 2);
        const targetDir = new THREE.Vector3(end.x - start.x, end.y - start.y, end.z - start.z).normalize();
        tube.lookAt(end.x, end.y, end.z);
        return tube;
      };

      // Claim a free rider and some bystanders
      const rider = H.actors(1, { near: H.geo.plazaPt, fuzz: 15 });
      if (!rider) return;
      const ch = rider[0];
      const kids = H.actors(Math.random() < 0.6 ? 2 : 1, { kid: true, near: H.geo.plazaPt, fuzz: 20, min: 0 });
      const bystander = H.actors(Math.random() < 0.4 ? 1 : 0, { near: H.geo.plazaPt, fuzz: 15, min: 0 });

      // Create the bike prop
      const bike = H.prop(makeBike(), { at: { x: -1.5, z: 10 }, yaw: 0 });

      // Walk the rider to the bike start
      yield H.walk(ch, { x: -1.5, z: 10 }, { tol: 0.3 });
      H.face(ch, { x: 0, z: -20 });

      // Smoothly mount onto the saddle (never snap +0.70 m vertically)
      H.pose(ch, 'ride');
      const riderBaseY = ch.root.position.y;
      yield H.ease(ch, { x: -1.5, y: 0.75, z: 10 }, 0.45, { keepRide: true });

      // Path: down the street then loop the plaza (skirting the bonfire cleanly)
      const path = [
        { x: -1.5, z: 10 },
        { x: -2.2, z: -6 },
        { x: 2.0, z: -15 },
        { x: 2.5, z: -25 },
        { x: 1.0, z: -35 },
        { x: -2.0, z: -35 },
        { x: -2.5, z: -20 },
        { x: -2.2, z: -8 },
        { x: -1.5, z: -2 },
      ];

      let pathIdx = 0;
      let distToNext = 0;
      let currentSpeed = 1.85;
      let wobble = 0;

      // Animation loop: move rider + bike in sync, spin wheels, slight lean into turns
      const driveHook = H.each((dt, t) => {
        if (pathIdx >= path.length - 1) return true; // done (avoid wrap-back teleport to path[0])

        const current = path[pathIdx];
        const next = path[pathIdx + 1];
        const dir = new THREE.Vector3(next.x - current.x, 0, next.z - current.z);
        const dist = dir.length();
        if (dist < 0.1) { pathIdx++; return false; }

        distToNext += currentSpeed * dt;
        if (distToNext > dist) {
          distToNext -= dist;
          pathIdx++;
          if (pathIdx >= path.length - 1) return true;
          return false;
        }

        const t_ = distToNext / dist;
        const pos = new THREE.Vector3(
          current.x + (next.x - current.x) * t_,
          0,
          current.z + (next.z - current.z) * t_
        );

        // Yaw toward next point
        const yaw = Math.atan2(next.x - current.x, next.z - current.z);
        bike.position.copy(pos);
        bike.rotation.y = yaw;
        ch.root.position.set(pos.x, 0.75, pos.z);
        ch.root.rotation.y = yaw;

        // Slight wobble/lean into turns
        wobble = Math.sin(t * 3) * 0.08;
        ch.root.rotation.z = wobble;

        // Spin wheels
        for (const wheel of bike.userData.wheels) {
          wheel.rotation.x += (currentSpeed * dt * 8) % (Math.PI * 2);
        }

        // Kids wave if they're watching
        if (kids && t < 3) {
          for (const kid of kids) {
            if (Math.random() < 0.3) H.pose(kid, 'wave');
          }
        }

        return false;
      });

      yield driveHook;

      // Smoothly dismount off saddle onto ground before walking away
      yield H.ease(ch, { x: ch.root.position.x + 0.45, y: riderBaseY, z: ch.root.position.z }, 0.45, { rotZ: 0 });
      H.pose(ch, 'idle');
      yield H.walk(ch, { x: ch.root.position.x + 1.8, z: ch.root.position.z + 1.8 }, { tol: 0.4 });
      H.drop(bike);
    },
  });

  // ---- sleighPass: Two villagers pull a horse-less sleigh down the street
  R.scenario({
    id: 'sleighPass', cat: 'transport', maxDur: 150, cooldown: 500,
    watch: 1.1, dormant: 0.2,
    weight: (c) => (c.night > 0.6 || c.precipI < 0.3 ? 0 : 1) * (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const pullers = H.actors(2, { near: H.geo.plazaPt, fuzz: 20 });
      if (!pullers) return;
      const [a, b] = pullers;

      // Build a simple sleigh
      const makeSleigh = () => {
        const g = new THREE.Group();
        const bed = rbox(1.2, 0.3, 1.8, '#d4a574', { r: 0.05 });
        bed.position.y = 0.25;
        g.add(bed);
        const runner1 = rbox(0.08, 0.08, 1.8, '#5a4a3a', { r: 0.02 });
        runner1.position.set(-0.6, 0.1, 0);
        g.add(runner1);
        const runner2 = rbox(0.08, 0.08, 1.8, '#5a4a3a', { r: 0.02 });
        runner2.position.set(0.6, 0.1, 0);
        g.add(runner2);
        return g;
      };

      const sleigh = H.prop(makeSleigh(), { at: { x: -2.5, z: 15 }, yaw: 0 });

      // Walk both pullers to the start, then drive the sleigh and have them follow
      yield H.walkAll([[a, { x: -2.0, z: 15 }], [b, { x: -3.0, z: 15 }]]);

      // Drive the sleigh down the street
      const sleigyPath = [
        { x: -2.5, z: 15 },
        { x: 0, z: -5 },
        { x: 2.0, z: -30 },
        { x: 1.0, z: -50 },
      ];

      yield H.drive(sleigh, sleigyPath, { speed: 1.0 });
      H.drop(sleigh);

      // Ensure both are released and idle
      H.pose(a, 'idle');
      H.pose(b, 'idle');
      // Walk away
      yield H.walk(a, { x: a.root.position.x + 1, z: a.root.position.z - 1 }, { tol: 0.3 });
      yield H.walk(b, { x: b.root.position.x + 1, z: b.root.position.z - 1 }, { tol: 0.3 });
    },
  });

  // ---- handcartDelivery: A villager pushes a hand cart with barrels
  R.scenario({
    id: 'handcartDelivery', cat: 'transport', maxDur: 115, cooldown: 480,
    watch: 1.0, dormant: 0.1,
    weight: (c) => (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const pusher = H.actors(1, { near: { x: -1.0, z: 12 }, fuzz: 8 });
      if (!pusher) return;
      const ch = pusher[0];

      const cart = H.prop(kit.cart(), { at: { x: -1.0, z: 12 }, yaw: 0 });
      cart.add(kit.barrel());
      cart.children[0].position.set(0, 0.6, -0.2);

      const path = [
        { x: -1.0, z: 12 },
        { x: 0.5, z: -10 },
        { x: 1.5, z: -25 },
      ];

      // Walk the pusher to the first point, then drive the cart
      yield H.walk(ch, path[0], { tol: 0.3 });
      
      // Drive the cart along the path
      yield H.drive(cart, path, { speed: 0.9 });
      H.drop(cart);

      // Walk away
      yield H.walk(ch, { x: ch.root.position.x + 1, z: ch.root.position.z - 2 }, { tol: 0.3 });
    },
  });

  // ---- wheelbarrowSnow: A villager moves snow out of the plaza with a wheelbarrow
  R.scenario({
    id: 'wheelbarrowSnow', cat: 'transport', maxDur: 100, cooldown: 520,
    watch: 1.2, dormant: 0.08,
    weight: (c) => (c.snowy ? 1 : 0) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const worker = H.actors(1, { near: H.geo.plazaPt, fuzz: 10 });
      if (!worker) return;
      const ch = worker[0];

      // Build a wheelbarrow (single wheel in front, two handles)
      const makeBarrow = () => {
        const g = new THREE.Group();
        const bucket = rbox(0.6, 0.35, 0.9, '#8a7560', { r: 0.04 });
        bucket.position.set(0, 0.25, 0);
        g.add(bucket);
        const wheel = kit.wheel(0.25, '#6f4e30');
        wheel.position.set(0, 0.25, 0.5);
        wheel.userData.spin = true;
        g.add(wheel);
        const handle1 = rbox(0.04, 0.04, 0.8, '#6f4e30', { r: 0.01 });
        handle1.position.set(-0.25, 0.6, -0.3);
        g.add(handle1);
        const handle2 = rbox(0.04, 0.04, 0.8, '#6f4e30', { r: 0.01 });
        handle2.position.set(0.25, 0.6, -0.3);
        g.add(handle2);
        return g;
      };

      const wheelbarrow = H.prop(makeBarrow(), { at: { x: -1.0, z: -8 }, yaw: 0 });
      wheelbarrow.add(kit.snowPile(0.4, 0.3));
      wheelbarrow.children[0].position.set(0, 0.5, 0);

      const path = [
        { x: -1.0, z: -8 },
        { x: 0.5, z: -15 },
        { x: 2.0, z: -30 },
        { x: 2.5, z: -40 },
      ];

      yield H.walk(ch, path[0], { tol: 0.3 });
      yield H.drive(wheelbarrow, path, { speed: 0.7 });
      H.drop(wheelbarrow);
    },
  });

  // ---- ponyRide: A child rides on a pony prop
  R.scenario({
    id: 'ponyRide', cat: 'transport', maxDur: 110, cooldown: 450,
    watch: 1.3, dormant: 0.1,
    weight: (c) => (c.free >= 1 && Math.random() < 0.5 ? 1 : 0),
    *run(H, c) {
      const kid = H.actors(1, { kid: true, near: { x: -0.5, z: -5 }, fuzz: 6 });
      if (!kid) return;
      const ch = kid[0];

      // Simple pony: a brown mass with stubby legs
      const makePony = () => {
        const g = new THREE.Group();
        const body = ball(0.5, '#8b6f47', { ws: 16, hs: 12 });
        body.scale.set(1.2, 0.8, 1.6);
        body.position.y = 0.4;
        g.add(body);
        for (const [x, z] of [[-0.3, -0.4], [0.3, -0.4], [-0.3, 0.4], [0.3, 0.4]]) {
          const leg = cyl(0.08, 0.08, 0.4, '#6f5035', 8);
          leg.position.set(x, 0.2, z);
          g.add(leg);
        }
        const head = ball(0.25, '#8b6f47', { ws: 12, hs: 10 });
        head.position.set(0, 0.5, -0.6);
        g.add(head);
        return g;
      };

      // Walk kid to the pony (on the clear west side of the plaza, well clear of the bonfire at (0.5, -6)) and smoothly mount
      const ponyStart = { x: -2.6, z: -4.5 };
      const pony = H.prop(makePony(), { at: ponyStart, yaw: 0 });

      yield H.walk(ch, ponyStart, { tol: 0.3 });
      const baseY = ch.root.position.y;
      H.pose(ch, 'ride');
      yield H.ease(ch, { x: ponyStart.x, y: 0.75, z: ponyStart.z }, 0.45, { keepRide: true });

      // Pony walk loop (skirting bonfire cleanly; segment-local clock prevents multi-meter teleports)
      const path = [
        ponyStart,
        { x: -2.4, z: -15 },
        { x: 2.0, z: -30 },
        { x: -2.0, z: -20 },
        { x: -2.6, z: -10 },
      ];

      let idx = 0, segT = 0;
      yield H.each((dt) => {
        if (idx >= path.length - 1) return true;
        const curr = path[idx];
        const next = path[idx + 1];
        const d = Math.hypot(next.x - curr.x, next.z - curr.z);
        const dur = Math.max(0.1, d / 1.45);
        segT += dt;
        const u = Math.min(1, segT / dur);
        const pos = { x: curr.x + (next.x - curr.x) * u, z: curr.z + (next.z - curr.z) * u };
        const yaw = Math.atan2(next.x - curr.x, next.z - curr.z);
        pony.position.set(pos.x, 0.05, pos.z);
        pony.rotation.y = yaw;
        ch.root.position.set(pos.x, 0.75, pos.z);
        ch.root.rotation.y = yaw;
        if (u >= 1) {
          idx++; segT = 0;
          return idx >= path.length - 1;
        }
        return false;
      });

      yield H.ease(ch, { x: ch.root.position.x + 0.45, y: baseY, z: ch.root.position.z }, 0.45);
      H.pose(ch, 'idle');
      yield H.walk(ch, { x: ch.root.position.x + 1, z: ch.root.position.z + 1 }, { tol: 0.3 });
    },
  });

  // ---- velocipede: A villager rides a comic big-wheel bike, wobbles, and falls over (comically, bounces back up)
  R.scenario({
    id: 'velocipede', cat: 'transport', maxDur: 120, cooldown: 500,
    watch: 1.5, dormant: 0.0,
    weight: (c) => (c.night > 0.6 || c.precipI > 0.5 ? 0 : 1) * (c.mood === 'playful' ? 1.5 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const rider = H.actors(1, { near: { x: -2.0, z: 12 }, fuzz: 8 });
      if (!rider) return;
      const ch = rider[0];

      // Big-wheel penny-farthing: huge front, tiny back
      const makeVelocipede = () => {
        const g = new THREE.Group();
        // frame: minimal tubes
        const tube1 = cyl(0.03, 0.03, 1.4, '#5a4a3a', 6);
        tube1.position.y = 0.6;
        g.add(tube1);
        const tube2 = cyl(0.03, 0.03, 0.8, '#5a4a3a', 6);
        tube2.position.set(0, 0.3, 0.5);
        tube2.rotation.z = 0.3;
        g.add(tube2);
        // big front wheel
        const bigWheel = kit.wheel(0.6, '#6f4e30');
        bigWheel.position.set(0, 0.6, -0.9);
        bigWheel.userData.spin = true;
        g.add(bigWheel);
        // tiny back wheel
        const littleWheel = kit.wheel(0.2, '#8a6440');
        littleWheel.position.set(0, 0.2, 0.7);
        littleWheel.userData.spin = true;
        g.add(littleWheel);
        // seat high up
        const seat = rbox(0.25, 0.08, 0.15, '#8a6440', { r: 0.02 });
        seat.position.set(0, 0.9, 0.2);
        g.add(seat);
        g.userData.wheels = [bigWheel, littleWheel];
        return g;
      };

      const bike = H.prop(makeVelocipede(), { at: { x: -2.0, z: 12 }, yaw: 0 });

      yield H.walk(ch, { x: -2.0, z: 12 }, { tol: 0.3 });
      H.pose(ch, 'ride');
      const riderBaseY = ch.root.position.y;
      yield H.ease(ch, { x: -2.0, y: 0.9, z: 12 }, 0.5, { keepRide: true });

      // Ride down the street with exaggerated wobble (skirting the bonfire at (0.5, -6) cleanly)
      const path = [
        { x: -2.0, z: 12 },
        { x: -2.6, z: -6 },
        { x: -1.8, z: -15 },
        { x: 2.0, z: -25 },
        { x: 2.0, z: -40 },
      ];

      let idx = 0, segT = 0;
      let wobbleMult = 1.0;
      yield H.each((dt, t) => {
        if (idx >= path.length - 1) return true;
        const curr = path[idx];
        const next = path[idx + 1];
        const d = Math.hypot(next.x - curr.x, next.z - curr.z);
        const dur = Math.max(0.1, d / 1.85);
        segT += dt;
        const u = Math.min(1, segT / dur);

        const pos = { x: curr.x + (next.x - curr.x) * u, z: curr.z + (next.z - curr.z) * u };
        const yaw = Math.atan2(next.x - curr.x, next.z - curr.z);
        bike.position.set(pos.x, 0.05, pos.z);
        bike.rotation.y = yaw;
        ch.root.position.set(pos.x, 0.9, pos.z);
        ch.root.rotation.y = yaw;

        // Wild wobble
        const wobbleAmt = Math.sin(t * 5 + idx) * 0.15 * wobbleMult;
        ch.root.rotation.z = wobbleAmt;
        bike.rotation.z = wobbleAmt * 0.5;

        // Spin wheels
        for (const wheel of bike.userData.wheels) {
          wheel.rotation.x += (1.85 * dt * 8) % (Math.PI * 2);
        }

        if (u >= 1) {
          idx++; segT = 0;
          if (idx >= path.length - 1) { wobbleMult = 2.0; return true; }
        }
        return false;
      });

      // Wipe-out: smoothly tip and tumble down to the snow, then spring back up
      H.pose(ch, 'fall');
      yield H.ease(ch, { x: ch.root.position.x + 0.5, y: riderBaseY, z: ch.root.position.z }, 0.45, { rotZ: 0.6, keepRide: true });
      yield H.wait(0.6);
      H.kick(ch.root.position.x, ch.root.position.z, 2);
      H.pose(ch, 'idle');
      yield H.ease(ch, { x: ch.root.position.x, y: riderBaseY, z: ch.root.position.z }, 0.35, { rotZ: 0 });
      bike.rotation.z = 0;
      H.drop(bike); // Release the bike

      // Brush off and walk away laughing
      H.pose(ch, 'shrug');
      yield H.wait(0.6);
      H.pose(ch, 'idle');
      yield H.walk(ch, { x: ch.root.position.x + 1.5, z: ch.root.position.z + 2 }, { tol: 0.3 });
    },
  });

  // ---- carriageArrival: A fancy horse carriage prop rolls up to a house; a formal greeting
  R.scenario({
    id: 'carriageArrival', cat: 'transport', maxDur: 100, cooldown: 550,
    watch: 1.4, dormant: 0.05,
    weight: (c) => (c.night > 0.6 ? 0 : 1) * (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const house = H.nearestHouse(H.geo.plazaPt);
      if (!house) return;
      const doorPt = house.door;
      const greeters = H.actors(1, { near: doorPt, fuzz: 10 });
      const guests = H.actors(1, { near: H.geo.plazaPt, fuzz: 20 });
      if (!greeters || !guests) return;
      const greeter = greeters[0];
      const guest = guests[0];

      // Build a fancy carriage
      const makeCarriage = () => {
        const g = new THREE.Group();
        const cabin = rbox(1.0, 0.8, 1.2, '#4a3a2a', { r: 0.05 });
        cabin.position.y = 0.5;
        g.add(cabin);
        const roof = rbox(1.1, 0.15, 1.3, '#5a4a3a', { r: 0.04 });
        roof.position.y = 0.95;
        g.add(roof);
        // wheels
        const wheel1 = kit.wheel(0.4, '#6f4e30');
        wheel1.position.set(-0.5, 0.4, -0.4);
        wheel1.userData.spin = true;
        g.add(wheel1);
        const wheel2 = kit.wheel(0.4, '#6f4e30');
        wheel2.position.set(0.5, 0.4, -0.4);
        wheel2.userData.spin = true;
        g.add(wheel2);
        const wheel3 = kit.wheel(0.4, '#6f4e30');
        wheel3.position.set(-0.5, 0.4, 0.4);
        wheel3.userData.spin = true;
        g.add(wheel3);
        const wheel4 = kit.wheel(0.4, '#6f4e30');
        wheel4.position.set(0.5, 0.4, 0.4);
        wheel4.userData.spin = true;
        g.add(wheel4);
        g.userData.wheels = [wheel1, wheel2, wheel3, wheel4];
        return g;
      };

      const carriageStart = { x: -1.2, z: -95 }; // starts depth-occluded behind the church
      const carriage = H.prop(makeCarriage(), { at: carriageStart, yaw: 0 });
      const stopPt = H.geo.snap({ x: doorPt.x + Math.sin(house.yaw || 0) * 1.4, z: doorPt.z + Math.cos(house.yaw || 0) * 1.4 }, 3) || { x: 0, z: doorPt.z };

      // Carriage rolls smoothly down the main street from behind the church
      yield H.drive(carriage, [carriageStart, { x: -1.2, z: -65 }, { x: 0, z: stopPt.z - 4 }, stopPt], {
        speed: 3.0,
        onStep: (dt) => { for (const wheel of carriage.userData.wheels) wheel.rotation.x += (3.0 * dt * 6) % (Math.PI * 2); },
      });

      // Guest approaches door and greets greeter; greeter welcomes guest inside through the physical door
      yield H.walkAll([[guest, doorPt], [greeter, { x: doorPt.x + 0.6, z: doorPt.z + 0.5 }]]);
      H.face(greeter, guest);
      H.face(guest, greeter);
      H.pose(greeter, 'wave');
      H.pose(guest, 'wave');
      yield H.wait(1.2);
      H.pose(greeter, 'idle');
      H.pose(guest, 'idle');

      // Carriage departs off-screen through the front street gate (z = 26)
      yield H.drive(carriage, [carriage.position.clone(), { x: 1.0, z: 10 }, { x: 1.0, z: 26 }], {
        speed: 3.0,
        onStep: (dt) => { for (const wheel of carriage.userData.wheels) wheel.rotation.x += (3.0 * dt * 6) % (Math.PI * 2); },
      });
      H.drop(carriage);

      // Guest walks away
      yield H.walk(guest, { x: guest.root.position.x + 1.5, z: guest.root.position.z }, { tol: 0.3 });
    },
  });

  // ---- porterTrunks: Two villagers carry a large trunk across the plaza
  R.scenario({
    id: 'porterTrunks', cat: 'transport', maxDur: 120, cooldown: 480,
    watch: 1.0, dormant: 0.1,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const porters = H.actors(2, { near: { x: -1.0, z: -5 }, fuzz: 8 });
      if (!porters) return;
      const [a, b] = porters;

      // Build a large trunk
      const makeTrunk = () => {
        const g = new THREE.Group();
        const box = rbox(0.8, 0.6, 0.6, '#5a4a3a', { r: 0.05 });
        box.position.y = 0.3;
        g.add(box);
        const lid = rbox(0.82, 0.08, 0.62, '#8a6440', { r: 0.04 });
        lid.position.y = 0.6;
        g.add(lid);
        const strap1 = rbox(0.82, 0.04, 0.1, '#6f4e30', { r: 0.01 });
        strap1.position.set(0, 0.35, 0);
        g.add(strap1);
        return g;
      };

      const trunk = H.prop(makeTrunk(), { at: { x: -1.0, z: -5 }, yaw: 0 });

      // Walk both to the trunk and lift
      yield H.walkAll([[a, { x: -1.5, z: -5 }], [b, { x: -0.5, z: -5 }]]);

      H.pose(a, 'lift');
      H.pose(b, 'lift');
      yield H.wait(0.5);

      const path = [
        { x: -1.0, z: -5 },
        { x: 0, z: -20 },
        { x: 2.0, z: -40 },
      ];

      // Drive the trunk along the path
      yield H.drive(trunk, path, { speed: 0.7 });

      H.pose(a, 'idle');
      H.pose(b, 'idle');
    },
  });

  // ---- ropeSwingSled: An adult pulls a train of kids on sleds via a rope
  R.scenario({
    id: 'ropeSwingSled', cat: 'transport', maxDur: 200, cooldown: 520,
    watch: 1.2, dormant: 0.1,
    weight: (c) => (c.snowy && c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const adult = H.actors(1, { near: H.geo.plazaPt, fuzz: 15 });
      const kids = H.actors(Math.random() < 0.6 ? 2 : 1, { kid: true, near: H.geo.plazaPt, fuzz: 20, min: 1 });
      if (!adult || !kids) return;
      const [puller] = adult;

      // Build sleds
      const makeSled = () => {
        const g = new THREE.Group();
        const deck = rbox(0.4, 0.1, 0.5, '#c19a68', { r: 0.03 });
        deck.position.y = 0.1;
        g.add(deck);
        const runner1 = rbox(0.06, 0.06, 0.5, '#5a4a3a', { r: 0.015 });
        runner1.position.set(-0.15, 0.05, 0);
        g.add(runner1);
        const runner2 = rbox(0.06, 0.06, 0.5, '#5a4a3a', { r: 0.015 });
        runner2.position.set(0.15, 0.05, 0);
        g.add(runner2);
        return g;
      };

      const sleds = kids.map((kid, i) => {
        const sled = H.prop(makeSled(), { at: { x: -1.0 - i * 0.6, z: 10 + i * 0.3 }, yaw: 0 });
        return { kid, sled };
      });

      // Walk to start line
      yield H.walk(puller, { x: -0.5, z: 15 }, { tol: 0.3 });
      yield H.walkAll(sleds.map((s) => [s.kid, { x: s.sled.position.x, z: s.sled.position.z }]));

      // Kids sit on sleds
      for (const s of sleds) {
        H.pose(s.kid, 'sit');
      }
      yield H.wait(0.5);

      // Pull the train - build a path, kids follow
      const path = [
        { x: -0.5, z: 15 },
        { x: 0, z: -5 },
        { x: 2.0, z: -30 },
        { x: 2.5, z: -50 },
      ];

      H.pose(puller, 'carry');

      // Drive all sleds along the path together (in parallel)
      const driveOps = sleds.map(s => H.drive(s.sled, path, { speed: 1.1 }));
      yield driveOps;

      // Kids get up and walk away
      for (const s of sleds) {
        H.pose(s.kid, 'idle');
      }
      H.pose(puller, 'idle');
    },
  });

  // ---- boatOnPond: A small rowboat floats on the pond with a rower
  R.scenario({
    id: 'boatOnPond', cat: 'transport', maxDur: 110, cooldown: 550,
    watch: 1.1, dormant: 0.1,
    weight: (c) => (c.free >= 1 && geo.inRect ? 1 : 0),
    *run(H, c) {
      const rower = H.actors(1, { near: H.geo.pond, fuzz: 10 });
      if (!rower) return;
      const ch = rower[0];

      // Build a small rowboat
      const makeBoat = () => {
        const g = new THREE.Group();
        const hull = rbox(0.7, 0.3, 1.2, '#8a6440', { r: 0.04 });
        hull.position.y = 0.15;
        g.add(hull);
        const keel = rbox(0.08, 0.1, 1.2, '#5a4a3a', { r: 0.015 });
        keel.position.y = 0.08;
        g.add(keel);
        const thwart = rbox(0.65, 0.04, 0.1, '#c19a68', { r: 0.01 });
        thwart.position.y = 0.3;
        g.add(thwart);
        return g;
      };

      const shorePt = H.geo.snap({ x: H.geo.pond.x + (H.geo.pond.rx || 3.2) * 0.95, z: H.geo.pond.z }, 3) || { x: H.geo.pond.x + 2.6, z: H.geo.pond.z };
      const boatStart = { x: H.geo.pond.x + Math.min(2.2, (H.geo.pond.rx || 3.0) * 0.65), z: H.geo.pond.z };
      const boat = H.prop(makeBoat(), { at: boatStart, yaw: 0 });

      // Walk to pond shore right beside the boat and smoothly step in
      yield H.walk(ch, shorePt, { tol: 0.35 });
      const baseY = ch.root.position.y;
      H.pose(ch, 'sitChair');
      yield H.ease(ch, { x: boatStart.x, y: 0.3, z: boatStart.z }, 0.65, { keepRide: true });

      // Row in a smooth loop starting and ending at boatStart, carrying the rower IN the boat
      const radius = Math.min(2.1, (H.geo.pond.rx || 3.0) * 0.62);
      const circlePath = [];
      for (let i = 0; i <= 14; i++) {
        const angle = (i / 14) * Math.PI * 2;
        circlePath.push({
          x: H.geo.pond.x + Math.cos(angle) * radius,
          z: H.geo.pond.z + Math.sin(angle) * radius,
        });
      }
      circlePath.push(boatStart);

      yield H.drive(boat, circlePath, {
        raw: true,
        speed: 0.75,
        yawOff: Math.PI / 2,
        onStep: () => {
          ch.root.position.set(boat.position.x, 0.3, boat.position.z);
          ch.root.rotation.y = boat.rotation.y;
        },
      });

      // Smoothly step back onto shore before walking away
      yield H.ease(ch, { x: shorePt.x, y: baseY, z: shorePt.z }, 0.65);
      H.pose(ch, 'idle');
      yield H.walk(ch, { x: shorePt.x + 1.2, z: shorePt.z }, { tol: 0.35 });
      H.drop(boat);
    },
  });
}
