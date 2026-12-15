// DISASTERS & THE DAMAGE THEY LEAVE. REFERENCE MODULE: the damage kinds below are the contract for anything that can be left lying about;
// 'recover' (src/happenings.js) walks crews to ledger items and clears them, so every kind needs a build() and a repair spec.
// Only weather is natural here. Every manufactured prop (shovel, plank, bucket, lantern, firewood, flag) enters through a real
// house door (H.fetchFromDoor), a real supply stand/shed (H.fetchFromStand) or the off-screen gate (H.offscreenPt), and every one of
// them is either carried back to that origin (H.returnToOrigin) or, for the regimental flag, carried all the way past the frame before
// being lowered (H.drop(..., { returned: true })).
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

  // ---- WINDSTORM (reference, existing): pure weather, natural branches fall into the ledger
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

  // ---- SNOWFALL DIG OUT: drifts block two house doors; both villagers fetch real snow shovels (one out of a house door, one off the
  //      supply stand) IN PARALLEL, dig with true two-hand shovel strokes, fix the drifts, and carry the shovels back in parallel.
  R.scenario({
    id: 'snowfallDigOut', cat: 'disaster', major: true, maxDur: 240, cooldown: 2200, watch: 1.2, dormant: 0.03,
    weight: (c) => (c.snowy ? 1 : 0) * (c.night > 0.6 ? 0 : 1),
    *run(H, c) {
      const houses = [H.geo.houses[0], H.geo.houses[2]].filter((h) => h);
      if (!houses.length) return;
      const actors = H.actors(Math.min(houses.length, 2), { fuzz: 8, min: 1 });
      if (!actors) return;
      const stand = H.supplyStand(houses[0].door);
      const drifts = [];
      for (let i = 0; i < Math.min(actors.length, houses.length); i++) {
        drifts.push(H.ledger.add('drift', { x: houses[i].door.x + Math.random() * 0.3 - 0.15, z: houses[i].door.z - 1.2, sev: 1.2 }));
      }
      yield H.wait(1.6);

      // 1. Fetch the real Blender snow shovels: digger 0 pulls one through the nearest house door, digger 1 lifts one off the
      //    supply stand — both fetched at the same time so neither shovel ever pops into being in the middle of the street.
      const fetched = yield actors.map((ch, i) => (i === 0
        ? H.fetchFromDoor(ch, () => kit.tool.shovel(), { house: H.nearestHouse(ch.root.position) || houses[0], hand: 'A' })
        : H.fetchFromStand(ch, () => kit.tool.shovel(), { stand, hand: 'A' })));

      // 2. Walk the blocked doorways together, then dig out both drifts at once with real two-hand shaft work.
      const digPts = drifts.map((d) => geo.snap({ x: d.x, z: d.z + 0.5 }, 2.5) || { x: d.x, z: d.z + 0.55 });
      yield actors.map((ch, i) => H.walk(ch, digPts[i], { tol: 0.55, travelPose: 'carry' }));
      for (let i = 0; i < actors.length; i++) {
        const d = drifts[i];
        H.face(actors[i], d);
        H.pose(actors[i], 'sweep');
        H.work(actors[i], { x: d.x, y: 0.3, z: d.z }, {
          kind: 'shovel', rate: 4.0,
          onScoop: (at) => H.kick(at.x, at.z, 2),
        });
      }
      yield H.wait(9 + Math.random() * 4);
      for (const ch of actors) { H.stopWork(ch); H.pose(ch, 'idle'); }
      for (const d of drifts) { H.kick(d.x, d.z, 3); H.ledger.fix(d); }
      yield H.wait(0.9);

      // 3. Every shovel goes back where it came from — door occlusion and supply stand — in parallel.
      yield fetched.map((g, i) => H.returnToOrigin(actors[i], g));
      yield H.wait(0.8);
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

  // ---- FLOOD: pond overflows; the crew fetches real planks & buckets off the nearest supply stand IN PARALLEL, lays a walkway
  //      along the pond bank, bails the water out, then carries planks and buckets back to the stand. Standing water stays behind.
  R.scenario({
    id: 'flood', cat: 'disaster', major: true, maxDur: 225, cooldown: 2000, watch: 1.2, dormant: 0.02,
    weight: (c) => (c.rainy ? 1.2 : 0) * (c.month >= 10 || c.month <= 2 ? 0.8 : 1),
    *run(H, c) {
      const n = 3 + Math.floor(Math.random() * 2);
      const actors = H.actors(n, { near: H.geo.pond, within: 20, fuzz: 10, min: 2 });
      if (!actors) return;
      H.weather({ precip: 'rain', intensity: 0.7, clouds: 0.85, wind: 0.4 });
      yield H.wait(1.6);
      const pond = H.geo.pond;
      const stand = H.supplyStand(pond);
      const plankCrew = actors.slice(0, Math.min(2, actors.length - 1));
      const bailCrew = actors.slice(plankCrew.length);

      // 1. Planks (both hands) and buckets come off the nearest supply stand at the same time — nothing appears mid-street.
      const fetched = yield [
        ...plankCrew.map((ch) => H.fetchFromStand(ch, () => kit.tool.plankCarry(1.6), { stand, hand: 'both' })),
        ...bailCrew.map((ch) => H.fetchFromStand(ch, () => kit.tool.bucket(), { stand, hand: 'A' })),
      ];
      const plankCarries = fetched.slice(0, plankCrew.length);
      const bucketCarries = fetched.slice(plankCrew.length);

      // 2. Lay the temporary walkway planks cleanly along the flooded pond bank.
      const bankPts = plankCarries.map((_, i) => geo.snap({ x: pond.x + (i - (plankCarries.length - 1) / 2) * 1.7, z: pond.z - 0.9 }, 2.5)
        || { x: pond.x + (i - (plankCarries.length - 1) / 2) * 1.7, z: pond.z - 0.9 });
      const stagedPlanks = yield plankCrew.map((ch, i) => H.stageProp(ch, plankCarries[i], bankPts[i], { stagedMesh: kit.plank(1.7) }));

      // 3. Bail the overflow out of the pond edge while the plank crew beds the walkway down.
      const bailPts = bailCrew.map((_, i) => geo.snap({ x: pond.x + (i - (bailCrew.length - 1) / 2) * 1.3, z: pond.z - 1.4 }, 3)
        || { x: pond.x + (i - (bailCrew.length - 1) / 2) * 1.3, z: pond.z - 1.4 });
      if (bailCrew.length) yield bailCrew.map((ch, i) => H.walk(ch, bailPts[i], { tol: 0.5, travelPose: 'carry' }));
      for (let i = 0; i < plankCrew.length; i++) {
        const s = stagedPlanks[i]; if (!s) continue;
        H.face(plankCrew[i], s);
        H.pose(plankCrew[i], 'crouch');
        H.work(plankCrew[i], { x: s.position.x, y: 0.18, z: s.position.z }, { rate: 3.0, amp: 0.14, lean: 0.42 });
      }
      for (const ch of bailCrew) {
        H.face(ch, pond);
        H.pose(ch, 'crouch');
        H.work(ch, { x: pond.x, y: 0.12, z: pond.z }, { rate: 2.4, amp: 0.34, lean: 0.46 });
      }
      for (let k = 0; k < 4; k++) {
        for (const ch of bailCrew) {
          H.puff(ch.x + H.rnd(-0.22, 0.22), 0.26, ch.z + H.rnd(-0.22, 0.22), { color: '#5a8bb8', size: 0.12, grow: 1.35, life: 0.7, vy: 0.9, opacity: 0.6 });
        }
        yield H.wait(1.3 + Math.random() * 0.7);
      }
      for (const ch of actors) { H.stopWork(ch); H.pose(ch, 'idle'); }

      // 4. The natural standing water stays behind (recover crews clear it later).
      H.ledger.add('puddle', { x: pond.x, z: pond.z, sev: 1.5 });

      // 5. Pick the planks back up and carry planks + buckets back to the stand in parallel.
      yield ([
        ...plankCrew.map((ch, i) => (stagedPlanks[i] ? H.returnToOrigin(ch, stagedPlanks[i], { kind: 'stand', pt: stand }) : null)),
        ...bailCrew.map((ch, i) => H.returnToOrigin(ch, bucketCarries[i])),
      ]).filter(Boolean);
      yield H.wait(1.2);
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

  // ---- FOG BANK: fog rolls in; the leader pulls a real brass lantern out of a house door, escorts the neighbours through the
  //      fog to that same doorway, and carries the lantern back inside it.
  R.scenario({
    id: 'fogBank', cat: 'disaster', maxDur: 280, cooldown: 1300, watch: 1.2, dormant: 0.1,
    weight: (c) => (c.fog > 0.5 ? 1.5 : 0.3) * (c.night > 0.3 ? 1.2 : 0.8),
    *run(H, c) {
      const n = 2 + Math.floor(Math.random() * 2);
      const actors = H.actors(n, { near: H.geo.plazaPt, within: 18, fuzz: 8, min: 1 });
      if (!actors) return;
      H.weather({ fog: 0.8, clouds: 0.7, wind: 0.3 });
      yield H.wait(1.8);
      const leader = actors[0];
      const followers = actors.slice(1);
      const houseEnd = H.randomHouse({ within: { pt: H.geo.plazaPt, r: 22 } }) || H.nearestHouse(H.geo.plazaPt);

      // 1. The lantern comes out of a real house door — the very doorway the neighbours will be escorted back to.
      const lanternCarry = yield H.fetchFromDoor(leader, () => kit.tool.lantern(), { house: houseEnd, hand: 'A' });
      H.pose(leader, 'carry');
      if (followers.length) {
        yield H.walkAll(followers.map((ch, k) => [ch, { x: leader.x + (k % 2 ? 1 : -1) * 1.1, z: leader.z + 0.6 }]), { tol: 0.6 });
      }
      yield H.wait(1.2);

      // Escort together through the fog: the plaza first, then on to the doorway.
      yield H.walkAll(actors.map((ch, i) => [ch, { x: H.geo.plazaPt.x + (i ? (i % 2 ? 1 : -1) * 1.0 : 0), z: H.geo.plazaPt.z + (i ? 0.8 : 0) }]), { tol: 1, speed: 0.75 });
      if (houseEnd) {
        yield H.walkAll(actors.map((ch, i) => [ch, { x: houseEnd.door.x + (i ? (i % 2 ? 0.9 : -0.9) : 0), z: houseEnd.door.z + (i ? 0.7 : 0) }]), { tol: 1, speed: 0.75 });
      }
      yield H.wait(0.8);
      for (const ch of actors) H.pose(ch, 'idle');

      // 2. The lantern goes back inside the door it was taken from.
      if (houseEnd) yield H.returnToOrigin(leader, lanternCarry, { kind: 'door', house: houseEnd });
      else yield H.returnToOrigin(leader, lanternCarry);
      yield H.wait(1.4);
    },
  });

  // ---- COLD SNAP: one villager hauls a real firewood bundle from the supply stand and stokes the plaza fire with ember puffs
  //      while the neighbours ring up around the flames, shivering with visible breath.
  R.scenario({
    id: 'coldSnap', cat: 'disaster', maxDur: 190, cooldown: 1500, watch: 0.9, dormant: 0.06,
    weight: (c) => (!c.snowy && c.precipI < 0.3 ? 1 : 0.2) * (c.night > 0.5 ? 1.2 : 1),
    *run(H, c) {
      const n = 3 + Math.floor(Math.random() * 2);
      const actors = H.actors(n, { near: H.geo.fire, within: 8, fuzz: 5, min: 2 });
      if (!actors) return;
      H.weather({ wind: 0, fog: 0.1 });
      yield H.wait(0.8);
      const fire = H.geo.fire;
      const [stoker, ...neighbors] = actors;
      const ringPts = neighbors.map((_, i) => {
        const a = (i / Math.max(1, neighbors.length)) * Math.PI * 2 + Math.PI;
        return geo.snap({ x: fire.x + Math.cos(a) * 2, z: fire.z + Math.sin(a) * 2 }, 2) || { x: fire.x + Math.cos(a) * 2, z: fire.z + Math.sin(a) * 2 };
      });

      // 1. Firewood comes off the nearest supply stand in both hands, while the neighbours take their places at the fire.
      const [logs] = yield [
        H.fetchFromStand(stoker, () => kit.tool.firewoodBundle(), { stand: H.supplyStand(fire), hand: 'both' }),
        ...neighbors.map((ch, i) => H.walk(ch, ringPts[i])),
      ];
      const stokePt = geo.snap({ x: fire.x + 0.9, z: fire.z + 0.75 }, 2) || { x: fire.x + 0.9, z: fire.z + 0.75 };
      yield H.walk(stoker, stokePt, { tol: 0.45, travelPose: 'carry' });

      // 2. Stoke the flames: embers flare, the neighbours shiver.
      for (const ch of neighbors) { H.face(ch, fire); H.pose(ch, 'shiver'); }
      H.face(stoker, fire);
      H.pose(stoker, 'crouch');
      H.work(stoker, { x: fire.x, y: 0.32, z: fire.z }, { rate: 2.8, amp: 0.24, lean: 0.5 });
      for (let k = 0; k < 4; k++) {
        H.puff(fire.x + H.rnd(-0.35, 0.35), 0.5 + Math.random() * 0.4, fire.z + H.rnd(-0.35, 0.35),
          { color: k % 2 ? '#f0a24a' : '#f6c96a', size: 0.14, grow: 1.6, life: 0.9, vy: 1.2, opacity: 0.7 });
        yield H.wait(0.6 + Math.random() * 0.4);
      }
      H.stopWork(stoker);
      H.pose(stoker, 'idle');

      // 3. The bundle is fed into the fire (burned up in the flames, physically accounted for).
      yield H.stokeFire(stoker, logs);

      // 4. Warm up: visible breath from everyone gathered round.
      for (let k = 0; k < 6; k++) {
        for (const ch of actors) {
          H.puff(ch.x + H.rnd(-0.1, 0.1), 1.3, ch.z + H.rnd(-0.1, 0.1), { color: '#e8f0ff', size: 0.2, grow: 1.5, life: 0.8, vy: 0.5, opacity: 0.6 });
        }
        yield H.wait(1.4 + Math.random() * 0.9);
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

  // ---- ARMY MARCH: a column of villagers comes in from beyond the frame at x = -26, marches through the plaza and leaves paused
  //      debris behind, and only lowers the regimental flag once the column has cleared the far side of the frame at x = 26.
  R.scenario({
    id: 'armyMarch', cat: 'disaster', major: true, maxDur: 230, cooldown: 2600, watch: 1.5, dormant: 0.02,
    weight: (c) => (c.watched ? 1.8 : 0.3) * (c.month !== 12 ? 1 : 0.5),
    *run(H, c) {
      const marchers = H.actors(5 + Math.floor(Math.random() * 3), { fuzz: 30, min: 3 });
      if (!marchers) return;
      const audience = H.actors(2 + Math.floor(Math.random() * 2), { exclude: marchers, fuzz: 15, min: 0 });
      const entry = { x: -26, z: H.geo.plazaPt.z };
      const mid1 = { x: H.geo.plazaPt.x, z: H.geo.plazaPt.z };
      const mid2 = { x: H.geo.plazaPt.x + 15, z: H.geo.plazaPt.z };
      const exit = { x: 26, z: H.geo.plazaPt.z };
      // Keep the column two abreast rather than stacking seven actors on one waypoint.
      const rank = (dest, i) => ({
        x: dest.x + (dest === entry || dest === exit ? 0 : -1.35 * Math.floor(i / 2)),
        z: dest.z + (dest === entry || dest === exit ? (i - (marchers.length - 1) / 2) * 1.15 : (i % 2 ? 0.72 : -0.72)),
      });
      yield H.walkAll(marchers.map((ch, i) => [ch, rank(entry, i), { tol: .28, speed: 1.15 }]));

      // The flag only comes into being once marcher 0 is beyond the frame at the entry gate.
      yield H.until(() => marchers[0].x <= -24, 10);
      const flag = H.prop(kit.flag('#c8553d', 1.4), { at: entry, origin: 'offscreen' });
      H.item(marchers[0], flag, 'A', { instant: true, origin: 'offscreen' });
      // The rear marshal brings a real route lantern from beyond the same frame edge.
      const marshal = marchers[marchers.length - 1];
      if (marshal.x > -24) throw new Error('march marshal never reached off-screen supply');
      const lantern = H.item(marshal, kit.tool.lantern(), 'A', { instant: true, origin: 'offscreen' });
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
        yield H.walkAll(marchers.map((ch, i) => [ch, rank(dest, i), { tol: .28, speed: 1.15, travelPose: ch.item ? 'carry' : 'march' }]));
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

      // The flag is only lowered once the column has cleared the far frame (x >= 24) — never mid-street.
      yield H.until(() => marchers[0].x >= 24, 12);
      for (const ch of marchers) H.pose(ch, 'idle');
      yield H.until(() => marshal.x >= 24, 12);
      if (marshal.x < 24) throw new Error('march lantern did not exit frame');
      H.item(marshal, null); H.drop(lantern);
      H.item(marchers[0], null);
      H.drop(flag, { returned: true });
      yield H.wait(2);
    },
  });
}
