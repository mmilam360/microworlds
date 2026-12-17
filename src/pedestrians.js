// Pedestrian sense: how a villager reads the people and obstacles around them and bends their walk so nobody is ever walked through.
// Pure functions (no scene, no clock): src/brain.js feeds them positions + measured velocities, tests/pedestrians.test.js drives them
// in a tiny simulator. The idea is what a person actually does: look ahead a few seconds, see who or what will be in the way, drift a
// little to one side EARLY (keeping right, so two people meeting both give a little), and ease off when there is no room.
//
// Static obstacles (walls, crates, trees) are different from people: slowing down does not make a wall go away, so the lookahead for
// them is geometric along the direction of travel and only steering bends the path around. Only a near-goal corridor relaxes the
// clearance so walking up to a seat, doorway or spot beside a wall is never compromised.
//
// Handedness (the world is +x right on screen, +z toward the camera, yaw 0 faces +z, a positive yaw turns LEFT): a smaller yaw
// is a turn to the right, which is where oncoming people are passed.

export const HORIZON = 3.6;                       // seconds a person looks ahead for trouble
const OFFS = [0, -0.14, 0.14, -0.3, 0.3, -0.5, 0.5, -0.75, 0.75, -1.05, 1.05, -1.4, 1.4, -1.57, 1.57];
const SPEEDS = [1, 0.72, 0.45, 0.14];
const STATIC_MIN_CLEAR = 0.05;                     // clearance allowed right at the destination (free spots themselves are clear of solids)
const GOAL_FADE_RADIUS = 0.8;                      // how close to the goal an obstacle clearance relaxes to purposeful-approach clearance
const PEER_SQRT = 0.6;                             // shallow predicted conflicts still steer early instead of becoming last-moment dodges
const OBST_SQRT = 1.4;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Room a person wants around themselves (centre to centre) on top of both body radii: arm's length for walkers, a bit more
 *  for someone standing still (who might turn, gesture or step), a bit less when a body is already close and hemmed in. */
export function comfort(peer) { return peer.moving ? 0.34 : 0.42; }

/** Squared distance from a point to an axis-aligned obstacle rectangle. */
function rectD2(x, z, o) {
  const dx = x < o.x0 ? o.x0 - x : x > o.x1 ? x - o.x1 : 0;
  const dz = z < o.z0 ? o.z0 - z : z > o.z1 ? z - o.z1 : 0;
  return dx * dx + dz * dz;
}

/** Closest approach of the moving point p + v*t (t in [0, T]) to an axis-aligned rectangle: { d, t }.
 *  The distance squared is quadratic on each interval split by the four face-crossing times, so its minimum is found exactly
 *  from the endpoints, the face crossings and the projections onto the four corners without any sampling or allocations. */
function segRectClosest(px, pz, vx, vz, T, o) {
  let bestD2 = Infinity, bestT = 0;
  const evalT = (t) => {
    if (t < 0) t = 0; else if (t > T) t = T;
    const d2 = rectD2(px + vx * t, pz + vz * t, o);
    if (d2 < bestD2 - 1e-12 || (Math.abs(d2 - bestD2) <= 1e-12 && t < bestT)) { bestD2 = d2; bestT = t; }
  };
  evalT(0); evalT(T);
  if (vx !== 0) {
    let t = (o.x0 - px) / vx; if (t > 0 && t < T) evalT(t);
    t = (o.x1 - px) / vx; if (t > 0 && t < T) evalT(t);
  }
  if (vz !== 0) {
    let t = (o.z0 - pz) / vz; if (t > 0 && t < T) evalT(t);
    t = (o.z1 - pz) / vz; if (t > 0 && t < T) evalT(t);
  }
  const vv = vx * vx + vz * vz;
  if (vv > 1e-12) {
    for (let ix = 0; ix < 2; ix++) {
      const cx = ix ? o.x1 : o.x0;
      for (let iz = 0; iz < 2; iz++) {
        const cz = iz ? o.z1 : o.z0;
        const t = ((cx - px) * vx + (cz - pz) * vz) / vv;
        if (t > 0 && t < T) evalT(t);
      }
    }
  }
  return { d: Math.sqrt(bestD2), t: bestT };
}

