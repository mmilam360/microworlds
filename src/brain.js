// Character autonomy: utility-AI task selection + steering + layered "NPC life".
//
//   tasks   - the big things a character sets out to do (sit at the fire, fish, build a snowman, leave the frame...)
//   micros  - tiny interruptions that happen on top of anything: adjust hat, put on sunglasses, trip on a flip-flop
//   pairs   - two characters coordinating (chat, toss a ball, snowball fight)
//   reacts  - overrides from the world (earthquake, gust, being hit by a snowball, noticing the viewer)
//
// No LLM in the loop: moment-to-moment behaviour must be cheap and debuggable on a small device.
import * as THREE from 'three';
import { rnd, pick, clamp, wrapAngle, damp } from './shapes.js';
import { planAvoid, pickGaze, HORIZON } from './pedestrians.js';

export const faceYaw = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
const REACTIONS = new Set(['gust', 'notice', 'glare', 'dimmed', 'quake', 'wave', 'startle', 'flinch', 'cheer', 'bow', 'poke', 'splat', 'cmdIdle', 'waveBack']);

export class Brain {
  constructor(ch, world) {
    this.ch = ch; this.w = world; ch.brain = this;
    this.state = 'idle'; this.timer = rnd(0.4, 2.5);
    this.task = null; this.lastTask = null; this.wps = []; this.wpi = 0;
    this.st = {}; this.react = null; this.cmd = false; this.partner = null;
    this.travelT = 0; this.checkT = 0; this.stuckRef = 1e9; this.stuckT = 0; this.detours = 0;
    this.targetY = 0; this.faceTo = null;
    this.micro = null; this.microT = rnd(3, 8);
    this.hiddenKind = null; this.gate = null; this.revenge = null; this.forceTarget = null;
    this.doorSpec = null; this.doorIdx = -1; this.doorPhase = null; this._doorSleep = false; this._doorOnDone = null; this._exitOpts = null; this._doorWaitT = 0;
    this._doorApproachMax = 22; this._doorStuckRef = 1e9; this._doorStuckT = 0; this._doorDetours = 0; this._sitDownT = 0;
    ch.nextLeaveAt = rnd(25, 70);
    this.vel = { x: 0, z: 0 }; this._lp = null; this._avoidOff = 0; this._avoidSF = 1; this._obsBuf = null; this._gzC = null; this._gzT = 0; this._gzLose = 0; this._gzVal = null;   // pedestrian sense: measured velocity, current sidestep, who I am watching
    this._turnTo = null; this._sitFrom = null; this._sitDownT0 = 0.34;
  }

  /** Measured velocity (from where the body actually went, whoever moved it): what other people read to see who is coming. Runs before every brain updates. */
  trackMotion(dt) {
    const p = this.ch.root.position, lp = this._lp;
    if (lp && dt > 0 && !this.ch.hidden) {
      let vx = (p.x - lp.x) / dt, vz = (p.z - lp.z) / dt; const m = Math.hypot(vx, vz);
      if (m > 3.4) { vx *= 3.4 / m; vz *= 3.4 / m; }
      const k = Math.min(1, dt * 7); this.vel.x += (vx - this.vel.x) * k; this.vel.z += (vz - this.vel.z) * k;
    } else { this.vel.x = 0; this.vel.z = 0; }
    if (!lp) this._lp = { x: p.x, z: p.z }; else { lp.x = p.x; lp.z = p.z; }
  }

  /** Everyone I can see around me, as the planner wants them. `tx, tz` = where I am going (people I am walking up to on purpose are not obstacles).
   *  Behind me I see nobody (they steer around me): the walker who is ahead has the right of way over the one catching up. */
  _peers(range, fx, fz, tx, tz) {
    const w = this.w, me = this.ch, p = me.root.position, out = [];
    for (const c of w.bodies) {
      if (c === me || c.hidden || c.dragged) continue;
      const q = c.root.position, rx = q.x - p.x, rz = q.z - p.z, d = Math.hypot(rx, rz);
      if (d > range || d < 1e-3) continue;
      if (tx != null && Math.hypot(q.x - tx, q.z - tz) < (this.radius() + c.brain.radius() + 0.35) * 1.3) continue;      // I am walking up to this person (chat, a hand-over, the next seat along)
      if ((rx * fx + rz * fz) / d < -0.25 && d > 1.2) continue;
      const v = c.brain.vel;
      out.push({ c, x: q.x, z: q.z, vx: v.x, vz: v.z, r: c.brain.radius(), moving: Math.hypot(v.x, v.z) > 0.3, pri: c.brain.pri(), d });
    }
    return out;
  }

  /** Standing scenario props (a crate, a ladder, a toolbox, a parked cart) as immovable peers for planAvoid, so a walker steers round them EARLY the way they do
   *  round a person. Only the explicitly assigned crew may enter its space; a nearby goal is not permission to walk through it. */
  _keepPeers(range) {
    const w = this.w, me = this.ch, p = me.root.position, out = [];
    for (const k of w.keepouts) {
      if (k.crew?.has(me)) continue;
      const d = Math.hypot(k.x - p.x, k.z - p.z); if (d > range) continue;
      out.push({ c: null, x: k.x, z: k.z, vx: 0, vz: 0, r: k.r, moving: false, pri: 1e6, d });
    }
    return out;
  }

  /** Nearby static obstacles planAvoid should look ahead against, using the same exemptions as the collision floor: a doorway/bypass
   *  rectangle, a bench we are walking up to or stepping off, and anything too far away to be met within the lookahead path. */
  _nearObstacles(p, tx, tz, ignoreRect, range, out) {
    out.length = 0;
    const obs = this.w.obstacles; if (!obs?.length) return out;
    const r2 = range * range;
    for (const o of obs) {
      if (ignoreRect && o.type === 'rect' && o.name === ignoreRect) continue;
      if (o.soft && (Math.hypot(tx - o.x, tz - o.z) < o.r + 0.75 || Math.hypot(p.x - o.x, p.z - o.z) < o.r)) continue;
      if (o.type === 'circle') {
        const dx = p.x - o.x, dz = p.z - o.z, rr = range + o.r;
        if (dx * dx + dz * dz > rr * rr) continue;
      } else {
        const dx = p.x < o.x0 ? o.x0 - p.x : p.x > o.x1 ? p.x - o.x1 : 0;
        const dz = p.z < o.z0 ? o.z0 - p.z : p.z > o.z1 ? p.z - o.z1 : 0;
        if (dx * dx + dz * dz > r2) continue;
      }
      out.push(o);
    }
    return out;
  }

  /** Eyes: look at the person who is coming toward you (after a beat - nobody turns their head the instant), follow them as they pass,
   *  and let go once they are behind. Only ever touches the head when nothing else is steering it. */
  _gazeAt(c, dt) {
    const ch = this.ch;
    if (c) {
      if (this._gzC !== c) {
        // The beat before the head turns is cosmetic: derive it from sim state, never from Math.random(), so the
        // town's seeded task lottery (and the stage fixture) is not perturbed by how many people happen to walk past.
        this._gzC = c; this._gzN = (this._gzN || 0) + 1;
        this._gzT = -(0.22 + ((ch.t * 7.13 + this._gzN * 0.618) % 1) * 0.4);
      }
      this._gzLose = 0; this._gzT += dt;
      if (this._gzT >= 0 && (ch.lookYaw == null || ch.lookYaw === this._gzVal)) {
        const p = ch.root.position, q = c.root.position;
        this._gzVal = Math.atan2(q.x - p.x, q.z - p.z); ch.lookAtYaw(this._gzVal);
      }
    } else if (this._gzC) {
      this._gzLose += dt;
      if (this._gzLose > 0.45) { if (this._gzVal != null && ch.lookYaw === this._gzVal) ch.lookAtYaw(null); this._gzC = null; this._gzVal = null; }
    }
  }
  /** Standing (or seated) people still watch somebody walking up to them. */
  _standGaze(dt) {
    const ch = this.ch, p = ch.root.position;
    const near = this._peers(4.6, Math.sin(ch.root.rotation.y), Math.cos(ch.root.rotation.y), null, null).filter((q) => q.moving);
    const gi = near.length ? pickGaze({ x: p.x, z: p.z, vx: 0, vz: 0 }, Math.sin(ch.root.rotation.y), Math.cos(ch.root.rotation.y), near, 4.4) : -1;
    this._gazeAt(gi >= 0 ? near[gi].c : null, dt);
  }

  ctx() {
    const w = this.w, e = w.env, ch = this.ch;
    return {
      ch, kid: ch.kid, nightness: e.night, night: this.state === 'hidden' ? e.night > 0.4 : e.night > 0.65,
      sleepy: !ch.nightOwl && e.night > (this.state === 'hidden' ? 0.4 : (ch.bedNight ??= 0.68 + Math.random() * 0.27)),   // each villager has their own bedtime across dusk
      daylight: 1 - e.night, precip: e.precipKind, pI: e.precipI, thunder: e.thunder, clouds: e.clouds,
      heavy: (e.precipKind !== 'none' && e.precipI > 0.5) || e.thunder,
      wind: e.wind, viewer: e.viewer.present, audience: e.viewer.audience,
      theme: w.theme.id, last: this.lastTask, t: w.t, lively: e.lively || 0, mood: w.director?.mood,
    };
  }

  // ---- decisions ----------------------------------------------------------------------
  /** Everything this person could start right now with the weight each is rolled against: [[task, weight], ...]. choose() rolls on exactly these numbers. */
  taskPool(c = this.ctx()) {
    const w = this.w, pool = [];
    for (const t of w.theme.tasks) {
      let wt = t.weight(c, w);
      if (wt <= 0) continue;
      if (w.director && !t.sleep && !t.hide) wt *= w.director.weightFactor(this.ch, t);
      if (w.stage) wt *= w.stage.factor(this.ch, t);
      if (t.id === this.lastTask) wt *= 0.25;
      if (t.spot && !w.hasFree(t.spot)) continue;
      pool.push([t, wt]);
    }
    return pool;
  }

