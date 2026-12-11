// TRANSPORT - bikes, carts, rides, sleds, boats. Themes: the cyclist is at the frame and central; the motion is visible and playful.
//
// Physical Conservation of Objects (strict): every vehicle / animal / equipment prop here is either
//   - rolled in from a real off-screen gate (z = 25 front, z = -95 behind the church) and rolled fully back out of frame,
//   - fetched from a real supply stand (market stall / shed) and returned to that exact stand,
//   - fetched through a real house door and carried back inside, or
//   - moored at the real pond shore and secured back on the exact mooring.
// Riders mount/dismount with H.ease only (<= 2.4 m/s horizontal, <= 1.8 m/s vertical), and every
// driven path is a continuous polyline that never wraps back to its first point.
import * as THREE from 'three';
import { rbox, cyl, ball } from '../shapes.js';

export default function register(R) {
  const { kit, geo } = R;
  const V = geo.streetY ?? 0.05;
  const FIRE = geo.fire || { x: 0.5, z: -6 };
  const FRONT_GATE = { x: -1.5, z: 25 };
  const FAR_GATE = { x: -1.2, z: -92 };

  // ------------------------------------------------------------------ shared path / mount helpers

  /** Snap interior waypoints onto open ground (never moves the first or last point, which must match a prop). */
  const route = (H, pts, r = 2.2) => {
    const out = [{ x: pts[0].x, z: pts[0].z }];
    for (let i = 1; i < pts.length; i++) {
      const raw = pts[i];
      const q = (i === pts.length - 1) ? raw : (H.geo.snap({ x: raw.x, z: raw.z }, r) || raw);
      const last = out[out.length - 1];
      if (i === pts.length - 1 || Math.hypot(q.x - last.x, q.z - last.z) > 0.08) out.push({ x: q.x, z: q.z });
    }
    return out.length >= 2 ? out : [{ x: pts[0].x, z: pts[0].z }, { x: pts[0].x + 0.6, z: pts[0].z }];
  };

  /**
   * Continuous polyline driver for a vehicle prop (optionally with a rider glued on top).
   * Position is advanced by at most `speed * dt` along the path each tick, so a 0.05 s frame can
   * never move a visible rider more than 0.12 m. Ends exactly on the final point; never wraps.
   */
  const follow = (H, obj, pts, o = {}) => {
    const speed = o.speed ?? 1.8;
    const rider = o.rider || null;
    const riderY = o.riderY ?? 0;
    const lean = o.lean ?? 0;
    const wheels = obj.userData.wheels || null;
    const wheelR = o.wheelR ?? 0.35;
    obj.position.x = pts[0].x;
    obj.position.z = pts[0].z;
    if (o.yaw != null) obj.rotation.y = o.yaw;
    let i = 1;
    return H.each((dt, t) => {
      let left = speed * dt;
      while (left > 1e-6 && i < pts.length) {
        const tgt = pts[i];
        const dx = tgt.x - obj.position.x, dz = tgt.z - obj.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 1e-5) { obj.position.x = tgt.x; obj.position.z = tgt.z; i++; continue; }
        const step = Math.min(d, left);
        obj.position.x += (dx / d) * step;
        obj.position.z += (dz / d) * step;
        left -= step;
        const want = Math.atan2(dx, dz);
        let da = want - obj.rotation.y;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        obj.rotation.y += da * Math.min(1, dt * 5);
        if (wheels) for (const w of wheels) w.rotation.x += step / wheelR;
        if (step >= d - 1e-6) { obj.position.x = tgt.x; obj.position.z = tgt.z; i++; }
      }
      if (rider) {
        rider.root.position.set(obj.position.x, riderY, obj.position.z);
        rider.root.rotation.y = obj.rotation.y;
        if (lean) rider.root.rotation.z = Math.sin(t * 3.1) * lean;
      }
      return i >= pts.length;
    });
  };

  /** Park a prop-builder exactly at a point. */
  const park = (H, obj, pt, yaw = 0, origin = null) => H.prop(obj, { at: pt, yaw, origin });

  // ------------------------------------------------------------------ prop builders (front is +Z everywhere)
  // Tube between two points, so frames read as real welded steel rather than floating sticks.
  const makeTube = (a, b, r, color) => {
    const A = new THREE.Vector3(a[0], a[1], a[2]), B = new THREE.Vector3(b[0], b[1], b[2]);
    const len = A.distanceTo(B);
    const m = cyl(r, r, len, color, 8);
    m.position.copy(A).lerp(B, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    return m;
  };

  const makeBike = () => {
    const g = new THREE.Group();
    const IRON = '#5a4a3a', SADDLE = '#8a6440';
    const rear = kit.wheel(0.34, '#6f4e30'); rear.position.set(0, 0.34, -0.78); g.add(rear);
    const front = kit.wheel(0.34, '#6f4e30'); front.position.set(0, 0.34, 0.78); g.add(front);
    g.add(makeTube([0, 0.34, 0.02], [0, 0.86, -0.24], 0.028, IRON));   // seat tube
    g.add(makeTube([0, 0.80, -0.22], [0, 0.84, 0.58], 0.028, IRON));   // top tube
    g.add(makeTube([0, 0.34, 0.02], [0, 0.46, 0.60], 0.028, IRON));    // down tube
    g.add(makeTube([0, 0.46, 0.60], [0, 0.86, 0.60], 0.032, IRON));    // head tube
    g.add(makeTube([0, 0.46, 0.60], [0, 0.34, 0.78], 0.022, IRON));    // fork
    g.add(makeTube([0, 0.80, -0.22], [0, 0.34, -0.78], 0.02, IRON));   // seat stay
    g.add(makeTube([0, 0.34, 0.02], [0, 0.34, -0.78], 0.02, IRON));    // chain stay
    const saddle = rbox(0.22, 0.07, 0.3, SADDLE, { r: 0.03 }); saddle.position.set(0, 0.9, -0.28); g.add(saddle);
    const stem = cyl(0.02, 0.02, 0.16, IRON, 6); stem.position.set(0, 0.94, 0.6); g.add(stem);
    const bars = rbox(0.5, 0.035, 0.05, IRON, { r: 0.015 }); bars.position.set(0, 0.99, 0.6); g.add(bars);
    const chain = cyl(0.09, 0.09, 0.02, '#4a4038', 10); chain.rotation.z = Math.PI / 2; chain.position.set(0, 0.34, 0.02); g.add(chain);
    g.userData.wheels = [rear, front];
    return g;
  };

  const makeSleigh = () => {
    const g = new THREE.Group();
    const bed = rbox(1.15, 0.12, 1.9, '#c19a68', { r: 0.04 }); bed.position.y = 0.42; g.add(bed);
    for (const x of [-0.56, 0.56]) { const side = rbox(0.07, 0.34, 1.9, '#9a7048', { r: 0.02 }); side.position.set(x, 0.62, 0); g.add(side); }
    const back = rbox(1.15, 0.4, 0.08, '#9a7048', { r: 0.02 }); back.position.set(0, 0.66, -0.95); g.add(back);
    for (const x of [-0.42, 0.42]) {
      const run = rbox(0.07, 0.09, 2.15, '#6f4e30', { r: 0.02 }); run.position.set(x, 0.12, 0.05); g.add(run);
      const tip = rbox(0.07, 0.26, 0.09, '#6f4e30', { r: 0.02 }); tip.position.set(x, 0.24, 1.08); tip.rotation.x = -0.5; g.add(tip);
      const strut = cyl(0.03, 0.03, 0.34, '#6f4e30', 6); strut.position.set(x, 0.28, -0.6); g.add(strut);
    }
    const blanket = rbox(1.0, 0.06, 1.2, '#8a3f3a', { r: 0.03 }); blanket.position.set(0, 0.49, -0.15); g.add(blanket);
    const shaft = cyl(0.03, 0.03, 0.9, '#6f4e30', 6); shaft.rotation.x = Math.PI / 2 - 0.15; shaft.position.set(0, 0.55, 1.3); g.add(shaft);
    const crossbar = rbox(1.0, 0.05, 0.05, '#6f4e30', { r: 0.02 }); crossbar.position.set(0, 0.62, 1.72); g.add(crossbar);
    return g;
  };

  const makePony = () => {
    const g = new THREE.Group();
    const coat = '#8b6f47', maneC = '#4a3524';
    const body = ball(0.34, coat, { ws: 14, hs: 10 }); body.scale.set(1.0, 0.95, 1.55); body.position.set(0, 0.66, 0); g.add(body);
    for (const [x, z] of [[-0.2, 0.42], [0.2, 0.42], [-0.2, -0.42], [0.2, -0.42]]) {
      const leg = cyl(0.06, 0.055, 0.62, coat, 7); leg.position.set(x, 0.31, z); g.add(leg);
      const hoof = cyl(0.065, 0.06, 0.06, '#3a2a1c', 7); hoof.position.set(x, 0.04, z); g.add(hoof);
    }
    const neck = cyl(0.13, 0.17, 0.55, coat, 9); neck.position.set(0, 0.94, 0.36); neck.rotation.x = -0.5; g.add(neck);
    const head = ball(0.16, coat, { ws: 12, hs: 10 }); head.scale.set(0.9, 0.85, 1.25); head.position.set(0, 1.16, 0.62); head.rotation.x = 0.25; g.add(head);
    const muzzle = ball(0.09, '#a58863', { ws: 10, hs: 8 }); muzzle.scale.set(0.8, 0.7, 1.2); muzzle.position.set(0, 1.09, 0.82); g.add(muzzle);
    for (const x of [-0.07, 0.07]) { const ear = cyl(0.02, 0.045, 0.13, coat, 6); ear.position.set(x, 1.33, 0.6); ear.rotation.x = -0.15; g.add(ear); }
    const mane = rbox(0.06, 0.28, 0.42, maneC, { r: 0.03 }); mane.position.set(0, 1.25, 0.4); mane.rotation.x = 0.45; g.add(mane);
    const tail = cyl(0.05, 0.02, 0.5, maneC, 6); tail.position.set(0, 0.72, -0.52); tail.rotation.x = 0.6; g.add(tail);
    const blanket = rbox(0.42, 0.05, 0.5, '#8a3f3a', { r: 0.03 }); blanket.position.set(0, 0.85, -0.02); g.add(blanket);
    const saddle = rbox(0.3, 0.09, 0.42, '#6b3f2a', { r: 0.05 }); saddle.position.set(0, 0.9, -0.02); g.add(saddle);
    return g;
  };

  const makeVelocipede = () => {
    const g = new THREE.Group();
    const IRON = '#5a4a3a';
    const big = kit.wheel(0.62, '#6f4e30'); big.position.set(0, 0.62, 0.5); g.add(big);
    const small = kit.wheel(0.2, '#8a6440'); small.position.set(0, 0.2, -0.92); g.add(small);
    const spine = cyl(0.03, 0.03, 1.3, IRON, 8); spine.position.set(0, 0.45, -0.24); spine.rotation.x = 0.55; g.add(spine);
    const stay = makeTube([0, 0.62, 0.5], [0, 0.28, -0.9], 0.025, IRON); g.add(stay);
    const fork = makeTube([0, 0.62, 0.5], [0, 1.1, 0.52], 0.025, IRON); g.add(fork);
    const seat = rbox(0.24, 0.08, 0.26, '#8a6440', { r: 0.03 }); seat.position.set(0, 0.95, 0.16); g.add(seat);
    const stem = cyl(0.02, 0.02, 0.2, IRON, 6); stem.position.set(0, 1.14, 0.52); g.add(stem);
    const bars = rbox(0.46, 0.035, 0.05, IRON, { r: 0.015 }); bars.position.set(0, 1.22, 0.52); g.add(bars);
    const pedal = rbox(0.1, 0.04, 0.18, IRON, { r: 0.01 }); pedal.position.set(0.16, 0.3, 0.12); g.add(pedal);
    g.userData.wheels = [big, small];
    return g;
  };

  const makeCarriage = () => {
    const g = new THREE.Group();
    const body = '#3f3327', trim = '#c8a45a';
    const cabin = rbox(1.2, 0.95, 1.7, body, { r: 0.06 }); cabin.position.set(0, 0.95, -0.15); g.add(cabin);
    const roof = rbox(1.32, 0.1, 1.86, '#2c241c', { r: 0.05 }); roof.position.set(0, 1.47, -0.15); g.add(roof);
    const bench = rbox(1.1, 0.12, 0.42, '#6f4e30', { r: 0.03 }); bench.position.set(0, 1.02, 0.95); g.add(bench);
    const dash = rbox(1.1, 0.42, 0.1, body, { r: 0.03 }); dash.position.set(0, 0.82, 1.14); g.add(dash);
    for (const x of [-0.5, 0.5]) { const step = rbox(0.4, 0.06, 0.2, trim, { r: 0.02 }); step.position.set(x, 0.52, 0.8); g.add(step); }
    const wheels = [];
    for (const [x, z, r] of [[-0.72, 0.62, 0.34], [0.72, 0.62, 0.34], [-0.78, -0.72, 0.5], [0.78, -0.72, 0.5]]) {
      const w = kit.wheel(r, '#6f4e30'); w.position.set(x, r, z); g.add(w); wheels.push(w);
    }
    for (const x of [-0.66, 0.66]) { const l = kit.lantern(); l.position.set(x, 1.24, 0.6); l.scale.setScalar(0.55); g.add(l); }
    g.userData.wheels = wheels;
    return g;
  };

  const makeBoat = () => {
    const g = new THREE.Group();
    const hull = rbox(0.74, 0.28, 1.35, '#8a6440', { r: 0.06 }); hull.position.y = 0.16; g.add(hull);
    const bow = cyl(0.001, 0.37, 0.56, '#8a6440', 4); bow.rotation.x = Math.PI / 2; bow.position.set(0, 0.16, 0.94); g.add(bow);
    const keel = rbox(0.1, 0.08, 1.4, '#5a4a3a', { r: 0.015 }); keel.position.y = 0.03; g.add(keel);
    for (const z of [-0.45, 0.1, 0.55]) { const thwart = rbox(0.66, 0.05, 0.1, '#c19a68', { r: 0.01 }); thwart.position.set(0, 0.3, z); g.add(thwart); }
    for (const x of [-0.4, 0.4]) { const oar = cyl(0.025, 0.025, 1.6, '#9a7048', 6); oar.rotation.z = Math.PI / 2 - 0.18; oar.position.set(x, 0.34, -0.1); g.add(oar); }
    return g;
  };

  const makeSled = () => {
    const g = new THREE.Group();
    const deck = rbox(0.42, 0.09, 0.56, '#c19a68', { r: 0.03 }); deck.position.y = 0.12; g.add(deck);
    for (const x of [-0.16, 0.16]) {
      const run = rbox(0.06, 0.06, 0.62, '#5a4a3a', { r: 0.015 }); run.position.set(x, 0.04, 0); g.add(run);
      const tip = rbox(0.06, 0.16, 0.06, '#5a4a3a', { r: 0.015 }); tip.position.set(x, 0.12, 0.3); tip.rotation.x = -0.55; g.add(tip);
      const strut = cyl(0.025, 0.025, 0.1, '#6f4e30', 5); strut.position.set(x, 0.09, -0.16); g.add(strut);
    }
    const back = rbox(0.42, 0.12, 0.05, '#9a7048', { r: 0.02 }); back.position.set(0, 0.2, -0.26); g.add(back);
    return g;
  };

  // ---- bicycleRide: the safety bicycle lives at the market stand; rider walks over, rides street + plaza, parks it back
  R.scenario({
    id: 'bicycleRide', cat: 'transport', maxDur: 150, cooldown: 480,
    watch: 1.4, dormant: 0.15,
    weight: (c) => (c.night > 0.6 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const rider = H.actors(1, { near: { x: 6, z: -6 }, fuzz: 14 });
      if (!rider) return;
      const ch = rider[0];
      const kids = H.actors(Math.random() < 0.6 ? 2 : 1, { kid: true, near: H.geo.plazaPt, fuzz: 20, min: 0 });
      const bystander = H.actors(Math.random() < 0.4 ? 1 : 0, { near: H.geo.plazaPt, fuzz: 15, min: 0 });

      // The bike is parked at a real supply stand (it lives in the stall's stock — it does not pop in mid-street).
      const stand = H.supplyStand({ x: -1.5, z: 10 });
      const bike = park(H, makeBike(), stand, 0, 'stand');

      // Rider walks to the stand and swings smoothly into the saddle (no +0.7 m snap).
      yield H.walk(ch, { x: stand.x + 0.55, z: stand.z + 0.2 }, { tol: 0.45 });
      H.face(ch, bike);
      const baseY = ch.root.position.y;
      const rideY = baseY + 0.80;
      H.pose(ch, 'ride');
      yield H.ease(ch, { x: stand.x, y: rideY, z: stand.z }, 0.5, { keepRide: true });

      // Down the street, a lap of the plaza (clear of the bonfire), then straight back to the stand.
      const path = route(H, [
        { x: stand.x, z: stand.z },
        { x: 11, z: -6 },
        { x: 7, z: 1.5 },
        { x: 2.6, z: 7 },
        { x: -1.4, z: 0 },
        { x: -2.7, z: -10 },
        { x: -1.4, z: -20 },
        { x: 2.2, z: -26 },
        { x: 2.7, z: -14 },
        { x: 2.4, z: -2 },
        { x: 8, z: -2 },
        { x: 11.5, z: -8 },
        { x: stand.x, z: stand.z },
      ]);
      if (kids && kids.length) for (const kid of kids) if (Math.random() < 0.7) H.pose(kid, 'wave');
      if (bystander && bystander.length) H.pose(bystander[0], 'watch');
      yield follow(H, bike, path, { speed: 2.1, rider: ch, riderY: rideY, lean: 0.05 });
      ch.root.rotation.z = 0;

      // Dismount smoothly beside the stand, then stow the bike back at the stand.
      yield H.ease(ch, { x: stand.x + 0.5, y: baseY, z: stand.z + 0.15 }, 0.5, { rotZ: 0 });
      H.pose(ch, 'idle');
      H.drop(bike);
      if (kids && kids.length) { for (const kid of kids) H.pose(kid, 'idle'); }
      if (bystander && bystander.length) H.pose(bystander[0], 'idle');
      yield H.walk(ch, { x: stand.x + 2.0, z: stand.z + 1.8 }, { tol: 0.45 });
    },
  });

  // ---- sleighPass: sleigh glides in through the front gate, two villagers take the shaft and haul it up the street,
  // then it slides on past the church and out of frame behind it.
  R.scenario({
    id: 'sleighPass', cat: 'transport', maxDur: 195, cooldown: 500,
    watch: 1.1, dormant: 0.2,
    weight: (c) => (c.night > 0.6 || c.precipI < 0.3 ? 0 : 1) * (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const pullers = H.actors(2, { near: H.geo.plazaPt, fuzz: 20 });
      if (!pullers) return;
      const [a, b] = pullers;

      const entry = { x: -1.5, z: 25 };
      const sleigh = park(H, makeSleigh(), entry, Math.PI, 'offscreen');
      const meet = { x: -2.0, z: 11 };

      // Sleigh rolls in from beyond the frame while the pullers walk down to meet it.
      yield [
        follow(H, sleigh, [{ x: entry.x, z: entry.z }, { x: -1.6, z: 18 }, { x: meet.x, z: meet.z }], { speed: 1.7 }),
        H.walkAll([[a, { x: -2.9, z: 11.6 }], [b, { x: -1.15, z: 11.6 }]], { tol: 0.45 }),
      ];

      // Haul: pullers walk the shaft up the street, sleigh keeps pace right behind them.
      const haul = route(H, [
        { x: meet.x, z: meet.z },
        { x: -2.3, z: 0 },
        { x: -2.2, z: -12 },
        { x: -2.0, z: -24 },
        { x: -1.8, z: -34 },
      ]);
      yield [
        follow(H, sleigh, haul, { speed: 1.5 }),
        H.walk(a, { x: -2.9, z: -34 }, { travelPose: 'carry', speed: 1.45 }),
        H.walk(b, { x: -1.25, z: -34 }, { travelPose: 'carry', speed: 1.45 }),
      ];

      // They let go at the top of the street; the sleigh runs on through the far gate.
      H.pose(a, 'cheer'); H.pose(b, 'cheer');
      yield H.wait(1.4);
      H.pose(a, 'idle'); H.pose(b, 'idle');
      yield follow(H, sleigh, [
        { x: -1.8, z: -34 },
        { x: -1.5, z: -60 },
        { x: FAR_GATE.x, z: FAR_GATE.z },
      ], { speed: 2.2 });
      H.drop(sleigh);

      yield H.walkAll([[a, { x: -2.8, z: -24 }], [b, { x: -1.3, z: -24 }]], { tol: 0.5 });
    },
  });

  // ---- handcartDelivery: barrel cart rolls in from the front gate, delivers a wrapped parcel to a real doorstep,
  // a householder takes it inside, and the cart rolls back out of frame.
  R.scenario({
    id: 'handcartDelivery', cat: 'transport', maxDur: 160, cooldown: 480,
    watch: 1.0, dormant: 0.1,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const pusher = H.actors(1, { near: { x: -1.0, z: 8 }, fuzz: 10 });
      if (!pusher) return;
      const ch = pusher[0];
      const house = H.nearestHouse(H.geo.plazaPt);
      if (!house) return;
      const doorPt = house.door;
      const yaw = house.yaw || 0;
      const ox = Math.sin(yaw), oz = Math.cos(yaw);
      const stopPt = H.geo.snap({ x: doorPt.x + ox * 1.5, z: doorPt.z + oz * 1.5 }, 3) || { x: doorPt.x + ox * 1.5, z: doorPt.z + oz * 1.5 };
      const stepPt = H.geo.snap({ x: doorPt.x + ox * 0.75, z: doorPt.z + oz * 0.75 }, 1.6) || doorPt;

      const cart = park(H, kit.cart(), { x: -1.0, z: 25 }, Math.PI, 'offscreen');
      const barrel = kit.barrel(); barrel.position.set(0, 0.56, -0.18); cart.add(barrel);
      const barrels = kit.barrel(); barrels.position.set(0, 0.56, 0.42); cart.add(barrels);
      const parcel = kit.tool.wrappedParcel();
      const parcelGrip = parcel.position.clone();
      parcel.position.set(0, 1.05, 0.1);
      cart.add(parcel);
      H.enrollCargo(cart, parcel);

      // Cart + pusher come in from the gate together and stop in front of the real door.
      yield [
        follow(H, cart, route(H, [
          { x: -1.0, z: 25 },
          { x: -1.0, z: 14 },
          { x: -1.2, z: 6 },
          { x: -2.6, z: 0 },
          { x: stopPt.x, z: stopPt.z },
        ], 2.0), { speed: 1.15 }),
        H.walk(ch, { x: stopPt.x + 0.9, z: stopPt.z + 0.3 }, { tol: 0.5, speed: 1.15 }),
      ];

      // Lift a real Blender parcel off the cart, carry it to the doorstep, knock.
      H.face(ch, cart);
      H.pose(ch, 'reach');
      yield H.wait(0.4);
      const parcelFromWorld = parcel.getWorldPosition(new THREE.Vector3());
      parcel.position.copy(parcelGrip);
      H.item(ch, parcel, 'A', { fromWorld: parcelFromWorld, origin: 'carried' });
      H.pose(ch, 'carry');
      yield H.walk(ch, stepPt, { tol: 0.5, travelPose: 'carry' });
      H.face(ch, doorPt);
      H.pose(ch, 'punch'); yield H.wait(0.45);
      H.pose(ch, 'reach'); yield H.wait(0.3);
      H.pose(ch, 'punch'); yield H.wait(0.45);
      H.pose(ch, 'idle');

      // Set the parcel down on the step, then a householder carries it inside through the real door.
      const staged = yield H.stageProp(ch, { prop: parcel }, stepPt, { yaw });
      const resident = H.actors(1, { near: doorPt, fuzz: 9, min: 0 });
      if (resident && resident.length) {
        const r = resident[0];
        yield H.walk(r, stepPt, { tol: 0.7 });
        H.pose(r, 'crouch');
        yield H.wait(0.25);
        const pickup = yield H.pickupProp(r, staged, { hand: 'A' });
        H.pose(r, 'carry');
        yield H.returnToOrigin(r, pickup, { kind: 'door', house });
        yield H.walk(r, { x: stepPt.x + ox * 1.4, z: stepPt.z + oz * 1.4 }, { tol: 0.5 });
      } else {
        // Nobody home: the pusher carries the delivery inside himself, then comes back out.
        const pickup = yield H.pickupProp(ch, staged, { hand: 'A' });
        yield H.returnToOrigin(ch, pickup, { kind: 'door', house });
      }
      H.pose(ch, 'idle');

      // Back to the cart and out through the front gate.
      yield [
        H.walk(ch, { x: stopPt.x + 0.6, z: stopPt.z + 0.2 }, { tol: 0.5 }),
        H.wait(0.6),
      ];
      yield [
        follow(H, cart, [
          { x: cart.position.x, z: cart.position.z },
          { x: stopPt.x, z: 4 },
          { x: -1.0, z: 14 },
          { x: -1.0, z: 25 },
        ], { speed: 1.3 }),
        H.walk(ch, { x: -1.0, z: 9 }, { tol: 0.55 }),
      ];
      H.drop(cart);
    },
  });

  // ---- wheelbarrowSnow: real Blender wheelbarrow + snow shovel fetched from the market stand, snow scooped into the
  // barrow, wheeled to the plaza edge and tipped out, then barrow and shovel go back to the stand.
  R.scenario({
    id: 'wheelbarrowSnow', cat: 'transport', maxDur: 165, cooldown: 520,
    watch: 1.2, dormant: 0.08,
    weight: (c) => (c.snowy ? 1 : 0) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const worker = H.actors(1, { near: H.geo.plazaPt, fuzz: 10 });
      if (!worker) return;
      const ch = worker[0];
      const stand = H.supplyStand(H.geo.plazaPt);

      // Shovel comes out of the stand first; the barrow is staged from the same stand's stock.
      const shovel = yield H.fetchFromStand(ch, () => kit.tool.shovel(), { stand, hand: 'A' });
      const barrow = park(H, kit.wheelbarrow(), stand, 0, 'stand');
      H.face(ch, barrow);
      yield H.wait(0.25);

      const snowPt = H.geo.snap({ x: H.geo.plazaPt.x + 5.0, z: H.geo.plazaPt.z - 1.5 }, 3) || { x: 5, z: -8.5 };
      const pilePt = H.geo.snap({ x: snowPt.x - 0.95, z: snowPt.z + 0.9 }, 1.6) || { x: snowPt.x - 0.9, z: snowPt.z + 0.9 };
      const dumpPt = H.geo.snap({ x: H.geo.plazaPt.x - 6.5, z: H.geo.plazaPt.z - 4.5 }, 3) || { x: -6.5, z: -11.5 };
      const pile = H.prop(kit.snowPile(0.75, 0.4), { at: pilePt, origin: 'natural' });

      // Wheel the empty barrow over to the drift.
      yield follow(H, barrow, route(H, [{ x: stand.x, z: stand.z }, { x: snowPt.x, z: snowPt.z }], 2.4), { speed: 0.85 });
      yield H.walk(ch, { x: snowPt.x - 0.55, z: snowPt.z + 0.35 }, { tol: 0.45, travelPose: 'carry' });

      // Scoop the drift into the barrow.
      H.face(ch, pile);
      H.pose(ch, 'sweep');
      H.work(ch, { x: pile.position.x, y: V + 0.12, z: pile.position.z }, {
        kind: 'shovel', rate: 4.0,
        onScoop: (p) => H.puff(p.x, p.y + 0.05, p.z, { color: '#f6f9fc', size: 0.12, grow: 1.1, life: 0.5, vy: 0.5, opacity: 0.7 }),
      });
      yield H.wait(4.6);
      H.stopWork(ch);
      H.pose(ch, 'carry');
      const load = kit.snowPile(0.34, 0.24); load.position.set(0, 0.4, 0.02); barrow.add(load);
      H.drop(pile);

      // Wheel the loaded barrow to the plaza edge and tip it out.
      yield follow(H, barrow, route(H, [{ x: snowPt.x, z: snowPt.z }, { x: dumpPt.x, z: dumpPt.z }], 2.4), { speed: 0.9 });
      yield H.walk(ch, { x: dumpPt.x - 0.6, z: dumpPt.z + 0.4 }, { tol: 0.45, travelPose: 'carry' });
      H.face(ch, { x: dumpPt.x, z: dumpPt.z });
      H.pose(ch, 'lift');
      yield H.wait(0.5);
      barrow.remove(load);
      H.kick(dumpPt.x, dumpPt.z, 5, '#f6f9fc');
      for (let k = 0; k < 3; k++) H.puff(dumpPt.x + H.rnd(-0.3, 0.3), 0.2, dumpPt.z + H.rnd(-0.3, 0.3), { color: '#ffffff', size: 0.2, grow: 1.6, life: 0.9, vy: 0.35, opacity: 0.75 });
      H.pose(ch, 'idle');
      yield H.wait(0.4);

      // Barrow back to the stand, shovel back into the stand's stock.
      yield follow(H, barrow, route(H, [{ x: dumpPt.x, z: dumpPt.z }, { x: stand.x, z: stand.z }], 2.4), { speed: 1.0 });
      yield H.walk(ch, { x: stand.x + 0.5, z: stand.z + 0.3 }, { tol: 0.5, travelPose: 'carry' });
      H.drop(barrow);
      yield H.returnToOrigin(ch, shovel);
    },
  });

  // ---- ponyRide: pony trots in through the front gate, kid mounts smoothly, rides a bonfire-clear loop,
  // dismounts, and the pony trots back out the gate.
  R.scenario({
    id: 'ponyRide', cat: 'transport', maxDur: 155, cooldown: 450,
    watch: 1.3, dormant: 0.1,
    weight: (c) => (c.free >= 1 && Math.random() < 0.5 ? 1 : 0),
    *run(H, c) {
      const kid = H.actors(1, { kid: true, near: { x: -0.5, z: -5 }, fuzz: 8 });
      if (!kid) return;
      const ch = kid[0];

      const entry = { x: -1.4, z: 25 };
      const ponyStart = { x: -2.8, z: -4.6 };
      const pony = park(H, makePony(), entry, Math.PI, 'offscreen');

      // Pony trots down from the gate to the clear west side of the plaza while the kid walks over.
      yield [
        follow(H, pony, route(H, [
          { x: entry.x, z: entry.z },
          { x: -1.8, z: 18 },
          { x: -2.4, z: 12 },
          { x: -3.0, z: 6 },
          { x: -3.1, z: 0 },
          { x: ponyStart.x, z: ponyStart.z },
        ], 2.0), { speed: 1.9 }),
        H.walk(ch, ponyStart, { tol: 0.5 }),
      ];

      H.face(ch, pony);
      const baseY = ch.root.position.y;
      H.pose(ch, 'ride');
      yield H.ease(ch, { x: pony.position.x, y: baseY + 0.84, z: pony.position.z }, 0.55, { keepRide: true });

      // Bonfire-safe loop: west side south, across the lower plaza, back up the east street side, closing on ponyStart.
      const loop = route(H, [
        { x: ponyStart.x, z: ponyStart.z },
        { x: -3.4, z: -11 },
        { x: -1.0, z: -18 },
        { x: 1.8, z: -23 },
        { x: 3.1, z: -15 },
        { x: 3.2, z: -7 },
        { x: 3.2, z: 0 },
        { x: 0.2, z: -0.6 },
        { x: -2.0, z: -2.2 },
        { x: ponyStart.x, z: ponyStart.z },
      ]);
      yield follow(H, pony, loop, { speed: 1.7, rider: ch, riderY: baseY + 0.84 });

      // Dismount smoothly and step clear before the pony leaves.
      yield H.ease(ch, { x: ponyStart.x + 1.5, y: baseY, z: ponyStart.z + 0.9 }, 0.55, { rotZ: 0 });
      H.pose(ch, 'idle');
      H.pose(ch, 'wave');
      yield H.wait(0.7);
      H.pose(ch, 'idle');
      yield follow(H, pony, [
        { x: ponyStart.x, z: ponyStart.z },
        { x: -2.8, z: 3 },
        { x: -2.1, z: 12 },
        { x: -1.4, z: 25 },
      ], { speed: 2.2 });
      H.drop(pony);
      yield H.walk(ch, { x: ch.root.position.x + 1.2, z: ch.root.position.z + 1.4 }, { tol: 0.45 });
    },
  });

  // ---- velocipede: penny-farthing rolls in through the gate, rider wobbles down the street, tumbles, springs up,
  // then wheels it back out through the gate.
  R.scenario({
    id: 'velocipede', cat: 'transport', maxDur: 165, cooldown: 500,
    watch: 1.5, dormant: 0.0,
    weight: (c) => (c.night > 0.6 || c.precipI > 0.5 ? 0 : 1) * (c.mood === 'playful' ? 1.5 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const rider = H.actors(1, { near: { x: -2.0, z: 8 }, fuzz: 10 });
      if (!rider) return;
      const ch = rider[0];

      const meet = { x: -1.8, z: 9 };
      const bike = park(H, makeVelocipede(), { x: -1.6, z: 25 }, Math.PI, 'offscreen');
      yield [
        follow(H, bike, [{ x: -1.6, z: 25 }, { x: -1.7, z: 17 }, { x: meet.x, z: meet.z }], { speed: 1.6 }),
        H.walk(ch, meet, { tol: 0.5 }),
      ];

      H.face(ch, bike);
      const baseY = ch.root.position.y;
      H.pose(ch, 'ride');
      yield H.ease(ch, { x: bike.position.x, y: baseY + 0.95, z: bike.position.z }, 0.55, { keepRide: true });

      // Wild wobble down the street (clear of the bonfire), wheels rolling with real travel.
      const path = route(H, [
        { x: meet.x, z: meet.z },
        { x: -2.7, z: 0 },
        { x: -2.8, z: -10 },
        { x: -1.2, z: -18 },
        { x: 2.2, z: -24 },
      ]);
      yield follow(H, bike, path, { speed: 1.9, rider: ch, riderY: baseY + 0.95, lean: 0.14 });
      ch.root.rotation.z = 0;

      // Tumble: rider tips off the saddle to the ground, bike goes down on its side.
      H.pose(ch, 'fall');
      yield H.ease(ch, { x: ch.root.position.x + 0.55, y: baseY, z: ch.root.position.z + 0.2 }, 0.5, { rotZ: 0.9, keepRide: true });
      bike.rotation.z = 0.85;
      yield H.wait(0.7);
      H.kick(ch.root.position.x, ch.root.position.z, 2, '#e8eef4');
      H.pose(ch, 'idle');
      yield H.ease(ch, { x: ch.root.position.x, y: baseY, z: ch.root.position.z }, 0.4, { rotZ: 0 });
      bike.rotation.z = 0;

      // Shrug it off, then wheel the penny-farthing back out through the gate.
      H.pose(ch, 'shrug');
      yield H.wait(0.7);
      H.pose(ch, 'carry');
      yield [
        follow(H, bike, route(H, [
          { x: bike.position.x, z: bike.position.z },
          { x: 2.6, z: -18 },
          { x: 2.5, z: -8 },
          { x: 1.6, z: 2 },
          { x: -0.6, z: 10 },
          { x: -1.6, z: 26 },
        ], 2.0), { speed: 1.9 }),
        H.walk(ch, { x: 1.0, z: 11 }, { tol: 0.55 }),
      ];
      H.drop(bike);
      H.pose(ch, 'idle');
      yield H.walk(ch, { x: ch.root.position.x - 2.0, z: ch.root.position.z - 3.0 }, { tol: 0.45 });
    },
  });

  // ---- carriageArrival: carriage rolls down from behind the church, guest unloads a real travel trunk and carries it
  // inside the house door, then the carriage drives out through the front gate.
  R.scenario({
    id: 'carriageArrival', cat: 'transport', maxDur: 150, cooldown: 550,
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
      const yaw = house.yaw || 0;

      const carriageStart = { x: -1.2, z: -95 }; // deep behind the church, fully occluded
      const carriage = park(H, makeCarriage(), carriageStart, 0, 'offscreen');
      const trunk = kit.travelTrunk();
      const trunkGrip = trunk.position.clone();
      trunk.position.set(0, 1.55, -0.15);
      carriage.add(trunk);
      H.enrollCargo(carriage, trunk);
      const stopPt = H.geo.snap({ x: doorPt.x + Math.sin(yaw) * 1.6, z: doorPt.z + Math.cos(yaw) * 1.6 }, 3)
        || { x: doorPt.x + Math.sin(yaw) * 1.6, z: doorPt.z + Math.cos(yaw) * 1.6 };

      // Greeter comes out to the doorstep; carriage rolls smoothly up from behind the church.
      yield [
        H.walk(greeter, { x: doorPt.x + Math.sin(yaw) * 0.7, z: doorPt.z + Math.cos(yaw) * 0.7 }, { tol: 0.5 }),
        follow(H, carriage, route(H, [carriageStart, { x: -1.2, z: -66 }, { x: -0.6, z: -30 }, { x: stopPt.x, z: stopPt.z }], 2.6), { speed: 2.6 }),
      ];
      H.face(greeter, carriage);

      // Guest steps to the carriage and lifts the travel trunk down off it.
      yield H.walk(guest, { x: stopPt.x + 0.85, z: stopPt.z + 0.4 }, { tol: 0.5 });
      H.face(guest, carriage);
      H.pose(guest, 'reach');
      yield H.wait(0.45);
      const trunkFromWorld = trunk.getWorldPosition(new THREE.Vector3());
      trunk.position.copy(trunkGrip);
      H.item(guest, trunk, 'both', { fromWorld: trunkFromWorld, origin: 'carried' });
      H.pose(guest, 'carry');

      // Carry it to the door, exchange greetings, then take it inside through the real door.
      yield H.walk(guest, { x: doorPt.x + Math.sin(yaw) * 0.75, z: doorPt.z + Math.cos(yaw) * 0.75 }, { tol: 0.5, travelPose: 'carry' });
      H.face(guest, greeter);
      H.face(greeter, guest);
      H.pose(greeter, 'wave');
      yield H.wait(0.9);
      H.pose(greeter, 'idle');

      yield H.returnToOrigin(guest, trunk, { kind: 'door', house });
      H.pose(guest, 'idle');
      H.pose(greeter, 'wave');

      // Carriage departs and drives out through the front street gate (z = 26).
      yield follow(H, carriage, [
        { x: carriage.position.x, z: carriage.position.z },
        { x: 0.8, z: 8 },
        { x: 1.0, z: 26 },
      ], { speed: 2.6 });
      H.drop(carriage);

      H.pose(greeter, 'idle');
      yield H.walkAll([
        [guest, { x: doorPt.x + Math.sin(yaw) * 2.4, z: doorPt.z + Math.cos(yaw) * 2.4 }],
        [greeter, { x: doorPt.x + Math.sin(yaw) * 0.6, z: doorPt.z + Math.cos(yaw) * 0.6 }],
      ], { tol: 0.5 });
    },
  });

  // ---- porterTrunks: porters bring a real Blender travel trunk out of house A's door, carry it across the plaza,
  // and carry it inside house B's door.
  R.scenario({
    id: 'porterTrunks', cat: 'transport', maxDur: 170, cooldown: 480,
    watch: 1.0, dormant: 0.1,
    weight: (c) => (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const porters = H.actors(2, { near: { x: -1.0, z: -5 }, fuzz: 8 });
      if (!porters) return;
      const [a, b] = porters;

      const houseA = H.nearestHouse(a.root.position) || H.randomHouse();
      if (!houseA) return;
      // Pick a genuinely different in-bounds visible destination house (6..24 m across the plaza).
      const bnd = H.geo.bounds;
      const inB = (h) => h && h !== houseA && h.door.z > H.geo.viewZ.far && h.door.z < H.geo.viewZ.near + 4
        && (!bnd || (h.door.x > bnd.minX + 0.6 && h.door.x < bnd.maxX - 0.6 && h.door.z > bnd.minZ + 0.6 && h.door.z < bnd.maxZ - 0.6));
      const cands = (H.geo.houses || []).filter(inB).map((h) => ({ h, d: H.dist(h.door, houseA.door) })).filter((x) => x.d >= 5 && x.d <= 24);
      const houseB = (cands.length ? H.pick(cands).h : (H.geo.houses || []).filter(inB)[0]) || null;
      if (!houseB) return;

      // Trunk comes out of house A's door (porter A takes it in both hands).
      const trunkCarry = yield H.fetchFromDoor(a, () => kit.travelTrunk(), { house: houseA, hand: 'both' });
      yield H.walk(b, { x: a.root.position.x + 0.75, z: a.root.position.z + 0.35 }, { tol: 0.5 });

      // Carry it together across the plaza to house B's doorstep.
      const mid = H.geo.snap({ x: H.geo.plazaPt.x, z: H.geo.plazaPt.z - 2.0 }, 3) || H.geo.plazaPt;
      yield [
        H.walk(a, mid, { tol: 0.6, travelPose: 'carry', speed: 1.1 }),
        H.walk(b, { x: mid.x + 0.8, z: mid.z + 0.4 }, { tol: 0.6, speed: 1.1 }),
      ];
      H.face(a, houseB.door);
      H.face(b, houseB.door);
      yield [
        H.walk(a, { x: houseB.door.x + Math.sin(houseB.yaw || 0) * 0.9, z: houseB.door.z + Math.cos(houseB.yaw || 0) * 0.9 }, { tol: 0.5, travelPose: 'carry', speed: 1.05 }),
        H.walk(b, { x: houseB.door.x + Math.sin(houseB.yaw || 0) * 1.5 + 0.7, z: houseB.door.z + Math.cos(houseB.yaw || 0) * 1.5 + 0.3 }, { tol: 0.6, speed: 1.05 }),
      ];

      // B knocks, then A carries the trunk inside house B.
      H.pose(b, 'punch');
      yield H.wait(0.5);
      H.pose(b, 'idle');
      yield H.returnToOrigin(a, trunkCarry, { kind: 'door', house: houseB });
      yield H.walk(b, { x: b.root.position.x + 1.2, z: b.root.position.z + 0.6 }, { tol: 0.5 });
    },
  });

  // ---- ropeSwingSled: sleds slide in from the front gate, kids hop on, the puller hauls them up the street,
  // the kids hop off and the sleds run on out behind the church.
  R.scenario({
    id: 'ropeSwingSled', cat: 'transport', maxDur: 240, cooldown: 520,
    watch: 1.2, dormant: 0.1,
    weight: (c) => (c.snowy && c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const adult = H.actors(1, { near: H.geo.plazaPt, fuzz: 15 });
      const kids = H.actors(Math.random() < 0.6 ? 2 : 1, { kid: true, near: H.geo.plazaPt, fuzz: 20, min: 1 });
      if (!adult || !kids) return;
      const [puller] = adult;

      const meetZ = 11;
      const sleds = kids.map((kid, i) => {
        const sled = park(H, makeSled(), { x: -1.0 - i * 0.62, z: 25 }, Math.PI, 'offscreen');
        return { kid, sled, x: -0.95 - i * 0.62, meet: { x: -0.95 - i * 0.62, z: meetZ - i * 0.35 } };
      });

      // Sleds slide in from the gate while the puller and kids walk down to meet them.
      yield [
        ...sleds.map((s) => follow(H, s.sled, [{ x: s.x, z: 25 }, { x: s.x, z: 18 }, { x: s.meet.x, z: s.meet.z }], { speed: 1.8 })),
        H.walk(puller, { x: -0.1, z: meetZ + 0.6 }, { tol: 0.5 }),
        ...sleds.map((s) => H.walk(s.kid, s.meet, { tol: 0.55 })),
      ];

      // Kids sit on the sleds (eased onto the deck, never snapped), puller takes the lead.
      for (const s of sleds) H.pose(s.kid, 'sit');
      yield sleds.map((s) => H.ease(s.kid, { x: s.sled.position.x, z: s.sled.position.z }, 0.45, { keepRide: true }));
      H.pose(puller, 'carry');
      yield H.wait(0.5);

      // Haul up the street: sleds glide, kids ride, puller strides just ahead of the front sled.
      const haul = route(H, [{ x: -0.9, z: meetZ }, { x: -0.5, z: 0 }, { x: 0.2, z: -12 }, { x: 0.9, z: -24 }, { x: 1.2, z: -32 }]);
      const haulFor = (i) => haul.map((p) => ({ x: p.x + (sleds[i].x + 0.9), z: p.z - i * 0.4 }));
      yield [
        ...sleds.map((s, i) => follow(H, s.sled, haulFor(i), { speed: 1.5, rider: s.kid, riderY: s.kid.root.position.y })),
        H.walk(puller, { x: 0.9, z: -34 }, { speed: 1.5, travelPose: 'carry' }),
      ];

      // Kids hop off and step clear; the sleds run on out behind the church.
      for (const s of sleds) H.pose(s.kid, 'idle');
      H.pose(puller, 'idle');
      yield H.walkAll(sleds.map((s, i) => [s.kid, { x: -2.4 - i * 0.5, z: -30 + i * 0.6 }]), { tol: 0.5 });
      yield [
        ...sleds.map((s, i) => follow(H, s.sled, [
          { x: s.sled.position.x, z: s.sled.position.z },
          { x: 1.0, z: -50 },
          { x: 1.5, z: -85 },
        ], { speed: 2.2 })),
        H.walk(puller, { x: 0.0, z: -22 }, { tol: 0.5 }),
        ...sleds.map((s, i) => H.walk(s.kid, { x: -1.6 - i * 0.5, z: -20 }, { tol: 0.5 })),
      ];
      for (const s of sleds) H.drop(s.sled);
    },
  });

  // ---- boatOnPond: rower brings a bucket out of a real door, steps into the moored boat, rows the pond loop,
  // steps out on the shore, secures the boat at its mooring and carries the gear back inside.
  R.scenario({
    id: 'boatOnPond', cat: 'transport', maxDur: 160, cooldown: 550,
    watch: 1.1, dormant: 0.1,
    weight: (c) => (c.free >= 1 && geo.inRect ? 1 : 0),
    *run(H, c) {
      if (!H.geo.pond) return;
      const rower = H.actors(1, { near: H.geo.pond, fuzz: 10 });
      if (!rower) return;
      const ch = rower[0];

      // Rowing gear lives inside the nearest house; it comes out through the real door.
      const house = H.nearestHouse(H.geo.pond);
      const gear = yield H.fetchFromDoor(ch, () => kit.tool.bucket(), { house, hand: 'A' });

      // Boat is moored at the pond shore (it lives there — no mid-water pop-in).
      const pond = H.geo.pond;
      const rx = pond.rx || 3.2;
      const r = Math.min(2.0, rx * 0.55);
      const mooring = { x: pond.x + r, z: pond.z };
      const shorePt = H.geo.snap({ x: pond.x + rx * 0.95, z: pond.z }, 3) || { x: pond.x + rx * 0.95, z: pond.z };
      const boat = park(H, makeBoat(), mooring, Math.PI / 2, 'stand');

      // Walk to the shore and step in smoothly.
      yield H.walk(ch, shorePt, { tol: 0.5, travelPose: 'carry' });
      H.face(ch, boat);
      const baseY = ch.root.position.y;
      const rowY = baseY + 0.24;
      H.pose(ch, 'sit');
      yield H.ease(ch, { x: mooring.x, y: rowY, z: mooring.z }, 0.65, { keepRide: true });

      // Row a smooth loop that starts and ends on the exact mooring point (no wrap-back).
      const circle = [{ x: mooring.x, z: mooring.z }];
      for (let i = 0; i <= 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        circle.push({ x: pond.x + Math.cos(a) * r, z: pond.z + Math.sin(a) * r });
      }
      circle.push({ x: mooring.x, z: mooring.z });
      yield follow(H, boat, circle, { speed: 0.8, rider: ch, riderY: rowY });

      // Step back onto the shore and secure the boat at its mooring.
      yield H.ease(ch, { x: shorePt.x, y: baseY, z: shorePt.z }, 0.65, { rotZ: 0 });
      H.pose(ch, 'idle');
      H.face(ch, boat);
      H.pose(ch, 'reach');
      yield H.wait(0.5);
      H.pose(ch, 'idle');
      H.drop(boat);

      // Carry the bucket back inside the door it came from.
      yield H.returnToOrigin(ch, gear);
      yield H.walk(ch, { x: shorePt.x + 1.4, z: shorePt.z + 1.0 }, { tol: 0.5 });
    },
  });
}
