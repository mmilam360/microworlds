// UPKEEP: daily texture tasks at the houses & market stalls.
// Every tool (ladder, shovel, push broom, bucket, laundry basket, folded tarp, oil can, brass lantern)
// is physically fetched from a real house door or supply stand and carried back when finished.
import * as THREE from 'three';
import { rbox, cyl } from '../shapes.js';

export default function register(R) {
  const { kit, geo } = R;

  // ---- #83: gutterClear - fetch ladder + shovel + wood bucket from door, climb rungs, clear eaves, return inside
  R.scenario({
    id: 'gutterClear', cat: 'upkeep', maxDur: 200, cooldown: 300, watch: 0.9, dormant: 0.8,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const house = H.randomHouse(); if (!house) return;
      const ch = H.actors(1, { near: house.door, fuzz: 6 }); if (!ch) return;
      const actor = ch[0];
      const yaw = house.yaw || 0;
      const ox = Math.sin(yaw), oz = Math.cos(yaw);
      const tx = Math.cos(yaw), tz = -Math.sin(yaw);
      const ladPt = geo.snap({ x: house.door.x + ox * 0.55, z: house.door.z + oz * 0.55 }, 2.5) || house.door;
      const standPt = geo.snap({ x: house.door.x + ox * 1.0, z: house.door.z + oz * 1.0 }, 2.5) || ladPt;
      const bktPt = geo.snap({ x: standPt.x + tx * 0.6, z: standPt.z + tz * 0.6 }, 2) || standPt;

      const ladCarry = yield H.fetchFromDoor(actor, () => kit.tool.ladder(), { house, hand: 'both' });
      const lad = yield H.stageProp(actor, ladCarry, ladPt, { stagedMesh: kit.ladder(2.3), yaw: yaw + Math.PI });
      const bktCarry = yield H.fetchFromDoor(actor, () => kit.tool.bucket(), { house, hand: 'A' });
      const bkt = yield H.stageProp(actor, bktCarry, bktPt, { stagedMesh: kit.woodBucket() });
      const shovelCarry = yield H.fetchFromDoor(actor, () => kit.tool.shovel(), { house, hand: 'A' });
      yield H.walk(actor, standPt, { tol: 0.4, travelPose: 'carry' });

      yield H.climbLadder(actor, ladPt, 0.70, { yaw: yaw + Math.PI, dur: 0.85 });
      H.face(actor, house.p || house.door);
      H.pose(actor, 'sweep');
      H.work(actor, { x: house.door.x, y: 1.9, z: house.door.z }, {
        kind: 'shovel', rate: 3.6,
        onScoop: () => H.puff(house.door.x, 1.95, house.door.z, { color: '#dce4ec', size: 0.12, grow: 1.1, life: 0.7, vy: -0.4, opacity: 0.65 }),
      });
      yield H.wait(4.2);
      H.stopWork(actor);
      yield H.descendLadder(actor, standPt, { dur: 0.85 });

      // Knock the scooped debris down into the staged wood bucket before packing up.
      H.face(actor, bkt);
      H.pose(actor, 'crouch');
      H.work(actor, { x: bkt.position.x, y: geo.streetY + 0.25, z: bkt.position.z }, {
        kind: 'shovel', rate: 3.2,
        onScoop: () => H.puff(bkt.position.x, geo.streetY + 0.4, bkt.position.z, { color: '#dce4ec', size: 0.1, grow: 0.9, life: 0.6, vy: -0.2, opacity: 0.6 }),
      });
      yield H.wait(1.2);
      H.stopWork(actor);

      yield H.returnToOrigin(actor, shovelCarry);
      yield H.returnToOrigin(actor, bkt);
      yield H.returnToOrigin(actor, lad, { kind: 'door', house });
    },
  });

  // ---- #84: stoopSweeping - fetch push broom from house door, two-hand sweep doorstep, carry broom back inside
  R.scenario({
    id: 'stoopSweeping', cat: 'upkeep', maxDur: 130, cooldown: 300, watch: 1, dormant: 0.85,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.6 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const house = H.randomHouse(); if (!house) return;
      const ch = H.actors(1, { near: house.door, fuzz: 6 }); if (!ch) return;
      const actor = ch[0];
      const yaw = house.yaw || 0;
      const ox = Math.sin(yaw), oz = Math.cos(yaw);
      const standPt = geo.snap({ x: house.door.x + ox * 0.75, z: house.door.z + oz * 0.75 }, 2.5) || house.door;

      const broomCarry = yield H.fetchFromDoor(actor, () => kit.tool.broom(), { house, hand: 'A' });
      yield H.walk(actor, standPt, { tol: 0.35, travelPose: 'carry' });
      H.face(actor, house.p || house.door);
      H.pose(actor, 'sweep');
      H.work(actor, { x: house.door.x, y: geo.streetY + 0.1, z: house.door.z }, {
        kind: 'sweep', rate: 4.0,
        onScoop: () => H.kick(house.door.x, house.door.z, 2, '#eef3f8'),
      });
      yield H.wait(6.0);
      H.stopWork(actor);
      yield H.returnToOrigin(actor, broomCarry);
    },
  });

  // ---- #85: windowWash - fetch step ladder, bucket & brush from door; dip, climb, wipe glass, pack brush into bucket
  R.scenario({
    id: 'windowWash', cat: 'upkeep', maxDur: 215, cooldown: 300, watch: 1, dormant: 0.8,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const house = H.randomHouse(); if (!house) return;
      const ch = H.actors(1, { near: house.door, fuzz: 6 }); if (!ch) return;
      const actor = ch[0];
      const yaw = house.yaw || 0;
      const tx = Math.cos(yaw), tz = -Math.sin(yaw);
      const pos = geo.snap({ x: house.door.x + tx * 0.75, z: house.door.z + tz * 0.75 }, 2.5) || house.door;
      const ladPt = geo.snap({ x: house.door.x + tx * 1.05, z: house.door.z + tz * 1.05 }, 2.5) || pos;
      const bktPt = geo.snap({ x: house.door.x + tx * 1.65, z: house.door.z + tz * 1.65 }, 2) || pos;

      const ladCarry = yield H.fetchFromDoor(actor, () => kit.tool.stepLadder(), { house, hand: 'both' });
      const lad = yield H.stageProp(actor, ladCarry, ladPt, { stagedMesh: kit.stepLadder(), yaw: yaw + Math.PI });
      const bktCarry = yield H.fetchFromDoor(actor, () => kit.tool.bucket(), { house, hand: 'A' });
      const bkt = yield H.stageProp(actor, bktCarry, bktPt, { stagedMesh: kit.woodBucket() });
      const brushCarry = yield H.fetchFromDoor(actor, () => kit.tool.paintbrush('#eef6ff'), { house, hand: 'A' });

      yield H.walk(actor, pos, { tol: 0.35, travelPose: 'carry' });
      // Dip -> climb -> wipe cycle x2
      for (let pass = 0; pass < 2; pass++) {
        H.face(actor, bkt);
        H.pose(actor, 'crouch');
        H.work(actor, { x: bkt.position.x, y: geo.streetY, z: bkt.position.z }, { kind: 'dip' });
        yield H.wait(1.0);
        H.stopWork(actor);

        yield H.climbLadder(actor, ladPt, 0.95, { yaw: yaw + Math.PI, dur: 1.0 });
        H.face(actor, house.p || house.door);
        H.pose(actor, 'reach');
        H.work(actor, { x: house.door.x + tx * 0.45, y: 1.55, z: house.door.z + tz * 0.45 }, { kind: 'paint', mode: pass ? 'horizontal' : 'vertical', rate: 3.4 });
        yield H.wait(2.8);
        H.stopWork(actor);
        yield H.descendLadder(actor, pos, { dur: 1.0 });
      }

      // The brush physically goes back inside the bucket that was carried out here.
      yield H.packInto(actor, bkt);
      yield H.returnToOrigin(actor, bkt);
      yield H.returnToOrigin(actor, lad, { kind: 'door', house });
    },
  });

  // ---- #86: laundryLine - carry rack & basket from door, hang fetched sheets, take them down INTO basket
  R.scenario({
    id: 'laundryLine', cat: 'upkeep', maxDur: 240, cooldown: 420, watch: 1.1, dormant: 0.9,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.3 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const house = H.randomHouse(); if (!house) return;
      const ch = H.actors(1, { near: house.door, fuzz: 6 }); if (!ch) return;
      const actor = ch[0];
      const yaw = house.yaw || 0;
      const ox = Math.sin(yaw), oz = Math.cos(yaw);
      const tx = Math.cos(yaw), tz = -Math.sin(yaw);
      const yardPos = geo.snap({ x: house.door.x + ox * 0.8 + tx * 1.1, z: house.door.z + oz * 0.8 + tz * 1.1 }, 3) || house.door;
      const basketPt = geo.snap({ x: yardPos.x + tx * 1.25, z: yardPos.z + tz * 1.25 }, 2) || yardPos;

      // Real wooden clothesline rack: two posts and a line, fetched through the doorway and staged as one rig.
      const makeRack = () => {
        const g = kit.G();
        const p1 = kit.post(1.15); p1.position.set(-0.8, 0, 0);
        const p2 = kit.post(1.15); p2.position.set(0.8, 0, 0);
        const line = cyl(0.014, 0.014, 1.62, '#d8d2c4', 6); line.rotation.z = Math.PI / 2; line.position.set(0, 1.06, 0);
        g.add(p1, p2, line);
        return g;
      };
      const rackCarry = yield H.fetchFromDoor(actor, makeRack, { house, hand: 'both' });
      const rack = yield H.stageProp(actor, rackCarry, yardPos, { yaw });

      const basketCarry = yield H.fetchFromDoor(actor, () => kit.tool.laundryBasket(), { house, hand: 'both' });
      const basket = yield H.stageProp(actor, basketCarry, basketPt, { stagedMesh: kit.laundryBasket(), yaw });

      // Each sheet is a real mesh created inside the house, carried out through the door, and staged on the line.
      const hangSheet = function* (side, yawSheet) {
        const sheetCarry = yield H.fetchFromDoor(actor, () => rbox(0.5, 0.8, 0.02, '#f4f8fc', { r: 0.02 }), { house, hand: 'A' });
        const pt = { x: yardPos.x + tx * side, z: yardPos.z + tz * side };
        H.face(actor, { x: pt.x, y: geo.streetY + 1.06, z: pt.z });
        H.pose(actor, 'reach');
        yield H.wait(0.4);
        return yield H.stageProp(actor, sheetCarry, pt, { y: geo.streetY + 0.65, yaw: yawSheet });
      };
      const sheet1 = yield* hangSheet(-0.42, yaw);
      const sheet2 = yield* hangSheet(0.42, yaw);

      let swayT = 0;
      H.each((dt) => {
        swayT += dt;
        const sway = Math.sin(swayT * 1.4) * 0.10;
        if (sheet1.parent) sheet1.rotation.z = sway * 0.35;
        if (sheet2.parent) sheet2.rotation.z = -sway * 0.35;
      });
      yield H.wait(4.5);

      // Take both sheets down and put them physically inside the laundry basket.
      H.pose(actor, 'reach');
      yield H.wait(0.8);
      for (const sheet of [sheet1, sheet2]) {
        yield H.pickupProp(actor, sheet, { hand: 'A' });
        yield H.packInto(actor, basket);
      }

      yield H.returnToOrigin(actor, rack);
      yield H.returnToOrigin(actor, basket);
    },
  });

  // ---- #87: tarpOverStall - fetch folded tarp from the real stand, drape & tie over stall, return it to the stand
  R.scenario({
    id: 'tarpOverStall', cat: 'upkeep', maxDur: 150, cooldown: 300, watch: 0.95, dormant: 0.75,
    weight: (c) => (c.precipI < 0.4 && c.night < 0.6 ? 1 : 0) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const stand = H.supplyStand(H.streetPt({ z0: -20, z1: -5 }));
      const ch = H.actors(1, { near: stand, fuzz: 8 }); if (!ch) return;
      const actor = ch[0];

      const tarpCarry = yield H.fetchFromStand(actor, () => kit.tool.foldedTarp(), { stand, hand: 'both' });
      const tarpStaged = yield H.stageProp(actor, tarpCarry, { x: stand.x, z: stand.z }, { y: geo.streetY + 0.45 });
      H.face(actor, stand);
      H.work(actor, { x: stand.x, y: geo.streetY + 0.55, z: stand.z }, { rate: 3.0, amp: 0.08 });
      H.pose(actor, 'reach');
      yield H.wait(4.2);
      H.stopWork(actor);
      // Refold tarp cleanly and carry it back to the same stand it came from.
      const picked = yield H.pickupProp(actor, tarpStaged, { hand: 'both', carryMesh: kit.tool.foldedTarp() });
      yield H.returnToOrigin(actor, picked);
    },
  });

  // ---- #88: lampLighterRound - fetch lantern & oil can from door, tend lamps in two real beats, return gear
  R.scenario({
    id: 'lampLighterRound', cat: 'upkeep', maxDur: 220, cooldown: 600, watch: 1.2, dormant: 0.9,
    weight: (c) => (c.night > 0.3 && c.night < 0.75 ? 1 : 0) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const ch = H.actors(1, { near: { x: 0, z: -16 }, fuzz: 10 }); if (!ch) return;
      const actor = ch[0];
      const house = H.nearestHouse(actor.root.position) || H.randomHouse(); if (!house) return;

      const basePoints = [
        { x: -2.0, z: -40 }, { x: 2.0, z: -40 }, { x: -2.5, z: -25 }, { x: 2.5, z: -25 },
        { x: -2.0, z: -10 }, { x: 2.0, z: -10 }, { x: -1.5, z: 2 }, { x: 1.5, z: 2 },
      ];
      const ax = actor.root.position.x, az = actor.root.position.z;
      const ordered = basePoints.slice().sort((a, b) => Math.hypot(a.x - ax, a.z - az) - Math.hypot(b.x - ax, b.z - az)).slice(0, 2);
      const approach = (lampPt) => ({ x: lampPt.x, z: lampPt.z - 0.45 });

      // Beat 1: carry the brass lantern from the door and light two lamps.
      const lanternCarry = yield H.fetchFromDoor(actor, () => kit.tool.lantern(), { house, hand: 'A' });
      for (const lampPt of ordered) {
        yield H.walk(actor, approach(lampPt), { travelPose: 'carry' });
        H.face(actor, lampPt);
        H.pose(actor, 'reach');
        H.puff(lampPt.x, 1.95, lampPt.z, { color: '#ffd98a', size: 0.16, grow: 1.4, life: 0.85, vy: 0.35, opacity: 0.8 });
        yield H.wait(1.1);
        H.pose(actor, 'carry');
      }
      yield H.returnToOrigin(actor, lanternCarry);

      // Beat 2: fetch the oil can separately and top up the same lamps; it returns on its own trip.
      const oilCarry = yield H.fetchFromDoor(actor, () => kit.tool.oilCan(), { house, hand: 'A' });
      for (const lampPt of ordered) {
        yield H.walk(actor, approach(lampPt), { travelPose: 'carry' });
        H.face(actor, lampPt);
        H.pose(actor, 'reach');
        H.work(actor, { x: lampPt.x, y: 1.55, z: lampPt.z }, { rate: 2.4, amp: 0.05 });
        H.puff(lampPt.x, 1.55, lampPt.z, { color: '#e8b35a', size: 0.1, grow: 0.8, life: 0.6, vy: -0.2, opacity: 0.65 });
        yield H.wait(1.3);
        H.stopWork(actor);
        H.pose(actor, 'carry');
      }
      yield H.returnToOrigin(actor, oilCarry);
    },
  });
}
