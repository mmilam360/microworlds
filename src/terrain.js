// Victorian foot terrain and ground-level blockers.
// The painted plate is not one flat plane: the cobbled slabs stand at STREET_Y (0.05 m) above the flat snow (0.0 m),
// and the frozen pond is an ice slab whose top is 0.075 m above the street plane (0.125 m world). Villagers walk on
// these real surfaces. Edges are eased over a short ramp so the walker's damped foot height never pops or trips the
// step-down pose in Brain.
import * as THREE from 'three';

export const SNOW_Y = 0.0;
export const SLAB_Y = 0.05;
export const ICE_TOP = SLAB_Y + 0.075;
export const SLAB_RAMP = 0.6;   // full bevel width centred on the curb edge
export const ICE_RAMP = 0.9;    // ease-in from the pond rim

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => { v = clamp01(v); return v * v * (3 - 2 * v); };

/** Accept either Blender layout rows [x0, y0, x1, y1] (y is -z) or engine-space rect objects. */
export function normalizeSlab(s) {
  if (Array.isArray(s)) return { x0: s[0], x1: s[2], z0: -s[3], z1: -s[1] };
  return { x0: s.x0, x1: s.x1, z0: s.z0, z1: s.z1 };
}

/**
 * Pure heightfield for the real Victorian ground.
 * `slabs` are the cobbled plate footprints; the union's signed distance is beveled by slabRamp.
 * `pond` is the layout pond ({x, y, rx, ry} Blender coords, or {x, z, rx, rz} engine coords).
 */
export function makeTerrainSurface({ slabs = [], pond = null, slabY = SLAB_Y, snowY = SNOW_Y, iceTop = ICE_TOP, slabRamp = SLAB_RAMP, iceRamp = ICE_RAMP } = {}) {
  const rects = slabs.map(normalizeSlab).filter((r) => r.x1 > r.x0 && r.z1 > r.z0);
  let pondAt = null;
  if (pond && Number.isFinite(pond.x) && Number.isFinite(pond.rx) && Number.isFinite(pond.ry)) {
    pondAt = { x: pond.x, z: -pond.y, rx: pond.rx, rz: pond.ry };
  } else if (pond && Number.isFinite(pond.x) && Number.isFinite(pond.z) && Number.isFinite(pond.rx)) {
    pondAt = { x: pond.x, z: pond.z, rx: pond.rx, rz: pond.rz ?? pond.ry };
  }
  const half = Math.max(0.001, slabRamp) / 2;

  /** Signed distance inside the union of cobble slabs (Chebyshev box distance, positive inside). */
  function slabDistance(x, z) {
    let d = -Infinity;
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      const s = Math.min(x - r.x0, r.x1 - x, z - r.z0, r.z1 - z);
      if (s > d) d = s;
    }
    return d;
  }
  function slabBlend(x, z) {
    if (!rects.length) return 0;
    const d = slabDistance(x, z);
    if (d <= -half) return 0;
    if (d >= half) return 1;
    return smooth((d + half) / (2 * half));
  }
  function inSlab(x, z) {
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return true;
    }
    return false;
  }
  function inPond(x, z) {
    if (!pondAt) return false;
    const q = ((x - pondAt.x) / pondAt.rx) ** 2 + ((z - pondAt.z) / pondAt.rz) ** 2;
    return q < 1;
  }
  function height(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return snowY;
    const base = snowY + (slabY - snowY) * slabBlend(x, z);
    if (!pondAt) return base;
    const q = ((x - pondAt.x) / pondAt.rx) ** 2 + ((z - pondAt.z) / pondAt.rz) ** 2;
    if (!(q < 1)) return base;
    const dRim = (1 - Math.sqrt(q)) * Math.min(pondAt.rx, pondAt.rz);
    const k = smooth(dRim / Math.max(0.001, iceRamp));
    return base + (iceTop - base) * k;
  }
  return { height, groundY: height, slabBlend, slabDistance, inSlab, inPond, slabs: rects, pond: pondAt, slabY, snowY, iceTop, slabRamp, iceRamp };
}

const isSnowMaterial = (m) => {
  if (!m) return false;
  const mats = Array.isArray(m) ? m : [m];
  if (!mats.length) return false;
  return mats.every((mat) => {
    const c = mat.color;
    if (!c) return false;
    return c.r >= 0.72 && c.g >= 0.72 && c.b >= 0.72;
  });
};

function visibleInTree(o, root) {
  for (let p = o; p; p = p.parent) {
    if (!p.visible) return false;
    if (p === root) break;
  }
  return true;
}

/**
 * Identify a pure snow-pile cluster: direct standing prop children of the happenings group whose visible meshes are
 * all snow-white spheres (one pile = 6 spheres; a blizzard drift group = 3 piles). Mixed props (wheelbarrow with a
 * load, branch with a snow cap) fail the pure-sphere test and are handled by their own keep-out.
 */
