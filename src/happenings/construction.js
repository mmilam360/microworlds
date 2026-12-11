// CONSTRUCTION & IMPROVEMENTS - villagers build, renovate, paint, and embellish the town.
// Every scenario obeys physical object conservation: gear leaves a real house door or supply stand, gets staged on the
// worksite, is used with accurate multi-beat tool IK, then packs back into its own box or is carried home. Nothing is
// manufactured on the street, and no return is ever asserted by a flag instead of a real walk.
import * as THREE from 'three';
import { rbox, cyl, ball, cone } from '../shapes.js';

export default function register(R) {
  const { kit, geo } = R;
  const WOOD = '#9a7048', WOOD_D = '#6f4e30', WOOD_L = '#c19a68', IRON = '#6f6a73';

  // ---- UPGRADE KINDS
  R.upgradeKind('fence', {
    build(u, kit) {
      const g = new THREE.Group();
      const nPanels = 3;
      for (let i = 0; i < nPanels; i++) {
        const panel = kit.fencePanel(u.meta?.paint || '#efe9dc');
        panel.position.x = (i - (nPanels - 1) * 0.5) * 1.3;
        g.add(panel);
      }
      return g;
    },
  });

  R.upgradeKind('doorColour', {
    build(u) {
      const g = new THREE.Group();
      const color = u.meta?.color || '#c8553d';
      const door = rbox(0.6, 2.2, 0.08, color, { r: 0.08 });
      door.position.y = 1.1;
      g.add(door);
      const knob = ball(0.08, IRON, { ws: 10, hs: 8 });
      knob.position.set(0.25, 1.1, 0.045);
      g.add(knob);
      return g;
    },
  });

  R.upgradeKind('flowerBox', {
    build() {
      const g = new THREE.Group();
      const box = rbox(0.6, 0.18, 0.18, '#8b5a3c', { r: 0.015 });
      box.position.y = 0.09;
      g.add(box);
      for (let i = 0; i < 3; i++) {
        const flower = ball(0.08, '#e85d75', { ws: 8, hs: 6 });
        flower.position.set(-0.15 + i * 0.15, 0.2, 0);
        g.add(flower);
      }
      return g;
    },
  });

  R.upgradeKind('lamp', {
    build(u, kit) {
      const g = new THREE.Group();
      const pole = cyl(0.04, 0.045, 2.2, IRON, 8);
      pole.position.y = 1.1;
      g.add(pole);
      const lantern = kit.lantern();
      lantern.position.y = 2.08;
      g.add(lantern);
      return g;
    },
  });

  R.upgradeKind('bench', {
    build() {
      const g = new THREE.Group();
      const seat = rbox(1.2, 0.06, 0.4, WOOD_L, { r: 0.015 });
      seat.position.y = 0.35;
      g.add(seat);
      const back = rbox(1.2, 0.5, 0.05, WOOD_L, { r: 0.015 });
      back.position.set(0, 0.65, -0.22);
      g.add(back);
      for (const x of [-0.5, 0.5]) {
        for (const z of [-0.15, 0.15]) {
          const leg = rbox(0.08, 0.35, 0.08, WOOD, { r: 0.01 });
          leg.position.set(x, 0.175, z);
          g.add(leg);
        }
      }
      return g;
    },
  });

  R.upgradeKind('shed', {
    build() {
      const g = new THREE.Group();
      for (const [x, z] of [[-0.5, 0], [0.5, 0], [0, -0.5], [0, 0.5]]) {
        const wall = rbox(x === 0 ? 1.0 : 0.08, 0.6, z === 0 ? 1.0 : 0.08, WOOD_D, { r: 0.02 });
        wall.position.set(x, 0.3, z);
        g.add(wall);
      }
      const roofL = rbox(0.6, 0.1, 1.08, '#8b5a3c', { r: 0.015 });
      roofL.position.set(-0.3, 0.6, 0);
      roofL.rotation.z = 0.3;
      g.add(roofL);
      const roofR = rbox(0.6, 0.1, 1.08, '#8b5a3c', { r: 0.015 });
      roofR.position.set(0.3, 0.6, 0);
      roofR.rotation.z = -0.3;
      g.add(roofR);
      return g;
    },
  });

  R.upgradeKind('gardenBed', {
    build() {
      const g = new THREE.Group();
      for (const [x, z] of [[-0.4, 0], [0.4, 0], [0, -0.3], [0, 0.3]]) {
        const side = rbox(x === 0 ? 0.8 : 0.1, 0.1, z === 0 ? 0.6 : 0.1, WOOD_L, { r: 0.012 });
        side.position.set(x, 0.05, z);
        g.add(side);
      }
      const soil = rbox(0.7, 0.08, 0.5, '#6b4423', { r: 0.015 });
      soil.position.y = 0.1;
      g.add(soil);
      for (let i = 0; i < 4; i++) {
        const plant = cone(0.08, 0.2, '#4a7c3c', 8);
        plant.position.set((i < 2 ? -0.15 : 0.15), 0.25, (i % 2 ? -0.1 : 0.1));
        g.add(plant);
      }
      return g;
    },
  });

  R.upgradeKind('arch', {
    build() {
      const g = new THREE.Group();
      for (const x of [-0.65, 0.65]) {
        const post = cyl(0.08, 0.1, 1.8, WOOD, 8);
        post.position.set(x, 0.9, 0);
        g.add(post);
      }
      for (let i = 0; i < 7; i++) {
        const a = (i / 6) * Math.PI;
        const x = Math.sin(a) * 0.65;
        const y = 1.6 + Math.cos(a - Math.PI) * 0.5;
        const piece = rbox(0.15, 0.1, 0.1, WOOD_L, { r: 0.015 });
        piece.position.set(x, y, 0);
        piece.rotation.z = a - Math.PI / 2;
        g.add(piece);
      }
      return g;
    },
  });

  R.upgradeKind('woodpile', {
    build() {
      const g = new THREE.Group();
      for (let layer = 0; layer < 3; layer++) {
        for (let i = 0; i < 2; i++) {
          const log = rbox(0.5, 0.08, 0.08, WOOD_D, { r: 0.012 });
          log.position.set(-0.2 + i * 0.4, 0.04 + layer * 0.12, 0);
          log.rotation.z = layer % 2 ? 0 : Math.PI / 2;
          g.add(log);
        }
      }
      return g;
    },
  });

  R.upgradeKind('sign', {
    build() {
      const g = new THREE.Group();
      const pole = cyl(0.025, 0.03, 0.8, WOOD_D, 6);
      pole.position.set(-0.4, 0.4, 0);
      g.add(pole);
      const sign = rbox(0.5, 0.35, 0.03, '#c8a45a', { r: 0.02 });
      sign.position.set(0, 0.5, 0);
      g.add(sign);
      return g;
    },
  });

  const sawdust = (H, pt) => H.puff(pt.x + H.rnd(-0.18, 0.18), (pt.y ?? 0.4) + 0.08, pt.z + H.rnd(-0.18, 0.18), {
    color: '#e6cfa2', size: 0.10, grow: 1.0, life: 0.55, vy: 0.4, opacity: 0.65,
  });

  // ---- SCENARIOS

  // 21. fenceBuild - builders haul toolbox + timber + saw from the stand, raise the fence upgrade, pack everything home
  R.scenario({
    id: 'fenceBuild', cat: 'build', maxDur: 300, cooldown: 900, watch: 1.1, dormant: 0.15,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 || c.stormy ? 0 : 1) * (c.free >= 2 ? 1 : 0) * (c.mood === 'industrious' ? 1.3 : 1),
    *run(H) {
      if (H.ledger.upgradeCount('fence') >= 4) return;
      const site = geo.snap(H.streetPt(), 3); if (!site) return;
      const builders = H.actors(2, { near: site, fuzz: 8, min: 2 });
      if (!builders) return;
      const [a, b] = builders;
      const stand = H.supplyStand(site);
      const tbPt = geo.snap({ x: site.x - 1.1, z: site.z + 0.55 }, 2) || { x: site.x - 0.9, z: site.z + 0.5 };
      const plankPt = geo.snap({ x: site.x + 0.9, z: site.z + 0.5 }, 2) || { x: site.x + 0.8, z: site.z + 0.45 };

      // A carries the toolbox out of the stand, B hauls the timber plank
      const [tbCarry, plankCarry] = yield [
        H.fetchFromStand(a, () => kit.tool.toolbox(), { stand, hand: 'A' }),
        H.fetchFromStand(b, () => kit.tool.plankCarry(1.5), { stand, hand: 'both' }),
      ];
      const [tbStaged, plankStaged] = yield [
        H.stageProp(a, tbCarry, tbPt, { stagedMesh: kit.toolbox() }),
        H.stageProp(b, plankCarry, plankPt, { stagedMesh: kit.plank(1.5) }),
      ];
      // B walks back for the saw; A draws the hammer out of the toolbox that is now sitting on site
      const sawCarry = yield H.fetchFromStand(b, () => kit.tool.saw(), { stand, hand: 'A' });
      yield H.walk(b, { x: site.x + 0.55, z: site.z + 0.3 }, { travelPose: 'carry' });
      const hammer = H.item(a, kit.tool.hammer(), 'A', { fromWorld: tbStaged.position, origin: 'carried' });
      hammer.userData._origin = { kind: 'stand', pt: stand };
      yield H.walk(a, { x: site.x - 0.55, z: site.z + 0.3 }, { travelPose: 'carry' });

      H.face(a, site); H.face(b, site);
      for (let stage = 0; stage < 3; stage++) {
        H.pose(a, 'hammer'); H.pose(b, 'crouch');
        H.work(a, { x: site.x - 0.35, y: 0.45 + stage * 0.15, z: site.z }, { kind: 'hammer', rate: 5.0, onStrike: (p) => sawdust(H, p) });
        H.work(b, { x: site.x + 0.35, y: 0.45 + stage * 0.15, z: site.z }, { kind: stage === 0 ? 'saw' : 'hammer', rate: 5.4, onPush: (p) => sawdust(H, p), onStrike: (p) => sawdust(H, p) });
        yield H.wait(2.8 + Math.random() * 1.6);
        H.stopWork(a); H.stopWork(b);
        H.pose(a, 'idle'); H.pose(b, 'idle');
        yield H.wait(0.4);
      }
      const upgrade = H.ledger.upgrade('fence', { x: site.x, z: site.z, yaw: 0, meta: { paint: '#efe9dc' } });
      H.transitionToUpgrade(plankStaged, upgrade);
      H.face(a, site); H.face(b, site);
      H.pose(a, 'cheer'); H.pose(b, 'cheer'); yield H.wait(1.0);
      H.pose(a, 'idle'); H.pose(b, 'idle');

      // Hammer goes back inside the toolbox, then toolbox + saw walk home to the stand
      yield H.packInto(a, tbStaged);
      yield [
        H.returnToOrigin(a, tbStaged, { kind: 'stand', pt: stand }),
        H.returnToOrigin(b, sawCarry),
      ];
    },
  });

  // 22. repaintHouseDoor - drop cloth, paint can, brush & step ladder leave the house door, the door gets repainted, everything walks back
  R.scenario({
    id: 'repaintHouseDoor', cat: 'build', maxDur: 280, cooldown: 1100, watch: 1.25, dormant: 0.15,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      if (H.ledger.upgradeCount('doorColour') >= 1) return;
      const house = H.randomHouse(); if (!house) return;
      const team = H.actors(2, { near: house.door, fuzz: 10, min: 1 });
      if (!team) return;
      const p = team[0];
      const helper = team[1] || null;
      const colors = ['#c8553d', '#3d5a80', '#4f7a5a', '#b57b3b'];
      const color = colors[Math.floor(Math.random() * colors.length)];
      const yaw = house.yaw || 0;
      const ox = Math.sin(yaw), oz = Math.cos(yaw);
      const tx = Math.cos(yaw), tz = -Math.sin(yaw);
      const standPt = geo.snap({ x: house.door.x + ox * 0.85, z: house.door.z + oz * 0.85 }, 2.5) || house.door;
      const clothPt = geo.snap({ x: house.door.x + ox * 0.55, z: house.door.z + oz * 0.55 }, 2.5) || standPt;
      const canPt = geo.snap({ x: clothPt.x + tx * 0.42, z: clothPt.z + tz * 0.42 }, 2) || { x: clothPt.x + 0.4, z: clothPt.z };
      const ladderPt = geo.snap({ x: house.door.x + ox * 0.50 - tx * 0.48, z: house.door.z + oz * 0.50 - tz * 0.48 }, 2.5) || { x: clothPt.x - 0.48, z: clothPt.z };

      // 1. The painter really carries the drop cloth out of the door and lays it in front of the doorway
      const clothCarry = yield H.fetchFromDoor(p, () => kit.tool.dropCloth(color), { house, hand: 'both' });
      const clothStaged = yield H.stageProp(p, clothCarry, clothPt, { stagedMesh: kit.dropCloth(color), yaw });

      // 2. Paint can out of the same door, step ladder either from the stand (helper) or the door (solo)
      let canCarry, ladderStaged = null;
      if (helper) {
        const stand = H.supplyStand(house.door);
        const [cCarry, lCarry] = yield [
          H.fetchFromDoor(p, () => kit.tool.paintPot(color), { house, hand: 'A' }),
          H.fetchFromStand(helper, () => kit.tool.stepLadder(), { stand, hand: 'both' }),
        ];
        const [cStaged, lStaged] = yield [
          H.stageProp(p, cCarry, canPt, { stagedMesh: kit.paintCan(color), yaw }),
          H.stageProp(helper, lCarry, ladderPt, { stagedMesh: kit.stepLadder(0.92), yaw }),
        ];
        canCarry = cStaged;
        ladderStaged = lStaged;
      } else {
        canCarry = yield H.fetchFromDoor(p, () => kit.tool.paintPot(color), { house, hand: 'A' });
        canCarry = yield H.stageProp(p, canCarry, canPt, { stagedMesh: kit.paintCan(color), yaw });
        const lCarry = yield H.fetchFromDoor(p, () => kit.tool.stepLadder(), { house, hand: 'both' });
        ladderStaged = yield H.stageProp(p, lCarry, ladderPt, { stagedMesh: kit.stepLadder(0.92), yaw });
      }

      // 3. Brush comes out of the paint can & runs authentic multi-beat dip -> stroke -> ladder -> inspect cycles
      yield H.walk(p, standPt, { tol: 0.35 });
      const brush = H.item(p, kit.tool.paintbrush(color), 'A', { fromWorld: canCarry.position, origin: 'carried' });
      brush.userData._origin = { kind: 'door', house };
      if (helper) {
        yield H.walk(helper, { x: ladderPt.x + ox * 0.75, z: ladderPt.z + oz * 0.75 }, { tol: 0.45 });
        H.face(helper, ladderStaged);
        H.pose(helper, 'watch');
      }

      // Beat A: Dip brush into placed paint can -> vertical lower-door strokes
      H.face(p, canCarry);
      H.pose(p, 'crouch');
      H.work(p, { x: canCarry.position.x, y: geo.streetY, z: canCarry.position.z }, { kind: 'dip' });
      yield H.wait(1.3);
      H.stopWork(p);
      H.face(p, house.p || house.door);
      H.pose(p, 'idle');
      H.work(p, { x: house.door.x, y: geo.streetY + 0.95, z: house.door.z }, { kind: 'paint', mode: 'vertical', rate: 3.1 });
      yield H.wait(3.2);
      H.stopWork(p);

      // Beat B: Dip again -> climb 2 rungs onto the step ladder -> paint upper door transom -> descend cleanly
      H.face(p, canCarry);
      H.pose(p, 'crouch');
      H.work(p, { x: canCarry.position.x, y: geo.streetY, z: canCarry.position.z }, { kind: 'dip' });
      yield H.wait(1.1);
      H.stopWork(p);
      yield H.climbLadder(p, ladderPt, 0.56, { yaw: yaw + Math.PI, dur: 0.85 });
      H.face(p, house.p || house.door);
      H.pose(p, 'idle');
      H.work(p, { x: house.door.x, y: geo.streetY + 1.62, z: house.door.z }, { kind: 'paint', mode: 'horizontal', rate: 3.4 });
      yield H.wait(3.2);
      H.stopWork(p);
      yield H.descendLadder(p, standPt, { dur: 0.85 });

      // Beat C: Step back, admire freshly painted door, commit permanent upgrade
      const viewPt = geo.snap({ x: house.door.x + ox * 2.1, z: house.door.z + oz * 2.1 }, 2.5) || standPt;
      yield H.walk(p, viewPt, { tol: 0.35 });
      H.face(p, house.door);
      H.ledger.upgrade('doorColour', { x: house.door.x, z: house.door.z, yaw, meta: { color } });
      H.pose(p, 'cheer'); if (helper) H.pose(helper, 'cheer');
      yield H.wait(1.1);
      H.pose(p, 'idle'); if (helper) H.pose(helper, 'idle');

      // 4. Full pack-up: brush back into its can, cloth folded back through the door, then can + ladder home
      yield H.packInto(p, canCarry);
      yield H.returnToOrigin(p, clothStaged);
      if (helper) {
        yield [
          H.returnToOrigin(p, canCarry, { kind: 'door', house }),
          H.returnToOrigin(helper, ladderStaged),
        ];
      } else {
        yield H.returnToOrigin(p, canCarry, { kind: 'door', house });
        yield H.returnToOrigin(p, ladderStaged, { kind: 'door', house });
      }
    },
  });

  // 23. flowerBoxes - toolbox + hammer & watering can come out of the house door, flower box goes on the wall, tools go home
  R.scenario({
    id: 'flowerBoxes', cat: 'build', maxDur: 210, cooldown: 900, watch: 1.0, dormant: 0.2,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 1 ? 1 : 0) * (c.mood === 'cheerful' ? 1.4 : 1),
    *run(H) {
      if (H.ledger.upgradeCount('flowerBox') >= 6) return;
      const house = H.randomHouse(); if (!house) return;
      const gardener = H.actors(1, { near: house.door, fuzz: 8 });
      if (!gardener) return;
      const g = gardener[0];
      const yaw = house.yaw || 0;
      const tx = Math.cos(yaw), tz = -Math.sin(yaw);
      const site = geo.snap({ x: house.door.x + tx * 0.75, z: house.door.z + tz * 0.75 }, 2.5) || house.door;
      const tbPt = geo.snap({ x: site.x + tx * 0.45, z: site.z + tz * 0.45 }, 2) || site;

      // Toolbox out of the door, staged beside the wall, hammer drawn from the box it travelled in
      const tbCarry = yield H.fetchFromDoor(g, () => kit.tool.toolbox(), { house, hand: 'A' });
      const tb = yield H.stageProp(g, tbCarry, tbPt, { stagedMesh: kit.toolbox() });
      const hammer = H.item(g, kit.tool.hammer(), 'A', { fromWorld: tb.position, origin: 'carried' });
      hammer.userData._origin = tb.userData._origin;

      H.face(g, house.p || house.door);
      H.pose(g, 'hammer');
      H.work(g, { x: site.x, y: 1.05, z: site.z }, { kind: 'hammer', rate: 4.8, onStrike: (p) => sawdust(H, p) });
      yield H.wait(2.8);
      H.stopWork(g);
      H.ledger.upgrade('flowerBox', { x: site.x, z: site.z, yaw });
      yield H.packInto(g, tb);
      yield H.returnToOrigin(g, tb, { kind: 'door', house });

      // Bring out watering can to give fresh blooms a drink, then carry can back inside
      const can = yield H.fetchFromDoor(g, () => kit.tool.wateringCan(), { house, hand: 'A' });
      yield H.walk(g, site, { tol: 0.45, travelPose: 'carry' });
      H.face(g, house.p || house.door);
      H.pose(g, 'reach');
      H.puff(site.x, 0.9, site.z, { color: '#cfe8ff', size: 0.08, grow: 1.0, life: 0.6, vy: -0.3, opacity: 0.6 });
      yield H.wait(1.6);
      yield H.returnToOrigin(g, can);
    },
  });

  // 24. lampInstall - ladder, toolbox, hammer & lantern come off the stand; ladder is gear, never a toolbox
  R.scenario({
    id: 'lampInstall', cat: 'build', maxDur: 360, cooldown: 1200, watch: 1.1, dormant: 0.1,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.5 || c.stormy ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      if (H.ledger.upgradeCount('lamp') >= 2) return;
      const site = geo.snap(H.streetPt({ z0: -20, z1: 0 }), 3); if (!site) return;
      const crew = H.actors(1, { near: site, fuzz: 10 });
      if (!crew) return;
      const leader = crew[0];
      const stand = H.supplyStand(site);
      const ladPt = geo.snap({ x: site.x + 0.45, z: site.z }, 2) || site;
      const tbPt = geo.snap({ x: site.x - 0.6, z: site.z + 0.5 }, 2) || site;
      const standPt = geo.snap({ x: site.x + 0.8, z: site.z + 0.3 }, 2) || site;

      const ladCarry = yield H.fetchFromStand(leader, () => kit.tool.stepLadder(), { stand, hand: 'both' });
      const lad = yield H.stageProp(leader, ladCarry, ladPt, { stagedMesh: kit.stepLadder(0.95) });
      // The lantern that will become the lamp's lantern, set down at the foot of the new post
      const glassCarry = yield H.fetchFromStand(leader, () => kit.tool.lantern(), { stand, hand: 'A' });
      const lantern = yield H.stageProp(leader, glassCarry, { x: site.x - 0.35, z: site.z + 0.35 }, { stagedMesh: kit.lantern() });
      const tbCarry = yield H.fetchFromStand(leader, () => kit.tool.toolbox(), { stand, hand: 'A' });
      const tb = yield H.stageProp(leader, tbCarry, tbPt, { stagedMesh: kit.toolbox() });
      // The hammer is its own trip out of the same stand, not something that pops out of the ladder
      const hammerCarry = yield H.fetchFromStand(leader, () => kit.tool.hammer(), { stand, hand: 'A' });

      yield H.climbLadder(leader, ladPt, 0.58, { dur: 0.85 });
      H.face(leader, site);
      H.pose(leader, 'hammer');
      H.work(leader, { x: site.x, y: 1.85, z: site.z }, { kind: 'hammer', rate: 4.6, onStrike: (p) => sawdust(H, p) });
      yield H.wait(4.2);
      H.stopWork(leader);
      const upgrade = H.ledger.upgrade('lamp', { x: site.x, z: site.z, yaw: 0 });
      H.transitionToUpgrade(lantern, upgrade);
      yield H.descendLadder(leader, standPt, { dur: 0.85 });
      H.pose(leader, 'cheer'); yield H.wait(0.8);
      H.pose(leader, 'idle');

      // Hammer home first, then the toolbox, and the ladder last
      yield H.returnToOrigin(leader, hammerCarry, { kind: 'stand', pt: stand });
      yield H.returnToOrigin(leader, tb, { kind: 'stand', pt: stand });
      yield H.returnToOrigin(leader, lad, { kind: 'stand', pt: stand });
    },
  });

  // 25. wellRepair - toolbox & hammer plus a water bucket come out of the nearest door, pump is mended, gear goes home
  R.scenario({
    id: 'wellRepair', cat: 'build', maxDur: 260, cooldown: 600, watch: 0.8, dormant: 0.1,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 || c.stormy ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const site = geo.snap({ x: -1, z: 10 }, 3); if (!site) return;
      const worker = H.actors(1, { near: site, fuzz: 8 });
      if (!worker) return;
      const w = worker[0];
      const house = H.nearestHouse(site) || H.randomHouse();
      const tbPt = geo.snap({ x: site.x + 0.55, z: site.z }, 2) || site;
      const tbCarry = yield H.fetchFromDoor(w, () => kit.tool.toolbox(), { house, hand: 'A' });
      const tb = yield H.stageProp(w, tbCarry, tbPt, { stagedMesh: kit.toolbox() });
      const hammer = H.item(w, kit.tool.hammer(), 'A', { fromWorld: tb.position, origin: 'carried' });
      hammer.userData._origin = tb.userData._origin;

      yield H.walk(w, site, { tol: 0.4 });
      H.face(w, { x: site.x, z: site.z - 0.6 });
      H.pose(w, 'hammer');
      H.work(w, { x: site.x, y: 0.85, z: site.z - 0.4 }, { kind: 'hammer', rate: 5.0, onStrike: (p) => sawdust(H, p) });
      yield H.wait(4.0);
      H.stopWork(w);
      H.pose(w, 'spin'); yield H.wait(1.4);
      H.kick(site.x + 0.4, site.z + 0.2, 3, '#cfe8ff');
      H.pose(w, 'idle');

      // Hammer back into the toolbox, toolbox back inside, then the bucket for the splash test
      yield H.packInto(w, tb);
      yield H.returnToOrigin(w, tb, { kind: 'door', house });

      const bucket = yield H.fetchFromDoor(w, () => kit.tool.bucket(), { house, hand: 'A' });
      yield H.walk(w, site, { tol: 0.45, travelPose: 'carry' });
      H.face(w, { x: site.x, z: site.z - 0.6 });
      H.pose(w, 'reach');
      H.puff(site.x + 0.3, 0.55, site.z + 0.1, { color: '#cfe8ff', size: 0.10, grow: 1.2, life: 0.7, vy: 0.3, opacity: 0.6 });
      yield H.wait(1.6);
      H.pose(w, 'idle');
      yield H.returnToOrigin(w, bucket);
    },
  });

  // 26. signHang - ladder, toolbox & hammer come out of the door; hammer goes home before the ladder does
  R.scenario({
    id: 'signHang', cat: 'build', maxDur: 240, cooldown: 1000, watch: 1.0, dormant: 0.1,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      if (H.ledger.upgradeCount('sign') >= 1) return;
      const house = H.randomHouse(); if (!house) return;
      const worker = H.actors(1, { near: house.door, fuzz: 6 });
      if (!worker) return;
      const w = worker[0];
      const yaw = house.yaw || 0;
      const ox = Math.sin(yaw), oz = Math.cos(yaw);
      const ladPt = geo.snap({ x: house.door.x + ox * 0.55, z: house.door.z + oz * 0.55 }, 2.5) || house.door;
      const tbPt = geo.snap({ x: house.door.x + ox * 0.55 + 0.55, z: house.door.z + oz * 0.55 - 0.35 }, 2) || house.door;
      const standPt = geo.snap({ x: house.door.x + ox * 1.0, z: house.door.z + oz * 1.0 }, 2.5) || ladPt;

      const ladCarry = yield H.fetchFromDoor(w, () => kit.tool.stepLadder(), { house, hand: 'both' });
      const lad = yield H.stageProp(w, ladCarry, ladPt, { stagedMesh: kit.stepLadder(0.92), yaw });
      const tbCarry = yield H.fetchFromDoor(w, () => kit.tool.toolbox(), { house, hand: 'A' });
      const tb = yield H.stageProp(w, tbCarry, tbPt, { stagedMesh: kit.toolbox() });
      // Hammer is its own trip out of the same door (a ladder is not a toolbox)
      const hammerCarry = yield H.fetchFromDoor(w, () => kit.tool.hammer(), { house, hand: 'A' });

      yield H.climbLadder(w, ladPt, 0.56, { yaw: yaw + Math.PI, dur: 0.85 });
      H.face(w, house.p || house.door);
      H.pose(w, 'hammer');
      H.work(w, { x: house.door.x, y: 1.68, z: house.door.z }, { kind: 'hammer', rate: 5.0, onStrike: (p) => sawdust(H, p) });
      yield H.wait(4.0);
      H.stopWork(w);
      H.ledger.upgrade('sign', { x: house.door.x + 0.2, z: house.door.z, yaw });
      yield H.descendLadder(w, standPt, { dur: 0.85 });
      H.pose(w, 'cheer'); yield H.wait(0.8);
      H.pose(w, 'idle');

      yield H.returnToOrigin(w, hammerCarry, { kind: 'door', house });
      yield H.returnToOrigin(w, tb, { kind: 'door', house });
      yield H.returnToOrigin(w, lad, { kind: 'door', house });
    },
  });

  // 27. benchBuild - two carpenters haul toolbox + plank, draw hammer & saw out of the box, build the bench, pack up
  R.scenario({
    id: 'benchBuild', cat: 'build', maxDur: 300, cooldown: 1000, watch: 1.1, dormant: 0.15,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 || c.stormy ? 0 : 1) * (c.free >= 2 ? 1 : 0) * (c.mood === 'industrious' ? 1.3 : 1),
    *run(H) {
      if (H.ledger.upgradeCount('bench') >= 3) return;
      const site = geo.snap(H.streetPt(), 3); if (!site) return;
      const builders = H.actors(2, { near: site, fuzz: 8, min: 2 });
      if (!builders) return;
      const [a, b] = builders;
      const stand = H.supplyStand(site);
      const tbPt = geo.snap({ x: site.x - 0.9, z: site.z + 0.45 }, 2) || { x: site.x - 0.8, z: site.z + 0.4 };
      const plankPt = geo.snap({ x: site.x + 0.8, z: site.z + 0.4 }, 2) || { x: site.x + 0.7, z: site.z + 0.35 };

      const [tbCarry, plankCarry] = yield [
        H.fetchFromStand(a, () => kit.tool.toolbox(), { stand, hand: 'A' }),
        H.fetchFromStand(b, () => kit.tool.plankCarry(1.4), { stand, hand: 'both' }),
      ];
      const [tb, plank] = yield [
        H.stageProp(a, tbCarry, tbPt, { stagedMesh: kit.toolbox() }),
        H.stageProp(b, plankCarry, plankPt, { stagedMesh: kit.plank(1.4) }),
      ];
      yield H.walk(b, tb.position, { tol: 0.65 });
      const hammer = H.item(a, kit.tool.hammer(), 'A', { fromWorld: tb.position, origin: 'carried' });
      const saw = H.item(b, kit.tool.saw(), 'A', { fromWorld: tb.position, origin: 'carried' });
      hammer.userData._origin = saw.userData._origin = { kind: 'stand', pt: stand };
      yield H.walk(a, { x: site.x - 0.45, z: site.z + 0.3 }, { travelPose: 'carry' });
      yield H.walk(b, { x: site.x + 0.45, z: site.z + 0.3 }, { travelPose: 'carry' });

      for (let stage = 0; stage < 3; stage++) {
        H.face(a, site); H.face(b, site);
        H.pose(a, 'hammer'); H.pose(b, 'crouch');
        H.work(a, { x: site.x - 0.25, y: 0.38, z: site.z }, { kind: 'hammer', rate: 5.0, onStrike: (p) => sawdust(H, p) });
        H.work(b, { x: site.x + 0.25, y: 0.38, z: site.z }, { kind: 'saw', rate: 5.5, onPush: (p) => sawdust(H, p) });
        yield H.wait(2.6 + Math.random() * 1.4);
        H.stopWork(a); H.stopWork(b);
      }
      const upgrade = H.ledger.upgrade('bench', { x: site.x, z: site.z, yaw: 0 });
      H.transitionToUpgrade(plank, upgrade);
      H.pose(a, 'cheer'); H.pose(b, 'cheer'); yield H.wait(0.9);
      H.pose(a, 'idle'); H.pose(b, 'idle');

      // Both tools go back into the one real toolbox, one after the other, then the box walks home
      yield H.packInto(a, tb);
      yield H.packInto(b, tb);
      yield H.returnToOrigin(a, tb, { kind: 'stand', pt: stand });
    },
  });

  // 28. shedRaise - two builders haul timber & toolbox, raise the shed upgrade, pack hammer & saw back into the box
  R.scenario({
    id: 'shedRaise', cat: 'build', maxDur: 320, cooldown: 1500, watch: 1.2, dormant: 0.1,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.6 || c.stormy ? 0 : 1) * (c.free >= 2 ? 1 : 0) * (c.mood === 'industrious' ? 1.5 : 1),
    *run(H) {
      if (H.ledger.upgradeCount('shed') >= 1) return;
      const site = geo.snap(H.streetPt(), 4); if (!site) return;
      const crew = H.actors(2, { near: site, fuzz: 10, min: 2 });
      if (!crew) return;
      const [a, b] = crew;
      const stand = H.supplyStand(site);
      const tbPt = geo.snap({ x: site.x - 1.0, z: site.z + 0.5 }, 2) || site;
      const plankPt = geo.snap({ x: site.x + 0.55, z: site.z + 0.55 }, 2) || site;

      const [tbCarry, plankCarry] = yield [
        H.fetchFromStand(a, () => kit.tool.toolbox(), { stand, hand: 'A' }),
        H.fetchFromStand(b, () => kit.tool.plankCarry(1.35), { stand, hand: 'both' }),
      ];
      // The plank is a real carried board, laid down at the frame and left there until the shed exists
      const [tb, plank] = yield [
        H.stageProp(a, tbCarry, tbPt, { stagedMesh: kit.toolbox() }),
        H.stageProp(b, plankCarry, plankPt, { stagedMesh: kit.plank(1.35) }),
      ];
      yield H.walk(b, tb.position, { tol: 0.65 });
      const hammer = H.item(a, kit.tool.hammer(), 'A', { fromWorld: tb.position, origin: 'carried' });
      const saw = H.item(b, kit.tool.saw(), 'A', { fromWorld: tb.position, origin: 'carried' });
      hammer.userData._origin = saw.userData._origin = { kind: 'stand', pt: stand };

      yield H.walk(a, { x: site.x - 0.6, z: site.z + 0.35 }, { travelPose: 'carry' });
      yield H.walk(b, { x: site.x + 0.6, z: site.z + 0.35 }, { travelPose: 'carry' });
      H.face(a, site); H.face(b, site);
      H.pose(a, 'hammer'); H.pose(b, 'crouch');
      H.work(a, { x: site.x - 0.3, y: 0.45, z: site.z }, { kind: 'hammer', rate: 5.0, onStrike: (p) => sawdust(H, p) });
      H.work(b, { x: site.x + 0.3, y: 0.45, z: site.z }, { kind: 'saw', rate: 5.8, onPush: (p) => sawdust(H, p) });
      yield H.wait(5.0);
      H.stopWork(a); H.stopWork(b);

      // Roof beams
      H.work(a, { x: site.x, y: 0.85, z: site.z }, { kind: 'hammer', rate: 5.2, onStrike: (p) => sawdust(H, p) });
      H.work(b, { x: site.x, y: 0.85, z: site.z }, { kind: 'saw', rate: 4.8, onPush: (p) => sawdust(H, p) });
      yield H.wait(4.5);
      H.stopWork(a); H.stopWork(b);
      const upgrade = H.ledger.upgrade('shed', { x: site.x, z: site.z, yaw: 0 });
      H.transitionToUpgrade(plank, upgrade);
      H.pose(a, 'cheer'); H.pose(b, 'cheer'); yield H.wait(1.0);
      H.pose(a, 'idle'); H.pose(b, 'idle');

      yield H.packInto(a, tb);
      yield H.packInto(b, tb);
      yield H.returnToOrigin(a, tb, { kind: 'stand', pt: stand });
    },
  });

  // 29. chimneySweep - ladder, sweeper brush & soot bucket come out of the door, flue is swept, everything walks back
  R.scenario({
    id: 'chimneySweep', cat: 'build', maxDur: 260, cooldown: 700, watch: 0.9, dormant: 0.1,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.4 || c.wind > 0.6 ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      const house = H.randomHouse(); if (!house) return;
      const sweep = H.actors(1, { near: house.door, fuzz: 8 });
      if (!sweep) return;
      const s = sweep[0];
      const yaw = house.yaw || 0;
      const ox = Math.sin(yaw), oz = Math.cos(yaw);
      const ladPt = geo.snap({ x: house.door.x + ox * 0.55, z: house.door.z + oz * 0.55 }, 2.5) || house.door;
      const bktPt = geo.snap({ x: house.door.x + ox * 0.95 - 0.45, z: house.door.z + oz * 0.95 }, 2) || house.door;
      const standPt = geo.snap({ x: house.door.x + ox * 1.0, z: house.door.z + oz * 1.0 }, 2.5) || ladPt;

      const ladCarry = yield H.fetchFromDoor(s, () => kit.tool.ladder(), { house, hand: 'both' });
      const lad = yield H.stageProp(s, ladCarry, ladPt, { stagedMesh: kit.ladder(2.3), yaw: yaw + Math.PI });
      const bktCarry = yield H.fetchFromDoor(s, () => kit.tool.bucket(), { house, hand: 'A' });
      const bkt = yield H.stageProp(s, bktCarry, bktPt, { stagedMesh: kit.woodBucket() });
      const brushCarry = yield H.fetchFromDoor(s, () => kit.tool.chimneyBrush(), { house, hand: 'A' });
      yield H.walk(s, standPt, { tol: 0.4, travelPose: 'carry' });

      yield H.climbLadder(s, ladPt, 0.72, { yaw: yaw + Math.PI, dur: 0.9 });
      H.face(s, house.p || house.door);
      H.pose(s, 'sweep');
      H.work(s, { x: house.door.x, y: 1.9, z: house.door.z }, {
        kind: 'chimney', rate: 4.5,
        onScoop: () => H.puff(house.door.x, 2.1, house.door.z, { color: '#45484e', size: 0.16, grow: 1.4, life: 0.9, vy: 0.6, opacity: 0.65 }),
      });
      yield H.wait(4.5);
      H.stopWork(s);
      yield H.descendLadder(s, standPt, { dur: 0.9 });
      H.kick(bkt.position.x, bkt.position.z, 3, '#555860');
      yield H.returnToOrigin(s, brushCarry);
      yield H.returnToOrigin(s, bkt);
      yield H.returnToOrigin(s, lad, { kind: 'door', house });
    },
  });

  // 30. gardenBed - shovel, rake & watering can all come off the stand; the bed is dug, graded & watered, tools go home
  R.scenario({
    id: 'gardenBed', cat: 'build', maxDur: 330, cooldown: 1000, watch: 1.0, dormant: 0.15,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 1 ? 1 : 0) * (c.mood === 'cheerful' ? 1.3 : 1),
    *run(H) {
      if (H.ledger.upgradeCount('gardenBed') >= 2) return;
      const site = geo.snap(H.streetPt(), 3); if (!site) return;
      const gardener = H.actors(1, { near: site, fuzz: 8 });
      if (!gardener) return;
      const g = gardener[0];
      const stand = H.supplyStand(site);

      const shovelCarry = yield H.fetchFromStand(g, () => kit.tool.shovel(), { stand, hand: 'A' });
      yield H.walk(g, { x: site.x + 0.55, z: site.z }, { tol: 0.4, travelPose: 'carry' });
      H.face(g, site);
      H.pose(g, 'sweep');
      H.work(g, { x: site.x, y: 0.15, z: site.z }, {
        kind: 'shovel', rate: 4.2,
        onScoop: () => H.kick(site.x, site.z, 2, '#7d5a3c'),
      });
      yield H.wait(4.8);
      H.stopWork(g);
      yield H.returnToOrigin(g, shovelCarry);

      const rakeCarry = yield H.fetchFromStand(g, () => kit.tool.rake(), { stand, hand: 'A' });
      yield H.walk(g, { x: site.x - 0.45, z: site.z }, { tol: 0.4, travelPose: 'carry' });
      H.face(g, site);
      H.pose(g, 'sweep');
      H.work(g, { x: site.x, y: 0.12, z: site.z }, {
        kind: 'rake', rate: 4.4,
        onScoop: () => H.kick(site.x, site.z, 2, '#6b4423'),
      });
      yield H.wait(3.6);
      H.stopWork(g);
      H.ledger.upgrade('gardenBed', { x: site.x, z: site.z, yaw: 0 });
      yield H.returnToOrigin(g, rakeCarry);

      const canCarry = yield H.fetchFromStand(g, () => kit.tool.wateringCan(), { stand, hand: 'A' });
      yield H.walk(g, { x: site.x + 0.45, z: site.z + 0.35 }, { tol: 0.4, travelPose: 'carry' });
      H.face(g, site);
      H.pose(g, 'reach');
      H.puff(site.x, 0.42, site.z, { color: '#cfe8ff', size: 0.10, grow: 1.2, life: 0.7, vy: -0.2, opacity: 0.6 });
      yield H.wait(2.0);
      H.pose(g, 'idle');
      yield H.returnToOrigin(g, canCarry);
    },
  });

  // 31. cartRepair - cart stalls; toolbox, plank & hammer come off the stand, wheel is fixed, gear goes back, cart rolls off
  R.scenario({
    id: 'cartRepair', cat: 'build', maxDur: 300, cooldown: 700, watch: 0.9, dormant: 0.15,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 || c.stormy ? 0 : 1) * (c.free >= 2 ? 1 : 0) * 0.5,
    *run(H) {
      const site = geo.snap(H.streetPt({ z0: -14, z1: 8 }), 3); if (!site) return;
      const crew = H.actors(2, { near: site, fuzz: 8, min: 2 });
      if (!crew) return;
      const [jacker, hammerer] = crew;
      const entry = H.offscreenPt('front');
      const stand = H.supplyStand(site);
      const tbPt = geo.snap({ x: site.x - 1.1, z: site.z + 0.5 }, 2) || { x: site.x - 1.0, z: site.z + 0.4 };
      const plankPt = geo.snap({ x: site.x + 0.05, z: site.z - 1.15 }, 2) || { x: site.x, z: site.z - 1.0 };

      const cart = H.prop(kit.cart(), { at: entry, yaw: Math.PI, origin: 'offscreen' });
      const [, tbCarry] = yield [
        H.drive(cart, [entry, { x: 0.5, z: Math.min(12, site.z + 4) }, site], { speed: 2.6 }),
        H.fetchFromStand(jacker, () => kit.tool.toolbox(), { stand, hand: 'A' }),
        H.walk(hammerer, { x: site.x + 0.7, z: site.z }),
      ];
      const tb = yield H.stageProp(jacker, tbCarry, tbPt, { stagedMesh: kit.toolbox() });
      // Timber block under the axle and the hammer that goes with it
      const plankCarry = yield H.fetchFromStand(hammerer, () => kit.tool.plankCarry(1.3), { stand, hand: 'both' });
      const plank = yield H.stageProp(hammerer, plankCarry, plankPt, { stagedMesh: kit.plank(1.3) });
      const hammerCarry = yield H.fetchFromStand(hammerer, () => kit.tool.hammer(), { stand, hand: 'A' });
      yield H.walk(hammerer, { x: site.x + 0.7, z: site.z }, { travelPose: 'carry' });

      H.face(jacker, cart); H.face(hammerer, cart);
      H.pose(jacker, 'lift'); H.pose(hammerer, 'hammer');
      H.work(jacker, { x: site.x - 0.4, y: 0.52, z: site.z }, { rate: 2.5, amp: 0.05 });
      H.work(hammerer, { x: site.x + 0.45, y: 0.36, z: site.z }, { kind: 'hammer', rate: 5.0, onStrike: (p) => sawdust(H, p) });
      yield H.wait(5.5);
      H.stopWork(jacker); H.stopWork(hammerer);
      H.pose(jacker, 'idle'); H.pose(hammerer, 'cheer'); yield H.wait(0.8);
      H.pose(hammerer, 'idle');

      // Hammer back into its box; box, block & cart all go home (the cart rolls clean off the frame)
      yield H.packInto(hammerer, tb);
      const exitPt = H.offscreenPt('front');
      yield [
        H.returnToOrigin(jacker, tb, { kind: 'stand', pt: stand }),
        H.returnToOrigin(hammerer, plank),
        H.drive(cart, [cart.position.clone(), exitPt], { speed: 2.8 }),
      ];
    },
  });

  // 32. archBuild - ladder, toolbox, plank & hammer come off the stand; posts & crown go up, gear goes home
  R.scenario({
    id: 'archBuild', cat: 'build', maxDur: 340, cooldown: 1300, watch: 1.1, dormant: 0.1,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 || c.stormy ? 0 : 1) * (c.free >= 2 ? 1 : 0) * (c.mood === 'industrious' ? 1.3 : 1),
    *run(H) {
      if (H.ledger.upgradeCount('arch') >= 1) return;
      const site = geo.snap(H.streetPt(), 4); if (!site) return;
      const crew = H.actors(2, { near: site, fuzz: 10, min: 2 });
      if (!crew) return;
      const [a, b] = crew;
      const stand = H.supplyStand(site);
      const ladPt = geo.snap({ x: site.x - 0.55, z: site.z + 0.35 }, 2) || site;
      const tbPt = geo.snap({ x: site.x + 0.05, z: site.z + 0.95 }, 2) || site;
      const plankPt = geo.snap({ x: site.x + 0.8, z: site.z + 0.4 }, 2) || site;
      const standPt = geo.snap({ x: site.x - 0.95, z: site.z + 0.55 }, 2) || ladPt;

      const ladCarry = yield H.fetchFromStand(a, () => kit.tool.stepLadder(), { stand, hand: 'both' });
      const lad = yield H.stageProp(a, ladCarry, ladPt, { stagedMesh: kit.stepLadder(0.95) });
      const plankCarry = yield H.fetchFromStand(b, () => kit.tool.plankCarry(1.5), { stand, hand: 'both' });
      const plank = yield H.stageProp(b, plankCarry, plankPt, { stagedMesh: kit.plank(1.5) });
      const tbCarry = yield H.fetchFromStand(a, () => kit.tool.toolbox(), { stand, hand: 'A' });
      const tb = yield H.stageProp(a, tbCarry, tbPt, { stagedMesh: kit.toolbox() });
      const hammerCarry = yield H.fetchFromStand(b, () => kit.tool.hammer(), { stand, hand: 'A' });
      yield H.walk(b, { x: site.x + 0.65, z: site.z + 0.25 }, { travelPose: 'carry' });

      yield H.climbLadder(a, ladPt, 0.56, { dur: 0.85 });
      H.face(a, site); H.face(b, site);
      H.pose(a, 'reach'); H.pose(b, 'hammer');
      H.work(a, { x: site.x, y: 1.72, z: site.z }, { rate: 4.0, amp: 0.06 });
      H.work(b, { x: site.x + 0.45, y: 1.1, z: site.z }, { kind: 'hammer', rate: 5.0, onStrike: (p) => sawdust(H, p) });
      yield H.wait(5.5);
      H.stopWork(a); H.stopWork(b);
      const upgrade = H.ledger.upgrade('arch', { x: site.x, z: site.z, yaw: 0 });
      H.transitionToUpgrade(plank, upgrade);
      yield H.descendLadder(a, standPt, { dur: 0.85 });
      H.pose(a, 'cheer'); H.pose(b, 'cheer'); yield H.wait(0.9);
      H.pose(a, 'idle'); H.pose(b, 'idle');

      yield H.returnToOrigin(b, hammerCarry);
      yield H.returnToOrigin(a, tb, { kind: 'stand', pt: stand });
      yield H.returnToOrigin(a, lad, { kind: 'stand', pt: stand });
    },
  });

  // 33. woodpileStack - two real bundles of split firewood ride in from the stand and become the stacked woodpile
  R.scenario({
    id: 'woodpileStack', cat: 'build', maxDur: 240, cooldown: 900, watch: 1.0, dormant: 0.15,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.5 || c.stormy ? 0 : 1) * (c.free >= 1 ? 1 : 0),
    *run(H) {
      if (H.ledger.upgradeCount('woodpile') >= 2) return;
      const site = geo.snap(H.streetPt(), 3); if (!site) return;
      const stacker = H.actors(1, { near: site, fuzz: 8 });
      if (!stacker) return;
      const s = stacker[0];
      const stand = H.supplyStand(site);
      const bundles = [];

      for (let trip = 0; trip < 2; trip++) {
        const logs = yield H.fetchFromStand(s, () => kit.tool.firewoodBundle(), { stand, hand: 'both' });
        yield H.walk(s, { x: site.x + 0.45, z: site.z + 0.3 }, { tol: 0.4, travelPose: 'carry' });
        H.face(s, site);
        H.pose(s, 'crouch');
        H.work(s, { x: site.x, y: 0.15 + trip * 0.18, z: site.z }, { rate: 3.5, amp: 0.06 });
        yield H.wait(1.4);
        H.stopWork(s);
        // The bundle is set down for real and stays there until the woodpile exists
        const staged = yield H.stageProp(s, logs, { x: site.x + (trip ? -0.2 : 0.2), z: site.z + 0.12 }, { stagedMesh: kit.firewoodBundle() });
        bundles.push(staged);
        H.kick(site.x, site.z, 2, '#cbb08a');
      }
      const upgrade = H.ledger.upgrade('woodpile', { x: site.x, z: site.z, yaw: 0 });
      for (const bundle of bundles) H.transitionToUpgrade(bundle, upgrade);
      H.pose(s, 'cheer'); yield H.wait(0.8);
      H.pose(s, 'idle');
    },
  });

  // 34. whitewash - weathered fence comes off the stand, cans & drop cloth come out of doors, pickets whiten, gear walks home
  R.scenario({
    id: 'whitewash', cat: 'build', maxDur: 380, cooldown: 1100, watch: 1.0, dormant: 0.15,
    weight: (c) => (c.night > 0.7 || c.precipI > 0.3 || c.stormy ? 0 : 1) * (c.free >= 2 ? 1 : 0) * (c.mood === 'industrious' ? 1.3 : 1),
    *run(H) {
      if (H.ledger.upgradeCount('fence') >= 4) return;
      const PANELS = 3, PER = 6, N = PANELS * PER, SPACING = 1.3, FRONT = 0.78;
      const pickX = (g) => (Math.floor(g / PER) - (PANELS - 1) / 2) * SPACING - 0.52 + (g % PER) * 0.208;
      let site = null;
      for (let tries = 0; tries < 8 && !site; tries++) {
        const q = geo.snap(H.streetPt(), 3); if (!q) continue;
        const open = [-2, -1, 0, 1, 2].every((k) => H.world.free({ x: q.x + k * 0.95, z: q.z }) && H.world.free({ x: q.x + k * 0.95, z: q.z + FRONT }));
        if (open) site = q;
      }
      if (!site) return;
      const crew = H.actors(2, { near: site, fuzz: 8, min: 2 });
      if (!crew) return;
      const [a, b] = crew;
      const houseA = H.nearestHouse(a.root.position) || H.randomHouse();
      const houseB = H.nearestHouse(b.root.position) || houseA;
      const stand = H.supplyStand(site);
      const slot = (g, side) => ({ x: site.x + pickX(g) + side * 0.35, z: site.z + FRONT });

      // The weathered fence itself is manufactured gear: it is hauled out of the real supply stand, never natural
      const WOODCOL = new THREE.Color('#8a7860'), WHITE = new THREE.Color('#efe9dc');
      const fence = new THREE.Group(), pickets = [];
      for (let i = 0; i < PANELS; i++) {
        const pn = kit.fencePanel('#8a7860'); pn.position.x = (i - (PANELS - 1) / 2) * SPACING;
        pn.children.slice(2, 2 + PER).forEach((pk) => { pk.material = new THREE.MeshStandardMaterial({ color: WOODCOL.clone(), roughness: 0.95 }); pickets.push(pk); });
        fence.add(pn);
      }
      fence.userData.pop = null;
      const fenceCarry = yield H.fetchFromStand(a, () => fence, { stand, hand: 'both' });
      const fenceStaged = yield H.stageProp(a, fenceCarry, site, { yaw: 0 });

      // Drop cloth out of the nearest door; a paint can out of each painter's own door
      const houseCloth = H.nearestHouse(site) || houseA;
      const clothPt = { x: site.x + 0.15, z: site.z + FRONT * 0.55 };
      const [clothCarry, canCarryA] = yield [
        H.fetchFromDoor(b, () => kit.tool.dropCloth('#f4f1e8'), { house: houseCloth, hand: 'both' }),
        H.fetchFromDoor(a, () => kit.tool.paintPot('#f4f1e8'), { house: houseA, hand: 'A' }),
      ];
      const [clothStaged, potA] = yield [
        H.stageProp(b, clothCarry, clothPt, { stagedMesh: kit.dropCloth('#f4f1e8') }),
        H.stageProp(a, canCarryA, { x: slot(1, -1).x - 0.45, z: site.z + FRONT + 0.1 }, { stagedMesh: kit.paintCan('#f4f1e8') }),
      ];
      const canCarryB = yield H.fetchFromDoor(b, () => kit.tool.paintPot('#f4f1e8'), { house: houseB, hand: 'A' });
      const potB = yield H.stageProp(b, canCarryB, { x: slot(N - 2, 1).x + 0.45, z: site.z + FRONT + 0.1 }, { stagedMesh: kit.paintCan('#f4f1e8') });
      yield H.walkAll([[a, slot(1, -1)], [b, slot(N - 2, 1)]], { tol: 0.25 });

      const brushA = H.item(a, kit.tool.paintbrush('#f4f1e8'), 'A', { fromWorld: potA.position, origin: 'carried' });
      const brushB = H.item(b, kit.tool.paintbrush('#f4f1e8'), 'A', { fromWorld: potB.position, origin: 'carried' });
      brushA.userData._origin = potA.userData._origin;
      brushB.userData._origin = potB.userData._origin;

      const live = [];
      H.each((dt) => {
        for (let i = live.length - 1; i >= 0; i--) {
          const f = live[i]; f.t += dt; const k = Math.min(1, f.t / 0.7);
          pickets[f.g].material.color.copy(WOODCOL).lerp(WHITE, k);
          if (k >= 1) live.splice(i, 1);
        }
      });
      const brush = (g) => live.push({ g, t: 0 });
      H.face(a, { x: site.x, z: site.z }); H.face(b, { x: site.x, z: site.z });

      const order = Math.random() < 0.5 ? 1 : -1;
      for (let k = 0; k < 3; k++) {
        const ga = 3 * k + 1, gb = N - 2 - 3 * k;
        if (k > 0) {
          H.stopWork(a); H.stopWork(b);
          // Dip brush into paint can between passes
          H.face(a, potA); H.face(b, potB);
          H.work(a, { x: potA.position.x, y: geo.streetY, z: potA.position.z }, { kind: 'dip' });
          H.work(b, { x: potB.position.x, y: geo.streetY, z: potB.position.z }, { kind: 'dip' });
          yield H.wait(0.9);
          H.stopWork(a); H.stopWork(b);
          H.pose(a, 'idle'); H.pose(b, 'idle');
          yield H.walkAll([[a, slot(ga, -1)], [b, slot(gb, 1)]], { tol: 0.2 });
          H.face(a, { x: site.x, z: site.z }); H.face(b, { x: site.x, z: site.z });
        }
        H.pose(a, 'idle'); H.pose(b, 'idle');
        for (let s = 0; s < 3; s++) {
          const pa = 3 * k + s, pb = N - 1 - 3 * k - s;
          H.work(a, { x: site.x + pickX(pa), y: 0.48, z: site.z + 0.05 }, { kind: 'paint', mode: 'vertical', rate: 2.8 });
          H.work(b, { x: site.x + pickX(pb), y: 0.48, z: site.z + 0.05 }, { kind: 'paint', mode: 'vertical', rate: 2.8 });
          yield H.wait(0.85 + Math.random() * 0.45);
          brush(pa); brush(pb);
        }
      }
      H.stopWork(a); H.stopWork(b);
      H.pose(a, 'idle'); H.pose(b, 'idle');
      yield H.wait(0.8);
      yield H.walkAll([[a, { x: site.x - 0.9 * order, z: site.z + 1.9 }], [b, { x: site.x + 0.9 * order, z: site.z + 1.9 }]], { tol: 0.25 });
      H.face(a, { x: site.x, z: site.z }); H.face(b, { x: site.x, z: site.z });
      H.pose(a, 'cheer'); H.pose(b, 'cheer'); yield H.wait(0.9);
      H.pose(a, 'idle'); H.pose(b, 'idle');

      // The painted fence is now the real persisted upgrade; brushes go back in their cans, cans & cloth go inside
      const upgrade = H.ledger.upgrade('fence', { x: site.x, z: site.z, yaw: 0, meta: { paint: '#efe9dc' }, anim: false });
      H.transitionToUpgrade(fenceStaged, upgrade);
      yield H.packInto(a, potA);
      yield H.packInto(b, potB);
      yield [
        H.returnToOrigin(a, potA),
        H.returnToOrigin(b, potB),
      ];
      yield H.returnToOrigin(a, clothStaged);
    },
  });
}
