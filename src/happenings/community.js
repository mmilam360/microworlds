// COMMUNITY - warm social gatherings: townMeeting, wedding, funeralBell, bakeSale, fireSongs, snowAngels,
// lanternWalk, danceInPlaza, storytimeAtFire, argueAtMarket, giftExchange, toast.
import * as THREE from 'three';
import { rnd, pick } from '../shapes.js';

export default function register(R) {
  const { kit, geo } = R;

  // ---- townMeeting (65): bell rings, villagers gather at the clock, one speaks
  R.scenario({
    id: 'townMeeting', cat: 'community', maxDur: 150, cooldown: 900, watch: 1.1, dormant: 0.1,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 4 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(4 + Math.floor(Math.random() * 2), { near: geo.plazaPt, fuzz: 8 });
      if (!people) return;
      const [speaker, ...listeners] = people;
      const gather = { x: geo.plazaPt.x + (Math.random() - 0.5) * 2, z: geo.plazaPt.z - 1.5 };
      
      yield H.walkAll(people.map(p => [p, { x: gather.x + (Math.random() - 0.5) * 2.5, z: gather.z + (Math.random() - 0.5) * 2 }]));
      
      H.pose(speaker, 'point'); H.face(speaker, { x: gather.x, z: gather.z - 3 });
      for (const l of listeners) { H.face(l, speaker); if (Math.random() < 0.5) H.pose(l, 'watch'); }
      yield H.wait(0.8);
      
      H.pose(speaker, 'wave'); yield H.wait(2 + Math.random() * 3);
      
      for (const l of listeners) if (Math.random() < 0.6) H.pose(l, 'cheer'); 
      H.pose(speaker, 'cheer');
      yield H.wait(1.2 + Math.random() * 1.5);
      
      for (const p of people) H.pose(p, 'idle');
      yield H.wait(1.5);
    },
  });

  // ---- wedding (66, watched): couple at the gazebo, ring, rice/snow confetti
  R.scenario({
    id: 'wedding', cat: 'community', maxDur: 180, cooldown: 1800, watch: 1, dormant: 0, major: true,
    weight: (c) => (c.night > 0.6 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 4 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(4 + Math.floor(Math.random() * 2), { near: geo.plazaPt, fuzz: 10 });
      if (!people) return;
      const [bride, groom, ...guests] = people;
      const gazebo = { x: geo.plazaPt.x + 1.2, z: geo.plazaPt.z - 2 };
      
      yield H.walkAll(people.map((p, i) => {
        if (i === 0) return [p, gazebo];  // bride to gazebo
        if (i === 1) return [p, { x: gazebo.x + 0.6, z: gazebo.z }];  // groom beside bride
        return [p, { x: gazebo.x + (Math.random() - 0.5) * 3, z: gazebo.z + 1.5 + (Math.random() - 0.5) * 1.5 }];
      }));
      
      H.face(bride, groom); H.face(groom, bride); H.pose(bride, 'bow'); H.pose(groom, 'bow');
      yield H.wait(1.8);
      
      // confetti falls
      for (let i = 0; i < 15; i++) {
        const p = { x: gazebo.x + (Math.random() - 0.5) * 2, z: gazebo.z + (Math.random() - 0.5) * 1.5 };
        H.puff(p.x, 2 + Math.random() * 1, p.z, { color: '#f0e6d2', size: 0.08 + Math.random() * 0.08, grow: 1.2, life: 2.5 + Math.random(), vy: -0.4 - Math.random() * 0.3 });
        yield H.wait(0.08);
      }
      
      H.pose(bride, 'cheer'); H.pose(groom, 'cheer');
      for (const g of guests) if (Math.random() < 0.7) H.pose(g, 'cheer');
      yield H.wait(2 + Math.random() * 1.5);
      
      for (const p of people) H.pose(p, 'idle');
      yield H.wait(1.2);
    },
  });

  // ---- funeralBell (67, watched): quiet gathering, bowed heads
  R.scenario({
    id: 'funeralBell', cat: 'community', maxDur: 120, cooldown: 1200, watch: 1, dormant: 0, major: true,
    weight: (c) => (c.night > 0.4 || c.precipI > 0.3 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(3 + Math.floor(Math.random() * 3), { near: geo.plazaPt, fuzz: 8 });
      if (!people) return;
      const gather = { x: geo.plazaPt.x, z: geo.plazaPt.z - 1.2 };
      
      yield H.walkAll(people.map(p => [p, { x: gather.x + (Math.random() - 0.5) * 2, z: gather.z + (Math.random() - 0.5) * 1.5 }]));
      
      for (const p of people) H.pose(p, 'bow');
      yield H.wait(0.5);
      
      // quiet moment, 3 tolls
      for (let toll = 0; toll < 3; toll++) {
        yield H.wait(2.5 + Math.random());
      }
      
      for (const p of people) H.pose(p, 'idle');
      yield H.wait(1.5);
    },
  });

  // ---- bakeSale (68): table, queue
  R.scenario({
    id: 'bakeSale', cat: 'community', maxDur: 140, cooldown: 600, watch: 1, dormant: 0.3,
    weight: (c) => (c.night > 0.6 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(3 + Math.floor(Math.random() * 3), { near: geo.plazaPt, fuzz: 6 });
      if (!people) return;
      const [seller, ...buyers] = people;
      const table = { x: geo.plazaPt.x - 1.5, z: geo.plazaPt.z + 1 };
      
      H.walk(seller, table);
      yield H.walkAll(buyers.map((b, i) => [b, { x: table.x - 0.5 - i * 0.8, z: table.z + 1.5 }]));
      
      H.face(seller, { x: table.x, z: table.z + 2 });
      H.pose(seller, 'wave');
      yield H.wait(0.6);
      
      for (const b of buyers) {
        H.face(b, seller);
        if (Math.random() < 0.4) H.pose(b, 'reach');
        yield H.wait(1.5 + Math.random());
        if (Math.random() < 0.6) H.pose(b, 'cheer');
        yield H.wait(0.8);
      }
      
      for (const p of people) H.pose(p, 'idle');
      yield H.wait(1.2);
    },
  });

  // ---- fireSongs (69): circle at the plaza fire, one sings, others clap
  R.scenario({
    id: 'fireSongs', cat: 'community', maxDur: 160, cooldown: 700, watch: 1.2, dormant: 0.2,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(3 + Math.floor(Math.random() * 3), { near: geo.fire, fuzz: 5 });
      if (!people) return;
      const [singer, ...clapping] = people;
      const fireC = geo.fire;
      
      // arrange in circle around fire
      yield H.walkAll(people.map((p, i) => {
        const angle = (i / people.length) * Math.PI * 2;
        return [p, { x: fireC.x + Math.cos(angle) * 1.8, z: fireC.z + Math.sin(angle) * 1.8 }];
      }));
      
      for (const p of people) H.face(p, fireC);
      
      H.pose(singer, 'wave');
      yield H.wait(0.8);
      
      for (let verse = 0; verse < 2 + Math.floor(Math.random() * 2); verse++) {
        for (const c of clapping) H.pose(c, 'cheer');
        yield H.wait(2 + Math.random() * 1.5);
        for (const c of clapping) H.pose(c, 'idle');
        yield H.wait(0.5);
      }
      
      for (const p of people) H.pose(p, 'cheer');
      yield H.wait(1.5);
      for (const p of people) H.pose(p, 'idle');
      yield H.wait(0.8);
    },
  });

  // ---- snowAngels (70): a group lies and swishes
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

  // ---- lanternWalk (71): evening procession
  R.scenario({
    id: 'lanternWalk', cat: 'community', maxDur: 150, cooldown: 700, watch: 1.1, dormant: 0.1,
    weight: (c) => (c.night < 0.4 || c.precipI > 0.5 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(3 + Math.floor(Math.random() * 3), { near: geo.plazaPt, fuzz: 8 });
      if (!people) return;
      
      const lanterns = people.map(() => H.prop(kit.lantern(), { at: geo.plazaPt }));
      for (let i = 0; i < people.length; i++) {
        H.item(people[i], lanterns[i], 'A');
      }
      
      // gather and form procession
      const start = { x: geo.plazaPt.x - 3, z: geo.plazaPt.z + 2 };
      yield H.walkAll(people.map((p, i) => [p, { x: start.x + i * 0.6, z: start.z }]));
      
      // process around plaza
      const path = [
        { x: geo.plazaPt.x + 2, z: geo.plazaPt.z + 2 },
        { x: geo.plazaPt.x + 2, z: geo.plazaPt.z - 4 },
      ];
      
      for (const p of path) {
        yield H.walkAll(people.map((per, i) => [per, { x: p.x + i * 0.6, z: p.z }]));
        yield H.wait(0.5);
      }
      
      // return to plaza
      const gather = { x: geo.plazaPt.x, z: geo.plazaPt.z };
      yield H.walkAll(people.map(p => [p, gather]));
      
      for (const p of people) H.pose(p, 'wave');
      yield H.wait(1.2);
      for (const p of people) H.pose(p, 'idle');
    },
  });

  // ---- danceInPlaza (72): pairs dance
  R.scenario({
    id: 'danceInPlaza', cat: 'community', maxDur: 140, cooldown: 600, watch: 1.2, dormant: 0.3,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 4 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(4 + Math.floor(Math.random() * 2) * 2, { near: geo.plazaPt, fuzz: 6 });  // even number: 4 or 6
      if (!people || people.length < 4) return;
      
      const pairs = [];
      for (let i = 0; i < people.length; i += 2) {
        pairs.push([people[i], people[i + 1]]);
      }
      
      for (const [a, b] of pairs) {
        const pt = { x: geo.plazaPt.x + (Math.random() - 0.5) * 2.5, z: geo.plazaPt.z + (Math.random() - 0.5) * 2.5 };
        yield H.walkAll([[a, pt], [b, { x: pt.x + 0.5, z: pt.z }]]);
      }
      
      for (const p of people) {
        H.pose(p, 'dance');
      }
      
      yield H.wait(2 + Math.random() * 3);
      
      for (const p of people) H.pose(p, 'idle');
      yield H.wait(0.8);
    },
  });

  // ---- storytimeAtFire (73): kids sit, one tells
  R.scenario({
    id: 'storytimeAtFire', cat: 'community', maxDur: 140, cooldown: 600, watch: 1, dormant: 0.4,
    weight: (c) => (c.night > 0.6 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const kids = H.actors(2 + Math.floor(Math.random() * 2), { kid: true, near: geo.fire, fuzz: 4 });
      if (!kids || kids.length < 2) return;
      const [storyteller, ...listeners] = kids;
      const fireC = geo.fire;
      
      yield H.walkAll(kids.map((k, i) => {
        const angle = (i / kids.length) * Math.PI * 2 + 0.3;
        return [k, { x: fireC.x + Math.cos(angle) * 1.5, z: fireC.z + Math.sin(angle) * 1.5 }];
      }));
      
      for (const k of kids) H.pose(k, 'sit');
      H.face(storyteller, { x: fireC.x, z: fireC.z + 2 });
      for (const l of listeners) H.face(l, storyteller);
      
      yield H.wait(0.5);
      H.pose(storyteller, 'wave');
      yield H.wait(2 + Math.random() * 2);
      
      for (const l of listeners) if (Math.random() < 0.5) H.pose(l, 'reach');
      yield H.wait(1.5 + Math.random());
      
      for (const k of kids) if (Math.random() < 0.6) H.pose(k, 'watch');
      yield H.wait(1.5);
      
      for (const k of kids) H.pose(k, 'sitDown');  // down then up to transition
      yield H.wait(0.3);
      for (const k of kids) H.pose(k, 'idle');
      yield H.wait(0.5);
    },
  });

  // ---- argueAtMarket (74): two argue, third intervenes, hug
  R.scenario({
    id: 'argueAtMarket', cat: 'community', maxDur: 130, cooldown: 500, watch: 1, dormant: 0.2,
    weight: (c) => (c.precipI > 0.5 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(3, { near: geo.plazaPt, fuzz: 8 });
      if (!people) return;
      const [a, b, peacekeeper] = people;
      const market = { x: geo.plazaPt.x - 1.5, z: geo.plazaPt.z + 1.5 };
      
      yield H.walkAll([[a, market], [b, { x: market.x + 1.2, z: market.z }], [peacekeeper, geo.plazaPt]]);
      
      H.face(a, b); H.face(b, a);
      H.pose(a, 'point'); H.pose(b, 'point');
      yield H.wait(1.5 + Math.random());
      
      H.pose(a, 'shrug'); H.pose(b, 'shrug');
      yield H.wait(0.8 + Math.random());
      
      H.walk(peacekeeper, market);
      H.pose(peacekeeper, 'point');
      yield H.wait(0.6);
      
      for (const p of people) H.pose(p, 'idle');
      H.face(a, peacekeeper); H.face(b, peacekeeper);
      yield H.wait(1.2);
      
      // move closer
      yield H.walkAll([[a, { x: market.x + 0.3, z: market.z }], [b, { x: market.x + 0.5, z: market.z }]]);
      
      for (const p of people) H.pose(p, 'wave');  // peace gesture
      yield H.wait(1.5);
      for (const p of people) H.pose(p, 'idle');
      yield H.wait(0.8);
    },
  });

  // ---- giftExchange (75): presents at the plaza, surprise
  R.scenario({
    id: 'giftExchange', cat: 'community', maxDur: 140, cooldown: 600, watch: 1.1, dormant: 0.3,
    weight: (c) => (c.night > 0.6 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(3 + Math.floor(Math.random() * 2), { near: geo.plazaPt, fuzz: 6 });
      if (!people) return;
      const gather = { x: geo.plazaPt.x, z: geo.plazaPt.z };
      
      yield H.walkAll(people.map(p => [p, { x: gather.x + (Math.random() - 0.5) * 2, z: gather.z + (Math.random() - 0.5) * 2 }]));
      
      for (const p of people) H.face(p, gather);
      
      // reveal gifts
      for (let i = 0; i < 3; i++) {
        const pt = { x: gather.x + (Math.random() - 0.5) * 1.5, z: gather.z + (Math.random() - 0.5) * 1.5 };
        H.puff(pt.x, 0.3, pt.z, { color: '#ffc2d1', size: 0.12, grow: 1.5, life: 1.5, vy: 0.3 });
        yield H.wait(0.3);
      }
      
      for (const p of people) if (Math.random() < 0.7) H.pose(p, 'cheer');
      yield H.wait(2 + Math.random() * 1.5);
      
      for (const p of people) if (Math.random() < 0.5) H.pose(p, 'reach');
      yield H.wait(1.5);
      
      for (const p of people) H.pose(p, 'idle');
      yield H.wait(1);
    },
  });

  // ---- toast (76): mugs raised at the pub door
  R.scenario({
    id: 'toast', cat: 'community', maxDur: 120, cooldown: 500, watch: 1, dormant: 0.3,
    weight: (c) => (c.night > 0.5 || c.precipI > 0.4 ? 0 : 1) * (c.free >= 3 ? 1 : 0),
    *run(H, c) {
      const people = H.actors(3 + Math.floor(Math.random() * 2), { near: geo.plazaPt, fuzz: 10 });
      if (!people) return;
      const [leader, ...drinkers] = people;
      const pub = { x: geo.plazaPt.x - 2.5, z: geo.plazaPt.z + 1 };
      
      yield H.walkAll(people.map(p => [p, { x: pub.x + (Math.random() - 0.5) * 1.5, z: pub.z }]));
      
      H.face(leader, { x: pub.x, z: pub.z + 2 });
      H.pose(leader, 'reach');  // raise mug
      yield H.wait(0.8);
      
      for (const d of drinkers) H.pose(d, 'reach');  // everyone raises
      yield H.wait(1.2);
      
      H.pose(leader, 'drink');
      for (const d of drinkers) if (Math.random() < 0.7) H.pose(d, 'drink');
      yield H.wait(1.5 + Math.random());
      
      for (const p of people) if (Math.random() < 0.6) H.pose(p, 'cheer');
      yield H.wait(1.2);
      
      for (const p of people) H.pose(p, 'idle');
      yield H.wait(0.8);
    },
  });
}
