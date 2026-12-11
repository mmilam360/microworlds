// A village that BUILDS things. Over several days the villagers raise a greenhouse and then a gazebo, a little at a time: each
// afternoon a few of them go out and work on it (a stage of the frame, then the roof, then the glass), the structure grows
// visibly stage by stage, and once finished it simply stays. Active build sites keep a real wooden toolbox & stacked timber
// beside the plot; builders draw their hammer/saw from the toolbox on arrival and set it back when they finish.
import * as THREE from 'three';
import { rbox, cyl, cone, ball, glowMat, glowSprite, rnd } from './shapes.js';
import { faceYaw } from './brain.js';
import { firePoolTex, makeProp } from './props.js';


export const WORK_PER_STAGE = 3, STAGES = 4, MAX_PER_DAY = 3, AWAY_MS = 6 * 3600 * 1000;
const WORK_TOTAL = WORK_PER_STAGE * STAGES;

function buildGreenhouse(glass) {
  const W = 3.0, D = 2.0, st = [[], [], [], []];
  const wood = '#9a7048', dark = '#7a5532';
  const sill = rbox(W + 0.1, 0.12, D + 0.1, '#d8d2c4', { r: 0.03 }); sill.position.y = 0.06; st[0].push(sill);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const lg = rbox(0.14, 0.14, 0.14, dark, { r: 0.03 }); lg.position.set(x * W / 2, 0.19, z * D / 2); st[0].push(lg); }
  for (const [x, z] of [[-1, -1], [0, -1], [1, -1], [-1, 1], [0, 1], [1, 1]]) { const p = cyl(0.05, 0.055, 1.15, wood, 8); p.position.set(x * W / 2, 0.7, z * D / 2); st[1].push(p); }
  for (const z of [-1, 1]) { const b = rbox(W + 0.1, 0.07, 0.08, dark, { r: 0.02 }); b.position.set(0, 1.28, z * D / 2); st[1].push(b); }
  const ridge = rbox(W + 0.2, 0.07, 0.09, dark, { r: 0.02 }); ridge.position.set(0, 1.78, 0); st[2].push(ridge);
  for (const s of [-1, 1]) { const r = rbox(W + 0.1, 0.05, 0.07, wood, { r: 0.015 }); r.position.set(0, 1.53, s * D / 4); r.rotation.x = -s * Math.atan2(0.5, D / 2) * -1; st[2].push(r); }
  const pane = (w, h, x, y, z, ry = 0, rx = 0) => { const m = rbox(w, h, 0.03, '#cfeff2', { r: 0.01, material: new THREE.MeshStandardMaterial({ color: '#cfeff2', roughness: 0.15, metalness: 0, transparent: true, opacity: 0.5, emissive: '#ffd890', emissiveIntensity: 0 }) }); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); m.castShadow = false; glass.push(m.material); return m; };
  for (const z of [-1, 1]) st[3].push(pane(W, 0.95, 0, 0.75, z * D / 2));
  for (const x of [-1, 1]) st[3].push(pane(D, 0.95, x * W / 2, 0.75, 0, Math.PI / 2));
  for (const s of [-1, 1]) { const g = pane(W, 0.03, 0, 1.53, s * D / 4); g.geometry = new THREE.BoxGeometry(W, 0.03, Math.hypot(D / 2, 0.5)); g.rotation.set(s * Math.atan2(0.5, D / 2), 0, 0); st[3].push(g); }
  for (let i = 0; i < 7; i++) { const pl = ball(0.13 + (i % 3) * 0.03, i % 2 ? '#5fae6b' : '#7cc37c', { ws: 10, hs: 8 }); pl.position.set(-1.1 + i * 0.37, 0.3, (i % 2 ? 0.35 : -0.35)); st[3].push(pl); }
  return { stages: st, r: 1.9, height: 2.0, rect: { hw: 1.6, hd: 1.1 } };
}
function buildGazebo(glass) {
  const R = 1.45, st = [[], [], [], []], wood = '#a8794a', dark = '#7a5532';
  const floor = cyl(R, R * 1.03, 0.14, '#b89466', 8); floor.position.y = 0.07; st[0].push(floor);
  const step = cyl(R * 1.18, R * 1.2, 0.07, '#d8d2c4', 8); step.position.y = 0.035; st[0].push(step);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8, p = cyl(0.055, 0.06, 1.5, wood, 8); p.position.set(Math.cos(a) * R * 0.88, 0.89, Math.sin(a) * R * 0.88); st[1].push(p); }
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8, a2 = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8, x1 = Math.cos(a) * R * 0.88, z1 = Math.sin(a) * R * 0.88, x2 = Math.cos(a2) * R * 0.88, z2 = Math.sin(a2) * R * 0.88, len = Math.hypot(x2 - x1, z2 - z1);
    const b = rbox(len, 0.08, 0.08, dark, { r: 0.02 }); b.position.set((x1 + x2) / 2, 1.62, (z1 + z2) / 2); b.rotation.y = -Math.atan2(z2 - z1, x2 - x1); st[2].push(b);
    if (i % 2 === 0) { const rail = rbox(len, 0.06, 0.05, wood, { r: 0.015 }); rail.position.set((x1 + x2) / 2, 0.62, (z1 + z2) / 2); rail.rotation.y = b.rotation.y; st[2].push(rail); } }
  const roof = cone(R * 1.38, 0.85, '#a4563f', 8); roof.position.y = 2.05; st[3].push(roof);
  const knob = ball(0.1, '#e8c26a', { ws: 10, hs: 8 }); knob.position.y = 2.55; st[3].push(knob);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8, m = glowMat('#ffd27a', 0); m.userData.bulb = true; glass.push(m); const bulb = ball(0.06, '#ffd27a', { material: m, ws: 8, hs: 6 }); bulb.position.set(Math.cos(a) * R * 0.88, 1.5, Math.sin(a) * R * 0.88); bulb.castShadow = false; st[3].push(bulb); }
  return { stages: st, r: 1.7, height: 2.6, round: 1.4 };
}
const KINDS = [{ id: 'greenhouse', make: buildGreenhouse }, { id: 'gazebo', make: buildGazebo }];

