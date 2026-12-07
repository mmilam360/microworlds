// DISASTERS & THE DAMAGE THEY LEAVE. REFERENCE MODULE: the damage kinds below are the contract for anything that can be left lying about;
// 'recover' (src/happenings.js) walks crews to ledger items and clears them, so every kind needs a build() and a repair spec.
import * as THREE from 'three';
import { rbox, cyl, ball } from '../shapes.js';

export default function register(R) {
  const { kit, geo } = R;

  // ---- damage kinds: build(item, kit) -> Group at the origin (the engine places it at item.x/z and item.yaw)
  //      repair: { tool: 'shovel'|'broom'|'saw'|'hammer'|'rake'|'bucket', pose, crew: n, dur: [min,max] seconds, rate, y }
  R.damageKind('rubble', {                      // what an improvement turns into when a disaster takes it (rebuilt by the crews)
    build(item) { const g = new THREE.Group(); for (let i = 0; i < 7; i++) { const b = rbox(0.5 + Math.random() * 0.5, 0.12, 0.1, i % 2 ? '#8a6440' : '#c19a68', { r: 0.02 }); b.position.set((Math.random() - 0.5) * 1.4, 0.06 + (i % 3) * 0.08, (Math.random() - 0.5) * 1.0); b.rotation.set(Math.random() * 0.3, Math.random() * 3, Math.random() * 0.4); g.add(b); } const sn = kit.snowPile(0.5, 0.18); sn.position.set(0.2, 0, 0.1); g.add(sn); return g; },
    repair: { tool: 'hammer', pose: 'hammer', crew: 2, dur: [16, 30], rate: 5.2, y: 0.4 },
  });
  R.damageKind('branch', {
    build(item) { const g = new THREE.Group(), l = 1.8 + (item.id % 3) * 0.5; const t = cyl(0.08, 0.11, l, '#6f4e30', 7); t.rotation.z = Math.PI / 2; t.position.y = 0.1; g.add(t); for (let i = 0; i < 4; i++) { const tw = cyl(0.02, 0.04, 0.6, '#6f4e30', 5); tw.rotation.z = Math.PI / 2 + (i - 1.5) * 0.5; tw.position.set(-l * 0.3 + i * l * 0.18, 0.16, (i % 2 ? 1 : -1) * 0.2); g.add(tw); } const sn = kit.snowPile(0.35, 0.12); sn.position.y = 0.05; g.add(sn); return g; },
    repair: { tool: 'saw', pose: 'sweep', crew: 2, dur: [10, 20], rate: 6, y: 0.2 },
  });

  // NEW DAMAGE KINDS
  R.damageKind('drift', {                       // deep snow blocking a path or door (blizzard aftermath)
    build(item) { const g = new THREE.Group(); for (let i = 0; i < 3; i++) { const s = kit.snowPile(0.6 + i * 0.15, 0.4 + i * 0.1); s.position.set((i - 1) * 0.3, 0, (i - 1) * 0.2); g.add(s); } return g; },
    repair: { tool: 'shovel', pose: 'sweep', crew: 1, dur: [8, 14], rate: 4, y: 0.2 },
  });
  R.damageKind('puddle', {                      // standing water (rain/thaw damage)
    build(item) { const g = new THREE.Group(); const p = ball(0.5, '#4a7ba7', { ws: 16, hs: 12 }); p.scale.y = 0.08; g.add(p); const r2 = ball(0.35, '#5a8bb8', { ws: 14, hs: 10 }); r2.scale.y = 0.05; r2.position.set(0.25, 0.01, 0.25); g.add(r2); return g; },
    repair: { tool: 'broom', pose: 'sweep', crew: 1, dur: [6, 12], rate: 3, y: 0.1 },
  });
  R.damageKind('fencePanelDown', {              // a fence panel knocked over by snow/wind
    build(item) { const g = new THREE.Group(); const panel = kit.fencePanel(); panel.rotation.z = 0.3; panel.position.set(0, 0.3, 0); g.add(panel); return g; },
    repair: { tool: 'hammer', pose: 'hammer', crew: 2, dur: [12, 22], rate: 5, y: 0.4 },
  });
  R.damageKind('scatteredCrates', {             // knocked-over crates (from army march or wreck)
    build(item) { const g = new THREE.Group(); for (let i = 0; i < 2; i++) { const c = kit.crate(); c.rotation.z = (i % 2) * 0.4 + 0.1; c.position.set((i - 0.5) * 0.6, 0, (i - 0.5) * 0.5); g.add(c); } return g; },
    repair: { tool: 'hammer', pose: 'hammer', crew: 2, dur: [10, 18], rate: 4.5, y: 0.3 },
  });
  R.damageKind('trampledSnow', {                // churned-up, dirty snow from foot traffic (army march)
    build(item) { const g = new THREE.Group(); for (let i = 0; i < 4; i++) { const s = kit.snowPile(0.4, 0.25); s.material = new THREE.MeshStandardMaterial({ color: 0xd0d8e0, roughness: 0.9, metalness: 0 }); s.position.set((i % 2 - 0.5) * 0.8, 0, Math.floor(i / 2) * 0.6 - 0.3); g.add(s); } return g; },
    repair: { tool: 'broom', pose: 'sweep', crew: 1, dur: [7, 13], rate: 3.5, y: 0.15 },
  });

  // ---- WINDSTORM (reference, existing)
  R.scenario({
    id: 'windstorm', cat: 'disaster', major: true, maxDur: 160, cooldown: 1500, watch: 1, dormant: 0.05,
    weight: (c) => (c.watched ? 1 : 0.3) * (c.mood === 'adventurous' ? 1.6 : 1),
    *run(H, c) {
      H.weather({ wind: 0.9, clouds: 0.75, precip: 'snow', intensity: 0.45 });
      yield H.wait(6);
      for (let k = 0; k < 3; k++) { H.world.gust(0.9 + Math.random() * 0.5); yield H.wait(3 + Math.random() * 4); }
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const p = H.streetPt({ z0: -30, z1: 8 });
        H.puff(p.x, 3, p.z, { color: '#f4f8fc', size: 0.5, grow: 2, life: 1.2, vy: -2, opacity: 0.6 });
        yield H.wait(0.5); H.kick(p.x, p.z, 8); H.ledger.add('branch', { x: p.x, z: p.z, sev: 1 });
        H.world.noise(0.7); yield H.wait(1.5 + Math.random() * 2);
      }
      yield H.wait(10 + Math.random() * 12);
    },
  });

  // ---- BLIZZARD: heavy whiteout, drifts block the street, everyone heads indoors or huddles
  R.scenario({
    id: 'blizzard', cat: 'disaster', major: true, maxDur: 180, cooldown: 2000, watch: 1.3, dormant: 0.02,
    weight: (c) => (c.snowy && !c.night ? 1.2 : 0) * (c.watched ? 1.6 : 0.4),
    *run(H, c) {
      const n = 2 + Math.floor(Math.random() * 3);
      const actors = H.actors(n, { fuzz: 15, min: 1 }) || H.actors(1, { fuzz: 15 });
      if (!actors) return;
      H.weather({ wind: 1, clouds: 0.95, precip: 'snow', intensity: 0.7, thunder: 0.1 });
      yield H.wait(2);
      for (const ch of actors) { H.face(ch, H.geo.plazaPt); H.pose(ch, 'flinch'); }
      yield H.wait(0.8);
      for (const ch of actors) H.pose(ch, 'shiver');
      yield H.wait(2);
      const dests = [];
      for (let i = 0; i < actors.length; i++) {
        const h = H.randomHouse();
        if (h) dests.push(h.door);
        else dests.push(H.geo.plazaPt);
      }
      yield H.walkAll(actors.map((ch, i) => [ch, dests[i]]));
      yield H.wait(1);
      const nDrifts = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < nDrifts; i++) {
        const p = H.streetPt({ z0: -20, z1: 10 });
        H.ledger.add('drift', { x: p.x, z: p.z, yaw: Math.random() * Math.PI * 2, sev: 1 + Math.random() * 0.5 });
        yield H.wait(1 + Math.random() * 1.5);
      }
      yield H.wait(8 + Math.random() * 10);
    },
  });

  // ---- SNOWFALL DIG OUT: heavy snow drifts at house doors; villagers shovel them out one by one
  R.scenario({
    id: 'snowfallDigOut', cat: 'disaster', major: true, maxDur: 200, cooldown: 2200, watch: 1.2, dormant: 0.03,
    weight: (c) => (c.snowy ? 1 : 0) * (c.night > 0.6 ? 0 : 1),
    *run(H, c) {
      const houses = [H.geo.houses[0], H.geo.houses[2]].filter(h => h);
      const actors = H.actors(Math.min(houses.length, 2), { fuzz: 8, min: 1 });
      if (!actors || !houses.length) return;
      for (let i = 0; i < Math.min(actors.length, houses.length); i++) {
        const drift = H.ledger.add('drift', { x: houses[i].door.x + Math.random() * 0.3 - 0.15, z: houses[i].door.z - 1.2, sev: 1.2 });
      }
      yield H.wait(2);
      for (let i = 0; i < actors.length; i++) {
        const ch = actors[i];
        const house = houses[i % houses.length];
        const drift = H.ledger.nearest(house.door, ['drift'], 5);
        if (!drift) continue;
        const shovel = H.prop(kit.tool.shovel(), { at: { x: ch.x, z: ch.z } });
        yield H.walk(ch, { x: drift.x, z: drift.z + 0.5 }, { tol: 0.6 });
        H.item(ch, shovel, 'A');
        H.pose(ch, 'sweep');
        H.work(ch, { x: drift.x, y: 0.3, z: drift.z }, { rate: 1, amp: 0.4, lean: 0.15 });
        yield H.wait(8 + Math.random() * 6);
        H.stopWork(ch);
        H.pose(ch, 'idle');
        H.item(ch, null);
        H.drop(shovel);
        H.ledger.fix(drift);
        yield H.wait(1);
      }
      yield H.wait(2);
    },
  });

  // ---- THUNDER RAIN: rain storm, umbrellas (props or just hoods), people run for cover, puddles left
  R.scenario({
    id: 'thunderRain', cat: 'disaster', major: true, maxDur: 160, cooldown: 1800, watch: 1, dormant: 0,
    weight: (c) => (c.rainy || c.precipI > 0.5 ? 1.2 : 0) * (c.night > 0.7 ? 0 : 1),
    *run(H, c) {
      const n = 2 + Math.floor(Math.random() * 2);
      const actors = H.actors(n, { fuzz: 15, min: 1 });
      if (!actors) return;
      H.weather({ wind: 0.5, clouds: 0.9, precip: 'rain', intensity: 0.6, thunder: true });
      yield H.wait(1.6);
      H.world.triggerLightning?.('mid');
      yield H.wait(0.6);
      for (const ch of actors) { H.pose(ch, 'shrug'); yield H.wait(0.3); }
      yield H.wait(0.5);
      for (const ch of actors) H.pose(ch, 'run');
      const dests = [];
      for (let i = 0; i < actors.length; i++) {
        const h = H.randomHouse();
        if (h) dests.push(h.door);
        else dests.push(H.geo.plazaPt);
      }
      yield H.walkAll(actors.map((ch, i) => [ch, dests[i], { run: true }]));
      yield H.wait(0.5);
      for (const ch of actors) H.pose(ch, 'idle');
      const nPuddles = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < nPuddles; i++) {
        const p = H.streetPt({ z0: -20, z1: 10 });
        H.ledger.add('puddle', { x: p.x, z: p.z, sev: 0.8 });
        yield H.wait(0.8);
      }
      yield H.wait(6 + Math.random() * 8);
    },
  });

  // ---- LIGHTNING STRIKE: a bolt hits a tree/pole, branch falls, everyone flinches and reacts
  R.scenario({
    id: 'lightningStrike', cat: 'disaster', major: true, maxDur: 140, cooldown: 1600, watch: 1.4, dormant: 0.05,
    weight: (c) => (c.stormy ? 1.5 : 0) * (c.night > 0.5 ? 1.2 : 0.8),
    *run(H, c) {
      const n = 2 + Math.floor(Math.random() * 2);
      const actors = H.actors(n, { fuzz: 20, min: 1 });
      if (!actors) return;
      H.weather({ wind: 0.6, clouds: 0.85, thunder: true, precip: 'rain', intensity: 0.55 });
      yield H.wait(2.5);
      const p = H.streetPt({ z0: -25, z1: 8 });
      for (const ch of actors) {
        H.notice(H.dist(ch.root.position, p) < 15 ? ch.root.position : p);
      }
      yield H.wait(1.2);
      // Real world-space branching lightning bolt descending to the struck point + plate flash + delayed thunder
      H.world.triggerLightning?.('near', { target: { x: p.x, z: p.z } });
      H.puff(p.x, 1.4, p.z, { color: '#cfe0ff', size: 0.9, grow: 2.2, life: 0.55, opacity: 0.72 });
      for (const ch of actors) {
        if (H.dist(ch.root.position, p) < 12) H.react(ch, 'flinch');
      }
      yield H.wait(0.35);
      H.kick(p.x, p.z, 6);
      H.ledger.add('branch', { x: p.x, z: p.z, sev: 1.2 });
      yield H.wait(2 + Math.random() * 3);
      for (const ch of actors) {
        if (H.dist(ch.root.position, p) < 12) H.react(ch, 'notice');
      }
      yield H.wait(8 + Math.random() * 10);
    },
  });

  // ---- FLOOD: pond overflows (heavy water visual), planks placed, buckets deployed
  R.scenario({
    id: 'flood', cat: 'disaster', major: true, maxDur: 180, cooldown: 2000, watch: 1.2, dormant: 0.02,
    weight: (c) => (c.rainy ? 1.2 : 0) * (c.month >= 10 || c.month <= 2 ? 0.8 : 1),
    *run(H, c) {
      const n = 3 + Math.floor(Math.random() * 2);
      const actors = H.actors(n, { near: H.geo.pond, within: 20, fuzz: 10, min: 1 });
      if (!actors) return;
      H.weather({ precip: 'rain', intensity: 0.7, clouds: 0.85, wind: 0.4 });
      yield H.wait(2);
      const pond = H.geo.pond;
      const planks = [];
      for (let i = 0; i < 2; i++) {
        const plank = H.prop(kit.plank(1.8), { at: { x: pond.x + (i - 0.5) * 1.5, z: pond.z - 0.8 } });
        planks.push(plank);
        yield H.wait(0.5);
      }
      for (let i = 0; i < actors.length; i++) {
        const ch = actors[i];
        const bucket = H.prop(kit.tool.bucket(), { at: { x: ch.x, z: ch.z } });
        H.item(ch, bucket, 'A');
        H.pose(ch, 'lift');
        yield H.walk(ch, { x: pond.x + Math.random() * 2 - 1, z: pond.z - 1 + Math.random() * 0.5 });
        yield H.wait(1);
        H.pose(ch, 'idle');
        H.item(ch, null);
        H.drop(bucket);
        yield H.wait(0.5);
      }
      H.ledger.add('puddle', { x: pond.x, z: pond.z, sev: 1.5 });
      yield H.wait(8 + Math.random() * 10);
    },
  });

  // ---- HAILSTORM: people shield heads with arms, quick run for cover, no ground damage
  R.scenario({
    id: 'hailstorm', cat: 'disaster', maxDur: 120, cooldown: 1400, watch: 1.1, dormant: 0.08,
    weight: (c) => (c.stormy && c.snowy ? 1 : 0.1) * (c.night > 0.6 ? 0.5 : 1),
    *run(H, c) {
      const n = 1 + Math.floor(Math.random() * 3);
      const actors = H.actors(n, { fuzz: 15, min: 1 });
      if (!actors) return;
      H.weather({ wind: 0.7, clouds: 0.85, precip: 'snow', intensity: 0.8, thunder: 0.2 });
      yield H.wait(1.5);
      for (const ch of actors) { H.pose(ch, 'shield'); yield H.wait(0.2); }
      yield H.wait(1);
      const dests = [];
      for (let i = 0; i < actors.length; i++) {
        const h = H.randomHouse();
        if (h) dests.push(h.door);
        else dests.push(H.geo.plazaPt);
      }
      yield H.walkAll(actors.map((ch, i) => [ch, dests[i], { run: true }]));
      for (const ch of actors) H.pose(ch, 'idle');
      yield H.wait(5 + Math.random() * 7);
    },
  });

  // ---- FOG BANK: fog rolls in, visibility drops, a lantern-bearer escorts people cautiously
  R.scenario({
    id: 'fogBank', cat: 'disaster', maxDur: 240, cooldown: 1300, watch: 1.2, dormant: 0.1,
    weight: (c) => (c.fog > 0.5 ? 1.5 : 0.3) * (c.night > 0.3 ? 1.2 : 0.8),
    *run(H, c) {
      const n = 2 + Math.floor(Math.random() * 2);
      const actors = H.actors(n, { near: H.geo.plazaPt, within: 18, fuzz: 8, min: 1 });
      if (!actors) return;
      H.weather({ fog: 0.8, clouds: 0.7, wind: 0.3 });
      yield H.wait(2);
      const leader = actors[0];
      const followers = actors.slice(1);
      const lantern = H.prop(kit.lantern(), { at: { x: leader.x, y: 0.3, z: leader.z } });
      H.item(leader, lantern, 'A');
      H.pose(leader, 'carry');
      if (followers.length) {
        yield H.walkAll(followers.map((ch, k) => [ch, { x: leader.x + (k % 2 ? 1 : -1) * 1.1, z: leader.z + 0.6 }]), { tol: 0.6 });
      }
      yield H.wait(1.5);
      // Escort together through the fog: plaza first, then to a nearby doorway
      yield H.walkAll(actors.map((ch, i) => [ch, { x: H.geo.plazaPt.x + (i ? (i % 2 ? 1 : -1) * 1.0 : 0), z: H.geo.plazaPt.z + (i ? 0.8 : 0) }]), { tol: 1, speed: 0.75 });
      const houseEnd = H.randomHouse({ within: { pt: H.geo.plazaPt, r: 22 } }) || H.nearestHouse(H.geo.plazaPt);
      if (houseEnd) {
        yield H.walkAll(actors.map((ch, i) => [ch, { x: houseEnd.door.x + (i ? (i % 2 ? 0.9 : -0.9) : 0), z: houseEnd.door.z + (i ? 0.7 : 0) }]), { tol: 1, speed: 0.75 });
      }
      yield H.wait(1);
      for (const ch of actors) H.pose(ch, 'idle');
      H.item(leader, null);
      H.drop(lantern);
      yield H.wait(5 + Math.random() * 7);
    },
  });

  // ---- COLD SNAP: everyone huddles at the fire, shivers, breath puffs visible
  R.scenario({
    id: 'coldSnap', cat: 'disaster', maxDur: 140, cooldown: 1500, watch: 0.9, dormant: 0.06,
    weight: (c) => (!c.snowy && c.precipI < 0.3 ? 1 : 0.2) * (c.night > 0.5 ? 1.2 : 1),
    *run(H, c) {
      const n = 3 + Math.floor(Math.random() * 2);
      const actors = H.actors(n, { near: H.geo.fire, within: 8, fuzz: 5, min: 2 });
      if (!actors) return;
      H.weather({ wind: 0, fog: 0.1 });
      yield H.wait(1);
      const pts = actors.map((_, i) => { const a = (i / actors.length) * Math.PI * 2; return { x: H.geo.fire.x + Math.cos(a) * 2, z: H.geo.fire.z + Math.sin(a) * 2 }; });
      yield H.walkAll(actors.map((ch, i) => [ch, pts[i]]));
      for (const ch of actors) {
        H.face(ch, H.geo.fire);
        H.pose(ch, 'shiver');
      }
      for (let k = 0; k < 6; k++) {
        for (let i = 0; i < 2; i++) {
          const idx = Math.floor(Math.random() * actors.length);
          H.puff(actors[idx].x, 1.3, actors[idx].z, { color: '#e8f0ff', size: 0.2, grow: 1.5, life: 0.8, vy: 0.5, opacity: 0.6 });
        }
        yield H.wait(1.5 + Math.random() * 1);
      }
      for (const ch of actors) H.pose(ch, 'idle');
      yield H.wait(2);
    },
  });

  // ---- THAW: drip and slush, puddles form
  R.scenario({
    id: 'thaw', cat: 'disaster', maxDur: 130, cooldown: 1600, watch: 0.8, dormant: 0.1,
    weight: (c) => (!c.snowy && c.month > 2 && c.month < 11 ? 1.2 : 0.1),
    *run(H, c) {
      H.weather({ precip: 'rain', intensity: 0.4, clouds: 0.6, wind: 0.1 });
      yield H.wait(3);
      const nPuddles = 3 + Math.floor(Math.random() * 2);
      for (let i = 0; i < nPuddles; i++) {
        const p = H.streetPt({ z0: -22, z1: 10 });
        H.ledger.add('puddle', { x: p.x, z: p.z, sev: 0.9 });
        for (let j = 0; j < 3; j++) {
          H.puff(p.x + Math.random() * 1 - 0.5, 0.5, p.z + Math.random() * 1 - 0.5, { color: '#d0dce8', size: 0.15, grow: 1.2, life: 1, vy: 0.3, opacity: 0.5 });
          yield H.wait(0.3);
        }
        yield H.wait(1);
      }
      yield H.wait(5 + Math.random() * 7);
    },
  });

  // ---- FENCE COLLAPSE: snow load takes a fence panel down
  R.scenario({
    id: 'fenceCollapse', cat: 'disaster', maxDur: 120, cooldown: 1400, watch: 1, dormant: 0.08,
    weight: (c) => (c.snowy ? 1.2 : 0.2),
    *run(H, c) {
      H.weather({ wind: 0.5, clouds: 0.6, precip: 'snow', intensity: 0.3 });
      const fences = [H.geo.houses[0], H.geo.houses[2], H.geo.houses[4]].filter(h => h);
      if (fences.length === 0) return;
      const fence = H.pick(fences);
      const panelPt = { x: fence.p.x + 2 + Math.random() * 1, z: fence.p.z };
      yield H.wait(2);
      H.world.noise(0.6);
      H.kick(panelPt.x, panelPt.z, 4);
      H.ledger.add('fencePanelDown', { x: panelPt.x, z: panelPt.z, yaw: fence.yaw || 0, sev: 1 });
      yield H.wait(1);
      const n = 1 + Math.floor(Math.random() * 2);
      const actors = H.actors(n, { near: panelPt, within: 15, fuzz: 8, min: 0 });
      if (actors && actors.length > 0) {
        for (const ch of actors) {
          H.face(ch, panelPt);
          H.react(ch, 'notice');
        }
        yield H.wait(2 + Math.random() * 2);
      }
      yield H.wait(5 + Math.random() * 6);
    },
  });

  // ---- ROOF SLIDE: a snow slab slides off a roof; someone dives/dodges, others flinch
  R.scenario({
    id: 'roofSlide', cat: 'disaster', maxDur: 110, cooldown: 1300, watch: 1.2, dormant: 0.1,
    weight: (c) => (c.snowy ? 1.1 : 0.1),
    *run(H, c) {
      const n = 1 + Math.floor(Math.random() * 2);
      const actors = H.actors(n, { near: H.geo.houses[Math.floor(Math.random() * 5)].p, within: 12, fuzz: 8, min: 0 });
      const target = H.pick(H.geo.houses);
      const roofPt = { x: target.p.x + 1, z: target.p.z, y: 2.5 };
      yield H.wait(1);
      if (actors && actors.length > 0) {
        for (const ch of actors) {
          H.notice(roofPt);
          if (H.dist(ch.root.position, roofPt) < 8) H.react(ch, 'flinch');
        }
      }
      yield H.wait(0.8);
      H.world.noise(0.5);
      H.puff(roofPt.x, roofPt.y - 1.5, roofPt.z, { color: '#f4f8fc', size: 0.8, grow: 2, life: 1.2, opacity: 0.6 });
      if (actors && actors.length > 0 && Math.random() < 0.6) {
        const diver = actors[0];
        H.pose(diver, 'dodgeL');
        yield H.walk(diver, { x: diver.x - 1.5, z: diver.z });
        H.pose(diver, 'idle');
      }
      yield H.wait(2 + Math.random() * 3);
      const drift = H.ledger.add('drift', { x: roofPt.x, z: roofPt.z, sev: 0.8 });
      yield H.wait(5 + Math.random() * 6);
    },
  });

  // ---- STORM WRECK: a major disaster wrecks existing upgrades back to rubble
  R.scenario({
    id: 'stormWreck', cat: 'disaster', major: true, maxDur: 170, cooldown: 2400, watch: 1.4, dormant: 0.02,
    weight: (c) => (c.stormy && c.damage > 2 ? 1.5 : 0.1),
    *run(H, c) {
      const n = 1 + Math.floor(Math.random() * 2);
      const actors = H.actors(n, { fuzz: 20, min: 0 });
      H.weather({ wind: 1, clouds: 0.9, precip: 'snow', intensity: 0.6, thunder: 0.3 });
      yield H.wait(3);
      const upgrades = H.ledger.upgrades.filter((u) => u.state === 'built');
      const toWreck = upgrades.slice(0, Math.min(2 + Math.floor(Math.random() * 2), upgrades.length));
      for (const u of toWreck) {
        const pt = { x: u.x, z: u.z };
        H.world.noise(0.6);
        H.kick(pt.x, pt.z, 5);
        H.puff(pt.x, 1, pt.z, { color: '#8a6440', size: 0.6, grow: 1.8, life: 1, opacity: 0.5 });
        H.ledger.wreck(u);
        if (actors.length > 0) {
          for (const ch of actors) {
            if (H.dist(ch.root.position, pt) < 15) {
              H.face(ch, pt);
              H.react(ch, 'flinch');
            }
          }
        }
        yield H.wait(1.5 + Math.random() * 2);
      }
      yield H.wait(8 + Math.random() * 10);
    },
  });

  // ---- ARMY MARCH: a column of 5-7 villagers (reused, marching in file with flag) leaves debris
  R.scenario({
    id: 'armyMarch', cat: 'disaster', major: true, maxDur: 200, cooldown: 2600, watch: 1.5, dormant: 0.02,
    weight: (c) => (c.watched ? 1.8 : 0.3) * (c.month !== 12 ? 1 : 0.5),
    *run(H, c) {
      const marchers = H.actors(5 + Math.floor(Math.random() * 3), { fuzz: 30, min: 3 });
      if (!marchers) return;
      const audience = H.actors(2 + Math.floor(Math.random() * 2), { exclude: marchers, fuzz: 15, min: 0 });
      const entry = { x: H.geo.plazaPt.x - 25, z: H.geo.plazaPt.z };
      const mid1 = { x: H.geo.plazaPt.x, z: H.geo.plazaPt.z };
      const mid2 = { x: H.geo.plazaPt.x + 15, z: H.geo.plazaPt.z };
      const exit = { x: H.geo.plazaPt.x + 25, z: H.geo.plazaPt.z };
      yield H.walkAll(marchers.map((ch, i) => [ch, entry, { tol: 0.8 }]));
      const flag = H.prop(kit.flag('#c8553d', 1.4), { at: entry, yaw: 0 });
      H.item(marchers[0], flag, 'A');
      H.pose(marchers[0], 'carry');
      for (let i = 1; i < marchers.length; i++) H.pose(marchers[i], 'march');
      if (audience && audience.length > 0) {
        for (const ch of audience) {
          const house = H.nearestHouse(ch.root.position);
          if (house) yield H.walk(ch, house.door, { tol: 1 });
          H.face(ch, entry);
          H.pose(ch, 'watch');
        }
      }
      yield H.wait(2);
      const pts = [mid1, mid2, exit];
      for (const dest of pts) {
        yield H.walkAll(marchers.map((ch) => [ch, dest, { tol: 0.8 }]));
        yield H.wait(0.5);
      }
      for (let i = 0; i < 3; i++) {
        const p = H.streetPt({ z0: -15, z1: 15 });
        if (Math.random() < 0.5) {
          H.ledger.add('scatteredCrates', { x: p.x, z: p.z, sev: 0.9 });
        } else {
          H.ledger.add('trampledSnow', { x: p.x, z: p.z, sev: 0.8 });
        }
      }
      for (const ch of marchers) H.pose(ch, 'idle');
      H.item(marchers[0], null);
      H.drop(flag);
      yield H.wait(2);
    },
  });
}
