// Hands on the work. A villager building something no longer waves near it: the arms are solved onto a point on the
// surface of whatever is being worked (a rolled snowball, the snow person, a wall going up, a sapling's soil), with a small
// alternating press so it reads as packing / hammering. The rig keeps the pose only while this is called every frame.
/** Pat/pack the surface of a round thing. `center` = {x, z}; r = surface radius at the working height; y = working height. */
export function patAt(ch, center, { r = 0.5, y = 0.6, rate = 5.5, amp = 0.05, lean = 0.34, spread = 0.13, lift = 0.015 } = {}) {
  const P = ch.root.position, dx = P.x - center.x, dz = P.z - center.z, d = Math.hypot(dx, dz) || 1, nx = dx / d, nz = dz / d;
  ch.reachAt({ x: center.x + nx * (r + amp), y, z: center.z + nz * (r + amp) }, { spread, lean, pat: { dir: { x: -nx, z: -nz }, amp, rate, lift } });
}
/** Shuffle in toward something until a hand can reach it (a slow step, not a walk): stops `stand` units from its centre. */
export function shuffleToward(ch, center, dt, stand = 1.1, speed = 0.4) {
  const P = ch.root.position, dx = P.x - center.x, dz = P.z - center.z, d = Math.hypot(dx, dz);
  if (d <= stand + 0.02) return;
  const k = Math.min(dt * speed, d - stand) / d; P.x -= dx * k; P.z -= dz * k;
}
/** Work at a fixed point (a wall, soil) from where the person is standing: the press goes straight toward it. */
export function workAtPoint(ch, at, { rate = 6, amp = 0.05, lean = 0.34, spread = 0.12, lift = 0.02 } = {}) {
  const P = ch.root.position, dx = at.x - P.x, dz = at.z - P.z, d = Math.hypot(dx, dz) || 1;
  ch.reachAt({ x: at.x - (dx / d) * amp, y: at.y, z: at.z - (dz / d) * amp }, { spread, lean, pat: { dir: { x: dx / d, z: dz / d }, amp, rate, lift } });
}
