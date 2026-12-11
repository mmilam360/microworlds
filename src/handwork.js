// Hands on the work. Every activity uses two-bone arm IK (ch.reachAt) tailored to the actual physical tool & job:
//   - patAt / workAtPoint      : building walls, packing snow, general two-hand press
//   - paintStrokeAt / dipBrushAt: smooth vertical/horizontal facade strokes + crouch-and-dip into placed paint can
//   - hammerAt                 : off-hand braces timber while tool hand executes cock-back -> snap strike arc
//   - sawAt                    : off-hand steadies plank while tool hand drives rhythmic forward-back saw stroke
//   - twoHandShaftAt           : calibrated upper+lower shaft grip for snow shovel, push broom, rake, chimney brush
// All motion is deterministic from ch.t (no additional random draws in villager ticks).
import * as THREE from 'three';
const _toolDirection = new THREE.Vector3();
const _sweepBounds = new THREE.Box3();
function toolAim(ch, x, y, z) {
  const pose = ch._toolPose || (ch._toolPose = { t: 0, dir: new THREE.Vector3() });
  pose.t = ch.t; pose.dir.set(x, y, z).normalize();
}
function reachTool(ch, toolHand, offHand, lean, dir) {
  // handA is attached to handslotl. Tools must follow L; R braces or grips the shaft.
  ch.reachAt({ L: toolHand, R: offHand }, { lean });
  toolAim(ch, dir.x, dir.y, dir.z);
}

const _L = { x: 0, y: 0, z: 0 };
const _R = { x: 0, y: 0, z: 0 };

function basis(ch, at) {
  const P = ch.root.position;
  let fx = at.x - P.x, fz = at.z - P.z;
  const d = Math.hypot(fx, fz);
  if (d > 1e-4) { fx /= d; fz /= d; }
  else { const y = ch.root.rotation.y || 0; fx = Math.sin(y); fz = Math.cos(y); }
  // Character-left vector (+X in local frame when facing +Z): (-fz, fx) in XZ? Wait:
  // In Three.js right-handed Y-up: fwd = (sin y, 0, cos y), up = (0, 1, 0), left = up × fwd = (cos y, 0, -sin y) = (fz, 0, -fx)!
  return { P, fx, fz, lx: fz, lz: -fx, d };
}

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

/** Controlled painting brush strokes (vertical or horizontal) across a facade, door, or fence. */
export function paintStrokeAt(ch, at, { rate = 3.2, spanY = 0.24, spanX = 0.18, lean = 0.22, mode = 'vertical' } = {}) {
  const { P, fx, fz, lx, lz } = basis(ch, at);
  const ph = ch.t * rate;
  const s1 = Math.sin(ph), s2 = Math.sin(ph * 0.43);
  const offY = mode === 'horizontal' ? s2 * spanY * 0.45 : s1 * spanY;
  const offX = mode === 'horizontal' ? s1 * spanX : s2 * spanX * 0.55;
  // Tool hand (handA = R on KayKit arm array [L, R]) paints smoothly across the wall; off-hand rests braced
  const reachDist = Math.min(0.62, Math.max(0.32, Math.hypot(at.x - P.x, at.z - P.z) - 0.14));
  const wx = P.x + fx * reachDist, wz = P.z + fz * reachDist;
  const baseY = Math.max(P.y + 0.45, Math.min(P.y + 1.45, at.y));
  _R.x = wx + lx * (-0.08 + offX);
  _R.y = baseY + offY;
  _R.z = wz + lz * (-0.08 + offX);
  // Off-hand braces lightly toward wall/hip
  _L.x = P.x + fx * 0.28 + lx * 0.22;
  _L.y = P.y + 0.72 + s2 * 0.03;
  _L.z = P.z + fz * 0.28 + lz * 0.22;
  reachTool(ch, _R, _L, lean, _toolDirection.set(fx, 0, fz));
}

