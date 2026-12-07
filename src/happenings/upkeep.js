// UPKEEP: daily texture tasks at the houses, cheap background scenes.
import * as THREE from 'three';
import { rbox, cyl, ball } from '../shapes.js';

export default function register(R) {
  const { kit, geo } = R;

  // ---- #95: gutterClear - shovel debris from a roof edge
  R.scenario({
    id: 'gutterClear', cat: 'upkeep', maxDur: 80, cooldown: 300, watch: 0.9, dormant: 0.8,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const house = H.randomHouse();
      if (!house) return;
      const ch = H.actors(1, { near: house.door, fuzz: 6 });
      if (!ch) return;
      const actor = ch[0];
      
      // position at the house door
      const pos = { x: house.door.x + 0.3, z: house.door.z - 0.3 };
      yield H.walk(actor, pos);
      H.face(actor, house.door);
      
      // mime shoveling from a gutter-high point
      const workPt = { x: house.door.x, y: 2.0, z: house.door.z };
      H.work(actor, workPt, { rate: 1.2, amp: 0.6, lean: 0.08 });
      H.pose(actor, 'sweep');
      yield H.wait(5);
      H.stopWork(actor);
      
      H.pose(actor, 'idle');
      yield H.wait(0.3);
    },
  });

  // ---- #96: stoopSweeping - sweep a doorstep
  R.scenario({
    id: 'stoopSweeping', cat: 'upkeep', maxDur: 80, cooldown: 300, watch: 1, dormant: 0.85,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.6 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const house = H.randomHouse();
      if (!house) return;
      const ch = H.actors(1, { near: house.door, fuzz: 6 });
      if (!ch) return;
      const actor = ch[0];
      
      // walk to the doorstep
      const pos = { x: house.door.x, z: house.door.z };
      yield H.walk(actor, pos);
      H.face(actor, house.p || house.door);
      
      // sweep the doorstep: work motion + sweep pose
      const workPt = { x: house.door.x, y: geo.streetY + 0.1, z: house.door.z };
      H.work(actor, workPt, { rate: 1.3, amp: 0.5, lean: 0.1 });
      H.pose(actor, 'sweep');
      yield H.wait(8);
      H.stopWork(actor);
      
      H.pose(actor, 'idle');
      yield H.wait(0.3);
    },
  });

  // ---- #97: windowWash - wash a window
  R.scenario({
    id: 'windowWash', cat: 'upkeep', maxDur: 80, cooldown: 300, watch: 1, dormant: 0.8,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const house = H.randomHouse();
      if (!house) return;
      const ch = H.actors(1, { near: house.door, fuzz: 6 });
      if (!ch) return;
      const actor = ch[0];
      
      // approach the house near the front facade (offset along the wall tangent so it stays outside the house footprint)
      const tx = Math.cos(house.yaw || 0), tz = -Math.sin(house.yaw || 0);
      const pos = { x: house.door.x + tx * 0.65, z: house.door.z + tz * 0.65 };
      yield H.walk(actor, pos);
      H.face(actor, house.p || house.door);
      
      // reach up to wash window
      const windowPt = { x: house.door.x + tx * 0.4, y: 1.6, z: house.door.z + tz * 0.4 };
      H.work(actor, windowPt, { rate: 1.0, amp: 0.4, lean: 0.05 });
      H.pose(actor, 'reach');
      yield H.wait(8);
      H.stopWork(actor);
      
      H.pose(actor, 'idle');
      yield H.wait(0.3);
    },
  });

  // ---- #98: laundryLine - hang and later take down sheets
  R.scenario({
    id: 'laundryLine', cat: 'upkeep', maxDur: 110, cooldown: 420, watch: 1.1, dormant: 0.9,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.3 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const house = H.randomHouse();
      if (!house) return;
      const ch = H.actors(1, { near: house.door, fuzz: 6 });
      if (!ch) return;
      const actor = ch[0];
      
      // position outside the house along its front/side yard (using outward + tangent so it never lands inside the building)
      const ox = Math.sin(house.yaw || 0), oz = Math.cos(house.yaw || 0);
      const tx = Math.cos(house.yaw || 0), tz = -Math.sin(house.yaw || 0);
      const yardPos = H.geo.snap({ x: house.door.x + ox * 0.8 + tx * 1.1, z: house.door.z + oz * 0.8 + tz * 1.1 }, 3) || house.door;
      yield H.walk(actor, yardPos);
      H.face(actor, house.door);
      
      // build clothesline props
      const post1 = H.prop(kit.post(1.1), { at: { x: yardPos.x - 0.8, z: yardPos.z }, y: geo.streetY });
      const post2 = H.prop(kit.post(1.1), { at: { x: yardPos.x + 0.8, z: yardPos.z }, y: geo.streetY });
      
      // create sheet pieces
      const sheet1 = H.prop(rbox(0.5, 0.8, 0.02, '#f4f8fc', { r: 0.02 }), { at: { x: yardPos.x - 0.3, z: yardPos.z - 0.1, y: geo.streetY + 0.6 } });
      const sheet2 = H.prop(rbox(0.5, 0.8, 0.02, '#f4f8fc', { r: 0.02 }), { at: { x: yardPos.x + 0.3, z: yardPos.z - 0.1, y: geo.streetY + 0.6 } });
      
      // sheets sway gently
      let swayT = 0;
      H.each((dt) => {
        swayT += dt;
        const sway = Math.sin(swayT * 1.2) * 0.08;
        sheet1.rotation.z = sway * 0.3;
        sheet2.rotation.z = -sway * 0.3;
      });
      
      // actor hangs sheets
      H.pose(actor, 'reach');
      yield H.wait(5);
      
      // let them hang
      H.pose(actor, 'idle');
      yield H.wait(5);
      
      // take them down
      H.pose(actor, 'reach');
      yield H.wait(2);
      
      H.drop(sheet1);
      H.drop(sheet2);
      
      H.pose(actor, 'idle');
      yield H.wait(0.3);
    },
  });

  // ---- #99: tarpOverStall - cover market goods before snow
  R.scenario({
    id: 'tarpOverStall', cat: 'upkeep', maxDur: 80, cooldown: 300, watch: 0.95, dormant: 0.75,
    weight: (c) => (c.precipI < 0.4 && c.night < 0.6 ? 1 : 0) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const stallPt = H.streetPt({ z0: -20, z1: -5 });
      if (!stallPt) return;
      const ch = H.actors(1, { near: stallPt, fuzz: 6 });
      if (!ch) return;
      const actor = ch[0];
      
      yield H.walk(actor, stallPt);
      
      // create stall with crates
      const crate1 = H.prop(kit.crate(), { at: { x: stallPt.x - 0.4, z: stallPt.z }, y: geo.streetY });
      const crate2 = H.prop(kit.crate(), { at: { x: stallPt.x + 0.4, z: stallPt.z }, y: geo.streetY });
      
      // place tarp over stall
      const tarp = H.prop(kit.tarp('#4b6a8a'), { at: { x: stallPt.x, z: stallPt.z, y: geo.streetY + 0.5 } });
      
      // actor arranges tarp
      H.work(actor, { x: stallPt.x, y: geo.streetY + 0.5, z: stallPt.z }, { rate: 1.0, amp: 0.4 });
      H.pose(actor, 'reach');
      yield H.wait(6);
      H.stopWork(actor);
      
      H.pose(actor, 'idle');
      yield H.wait(0.3);
    },
  });

  // ---- #100: lampLighterRound - walk to street lamps at dusk and mime lighting
  R.scenario({
    id: 'lampLighterRound', cat: 'upkeep', maxDur: 110, cooldown: 600, watch: 1.2, dormant: 0.9,
    weight: (c) => (c.night > 0.3 && c.night < 0.75 ? 1 : 0) * (c.free >= 1 ? 1 : 0),
    *run(H, c) {
      const ch = H.actors(1, { near: { x: 0, z: -16 }, fuzz: 10 });
      if (!ch) return;
      const actor = ch[0];
      
      // lamp lighter carries a lantern
      const lantern = H.item(actor, kit.lantern(), 'B');
      
      // visit 2-3 nearby street lamps in walking order along the street (no back-and-forth zigzags)
      const basePoints = [
        { x: -2.0, z: -40 }, { x: 2.0, z: -40 }, { x: -2.5, z: -25 }, { x: 2.5, z: -25 },
        { x: -2.0, z: -10 }, { x: 2.0, z: -10 }, { x: -1.5, z: 2 }, { x: 1.5, z: 2 },
      ];
      const visitCount = 2 + Math.floor(Math.random() * 2);
      const ax = actor.root.position.x, az = actor.root.position.z;
      const ordered = basePoints.slice().sort((a, b) => Math.hypot(a.x - ax, a.z - az) - Math.hypot(b.x - ax, b.z - az)).slice(0, visitCount);
      for (const lampPt of ordered) {
        const approachPt = { x: lampPt.x + (Math.random() - 0.5) * 0.6, z: lampPt.z - 0.4 };
        yield H.walk(actor, approachPt);
        H.face(actor, lampPt);
        H.pose(actor, 'reach');
        yield H.wait(1);
        H.pose(actor, 'idle');
      }
      
      H.pose(actor, 'idle');
      yield H.wait(0.3);
    },
  });
}
