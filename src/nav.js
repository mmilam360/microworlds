// Grid routing for a town with real streets: people walk AROUND a house, along the street, between two stalls, instead of heading straight
// for where they are going and giving up against the first wall. Pure data in, points out (unit-tested in tests/nav.test.js).
//
//   buildGrid(bounds, obstacles)   -> blocked-cell grid, obstacles grown by the body radius R
//   findPath(grid, a, b)           -> intermediate points between a and b ([] when the straight line is clear), or null when there is no way
//   planRoute(grid, from, wps)     -> wps with {detour:true} points spliced in where a leg needed one (task waypoints keep their own fields)
const CELL = 0.5, R = 0.4;

export function buildGrid(bounds, obstacles) {
  const x0 = bounds.minX, z0 = bounds.minZ, nx = Math.ceil((bounds.maxX - x0) / CELL) + 1, nz = Math.ceil((bounds.maxZ - z0) / CELL) + 1;
  const blocked = new Uint8Array(nx * nz);
  for (const o of obstacles) {
    const rx0 = o.type === 'rect' ? o.x0 - R : o.x - o.r - R, rx1 = o.type === 'rect' ? o.x1 + R : o.x + o.r + R, rz0 = o.type === 'rect' ? o.z0 - R : o.z - o.r - R, rz1 = o.type === 'rect' ? o.z1 + R : o.z + o.r + R;
    const i0 = Math.max(0, Math.floor((rx0 - x0) / CELL)), i1 = Math.min(nx - 1, Math.ceil((rx1 - x0) / CELL)), j0 = Math.max(0, Math.floor((rz0 - z0) / CELL)), j1 = Math.min(nz - 1, Math.ceil((rz1 - z0) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = x0 + i * CELL, z = z0 + j * CELL;
      if (o.type === 'rect' ? (x > o.x0 - R && x < o.x1 + R && z > o.z0 - R && z < o.z1 + R) : Math.hypot(x - o.x, z - o.z) < o.r + R) blocked[j * nx + i] = 1;
    }
  }
  return { x0, z0, nx, nz, blocked, bounds };
}

const inside = (g, p) => p.x >= g.bounds.minX && p.x <= g.bounds.maxX && p.z >= g.bounds.minZ && p.z <= g.bounds.maxZ;
const cellOf = (g, p) => [Math.min(g.nx - 1, Math.max(0, Math.round((p.x - g.x0) / CELL))), Math.min(g.nz - 1, Math.max(0, Math.round((p.z - g.z0) / CELL)))];
const pt = (g, i, j) => ({ x: g.x0 + i * CELL, z: g.z0 + j * CELL });

/** Is the straight line a -> b clear of blocked cells? */
export function lineClear(g, a, b) {
  const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(d / (CELL * 0.5)));
  for (let k = 0; k <= n; k++) {
    const t = k / n, [i, j] = cellOf(g, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    if (g.blocked[j * g.nx + i]) return false;
  }
  return true;
}

function nearestFree(g, i, j) {
  if (!g.blocked[j * g.nx + i]) return [i, j];
  for (let r = 1; r <= 6; r++) {
    let best = null, bd = 1e9;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= g.nx || jj >= g.nz || g.blocked[jj * g.nx + ii]) continue;
      const d = di * di + dj * dj; if (d < bd) { bd = d; best = [ii, jj]; }
    }
    if (best) return best;
  }
  return null;
}

/** Douglas-Peucker on a path of points, but never through a wall: a span is only dropped if the straight line really is clear. */
function simplify(g, pts, tol) {
  if (pts.length < 3) return pts;
  const a = pts[0], b = pts[pts.length - 1]; let worst = -1, wi = 0;
  const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
  for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs((pts[i].x - a.x) * dz - (pts[i].z - a.z) * dx) / L; if (d > worst) { worst = d; wi = i; } }
  if (worst <= tol && lineClear(g, a, b)) return [a, b];
  const left = simplify(g, pts.slice(0, wi + 1), tol), right = simplify(g, pts.slice(wi), tol);
  return [...left.slice(0, -1), ...right];
}

