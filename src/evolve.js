// The world's slow evolution, driven by days rather than by seconds:
//   saplings   the Director adds one each new day; a villager actually carries it out, kneels, and plants it; it then grows a little
//              every day it survives (persisted), so the village is visibly further along from one visit to the next
//   set dressing  each day a seeded pick of a few scene items is placed on free ground (bird feeder, bench, fence, rocks, ...), so the
//              makeup of the scenery differs from day to day; the same day always looks the same on every screen
import { workAtPoint } from './handwork.js';
import * as THREE from 'three';
import { rbox, ball, cyl, cone, rnd, clamp, lerp } from './shapes.js';
import { makePine } from './props.js';
import { hashStr, seeded } from './director.js';
import { faceYaw } from './brain.js';

const SNOW = '#f7fbff', WOOD = '#9a6a3f', WOOD_D = '#7a5233';

/** Free ground, well spread: a seeded greedy farthest-point pick over a grid, minus everything that already matters. */
export function computeSites({ obstacles, bounds, avoid, accept = () => true, count = 26, clear = 0.9, sep = 2.0 }) {
  const cand = [];
  for (let x = bounds.minX + 1.2; x <= bounds.maxX - 1.2; x += 0.6) for (let z = bounds.minZ + 1.1; z <= bounds.maxZ - 1.1; z += 0.6) {
    const p = { x: +x.toFixed(2), z: +z.toFixed(2) };
    let ok = accept(p);
    for (const o of obstacles) {
      const d = o.type === 'circle' ? Math.hypot(p.x - o.x, p.z - o.z) - o.r : Math.hypot(p.x - Math.min(Math.max(p.x, o.x0), o.x1), p.z - Math.min(Math.max(p.z, o.z0), o.z1));
      if (d < clear) { ok = false; break; }
    }
    if (!ok) continue;
    for (const a of avoid) if (Math.hypot(p.x - a.x, p.z - a.z) < (a.r ?? 2.2)) { ok = false; break; }
    if (ok) cand.push(p);
  }
  const rng = seeded(hashStr('mw-sites-v1'));
  const picked = [];
  let cur = cand[Math.floor(rng() * cand.length)];
  while (cur && picked.length < count) {
    picked.push(cur);
    let best = null, bestD = -1;
    for (const c of cand) { let md = 1e9; for (const q of picked) md = Math.min(md, Math.hypot(c.x - q.x, c.z - q.z)); if (md >= sep && md > bestD + rng() * 0.2) { bestD = md; best = c; } }
    cur = best;
  }
  return picked;
}

