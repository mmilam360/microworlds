// The village: a small world with STATE that people both consume and produce, so what they do has a reason and a result.
//
//   fire     burns fuel (and can be blown out); somebody fetches a log from the woodpile and tends it
//   woodpile shrinks when logs are carried to the fire; grows when someone brings wood back from the forest (and a little each day)
//   depot    parcels arrive with travellers coming home from town; someone carries each one to the cabin door, the tree, or hands it to a neighbour
//   cabin    its door really opens for whoever walks in and out; the windows glow while somebody is inside
//   snow     a snowball is rolled across the snow (growing, leaving a bare trail) to become the base of a snowman; finished snow folk stay
//   trails   every step presses the snow; busy routes stay worn, snowfall slowly heals them (the village is shaped by being used)
//
// Everything persistent (logs, snow folk, saplings) lives in Director.state.village, so the place is a little further along every day.
import { patAt } from './handwork.js';
import * as THREE from 'three';
import { rbox, ball, cyl, rnd, pick, clamp } from './shapes.js';
import { makePresent, makeSnowman } from './props.js';
import { faceYaw } from './brain.js';
import { gateRoute } from './npc.js';

const PARCEL_COLORS = [['#d9453f', '#fff6df'], ['#2f6f8f', '#ffe08a'], ['#4fb3a9', '#fff6df'], ['#f2c14e', '#d9453f'], ['#9b6be0', '#fff6df'], ['#7bc4a4', '#fff6df']];

