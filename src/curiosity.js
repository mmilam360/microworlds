// CURIOSITY - small, variable spectator interest for public play (e.g. kickabout).
//
// Reuses the proven onlooker patterns from the rescue crowd and wildlife watchers:
//   * spots are open, reachable street points outside the play area (H.world.free + obstacle/street checks
//     as in slipAmbulance's spotOpen), spaced apart and clear of the ball's missed-pass range;
//   * people are only ever taken through H.actors, so busy, frozen, scripted, hidden, sleeping or errand
//     actors are never recruited; claims/releases/cleanup belong to the running happening;
//   * arrivals are staggered from a per-run H.each hook, so the scenario itself is never blocked waiting
//     for spectators;
//   * once settled they stand in `watch` and follow the ball with H.look (gaze), the way deerCrossing
//     watchers keep the deer in their head/body view.
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const segDist = (q, a, b) => {
  const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.z - a.z) * dz) / l2)) : 0;
  return Math.hypot(q.x - (a.x + dx * t), q.z - (a.z + dz * t));
};

/** Free, walkable street point with comfortable clearance from street edges and real obstacles. */
export function openStreetSpot(H, q, { inset = 0.15, clearance = 0.55 } = {}) {
  if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.z) || !H.world.free(q)) return false;
  const s = H.geo.street;
  if (s && (q.x < s.x0 + inset || q.x > s.x1 - inset || q.z < s.z0 + 0.3 || q.z > s.z1 - 0.3)) return false;
  for (const o of H.world.obstacles || []) {
    let d;
    if (o.type === 'circle') d = Math.hypot(q.x - o.x, q.z - o.z) - o.r;
    else { const dx = Math.max(o.x0 - q.x, 0, q.x - o.x1), dz = Math.max(o.z0 - q.z, 0, q.z - o.z1); d = Math.hypot(dx, dz); }
    if (d < clearance) return false;
  }
  return true;
}

/**
 * Up to maxCount distinct open spectator spots around `mid`, never inside `minRadius` (the pitch plus
 * missed-pass range), clear of reserved points and approach segments, and spaced from each other.
 */
export function spectatorSpots(H, {
  mid, minRadius = 5.5, maxCount = 2, spacing = 1.8, avoid = [], avoidSegments = [], avoidClear = 1.6,
} = {}) {
  const raw = [];
  const radii = [minRadius, minRadius + 0.7, minRadius + 1.5, minRadius + 2.5, minRadius + 3.8];
  for (let ring = 0; ring < radii.length; ring++) {
    const r = radii[ring];
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2 + ring * 0.17;
      const q = { x: mid.x + Math.sin(a) * r, z: mid.z + Math.cos(a) * r };
      if (dist(q, mid) < minRadius - 1e-6) continue;
      if (!openStreetSpot(H, q)) continue;
      if (avoid.some((v) => dist(q, v) < (v.r ?? 1.8))) continue;
      if (avoidSegments.some(([a2, b2]) => segDist(q, a2, b2) < avoidClear)) continue;
      raw.push({ x: +q.x.toFixed(3), z: +q.z.toFixed(3), r });
    }
  }
  raw.sort((a, b) => a.r - b.r || a.x - b.x || a.z - b.z);
  const spots = [];
  for (const q of raw) {
    if (spots.length >= maxCount) break;
    if (spots.some((s) => dist(q, s) < spacing)) continue;
    spots.push({ x: q.x, z: q.z });
  }
  return spots;
}

export const CURIOSITY_COOLDOWN = 60;

/**
 * A short per-villager curiosity cooldown. It only suppresses being recruited as a spectator
 * for a repeat event; it never claims, freezes, redirects or blocks a villager's own tasks or errands.
 * Stored on the brain and checked against world time so it recovers naturally (no timers/locks to leak).
 */
export function curiosityCooldownLeft(H, ch) {
  const until = ch?.brain?.curiosityUntil;
  const t = H?.world?.t;
  return Number.isFinite(until) && Number.isFinite(t) && t < until ? until - t : 0;
}
export function noteCuriosity(H, ch, seconds = CURIOSITY_COOLDOWN) {
  const b = ch?.brain, t = H?.world?.t;
  if (!b || !Number.isFinite(t)) return;
  const until = t + Math.max(0, seconds);
  if (!Number.isFinite(b.curiosityUntil) || b.curiosityUntil < until) b.curiosityUntil = until;
}

/**
 * Recruit up to `want` free bystanders (0..2) for a small spectator cluster around the pitch.
 * Only H.actors is used to claim people, so busy/sleeping/claimed actors can never be taken; candidates
 * are further restricted to people already outside the pitch whose approach stays off it, and anyone
 * who recently watched an event is skipped until their short curiosity cooldown has recovered.
 */