/** Risk from other people for one candidate heading + speed factor. Returns a number, or { pen, worst } when detail is set. */
function peerRisk(me, psi, sf, peers, horizon, detail = false) {
  const sp = me.speed * sf, vx = Math.sin(psi) * sp, vz = Math.cos(psi) * sp;
  let pen = 0, worst = null;
  for (let i = 0; i < peers.length; i++) {
    const pr = peers[i], rx = pr.x - me.x, rz = pr.z - me.z, wx = pr.vx - vx, wz = pr.vz - vz, w2 = wx * wx + wz * wz;
    const tc = w2 > 1e-4 ? clamp(-(rx * wx + rz * wz) / w2, 0, horizon) : 0;
    const dmin = Math.hypot(rx + wx * tc, rz + wz * tc), D = me.r + pr.r + comfort(pr);
    if (dmin < D) {
      const deep = (D - dmin) / D, soon = 1 - 0.65 * (tc / horizon);
      pen += (deep * 5 + Math.sqrt(deep) * PEER_SQRT) * soon;
      if (detail && (!worst || tc < worst.tc)) worst = { i, tc, dmin, D, kind: 'peer' };
    }
  }
  return detail ? { pen, worst } : pen;
}

/** Risk from static obstacles for one candidate heading. Geometric path length is independent of speed factor (yielding to a wall
 *  is useless, only steering helps) and stops at the goal so an obstacle beyond a nearby destination does not deflect arrival. */
function obstacleRisk(me, psi, obstacles, goal, goalDist, horizon, detail = false) {
  const speed = me.speed > 0.05 ? me.speed : 0.05;
  const L = goalDist != null ? Math.min(horizon * speed, Math.max(0, goalDist)) : horizon * speed;
  if (L <= 1e-4) return detail ? { pen: 0, worst: null } : 0;
  const T = L / speed, vx = Math.sin(psi) * speed, vz = Math.cos(psi) * speed;
  const c0 = Math.max(0.5, me.r + 0.2);
  let pen = 0, worst = null;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i], isRect = o.type === 'rect';
    let d0;
    if (isRect) {
      d0 = Math.sqrt(rectD2(me.x, me.z, o));
      if (d0 > L + c0) continue;                                       // cannot get within clearance in the lookahead path
    } else {
      const dx0 = me.x - o.x, dz0 = me.z - o.z, dc0 = Math.hypot(dx0, dz0);
      d0 = dc0 - o.r;
      if (dc0 > o.r + c0 + L) continue;
    }
    let dmin, tc;
    if (isRect) {
      const r = segRectClosest(me.x, me.z, vx, vz, T, o);
      dmin = r.d; tc = r.t;
    } else {
      const rx = me.x - o.x, rz = me.z - o.z, vv = vx * vx + vz * vz;
      tc = vv > 1e-9 ? clamp(-(rx * vx + rz * vz) / vv, 0, T) : 0;
      dmin = Math.hypot(rx + vx * tc, rz + vz * tc) - o.r;
    }
    let c = c0;
    if (goal) {
      const dg = Math.hypot(me.x + vx * tc - goal.x, me.z + vz * tc - goal.z);
      if (dg < GOAL_FADE_RADIUS) {
        const u = 1 - dg / GOAL_FADE_RADIUS, sm = u * u * (3 - 2 * u);
        c = STATIC_MIN_CLEAR + (c0 - STATIC_MIN_CLEAR) * (1 - sm);
      }
    }
    // Ignore residual closeness we already had at the start if this path is parallel or moving away (no new collision risk).
    if (dmin < c - 1e-4 && dmin < d0 - 1e-3) {
      const deep = clamp((c - dmin) / c, 0, 1), soon = 1 - 0.65 * clamp(tc / horizon, 0, 1);
      pen += (deep * 5 + Math.sqrt(deep) * OBST_SQRT) * soon;
      if (detail && (!worst || tc < worst.tc)) worst = { i: -1, tc, dmin: Math.max(0, dmin), D: c, kind: 'obstacle', obstacle: o };
    }
  }
  return detail ? { pen, worst } : pen;
}

/**
 * @param me       { x, z, speed, r, pri, prevOff, prevSpeedF? }
 * @param goalYaw  heading toward where I am going
 * @param peers    [{ x, z, vx, vz, r, moving, pri }]  people I can see (the caller filters by line of sight / field of view)
 * @param opts     { horizon?, obstacles?, goal?: {x,z}, goalDist? }  obstacles are world shapes ({type:'circle',x,z,r} or
 *                 {type:'rect',x0,x1,z0,z1}); goal lets obstacle clearance relax only at the purposeful destination
 * @returns { off, speedF, conflict, worst }  off = radians to add to goalYaw (smoothed by the caller), speedF in (0,1],
 *          conflict = the first predicted close pass at my current heading ({ i, tc, dmin, kind, ... }) or null.
 */