  choose() {
    const w = this.w, c = this.ctx(), pool = [];
    const shed = w.theme.props?.setpieces?.state, shedUrgent = !!shed && !shed.standing && w.t - (shed.downAt ?? w.t) > 90;   // a long-fallen shed outranks settling a snowball score
    if (this.revenge && this.revenge.until > w.t && !shedUrgent) {
      const who = this.revenge.who;
      const busy = !who || who.hidden || who.dragged || who.brain?.task?.errand || who.brain?.task?.noAbort || who.brain?.cargo || who.item || who.brain?.partner;
      if (!busy) {
        const t = w.theme.tasks.find((x) => x.id === 'snowball');
        if (t) { this.forceTarget = who; this.revenge = null; return t; }
      }
    }
    if (this.revenge && this.revenge.until <= w.t) this.revenge = null;
    if (this.forceNext) { const t = w.theme.tasks.find((x) => x.id === this.forceNext); this.forceNext = null; if (t && (!t.spot || w.hasFree(t.spot)) && t.weight(c, w) > -1) return t; }
    for (const e of this.taskPool(c)) pool.push(e);
    if (!pool.length) return null;
    let r = Math.random() * pool.reduce((s, p) => s + p[1], 0);
    for (const [t, wt] of pool) { r -= wt; if (r <= 0) return t; }
    return pool[0][0];
  }

  /** If currently inside a soft bench (just stood up from sitting), prepend a short step-off waypoint so the villager walks smoothly off the front of the bench instead of snapping out on distant travel. */
  _stepOffBench(wps) {
    const ch = this.ch, w = this.w, p = ch.root.position;
    if (!wps?.length || !w.obstacles?.length) return wps;
    const hits = w.obstacles.filter((o) => o.soft && Math.hypot(p.x - o.x, p.z - o.z) < o.r + 0.2);
    if (!hits.length) return wps;
    if (hits.every((h) => Math.hypot(wps[0].x - h.x, wps[0].z - h.z) < h.r + 1.5)) return wps;
    const yaw = ch.root.rotation.y;
    const tryPt = (q) => w.free(q) && hits.every((h) => Math.hypot(q.x - h.x, q.z - h.z) < h.r + 1.45);
    const fwd = { x: p.x + Math.sin(yaw) * 0.75, z: p.z + Math.cos(yaw) * 0.75 };
    let out = tryPt(fwd) ? fwd : null;
    if (!out) {
      for (const r of [0.75, 0.95, 1.15]) {
        for (let k = 0; k < 16 && !out; k++) {
          const a = yaw + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
          const q = { x: p.x + Math.sin(a) * r, z: p.z + Math.cos(a) * r };
          if (tryPt(q)) out = q;
        }
      }
    }
    return out ? [{ x: out.x, z: out.z, detour: true, tol: 0.25 }, ...wps] : wps;
  }

  /** Sitting down the way a person does: walk round to the FRONT of the bench (never through the back of it), stop a half step from the
   *  seat, turn around, and back onto it. The extra points are marked as detours so a task's own waypoint indices stay what they were. */
  _benchApproach(wps) {
    const last = wps?.[wps.length - 1], bn = last?.bench;
    if (!bn || last.y == null || last.yaw == null) return wps;
    const p = this.ch.root.position, fx = Math.sin(last.yaw), fz = Math.cos(last.yaw);
    const front = (p.x - last.x) * fx + (p.z - last.z) * fz;
    const out = wps.slice(0, -1);
    if (front < 0.4) {                                                    // coming from behind or beside: round the end of the bench, on the side I am already on
      const sgn = ((p.x - bn.cx) * bn.dx + (p.z - bn.cz) * bn.dz) >= 0 ? 1 : -1;
      out.push({ x: bn.cx + bn.dx * sgn * 1.75, z: bn.cz + bn.dz * sgn * 1.75, tol: 0.35, detour: true });
    }
    out.push({ x: last.x + fx * 1.0, z: last.z + fz * 1.0, tol: 0.3, detour: true });
    out.push({ x: last.x + fx * 0.5, z: last.z + fz * 0.5, tol: 0.1, detour: true, pivot: true, yaw: last.yaw });
    out.push(last);
    return out;
  }

  /** Start a task. `forcedWps` overrides the task's own waypoint logic (used by arrivals). */
  begin(task, forcedWps = null) {
    const w = this.w, ch = this.ch;
    w.release(ch);
    this.st = {}; this.partner = null; this._sitDownT = 0; this._turnTo = null; this._sitFrom = null;
    if (task?.id !== 'stepInside') this.visitAt = null;
    const c = this.ctx();
    let wps = null;
    if (forcedWps) wps = forcedWps;
    else if (task.spot) { const s = w.claim(task.spot, ch); wps = s ? [s] : null; }
    else if (task.waypoints) wps = task.waypoints(c, w, ch, this);
    if (!wps || !wps.length) { w.release(ch); this.partner = null; this.st = {}; this.forceTarget = null; this.state = 'idle'; this.timer = rnd(0.5, 1.5); return false; }
    // If starting a task while behind the church facade (near far.far), always route out around far.edge -> far.approach first
    const farGate = w.theme.gates?.find((g) => g.id === 'far');
    if (farGate && ch.root.position.z < -90.5 && ch.root.position.x > -2.8 && ch.root.position.x < 1.0 && Math.hypot(wps[0].x - farGate.edge.x, wps[0].z - farGate.edge.z) > 1.0) {
      wps = [{ ...farGate.edge, tight: true }, { ...farGate.approach }, ...wps];
    }
    wps = this._stepOffBench(w.route(ch.root.position, this._benchApproach(wps)));
    this.task = task; this.lastTask = task.id; this.anchor = task.spot || (task.id === 'roast' ? 'fireStand' : 'none'); this.wps = wps; this.wpi = 0; w.director?.noteTask(ch, task.id); w.noteTaskStart?.(task, this.anchor);
    ch.pose = task.travelPose || 'idle';
    ch.speed = (task.speed || 1) * ch.pace(); // an unhurried pace matched to the body (and to the walk clip, so feet plant)
    ch.lookAtYaw(null);
    // Carry items (errands like postRound/bringSoup) are drawn when setting off; stationary spot props (cocoa mug, book, rod, seed bag) are drawn smoothly upon arriving.
    if (task.item && (task.errand || task.travelPose === 'carry')) ch.holdItem(task.item(ch), task.hand || 'A');
    this.state = 'travel'; this.travelT = 0; this.stuckRef = 1e9; this.stuckT = 0; this.detours = 0; this.cmd = false; this.sp = 0;
    return true;
  }

  /** Called on a partner when another character starts a pair task with them. */
  beginPartner(task, initiator, wps) {
    const ch = this.ch;
    if (this.state === 'hidden' || this.state === 'react' || this.state === 'doorEnter' || this.state === 'doorExit' || ch.dragged) return false;
    if (this.task?.errand || this.task?.noAbort || this.cargo || ch.item) return false; // never hijack a committed errand or carried load
    this.cancelMicro();
    if (this.task) this.task.exit?.(ch, this.w, this);
    this.visitAt = null; this._sitDownT = 0;
    ch.holdItem(null); this.w.release(ch); this.react = null; this.cmd = false;
    this.task = task; this.lastTask = task.id; this.anchor = task.spot || 'none'; this.wps = this._stepOffBench(this.w.route(ch.root.position, wps)); this.wpi = 0; this.st = { partner: initiator, role: 'partner' }; this.partner = initiator; this.w.director?.noteTask(ch, task.id); this.w.noteTaskStart?.(task, this.anchor);
    ch.pose = 'idle'; ch.speed = ch.pace(); ch.lookAtYaw(null);
    this.state = 'travel'; this.travelT = 0; this.stuckRef = 1e9; this.stuckT = 0; this.detours = 0;
    return true;
  }

  /** Already asleep when the page opens (or the hour is set): in bed inside the cabin, with no walk to the door. */
  tuckIn() {
    const ch = this.ch, w = this.w, t = w.theme.tasks.find((x) => x.sleep);
    if (!t || ch.dragged || (this.state === 'hidden' && this.hiddenKind !== 'home')) return false;
    if (this.state === 'hidden') { this.task = t; this.lastTask = t.id; return true; }                // already inside (e.g. out of the weather): now asleep
    if (this.state === 'doorEnter') { this.task = t; this.lastTask = t.id; this._doorSleep = true; return true; }
    this.cancelMicro(); if (this.task) this.task.exit?.(ch, w, this);
    this.visitAt = null; this._sitDownT = 0;
    ch.holdItem(null, 'A', { instant: true }); ch.moving = false; w.release(ch); this.react = null; this.partner = null; this.cmd = false;
    if (this.cargo) { this.cargo.done?.(ch, w); this.cargo = null; }
    this.task = t; this.lastTask = t.id; this.enterHome(true, { instant: true });
    return true;
  }

  _releaseDoorLock() {
    if (this.doorSpec && this.doorSpec.busyBy === this.ch) this.doorSpec.busyBy = null;
  }