export function recruitSpectators(H, { mid, ring = [], kids = [], home = null, want = 1, minRadius = 5.5, pitchClear = 4.0 } = {}) {
  const out = { actors: [], spots: [], want: 0 };
  if (!want || want < 1) return out;
  out.want = want;
  const avoid = [
    ...ring.map((p) => ({ x: p.x, z: p.z, r: 1.7 })),
    ...kids.map((k) => ({ x: k.x, z: k.z, r: 1.9 })),
  ];
  const avoidSegments = [];
  if (home?.door) {
    avoid.push({ x: home.door.x, z: home.door.z, r: 2.2 });
    avoidSegments.push([{ x: home.door.x, z: home.door.z }, mid]);
  }
  const spots = spectatorSpots(H, { mid, minRadius, maxCount: want, avoid, avoidSegments });
  const chosen = new Set(kids);
  for (const spot of spots) {
    if (out.actors.length >= want) break;
    const names = H.world.characters.filter((c) => {
      if (chosen.has(c)) return false;
      const b = c.brain;
      if (!b || c.hidden || c.item || b.frozen || b.scripted) return false;
      if (b.state === 'react' || b.state === 'hidden' || b.state === 'doorEnter' || b.state === 'doorExit') return false;
      if (b.cargo || b.task?.sleep || (b.task?.errand && !b.task.hap)) return false;
      if (curiosityCooldownLeft(H, c) > 0) return false;
      const p = c.root.position;
      if (dist(p, mid) < pitchClear) return false;
      if (segDist(mid, p, spot) < pitchClear) return false;
      return true;
    }).map((c) => c.name);
    if (!names.length) continue;
    const got = H.actors(1, { only: names, near: spot, fuzz: 6, min: 1 });
    if (!got?.length) continue;
    noteCuriosity(H, got[0]);
    chosen.add(got[0]);
    out.actors.push(got[0]);
    out.spots.push(spot);
  }
  return out;
}

/**
 * Drive recruited spectators with a run hook: staggered walks to their spots, then `watch` while their
 * gaze tracks `target()` (the ball / play). `stop()` settles them back to idle without disturbing anyone
 * who is still finishing a walk. Cancel/end cleanup is handled by the owning happening.
 */
export function watchPlay(H, { actors, spots, center, target }) {
  const watchers = actors.map((ch, i) => ({
    ch, spot: spots[i], delay: 0.25 + i * 0.85 + H.rnd(0, 0.25), speed: 1.15 + (i % 3) * 0.05,
    state: 'wait', t: 0, started: 0, waiter: null, stopOnArrive: false,
  }));
  let active = false, stopped = false;
  // Keep the full short cooldown after the event itself (not just from recruitment) and on
  // cancellation, so an immediate repeat event cannot draw the same spectators back.
  const settle = () => { for (const o of watchers) noteCuriosity(H, o.ch); };
  H.onEnd?.(settle);
  const tickWalk = (o, dt) => {
    if (!o.waiter.tick(dt)) return true;
    if (!o.waiter.value) { o.state = 'failed'; H.release(o.ch); return false; }
    if (stopped || o.stopOnArrive) {
      H.pose(o.ch, 'idle'); H.look(o.ch, null); o.state = 'done'; return false;
    }
    o.state = 'watch';
    H.face(o.ch, center);
    H.pose(o.ch, 'watch');
    const tgt = target();
    if (tgt) H.look(o.ch, tgt);
    return false;
  };
  const hook = H.each((dt) => {
    if (stopped) {
      if (watchers.some((o) => o.state === 'wait')) for (const o of watchers) if (o.state === 'wait') o.state = 'done';
      let walking = false;
      for (const o of watchers) if (o.state === 'walk') { walking = true; tickWalk(o, dt); }
      return !walking;
    }
    if (!active) return false;
    for (const [i, o] of watchers.entries()) {
      if (o.state === 'failed' || o.state === 'done') continue;
      o.t += dt;
      if (o.state === 'wait') {
        if (o.t < o.delay) continue;
        const prev = watchers[i - 1];
        if (prev && (prev.state === 'wait' || (prev.state === 'walk' && o.t - prev.started < 1.1))) continue;
        o.started = o.t;
        const tgt = target() || center;
        const yaw = Math.atan2(tgt.x - o.spot.x, tgt.z - o.spot.z);
        o.waiter = H.walk(o.ch, o.spot, { tol: 0.35, speed: o.speed, yaw, timeout: 120 });
        o.state = 'walk';
      }
      if (o.state === 'walk') {
        tickWalk(o, dt);
        continue;
      }
      if (o.state === 'watch') {
        const tgt = target();
        if (tgt) H.look(o.ch, tgt);
      }
    }
    return false;
  });
  return {
    watchers, hook,
    start() { active = true; },
    stop() {
      if (stopped) return;
      stopped = true;
      settle();
      for (const o of watchers) {
        if (o.state === 'watch') { H.pose(o.ch, 'idle'); H.look(o.ch, null); o.state = 'done'; }
        else if (o.state === 'wait') o.state = 'done';
        else if (o.state === 'walk') o.stopOnArrive = true;
      }
    },
  };
}