/** Reach down to dip a paintbrush directly into the top of a placed paint_can. */
export function dipBrushAt(ch, canPt, { rate = 4.2, lean = 0.48 } = {}) {
  const { P, fx, fz, lx, lz } = basis(ch, canPt);
  const bob = Math.sin(ch.t * rate) * 0.045;
  _R.x = canPt.x;
  _R.y = (canPt.y ?? P.y) + 0.54 + bob;
  _R.z = canPt.z;
  _L.x = P.x + fx * 0.26 + lx * 0.20;
  _L.y = P.y + 0.52;
  _L.z = P.z + fz * 0.26 + lz * 0.20;
  reachTool(ch, _R, _L, lean, _toolDirection.set(0, -1, 0));
}

/** Real carpentry hammer swing: off-hand steadies work while hammer hand lifts smoothly and snaps down onto impact. */
export function hammerAt(ch, at, { rate = 5.4, amp = 0.24, lean = 0.30, onStrike = null } = {}) {
  const { P, fx, fz, lx, lz } = basis(ch, at);
  const cyc = (ch.t * rate) % (Math.PI * 2);
  // Asymmetric swing: slow raise (0..4.2 rad), crisp fast strike (4.2..6.28 rad)
  const lift = cyc < 4.2 ? Math.sin((cyc / 4.2) * Math.PI * 0.5) : Math.max(0, Math.cos(((cyc - 4.2) / (Math.PI * 2 - 4.2)) * Math.PI * 0.5));
  const impact = lift < 0.08;
  const reachDist = Math.min(0.60, Math.max(0.28, Math.hypot(at.x - P.x, at.z - P.z) - 0.06));
  const wx = P.x + fx * reachDist, wz = P.z + fz * reachDist;
  const baseY = Math.max(P.y + 0.30, Math.min(P.y + 1.40, at.y));
  _R.x = wx - fx * lift * 0.16 - lx * 0.05;
  _R.y = baseY + lift * amp;
  _R.z = wz - fz * lift * 0.16 - lz * 0.05;
  // Left hand steadies the nail/plank right next to the strike point
  _L.x = wx + lx * 0.16;
  _L.y = baseY - 0.02;
  _L.z = wz + lz * 0.16;
  reachTool(ch, _R, _L, lean + (1 - lift) * 0.08, _toolDirection.set(fx * (1 - lift * 0.6), lift * 1.5, fz * (1 - lift * 0.6)));
  if (onStrike) {
    if (impact && !ch._hwStrikeLatch) { ch._hwStrikeLatch = true; onStrike(at); }
    else if (!impact && lift > 0.35) ch._hwStrikeLatch = false;
  }
}

/** Real hand-saw stroke: left hand clamps the plank while right hand drives back-and-forth cutting motion. */
export function sawAt(ch, at, { rate = 6.5, stroke = 0.22, lean = 0.38, onPush = null } = {}) {
  const { P, fx, fz, lx, lz } = basis(ch, at);
  const s = Math.sin(ch.t * rate);
  const reachDist = Math.min(0.56, Math.max(0.28, Math.hypot(at.x - P.x, at.z - P.z) - 0.08));
  const wx = P.x + fx * reachDist, wz = P.z + fz * reachDist;
  const baseY = Math.max(P.y + 0.32, Math.min(P.y + 1.15, at.y));
  _R.x = wx + fx * (s * stroke) - lx * 0.06;
  _R.y = baseY - s * 0.05;
  _R.z = wz + fz * (s * stroke) - lz * 0.06;
  _L.x = wx + lx * 0.18;
  _L.y = baseY + 0.02;
  _L.z = wz + lz * 0.18;
  reachTool(ch, _R, _L, lean + s * 0.05, _toolDirection.set(fx, -0.10, fz));
  if (onPush) {
    if (s > 0.82 && !ch._hwPushLatch) { ch._hwPushLatch = true; onPush(at); }
    else if (s < 0.0) ch._hwPushLatch = false;
  }
}