  endTask(reason = 'complete') {
    const ch = this.ch, t = this.task;
    if (t && reason && reason !== 'complete') {
      this.w.noteTaskAbort?.({
        t: +(this.w.t || 0).toFixed(2), who: ch.name, task: t.id, anchor: this.anchor || t.spot || 'none',
        reason, state: this.state, stuckT: +(this.stuckT || 0).toFixed(2), travelT: +(this.travelT || 0).toFixed(1),
      });
    }
    this._releaseDoorLock();
    this.doorPhase = null; this._doorOnDone = null; this._exitOpts = null; this._sitDownT = 0;
    this.visitAt = null; // cleared BEFORE t.exit so callOnNeighbour.exit can set visitAt for stepInside while every other exit/reset clears stale state
    if (t?.exit) t.exit(ch, this.w, this);
    const wasRaised = !ch.__hapRide && ch.root.position.y > this.w.groundY(ch.root.position.x, ch.root.position.z) + 0.035;
    // A hap task is only one walking leg. The outer generator still owns the SAME carried object
    // through blocked-leg retries AND temporary ordinary arrive legs used by separate().
    // Its fetch/stage/return lifecycle, not movement-task completion,
    // decides when to detach it. releaseActor clears this ownership before final task cleanup.
    const conservedCarry = this.scripted && ch.item && ch.__hapHeld?.mesh === ch.item;
    if (!conservedCarry) ch.holdItem(null);
    ch.moving = false; ch.pose = conservedCarry ? 'carry' : wasRaised ? 'chairUp' : 'idle'; ch.lookAtYaw(null);
    ch.speed = ch.pace();
    this.w.release(ch);
    if (this.cargo) { this.cargo.done?.(ch, this.w); this.cargo = null; } // a traveller's load is put down where it belongs
    this.task = null; this.anchor = null; this.partner = null; this.state = 'idle'; this.timer = rnd(1.4, 3.4); this.faceTo = null; // a beat to take stock before the next thing
  }

  // ---- reactions (override whatever the character is doing) ---------------------------
  reactTo(type, opts = {}) {
    // Reject unknown input before releasing a task. Otherwise a walker is left travelling
    // with task=null and crashes at arrival (authored lightning uses the flinch reaction).
    if (!REACTIONS.has(type)) return;
    const ch = this.ch;
    if (ch.dragged) return;
    if (this.state === 'doorEnter' || this.state === 'doorExit') {
      // Never halt or pop a villager halfway inside a house wall: defer urgent reactions until they step outside.
      if (this.state === 'doorExit' && (type === 'quake' || type === 'glare' || type === 'startle')) {
        this._exitOpts = { ...(this._exitOpts || {}), afterReact: [type, opts] };
      }
      return;
    }
    if (this.state === 'hidden' || ch.hidden) {
      if (type !== 'quake' || this.hiddenKind === 'offstage' || this.task?.id === 'woodRun') return; // offstage travellers (incl. woodRun behind church) ignore room reactions
      this.exitHome({ afterReact: ['quake', opts] });
      return;
    }
    // Someone carrying out a committed job (an errand, a trip out, a log in their arms) only glances at a soft distraction:
    // a passing balloon or a wave does not make them drop what they are doing. Physical things (gust, tremor, a snowball) still do.
    const t0 = this.task, soft = type === 'notice' || type === 'wave' || type === 'waveBack' || type === 'cheer' || type === 'bow' || (t0?.stormProof && type === 'gust');   // a gust does not stop the rebuild crew
    if (soft && t0 && (t0.noAbort || t0.errand || t0.offstage)) {
      const at = opts.toward?.root?.position || opts.toward;
      if (at && at.x != null) { ch.lookAtYaw(Math.atan2(at.x - ch.root.position.x, at.z - ch.root.position.z)); this.w.later(1.6, () => { if (this.task === t0) ch.lookAtYaw(null); }); }
      return;
    }
    this.cancelMicro();
    if (this.task) { this.task.exit?.(ch, this.w, this); }
    this.visitAt = null; this._sitDownT = 0;
    // a hard interruption drops whatever the villager was carrying, but the load still gets where it was headed
    if (this.cargo) { ch.holdItem(null); this.cargo.done?.(ch, this.w); this.cargo = null; }
    const conservedCarry = this.scripted && ch.item && ch.__hapHeld?.mesh === ch.item;
    if (!conservedCarry) ch.holdItem(null);
    ch.moving = false; this.w.release(ch); this.task = null; this.partner = null;
    let spec = null;
    if (type === 'gust') spec = this._gustReaction(opts); else if (type === 'notice') spec = this._noticeReaction(opts);
    else if (type === 'glare') spec = this._glareReaction(opts); else if (type === 'dimmed') spec = this._dimReaction(opts);
    else spec = {
      quake:   { dur: 3.4, pose: 'stumble', say: '!' },
      wave:    { dur: 2.6, pose: 'wave', say: opts.kidAudience ? 'star' : 'heart', face: true },
      startle: { dur: 1.3, pose: ch.kid && Math.random() < 0.5 ? 'jumpLook' : 'flinch', say: '!', face: true },   // flinch, then look out at the room
      flinch:  { dur: 1.3, pose: 'flinch', face: true },
      cheer:   { dur: 2.4, pose: 'cheer', say: 'star', face: true },
      bow:     { dur: 2.0, pose: 'bow', face: true },
      poke:    { dur: 1.5, pose: 'hop', say: 'heart', face: true },
      splat:   { dur: 1.5, pose: 'splat', say: '!' },
      cmdIdle: { dur: 2.5, pose: 'wave', face: true },
      waveBack: { dur: 1.8, pose: 'wave', say: 'heart' },
    }[type];
    if (!spec) return;
    this.react = { type, t: 0, ...spec };
    this.state = 'react'; ch.pose = spec.pose; ch.lookPitch = spec.pitch || 0;
    if (spec.say) ch.say(spec.say, Math.min(2.2, spec.dur));
    if (spec.lookYaw != null) { ch.lookAtYaw(spec.lookYaw); this.faceTo = spec.lookYaw; return; }
    if (type === 'waveBack' && opts.toward) { ch.lookAtYaw(faceYaw(ch.root.position, opts.toward.root.position)); this.faceTo = faceYaw(ch.root.position, opts.toward.root.position); }
    else if (spec.face) ch.lookAtYaw(this.w.camYaw);
  }

  /** One of several different, slightly random responses to being hit by wind. */
  _gustReaction({ dir = 1, level = 1 } = {}) {
    const ch = this.ch, w = this.w, hat = ch.hat && !ch.hatLost, r = Math.random();
    const style = level > 1.0 && r < 0.3 ? 'tumble' : (hat && r < 0.55) ? 'holdHat' : r < 0.8 ? 'shield' : 'brace';
    const yaw = (style === 'brace' ? dir : -dir) * Math.PI / 2;          // face into the wind, or turn your back to it
    this.push = { vx: dir * (0.8 + level * 1.5) * (style === 'brace' ? 1.3 : 1), t: 0.8, T: 0.8 };
    if (hat && level > 0.6 && Math.random() < (style === 'holdHat' ? 0.18 : 0.42)) this._blowHat(dir, level);
    return { dur: 1.8 + Math.random() * 1.0, pose: style === 'holdHat' ? 'hand2head' : style === 'tumble' ? 'stumble' : 'shield', say: Math.random() < 0.4 ? '!' : null, lookYaw: yaw, style };
  }
  _blowHat(dir, level) {
    const ch = this.ch, w = this.w, hat = ch.loseHat(); if (!hat) return;
    const from = new THREE.Vector3(); hat.getWorldPosition(from);
    const b = w.theme.bounds, land = { x: clamp(ch.x + dir * (1.6 + level * 1.6) + rnd(-0.4, 0.4), b.minX + 0.6, b.maxX - 0.6), z: clamp(ch.z + rnd(-1, 1), b.minZ + 0.5, b.maxZ - 0.5) };
    w.resolve(land, 0.4);
    ch.hatFlying = true;
    w.launch(hat, from, { x: land.x, y: 0.12, z: land.z }, 0.9 + level * 0.3, { arc: 1.0, onLand: (m) => {
      ch.hatFlying = false;
      if (ch.hatRestoreOnLand) { ch.hatRestoreOnLand = false; ch.restoreHat(); return; }  // they went indoors while it was in the air
      w.charGroup.add(m); m.position.set(land.x, 0.12, land.z); m.rotation.set(0, rnd(0, 6.28), 0);
    } });
    this.errand = { hat, land };
  }
  /** A lamp came on in the room: the light floods in from out front and above. Squint up into it, shade the eyes, flinch. */
  _glareReaction({ level = 0.7 } = {}) {
    const ch = this.ch, r = Math.random(), cam = this.w.camYaw;
    const style = ch.kid && r < 0.4 ? 'jumpLook' : r < 0.34 ? 'shadeEyes' : r < 0.54 ? 'flinch' : r < 0.72 ? 'squint' : r < 0.86 ? 'turnAway' : 'pointUp';
    const pose = { squint: 'look', turnAway: 'shadeEyes', pointUp: 'pointUp', flinch: 'recoil' }[style] || style;
    if (style === 'flinch') this.push = { vx: 0, vz: -(0.9 + level * 0.7), t: 0.45, T: 0.45 };   // knocked back a step by it
    const yaw = style === 'turnAway' ? cam + Math.PI + rnd(-0.6, 0.6) : cam + rnd(-0.45, 0.45);   // some just turn their back on it
    return { dur: rnd(2.4, 4.2) + level * 0.6, pose, lookYaw: yaw, pitch: style === 'turnAway' ? 0.1 : rnd(0.6, 0.85), style };
  }
  /** The lamp went out: a startled look up and around for where the light went. */
  _dimReaction() {
    const ch = this.ch, yaw0 = ch.root.rotation.y;
    return { dur: rnd(2.2, 3.8), pose: ch.kid && Math.random() < 0.3 ? 'flinch' : 'look', lookYaw: yaw0 + rnd(-1.4, 1.4), pitch: rnd(0.25, 0.45), scanAt: rnd(0.7, 1.1), yaw0 };
  }
  /** Turn to look at something (a position, or the viewer), maybe with an emote - then carry on. */
  _noticeReaction({ toward = 'camera', emote, wave = false, up = false } = {}) {
    const ch = this.ch, w = this.w;
    const yaw = toward === 'camera' || !toward ? w.camYaw : faceYaw(ch.root.position, toward);
    const say0 = emote !== undefined ? emote : pick([null, null, '?', '!', 'heart', 'star']);
    const say = Math.random() < 0.5 ? say0 : null; // most of the time they just look; a bubble is the exception
    return { dur: rnd(2.2, 4.4), pose: 'look', say, lookYaw: yaw, wave };
  }