function snowPileCluster(o, root) {
  if (!o || o.isMesh) return null;
  let meshes = 0, minY = Infinity, maxY = -Infinity, sx = 0, sz = 0;
  let pure = true;
  o.traverse((m) => {
    if (m === o) return;
    if (!m.isMesh) return;
    if (m.geometry?.type !== 'SphereGeometry' || !isSnowMaterial(m.material)) { pure = false; return; }
    meshes++;
    sx = Math.max(sx, m.scale.x); sz = Math.max(sz, m.scale.z);
  });
  if (!pure || meshes < 5) return null;
  const box = new THREE.Box3().setFromObject(o);
  if (box.isEmpty() || !Number.isFinite(box.min.x + box.max.x + box.min.z + box.max.z + box.max.y)) return null;
  minY = box.min.y; maxY = box.max.y;
  return { box, meshes, minY, maxY };
}

/**
 * Live blockers for large existing / temporary snow piles mounted by happenings or the damage ledger.
 * Uses true world-space bounds (parent yaw/offset/scale included), adds/removes hard circle obstacles in step
 * with the prop lifecycle, and invalidates World's navigation grid whenever the set or its footprint changes.
 */
export function makeTerrainObstacles({ root, obstacles, world = null, groundY = SNOW_Y, minHeight = 0.18, minRadius = 0.38, minMeshes = 5, radiusScale = 0.46, maxRadius = 0.9, walkableMaxHeight = 0 } = {}) {
  const entries = new Map();
  let timer = 0, rootEl = null;
  const findRoot = () => rootEl || (rootEl = root?.children?.find((c) => c.name === 'happenings') || null);
  const invalidate = () => { world?.invalidateNav?.(); };
  const removeEntry = (node, rec) => {
    const i = obstacles.indexOf(rec.ob);
    if (i >= 0) obstacles.splice(i, 1);
    entries.delete(node);
    invalidate();
  };
  function update(dt = 0) {
    timer += dt;
    const r = findRoot();
    if (!r) return;
    if (!r.children.length && !entries.size) return;
    const live = new Set();
    for (const child of r.children) {
      if (!child.userData.snowPile && !child.children.some(c => c.userData.snowPile)) continue;
      if (!visibleInTree(child, r)) continue;
      child.updateWorldMatrix(true, true);
      const sig = snowPileCluster(child, r);
      if (!sig) continue;
      const { box } = sig;
      const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
      const gy = typeof groundY === 'function' ? groundY(cx, cz) : groundY;
      const hgt = sig.maxY - Math.max(gy, sig.minY);
      const width = box.max.x - box.min.x, depth = box.max.z - box.min.z;
      const visualR = Math.max(width, depth) / 2;
      if (sig.meshes < minMeshes || hgt < minHeight || visualR < minRadius) continue;
      // Tall piles stay hard obstacles; low/medium piles can be walked over as raised snow floor.
      const rad = Math.min(maxRadius, Math.max(0.32, visualR * radiusScale));
      const soft = walkableMaxHeight > 0 && hgt <= walkableMaxHeight;
      live.add(child);
      const rec = entries.get(child);
      if (!rec) {
        const ob = { type: 'circle', name: 'snowPile', x: cx, z: cz, r: rad, terrain: true, ...(soft ? { soft: true } : {}) };
        obstacles.push(ob);
        entries.set(child, { ob, x: cx, z: cz, r: rad, hgt, visualR });
        invalidate();
      } else {
        const moved = Math.hypot(rec.x - cx, rec.z - cz) > 0.04 || Math.abs(rec.r - rad) > 0.04;
        rec.ob.x = cx; rec.ob.z = cz; rec.ob.r = rad;
        if (soft) rec.ob.soft = true; else delete rec.ob.soft;
        rec.x = cx; rec.z = cz; rec.r = rad; rec.hgt = hgt; rec.visualR = visualR;
        if (moved) { rec.ob.step = (rec.ob.step || 0) + 1; invalidate(); }
      }
    }
    for (const [node, rec] of [...entries]) if (!live.has(node) || !node.parent) removeEntry(node, rec);
  }
  function pileHeightAt(x, z) {
    if (!entries.size) return 0;
    let best = 0;
    for (const rec of entries.values()) {
      const vr = Math.max(0.4, rec.visualR || rec.r);
      const d = Math.hypot(x - rec.x, z - rec.z);
      if (d >= vr) continue;
      const h = Math.min(0.42, (rec.hgt || 0.25) * 0.72) * smooth(1 - d / vr);
      if (h > best) best = h;
    }
    return best;
  }
  function dispose() {
    for (const [node, rec] of [...entries]) removeEntry(node, rec);
  }
  return { update, dispose, entries, pileHeightAt, count: () => entries.size };
}