/** Two-handed long-shaft tool motion (snow_shovel, push_broom, garden_rake, chimney_brush). */
export function twoHandShaftAt(ch, at, { rate = 3.8, mode = 'shovel', lean = 0.36, onScoop = null } = {}) {
  const { P, fx, fz, lx, lz } = basis(ch, at);
  const ph = ch.t * rate;
  const s = Math.sin(ph), c = Math.cos(ph);
  if (mode === 'chimney') {
    // Up-and-down vertical flue thrust with both hands stacked along the sweep rod
    const bob = s * 0.20;
    _R.x = P.x + fx * 0.36 - lx * 0.04; _R.y = P.y + 1.05 + bob; _R.z = P.z + fz * 0.36 - lz * 0.04;
    _L.x = P.x + fx * 0.34 + lx * 0.06; _L.y = P.y + 0.78 + bob; _L.z = P.z + fz * 0.34 + lz * 0.06;
    reachTool(ch, _R, _L, 0.10, _toolDirection.set(0, 1, 0));
  } else if (mode === 'sweep') {
    // The generic sweep gesture is a combat slice that twists the whole torso. Let this
    // grounded two-hand solver supply the work motion over a quiet, reachable base pose.
    if (ch.pose === 'sweep') ch.pose = 'idle';
    // Keep the upper grip over its own shoulder and the lower grip forward on the shaft.
    // Crossing the short arms clamped both hands to one vertical line and buried the bristles.
    const lat = s * 0.06, upperForward = ch.kid ? 0 : 0.06, lowerForward = ch.kid ? 0.16 : 0.24;
    // Different cast rigs have different shoulder/arm lengths. Correct the lower HAND target
    // from observed bristle contact, rather than moving/scaling the tool away from its grip.
    let contactLift = 0;
    if (ch.item?.userData.propName === 'push_broom' && !ch.item.userData.glide) {
      let contact = ch._broomContact;
      if (!contact || contact.uuid !== ch.item.uuid) contact = ch._broomContact = { uuid: ch.item.uuid, t: ch.t, lift: 0 };
      const dt = Math.max(0, Math.min(0.1, ch.t - contact.t)); contact.t = ch.t;
      const error = _sweepBounds.setFromObject(ch.item).min.y - P.y;
      contact.lift = Math.max(-0.35, Math.min(0.35, contact.lift - error * 1.8 * dt));
      contactLift = contact.lift;
    }
    _R.x = P.x + fx * upperForward + lx * (0.10 + lat); _R.y = P.y + 0.71; _R.z = P.z + fz * upperForward + lz * (0.10 + lat);
    _L.x = P.x + fx * lowerForward + lx * (-0.02 + lat); _L.y = P.y + 0.57 + contactLift; _L.z = P.z + fz * lowerForward + lz * (-0.02 + lat);
    reachTool(ch, _R, _L, Math.min(lean, 0.30), _toolDirection.set(fx, -1, fz));
  } else if (mode === 'rake') {
    // Lateral push-broom / pull-rake arc across the cobbles
    const lat = s * 0.28, push = mode === 'rake' ? -c * 0.12 : c * 0.08;
    _R.x = P.x + fx * (0.28 + push) + lx * (-0.06 + lat * 0.6); _R.y = P.y + 0.84; _R.z = P.z + fz * (0.28 + push) + lz * (-0.06 + lat * 0.6);
    _L.x = P.x + fx * (0.46 + push) + lx * (0.08 + lat);        _L.y = P.y + 0.60; _L.z = P.z + fz * (0.46 + push) + lz * (0.08 + lat);
    reachTool(ch, _R, _L, lean, _toolDirection.set(fx, -1, fz));
  } else {
    // Snow shovel: push low into drift -> lift & toss aside!
    const push = Math.max(0, s) * 0.22;
    const toss = Math.max(0, -s) * 0.26;
    const side = Math.max(0, -s) * 0.24;
    _R.x = P.x + fx * (0.26 + push) - lx * (0.06 + side * 0.5); _R.y = P.y + 0.78 + toss * 0.8; _R.z = P.z + fz * (0.26 + push) - lz * (0.06 + side * 0.5);
    _L.x = P.x + fx * (0.46 + push) + lx * (0.10 - side);       _L.y = P.y + 0.52 + toss;       _L.z = P.z + fz * (0.46 + push) + lz * (0.10 - side);
    reachTool(ch, _R, _L, lean + Math.max(0, s) * 0.10, _toolDirection.set(fx, -1, fz));
  }
  if (onScoop) {
    if (s < -0.78 && !ch._hwScoopLatch) { ch._hwScoopLatch = true; onScoop(at); }
    else if (s > 0.1) ch._hwScoopLatch = false;
  }
}