/** opt.trample(x, z) -> 0..1 makes worn snow cheaper to cross: on long legs people lean toward the paths that already exist. */
export function findPath(g, a, b, opt = {}) {
  const tr = opt.trample, far = Math.hypot(b.x - a.x, b.z - a.z) > 9;
  if (!(tr && far) && lineClear(g, a, b)) return [];
  const s = nearestFree(g, ...cellOf(g, a)), e = nearestFree(g, ...cellOf(g, b)); if (!s || !e) return null;
  const nx = g.nx, N = g.nx * g.nz, G = new Float32Array(N).fill(1e9), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const heap = [], push = (id, f) => { heap.push([f, id]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  const sid = s[1] * nx + s[0], eid = e[1] * nx + e[0], ex = e[0], ez = e[1];
  const hk = tr ? 0.66 : 1;                                                    // with worn snow a step can cost down to 0.66: keep the guess honest or the search never leaves the straight line
  const h = (i, j) => { const dx = Math.abs(i - ex), dz = Math.abs(j - ez); return ((dx + dz) + (1.4142 - 2) * Math.min(dx, dz)) * hk; };
  G[sid] = 0; push(sid, h(s[0], s[1]));
  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
  let found = false, guard = 0;
  while (heap.length && guard++ < 60000) {
    const [, id] = pop(); if (closed[id]) continue; closed[id] = 1;
    if (id === eid) { found = true; break; }
    const i = id % nx, j = (id / nx) | 0;
    for (const [di, dj, c] of DIRS) {
      const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= nx || jj >= g.nz) continue;
      const nid = jj * nx + ii; if (g.blocked[nid] || closed[nid]) continue;
      if (di && dj && (g.blocked[j * nx + ii] || g.blocked[jj * nx + i])) continue;                 // no cutting a corner
      const ng = G[id] + c * (tr ? 1 - 0.34 * tr(g.x0 + ii * CELL, g.z0 + jj * CELL) : 1); if (ng < G[nid]) { G[nid] = ng; from[nid] = id; push(nid, ng + h(ii, jj)); }
    }
  }
  if (!found) return null;
  const cells = []; for (let id = eid; id !== -1; id = from[id]) cells.push(pt(g, id % nx, (id / nx) | 0)); cells.reverse();
  if (tr && far) { const sp = simplify(g, [a, ...cells, b], 0.75); return sp.slice(1, -1).map((p) => ({ x: p.x, z: p.z })); }   // keep the bends that follow the worn paths
  // string-pull: keep only the corners (walk to the farthest point we can still see)
  const pts = [a, ...cells, b], out = []; let k = 0;
  while (k < pts.length - 1) {
    let far = k + 1; for (let m = pts.length - 1; m > k + 1; m--) if (lineClear(g, pts[k], pts[m])) { far = m; break; }
    if (far < pts.length - 1) out.push({ x: pts[far].x, z: pts[far].z });
    k = far;
  }
  return out;
}

/** Splice routing points into a waypoint list. Legs that start or end outside the walkable floor (the gates) or explicit doorway legs are left alone. */
export function planRoute(g, from, wps, opt) {
  const out = []; let prev = { x: from.x, z: from.z };
  for (const wp of wps) {
    if (!wp.gate && !wp.detour && !wp.doorLeg && inside(g, prev) && inside(g, wp)) { const mid = findPath(g, prev, wp, opt); if (mid) for (const q of mid) out.push({ x: q.x, z: q.z, detour: true }); }
    out.push(wp); prev = wp;
  }
  return out;
}

/** Nearest-point projection onto the union of the main walkable slab and any off-slab walkway corridors.
 *  Inside the main slab, bd === 0 so walkway aprons never snap villagers sideways; outside the slab,
 *  choosing the closest clamped point guarantees continuous motion with zero boundary teleportation. */
export function clampToWalkable(p, rad, b, walkways) {
  const cl = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  let bx = cl(p.x, b.minX + rad, b.maxX - rad), bz = cl(p.z, b.minZ + rad, b.maxZ - rad);
  let bd = (bx - p.x) ** 2 + (bz - p.z) ** 2;
  if (bd > 0 && walkways) {
    for (const r of walkways) {
      const cx = cl(p.x, r.x0 + rad, r.x1 - rad), cz = cl(p.z, r.z0 + rad, r.z1 - rad);
      const cd = (cx - p.x) ** 2 + (cz - p.z) ** 2;
      if (cd < bd) { bd = cd; bx = cx; bz = cz; }
    }
  }
  p.x = bx; p.z = bz;
  return p;
}
