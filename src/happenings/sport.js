// SPORT & PLAY - things people do in the street for no reason.
// Physical conservation contract (docs/scenario-props-manifest.json #61-#72):
//   * every manufactured prop enters through a real depth-occluded house door (H.fetchFromDoor) or a real
//     supply stand (H.fetchFromStand), is set down on the ground while it is used (H.stageProp), and is then
//     picked back up (H.pickupProp) and carried home to that same origin (H.returnToOrigin);
//   * the ONLY natural props here are snowballs scooped straight out of the ground snow (`origin: 'natural'`);
//   * pure body play (leapfrog / racesToTheFire / tagChase / iceSlideLine) never spawns a prop at all.
import * as THREE from 'three';
import { recruitSpectators, watchPlay } from '../curiosity.js';

export default function register(R) {
  const { kit, geo } = R;

  /** a ball in flight from -> to over dur seconds, arcing to `arc` metres, then rolling out a little. Resolves on landing. */
  const flight = (H, ball, from, to, dur, arc = 0.5) => {
    let t = 0;
    return { tick(dt) {
      t += dt; const u = Math.min(1, t / dur);
      ball.position.set(from.x + (to.x - from.x) * u, geo.streetY + 0.1 + Math.sin(u * Math.PI) * arc, from.z + (to.z - from.z) * u);
      ball.rotation.x += dt * 9; ball.rotation.z += dt * 5; return u >= 1;
    } };
  };

  // 1. kickabout - first kid brings the real football out of a house door, kicks passes round a ring, carries it home
  R.scenario({
    id: 'kickabout', cat: 'sport', maxDur: 215, cooldown: 420, watch: 1.3, dormant: 0.35,
    weight: (c) => (c.night > 0.65 || c.precipI > 0.45 || c.stormy ? 0 : 1) * (c.mood === 'playful' ? 1.7 : 1) * (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      // Roll spectator interest first so QA can force 0, 1 or 2 watchers with one seeded RNG draw.
      const interestRoll = Math.random();
      const wantSpectators = interestRoll < 0.25 ? 0 : interestRoll < 0.75 ? 1 : 2;
      const mid = H.streetPt({ z0: -22, z1: 6 });
      const n = Math.random() < 0.45 ? 3 : 2;
      const kids = H.actors(n, { kid: true, near: mid, fuzz: 12, min: 2 }) || H.actors(2, { near: mid, fuzz: 12 });
      if (!kids) return;
      const ring = kids.map((_, i) => { const a = (i / kids.length) * Math.PI * 2 + 0.6; return { x: mid.x + Math.cos(a) * 2.1, z: mid.z + Math.sin(a) * 2.1 }; });
      const home = H.nearestHouse(mid);

      // A small, variable handful of free bystanders notices the game, walks to open spots well clear
      // of the pitch and follows the ball with their gaze. Busy/sleeping actors are never eligible.
      const watchers = recruitSpectators(H, { mid, ring, kids, home, want: wantSpectators });
      let ball = null;
      const play = watchers.actors.length
        ? watchPlay(H, { actors: watchers.actors, spots: watchers.spots, center: mid, target: () => (ball ? ball.position : mid) })
        : null;

      // The leather football is a real object: fetched from inside the nearest house door and put down at mid.
      const ballCarry = yield H.fetchFromDoor(kids[0], () => kit.ball(), { house: home, hand: 'both' });
      ball = yield H.stageProp(kids[0], ballCarry, mid, { yaw: 0.4 });

      yield H.walkAll(kids.map((k, i) => [k, ring[i]]));
      for (const k of kids) H.face(k, mid);
      yield H.wait(0.6);
      play?.start();
      let holder = 0;
      const passes = 7 + Math.floor(Math.random() * 7);
      for (let i = 0; i < passes; i++) {
        const next = (holder + 1 + Math.floor(Math.random() * (kids.length - 1))) % kids.length;
        const a = kids[holder], b = kids[next], miss = Math.random() < 0.2;
        H.face(a, b); H.pose(a, 'kick'); yield H.wait(0.32);
        const target = miss ? { x: b.x + (Math.random() < 0.5 ? -1 : 1) * 2.6, z: b.z + (Math.random() - 0.5) * 3 } : { x: b.x, z: b.z + 0.25 };
        H.kick(a.x, a.z, 3);
        // every pass starts exactly where the ball currently sits, so the ball never teleports between feet
        yield flight(H, ball, { x: ball.position.x, z: ball.position.z }, target, miss ? 1.3 : 0.95, miss ? 0.3 : 0.55);
        H.pose(a, 'idle');
        if (miss) { yield H.walk(b, target, { run: true, tol: 0.5 }); H.pose(b, 'crouch'); yield H.wait(0.5); H.pose(b, 'idle'); }
        else { H.face(b, a); yield H.wait(0.45); }
        holder = next;
      }
      for (const k of kids) { H.pose(k, 'cheer'); } yield H.wait(1.8);
      for (const k of kids) H.pose(k, 'idle');
      play?.stop();
      // The last kid to touch the ball scoops it up and carries it back inside the door it came from.
      const last = kids[holder];
      const picked = yield H.pickupProp(last, ball, { hand: 'both' });
      yield H.returnToOrigin(last, picked);
    },
  });

  // 2. snowballFight - two sides, throws, one gets hit and flops. Snowballs are scooped natural snow, never manufactured props.
  R.scenario({
    id: 'snowballFight', cat: 'sport', maxDur: 160, cooldown: 480, watch: 1.4, dormant: 0.25,
    weight: (c) => (c.night > 0.65 || c.precipI < 0.3 ? 0 : 1) * (c.snowy || c.rainy ? 1 : 0) * (c.free >= 4 ? 1 : 0),
    *run(H, c) {
      const pt = H.streetPt({ z0: -20, z1: 8 });
      const wantKids = Math.random() < 0.4, nFighters = Math.round(H.rnd(4, 5));
      const fighters = H.actors(nFighters, { kid: wantKids, near: pt, fuzz: 14, min: 4 })
        || H.actors(nFighters, { near: pt, fuzz: 14, min: 4, prefer: wantKids ? (p) => p.kid : undefined });
      if (!fighters) return;
      const half = Math.floor(fighters.length / 2);
      const team1 = fighters.slice(0, half), team2 = fighters.slice(half);
      const line1 = { x: pt.x - 2.5, z: pt.z };
      const line2 = { x: pt.x + 2.5, z: pt.z };
      yield H.walkAll([...team1.map((p) => [p, line1]), ...team2.map((p) => [p, line2])]);
      for (const p of team1) H.face(p, line2);
      for (const p of team2) H.face(p, line1);
      yield H.wait(0.7);
      const duration = 8 + Math.random() * 4;
      let t = 0, lastThrow = 0;
      const throwTime = 1.2 + Math.random() * 0.8;
      const splatted = new Set();
      yield H.until(() => {
        t += 0.05;
        if (t - lastThrow > throwTime) {
          const thrower = Math.random() < 0.5 ? H.pick(team1) : H.pick(team2);
          const target = Math.random() < 0.5 ? H.pick(team2) : H.pick(team1);
          H.pose(thrower, 'toss'); H.face(thrower, target);
          H.kick(thrower.x, thrower.z, 2, '#f6f9fc'); // scoops snow off the ground before the throw
          // a real snowball scooped from the ground snow: leaves the hand, arcs across, bursts where it lands (a hit if on target)
          const hit = thrower !== target && H.rnd() < 0.3, ball = H.prop(kit.snowball(), { at: { x: thrower.x, z: thrower.z }, origin: 'natural' });
          const from = { x: thrower.x, z: thrower.z }, to = { x: target.x + (hit ? 0 : (Math.random() - 0.5) * 2.4), z: target.z + (hit ? 0 : (Math.random() - 0.5) * 2) };
          const dur = 0.55 + Math.hypot(to.x - from.x, to.z - from.z) * 0.07;
          H.each((dt, ht) => {
            const u = Math.min(1, ht / dur);
            ball.position.set(from.x + (to.x - from.x) * u, geo.streetY + 1.15 + Math.sin(u * Math.PI) * 0.9 - u * 0.75, from.z + (to.z - from.z) * u);
            if (u < 1) return false;
            for (let k = 0; k < 6; k++) H.puff(to.x + (Math.random() - 0.5) * 0.4, 0.5 + Math.random() * 0.4, to.z + (Math.random() - 0.5) * 0.4, { color: '#f6f9fc', size: 0.2, grow: 1.6, life: 0.8, vy: 0.5, opacity: 0.85 });
            H.drop(ball);
            if (hit && !splatted.has(target)) { H.pose(target, 'splat'); splatted.add(target); }
            return true;
          });
          lastThrow = t;
        }
        return t > duration;
      }, duration + 2);
      for (const p of splatted) H.pose(p, 'standUp');
      yield H.wait(1.2);
      for (const p of fighters) H.pose(p, 'idle');
      for (const p of fighters) { H.pose(p, 'wave'); } yield H.wait(1.4);
      for (const p of fighters) H.pose(p, 'idle');
    },
  });

  // 3. snowmanContest - two teams pack snow, judge brings a real scoring ledger out of a door, inspects both, carries it back
  R.scenario({
    id: 'snowmanContest', cat: 'sport', maxDur: 195, cooldown: 600, watch: 1.3, dormant: 0.3,
    weight: (c) => (c.night > 0.65 || c.precipI < 0.35 ? 0 : 1) * (c.snowy || c.rainy ? 1 : 0) * (c.free >= 5 ? 1 : 0),
    *run(H, c) {
      const area = { x: 0, z: 3.4 }; // open stretch of street, in front of the square
      const wantKids = Math.random() < 0.5, nBuilders = Math.round(H.rnd(5, 6));
      const builders = H.actors(nBuilders, { kid: wantKids, near: area, fuzz: 12, min: 4 })
        || H.actors(nBuilders, { near: area, fuzz: 12, min: 4, prefer: wantKids ? (p) => p.kid : undefined });
      if (!builders) return;
      const judge = H.actors(1, { near: area, fuzz: 15, exclude: builders });
      if (!judge) return;
      const half = Math.floor(builders.length / 2);
      const site1 = { x: area.x - 2.0, z: area.z }, site2 = { x: area.x + 2.0, z: area.z };
      const team1 = builders.slice(0, half), team2 = builders.slice(half);
      const slots = (team, site) => team.map((p, i) => {
        const angle = (i - (team.length - 1) / 2) * (team.length === 2 ? 1.8 : 1.35);
        return [p, { x: site.x + Math.sin(angle) * 1.22, z: site.z - Math.cos(angle) * 1.22 }, { tol: .22 }];
      });
      yield H.walkAll([...slots(team1, site1), ...slots(team2, site2)]);
      // Only packed snow: each layer grows under the builders' hands, not a completed prop popping in.
      const figures = [site1, site2].map((site, idx) => {
        for (const p of idx ? team2 : team1) { H.face(p, site); H.pose(p, 'crouch'); }
        const snow = new THREE.Group(); snow.name = 'packedSnow';
        for (const [radius, height] of [[.55,.43],[.41,1.14],[.30,1.69]]) {
          const layer = kit.snowball(); layer.position.y = height; layer.scale.setScalar(.001);
          layer.userData.radius = radius; snow.add(layer);
        }
        snow.rotation.z = idx ? .06 : -.06;
        return H.prop(snow, {at:site, origin:'natural'});
      });
      const pack = H.each((dt,t) => {
        for (const figure of figures) figure.children.forEach((layer,i) => {
          const progress = Math.min(1,Math.max(.001,t/2-i));
          layer.scale.setScalar(layer.userData.radius * progress / .11);
        });
        if (t >= 3) for (const p of builders) H.pose(p,'reach');
        return t >= 6;
      });
      const fetchWait = H.fetchFromDoor(judge[0], () => kit.tool.clipboard(), { house: H.nearestHouse(area), hand: 'A' });
      yield [fetchWait, pack];
      const clipCarry = fetchWait.value;
      for (const p of builders) H.pose(p, 'idle');
      yield H.walk(judge[0], area, { travelPose: 'carry' });
      H.pose(judge[0], 'reach');
      H.face(judge[0], site1); yield H.wait(2.2);
      H.face(judge[0], site2); yield H.wait(2.2);
      H.pose(judge[0], 'idle');
      const winner = H.rnd() < 0.5 ? team1 : team2;
      const loser = winner === team1 ? team2 : team1;
      for (const p of winner) H.pose(p, 'cheer');
      for (const p of loser) H.pose(p, 'shrug');
      H.pose(judge[0], 'wave');
      yield H.wait(1.8);
      for (const p of builders) H.pose(p, 'idle');
      for (const p of judge) H.pose(p, 'idle');
      // Ledger goes back inside the same door.
      yield H.returnToOrigin(judge[0], clipCarry);
      for (const p of builders) H.pose(p, 'crouch');
      // Pack the mounds back into the street before the teams disperse.
      yield H.each((dt,t) => {
        const k = Math.max(.001, 1 - t/2.5);
        for (const f of figures) f.scale.set(1 + .3*(1-k), k, 1 + .3*(1-k));
        return t >= 2.5;
      });
      for (const f of figures) H.drop(f);
      for (const p of builders) H.pose(p, 'idle');
    },
  });

  // 4. tugOfWar - 2v2 along the real braided tug_rope, lifted off the supply stand and carried back to it
  R.scenario({
    id: 'tugOfWar', cat: 'sport', maxDur: 185, cooldown: 500, watch: 1.3, dormant: 0.3,
    weight: (c) => (c.night > 0.65 || c.stormy ? 0 : 1) * (c.free >= 4 ? 1 : 0),
    *run(H, c) {
      const area = H.streetPt({ z0: -18, z1: 10 });
      const pullers = H.actors(4, { near: area, fuzz: 10 });
      if (!pullers) return;
      const side1 = pullers.slice(0, 2), side2 = pullers.slice(2, 4);
      const p1 = { x: area.x - 1.7, z: area.z }, p2 = { x: area.x + 1.7, z: area.z };

      // Real 3 m braided hempen tug_rope: lifted off the nearest supply stand, carried out, laid down at the line.
      const ropeCarry = yield H.fetchFromStand(side1[0], () => kit.tugRope(), { hand: 'both' });
      const rope = yield H.stageProp(side1[0], ropeCarry, area);
      const ropeX = rope.position.x;

      yield H.walkAll([...side1.map((p) => [p, p1]), ...side2.map((p) => [p, p2])]);
      for (const p of side1) H.face(p, p2);
      for (const p of side2) H.face(p, p1);
      for (const p of pullers) H.pose(p, 'hold2h');
      yield H.wait(0.8);
      let t = 0, power1 = 0, power2 = 0;
      const duration = 6 + Math.random() * 4;
      yield H.until(() => {
        t += 0.05;
        power1 = H.clamp(power1 + H.rnd(-0.15, 0.25), -1, 1);
        power2 = H.clamp(power2 + H.rnd(-0.15, 0.25), -1, 1);
        rope.position.x = ropeX + (power1 - power2) * 0.45;
        rope.rotation.y = (power1 - power2) * 0.06;
        return t > duration;
      }, duration + 1);
      const winner = power1 > power2 ? side1 : side2;
      const loser = winner === side1 ? side2 : side1;
      for (const p of winner) H.pose(p, 'cheer');
      for (const p of loser) { H.pose(p, 'stumble'); H.react(p, 'startle'); }
      yield H.wait(1.5);
      for (const p of pullers) H.pose(p, 'idle');
      // Coil it up, carry it back to the stand it came from.
      const picked = yield H.pickupProp(side1[0], rope, { hand: 'both' });
      yield H.returnToOrigin(side1[0], picked);
    },
  });

  // 5. hopscotch - kid brings the chalk box out of a door, chalks a court, hops the squares, carries chalk home
  R.scenario({
    id: 'hopscotch', cat: 'sport', maxDur: 175, cooldown: 450, watch: 1.2, dormant: 0.4,
    weight: (c) => (c.night > 0.65 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const area = H.streetPt({ z0: -16, z1: 8 });
      const kids = H.actors(1, { kid: true, near: area, fuzz: 10 });
      if (!kids) return;
      const kid = kids[0];
      const court = { x: area.x, z: area.z };

      // Real wooden chalk_box from the nearest house door, set down beside the court.
      const chalkCarry = yield H.fetchFromDoor(kid, () => kit.tool.chalkBox(), { house: H.nearestHouse(court), hand: 'A' });
      const chalk = yield H.stageProp(kid, chalkCarry, { x: court.x + 0.6, z: court.z - 0.9 }, { y: geo.streetY + 0.03 });

      yield H.walk(kid, court, { tol: 0.3 });
      H.face(kid, { x: court.x, z: court.z + 1 });
      H.pose(kid, 'crouch');
      for (let i = 0; i < 4; i++) { H.kick(court.x + H.rnd(-0.4, 0.4), court.z + H.rnd(-0.6, 0.6), 1, '#eef3f8'); yield H.wait(0.6); }
      H.pose(kid, 'idle');
      yield H.wait(0.4);
      for (let i = 0; i < 7 + Math.floor(Math.random() * 3); i++) {
        H.pose(kid, 'jump');
        H.kick(kid.x, kid.z, 1, '#eef3f8');
        yield H.wait(0.6);
        H.pose(kid, 'idle');
        yield H.wait(0.3);
      }
      H.pose(kid, 'wave'); yield H.wait(1.2);
      H.pose(kid, 'idle'); yield H.wait(0.5);

      const picked = yield H.pickupProp(kid, chalk, { hand: 'A' });
      yield H.returnToOrigin(kid, picked);
    },
  });

  // 6. leapfrog - three kids in a line
  R.scenario({
    id: 'leapfrog', cat: 'sport', maxDur: 120, cooldown: 480, watch: 1.2, dormant: 0.35,
    weight: (c) => (c.night > 0.65 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      // Pick an open lane whose full leapfrog span (z-2.6..z+2.6, x-0.7..x+0.7) clears every obstacle (campfire, benches, stalls)
      const laneClear = (pt) => {
        if (!pt) return false;
        for (const dx of [-0.7, 0, 0.7]) {
          for (let dz = -2.6; dz <= 2.61; dz += 0.65) {
            if (!H.geo.free({ x: pt.x + dx, z: pt.z + dz })) return false;
          }
        }
        return true;
      };
      let area = null;
      for (let tries = 0; tries < 36; tries++) {
        const cand = H.streetPt({ z0: -16, z1: 8 });
        if (laneClear(cand)) { area = cand; break; }
      }
      if (!area) {
        const fallbacks = [{ x: -2.6, z: 3.0 }, { x: 2.8, z: 3.0 }, { x: -2.4, z: -13.0 }, { x: 2.4, z: -13.0 }];
        area = fallbacks.find(laneClear) || null;
      }
      if (!area) return;

      const kids = H.actors(3, { kid: true, near: area, fuzz: 12, min: 3 });
      if (!kids) return;

      // 4 fixed clear slots along the verified lane: 3 kids occupy 3 slots and leap into the empty 4th slot,
      // staying 100% inside the cleared lane and never landing inside an obstacle or on top of another child.
      const slots = [
        { x: area.x, z: area.z - 1.95 },
        { x: area.x, z: area.z - 0.65 },
        { x: area.x, z: area.z + 0.65 },
        { x: area.x, z: area.z + 1.95 },
      ];
      const atSlot = [0, 1, 2];
      let freeSlot = 3;
      yield H.walkAll(kids.map((k, i) => [k, slots[atSlot[i]]]), { tol: 0.25 });
      for (const k of kids) H.pose(k, 'crouch');
      yield H.wait(0.8);
      for (let round = 0; round < 4 + Math.floor(Math.random() * 2); round++) {
        // Pick the kid farthest along the lane from the open slot so they leapfrog over the other two crouched kids
        let jumperIdx = 0, bestD = -1;
        for (let i = 0; i < 3; i++) {
          const d = Math.abs(slots[atSlot[i]].z - slots[freeSlot].z);
          if (d > bestD) { bestD = d; jumperIdx = i; }
        }
        const jumper = kids[jumperIdx];
        const target = { x: slots[freeSlot].x, y: geo.streetY, z: slots[freeSlot].z };
        if (!H.geo.free(target)) break;
        H.pose(jumper, 'jump');
        H.kick(jumper.x, jumper.z, 2);
        const leapDur = Math.max(0.65, Math.hypot(target.x - jumper.x, target.z - jumper.z) / 2.8);
        yield H.ease(jumper, target, leapDur, { arc: 0.58, maxSpeed: 2.4 });
        H.pose(jumper, 'crouch');
        const oldSlot = atSlot[jumperIdx];
        atSlot[jumperIdx] = freeSlot;
        freeSlot = oldSlot;
        yield H.wait(0.4);
      }
      for (const k of kids) H.pose(k, 'idle'); yield H.wait(1.2);
    },
  });

  // 7. racesToTheFire - 3 villagers sprint to the plaza fire, winner cheers, loser slumps. Pure bodies, no props.
  R.scenario({
    id: 'racesToTheFire', cat: 'sport', maxDur: 140, cooldown: 500, watch: 1.3, dormant: 0.25,
    weight: (c) => (c.night > 0.65 || c.stormy ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const start = H.streetPt({ z0: -26, z1: -15 });
      const racers = H.actors(3, { near: start, fuzz: 10, min: 3 });
      if (!racers) return;
      const fire = H.geo.fire || { x: 0, z: -6 };
      yield H.walkAll(racers.map((r) => [r, start]));
      for (const r of racers) H.face(r, fire);
      yield H.wait(0.5);
      const walks = racers.map((r) => H.walk(r, { x: fire.x + H.rnd(-1, 1), z: fire.z }, { run: true }));
      yield walks;
      const winner = H.pick(racers);
      for (const r of racers) {
        if (r === winner) {
          H.pose(r, 'cheer'); H.react(r, 'notice');
        } else {
          H.pose(r, 'fall');
        }
      }
      yield H.wait(1.8);
      for (const r of racers) H.pose(r, 'idle');
      yield H.wait(0.6);
    },
  });

  // 8. hoopRolling - kid brings the real Blender iron-banded hoop out of a door and rolls it down the street, then carries it home
  R.scenario({
    id: 'hoopRolling', cat: 'sport', maxDur: 165, cooldown: 420, watch: 1.1, dormant: 0.4,
    weight: (c) => (c.night > 0.65 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const start = H.streetPt({ z0: -18, z1: 2 });
      const kid = H.actors(1, { kid: true, near: start, fuzz: 10 });
      if (!kid) return;
      const ch = kid[0];

      // Real rolling_hoop from the nearest house door, set upright on the street.
      const hoopCarry = yield H.fetchFromDoor(ch, () => kit.rollingHoop(), { hand: 'A' });
      const hoop = yield H.stageProp(ch, hoopCarry, start);

      const laneX = hoop.position.x;
      const z0 = hoop.position.z;
      const endZ = z0 + 8.5;
      const speed = 1.15, radius = 0.30;
      yield H.walk(ch, { x: laneX + 0.62, z: z0 - 0.05 }, { tol: 0.3, speed: 1.0 });
      H.face(ch, { x: laneX, z: endZ });
      yield H.wait(0.3);

      // The hoop rolls along +Z with its rim turning exactly to the distance travelled; the kid keeps pace beside it.
      H.each((dt) => {
        if (!hoop.parent) return true;
        hoop.position.z += speed * dt;
        hoop.rotation.x += (speed / radius) * dt;
        hoop.position.x = laneX + Math.sin(hoop.position.z * 0.4) * 0.12;
        return hoop.position.z >= endZ;
      });
      yield [H.walk(ch, { x: laneX + 0.62, z: endZ }, { speed }), H.until(() => hoop.position.z >= endZ - 0.02, 14)];

      H.pose(ch, 'wave'); yield H.wait(1.2);
      H.pose(ch, 'idle'); yield H.wait(0.3);
      const picked = yield H.pickupProp(ch, hoop, { hand: 'A' });
      yield H.returnToOrigin(ch, picked);
    },
  });

  // 9. kiteFlying - kid brings the real diamond kite out of a door, launches it overhead on the breeze, reels it in, carries it home
  R.scenario({
    id: 'kiteFlying', cat: 'sport', maxDur: 185, cooldown: 550, watch: 1.2, dormant: 0.2,
    weight: (c) => (c.night > 0.65 || c.wind < 0.4 ? 0 : 1) * (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const area = H.streetPt({ z0: -20, z1: 8 });
      const flyer = H.actors(1, { kid: true, near: area, fuzz: 12 });
      if (!flyer) return;
      const helper = H.actors(1, { kid: false, near: area, fuzz: 12, exclude: flyer });
      if (!helper) return;
      const pt = area;
      yield H.walkAll([...flyer.map((f) => [f, pt]), ...helper.map((h) => [h, { x: pt.x + 1, z: pt.z }])]);

      // Real diamond kite from the nearest house door, laid by the kid's feet ready to launch.
      const kiteCarry = yield H.fetchFromDoor(flyer[0], () => kit.kite(), { house: H.nearestHouse(pt), hand: 'A' });
      const kite = yield H.stageProp(flyer[0], kiteCarry, { x: pt.x + 0.5, z: pt.z + 0.6 }, { y: geo.streetY + 0.25, yaw: Math.PI });

      H.pose(flyer[0], 'reach'); H.pose(helper[0], 'point');
      yield H.wait(0.6);

      // Launch: the kite stands up into the breeze and climbs on a taut line.
      let kt = 0;
      H.each((dt) => {
        if (!kite.parent) return true;
        kt += dt;
        const climb = Math.min(1, kt / 2.4);
        kite.position.set(
          pt.x + 0.5 + Math.sin(kt * 0.8) * 0.8,
          geo.streetY + 0.25 + climb * 3.2 + Math.sin(kt * 1.7) * 0.12,
          pt.z + 0.6 - kt * 0.12,
        );
        kite.rotation.x = -(Math.PI / 2) * Math.min(1, climb * 1.25);
        kite.rotation.y = Math.sin(kt * 0.6) * 0.3;
        kite.rotation.z = Math.sin(kt * 1.5) * 0.12;
        return kt >= 10;
      });
      yield H.until(() => kt >= 10, 13);

      // Reel it back in hand over hand until it settles at the kid's feet.
      const fromP = kite.position.clone();
      const fromRotX = kite.rotation.x;
      const reelDur = 3.4;
      let rt = 0;
      H.each((dt) => {
        if (!kite.parent) return true;
        rt += dt;
        const u = Math.min(1, rt / reelDur), e = u * u * (3 - 2 * u);
        kite.position.set(
          H.lerp(fromP.x, pt.x + 0.45, e),
          H.lerp(fromP.y, geo.streetY + 0.3, e),
          H.lerp(fromP.z, pt.z + 0.55, e),
        );
        kite.rotation.x = H.lerp(fromRotX, 0, e);
        kite.rotation.y = H.lerp(kite.rotation.y, 0, Math.min(1, dt * 2.4));
        kite.rotation.z = H.lerp(kite.rotation.z, 0, Math.min(1, dt * 2.4));
        return u >= 1;
      });
      yield H.until(() => rt >= reelDur, 5);

      H.pose(flyer[0], 'idle'); H.pose(helper[0], 'cheer');
      yield H.wait(1.1);
      H.pose(helper[0], 'idle');
      const picked = yield H.pickupProp(flyer[0], kite, { hand: 'A' });
      yield H.returnToOrigin(flyer[0], picked);
      for (const p of [...flyer, ...helper]) H.pose(p, 'idle');
    },
  });

  // 10. tagChase - kids tag each other, one frozen "it". Pure running, no props.
  R.scenario({
    id: 'tagChase', cat: 'sport', maxDur: 130, cooldown: 480, watch: 1.3, dormant: 0.3,
    weight: (c) => (c.night > 0.65 || c.stormy ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const area = H.streetPt({ z0: -20, z1: 10 });
      const kids = H.actors(3, { kid: true, near: area, fuzz: 12, min: 3 });
      if (!kids) return;
      const it = H.pick(kids);
      const others = kids.filter((k) => k !== it);
      yield H.walkAll(kids.map((k) => [k, area]));
      H.pose(it, 'point'); yield H.wait(0.8);
      let t = 0, lastChase = -2;
      yield H.until(() => {
        t += 0.05;
        if (t - lastChase > 1.5 && H.rnd() < 0.4) {
          const chaser = H.rnd() < 0.5 ? it : H.pick(others);
          const target = kids.find((k) => k !== chaser);
          const dest = { x: area.x + H.rnd(-2, 2), z: area.z + H.rnd(-2, 2) };
          H.walk(target, dest, { run: true, tol: 0.8 });
          H.pose(chaser, 'run');
          lastChase = t;
        }
        return t > 8 + Math.random() * 3;
      }, 12);
      const newIt = H.pick(kids);
      H.pose(newIt, 'point');
      for (const k of kids) if (k !== newIt) H.pose(k, 'idle');
      yield H.wait(1.2);
      for (const k of kids) H.pose(k, 'idle');
    },
  });

  // 11. skippingRope - kid fetches the real jump_rope out of a door, two turn, one jumps, rope goes back home
  R.scenario({
    id: 'skippingRope', cat: 'sport', maxDur: 165, cooldown: 450, watch: 1.2, dormant: 0.35,
    weight: (c) => (c.night > 0.65 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const area = H.streetPt({ z0: -16, z1: 8 });
      const kids = H.actors(3, { kid: true, near: area, fuzz: 10, min: 3 });
      if (!kids) return;
      const jumper = kids[0], turner1 = kids[1], turner2 = kids[2];
      const pt1 = { x: area.x - 1.2, z: area.z }, pt2 = { x: area.x + 1.2, z: area.z }, ptJ = { x: area.x, z: area.z };

      // Real coiled hemp jump_rope out of the nearest house door.
      const ropeCarry = yield H.fetchFromDoor(turner1, () => kit.tool.jumpRope(), { house: H.nearestHouse(area), hand: 'A' });

      yield H.walkAll([[jumper, ptJ], [turner1, pt1], [turner2, pt2]]);
      H.pose(turner1, 'swing'); H.pose(turner2, 'swing');
      yield H.wait(0.5);
      for (let i = 0; i < 8 + Math.floor(Math.random() * 4); i++) {
        H.pose(jumper, 'jump');
        yield H.wait(0.5);
        H.pose(jumper, 'idle');
        yield H.wait(0.3);
      }
      if (H.rnd() < 0.3) {
        H.pose(jumper, 'fall');
        yield H.wait(0.8);
        H.pose(jumper, 'idle');
      }
      H.pose(turner1, 'idle'); H.pose(turner2, 'idle');
      yield H.wait(0.6);
      yield H.returnToOrigin(turner1, ropeCarry);
      for (const k of kids) H.pose(k, 'idle');
    },
  });

  // 12. iceSlideLine - kids take a running slide along an icy patch, someone wipes out. Pure bodies, no props.
  R.scenario({
    id: 'iceSlideLine', cat: 'sport', maxDur: 140, cooldown: 480, watch: 1.2, dormant: 0.3,
    weight: (c) => (c.night > 0.65 || c.precipI < 0.2 ? 0 : 1) * (c.snowy || c.rainy ? 1 : 0) * (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const area = H.streetPt({ z0: -18, z1: 8 });
      const kids = H.actors(H.rnd(2, 3), { kid: true, near: area, fuzz: 12, min: 2 });
      if (!kids) return;
      const iceStart = { x: area.x - 1.5, z: area.z };
      const iceEnd = { x: area.x + 1.5, z: area.z };
      yield H.walkAll(kids.map((k) => [k, { x: iceStart.x, z: iceStart.z - 2 }]));
      for (let i = 0; i < kids.length; i++) {
        const kid = kids[i];
        const dest = { x: iceEnd.x + H.rnd(-0.5, 0.5), z: iceEnd.z + H.rnd(-0.3, 0.3) };
        H.pose(kid, 'run');
        H.kick(kid.x, kid.z, 2);
        yield H.walk(kid, dest, { speed: 1.6 });
        if (H.rnd() < 0.4) {
          H.pose(kid, 'fall');
          yield H.wait(0.7);
          H.pose(kid, 'idle');
        } else {
          H.pose(kid, 'wave');
          yield H.wait(0.5);
          H.pose(kid, 'idle');
        }
        yield H.wait(0.5);
      }
      for (const k of kids) H.pose(k, 'idle'); yield H.wait(0.8);
    },
  });
}