// ---- set-dressing catalog: each builder returns { g, r } (footprint radius) and may mark `look` (where people face when they visit) ----
const DECOR = {
  birdFeeder() { const g = new THREE.Group(); const post = cyl(0.06, 0.07, 1.5, WOOD_D, 8); post.position.y = 0.75; g.add(post); const house = rbox(0.5, 0.34, 0.4, '#c8553d', { r: 0.04 }); house.position.y = 1.62; g.add(house); const roof = cone(0.42, 0.28, '#7a5a3a', 4); roof.position.y = 1.92; roof.rotation.y = Math.PI / 4; g.add(roof); const cap = ball(0.2, SNOW, { ws: 12, hs: 8 }); cap.scale.set(1.6, 0.4, 1.3); cap.position.y = 2.06; g.add(cap); return { g, r: 0.5, poiDist: 1.7 }; },
  bench() { const g = new THREE.Group(); const seat = rbox(1.5, 0.12, 0.5, WOOD, { r: 0.04 }); seat.position.y = 0.52; g.add(seat); const back = rbox(1.5, 0.4, 0.08, WOOD, { r: 0.04 }); back.position.set(0, 0.92, -0.22); g.add(back); for (const sx of [-0.62, 0.62]) { const leg = rbox(0.1, 0.52, 0.42, WOOD_D, { r: 0.02 }); leg.position.set(sx, 0.26, 0); g.add(leg); } const snow = rbox(1.46, 0.07, 0.44, SNOW, { r: 0.03 }); snow.position.y = 0.6; g.add(snow); return { g, r: 0.85, poiDist: 1.5 }; },
  stumpAxe() { const g = new THREE.Group(); const st = cyl(0.42, 0.46, 0.55, '#8a5a36', 18); st.position.y = 0.27; g.add(st); const top = cyl(0.4, 0.4, 0.04, '#d8b183', 18); top.position.y = 0.56; g.add(top); const cap = ball(0.3, SNOW, { ws: 12, hs: 8 }); cap.scale.set(1, 0.25, 1); cap.position.set(-0.08, 0.6, 0.04); g.add(cap); const h = cyl(0.03, 0.03, 0.7, WOOD_D, 8); h.position.set(0.1, 0.9, 0); h.rotation.z = 0.35; g.add(h); const blade = rbox(0.22, 0.2, 0.04, '#9aa1ad', { r: 0.02 }); blade.position.set(0.3, 1.18, 0); blade.rotation.z = 0.35; g.add(blade); return { g, r: 0.6, poiDist: 1.4 }; },
  snowFort() { const g = new THREE.Group(); for (const [x, z, w, d, ry] of [[-0.9, 0, 1.1, 0.7, 0.2], [0.2, -0.15, 1.2, 0.75, -0.1], [1.25, 0.1, 1.0, 0.7, 0.15]]) { const b = rbox(w, 0.75, d, SNOW, { r: 0.28 }); b.position.set(x, 0.38, z); b.rotation.y = ry; g.add(b); } const ball1 = ball(0.2, SNOW, { ws: 12, hs: 8 }); ball1.position.set(-0.3, 0.2, 0.7); g.add(ball1); const ball2 = ball(0.2, SNOW, { ws: 12, hs: 8 }); ball2.position.set(0.1, 0.2, 0.85); g.add(ball2); return { g, r: 1.45, poiDist: 2.0 }; },
  fence() { const g = new THREE.Group(); for (let i = 0; i < 4; i++) { const p = rbox(0.12, 0.9, 0.12, WOOD_D, { r: 0.03 }); p.position.set((i - 1.5) * 0.9, 0.45, 0); g.add(p); const cap = ball(0.1, SNOW, { ws: 8, hs: 6 }); cap.scale.set(1.2, 0.5, 1.2); cap.position.set((i - 1.5) * 0.9, 0.95, 0); g.add(cap); } for (const y of [0.35, 0.7]) { const rail = rbox(2.8, 0.08, 0.06, WOOD, { r: 0.02 }); rail.position.y = y; g.add(rail); } const drift = ball(1, SNOW, { ws: 14, hs: 8 }); drift.scale.set(1.5, 0.22, 0.5); drift.position.y = 0.05; g.add(drift); return { g, r: 1.4, poiDist: 1.6, line: true }; },
  rocks() { const g = new THREE.Group(); for (const [x, z, s, c] of [[0, 0, 0.55, '#8a8f99'], [0.6, 0.25, 0.38, '#7b808a'], [-0.45, 0.35, 0.3, '#979ca6']]) { const r = ball(s, c, { ws: 10, hs: 7 }); r.scale.y = 0.7; r.position.set(x, s * 0.5, z); g.add(r); const cap = ball(s * 0.8, SNOW, { ws: 10, hs: 6 }); cap.scale.set(1, 0.32, 1); cap.position.set(x, s * 0.95, z); g.add(cap); } return { g, r: 0.95, poiDist: 1.6 }; },
  bushes() { const g = new THREE.Group(); for (const [x, z, s] of [[-0.3, 0, 0.5], [0.4, 0.15, 0.42]]) { const b = ball(s, '#3a8a5e', { ws: 12, hs: 8 }); b.scale.y = 0.85; b.position.set(x, s * 0.7, z); g.add(b); const cap = ball(s * 0.85, SNOW, { ws: 10, hs: 6 }); cap.scale.set(1, 0.3, 1); cap.position.set(x, s * 1.3, z); g.add(cap); const berry = ball(0.05, '#d9453f', { ws: 6, hs: 4 }); berry.position.set(x + s * 0.5, s * 0.8, z + s * 0.3); g.add(berry); } return { g, r: 0.8, poiDist: 1.5 }; },
  signpost() { const g = new THREE.Group(); const post = cyl(0.06, 0.07, 1.6, WOOD_D, 8); post.position.y = 0.8; g.add(post); for (const [y, ry, c] of [[1.4, 0.2, '#e9c27a'], [1.12, -0.25, '#9fc9a0']]) { const a = rbox(0.8, 0.2, 0.05, c, { r: 0.02 }); a.position.set(0.3, y, 0); a.rotation.y = ry; g.add(a); } const cap = ball(0.1, SNOW, { ws: 8, hs: 6 }); cap.scale.set(1.2, 0.5, 1.2); cap.position.y = 1.64; g.add(cap); return { g, r: 0.45, poiDist: 1.6 }; },
  crates() { const g = new THREE.Group(); for (const [x, y, z, s, ry] of [[-0.3, 0, 0, 0.7, 0.1], [0.45, 0, 0.1, 0.6, -0.2], [0.05, 0.7, 0.05, 0.55, 0.3]]) { const c = rbox(s, s, s, '#b88a5a', { r: 0.05 }); c.position.set(x, y + s / 2, z); c.rotation.y = ry; g.add(c); } const cap = rbox(0.62, 0.07, 0.62, SNOW, { r: 0.03 }); cap.position.set(0.05, 1.28, 0.05); g.add(cap); return { g, r: 0.95, poiDist: 1.6 }; },
  barrel() { const g = new THREE.Group(); const b = cyl(0.36, 0.34, 0.78, '#8a5a36', 16); b.position.y = 0.39; g.add(b); for (const y of [0.2, 0.58]) { const band = cyl(0.375, 0.365, 0.06, '#5b5f68', 16); band.position.y = y; g.add(band); } const cap = ball(0.3, SNOW, { ws: 12, hs: 6 }); cap.scale.set(1.1, 0.3, 1.1); cap.position.y = 0.8; g.add(cap); return { g, r: 0.5, poiDist: 1.4 }; },
};
export const DECOR_IDS = Object.keys(DECOR);

