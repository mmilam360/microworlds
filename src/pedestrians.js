// Pedestrian sense: how a villager reads the people around them and bends their walk so nobody is ever walked through.
// Pure functions (no scene, no clock): src/brain.js feeds them positions + measured velocities, tests/pedestrians.test.js drives them
// in a tiny simulator. The idea is what a person actually does: look ahead a few seconds, see who will be in the way, drift a
// little to one side EARLY (keeping right, so two people meeting both give a little), and ease off when there is no room.
//
// Handedness (the world is +x right on screen, +z toward the camera, yaw 0 faces +z, a positive yaw turns LEFT): a smaller yaw
// is a turn to the right, which is where oncoming people are passed.

export const HORIZON = 3.6;                       // seconds a person looks ahead for trouble
const OFFS = [0, -0.14, 0.14, -0.3, 0.3, -0.5, 0.5, -0.75, 0.75, -1.05, 1.05, -1.4, 1.4];
const SPEEDS = [1, 0.72, 0.45, 0.14];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Room a person wants around themselves (centre to centre) on top of both body radii: arm's length for walkers, a bit more
 *  for someone standing still (who might turn, gesture or step), a bit less when a body is already close and hemmed in. */
export function comfort(peer) { return peer.moving ? 0.34 : 0.42; }

/**
 * @param me       { x, z, speed, r, pri, prevOff }
 * @param goalYaw  heading toward where I am going
 * @param peers    [{ x, z, vx, vz, r, moving, pri }]  people I can see (the caller filters by line of sight / field of view)
 * @returns { off, speedF, conflict, worst }  off = radians to add to goalYaw (smoothed by the caller), speedF in (0,1],
 *          conflict = the first predicted close pass at my current heading ({ i, tc, dmin }) or null.
 */
export function planAvoid(me, goalYaw, peers, { horizon = HORIZON } = {}) {
  const score = (ψ, sf, detail) => {
    const vx = Math.sin(ψ) * me.speed * sf, vz = Math.cos(ψ) * me.speed * sf;
    let pen = 0, worst = null;
    for (let i = 0; i < peers.length; i++) {
      const pr = peers[i], rx = pr.x - me.x, rz = pr.z - me.z, wx = pr.vx - vx, wz = pr.vz - vz, w2 = wx * wx + wz * wz;
      const tc = w2 > 1e-4 ? clamp(-(rx * wx + rz * wz) / w2, 0, horizon) : 0;
      const dmin = Math.hypot(rx + wx * tc, rz + wz * tc), D = me.r + pr.r + comfort(pr);
      if (dmin < D) {
        const deep = (D - dmin) / D, soon = 1 - 0.65 * (tc / horizon);
        pen += deep * soon * 5;
        if (detail && (!worst || tc < worst.tc)) worst = { i, tc, dmin, D };
      }
    }
    return detail ? { pen, worst } : pen;
  };
  const base = score(goalYaw, 1, true);
  if (base.pen <= 0) return { off: 0, speedF: 1, conflict: null, worst: null };
  // am I the one who gives way? the lower priority of any two people in conflict eases off, the other holds their pace
  const rival = base.worst ? peers[base.worst.i] : null;
  const junior = !rival || me.pri < rival.pri;
  const slowCost = junior ? 0.4 : 1.5;
  let best = null;
  for (const off of OFFS) for (const sf of SPEEDS) {
    const pen = score(goalYaw + off, sf);
    const cost = pen + Math.abs(off) * 0.8 + (1 - sf) * slowCost + Math.abs(off - me.prevOff) * 0.5 + (off > 0 ? 0.06 : 0);
    if (!best || cost < best.cost) best = { cost, off, sf };
  }
  return { off: best.off, speedF: best.sf, conflict: base.worst, worst: base.worst };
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