  // ---- hiding: inside the home (physical walk behind the facade), or offstage beyond the frame --
  _resolveDoor(ref = null) {
    const th = this.w.theme;
    if (th.doorFor) {
      if (ref != null) return th.doorFor(ref);
      if (this.task?.id === 'stepInside') {
        const va = this.visitAt;
        if (va && Math.hypot(this.ch.root.position.x - va.x, this.ch.root.position.z - va.z) < 3.5) {
          return th.doorFor(va);
        }
        return th.doorFor(this.ch.root.position);
      }
      return th.doorFor(this.doorSpec || th.spots.home?.[0]);
    }
    return null;
  }

  enterHome(sleep, opts = {}) {
    const { instant = false, door = null, onDone = null } = opts || {};
    if (this.task?.id !== 'stepInside' && !door) this.visitAt = null;                          // only a visit leaves from a neighbour's door
    const ch = this.ch, d = this._resolveDoor(door);
    if (instant || !d) {
      this._releaseDoorLock();
      ch.restoreHat(); this.errand = null;
      if (d) {
        ch.root.position.set(d.interior.x, this.w.groundY(d.interior.x, d.interior.z), d.interior.z);
        ch.root.rotation.y = d.yaw;
        this.doorSpec = d; this.doorIdx = d.id;
      }
      ch.hidden = true; ch.root.visible = false; this.state = 'hidden'; this.hiddenKind = 'home'; ch.moving = false; this.doorPhase = null;
      this.w.theme.onEnterHome?.(ch, sleep);
      onDone?.();
      return;
    }
    this.beginDoorEnter(d, { sleep, onDone });
  }

  beginDoorEnter(door, { sleep = false, onDone = null } = {}) {
    const ch = this.ch, d = this._resolveDoor(door);
    if (!d) { this.enterHome(sleep, { instant: true, onDone }); return; }
    this._releaseDoorLock();
    this.cancelMicro();
    this._sitDownT = 0;
    this.doorSpec = d; this.doorIdx = d.id; this._doorSleep = !!sleep; this._doorOnDone = onDone;
    this._doorWaitT = 0; this._doorTransitT = 0;
    this._doorStuckRef = 1e9; this._doorStuckT = 0; this._doorDetours = 0;
    const distToPorch = Math.hypot(ch.root.position.x - d.porch.x, ch.root.position.z - d.porch.z);
    this._doorApproachMax = Math.max(22, (distToPorch / Math.max(0.5, ch.pace())) * 2.2 + 12);
    if (distToPorch > 1.35) {
      this.wps = this._stepOffBench(this.w.route(ch.root.position, [{ x: d.porch.x, z: d.porch.z, tol: 0.28 }]));
      this.wpi = 0; this.sp = 0; ch.speed = ch.pace();
      this.doorPhase = 'approach';
    } else {
      this.doorPhase = 'waitEnter';
      ch.moving = false; ch.pose = 'idle';
    }
    this.state = 'doorEnter';
  }

  _finishDoorEnter() {
    const ch = this.ch, d = this.doorSpec, onDone = this._doorOnDone;
    this._releaseDoorLock();
    ch.restoreHat(); this.errand = null; ch.holdItem(null, 'A', { instant: true });
    // Already walked inside d.interior (tol <= 0.10): flip visible=false at exact walked position with zero position snap
    ch.hidden = true; ch.root.visible = false; ch.moving = false; ch.pose = 'idle';
    this.state = 'hidden'; this.hiddenKind = 'home'; this.doorPhase = null; this._doorOnDone = null;
    this.w.theme.onEnterHome?.(ch, this._doorSleep);
    onDone?.();
  }

  _abortDoorEnter(reason = 'doorAbort') {
    const ch = this.ch, onDone = this._doorOnDone;
    this._releaseDoorLock();
    this.doorPhase = null; this.doorSpec = null; this.doorIdx = -1; this._doorOnDone = null;
    if (this.task) this.endTask(reason);
    else { ch.moving = false; ch.pose = 'idle'; this.state = 'idle'; this.timer = rnd(0.8, 2.0); }
    onDone?.(false);
  }

  _doorLockHolder(d) {
    const h = d.busyBy;
    if (!h || h === this.ch) return null;
    const active = !h.hidden && (h.brain?.state === 'doorEnter' || h.brain?.state === 'doorExit') && (this.w.t - (d.busySince ?? 0)) < 15.0;
    if (!active) { d.busyBy = null; return null; }
    return h;
  }

  _doorBlockedForEnter(d) {
    const ch = this.ch, w = this.w;
    const holder = this._doorLockHolder(d);
    if (holder) return { who: holder, active: true };
    const myD = Math.hypot(ch.root.position.x - d.threshold.x, ch.root.position.z - d.threshold.z);
    for (const c of w.bodies) {
      if (c === ch || c.hidden || c.dragged) continue;
      const dt = Math.hypot(c.root.position.x - d.threshold.x, c.root.position.z - d.threshold.z);
      if (dt < 0.85 && dt < myD + 0.15) {
        const active = c.brain?.state === 'doorEnter' || c.brain?.state === 'doorExit';
        return { who: c, active };
      }
    }
    return null;
  }

  _doorBlockedForExit(d) {
    const ch = this.ch, w = this.w;
    const holder = this._doorLockHolder(d);
    if (holder) {
      // Allow single-file staggered exit only once the person ahead is also exiting and already clear past the porch
      const aheadOut = holder.brain?.state === 'doorExit' && holder.brain?.doorPhase === 'walkOut'
        && Math.hypot(holder.root.position.x - d.interior.x, holder.root.position.z - d.interior.z) > 2.85
        && Math.hypot(holder.root.position.x - d.threshold.x, holder.root.position.z - d.threshold.z) > 1.25;
      if (!aheadOut) return { who: holder, active: true };
    }
    for (const c of w.bodies) {
      if (c === ch || c.hidden || c.dragged) continue;
      if (Math.hypot(c.root.position.x - d.threshold.x, c.root.position.z - d.threshold.z) < 0.95) {
        const active = c.brain?.state === 'doorEnter' || c.brain?.state === 'doorExit';
        return { who: c, active };
      }
    }
    return null;
  }

  _pickExitSpot(d) {
    const ch = this.ch, w = this.w, nx = d.nx, nz = d.nz, tx = -nz, tz = nx;
    // Step cleanly clear of the door leaf into open street/cobbles so multiple exiting villagers fan out without blocking the step.
    const cands = [
      [0.85, 0], [0.95, 0.8], [0.95, -0.8], [1.35, 0.55], [1.35, -0.55], [1.6, 0], [1.4, 1.2], [1.4, -1.2], [0.4, 0], [0, 0],
    ];
    const clear = (q, r) => w.free(q) && !w.bodies.some((c) => c !== ch && !c.hidden && Math.hypot(c.root.position.x - q.x, c.root.position.z - q.z) < r);
    for (const r of [0.85, 0.55]) {
      for (const [fn, ft] of cands) {
        const q = { x: d.porch.x + nx * fn + tx * ft, z: d.porch.z + nz * fn + tz * ft };
        if (clear(q, r)) return q;
      }
    }
    return { x: d.porch.x, z: d.porch.z };
  }

