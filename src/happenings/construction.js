// CONSTRUCTION & IMPROVEMENTS - villagers build, fix, and embellish the town. Each upgrade persists and accumulates visibly over days.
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
    build(u, kit) {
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
    build(u, kit) {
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
      lantern.position.y = 2.0;
      g.add(lantern);
      return g;
    },
  });

  R.upgradeKind('bench', {
    build(u, kit) {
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
    build(u, kit) {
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
    build(u, kit) {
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
    build(u, kit) {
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
    build(u, kit) {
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
    build(u, kit) {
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

  // ---- SCENARIOS

  // 39. fenceBuild - posts and panels go up, capped at 4
  R.scenario({
    id: 'fenceBuild', cat: 'build', maxDur: 240, cooldown: 900, watch: 1.1, dormant: 0.15,
    weight: (c) => {
      if (c.night > 0.7 || c.precipI > 0.5 || c.stormy) return 0;
      return (c.free >= 2 ? 1 : 0) * (c.mood === 'industrious' ? 1.3 : 1);
    },
    *run(H, c) {
      if (H.ledger.upgradeCount('fence') >= 4) return;
      const site = geo.snap(H.streetPt(), 3); if (!site) return;
      const builders = H.actors(2, { near: site, fuzz: 8, min: 2 });
      if (!builders) return;
      const [a, b] = builders;
      yield H.walkAll([[a, { x: site.x - 0.5, z: site.z }], [b, { x: site.x + 0.5, z: site.z }]]);
      H.face(a, b);
      H.face(b, a);
      for (let stage = 0; stage < 3; stage++) {
        yield H.wait(0.8);
        H.pose(a, 'hammer');
        H.pose(b, 'hammer');
        H.work(a, { x: site.x - 0.5, y: 0.4, z: site.z }, { rate: 4.5, amp: 0.08 });
        H.work(b, { x: site.x + 0.5, y: 0.4, z: site.z }, { rate: 4.5, amp: 0.08 });
        yield H.wait(4 + Math.random() * 3);
        H.stopWork(a);
        H.stopWork(b);
        H.pose(a, 'idle');
        H.pose(b, 'idle');
        yield H.wait(0.5);
      }
      H.face(a, site);
      H.face(b, site);
      H.pose(a, 'point');
      H.pose(b, 'point');
      yield H.wait(1.2);
      H.pose(a, 'cheer');
      H.pose(b, 'cheer');
      yield H.wait(1.0);
      H.pose(a, 'idle');
      H.pose(b, 'idle');
      H.ledger.upgrade('fence', { x: site.x, z: site.z, yaw: 0, meta: { paint: '#efe9dc' } });
    },
  });

  // 40. repaintHouseDoor - paint door new colour (upgrade)
  R.scenario({
    id: 'repaintHouseDoor', cat: 'build', maxDur: 160, cooldown: 1200, watch: 1.0, dormant: 0.1,
    weight: (c) => {
      if (c.night > 0.7 || c.precipI > 0.6) return 0;
      return (c.free >= 1 ? 1 : 0);
    },
    *run(H, c) {
      if (H.ledger.upgradeCount('doorColour') >= 1) return;
      const house = H.randomHouse(); if (!house) return;
      const painter = H.actors(1, { near: house.door, fuzz: 6 });
      if (!painter) return;
      const p = painter[0];
      const site = { x: house.door.x + 0.6, z: house.door.z };
      yield H.walk(p, site);
      H.face(p, house.door);
      H.pose(p, 'hammer');
      H.work(p, { x: house.door.x, y: 1.2, z: house.door.z }, { rate: 3, amp: 0.1 });
      yield H.wait(8 + Math.random() * 4);
      H.stopWork(p);
      H.pose(p, 'idle');
      yield H.walk(p, { x: house.door.x - 1.2, z: house.door.z });
      H.face(p, house.door);
      yield H.wait(1.0);
      H.pose(p, 'idle');
      const colors = ['#c8553d', '#8b4513', '#3d5a80', '#5d4e37'];
      const color = colors[Math.floor(Math.random() * colors.length)];
      H.ledger.upgrade('doorColour', { x: house.door.x, z: house.door.z, yaw: house.yaw || 0, meta: { color } });
    },
  });

  // 41. flowerBoxes - window boxes appear (upgrade)
  R.scenario({
    id: 'flowerBoxes', cat: 'build', maxDur: 150, cooldown: 900, watch: 1.0, dormant: 0.2,
    weight: (c) => {
      if (c.night > 0.7 || c.precipI > 0.5) return 0;
      return (c.free >= 1 ? 1 : 0) * (c.mood === 'cheerful' ? 1.4 : 1);
    },
    *run(H, c) {
      if (H.ledger.upgradeCount('flowerBox') >= 6) return;
      const house = H.randomHouse(); if (!house) return;
      const gardener = H.actors(1, { near: house.door, fuzz: 8 });
      if (!gardener) return;
      const g = gardener[0];
      const site = { x: house.door.x, z: house.door.z - 0.8 };
      yield H.walk(g, site);
      H.face(g, house.door);
      H.pose(g, 'reach');
      yield H.wait(0.5);
      H.pose(g, 'tie');
      yield H.wait(2.0);
      H.pose(g, 'idle');
      yield H.wait(0.5);
      H.ledger.upgrade('flowerBox', { x: house.door.x, z: house.door.z - 0.6, yaw: 0 });
    },
  });

  // 42. lampInstall - new street lamp (upgrade)
  R.scenario({
    id: 'lampInstall', cat: 'build', maxDur: 160, cooldown: 1200, watch: 1.1, dormant: 0.1,
    weight: (c) => {
      if (c.night > 0.5) return 0;
      if (c.precipI > 0.5 || c.stormy) return 0;
      return (c.free >= 1 ? 1 : 0);
    },
    *run(H, c) {
      if (H.ledger.upgradeCount('lamp') >= 2) return;
      const site = geo.snap(H.streetPt({ z0: -20, z1: 0 }), 3); if (!site) return;
      const crew = H.actors(1, { near: site, fuzz: 10 });
      if (!crew) return;
      const leader = crew[0];
      yield H.walk(leader, site);
      H.face(leader, site);
      H.pose(leader, 'hammer');
      H.work(leader, { x: site.x, y: 1.8, z: site.z }, { rate: 4, amp: 0.08 });
      yield H.wait(8 + Math.random() * 4);
      H.stopWork(leader);
      H.pose(leader, 'idle');
      yield H.wait(0.8);
      H.ledger.upgrade('lamp', { x: site.x, z: site.z, yaw: 0 });
    },
  });

  // 43. wellRepair - bucket and rope, crank motion
  R.scenario({
    id: 'wellRepair', cat: 'build', maxDur: 140, cooldown: 600, watch: 0.8, dormant: 0.1,
    weight: (c) => {
      if (c.night > 0.7 || c.precipI > 0.5) return 0;
      return (c.free >= 1 ? 1 : 0) * (c.stormy ? 0 : 1);
    },
    *run(H, c) {
      const site = geo.snap({ x: -1, z: 10 }, 3); if (!site) return;
      const worker = H.actors(1, { near: site, fuzz: 8 });
      if (!worker) return;
      const w = worker[0];
      yield H.walk(w, site);
      H.face(w, site);
      for (let turn = 0; turn < 4; turn++) {
        H.pose(w, 'spin');
        yield H.wait(0.9);
        H.pose(w, 'idle');
        yield H.wait(0.5);
      }
      H.pose(w, 'toss');
      yield H.wait(0.5);
      H.kick(site.x + 0.6, site.z + 0.3, 3);
      yield H.wait(0.5);
      H.pose(w, 'idle');
    },
  });

  // 44. signHang - hang a shop sign (upgrade)
  R.scenario({
    id: 'signHang', cat: 'build', maxDur: 150, cooldown: 1000, watch: 1.0, dormant: 0.1,
    weight: (c) => {
      if (c.night > 0.7 || c.precipI > 0.5) return 0;
      return (c.free >= 1 ? 1 : 0);
    },
    *run(H, c) {
      if (H.ledger.upgradeCount('sign') >= 1) return;
      const house = H.randomHouse(); if (!house) return;
      const worker = H.actors(1, { near: house.door, fuzz: 6 });
      if (!worker) return;
      const w = worker[0];
      yield H.walk(w, house.door);
      H.face(w, house.door);
      H.pose(w, 'hammer');
      H.work(w, { x: house.door.x, y: 1.6, z: house.door.z }, { rate: 4, amp: 0.08 });
      yield H.wait(5 + Math.random() * 3);
      H.stopWork(w);
      H.pose(w, 'cheer');
      yield H.wait(0.8);
      H.pose(w, 'idle');
      H.ledger.upgrade('sign', { x: house.door.x + 0.2, z: house.door.z, yaw: 0 });
    },
  });

  // 45. benchBuild - two villagers build a park bench (upgrade)
  R.scenario({
    id: 'benchBuild', cat: 'build', maxDur: 200, cooldown: 1000, watch: 1.1, dormant: 0.15,
    weight: (c) => {
      if (c.night > 0.7 || c.precipI > 0.5 || c.stormy) return 0;
      return (c.free >= 2 ? 1 : 0) * (c.mood === 'industrious' ? 1.3 : 1);
    },
    *run(H, c) {
      if (H.ledger.upgradeCount('bench') >= 3) return;
      const site = geo.snap(H.streetPt(), 3); if (!site) return;
      const builders = H.actors(2, { near: site, fuzz: 8, min: 2 });
      if (!builders) return;
      const [a, b] = builders;
      yield H.walkAll([[a, { x: site.x - 0.3, z: site.z }], [b, { x: site.x + 0.3, z: site.z }]]);
      for (let stage = 0; stage < 4; stage++) {
        H.pose(a, 'hammer');
        H.pose(b, 'hammer');
        H.work(a, { x: site.x - 0.3, y: 0.35, z: site.z }, { rate: 4.5, amp: 0.08 });
        H.work(b, { x: site.x + 0.3, y: 0.35, z: site.z }, { rate: 4.5, amp: 0.08 });
        yield H.wait(3 + Math.random() * 2);
        H.stopWork(a);
        H.stopWork(b);
        H.pose(a, 'idle');
        H.pose(b, 'idle');
        yield H.wait(0.6);
      }
      H.pose(a, 'cheer');
      H.pose(b, 'cheer');
      yield H.wait(1.0);
      H.pose(a, 'idle');
      H.pose(b, 'idle');
      H.ledger.upgrade('bench', { x: site.x, z: site.z, yaw: 0 });
    },
  });

  // 46. shedRaise - small shed goes up in stages (upgrade)
  R.scenario({
    id: 'shedRaise', cat: 'build', maxDur: 240, cooldown: 1500, watch: 1.2, dormant: 0.1,
    weight: (c) => {
      if (c.night > 0.7 || c.precipI > 0.6 || c.stormy) return 0;
      return (c.free >= 2 ? 1 : 0) * (c.mood === 'industrious' ? 1.5 : 1);
    },
    *run(H, c) {
      if (H.ledger.upgradeCount('shed') >= 1) return;
      const site = geo.snap(H.streetPt(), 4); if (!site) return;
      const crew = H.actors(2, { near: site, fuzz: 10, min: 2 });
      if (!crew) return;
      const [a, b] = crew;
      yield H.walkAll([[a, { x: site.x - 0.5, z: site.z }], [b, { x: site.x + 0.5, z: site.z }]]);
      yield H.wait(1.0);
      H.pose(a, 'hammer');
      H.pose(b, 'hammer');
      H.work(a, { x: site.x - 0.5, y: 0.3, z: site.z }, { rate: 4, amp: 0.08 });
      H.work(b, { x: site.x + 0.5, y: 0.3, z: site.z }, { rate: 4, amp: 0.08 });
      yield H.wait(10 + Math.random() * 5);
      H.stopWork(a);
      H.stopWork(b);
      H.pose(a, 'idle');
      H.pose(b, 'idle');
      yield H.wait(1.0);
      H.pose(a, 'hammer');
      H.pose(b, 'hammer');
      H.work(a, { x: site.x, y: 0.6, z: site.z }, { rate: 4, amp: 0.08 });
      H.work(b, { x: site.x, y: 0.6, z: site.z }, { rate: 4, amp: 0.08 });
      yield H.wait(8 + Math.random() * 4);
      H.stopWork(a);
      H.stopWork(b);
      H.pose(a, 'cheer');
      H.pose(b, 'cheer');
      yield H.wait(1.0);
      H.pose(a, 'idle');
      H.pose(b, 'idle');
      H.ledger.upgrade('shed', { x: site.x, z: site.z, yaw: 0 });
    },
  });

  // 47. chimneySweep - sweep on the roof edge with a ladder
  R.scenario({
    id: 'chimneySweep', cat: 'build', maxDur: 130, cooldown: 700, watch: 0.9, dormant: 0.1,
    weight: (c) => {
      if (c.night > 0.7 || c.precipI > 0.4 || c.wind > 0.6) return 0;
      return (c.free >= 1 ? 1 : 0);
    },
    *run(H, c) {
      const house = H.randomHouse(); if (!house) return;
      const sweep = H.actors(1, { near: house.door, fuzz: 8 });
      if (!sweep) return;
      const s = sweep[0];
      const site = { x: house.door.x, z: house.door.z - 0.5 };
      yield H.walk(s, site);
      H.face(s, site);
      H.pose(s, 'sweep');
      H.work(s, { x: house.door.x + 0.2, y: 1.6, z: house.door.z - 0.8 }, { rate: 5, amp: 0.1 });
      yield H.wait(6 + Math.random() * 3);
      H.stopWork(s);
      H.pose(s, 'idle');
      yield H.wait(0.5);
      H.kick(house.door.x + 0.2, house.door.z - 0.8, 4);
      yield H.wait(0.5);
    },
  });

  // 48. gardenBed - dig and plant a bed (upgrade)
  R.scenario({
    id: 'gardenBed', cat: 'build', maxDur: 160, cooldown: 1000, watch: 1.0, dormant: 0.15,
    weight: (c) => {
      if (c.night > 0.7 || c.precipI > 0.5) return 0;
      return (c.free >= 1 ? 1 : 0) * (c.mood === 'cheerful' ? 1.3 : 1);
    },
    *run(H, c) {
      if (H.ledger.upgradeCount('gardenBed') >= 2) return;
      const site = geo.snap(H.streetPt(), 3); if (!site) return;
      const gardener = H.actors(1, { near: site, fuzz: 8 });
      if (!gardener) return;
      const g = gardener[0];
      yield H.walk(g, site);
      H.face(g, site);
      H.pose(g, 'crouch');
      H.work(g, { x: site.x, y: 0.2, z: site.z }, { rate: 5, amp: 0.12 });
      yield H.wait(5 + Math.random() * 2);
      H.stopWork(g);
      H.kick(site.x, site.z, 4);
      yield H.wait(0.5);
      H.pose(g, 'crouch');
      H.work(g, { x: site.x, y: 0.15, z: site.z }, { rate: 3.5, amp: 0.08 });
      yield H.wait(4 + Math.random() * 2);
      H.stopWork(g);
      H.pose(g, 'idle');
      yield H.wait(0.5);
      H.ledger.upgrade('gardenBed', { x: site.x, z: site.z, yaw: 0 });
    },
  });

  // 49. cartRepair - broken wheel on a cart, one jacks, one hammers
  R.scenario({
    id: 'cartRepair', cat: 'build', maxDur: 160, cooldown: 700, watch: 0.9, dormant: 0.15,
    weight: (c) => {
      if (c.night > 0.7 || c.precipI > 0.5 || c.stormy) return 0;
      return (c.free >= 2 ? 1 : 0) * 0.5;
    },
    *run(H, c) {
      const site = geo.snap(H.streetPt(), 3); if (!site) return;
      const crew = H.actors(2, { near: site, fuzz: 8, min: 2 });
      if (!crew) return;
      const [jacker, hammerer] = crew;
      const cart = H.prop(kit.cart(), { at: { x: site.x, z: site.z }, yaw: 0, y: 0 });
      yield H.walkAll([[jacker, { x: site.x - 0.5, z: site.z }], [hammerer, { x: site.x + 0.5, z: site.z }]]);
      H.face(jacker, cart);
      H.face(hammerer, cart);
      H.pose(jacker, 'lift');
      H.pose(hammerer, 'hammer');
      H.work(jacker, { x: site.x - 0.5, y: 0.6, z: site.z }, { rate: 2.5, amp: 0.08 });
      H.work(hammerer, { x: site.x + 0.5, y: 0.4, z: site.z }, { rate: 4.5, amp: 0.08 });
      yield H.wait(8 + Math.random() * 4);
      H.stopWork(jacker);
      H.stopWork(hammerer);
      H.pose(jacker, 'idle');
      H.pose(hammerer, 'idle');
      yield H.wait(0.8);
      H.pose(hammerer, 'cheer');
      yield H.wait(0.5);
      H.pose(hammerer, 'idle');
    },
  });

  // 50. archBuild - garden arch
  R.scenario({
    id: 'archBuild', cat: 'build', maxDur: 200, cooldown: 1300, watch: 1.1, dormant: 0.1,
    weight: (c) => {
      if (c.night > 0.7 || c.precipI > 0.5 || c.stormy) return 0;
      return (c.free >= 2 ? 1 : 0) * (c.mood === 'industrious' ? 1.3 : 1);
    },
    *run(H, c) {
      if (H.ledger.upgradeCount('arch') >= 1) return;
      const site = geo.snap(H.streetPt(), 4); if (!site) return;
      const crew = H.actors(2, { near: site, fuzz: 10, min: 2 });
      if (!crew) return;
      const [a, b] = crew;
      yield H.walkAll([[a, { x: site.x - 0.5, z: site.z }], [b, { x: site.x + 0.5, z: site.z }]]);
      H.face(a, b);
      H.face(b, a);
      H.pose(a, 'hammer');
      H.pose(b, 'hammer');
      H.work(a, { x: site.x - 0.5, y: 1.2, z: site.z }, { rate: 4, amp: 0.08 });
      H.work(b, { x: site.x + 0.5, y: 1.2, z: site.z }, { rate: 4, amp: 0.08 });
      yield H.wait(10 + Math.random() * 5);
      H.stopWork(a);
      H.stopWork(b);
      H.pose(a, 'hammer');
      H.pose(b, 'hammer');
      H.work(a, { x: site.x, y: 1.6, z: site.z }, { rate: 4, amp: 0.08 });
      H.work(b, { x: site.x, y: 1.6, z: site.z }, { rate: 4, amp: 0.08 });
      yield H.wait(6 + Math.random() * 3);
      H.stopWork(a);
      H.stopWork(b);
      H.pose(a, 'tie');
      H.pose(b, 'tie');
      yield H.wait(1.5);
      H.pose(a, 'cheer');
      H.pose(b, 'cheer');
      yield H.wait(0.8);
      H.pose(a, 'idle');
      H.pose(b, 'idle');
      H.ledger.upgrade('arch', { x: site.x, z: site.z, yaw: 0 });
    },
  });

  // 51. woodpileStack - grow a woodpile
  R.scenario({
    id: 'woodpileStack', cat: 'build', maxDur: 160, cooldown: 900, watch: 1.0, dormant: 0.15,
    weight: (c) => {
      if (c.night > 0.7 || c.precipI > 0.5) return 0;
      return (c.free >= 1 ? 1 : 0) * (c.stormy ? 0 : 1);
    },
    *run(H, c) {
      if (H.ledger.upgradeCount('woodpile') >= 2) return;
      const site = geo.snap(H.streetPt(), 3); if (!site) return;
      const stacker = H.actors(1, { near: site, fuzz: 8 });
      if (!stacker) return;
      const s = stacker[0];
      yield H.walk(s, site);
      H.face(s, site);
      for (let layer = 0; layer < 3; layer++) {
        H.pose(s, 'hammer');
        H.work(s, { x: site.x, y: 0.08 + layer * 0.12, z: site.z }, { rate: 3.5, amp: 0.08 });
        yield H.wait(2 + Math.random() * 1.5);
        H.stopWork(s);
        H.pose(s, 'idle');
        yield H.wait(0.5);
      }
      H.pose(s, 'point');
      yield H.wait(0.8);
      H.pose(s, 'cheer');
      yield H.wait(0.6);
      H.pose(s, 'idle');
      H.ledger.upgrade('woodpile', { x: site.x, z: site.z, yaw: 0 });
    },
  });

  // 52. whitewash - two villagers paint a weathered fence white, picket by picket, moving along as each section turns. It ends as the
  // same 3-panel fence upgrade fenceBuild leaves behind (so the swap from the working fence to the finished one is seamless and it persists).
  R.scenario({
    id: 'whitewash', cat: 'build', maxDur: 200, cooldown: 1100, watch: 1.0, dormant: 0.15,
    weight: (c) => {
      if (c.night > 0.7 || c.precipI > 0.3 || c.stormy) return 0;
      return (c.free >= 2 ? 1 : 0) * (c.mood === 'industrious' ? 1.3 : 1);
    },
    *run(H, c) {
      if (H.ledger.upgradeCount('fence') >= 4) return;
      const PANELS = 3, PER = 6, N = PANELS * PER, SPACING = 1.3, FRONT = 0.78;
      const pickX = (g) => (Math.floor(g / PER) - (PANELS - 1) / 2) * SPACING - 0.52 + (g % PER) * 0.208;   // world-x offset of picket g from the fence centre
      // a clear stretch: the fence line and the strip the painters stand on must be open ground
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
      const stand = (g, side) => ({ x: site.x + pickX(g) + side * 0.35, z: site.z + FRONT });
      yield H.walkAll([[a, stand(1, -1)], [b, stand(N - 2, 1)]], { tol: 0.2 });
      if (H.dist(a.root.position, stand(1, -1)) > 2.5 || H.dist(b.root.position, stand(N - 2, 1)) > 2.5) return;

      // the weathered fence they came to paint (own materials per picket so the paint can fade in without touching shared ones)
      const WOODCOL = new THREE.Color('#8a7860'), WHITE = new THREE.Color('#efe9dc');
      const fence = new THREE.Group(), pickets = [];
      for (let i = 0; i < PANELS; i++) {
        const pn = kit.fencePanel('#8a7860'); pn.position.x = (i - (PANELS - 1) / 2) * SPACING;
        pn.children.slice(2, 2 + PER).forEach((pk) => { pk.material = new THREE.MeshStandardMaterial({ color: WOODCOL.clone(), roughness: 0.95 }); pickets.push(pk); });
        fence.add(pn);
      }
      H.prop(fence, { at: site, yaw: 0 });
      fence.userData.pop = null;
      const potA = H.prop(kit.tool.paintPot('#f4f1e8'), { at: { x: stand(1, -1).x - 0.5, z: site.z + FRONT }, y: geo.streetY + 0.12 });
      const potB = H.prop(kit.tool.paintPot('#f4f1e8'), { at: { x: stand(N - 2, 1).x + 0.5, z: site.z + FRONT }, y: geo.streetY + 0.12 });
      H.item(a, kit.tool.paintbrush('#f2efe6'), 'A');
      H.item(b, kit.tool.paintbrush('#f2efe6'), 'A');
      const painted = new Array(N).fill(0), live = [];                                                // 0 bare .. 1 white, per picket
      H.each((dt) => {
        for (let i = live.length - 1; i >= 0; i--) {
          const f = live[i]; f.t += dt; const k = Math.min(1, f.t / 0.7); painted[f.g] = k;
          pickets[f.g].material.color.copy(WOODCOL).lerp(WHITE, k);
          if (k >= 1) live.splice(i, 1);
        }
      });
      const brush = (g) => live.push({ g, t: 0 });
      H.face(a, { x: site.x, z: site.z }); H.face(b, { x: site.x, z: site.z });

      // three passes: A works in from the left end, B from the right, three pickets at a time
      const order = Math.random() < 0.5 ? 1 : -1;
      for (let k = 0; k < 3; k++) {
        const ga = 3 * k + 1, gb = N - 2 - 3 * k;
        if (k > 0) {
          H.stopWork(a); H.stopWork(b); H.pose(a, 'idle'); H.pose(b, 'idle');
          yield H.walkAll([[a, stand(ga, -1)], [b, stand(gb, 1)]], { tol: 0.15 });
          H.face(a, { x: site.x, z: site.z }); H.face(b, { x: site.x, z: site.z });
        }
        H.pose(a, 'hammer'); H.pose(b, 'hammer');
        for (let s = 0; s < 3; s++) {
          const pa = 3 * k + s, pb = N - 1 - 3 * k - s;
          H.work(a, { x: site.x + pickX(pa), y: 0.35 + Math.random() * 0.3, z: site.z + 0.05 }, { rate: 2.1 + Math.random() * 0.8, amp: 0.1 });
          H.work(b, { x: site.x + pickX(pb), y: 0.35 + Math.random() * 0.3, z: site.z + 0.05 }, { rate: 2.1 + Math.random() * 0.8, amp: 0.1 });
          yield H.wait(1.0 + Math.random() * 0.9 + (H.chance(0.12) ? 1.5 : 0));                       // now and then somebody dips the brush
          brush(pa); brush(pb);
        }
        yield H.wait(0.5 + Math.random() * 0.6);
      }
      H.stopWork(a); H.stopWork(b);
      H.pose(a, 'idle'); H.pose(b, 'idle');
      yield H.wait(0.9);                                                                               // the last pickets finish fading in
      // step back and look it over
      yield H.walkAll([[a, { x: site.x - 0.9 * order, z: site.z + 1.9 }], [b, { x: site.x + 0.9 * order, z: site.z + 1.9 }]], { tol: 0.25 });
      H.face(a, { x: site.x, z: site.z }); H.face(b, { x: site.x, z: site.z });
      yield H.wait(0.8 + Math.random() * 0.8);
      H.pose(a, 'point'); yield H.wait(1.1 + Math.random() * 0.8);
      H.pose(a, 'idle');
      if (H.chance(0.55)) { H.pose(a, 'cheer'); H.pose(b, 'cheer'); yield H.wait(1.1); H.pose(a, 'idle'); H.pose(b, 'idle'); }
      // the finished fence is the real thing from here on: hand over seamlessly (same layout, same white) and take the working fence away
      H.ledger.upgrade('fence', { x: site.x, z: site.z, yaw: 0, meta: { paint: '#efe9dc' }, anim: false });
      H.drop(fence); H.drop(potA); H.drop(potB);
    },
  });
}