export function makeEvolution({ world, group, obstacles, sites, treeAt, keepClear = [] }) {   // keepClear: [{x, z, c}] - places villagers stand/work; a new item's whole footprint stays c clear of each
  const dir = world.director, vg = dir.state.village;
  const planted = new Map();                                     // sapling index -> { p, obs, h, grow }
  const reserved = new Set();                                    // sapling indexes somebody is on their way to plant (runtime only)
  const decor = [];                                              // placed set dressing for today
  const SAP_CAP = Math.max(0, Math.min(14, Math.ceil(sites.length * 0.5)));          // most sites are for trees, the rest for today's set dressing
  const SITES_FOR_SAP = sites.slice(0, SAP_CAP), SITES_FOR_DECOR = sites.slice(SAP_CAP).reverse();

  const ageOf = (s) => Math.max(0, dir.state.days - s.born);
  const heightOf = (s) => lerp(0.85, 3.1, clamp(ageOf(s) / 18, 0, 1));
  const makeSapling = (i, s) => {
    const site = SITES_FOR_SAP[i % Math.max(1, SITES_FOR_SAP.length)]; if (!site) return null;
    const p = makePine(2.8, { snow: true, color: '#2f7a58', topColor: '#3a8a66' }); p.group.position.set(site.x, 0, site.z); p.group.rotation.y = (s.u || 0) * 6.28;
    const h = heightOf(s); p.group.scale.setScalar(h / 2.8); group.add(p.group);
    const obs = { type: 'circle', x: site.x, z: site.z, r: 0.35 + h * 0.08 }; obstacles.push(obs);
    planted.set(i, { p, obs, h, born: s.born });
    return planted.get(i);
  };
  // trees planted on earlier days are simply there
  vg.saplings.forEach((s, i) => { if (s.planted && i < SAP_CAP) makeSapling(i, s); });

  // ---------------------------------------------------------------- today's set dressing (seeded by the date: stable all day, different tomorrow)
  const dayRng = seeded(hashStr(dir.dayStamp() + '|dressing'));
  const order = [...DECOR_IDS]; for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(dayRng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const pois = [];
  const nToday = 4 + Math.floor(dayRng() * 3);                    // 4 to 6 items
  const fits = (site, rs) => rs.every((r) => obstacles.every((o) => (o.type === 'circle' ? Math.hypot(site.x + (r.dx || 0) - o.x, site.z - o.z) - o.r : 9) > r.r + 0.35)
    && keepClear.every((k) => Math.hypot(site.x + (r.dx || 0) - k.x, site.z - k.z) > r.r + k.c));          // never on top of a place someone needs to stand
  const freeSites = [...SITES_FOR_DECOR];
  for (let i = 0, placed = 0; i < order.length && placed < nToday; i++) {
    const id = order[i], b = DECOR[id]();
    const rs = b.line ? [{ dx: -0.7, r: 0.42 }, { dx: 0.7, r: 0.42 }] : [{ dx: 0, r: b.r }];
    const k = freeSites.findIndex((st) => fits(st, rs)); if (k < 0) continue;              // nothing fits this one: skip it, try the next item
    const site = freeSites.splice(k, 1)[0], yaw = (dayRng() - 0.5) * 1.2;                  // mostly facing the viewer, never identical
    b.g.position.set(site.x, 0, site.z); b.g.rotation.y = yaw; group.add(b.g);
    for (const r of rs) obstacles.push({ type: 'circle', x: site.x + r.dx, z: site.z, r: r.r });
    pois.push({ site, yaw, dist: b.poiDist, id });
    decor.push({ id, ...site });
    placed++;
  }

  // ---------------------------------------------------------------- planting: a sapling appears in the ledger each day; a villager plants it
  const pending = () => { for (let i = 0; i < Math.min(vg.saplings.length, SAP_CAP); i++) if (!vg.saplings[i].planted && !reserved.has(i)) return i; return -1; };
  const sproutItem = () => { const g = new THREE.Group(); const pot = cyl(0.07, 0.055, 0.1, '#a2703f', 10); g.add(pot); const t = cone(0.1, 0.26, '#3a8a66', 10); t.position.y = 0.2; g.add(t); g.position.set(0, -0.04, 0.2); return g; };
  const plantSapling = {
    id: 'plantSapling', errand: true, pose: 'crouch', dur: [3.4, 4.2], outdoor: true, micro: false,
    weight: (c) => (pending() >= 0 && c.daylight > 0.45 && c.pI < 0.5 && !world.characters.some((o) => o.brain.task?.id === 'plantSapling') ? 6 : 0),
    waypoints(c, w, ch, br) {
      // out of seedlings? a villager nips into the shed and comes back with one — the job is never impossible
      const freshIdx = pending();
      const i = freshIdx >= 0 ? freshIdx : (() => { const j = vg.saplings.length; vg.saplings.push({ born: dir.state.days, u: (reserved.size * 0.31) % 1, v: (reserved.size * 0.57) % 1 }); dir.dirty = true; return j; })();
      const site = SITES_FOR_SAP[i];
      if (!site) return null;
      reserved.add(i); br.st.idx = i;
      // kneel on the side facing the village; the exact kneel spot must be open ground (search, don't assume)
      let from = { x: site.x, z: site.z + 1.35 };
      const dirF = Math.atan2(-site.z, -site.x);
      search: for (const r of [0.66, 0.85, 1.1, 1.5]) for (let k = 0; k < 12; k++) {
        const a = dirF + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.3, q = { x: site.x + Math.cos(a) * r, z: site.z + Math.sin(a) * r };
        const bd = world.theme?.bounds || { minX: -19, maxX: 19, minZ: -11.5, maxZ: 7.5 };
        if (q.x < bd.minX + 0.4 || q.x > bd.maxX - 0.4 || q.z < bd.minZ + 0.4 || q.z > bd.maxZ - 0.4) continue;
        if (!reserved.size && 0) continue;
        const blocked = obstacles.some((o) => (o.type === 'circle' ? Math.hypot(q.x - o.x, q.z - o.z) - o.r : 9) < 0.4);
        if (!blocked && world.free(q)) { from = q; break search; }                // the nearest open spot wins (a plain break only left the inner loop and let a farther spot overwrite it)
      }
      return [{ x: from.x, z: from.z, tol: 0.1, yaw: faceYaw(from, site) }];
    },
    enter(ch, w, br) { br.st.t = 0; ch.holdItem(sproutItem(), 'A'); },
    update(dt, ch, w, br) {
      br.st.t += dt;
      if (!br.st.done) {                                                    // both hands in the snow at the foot of where it goes
        const S = SITES_FOR_SAP[br.st.idx], P = ch.root.position, dx = P.x - S.x, dz = P.z - S.z, d = Math.hypot(dx, dz) || 1;
        workAtPoint(ch, { x: S.x + (dx / d) * 0.3, y: 0.2, z: S.z + (dz / d) * 0.3 }, { rate: 3.2, amp: 0.035, lean: 0.55, lift: 0.01 });
      }
      if (!br.st.done && br.st.t > 2.0) {
        br.st.done = true; ch.holdItem(null); const s = vg.saplings[br.st.idx]; s.planted = true; s.born = dir.state.days; reserved.delete(br.st.idx); dir.dirty = true;
        const e = makeSapling(br.st.idx, s); if (e) { e.p.group.scale.setScalar(0.001); e.grow = 0; }
        const site = SITES_FOR_SAP[br.st.idx];
        for (let i = 0; i < 8; i++) world.fx.puff(site.x + rnd(-0.4, 0.4), 0.25, site.z + rnd(-0.4, 0.4), { color: '#ffffff', size: 0.2, grow: 1.4, life: 1.1, vy: 0.7, opacity: 0.85, gravity: -0.2 });
      }
    },
    exit(ch, w, br) { ch.holdItem(null); if (br.st?.idx !== undefined) reserved.delete(br.st.idx); },       // interrupted: somebody else will do it
  };
  let growT = 0;
  const update = (dt) => {
    for (const e of planted.values()) {                           // a newly planted tree rises from the snow
      if (e.grow !== undefined && e.grow < 1) { e.grow = Math.min(1, e.grow + dt / 2.2); const k = 1 - Math.pow(1 - e.grow, 3); e.p.group.scale.setScalar(Math.max(0.001, k * e.h / 2.8)); } 
      e.p.update?.(dt, world.env);
    }
    growT += dt;
    if (growT > 30) { growT = 0; planted.forEach((e, i) => { const s = vg.saplings[i]; if (!s || e.grow < 1) return; const h = heightOf(s); if (Math.abs(h - e.h) > 0.04) { e.h = lerp(e.h, h, 0.5); e.p.group.scale.setScalar(e.h / 2.8); e.obs.r = 0.35 + e.h * 0.08; } }); }
  };

  // somewhere to stand and look at each item: the first of a few candidate sides that is really open right now
  const visitPoints = () => {
    const out = [], bd = world.theme?.bounds || { minX: -19, maxX: 19, minZ: -11.5, maxZ: 7.5 };
    for (const p of pois) {
      const { site, dist } = p;
      for (const [dx, dz] of [[0, dist], [-dist, 0.5], [dist, 0.5], [0, -dist]]) {
        const q = { x: site.x + dx, z: site.z + dz };
        if (q.x < bd.minX + 0.4 || q.x > bd.maxX - 0.4 || q.z < bd.minZ + 0.4 || q.z > bd.maxZ - 0.4 || !world.free(q)) continue;
        out.push({ x: q.x, z: q.z, yaw: faceYaw(q, site), id: p.id }); break;
      }
    }
    return out;
  };
  return { tasks: [plantSapling], pois: visitPoints, update, decor, plantedCount: () => planted.size, sites };
}
