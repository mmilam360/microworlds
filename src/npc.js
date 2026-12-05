// NPC life: the behaviours that make the world feel inhabited rather than scripted.
//   commonTasks  - wander, sleep, shelter indoors, chat with a neighbour, walk out of the frame
//   commonMicros - little interruptions on top of anything (adjust hat, stretch, check watch, wave at a passer-by)
//   makePairTask - two characters coordinating (used by chat, ball toss, ...)
//   arriveTask   - the walk back in from beyond the frame edge
import * as THREE from 'three';
import { rnd, pick, clamp } from './shapes.js';
import { faceYaw } from './brain.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const wp = (ch) => ({ x: ch.root.position.x, z: ch.root.position.z });

/** Can this character be pulled into a conversation / game right now? */
export function available(ch) {
  const b = ch.brain;
  if (ch.hidden || ch.dragged || b.state === 'react' || b.state === 'hidden' || b.partner) return false;
  if (b.task?.errand || b.task?.noAbort || b.cargo || ch.item) return false;                 // someone mid-errand, or with their hands full, is never drafted into a game
  if (b.state === 'idle') return true;
  if (b.state === 'travel' && b.task && (b.task.id === 'wander' || b.task.id === 'arrive') && !b.cmd) return true;
  return false;
}

export function findPartner(w, ch, { maxDist = 10, kidOnly = false } = {}) {
  const pool = w.characters.filter((o) => o !== ch && available(o) && dist(o.root.position, ch.root.position) < maxDist && (!kidOnly || o.kid));
  return pool.length ? pick(pool) : null;
}

/**
 * A task done by two characters. The initiator picks a partner and a meeting point; the partner is pulled in via
 * Brain.beginPartner. `perform(dt, me, other, w, br, leader)` runs once both have arrived.
 */
export function makePairTask({ id, weight, dur, gap = 1.1, pose = 'idle', perform, enter, exit, partnerFilter, partnerPick }) {
  const shared = {
    pairId: id, dur, pose, noAbort: false,
    enter(ch, w, br) { br.st.wait = 0; br.st.started = false; br.st.t = 0; enter?.(ch, w, br); },
    update(dt, ch, w, br) {
      const p = br.st.partner;
      const pb = p?.brain;
      const linked = pb && pb.st.partner === ch && pb.task?.pairId === id && pb.state !== 'hidden';
      if (!linked) { if (br.st.started || br.st.wait > 0.2) { br.endTask(br.st.started ? 'complete' : 'partnerLost'); } else { br.st.wait += dt; if (!p) br.endTask('partnerLost'); } return; }
      if (!br.st.started) {
        if (pb.state === 'perform') { br.st.started = true; br.st.t = 0; }
        else { br.st.wait += dt; if (br.st.wait > 12) br.endTask('partnerTimeout'); return; }
      }
      br.faceTo = faceYaw(ch.root.position, p.root.position);
      br.st.t += dt;
      perform(dt, ch, p, w, br, br.st.role !== 'partner');
    },
    exit(ch, w, br) { exit?.(ch, w, br); },
  };
  const partnerTask = { ...shared, id: `${id}Partner`, weight: () => 0 };
  const leader = {
    ...shared, id, weight,
    waypoints(c, w, ch, br) {
      const p = partnerPick ? partnerPick(ch, w, br) : findPartner(w, ch, { kidOnly: partnerFilter === 'kid', maxDist: w.theme.pairReach ?? 10 });
      if (!p || p === ch) return null;
      const A = ch.root.position, B = p.root.position;
      const mid = { x: (A.x + B.x) / 2, z: (A.z + B.z) / 2 };
      for (let i = 0; i < 16; i++) {
        const rad = i < 6 ? 1.6 : 3.2;
        const M = i ? { x: mid.x + rnd(-rad, rad), z: mid.z + rnd(-rad, rad) } : mid;
        const ang = i ? rnd(0, Math.PI * 2) : Math.atan2(B.x - A.x, B.z - A.z) + Math.PI / 2;
        const ox = Math.sin(ang) * gap / 2, oz = Math.cos(ang) * gap / 2;
        const MA = { x: M.x - ox, z: M.z - oz }, MB = { x: M.x + ox, z: M.z + oz };
        if (!w.free(MA) || !w.free(MB)) continue;
        if (!p.brain.beginPartner(partnerTask, ch, [MB])) return null;
        br.st.partner = p; br.st.role = 'leader'; br.partner = p;
        return [MA];
      }
      return null;
    },
  };
  return { leader, partnerTask };
}