function pickSites(n, avoid, obstacles, scan = { x0: -17.5, x1: 17.5, z0: -10, z1: 6.4, sep: 7 }) {
  const R = 1.9, scored = [];
  for (let x = scan.x0; x <= scan.x1; x += 0.7) for (let z = scan.z0; z <= scan.z1; z += 0.7) {
    let room = 1e9;
    for (const o of obstacles) room = Math.min(room, (o.type === 'circle' ? Math.hypot(x - o.x, z - o.z) - o.r : Math.hypot(x - Math.min(Math.max(x, o.x0), o.x1), z - Math.min(Math.max(z, o.z0), o.z1))) - R);
    for (const a of avoid) room = Math.min(room, Math.hypot(x - a.x, z - a.z) - (a.r ?? 1.5) * 0.55 - R);
    if (room > 0.15) scored.push({ x: +x.toFixed(2), z: +z.toFixed(2), room, back: -z });
  }
  scored.sort((p, q) => (q.room + q.back * 0.04) - (p.room + p.back * 0.04));
  const out = [];
  for (const c of scored) { if (out.length >= n) break; if (out.every((o) => Math.hypot(o.x - c.x, o.z - c.z) > (scan.sep ?? 7))) out.push({ x: c.x, z: c.z }); }
  return out;
}