export function makeVillage(o) {
  const { world, group, fire, snowman, snowObstacle, spots, obstacles, addGift, cabin, treeAt, woodpile, depot, slots, fireAt, tend, onIce } = o;
  const worldBounds = () => world.theme?.bounds || o.bounds || { minX: -19, maxX: 19, minZ: -11.5, maxZ: 7.5 };   // the theme is not registered yet while the village is being built
  const dir = world.director, vg = dir.state.village;
  const st = { fuel: 0.85, parcels: 2, delivered: 0, stoked: 0, occupants: 0, site: 0, folkReadyAt: 0 };
  const updaters = [];

  // ---------------------------------------------------------------- woodpile (its size is the village's firewood)
  const logs = [];
  const wp = new THREE.Group(); wp.position.set(woodpile.x, 0, woodpile.z); group.add(wp);
  { const layers = [5, 4, 3, 2]; let i = 0;
    layers.forEach((n, row) => { for (let k = 0; k < n; k++, i++) {
      const lg = cyl(0.2, 0.2, 1.7, (i % 2 ? '#8a5a36' : '#a2703f'), 12); lg.rotation.z = Math.PI / 2;
      lg.position.set(0, 0.2 + row * 0.34, (k - (n - 1) / 2) * 0.4); wp.add(lg);
      const end = cyl(0.17, 0.17, 0.02, '#e0bd8a', 12); end.rotation.z = Math.PI / 2; end.position.set(0.86, lg.position.y, lg.position.z); end.castShadow = false; wp.add(end);
      lg.userData.end = end; logs.push(lg);
    } });
    const roof = rbox(2.0, 0.08, 2.1, '#7a5a3a', { r: 0.03 }); roof.position.set(0, 1.55, 0); roof.visible = false; wp.add(roof);
    for (const sz of [-1, 1]) { const post = rbox(0.12, 1.5, 0.12, '#6b4a30', { r: 0.03 }); post.position.set(-0.9, 0.75, sz * 1.02); wp.add(post); const post2 = post.clone(); post2.position.x = 0.9; wp.add(post2); }
  }
  obstacles.push({ type: 'circle', x: woodpile.x, z: woodpile.z, r: 1.15 });
  const refreshLogs = () => { logs.forEach((l, i) => { l.visible = i < vg.logs; l.userData.end.visible = i < vg.logs; }); };

  // ---------------------------------------------------------------- parcel depot (a crate by the path; parcels stack on top)
  const dp = new THREE.Group(); dp.position.set(depot.x, 0, depot.z); group.add(dp);
  const crate = rbox(1.6, 0.9, 1.2, '#b88a5a', { r: 0.06 }); crate.position.y = 0.45; dp.add(crate);
  const strap = rbox(1.62, 0.1, 1.22, '#8a6238', { r: 0.02 }); strap.position.y = 0.5; dp.add(strap);
  const sign = rbox(0.9, 0.38, 0.06, '#f6ead6', { r: 0.03 }); sign.position.set(0, 1.35, 0.52); dp.add(sign);
  const signPost = rbox(0.1, 0.8, 0.1, '#6b4a30', { r: 0.02 }); signPost.position.set(0, 0.95, 0.5); dp.add(signPost);
  const stack = [];
  for (let i = 0; i < 4; i++) { const [c1, c2] = PARCEL_COLORS[i % PARCEL_COLORS.length]; const p = makePresent(c1, c2, 0.85); p.position.set(((i % 2) - 0.5) * 0.62, 0.9 + Math.floor(i / 2) * 0.55, (Math.floor(i / 2) - 0.5) * 0.2); p.rotation.y = rnd(-0.5, 0.5); dp.add(p); stack.push(p); }
  obstacles.push({ type: 'circle', x: depot.x, z: depot.z, r: 1.0 });
  const refreshDepot = () => { st.parcels = clamp(st.parcels, 0, 4); stack.forEach((p, i) => { p.visible = i < st.parcels; }); };

  const restock = {
    id: 'restock', errand: true, noAbort: true, pose: 'crouch', travelPose: 'carry', dur: [1.2, 1.6], outdoor: true, micro: false,
    weight: () => 0,                                                                  // only ever queued after chopping
    waypoints: (c, w, ch) => [{ x: woodpile.approach.x, z: woodpile.approach.z, tol: 0.5 }],
    onReach(i, ch, w, br) {
      if (i === 0) { ch.pose = 'crouch'; const g = br.st?.load; if (g) { const kid = g; void kid; } }
    },
    enter(ch, w, br) {
      ch.holdItem(null); vg.logs = Math.min(14, vg.logs + 1); dir.dirty = true; refreshLogs();
      world.fx.puff(woodpile.x, 0.6, woodpile.z, { color: '#f4f8fc', size: 0.18, grow: 1.2, life: 0.9, vy: 0.5, opacity: 0.7 });
      br.timer = Math.min(br.timer ?? 9, 1.2);
    },
    exit() {},
  };

  const logBundle = () => { const g = new THREE.Group(); for (let i = 0; i < 3; i++) { const l = cyl(0.045, 0.045, 0.34, i % 2 ? '#8a5a36' : '#a2703f', 8); l.rotation.z = Math.PI / 2; l.position.set(0, i * 0.075 - 0.03, 0); g.add(l); } g.position.set(0, -0.04, 0.2); g.rotation.y = 0.2; return g; };
  const parcelBox = () => { const [c1, c2] = pick(PARCEL_COLORS); const g = makePresent(c1, c2, 0.8); g.position.set(0, -0.05, 0.2); return g; };

  const puff = (x, y, z, n = 4) => { for (let i = 0; i < n; i++) world.fx.puff(x + rnd(-0.3, 0.3), y, z + rnd(-0.3, 0.3), { color: '#ffffff', size: 0.18, grow: 1.2, life: 1.0, vy: 0.5, opacity: 0.8, gravity: -0.2 }); };

  // ---------------------------------------------------------------- footprints: the snow remembers where people walk
  const FP = { x0: -15.5, x1: 15.5, z0: -10, z1: 6.6, W: 620, H: 330 };
  const fpCanvas = document.createElement('canvas'); fpCanvas.width = FP.W; fpCanvas.height = FP.H;
  const fpCtx = fpCanvas.getContext('2d');
  const fpTex = new THREE.CanvasTexture(fpCanvas); fpTex.colorSpace = THREE.SRGBColorSpace; fpTex.minFilter = THREE.LinearFilter; fpTex.generateMipmaps = false;
  const fpMesh = new THREE.Mesh(new THREE.PlaneGeometry(FP.x1 - FP.x0, FP.z1 - FP.z0), new THREE.MeshBasicMaterial({ map: fpTex, transparent: true, depthWrite: false, toneMapped: true }));
  fpMesh.rotation.x = -Math.PI / 2; fpMesh.position.set((FP.x0 + FP.x1) / 2, 0.045, (FP.z0 + FP.z1) / 2); fpMesh.renderOrder = 2; group.add(fpMesh);
  const spriteFor = (rgb) => { const c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d'); const gr = g.createRadialGradient(24, 24, 1, 24, 24, 22); gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.55, `rgba(${rgb},0.6)`); gr.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = gr; g.fillRect(0, 0, 48, 48); return c; };
  const footSprite = spriteFor('96,116,160');
  // a rolled snowball scrapes the snow down to bare ground: a flat-topped, soft-edged strip in a muddy green-grey (not a footprint blur)
  const trailSprite = (() => { const c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d'); const gr = g.createRadialGradient(24, 24, 2, 24, 24, 23); gr.addColorStop(0, 'rgba(104,132,92,1)'); gr.addColorStop(0.62, 'rgba(112,138,98,0.95)'); gr.addColorStop(1, 'rgba(120,144,106,0)'); g.fillStyle = gr; g.fillRect(0, 0, 48, 48); return c; })();
  // every mark remembers when it was made; the canvas is redrawn from the live marks, so a mark can last exactly as long as it should
  // (footprints: a few minutes, a rolled ball's bare trail: much longer) and snowfall ages them faster
  const marks = []; let fpDirty = 0, fpFade = 0, ageClock = 0, redrawT = 0;
  const LIFE = { foot: 220, trail: 900 };
  const stamp = (x, z, r, a, sprite = footSprite) => {
    if (onIce?.(x, z)) return;
    marks.push({ x, z, r, a, sprite, born: ageClock, life: sprite === trailSprite ? LIFE.trail : LIFE.foot });
    if (marks.length > 2600) marks.shift();
    drawMark(marks[marks.length - 1]); fpDirty = 1;
  };
  const drawMark = (m) => {
    const px = ((m.x - FP.x0) / (FP.x1 - FP.x0)) * FP.W, py = ((m.z - FP.z0) / (FP.z1 - FP.z0)) * FP.H, pr = (m.r / (FP.x1 - FP.x0)) * FP.W;
    fpCtx.globalAlpha = m.a * Math.max(0, 1 - (ageClock - m.born) / m.life); fpCtx.drawImage(m.sprite, px - pr, py - pr, pr * 2, pr * 2); fpCtx.globalAlpha = 1;
  };
  const redrawMarks = () => {
    fpCtx.clearRect(0, 0, FP.W, FP.H);
    let w = 0; for (const m of marks) if (ageClock - m.born < m.life) { marks[w++] = m; drawMark(m); } marks.length = w;
    fpDirty = 1;
  };

  /** A skate line on the ice: a thin pale streak on the same ground canvas; snowfall ages it away like every other mark. */
  const trail = (x0, z0, x1, z1) => {
    fpCtx.strokeStyle = 'rgba(240,250,255,0.55)'; fpCtx.lineWidth = 2.2; fpCtx.lineCap = 'round'; fpCtx.globalAlpha = 1;
    fpCtx.beginPath(); fpCtx.moveTo(((x0 - FP.x0) / (FP.x1 - FP.x0)) * FP.W, ((z0 - FP.z0) / (FP.z1 - FP.z0)) * FP.H); fpCtx.lineTo(((x1 - FP.x0) / (FP.x1 - FP.x0)) * FP.W, ((z1 - FP.z0) / (FP.z1 - FP.z0)) * FP.H); fpCtx.stroke();
    fpDirty = 1;
  };
  const walked = new Map();
  const trackSteps = (dt) => {
    for (const c of world.characters) {
      if (c.hidden) { walked.delete(c); continue; }
      const p = c.root.position, last = walked.get(c);
      if (last) {
        const d = Math.hypot(p.x - last.x, p.z - last.z); last.acc += d;
        if (last.acc > 0.42 * c.baseScale) { last.acc = 0; last.side = -last.side; const h = c.root.rotation.y; stamp(p.x + Math.cos(h) * 0.2 * last.side * c.baseScale, p.z - Math.sin(h) * 0.2 * last.side * c.baseScale, 0.22 * c.baseScale, 0.26); }
        last.x = p.x; last.z = p.z;
      } else walked.set(c, { x: p.x, z: p.z, acc: 0, side: 1 });
    }
  };

  // ---------------------------------------------------------------- snow folk (finished snowmen stay; the oldest melt when the village is full)
  const folkAt = new Map();                                              // slot index -> { f, obs }
  const slotSpots = () => {                                               // three places to stand around the site: open ground, on the floor, not too close together
    const a = slots[st.site % slots.length], bd = worldBounds();
    const blocked = (x, z) => {
      if (x < bd.minX + 0.4 || x > bd.maxX - 0.4 || z < bd.minZ + 0.4 || z > bd.maxZ - 0.4) return true;
      for (const o of obstacles) {
        if (o === snowObstacle || (o.type === 'circle' && o.x === a.x && o.z === a.z)) continue;              // the snow person itself
        const d = o.type === 'circle' ? Math.hypot(x - o.x, z - o.z) - o.r : Math.hypot(x - Math.min(Math.max(x, o.x0), o.x1), z - Math.min(Math.max(z, o.z0), o.z1));
        if (d < 0.45) return true;
      }
      return onIce?.(x, z);
    };
    const out = [];
    let reachOnly = true;                                                  // stand where a hand can reach the base; only a cramped site settles for further out
    const pick3 = () => { for (const base of [158, 60, 112]) {
      let found = null;
      for (const r of reachOnly ? [1.1, 1.14, 1.2, 1.28] : [1.06, 1.18, 1.35, 1.55, 1.85]) { for (const dd of [0, 20, -20, 40, -40, 60, -60, 80, -80, 100, -100, 125, -125, 150, -150, 180]) {
        const ang = (base + dd) * Math.PI / 180, x = a.x + Math.cos(ang) * r, z = a.z + Math.sin(ang) * r;
        if (blocked(x, z) || out.some((s) => Math.hypot(s.x - x, s.z - z) < 1.0)) continue;
        found = { x, z, yaw: faceYaw({ x, z }, a) }; break; } if (found) break; }
      if (found) out.push(found);
    } };
    pick3(); if (!out.length) { reachOnly = false; pick3(); }
    return out;
  };
  const removeFolk = (k) => {
    const e = folkAt.get(k); if (!e) return;
    puff(e.obs.x, 1.0, e.obs.z, 8); group.remove(e.f.group);
    const j = obstacles.indexOf(e.obs); if (j >= 0) obstacles.splice(j, 1); folkAt.delete(k);
  };
  const placeFolk = (i) => {
    const k = i % slots.length, a = slots[k]; removeFolk(k);
    const f = makeSnowman(); f.set(1);
    f.group.position.set(a.x, 0, a.z); f.group.rotation.y = -0.45 + (((i * 0.77) % 1.2) - 0.6); f.group.scale.setScalar(1.6 * (0.9 + ((i * 37) % 17) / 85));
    group.add(f.group);
    const obs = { type: 'circle', x: a.x, z: a.z, r: 0.74 }; obstacles.push(obs); folkAt.set(k, { f, obs });
  };
  const retargetSite = () => {
    const k = st.site % slots.length, a = slots[k];
    removeFolk(k);                                                      // the next site is where the oldest snow person stood
    snowman.group.position.set(a.x, 0, a.z); snowObstacle.x = a.x; snowObstacle.z = a.z;
    spots.snowman.length = 0; spots.snowman.push(...slotSpots());
  };
  for (let i = Math.max(0, vg.folk - slots.length + 1); i < vg.folk; i++) placeFolk(i);   // the village as it was left
  st.site = vg.folk % slots.length; retargetSite();
  st.folkReadyAt = world.t + (vg.folk < 2 ? rnd(25, 80) : rnd(200, 500));   // a snow person is an occasional project, not a conveyor belt
  const commitFolk = () => {
    placeFolk(vg.folk); vg.folk++; dir.dirty = true; st.site = vg.folk % slots.length; st.folkReadyAt = world.t + rnd(540, 1080);
    snowman.set(0); retargetSite();
  };

  // ---------------------------------------------------------------- tasks
  const others = (ch) => world.characters.filter((c) => c !== ch);
  const near = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
  const looks = (ch, at) => ch.lookAtYaw(faceYaw(ch.root.position, at));

  const stokeFire = {
    id: 'stokeFire', errand: true, noAbort: true, pose: 'idle', dur: [4.0, 4.8], outdoor: true, micro: false,
    weight: () => {
      if (vg.logs <= 0) return 0;
      if (world.characters.some((c) => c.brain.task?.id === 'stokeFire')) return 0;              // one person tends the fire at a time
      if (st.fuel <= 0.1) return 9;                                                              // it went out for want of wood
      const need = 1 - st.fuel; return need > 0.45 ? need * 7 : 0;
    },
    waypoints: (c, w, ch) => {                                   // the stand nearest the woodpile that nobody is using
      const free = (spots.fireStand || []).filter((x) => !x.by && w.spotClear(x, ch));
      const sp = free[0]; if (!sp) return null; sp.by = ch;
      return [{ x: woodpile.approach.x, z: woodpile.approach.z, tol: 0.5 }, sp];
    },
    onReach(i, ch, w, br) {
      if (i !== 0) return;
      if (vg.logs <= 0) { ch.brain.endTask(); return; }
      const n = Math.min(2, vg.logs); vg.logs -= n; dir.dirty = true; refreshLogs();
      ch.pose = 'crouch'; br.st.armful = n;
      w.later(0.8, () => { if (ch.brain.task?.id !== 'stokeFire') return; ch.pose = 'carry'; const g = new THREE.Group(); for (let k = 0; k < n; k++) { const l = cyl(0.045, 0.045, 0.34, k % 2 ? '#8a5a36' : '#a2703f', 8); l.rotation.z = Math.PI / 2; l.position.y = k * 0.08 - 0.02; g.add(l); } g.position.set(0, -0.02, 0.18); ch.holdItem(g, 'both'); br.st.bundle = g; ch.speed = ch.pace() * 0.85; });
      br.st.feeds = 0;
    },
    enter(ch, w, br) {
      br.st.t = 0; br.st.phase = 0; ch.pose = 'crouch'; looks(ch, fireAt);
    },
    update(dt, ch, w, br) {
      br.st.t += dt; looks(ch, fireAt);
      const feed = () => {
        const g = br.st.bundle; if (g) { const kid = g.children.pop(); if (kid) g.remove(kid); }
        st.fuel = Math.min(1, st.fuel + 0.3); if (!fire.lit || fire.fuel < 0.1) fire.relight(0.55);
        const arm = ch.j.handA.getWorldPosition(new THREE.Vector3());
        w.launch(cyl(0.045, 0.045, 0.34, '#a2703f', 8), arm, new THREE.Vector3(fireAt.x, 0.5, fireAt.z), 0.5, { arc: 0.55, onLand: () => {
          for (let i = 0; i < 5; i++) world.fx.puff(fireAt.x + rnd(-0.35, 0.35), 0.75, fireAt.z + rnd(-0.35, 0.35), { color: '#ffb347', size: 0.09, grow: 0.6, life: 0.8, vy: 1.5, opacity: 0.9, gravity: -0.4 });
        } });
        br.st.feeds++; st.stoked++;
      };
      if (br.st.phase === 0 && br.st.t > 0.8 && br.st.armful >= 1) { br.st.phase = 1; feed(); }
      if (br.st.phase === 1 && br.st.t > 2.2 && (br.st.armful >= 2 || br.st.feeds === 0)) { br.st.phase = 2; feed(); }
      if (br.st.phase >= (br.st.armful >= 2 ? 2 : 1) && br.st.t > (br.st.armful >= 2 ? 3.4 : 2.4)) { if (br.st.bundle) ch.holdItem(null); ch.pose = 'idle'; br.timer = Math.min(br.timer ?? 9, 0.8); }
    },
    exit(ch, w, br) { if (br.st?.bundle) ch.holdItem(null); ch.pose = 'idle'; },
  };

  const gatherWood = {
    id: 'gatherWood', errand: true, offstage: true, dur: [0, 0], away: [16, 34], noAbort: true, micro: false,
    weight: (c) => (vg.logs < 3 && c.daylight > 0.3 && !c.heavy ? 5 : 0),
    waypoints: (c, w, ch) => { const r = gateRoute(w); if (r) ch.cargo = cargo.logs(); return r; },
  };

  const deliver = (carried) => ({
    id: carried ? 'deliverCarried' : 'deliverParcel', errand: true, internal: !!carried, pose: 'bow', travelPose: 'carry', dur: [2.0, 2.6],
    weight: (c) => (carried ? 0 : (st.parcels > 0 && c.daylight > 0.25 && !c.heavy && !world.characters.some((o) => o.brain.task?.id === 'deliverParcel') ? 2.8 + (st.parcels > 2 ? 1.5 : 0) : 0)),
    waypoints(c, w, ch, br) {
      const r = Math.random(); const dest = carried ? (r < 0.55 ? 'cabin' : 'tree') : (r < 0.4 ? 'cabin' : r < 0.75 ? 'tree' : 'person');
      br.st.dest = dest;
      let goal;
      if (dest === 'cabin') goal = { x: cabin.doorFront.x, z: cabin.doorFront.z, yaw: cabin.doorFront.yaw };
      else if (dest === 'tree') { const s = w.claim('tree', ch); goal = s || { x: treeAt.x - 2, z: treeAt.z + 3 }; }
      else { // a neighbour who is standing somewhere doing something
        const cand = others(ch).filter((o) => !o.hidden && o.brain.state === 'perform' && !o.brain.partner && !o.brain.task?.hide && !o.brain.task?.errand);
        if (!cand.length) { br.st.dest = 'tree'; const s = w.claim('tree', ch); goal = s || { x: treeAt.x - 2, z: treeAt.z + 3 }; }
        else { const o = pick(cand); br.st.target = o; goal = { x: o.root.position.x, z: o.root.position.z }; }
      }
      return carried ? [goal] : [{ x: depot.approach.x, z: depot.approach.z, yaw: depot.approach.yaw }, goal];
    },
    onReach(i, ch, w, br) {
      if (!carried && i === 0) {
        if (st.parcels <= 0) { br.endTask(); return; }
        st.parcels--; refreshDepot(); ch.holdItem(parcelBox(), 'A');
        if (br.st.dest === 'person' && br.st.target) {                                  // walk up to wherever the neighbour is NOW, a pace short of them
        // stand an arm's length from wherever the neighbour is NOW, on open ground, on the courier's side
        const o = br.st.target, p = ch.root.position, op = o.root.position; let best = null, bestD = Infinity;
        for (const r of [1.5, 1.9, 2.4]) for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, q = { x: op.x + Math.cos(a) * r, z: op.z + Math.sin(a) * r }; if (!world.free(q)) continue; const dd = Math.hypot(q.x - p.x, q.z - p.z); if (dd < bestD) { bestD = dd; best = q; } }
        if (best) br.wps[br.wps.length - 1] = { ...best, yaw: faceYaw(best, op) };
        }
      }
    },
    enter(ch, w, br) {
      br.st.t = 0;
      if (br.st.dest === 'person' && br.st.target) looks(ch, br.st.target.root.position);
      if (br.st.dest === 'cabin') cabin.openFor(1.8);
    },
    update(dt, ch, w, br) {
      br.st.t += dt; const dest = br.st.dest;
      if (dest === 'tree' && !br.st.done && br.st.t > 0.9) { br.st.done = true; ch.holdItem(null); addGift(); st.delivered++; puff(treeAt.x, 1.2, treeAt.z + 2.2, 5); }
      else if (dest === 'cabin' && !br.st.done && br.st.t > 0.9) {
        br.st.done = true; ch.holdItem(null); st.delivered++;
        br.enterHome(false); br.timer = rnd(5, 9);          // step inside with it, come back out a while later
      } else if (dest === 'person' && !br.st.done && br.st.t > 0.9) {
        br.st.done = true; const o = br.st.target;
        const near = o && Math.hypot(o.root.position.x - ch.x, o.root.position.z - ch.z) < 3.2;
        if (o && !o.hidden && near && ['perform', 'idle', 'micro'].includes(o.brain.state) && !o.brain.partner && !o.brain.task?.noAbort) {   // they stop what they are doing to take it
          ch.holdItem(null); o.brain.cancelMicro?.();
          o.brain.endTask(); o.lookAtYaw(faceYaw(o.root.position, ch.root.position)); o.holdItem(parcelBox(), 'A');
          world.later(1.0, () => { if (o.item && !o.hidden && o.brain.state === 'idle') { o.lookAtYaw(null); o.brain.begin(world.theme.tasks.find((t) => t.id === 'deliverCarried')); } else if (o.item) o.holdItem(null); });
        } else { ch.holdItem(null); addGift(); st.delivered++; }
      }
    },
    exit(ch) { if (!carried) ch.holdItem(null); },
  });
  const deliverParcel = deliver(false), deliverCarried = deliver(true);

  const rollSnowball = {
    id: 'rollSnowball', errand: true, pose: 'idle', dur: [1.5, 2.1], outdoor: true, micro: false,
    weight: (c) => (world.t >= st.folkReadyAt && snowman.progress < 0.05 && c.daylight > 0.4 && c.pI < 0.6 ? (c.kid ? 3.4 : 1.7) : 0),
    waypoints(c, w, ch, br) {
      const site = slots[st.site % slots.length], bd = w.theme.bounds;
      // a rolled ball needs a real lane: every sample along the line must clear every obstacle (fire pit, seats, trees, other snow people)
      const clearLine = (A, B, margin = 1.0) => {
        const n = Math.ceil(Math.hypot(B.x - A.x, B.z - A.z) / 0.5);
        for (let i = 0; i <= n; i++) {
          const x = A.x + (B.x - A.x) * (i / n), z = A.z + (B.z - A.z) * (i / n);
          if (x < bd.minX + 0.8 || x > bd.maxX - 0.8 || z < bd.minZ + 0.8 || z > bd.maxZ - 0.8) return false;
          for (const o of w.obstacles) {
            const d = o.type === 'circle' ? Math.hypot(x - o.x, z - o.z) - o.r : Math.hypot(x - Math.min(Math.max(x, o.x0), o.x1), z - Math.min(Math.max(z, o.z0), o.z1));
            if (o !== snowObstacle && d < margin) return false;
          }
          if (onIce?.(x, z)) return false;
        }
        return true;
      };
      // best a long clear lane; if the site is cramped, settle for a shorter or tighter one; as a last resort a short push from any open spot
      const tiers = [{ len: [5.5, 9], margin: 1.0 }, { len: [3.6, 5.5], margin: 0.85 }, { len: [2.7, 3.8], margin: 0.65 }];
      for (const tier of tiers) for (let k = 0; k < 40; k++) {
        const a = rnd(0, Math.PI * 2), len = rnd(tier.len[0], tier.len[1]), s0 = { x: site.x + Math.cos(a) * len, z: site.z + Math.sin(a) * len * 0.7 };
        const ux = Math.cos(a), uz = Math.sin(a) * 0.7, ul = Math.hypot(ux, uz) || 1;
        const end = { x: site.x + (ux / ul) * 1.12, z: site.z + (uz / ul) * 1.12 };                  // against the snow person's base, not inside it
        if (!clearLine(s0, end, tier.margin)) continue;
        const m1 = { x: s0.x + (end.x - s0.x) * 0.35, z: s0.z + (end.z - s0.z) * 0.35 }, m2 = { x: s0.x + (end.x - s0.x) * 0.7, z: s0.z + (end.z - s0.z) * 0.7 };
        br.st.len = Math.hypot(end.x - s0.x, end.z - s0.z); br.st.site = site;
        return [s0, m1, m2, end];
      }
      for (let k = 0; k < 24; k++) {                                   // nothing clear: stand beside the site and pack the base by hand
        const a = (k / 24) * Math.PI * 2, end = { x: site.x + Math.cos(a) * 1.9, z: site.z + Math.sin(a) * 1.9 }, s0 = { x: site.x + Math.cos(a) * 2.7, z: site.z + Math.sin(a) * 2.7 };
        if (!w.free(end) || !w.free(s0)) continue;
        br.st.len = Math.hypot(end.x - s0.x, end.z - s0.z); br.st.site = site; return [s0, { x: (s0.x + end.x) / 2, z: (s0.z + end.z) / 2 }, end];
      }
      return null;
    },
    onReach(i, ch, w, br) {
      if (i === 0) { const m = ball(1, '#fbfdff', { ws: 20, hs: 14 }); m.castShadow = true; br.st.ball = m; br.st.r = 0.32; { const P = ch.root.position, h = ch.root.rotation.y; m.scale.setScalar(0.32); m.position.set(P.x + Math.sin(h) * 0.62, 0.32, P.z + Math.cos(h) * 0.62); } group.add(m); br.st.rolled = 0; ch.speed = ch.pace() * 0.55; br.st.spin = 0; br.st.last = { x: ch.root.position.x, z: ch.root.position.z }; }
    },
    travelUpdate(dt, ch, w, br) {
      const m = br.st.ball; if (!m) return;
      const p = ch.root.position, h = ch.root.rotation.y, L = br.st.last || p, step = Math.hypot(p.x - L.x, p.z - L.z); br.st.last = { x: p.x, z: p.z };
      br.st.rolled += step; const prog = clamp(br.st.rolled / Math.max(1.2, br.st.len), 0, 1);   // full size at the end of whatever lane there was (a 4 m floor left a cramped site's ball half-grown, then it jumped to the base)
      br.st.r = 0.32 + prog * 0.62; br.st.spin += step / br.st.r;
      m.scale.setScalar(br.st.r); m.position.set(p.x + Math.sin(h) * (br.st.r + 0.28), br.st.r, p.z + Math.cos(h) * (br.st.r + 0.28));
      m.rotation.x = br.st.spin; m.rotation.y = h;
      // both hands on the back of the ball, leaning into the push
      ch.reachAt({ x: p.x + Math.sin(h) * 0.28, y: Math.min(0.62, br.st.r * 0.85 + 0.08), z: p.z + Math.cos(h) * 0.28 }, { spread: 0.1 + br.st.r * 0.1, lean: 0.42 });
      if (step > 0.001) stamp(m.position.x, m.position.z, br.st.r * 1.05, 0.8, trailSprite);   // the ball picks up snow and leaves bare ground behind it
    },
    enter(ch, w, br) {
      const m = br.st.ball; br.st.t = 0;
      if (m) { snowman.set(Math.max(snowman.progress, 0.36)); puff(snowman.group.position.x, 1.0, snowman.group.position.z, 8); group.remove(m); br.st.ball = null; }
      looks(ch, snowman.group.position);
    },
    update(dt, ch, w, br) { br.st.t += dt; patAt(ch, snowman.group.position, { r: 0.66, y: 0.62, amp: 0.05, rate: 5.2, lean: 0.5 }); },
    exit(ch, w, br) { if (br.st.ball) { group.remove(br.st.ball); br.st.ball = null; } },
  };

  const visitHome = {
    id: 'visitHome', spot: 'home', hide: true, dur: [7, 15], errand: false,
    weight: (c) => (c.daylight > 0.25 && !c.heavy ? 0.3 + 3.4 * (1 - dir.need(c.ch, 'warm')) : 0),
  };

  // ---------------------------------------------------------------- hooks the Brain calls
  const hooks = {
    onEnterHome() { st.occupants++; cabin.openFor(1.6); },
    onExitHome(ch) {
      st.occupants = Math.max(0, st.occupants - 1); cabin.openFor(1.6);
      if (ch.brain.lastTask !== 'sleep' && Math.random() < 0.55) ch.brain.forceNext = 'cocoa'; // warmed up, now a mug by the fire
    },
    /** What a traveller comes home carrying (called when they leave): a parcel for the depot, or wood for the pile. */
    pickCargo(ch) {
      const r = Math.random();
      if (r < 0.45) return cargo.parcel();
      if (r < 0.7 && vg.logs < 11) return cargo.logs();
      return null;
    },
  };
    const chopLoad = () => { const g = cyl(0.06, 0.06, 0.42, '#8a5a36', 8); g.rotation.z = Math.PI / 2; g.position.set(0, -0.03, 0.16); return g; };
  const cargo = {
    logs: () => ({ item: () => logBundle(), dest: () => ({ x: woodpile.approach.x, z: woodpile.approach.z }), done: () => { vg.logs = Math.min(14, vg.logs + 4); dir.dirty = true; refreshLogs(); } }),
    parcel: () => ({ item: () => parcelBox(), dest: () => ({ x: depot.approach.x, z: depot.approach.z }), done: () => { st.parcels = Math.min(4, st.parcels + 1); refreshDepot(); } }),
  };

  // ---------------------------------------------------------------- per-frame
  const update = (dt, env) => {
    // the fire burns what it is given
    if (fire.lit) st.fuel = Math.max(0, st.fuel - dt / (430 / (1 + env.night * 0.4)));
    fire.fuel = st.fuel;
    // the door: opens for anyone arriving at it, eases shut after; the windows glow while somebody is inside
    const nearDoor = world.characters.some((c) => !c.hidden && near(c.root.position, cabin.doorFront) < 2.6 && c.brain.task && (c.brain.task.hide || c.brain.st.dest === 'cabin'));
    cabin.tick(dt, nearDoor, st.occupants > 0);
    // footprints
    trackSteps(dt);
    for (const e of folkAt.values()) e.f.update?.(dt, env);
    ageClock += dt * (1 + (env.precipKind === 'snow' ? 3 * env.precipI : 0));      // fresh snow covers tracks faster
    redrawT += dt; if (redrawT > 2) { redrawT = 0; if (marks.length) redrawMarks(); }
    fpFade += dt; if (fpDirty && fpFade > 0.35) { fpFade = 0; fpDirty = 0; fpTex.needsUpdate = true; }
    // a message to the village ledger is saved by the Director on its own timer
  };

  refreshLogs(); refreshDepot();
  return {
    state: st, ledger: vg, update, hooks, commitFolk, retargetSite, refreshLogs, refreshDepot, trail, layout: { woodpile, depot, fireAt, tend, slots },
    tasks: [stokeFire, gatherWood, deliverParcel, deliverCarried, rollSnowball, visitHome, restock],
    stamp,
  };
}