// ---- chat ---------------------------------------------------------------------------
const chat = makePairTask({
  id: 'chat', dur: [9, 15], gap: 1.15,
  weight: (c) => (c.daylight > 0.2 && !c.heavy ? 1.8 : 0),
  enter(ch, w, br) { br.st.turn = rnd(1.4, 2.6); br.st.speaker = Math.random() < 0.5; },
  perform(dt, ch, other, w, br, leader) {
    // the pair shares the leader's turn clock so only one talks at a time
    const lb = leader ? br : other.brain, len = w.theme.chatLen;
    if (leader && len && !lb.st.lenSet) { lb.st.lenSet = true; lb.timer = rnd(len[0], len[1]); other.brain.timer = lb.timer + 0.5; }       // a town stops and talks: the conversation is as long as it is
    if (leader) { lb.st.turn -= dt; if (lb.st.turn <= 0) { lb.st.turn = len ? rnd(3.2, 7.0) : rnd(1.6, 3.2); lb.st.speaker = !lb.st.speaker; lb.st.gestureAt = rnd(0.6, 2.2); if (!len && Math.random() < 0.45) (lb.st.speaker ? ch : other).say(pick(['?', '!', 'heart', 'star']), 1.2); } lb.st.gestureAt = (lb.st.gestureAt ?? 1) - dt; }
    const iSpeak = leader ? lb.st.speaker : !lb.st.speaker;
    if (!len) { ch.pose = iSpeak ? 'talk' : (Math.sin(ch.t * 0.9) > 0.6 ? 'shrug' : 'listen'); ch.lookAtYaw(faceYaw(ch.root.position, other.root.position)); return; }
    const face = faceYaw(ch.root.position, other.root.position), parting = lb.timer < 2.2, k = ch.t * (iSpeak ? 1.3 : 0.9);
    // the one talking: an open hand now and then, the head moving with the thought; the one listening: attentive, nodding, now and then a shrug or a laugh of the shoulders
    const gest = iSpeak ? (Math.sin(k * 1.7 + ch.name.length) > 0.55 ? 'shrug' : 'talk') : (Math.sin(k * 0.8 + 2) > 0.90 ? 'shrug' : 'listen');
    ch.pose = parting ? 'bow' : gest;
    ch.lookAtYaw(face + (iSpeak ? Math.sin(ch.t * 0.9) * 0.2 : Math.sin(ch.t * 0.4) * 0.07));
    ch.lookPitch = iSpeak ? 0.04 + Math.sin(ch.t * 1.5) * 0.05 : 0.05 + Math.max(0, Math.sin(ch.t * 2.6 + ch.name.length)) * 0.12;      // listeners nod
  },
  exit(ch) { ch.lookAtYaw(null); ch.lookPitch = 0; },
});

// ---- tasks every theme has ----------------------------------------------------------
/** The walk out through one of the theme's gates (lane mouth, up the lane, over the edge). */
export function gateRoute(w) {
  const g = pick(w.theme.gates); if (!g) return null;
  const route = [{ ...g.approach }];           // mouth of the lane (always reachable from the open slab)
  if (g.lane) route.push({ x: g.lane.x > 0 ? Math.min(g.lane.x, g.edge.x) : Math.max(g.lane.x, g.edge.x), z: g.lane.z, tight: true, tol: 0.3 }); // then up the lane (aligned with the corridor before the back wall)
  route.push({ ...g.edge, tight: true }, { ...g.far, gate: g });
  return route;
}