  _updateDoorEnter(dt) {
    const ch = this.ch, w = this.w, d = this.doorSpec;
    if (!d) { this._abortDoorEnter('noDoor'); return; }
    this._doorTransitT += dt;
    if (this.doorPhase === 'approach') {
      const wp = this.wps[this.wpi];
      if (!wp) {
        if (Math.hypot(ch.root.position.x - d.porch.x, ch.root.position.z - d.porch.z) <= 1.45) {
          this.doorPhase = 'waitEnter'; this._doorWaitT = 0; ch.moving = false; ch.pose = 'idle';
        } else {
          this._abortDoorEnter('doorApproachIncomplete');
        }
        return;
      }
      const dist = this.moveToward(wp.x, wp.z, dt, 1, wp);
      if (dist < this._doorStuckRef - 0.05) { this._doorStuckRef = dist; this._doorStuckT = 0; }
      else if (!this.yielding) this._doorStuckT += dt;
      if (this._doorStuckT > 1.4 && this._doorDetours < 2) {
        const q = this.localDetour(wp);
        if (q) { this.wps.splice(this.wpi, 0, { x: q.x, z: q.z, detour: true, tol: 0.35 }); this._doorDetours++; this._doorStuckRef = 1e9; this._doorStuckT = 0; return; }
      }
      if (dist < (wp.tol ?? 0.28)) {
        this._doorStuckRef = 1e9; this._doorStuckT = 0;
        this.wpi++;
        if (this.wpi >= this.wps.length) {
          if (Math.hypot(ch.root.position.x - d.porch.x, ch.root.position.z - d.porch.z) <= 1.45) {
            this.doorPhase = 'waitEnter'; this._doorWaitT = 0; ch.moving = false; ch.pose = 'idle';
          } else {
            this._abortDoorEnter('doorApproachShort');
          }
        }
        return;
      }
      if (this._doorTransitT > this._doorApproachMax || this._doorStuckT > 6.0) {
        this._abortDoorEnter(this._doorStuckT > 6.0 ? 'doorApproachStuck' : 'doorApproachTimeout');
      }
      return;
    }
    if (this.doorPhase === 'waitEnter') {
      this._doorWaitT += dt;
      const blk = this._doorBlockedForEnter(d);
      const maxWait = blk?.active ? 14.0 : 3.8;
      if (blk && this._doorWaitT < maxWait) {
        // If someone is actively exiting through this door, step politely aside so they clear the porch without clipping
        if (blk.active && blk.who?.brain?.state === 'doorExit') {
          const nx = d.nx, nz = d.nz, tx = -nz, tz = nx;
          const side = ((ch.x - d.porch.x) * tx + (ch.z - d.porch.z) * tz) >= 0 ? 1 : -1;
          const waitPt = { x: d.porch.x + nx * 1.15 + tx * side * 0.95, z: d.porch.z + nz * 1.15 + tz * side * 0.95 };
          if (Math.hypot(ch.x - d.porch.x, ch.z - d.porch.z) < 1.05 && w.free(waitPt)) {
            this.moveToward(waitPt.x, waitPt.z, dt, 0.75);
          } else {
            ch.moving = false; ch.pose = 'idle'; this.turnToward(d.yawIn, dt);
          }
          return;
        }
        ch.moving = false; ch.pose = 'idle';
        this.turnToward(d.yawIn, dt);
        // Politely nudge an idle bystander parked directly on the door threshold so doorways never stall
        if (!blk.active && this._doorWaitT > 0.85 && blk.who.brain?.state === 'idle' && !blk.who.brain.frozen && !blk.who.brain.scripted) {
          const aside = blk.who.brain.localDetour({ x: d.porch.x + d.nx * 2.2, z: d.porch.z + d.nz * 2.2 });
          if (aside) blk.who.brain.begin(w.theme.arriveTask, [aside]);
        }
        return;
      }
      if (blk?.active && this._doorWaitT >= maxWait) {
        this._abortDoorEnter('doorBusyTimeout');
        return;
      }
      // Guard: never enter collision-free walkIn unless genuinely at this door's porch
      if (Math.hypot(ch.root.position.x - d.porch.x, ch.root.position.z - d.porch.z) > 2.4) {
        this._abortDoorEnter('doorPorchDrift');
        return;
      }
      d.busyBy = ch; d.busySince = w.t;
      this.wps = [
        { x: d.threshold.x, z: d.threshold.z, doorLeg: true, doorHouse: d.house, tol: 0.14 },
        { x: d.mid.x, z: d.mid.z, doorLeg: true, doorHouse: d.house, tol: 0.16 },
        { x: d.interior.x, z: d.interior.z, doorLeg: true, doorHouse: d.house, tol: 0.10 },
      ];
      this.wpi = 0; this.sp = Math.min(this.sp || 0, ch.pace() * 0.5); ch.speed = ch.pace();
      this.doorPhase = 'walkIn'; this._doorTransitT = 0;
      return;
    }
    if (this.doorPhase === 'walkIn') {
      const wp = this.wps[this.wpi];
      const dist = this.moveToward(wp.x, wp.z, dt, 1, wp);
      if (dist < (wp.tol ?? 0.16)) {
        this.wpi++;
        if (this.wpi >= this.wps.length) {
          if (Math.hypot(ch.root.position.x - d.interior.x, ch.root.position.z - d.interior.z) <= 0.25) {
            this._finishDoorEnter();
          } else {
            this.wps = [{ x: d.interior.x, z: d.interior.z, doorLeg: true, doorHouse: d.house, tol: 0.10 }];
            this.wpi = 0;
          }
        }
        return;
      }
      if (this._doorTransitT > 14.0) {
        // Never hide while unoccluded/far from interior: only finish if already inside, else walk back out cleanly
        if (Math.hypot(ch.root.position.x - d.interior.x, ch.root.position.z - d.interior.z) <= 0.30) {
          this._finishDoorEnter();
        } else {
          this.wps = [
            { x: d.threshold.x, z: d.threshold.z, doorLeg: true, doorHouse: d.house, tol: 0.18 },
            { x: d.porch.x, z: d.porch.z, doorLeg: true, doorHouse: d.house, tol: 0.22 },
          ];
          this.wpi = 0; this.doorPhase = 'abortWalkOut'; this._doorTransitT = 0;
        }
      }
      return;
    }
    if (this.doorPhase === 'abortWalkOut') {
      const wp = this.wps[this.wpi];
      if (!wp) { this._abortDoorEnter('doorWalkInTimeout'); return; }
      const dist = this.moveToward(wp.x, wp.z, dt, 1, wp);
      if (dist < (wp.tol ?? 0.22) || this._doorTransitT > 10.0) {
        this.wpi++;
        if (this.wpi >= this.wps.length || this._doorTransitT > 10.0) this._abortDoorEnter('doorWalkInTimeout');
      }
    }
  }

  exitHome(opts = {}) {
    const ch = this.ch, w = this.w;
    const d = this._resolveDoor(opts.door || this.doorSpec || w.theme.spots.home?.[0]);
    this.visitAt = null;
    if (!d) {
      const h = w.theme.spots.home[0];
      ch.hidden = false; ch.root.visible = true;
      ch.root.position.set(h.x, w.groundY(h.x, h.z), h.z); ch.root.rotation.y = h.yaw ?? 0;
      this.task = null; w.release(ch); this.state = 'idle'; this.timer = rnd(0.5, 3); this.hiddenKind = null;
      w.theme.onExitHome?.(ch); opts.onDone?.();
      return;
    }
    if (this.state === 'doorExit') {
      this._exitOpts = { ...(this._exitOpts || {}), ...opts };
      return;
    }
    this._releaseDoorLock();
    this.doorSpec = d; this.doorIdx = d.id; this._exitOpts = opts || {};
    this._doorWaitT = 0; this._doorTransitT = 0;
    this.state = 'doorExit'; this.doorPhase = 'waitExit';
    ch.hidden = true; ch.root.visible = false; ch.moving = false;
  }

  _updateDoorExit(dt) {
    const ch = this.ch, w = this.w, d = this.doorSpec;
    if (!d) { this.state = 'idle'; this.doorPhase = null; return; }
    if (this.doorPhase === 'waitExit') {
      this._doorWaitT += dt;
      const blk = this._doorBlockedForExit(d);
      const maxWait = blk?.active ? 14.0 : 3.8;
      if (blk && this._doorWaitT < maxWait) {
        if (!blk.active && this._doorWaitT > 0.7 && blk.who.brain?.state === 'idle' && !blk.who.brain.frozen && !blk.who.brain.scripted) {
          const aside = blk.who.brain.localDetour({ x: d.porch.x + d.nx * 2.2, z: d.porch.z + d.nz * 2.2 });
          if (aside) blk.who.brain.begin(w.theme.arriveTask, [aside]);
        }
        return;
      }
      d.busyBy = ch; d.busySince = w.t;
      ch.root.position.set(d.interior.x, w.groundY(d.interior.x, d.interior.z), d.interior.z);
      ch.root.rotation.y = faceYaw(d.interior, d.mid);
      // Reappear strictly at the 100%-occluded house center (zero visible pixels), then walk smoothly out through the facade!
      ch.hidden = false; ch.root.visible = true; this.hiddenKind = null;
      const landing = this._pickExitSpot(d);
      const wps = [
        { x: d.mid.x, z: d.mid.z, doorLeg: true, doorHouse: d.house, tol: 0.16 },
        { x: d.threshold.x, z: d.threshold.z, doorLeg: true, doorHouse: d.house, tol: 0.16 },
        { x: d.porch.x, z: d.porch.z, doorLeg: true, doorHouse: d.house, tol: 0.18 },
      ];
      if (Math.hypot(landing.x - d.porch.x, landing.z - d.porch.z) > 0.2) {
        wps.push({ x: landing.x, z: landing.z, tol: 0.22 });
      }
      this.wps = wps; this.wpi = 0; this.sp = 0; ch.speed = ch.pace(); ch.pose = 'idle';
      // A carried rig (clothes rack, plank, toolbox) rides ahead of the body and can poke through the facade on the very first frame (measured:
      // a 1.6 m rack showed up to 2.7% visible pixels at reveal on some doors). It stays inside with the body until the body is at the door mid-point.
      this._doorHeld = ch.item || null; if (this._doorHeld) this._doorHeldVis = this._doorHeld.visible, this._doorHeld.visible = false;
      this.task = null; w.release(ch);
      this.doorPhase = 'walkOut'; this._doorTransitT = 0;
      return;
    }
    if (this.doorPhase === 'walkOut') {
      this._doorTransitT += dt;
      const wp = this.wps[this.wpi];
      const dist = this.moveToward(wp.x, wp.z, dt, 1, wp);
      if (dist < (wp.tol ?? 0.18) || this._doorTransitT > 14.5) {
        this.wpi++;
        if (this._doorHeld && (this.wpi >= 1)) { if (this._doorHeld === ch.item) this._doorHeld.visible = this._doorHeldVis !== false; this._doorHeld = null; }
        if (this.wpi >= this.wps.length || this._doorTransitT > 14.5) {
          this._releaseDoorLock();
          const opts = this._exitOpts || {}; this._exitOpts = null;
          this.doorPhase = null; this.doorSpec = null; this.doorIdx = -1;
          ch.moving = false; ch.pose = 'idle'; this.state = 'idle'; this.timer = rnd(0.5, 3);
          w.theme.onExitHome?.(ch);
          if (opts.onDone) opts.onDone();
          else if (opts.afterReact) this.reactTo(opts.afterReact[0], opts.afterReact[1]);
          else if (opts.afterTask && !this.frozen) this.begin(opts.afterTask);
        }
      }
    }
  }
  goOffstage(task) {
    const ch = this.ch; ch.restoreHat(); this.errand = null;
    ch.hidden = true; ch.root.visible = false; ch.holdItem(null); ch.moving = false; this.w.release(ch);
    this.state = 'hidden'; this.hiddenKind = 'offstage'; this.timer = rnd(task.away[0], task.away[1]);
    this.gate = this.wps[this.wps.length - 1].gate || this.gate;
  }
  comeBack() {
    const ch = this.ch, w = this.w, g = this.gate || w.theme.gates?.[0];
    if (!g) { this.exitHome(); return; }
    ch.hidden = false; ch.root.visible = true; this.hiddenKind = null; this.task = null;
    ch.root.position.set(g.far.x, w.groundY(g.far.x, g.far.z), g.far.z); ch.root.rotation.y = faceYaw(g.far, g.edge);
    ch.nextLeaveAt = w.t + rnd(60, 130);
    const cg = ch.cargo; ch.cargo = null;
    const dest = cg?.dest ? cg.dest(w, ch) : (w.randomPoint(true) || g.approach);
    this.begin(w.theme.arriveTask, [{ ...g.edge, tight: true }, { ...g.approach }, dest]);
    if (cg) { ch.holdItem(cg.item?.(ch) ?? null, 'both'); this.cargo = cg; }
  }