export function makeProjects({ world, group, obstacles, updaters, avoid, scan }) {
  const dir = world.director, S = (dir.state.project ||= {});
  Object.assign(S, { done: S.done || [], work: S.work || 0, day: S.day ?? -1, today: S.today || 0, seenAt: S.seenAt || 0, seenStage: S.seenStage || 0 });
  const sites = pickSites(KINDS.length, avoid, obstacles, scan);
  const glass = [];
  const built = KINDS.slice(0, sites.length).map((k, i) => {
    const g = new THREE.Group(); g.position.set(sites[i].x, 0, sites[i].z); g.rotation.y = 0; g.visible = false; g.userData.project = k.id; group.add(g);
    const m = k.make(glass); m.stages.forEach((arr) => arr.forEach((o) => { o.visible = false; g.add(o); }));
    // Temporary gear belongs to the builder's conserved routine, never to the render stage.
    const lamp = new THREE.PointLight('#ffb866', 0, 7.5, 1.5); lamp.position.set(0, 1.0, 0); g.add(lamp);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 6.4), new THREE.MeshBasicMaterial({ map: firePoolTex(), color: '#ffb866', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 }));
    pool.rotation.x = -Math.PI / 2; pool.position.y = 0.057; pool.renderOrder = 3; pool.castShadow = false; g.add(pool);
    return { id: k.id, g, ...m, site: sites[i], obs: null, shown: 0, lamp, pool };
  });
  const currentIdx = () => built.findIndex((b) => !S.done.includes(b.id));
  const stageOf = (b) => (S.done.includes(b.id) ? STAGES : (built[currentIdx()] === b ? Math.min(STAGES, Math.floor(S.work / WORK_PER_STAGE)) : 0));
  const onPlot = (b) => world.characters.some((c) => !c.hidden && (b.rect ? Math.abs(c.x - b.site.x) < b.rect.hw + 0.1 && Math.abs(c.z - b.site.z) < b.rect.hd + 0.1 : Math.hypot(c.x - b.site.x, c.z - b.site.z) < b.round + 0.1));
  const refresh = (pop) => built.forEach((b) => {
    const st = stageOf(b);
    b.pending = false;
    if (st > b.shown && !b.obs && st >= 1 && onPlot(b)) { b.pending = pop ? 'pop' : 'quiet'; return; }
    if (st > b.shown && !b.obs && st >= 1) { b.obs = b.rect ? { type: 'rect', x0: b.site.x - b.rect.hw, x1: b.site.x + b.rect.hw, z0: b.site.z - b.rect.hd, z1: b.site.z + b.rect.hd } : { type: 'circle', x: b.site.x, z: b.site.z, r: b.round }; obstacles.push(b.obs); }
    b.g.visible = st >= 1; b.stages.forEach((arr, k) => arr.forEach((o) => { o.visible = k < st; }));
    if (pop && st > b.shown) { b.g.userData.pop = 1; for (let i = 0; i < 9; i++) world.fx.puff(b.site.x + rnd(-1.2, 1.2), rnd(0.2, 1.4), b.site.z + rnd(-1, 1), { color: '#ffffff', size: 0.26, grow: 1.7, life: 1.3, vy: 0.45, opacity: 0.7, gravity: 0.2 }); }
    b.shown = st;
  });
  refresh(false);
  const cur = () => built[currentIdx()] || null;
  const dayNow = () => dir.state.days;
  const workToday = () => (S.day === dayNow() ? S.today : 0);
  const builders = new Set();

  const nowStage = () => built.reduce((a, b) => a + stageOf(b), 0);
  const away = S.seenAt > 0 && Date.now() - S.seenAt > AWAY_MS && nowStage() > S.seenStage;
  const pulse = glowSprite('#ffe6a8', 4.4); pulse.userData.pulse = true; group.add(pulse); let pulseT = away ? 50 : 0;
  if (away) { const b = built.find((x) => stageOf(x) > 0 && (stageOf(x) < STAGES || true)) || null; if (b) pulse.position.set(b.site.x, 1.1, b.site.z); else pulseT = 0; }
  S.seenAt = Date.now(); S.seenStage = nowStage(); dir.dirty = true;

  const edge = (b, a) => { const dx = Math.cos(a), dz = Math.sin(a), t = b.rect ? Math.min(b.rect.hw / (Math.abs(dx) + 1e-6), b.rect.hd / (Math.abs(dz) + 1e-6)) : b.round; return { x: b.site.x + dx * t, z: b.site.z + dz * t, dx, dz }; };
  const ring = (b) => {
    const out = [];
    for (let k = 0; k < 16; k++) {
      const e = edge(b, (k / 16) * Math.PI * 2);
      if (b.rect) {
        const hitX = Math.abs(Math.abs(e.x - b.site.x) - b.rect.hw) < 1e-3, hitZ = Math.abs(Math.abs(e.z - b.site.z) - b.rect.hd) < 1e-3;
        const ox = hitX ? Math.sign(e.dx) * 0.22 : 0, oz = hitZ ? Math.sign(e.dz) * 0.22 : 0;
        out.push({ x: e.x + ox, z: e.z + oz, ex: e.x, ez: e.z });
      } else out.push({ x: e.x + e.dx * 0.22, z: e.z + e.dz * 0.22, ex: e.x, ez: e.z });
    }
    return out;
  };
  const workY = (b) => [0.3, 0.7, 0.95, 0.8][Math.min(3, Math.floor(S.work / WORK_PER_STAGE))];
  const task = {
    id: 'buildProject', errand: true, pose: 'hammer', dur: [7, 10], outdoor: true, micro: false,
    weight: (c) => (cur() && workToday() < MAX_PER_DAY && builders.size < 2 && c.daylight > 0.45 && c.pI < 0.5 && !c.ch.skatesOn ? 5.5 : 0),
    waypoints(c, w, ch, br) {
      const b = cur(); if (!b) return null;
      const spots = ring(b).filter((q) => w.free(q)).sort((p, q) => Math.hypot(p.x - ch.x, p.z - ch.z) - Math.hypot(q.x - ch.x, q.z - ch.z));
      const q = spots.find((s) => !w.characters.some((o) => o !== ch && !o.hidden && Math.hypot(o.x - s.x, o.z - s.z) < 1.0)); if (!q) return null;
      br.st.proj = b; builders.add(ch); return [{ x: q.x, z: q.z, yaw: faceYaw(q, b.site), tol: 0.08 }];
    },
    enter(ch, w, br) {
      const b = br.st.proj, at = br.wps[br.wps.length - 1];
      if (!b || workToday() >= MAX_PER_DAY) { br.endTask('invalid'); return; }
      const stage = Math.min(3, Math.floor(S.work / WORK_PER_STAGE));
      const toolName = stage === 1 && (ch.name.charCodeAt(0) & 1) ? 'hand_saw' : 'hammer';
      const spots = [];
      for (const r of [2.8, 3.4, 4]) for (let k = 0; k < 16 && spots.length < 2; k++) {
        const a = k * Math.PI / 8, q = { x: b.site.x + Math.cos(a) * r, z: b.site.z + Math.sin(a) * r };
        if (w.free(q) && spots.every((s) => Math.hypot(q.x - s.x, q.z - s.z) > 1.3)) spots.push(q);
      }
      if (spots.length < 2) { br.endTask('invalid'); return; }
      br.st.handoff = true;
      const run = w.theme.props.happenings.routine(ch, 'buildProject', function* (H) {
        H.onEnd(() => builders.delete(ch));
        const stand = H.supplyStand(b.site), staged = [];
        // One real two-handed load: timber strapped across the stocked toolbox.
        // Both board at the stand, separate at the worksite, and return in the SAME load.
        let timber;
        const load = yield H.fetchFromStand(ch, () => {
          const box = makeProp('toolbox', { carry: true });
          timber = makeProp('timber_plank'); timber.position.set(0, 0.34, 0); box.add(timber);
          return box;
        }, { stand, hand: 'both' });
        staged.push(yield H.stageProp(ch, load, spots[0]));
        const timberFrom = timber.getWorldPosition(new THREE.Vector3());
        H.item(ch, timber, 'both', { fromWorld: timberFrom, origin: 'carried' });
        staged.push(yield H.stageProp(ch, { prop: timber, hand: 'both' }, spots[1]));
        const tool = yield H.sub(function* () {
          // The hammer/saw rides INSIDE the toolbox fetched from the stand; take the real stored tool out at the site.
          const box = staged[0];
          if (!box) return yield H.fetchFromStand(ch, () => makeProp(toolName), { stand });
          const at = box.getWorldPosition(new THREE.Vector3());
          if (H.dist(ch.root.position, at) > 1.1) yield H.walk(ch, at, { tol: 0.7, travelPose: 'carry' });
          H.face(ch, at); H.pose(ch, 'reach');
          const mesh = H.item(ch, makeProp(toolName), 'A', { origin: 'carried', fromWorld: at, dur: 0.3 });
          return { prop: mesh, origin: mesh.userData._origin, hand: 'A', ch };
        });
        if (!(yield H.walk(ch, at, { tol: 0.08 }))) throw new Error('builder did not reach work');
        const e = edge(b, Math.atan2(at.z - b.site.z, at.x - b.site.x));
        H.face(ch, b.site); H.work(ch, { x: e.x, y: workY(b), z: e.z }, { kind: toolName === 'hammer' ? 'hammer' : 'saw' });
        yield H.wait(5.1); H.stopWork(ch);
        const box = staged[0];
        if (box && box.userData.propName === 'toolbox') yield H.packInto(ch, box);
        else yield H.returnToOrigin(ch, tool);
        yield H.pickupProp(ch, timber, { hand: 'both' });
        yield H.packInto(ch, box, { offset: [0, 0.34, 0], visible: true });
        const packed = yield H.pickupProp(ch, box, { hand: 'both' });
        yield H.returnToOrigin(ch, packed);
        contribute(b, ch);
      }, { maxDur: 480 });
      if (!run) { br.st.handoff = false; br.endTask('invalid'); }
    },
    exit(ch, w, br) {
      if (br.st.handoff) return;
      builders.delete(ch); ch.pose = 'idle';
    },
  };
  function contribute(b, ch) {
    if (S.day !== dayNow()) { S.day = dayNow(); S.today = 0; }
    if (S.today >= MAX_PER_DAY || cur() !== b) return;
    S.today++; S.work++; dir.dirty = true;
    if (S.work >= WORK_TOTAL) { S.done.push(b.id); S.work = 0; }
    refresh(true);
    if (stageOf(b) === STAGES) for (const o of world.characters) if (!o.hidden && Math.hypot(o.x - b.site.x, o.z - b.site.z) < 9 && o.brain.task?.id !== 'buildProject') o.brain.reactTo('cheer');
  }

  let acc = 0, t = 0;
  updaters.push((dt, env) => {
    t += dt; acc += dt;
    for (const b of built) if (b.pending && !onPlot(b)) { refresh(b.pending === 'pop'); break; }
    for (const b of built) { const p = b.g.userData.pop; if (p > 0) { b.g.userData.pop = Math.max(0, p - dt * 2.2); const k = 1 + Math.sin(b.g.userData.pop * Math.PI) * 0.06; b.g.scale.set(k, 1 / k, k); } }
    for (const m of glass) m.emissiveIntensity = m.userData.bulb ? 0.2 + env.night * 3 : env.night * 2.2;
    for (const b of built) { const lit = b.shown >= STAGES ? 1 : 0; b.lamp.intensity = lit * env.night * 9; b.pool.material.opacity = lit * Math.max(0, env.night - 0.1) * 0.7; }
    if (pulseT > 0) { pulseT -= dt; pulse.material.opacity = Math.max(0, Math.min(1, pulseT / 6)) * (0.35 + 0.35 * Math.sin(t * 2.2)); } else pulse.material.opacity = 0;
    if (acc > 300) { acc = 0; S.seenAt = Date.now(); S.seenStage = nowStage(); dir.dirty = true; }
  });

  const flushSave = () => { S.seenAt = Date.now(); S.seenStage = nowStage(); dir.dirty = true; };

  return { task, state: S, built, stageOf, cur, sites, workToday, WORK_TOTAL, get pulsing() { return pulseT > 0; }, contribute, refresh, flushSave };
}