export function commonTasks() {
  return [
    // A stroll has a destination: somewhere worth standing (the fire, the pond edge, the tree, the porch...), then a good look
    // at it. Falls back to a random open spot only if the theme has no points of interest.
    { id: 'wander', outdoor: true, pose: 'idle', dur: [3, 8], look: true,
      weight: () => 1.6,
      waypoints: (c, w, ch) => {
        const pois = (w.theme.pois || []).filter((q) => w.free(q) && !w.characters.some((o) => o !== ch && !o.hidden && Math.hypot(o.root.position.x - q.x, o.root.position.z - q.z) < 2.6));
        if (pois.length) { const q = pick(pois); return [{ x: q.x, z: q.z, yaw: q.yaw }]; }
        const p = w.randomPoint(); return p ? [p] : null;
      } },
    // Whole-night sleep inside the home — but never the whole village: past a cap, the rest keep the night shift going.
    // Bedtime is never a stampede: each villager goes at their own hour of dusk, at an ordinary walk, and the cap counts
    // everyone in bed OR on the way, so a night crew always remains up.
    { id: 'sleep', spot: 'home', hide: true, sleep: true, dur: [9999, 9999],
      weight: (c, w) => (c.sleepy && w.characters.filter((o) => o.brain.task?.sleep).length < (w.theme.sleepCap ?? 6) ? 60 : 0) },
    // Duck inside out of heavy weather for a while.
    { id: 'inside', spot: 'home', hide: true, dur: [10, 20],
      weight: (c) => (c.heavy && !c.night ? (c.kid ? 2 : 9) : 0) },
    chat.leader,
    // Chase a hat the wind took, pick it up, put it back on. Only ever started by a gust (weight 0 = never chosen at random).
    // Chase a hat the wind took: crouch, grab it into a fist, carry it, raise it and put it back on.
    { id: 'fetchHat', internal: true, pose: 'crouch', dur: [3.2, 3.8], weight: () => 0, noAbort: true, travelPose: 'idle',
      waypoints: (c, w, ch, br) => (br.errand ? [{ ...br.errand.land }] : null),
      update(dt, ch, w, br) {
        const st = (br.st.t = (br.st.t || 0) + dt, br.st);
        if (st.ph === undefined && st.t > 0.5) { st.ph = 1; st.t = 0; ch.pose = 'shrug'; if (!ch.grabHat()) { ch.restoreHat(); br.endTask(); } else ch.say(pick([null, '!', null]), 1.2); }
        else if (st.ph === 1 && st.t > 0.9) { st.ph = 2; st.t = 0; ch.pose = 'hand2head'; br.errand = null; ch.donHat(1.2); }
        else if (st.ph === 2 && st.t > 1.6) { st.ph = 3; ch.say('heart', 1.4); ch.pose = 'idle'; br.timer = Math.min(br.timer ?? 99, 0.5); }
      },
      exit(ch, w, br) { if (br.errand) { br.errand = null; if (!(ch.hatGliding || ch.donHat(0.6))) ch.restoreHat(); } } },
    // Walk out of the frame along one of the walkways, spend a while offstage, then walk back in.
    { id: 'leave', offstage: true, dur: [0, 0], away: [14, 38], noAbort: true, micro: false,
      weight: (c) => (c.daylight > 0.3 && !c.heavy && c.t > c.ch.nextLeaveAt ? 1.1 : 0),
      waypoints: (c, w, ch) => { const r = gateRoute(w); if (r) ch.cargo = w.theme.pickCargo?.(ch, 'town') || null; return r; } },
  ];
}
export const partnerTasks = [chat.partnerTask];
export const arriveTask = { id: 'arrive', pose: 'idle', dur: [0.2, 0.7], weight: () => 0, micro: false };

// ---- micro-actions every theme has ---------------------------------------------------
export function commonMicros() {
  return [
    { id: 'adjustHat', dur: [1.4, 2.0], pose: 'hand2head', moving: true,
      weight: (c, ch) => (ch.outfit.hat ? 1.4 : 0) },
    { id: 'scratchHead', dur: [1.3, 2.0], pose: 'scratch', moving: true, weight: () => 0.8 },
    { id: 'stretch', dur: [1.6, 2.4], pose: 'stretch', moving: false, weight: (c) => 0.9 + c.nightness * 0.8 },
    { id: 'yawn', dur: [1.2, 1.8], pose: 'yawn', moving: false, weight: (c) => 0.5 + c.nightness * 1.6 },
    { id: 'checkWatch', dur: [1.4, 2.0], pose: 'watch', moving: true, weight: () => 0.8 },
    { id: 'lookUp', dur: [1.2, 2.0], pose: 'look', moving: true, weight: () => 0.6,
      update(dt, ch, w, br) { ch.lookAtYaw(ch.root.rotation.y + Math.sin(ch.t * 1.7) * 0.7); } },
    { id: 'tieShoe', dur: [2.0, 2.8], pose: 'tie', moving: true, weight: (c, ch) => (ch.outfit.sandals ? 0 : 0.9) },
    // wave at a passer-by; they wave back
    { id: 'waveAtNeighbour', dur: [1.8, 2.4], pose: 'wave', moving: true,
      weight: (c, ch, w) => (w.characters.some((o) => o !== ch && !o.hidden && !o.dragged && dist(o.root.position, ch.root.position) < 3.2) ? 1.6 : 0),
      enter(ch, w, br, m) {
        const o = w.characters.filter((o) => o !== ch && !o.hidden && !o.dragged && dist(o.root.position, ch.root.position) < 3.2).sort((a, b) => dist(a.root.position, ch.root.position) - dist(b.root.position, ch.root.position))[0];
        m.st.other = o; if (o) { ch.lookAtYaw(faceYaw(ch.root.position, o.root.position)); ch.say('heart', 1.4); if (available(o) && o.brain.state !== 'micro') o.brain.reactTo('waveBack', { toward: ch }); }
      },
      update(dt, ch, w, br, m) { if (m.st.other) ch.lookAtYaw(faceYaw(ch.root.position, m.st.other.root.position)); } },
  ];
}