  command(x, z) {
    const ch = this.ch;
    if (this.state === 'doorEnter' || this.state === 'doorExit') return;
    if (this.state === 'hidden' && this.hiddenKind === 'home') {
      this.exitHome({ onDone: () => this.command(x, z) });
      return;
    }
    if (this.state === 'hidden') return;
    this.cancelMicro();
    if (this.task) this.task.exit?.(ch, this.w, this);
    this.visitAt = null; this._sitDownT = 0;
    ch.holdItem(null); this.w.release(ch); this.task = null; this.react = null; this.partner = null;
    this.wps = [{ x, z }]; this.wpi = 0; this.state = 'travel'; this.cmd = true; this.travelT = 0; this.stuckT = 0; this.stuckRef = 1e9; this.detours = 0;
    ch.pose = 'idle'; ch.speed = ch.pace() * 1.35;
  }

  afterDrop() {
    this.cancelMicro(); this.w.release(this.ch); this.task = null; this.react = null; this.cmd = false; this.partner = null; this.visitAt = null; this._sitDownT = 0; this._turnTo = null; this._sitFrom = null;
    this.ch.moving = false; this.state = 'idle'; this.timer = rnd(0.6, 1.4); this.ch.pose = 'idle';
  }

  // ---- micro-actions ------------------------------------------------------------------
  startMicro() {
    const w = this.w, c = this.ctx(), moving = this.state === 'travel';
    const pool = [];
    for (const m of w.theme.micros || []) {
      if (moving && !m.moving) continue;
      const wt = m.weight(c, this.ch, w);
      if (wt > 0) pool.push([m, wt]);
    }
    this.microT = rnd(5, 13);
    if (!pool.length) return;
    let r = Math.random() * pool.reduce((s, p) => s + p[1], 0), def = pool[0][0];
    for (const [m, wt] of pool) { r -= wt; if (r <= 0) { def = m; break; } }
    const ch = this.ch;
    this.micro = { def, t: 0, dur: rnd(def.dur[0], def.dur[1]), prev: this.state, st: {} };
    this.state = 'micro'; ch.moving = false; ch.pose = def.pose; ch.pt = 0;
    def.enter?.(ch, w, this, this.micro);
  }
  updateMicro(dt) {
    const m = this.micro, ch = this.ch, w = this.w;
    m.t += dt; ch.pt = clamp(m.t / m.dur, 0, 1); ch.moving = false;
    const r = m.def.update?.(dt, ch, w, this, m);
    if (m.t >= m.dur || r === 'done') this.finishMicro();
  }
  finishMicro() {
    const m = this.micro; if (!m) return;
    m.def.exit?.(this.ch, this.w, this, m);
    this.micro = null; this.state = m.prev;
    this.ch.pose = this.state === 'travel' ? (this.task?.travelPose || 'idle') : (this.state === 'perform' ? (this.task?.pose || 'idle') : 'idle');
    this.ch.pt = 0; this.ch.lookAtYaw(null);
  }
  cancelMicro() { if (this.micro) { this.micro.def.exit?.(this.ch, this.w, this, this.micro); this.micro = null; this.ch.pt = 0; } }

  // ---- movement -----------------------------------------------------------------------
  moveToward(tx, tz, dt, speedMul = 1, wp = null) {
    const ch = this.ch, p = ch.root.position, w = this.w;
    const dx = tx - p.x, dz = tz - p.z, dist = Math.hypot(dx, dz);
    if (dist < 0.001) return 0;
    const curWp = wp || this.wps?.[this.wpi];
    const ignoreRect = curWp?.doorHouse || curWp?.bypass || ((p.z < -88 && p.x > -3.9 && p.x < 0.5) ? 'church' : null);
    const isDoorLeg = !!curWp?.doorLeg;
    const isEscape = !!curWp?.escape;
    // Natural step-across-threshold pace: ease smoothly when passing directly through a doorway facade plane
    if (isDoorLeg && this.doorSpec) {
      const td = Math.hypot(p.x - this.doorSpec.threshold.x, p.z - this.doorSpec.threshold.z);
      const frontFacing = Math.abs(this.doorSpec.nz) > 0.5;
      if (td < 0.78) speedMul *= frontFacing ? 0.30 : 0.48;
      else if (td < 1.12) speedMul *= frontFacing ? 0.52 : 0.68;
    }
    // Far offstage lane turns horizontally behind the church's west edge (x ~ -2.6 at z ~ -94): ease pace across the occlusion edge so silhouette area drops smoothly <= 25%/tick
    if (p.x > -3.6 && p.x < -0.8 && p.z < -91.5 && p.z > -95.5) {
      if (p.x > -3.0 && p.x < -1.8) speedMul *= 0.42;
      else speedMul *= 0.65;
    }
    // other people and solid obstacles: look ahead a few seconds, see who or what will be in the way (a walker coming at me, someone
    // standing in my line, a wall/crate/tree across my path) and drift to one side EARLY, keeping to the right, so two people meeting
    // both give a little; ease off when there is no room. Nobody and nothing is walked through.
    let yieldF = 1; const myR = this.radius(), tx0 = dx / dist, tz0 = dz / dist;
    let gdx = tx0, gdz = tz0;
    if (!isDoorLeg) {
      const peers = this._peers(7, tx0, tz0, tx, tz), gy0 = Math.atan2(tx0, tz0);
      const kp = w.keepouts.length ? this._keepPeers(7) : null;
      const obs = this._nearObstacles(p, tx, tz, ignoreRect, ch.speed * speedMul * HORIZON + myR + 1.5, this._obsBuf || (this._obsBuf = []));
      const combined = kp?.length ? peers.concat(kp) : peers;
      if (combined.length || obs.length) {
        const res = planAvoid({ x: p.x, z: p.z, speed: ch.speed * speedMul, r: myR, pri: this.pri(), prevOff: this._avoidOff, prevSpeedF: this._avoidSF }, gy0, combined, { obstacles: obs, goal: { x: tx, z: tz }, goalDist: dist });
        const conflict = res.conflict;
        let whoName = null;
        if (conflict?.kind === 'obstacle') whoName = conflict.obstacle?.name || 'prop';
        else if (conflict) { const who = combined[conflict.i]; whoName = who?.c?.name ?? (who ? 'prop' : null); }
        this._avoidOff += clamp(res.off - this._avoidOff, -1.6 * dt, 1.6 * dt);
        this._avoidSF = res.speedF; yieldF = res.speedF;
        this.lastAvoid = { n: peers.length, obs: obs.length, off: +res.off.toFixed(2), sf: res.speedF, tc: conflict ? +conflict.tc.toFixed(1) : null, dmin: conflict ? +conflict.dmin.toFixed(2) : null, sp: +(this.sp || 0).toFixed(2), who: whoName };
        this._waitT = yieldF < 0.5 ? (this._waitT || 0) + dt : 0;
        if (this._waitT > 3) yieldF = Math.max(yieldF, 0.55);                // nobody waits for ever in a crowded gap: creep on, the hard floor keeps bodies apart
        if (peers.length) {
          const hy = ch.root.rotation.y, gi = pickGaze({ x: p.x, z: p.z, vx: this.vel.x, vz: this.vel.z }, Math.sin(hy), Math.cos(hy), peers, 5);
          this._gazeAt(gi >= 0 ? peers[gi].c : null, dt);
        } else this._gazeAt(null, dt);
      } else { this._avoidOff *= Math.max(0, 1 - 2.5 * dt); this._avoidSF = 1; this._waitT = 0; this._gazeAt(null, dt); }
      if (Math.abs(this._avoidOff) > 1e-3) { const ga = gy0 + this._avoidOff; gdx = Math.sin(ga); gdz = Math.cos(ga); }
    }
    this.yielding = yieldF < 0.6 && !(this._waitT > 3);
    let sx = gdx, sz = gdz;
    const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
    const want = Math.atan2(sx, sz); let hd = ch.root.rotation.y;
    const diff = wrapAngle(want - hd);
    const turnRate = isDoorLeg ? 8.5 : 4.6;
    hd += clamp(diff, -turnRate * dt, turnRate * dt); ch.root.rotation.y = hd;       // people turn, they do not pivot on a spot
    // ease in and out: nobody starts or stops at full speed, and the last leg slows into the destination
    const lastLeg = this.wpi >= this.wps.length - 1;
    const goal = ch.speed * speedMul * yieldF * Math.max(isDoorLeg ? 0.35 : 0.15, Math.cos(diff)) * (lastLeg ? clamp(dist / (isDoorLeg ? 0.6 : 1.1), 0.4, 1) : 1);
    this.sp = (this.sp ?? 0) + (goal - (this.sp ?? 0)) * Math.min(1, dt * (goal < this.sp ? 7 : (isDoorLeg ? 6.0 : 3.2)));
    const step = Math.min(dist, this.sp * dt);
    p.x += Math.sin(hd) * step; p.z += Math.cos(hd) * step;
    // hard floor: two bodies never overlap, whatever happened above (a push, a spawn, a crowded spot)
    if (!isDoorLeg && !isEscape) {
      for (const c of w.bodies) {
        if (c === ch || c.hidden || c.dragged) continue;
        const ox = p.x - c.root.position.x, oz = p.z - c.root.position.z, d = Math.hypot(ox, oz), min = (myR + c.brain.radius()) * 0.82;
        if (d < min && d > 1e-4) { p.x += (ox / d) * (min - d) * 0.6; p.z += (oz / d) * (min - d) * 0.6; }
      }
      for (const k of w.keepouts) {
        if (k.crew?.has(ch)) continue;
        const ox = p.x - k.x, oz = p.z - k.z, d = Math.hypot(ox, oz), min = k.r + myR * 0.6;
        if (d < min && d > 1e-4) { p.x += (ox / d) * (min - d) * 0.6; p.z += (oz / d) * (min - d) * 0.6; }
      }
      const rx0 = p.x, rz0 = p.z;
      w.resolve(p, 0.2, { x: tx, z: tz }, false, ignoreRect ? { ignoreRect } : null);
      // Bounded obstacle escape: never single-tick teleport > 0.35 m if an actor somehow started deep inside an obstacle
      const rdx = p.x - rx0, rdz = p.z - rz0, rd = Math.hypot(rdx, rdz);
      if (rd > 0.35) { p.x = rx0 + (rdx / rd) * 0.35; p.z = rz0 + (rdz / rd) * 0.35; }
    } else if (isDoorLeg && ignoreRect) {
      w.resolve(p, 0.2, { x: tx, z: tz }, false, { ignoreRect, skipBounds: true, skipSoft: true });
    }
    ch.moving = true;
    return Math.hypot(tx - p.x, tz - p.z);
  }