export function planAvoid(me, goalYaw, peers, opts = {}) {
  const horizon = opts.horizon ?? HORIZON;
  const obstacles = opts.obstacles;
  const goal = opts.goal || null;
  let goalDist = opts.goalDist;
  if (goalDist == null && goal) goalDist = Math.hypot(goal.x - me.x, goal.z - me.z);
  if (goalDist != null && !(goalDist >= 0)) goalDist = null;
  const hasPeers = !!(peers && peers.length), hasObs = !!(obstacles && obstacles.length);
  if (!hasPeers && !hasObs) return { off: 0, speedF: 1, conflict: null, worst: null };

  let peerPen = 0, peerWorst = null;
  if (hasPeers) { const b = peerRisk(me, goalYaw, 1, peers, horizon, true); peerPen = b.pen; peerWorst = b.worst; }
  let obsPen = 0, obsWorst = null;
  if (hasObs) { const b = obstacleRisk(me, goalYaw, obstacles, goal, goalDist, horizon, true); obsPen = b.pen; obsWorst = b.worst; }
  if (peerPen + obsPen <= 0) return { off: 0, speedF: 1, conflict: null, worst: null };

  let conflict = peerWorst || obsWorst;
  if (peerWorst && obsWorst && obsWorst.tc < peerWorst.tc) conflict = obsWorst;
  const rival = peerWorst ? peers[peerWorst.i] : null;
  const junior = !rival || me.pri < rival.pri;                       // the lower priority of two people in conflict eases off
  const slowCost = junior ? 0.4 : 1.5;
  const prevOff = me.prevOff || 0;
  const prevSF = me.prevSpeedF;
  const sideCost = (off) => Math.abs(off) * 0.8 + (off > 0 ? 0.06 : 0);
  const changeCost = (off) => {
    const flip = (prevOff > 0.09 && off < -0.03) || (prevOff < -0.09 && off > 0.03);
    return Math.abs(off - prevOff) * 0.5 + (flip ? 0.55 : 0);        // stay on the side already chosen instead of mirror-bouncing
  };

  // Walls and prop obstacles need no speed cost: a static obstacle is not going to walk past while I wait. Pick the heading-only best.
  if (!hasPeers) {
    let best = null;
    for (let oi = 0; oi < OFFS.length; oi++) {
      const off = OFFS[oi];
      const pen = oi === 0 ? obsPen : obstacleRisk(me, goalYaw + off, obstacles, goal, goalDist, horizon, false);
      const cost = pen + sideCost(off) + changeCost(off);
      if (!best || cost < best.cost) best = { cost, off };
    }
    return { off: best.off, speedF: 1, conflict, worst: conflict };
  }

  const obsPens = hasObs ? new Array(OFFS.length) : null;
  if (hasObs) {
    obsPens[0] = obsPen;
    for (let oi = 1; oi < OFFS.length; oi++) obsPens[oi] = obstacleRisk(me, goalYaw + OFFS[oi], obstacles, goal, goalDist, horizon, false);
  }
  let best = null;
  for (let oi = 0; oi < OFFS.length; oi++) {
    const off = OFFS[oi], headingCost = (obsPens ? obsPens[oi] : 0) + sideCost(off) + changeCost(off);
    for (let si = 0; si < SPEEDS.length; si++) {
      const sf = SPEEDS[si];
      let cost = peerRisk(me, goalYaw + off, sf, peers, horizon) + headingCost + (1 - sf) * slowCost;
      if (prevSF != null) cost += Math.abs(sf - prevSF) * 0.12;
      if (!best || cost < best.cost) best = { cost, off, sf };
    }
  }
  return { off: best.off, speedF: best.sf, conflict, worst: conflict };
}

/** Who a person is looking at while walking or standing: the nearest person ahead who is close enough to matter (a walker coming
 *  toward them, or someone near their line). Returns the peer index or -1. `fx, fz` = which way I face. */
export function pickGaze(me, fx, fz, peers, range = 5) {
  let bi = -1, bd = 1e9;
  for (let i = 0; i < peers.length; i++) {
    const p = peers[i], rx = p.x - me.x, rz = p.z - me.z, d = Math.hypot(rx, rz);
    if (d > range || d < 0.05) continue;
    const ahead = (rx * fx + rz * fz) / d;
    if (ahead < 0.35) continue;                                           // outside the cone the eyes can follow
    const closing = -((p.vx - (me.vx || 0)) * rx + (p.vz - (me.vz || 0)) * rz) / d;   // > 0: coming together
    const interest = d - (p.moving ? 1.2 : 0) - clamp(closing, 0, 2) * 0.8;
    if (interest < bd) { bd = interest; bi = i; }
  }
  return bi;
}