  /** Blocked: step around the obstacle, not off to a random corner of the world. A nearby open point to one side that
   *  makes the most progress toward the goal (people sidestep; they do not wander off). */
  localDetour(goal) {
    const p = this.ch.root.position, w = this.w, gx = goal.x - p.x, gz = goal.z - p.z, gl = Math.hypot(gx, gz) || 1;
    let best = null, bestScore = Infinity;
    for (const r of [1.6, 2.6, 3.8]) for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, q = { x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r };
      if (!w.free(q)) continue;
      const fwd = ((q.x - p.x) * gx + (q.z - p.z) * gz) / (gl * r);           // 1 = straight at the goal (that is what is blocked)
      if (fwd > 0.85) continue;
      const score = Math.hypot(goal.x - q.x, goal.z - q.z) + r * 0.15 + (fwd < -0.3 ? 2 : 0);
      if (score < bestScore) { bestScore = score; best = q; }
    }
    const b = w.theme.bounds, inBounds = p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ;
    return best || (inBounds ? w.randomPoint(true) : null);
  }

  /** Body footprint radius in world units, and a stable priority for settling who gives way. */
  radius() { return 0.28 * this.ch.baseScale; }                 // shoulder-width body, not arms-and-hat
  pri() { if (this._pri == null) { let h = 7; for (const c of this.ch.name) h = (h * 31 + c.charCodeAt(0)) % 997; this._pri = h; } return this._pri + (this.task?.errand ? 500 : 0); }

  /** Standing people ease apart when their bodies intersect (a shared spot, a hand-over, someone walking up): they shuffle, they do not stack. */
  separate(dt) {
    const ch = this.ch, w = this.w, p = ch.root.position;
    if (ch.hidden || ch.dragged || (this.state === 'perform' && this.wps.length && this.wps[this.wps.length - 1].y != null)) return; // seated people stay put
    const myR = this.radius(); let px = 0, pz = 0;
    for (const c of w.bodies) {
      if (c === ch || c.hidden || c.dragged) continue;
      const walking = c.moving && c.brain.state === 'travel';
      const ox = p.x - c.root.position.x, oz = p.z - c.root.position.z, d = Math.hypot(ox, oz), min = (myR + c.brain.radius()) * (walking ? 1.5 : 0.95);   // someone walking at me: I make room a little earlier
      if (d >= min) continue;
      const k = (min - d) / min;
      if (walking) {                                                      // step ASIDE across their path - never along it (a walker used to herd a standing person ahead of them for a minute)
        const fx = Math.sin(c.root.rotation.y), fz = Math.cos(c.root.rotation.y), along = ox * fx + oz * fz;
        if (along < -0.25) continue;                                      // they have already passed me
        let sx = ox - along * fx, sz = oz - along * fz, sl = Math.hypot(sx, sz);
        if (sl < 0.05) { const side = (this.sepSide ??= Math.random() < 0.5 ? -1 : 1); sx = -fz * side; sz = fx * side; sl = 1; }
        px += (sx / sl) * k * 1.6; pz += (sz / sl) * k * 1.6; continue;
      }
      if (d < 1e-4) { this.sepA = this.sepA ?? Math.random() * 6.28; px += Math.cos(this.sepA); pz += Math.sin(this.sepA); } else { px += (ox / d) * k; pz += (oz / d) * k; }
    }
    if (px || pz) {
      let vx = px * 1.6, vz = pz * 1.6;
      const vm = Math.hypot(vx, vz), cap = ch.pace() * 0.85;
      if (vm > cap) { vx *= cap / vm; vz *= cap / vm; }
      p.x += vx * dt; p.z += vz * dt;
      const sx0 = p.x, sz0 = p.z;
      w.resolve(p, 0.2);
      const sdx = p.x - sx0, sdz = p.z - sz0, sd = Math.hypot(sdx, sdz);
      if (sd > 0.35) { p.x = sx0 + (sdx / sd) * 0.35; p.z = sz0 + (sdz / sd) * 0.35; }
      this.overlapT = (this.overlapT || 0) + dt;
    } else this.overlapT = 0;
    // wedged (a corner, a crowd): after a moment the one with lower priority walks a few steps to open ground
    if (this.overlapT > 2.5 && (this.state === 'idle' || this.state === 'micro' || (this.state === 'perform' && !this.task?.noAbort && !this.task?.keepPlace))) {   // keepPlace: a reserved place in a group (the choir) - they ease apart, they do not walk off
      const other = w.bodies.find((c) => c !== ch && !c.hidden && Math.hypot(c.root.position.x - p.x, c.root.position.z - p.z) < (myR + c.brain.radius()) * 0.95);
      if (!other || this.pri() <= other.brain.pri()) {
        const q = this.localDetour({ x: p.x + (p.x - (other?.root.position.x ?? p.x - 1)) * 3, z: p.z + (p.z - (other?.root.position.z ?? p.z)) * 3 });
        this.overlapT = 0;
        if (q) { this.cancelMicro(); if (this.task) this.endTask('wedged'); this.begin(w.theme.arriveTask, [q]); return true; }
      }
    }
  }

  turnToward(yaw, dt) {
    const ch = this.ch, diff = wrapAngle(yaw - ch.root.rotation.y);
    ch.root.rotation.y += clamp(diff, -6 * dt, 6 * dt);
  }

  // ---- main update --------------------------------------------------------------------
  update(dt) {
    const ch = this.ch, w = this.w, p = ch.root.position;
    if (ch.dragged) { this.cancelMicro(); ch.moving = false; ch.pose = 'dragged'; return; }

    const gY = w.groundY(p.x, p.z);
    const lastWp = this.wps.length ? this.wps[this.wps.length - 1] : null;
    const seated = this.state === 'perform' && lastWp?.y != null && lastWp.y > gY + 0.15;
    const sittingDown = this.state === 'travel' && this._sitDownT > 0 && lastWp?.y != null && lastWp.y > gY + 0.15;
    const standingUp = !ch.__hapRide && !seated && !sittingDown && p.y > gY + 0.035;
    this.targetY = (seated || sittingDown) ? lastWp.y : gY;
    // Do not fight scripted vertical motion (ladders, vehicles, leaps) when a happening owns vertical elevation
    if (!ch.__hapRide) {
      if (standingUp) {
        const stepY = Math.min(p.y - gY, 1.35 * dt);
        p.y = (p.y - stepY <= gY + 0.035) ? gY : (p.y - stepY);
      } else if (sittingDown) {
        p.y = damp(p.y, this.targetY, 10, dt);
      } else {
        p.y = damp(p.y, this.targetY, seated ? 9 : 12, dt);
      }
    }

    if (this.state === 'doorEnter') { this._updateDoorEnter(dt); return; }
    if (this.state === 'doorExit') { this._updateDoorExit(dt); return; }

    if (this.state === 'hidden') {
      const t = this.task;
      this.timer -= dt;
      if (this.hiddenKind === 'offstage') { if (this.timer <= 0 || w.env.night > 0.7) this.comeBack(); return; }
      if (t?.sleep) {                                                          // morning is not a stampede: each sleeper gets up in their own time
        if (w.env.night < 0.4) { this.wakeAt ??= w.t + rnd(0, 22); if (w.t >= this.wakeAt) { this.wakeAt = null; this.exitHome(); } } else this.wakeAt = null;
      } else if (this.timer <= 0) this.exitHome();
      return;
    }

    if (this.state === 'react') {
      const r = this.react; r.t += dt;
      if (r.type === 'quake') ch.pose = r.t < 2.3 ? 'stumble' : r.t < 3.0 ? 'fall' : 'idle';
      if (r.type === 'wave' || r.type === 'cheer' || r.type === 'bow' || r.type === 'poke') this.turnToward(w.camYaw, dt);
      if (r.type === 'startle') this.turnToward(w.camYaw, dt * (r.t < 0.35 ? 1.4 : 2.4));   // the whole body comes round, not just the neck
      if (r.type === 'glare') {
        this.turnToward(this.faceTo ?? w.camYaw, dt * 2.4);
        if (r.style === 'flinch') { ch.lookPitch = r.t < 0.5 ? 0.2 : r.pitch; if (r.t > 0.6 && ch.pose === 'recoil') ch.pose = Math.random() < 0.5 ? 'look' : 'shadeEyes'; }
        if (r.style === 'jumpLook' && r.t > 0.95 && ch.pose === 'jumpLook') ch.pose = Math.random() < 0.6 ? 'cheer' : 'pointUp';   // kids love it
        if (r.t > r.dur - 0.7) { ch.pose = 'look'; ch.lookPitch = 0.15; }                 // eyes adjusting
      }
      if (r.type === 'dimmed') {
        if (r.t >= r.scanAt) { r.scanAt = r.t + rnd(0.7, 1.2); this.faceTo = r.yaw0 + rnd(-1.5, 1.5); ch.lookAtYaw(this.faceTo); }
        this.turnToward(this.faceTo, dt * 1.4);
        if (ch.pose === 'flinch' && r.t > 0.6) ch.pose = 'look';
      }
      if (r.type === 'wave' && r.t > 1.7) ch.pose = 'idle';
      if ((r.type === 'waveBack' || r.type === 'notice' || r.type === 'gust') && this.faceTo != null) this.turnToward(this.faceTo, r.type === 'gust' ? dt * 1.5 : dt);
      if (r.type === 'notice' && r.wave && r.t > 1.1 && r.t < r.dur - 0.4) ch.pose = 'wave';
      if (r.type === 'gust' && r.style === 'tumble') ch.pose = r.t < 0.9 ? 'stumble' : r.t < 1.5 ? 'fall' : 'idle';
      if (this.push && this.push.t > 0) { const P = ch.root.position, k = this.push.t / this.push.T; P.x += this.push.vx * dt * k; P.z += (this.push.vz || 0) * dt * k; this.w.resolve(P, 0.2); this.push.t -= dt; }
      if (r.t >= r.dur) {
        this.react = null; ch.lookAtYaw(null); ch.lookPitch = 0; ch.pose = 'idle'; this.state = 'idle'; this.timer = rnd(0.3, 1.2);
        if (this.errand) { const ft = this.w.theme.tasks.find((x) => x.id === 'fetchHat'); if (!ft || !this.begin(ft)) { ch.restoreHat(); this.errand = null; } }
      }
      return;
    }

    if (this.state === 'micro') { if (this.separate(dt)) return; this.updateMicro(dt); return; }

    if (this.state === 'idle') {
      ch.moving = false; if (this.separate(dt)) return;
      this._standGaze(dt);
      if (standingUp) { ch.pose = 'chairUp'; return; }
      if (this.frozen) { this.timer = 1e9; return; } // debug/test: no self-started behaviour (can still react / be pulled into a pair task)
      this.timer -= dt; this.microT -= dt;
      if (ch.pose !== 'idle') ch.pose = 'idle';
      if (this.microT <= 0 && this.timer > 0.4) { this.startMicro(); if (this.state === 'micro') return; }
      if (this.timer > 0) return;
      if (w.env.viewer.present && Math.random() < 0.25) ch.lookAtYaw(w.camYaw);
      const t = this.choose();
      if (t) this.begin(t); else this.timer = 1;
      return;
    }

    if (this.state === 'travel') {
      if (standingUp) {
        // Complete grounded stand-up (Sit_Chair_StandUp) before stepping off a raised bench
        ch.moving = false; ch.pose = 'chairUp';
        return;
      }
      if (ch.pose === 'chairUp') ch.pose = this.task?.travelPose || 'idle';
      this.travelT += dt; this.microT -= dt;
      const wp = this.wps[this.wpi];
      const finalLeg = this.wpi >= this.wps.length - 1;
      if (this._turnTo != null) {                                           // half a step in front of the seat: turn around on the spot, then back onto it
        ch.moving = false; ch.pose = 'idle'; this.turnToward(this._turnTo, dt * 0.9);
        if (Math.abs(wrapAngle(this._turnTo - ch.root.rotation.y)) < 0.14) {
          this._turnTo = null; this._sitFrom = { x: p.x, z: p.z }; this.wpi = this.wps.length - 1; this._sitDownT = this._sitDownT0 = 0.62; ch.pose = 'chairDown';
        }
        return;
      }
      if (this._sitDownT > 0 && finalLeg && wp?.y != null && wp.y > gY + 0.15) {
        // Smooth seated transition (Sit_Chair_Down) before entering bench perform (Sit_Chair_Idle)
        ch.moving = false; ch.pose = 'chairDown';
        if (wp.yaw != null) this.turnToward(wp.yaw, dt);
        if (this._sitFrom) {                                                // backing onto the seat while lowering, not teleporting onto it
          const u = clamp(1 - this._sitDownT / this._sitDownT0, 0, 1), e = u * u * (3 - 2 * u);
          p.x = this._sitFrom.x + (wp.x - this._sitFrom.x) * e; p.z = this._sitFrom.z + (wp.z - this._sitFrom.z) * e;
        }
        this._sitDownT -= dt;
        if (this._sitDownT <= 0) { this._sitDownT = 0; this._sitFrom = null; this.arrive(); }
        return;
      }
      const d = this.moveToward(wp.x, wp.z, dt);
      if (d < this.stuckRef - 0.05) { this.stuckRef = d; this.stuckT = 0; } else if (!this.yielding) this.stuckT += dt;
      this.task?.travelUpdate?.(dt, ch, w, this);
      // blocked? try a detour waypoint before giving up (there is no navmesh, only steering + collision)
      if (this.stuckT > 1.4 && this.detours < 2 && !wp.gate && !this.cmd) {
        const q = this.localDetour(wp); if (q) { this.wps.splice(this.wpi, 0, { x: q.x, z: q.z, detour: true }); this.detours++; this.stuckRef = 1e9; this.stuckT = 0; return; }
      }
      if (this.stuckT > 4 || this.travelT > 150) { this.cmd = false; this.endTask(this.stuckT > 4 ? 'stuck' : 'travelTimeout'); return; }   // a wide hamlet: long errands are normal
      const tol = wp.y != null ? 0.05 : wp.tol ?? ((finalLeg || wp.tight || wp.gate) ? 0.09 : 0.45); // only the destination (and lane/corridor points) need precision
      if (d < tol) {
        this.stuckRef = 1e9; this.stuckT = 0;
        if (wp.pivot && !this.cmd) { this._turnTo = wp.yaw; ch.moving = false; return; }
        if (finalLeg && wp.y != null && wp.y > gY + 0.15 && !this.cmd && !this.task?.offstage && !this.task?.hide) {
          this._sitDownT = this._sitDownT0 = 0.34; ch.moving = false; ch.pose = 'chairDown';
          return;
        }
        this.wpi++;
        if (!wp.detour) this.task?.onReach?.(this.wps.slice(0, this.wpi).filter((q) => !q.detour).length - 1, ch, w, this); // task waypoint index (sidesteps don't count): pick something up, open a door
        if (this.state !== 'travel') return;                           // the hook may have ended or changed the task
        if (this.wpi >= this.wps.length) { this.arrive(); return; }
      }
      if (this.task) { this.checkT += dt; if (this.checkT > 1.5) { this.checkT = 0; this.maybeAbort(); } }
      if (this.state === 'travel' && this.microT <= 0 && !this.cmd && this.task?.micro !== false && !this.partner) this.startMicro();
      return;
    }

    if (this.state === 'perform') {
      ch.moving = false; if (this.separate(dt)) return;
      const t = this.task, last = this.wps[this.wps.length - 1];
      if (ch.pose === 'sit' && !t?.look) this._standGaze(dt);
      if (last.yaw != null) this.turnToward(last.yaw, dt);
      else if (this.faceTo != null) this.turnToward(this.faceTo, dt);
      if (t?.look) ch.lookAtYaw(ch.root.rotation.y + Math.sin(ch.t * 1.1) * 0.9);
      t?.update?.(dt, ch, w, this);
      if (this.state !== 'perform') return;
      this.timer -= dt;
      if (t) { this.checkT += dt; if (this.checkT > 1.5) { this.checkT = 0; this.maybeAbort(); } }
      if (t?.micro) { this.microT -= dt; if (this.microT <= 0) this.startMicro(); }
      if (this.timer <= 0 && this.state === 'perform') this.endTask();
    }
  }

  maybeAbort() {
    const c = this.ctx(), t = this.task, b = this.w.theme.bounds, p = this.ch.root.position;
    if (this.cmd || !t || t.sleep || t.hide || t.offstage || t.noAbort) return;
    if (p.z < b.minZ + 0.5 || p.z > b.maxZ - 0.5) return; // finish walking back onto the main street before switching tasks
    // Only abort for bedtime if there is still room under sleepCap; once the cap is full, the night crew keeps going.
    const sleepers = this.w.characters.filter((o) => o.brain.task?.sleep).length;
    if (c.sleepy && sleepers < (this.w.theme.sleepCap ?? 6) && Math.random() < 0.7) { this.endTask('sleepy'); return; }
    if (t.outdoor && c.heavy && !c.kid && Math.random() < 0.6) this.endTask('weather');
  }

  arrive() {
    const ch = this.ch, t = this.task;
    ch.moving = false;
    if (this.cmd) { this.cmd = false; this.react = null; this.reactTo('cmdIdle'); return; }
    if (t.offstage) { this.goOffstage(t); return; }
    ch.pose = t.pose || 'idle';
    this.timer = rnd(t.dur[0], t.dur[1]);
    this.state = 'perform'; this.checkT = 0;
    if (t.hide) { this.enterHome(!!t.sleep); return; }
    if (t.item && !ch.item) ch.holdItem(t.item(ch), t.hand || 'A');
    t.enter?.(ch, this.w, this);
  }
}
