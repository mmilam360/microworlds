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

export const faceYaw = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);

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
    ch.nextLeaveAt = rnd(25, 70);
  }

  ctx() {
    const w = this.w, e = w.env, ch = this.ch;
    return {
      ch, kid: ch.kid, nightness: e.night, night: this.state === 'hidden' ? e.night > 0.4 : e.night > 0.65,
      daylight: 1 - e.night, precip: e.precipKind, pI: e.precipI, thunder: e.thunder, clouds: e.clouds,
      heavy: (e.precipKind !== 'none' && e.precipI > 0.5) || e.thunder,
      wind: e.wind, viewer: e.viewer.present, audience: e.viewer.audience,
      theme: w.theme.id, last: this.lastTask, t: w.t, lively: e.lively || 0, mood: w.director?.mood,
    };
  }

  // ---- decisions ----------------------------------------------------------------------
  choose() {
    const w = this.w, c = this.ctx(), pool = [];
    if (this.revenge && this.revenge.until > w.t) {
      const t = w.theme.tasks.find((x) => x.id === 'snowball');
      if (t && this.revenge.who && !this.revenge.who.hidden) { this.forceTarget = this.revenge.who; this.revenge = null; return t; }
    }
    this.revenge = null;
    for (const t of w.theme.tasks) {
      let wt = t.weight(c, w);
      if (wt <= 0) continue;
      if (w.director && !t.sleep && !t.hide) wt *= w.director.weightFactor(this.ch, t);
      if (t.id === this.lastTask) wt *= 0.25;
      if (t.spot && !w.hasFree(t.spot)) continue;
      pool.push([t, wt]);
    }
    if (!pool.length) return null;
    let r = Math.random() * pool.reduce((s, p) => s + p[1], 0);
    for (const [t, wt] of pool) { r -= wt; if (r <= 0) return t; }
    return pool[0][0];
  }

  /** Start a task. `forcedWps` overrides the task's own waypoint logic (used by arrivals). */
  begin(task, forcedWps = null) {
    const w = this.w, ch = this.ch;
    w.release(ch);
    this.st = {}; this.partner = null;
    const c = this.ctx();
    let wps = null;
    if (forcedWps) wps = forcedWps;
    else if (task.spot) { const s = w.claim(task.spot, ch); wps = s ? [s] : null; }
    else if (task.waypoints) wps = task.waypoints(c, w, ch, this);
    if (!wps || !wps.length) { w.release(ch); this.partner = null; this.st = {}; this.forceTarget = null; this.state = 'idle'; this.timer = rnd(0.5, 1.5); return false; }
    this.task = task; this.lastTask = task.id; this.wps = wps; this.wpi = 0; w.director?.noteTask(ch, task.id);
    ch.pose = task.travelPose || 'idle';
    ch.speed = (task.speed || 1) * (ch.kid ? 3.2 : 2.9); // this matches the measured stride of the walk clip -> feet plant instead of skating // a natural walking pace for their body size (the walk clip is measured to match)
    ch.lookAtYaw(null);
    if (task.item) ch.holdItem(task.item(ch), task.hand || 'A');
    this.state = 'travel'; this.travelT = 0; this.stuckRef = 1e9; this.stuckT = 0; this.detours = 0; this.cmd = false;
    return true;
  }

  /** Called on a partner when another character starts a pair task with them. */
  beginPartner(task, initiator, wps) {
    const ch = this.ch;
    if (this.state === 'hidden' || this.state === 'react' || ch.dragged) return false;
    this.cancelMicro();
    if (this.task) this.task.exit?.(ch, this.w, this);
    ch.holdItem(null); this.w.release(ch); this.react = null; this.cmd = false;
    this.task = task; this.lastTask = task.id; this.wps = wps; this.wpi = 0; this.st = { partner: initiator, role: 'partner' }; this.partner = initiator; this.w.director?.noteTask(ch, task.id);
    ch.pose = 'idle'; ch.speed = ch.kid ? 3.2 : 2.9; ch.lookAtYaw(null);
    this.state = 'travel'; this.travelT = 0; this.stuckRef = 1e9; this.stuckT = 0; this.detours = 0;
    return true;
  }

  endTask() {
    const ch = this.ch, t = this.task;
    if (t?.exit) t.exit(ch, this.w, this);
    ch.holdItem(null); ch.moving = false; ch.pose = 'idle'; ch.lookAtYaw(null);
    ch.speed = ch.kid ? 3.2 : 2.9;
    this.w.release(ch);
    this.task = null; this.partner = null; this.state = 'idle'; this.timer = rnd(0.4, 1.6); this.faceTo = null;
  }

  // ---- reactions (override whatever the character is doing) ---------------------------
  reactTo(type, opts = {}) {
    const ch = this.ch;
    if (ch.dragged) return;
    if (this.state === 'hidden') {
      if (type !== 'quake' || this.hiddenKind === 'offstage') return; // only a quake drags sleepers out
      this.exitHome();
    }
    this.cancelMicro();
    if (this.task) { this.task.exit?.(ch, this.w, this); }
    ch.holdItem(null); ch.moving = false; this.w.release(ch); this.task = null; this.partner = null;
    let spec = null;
    if (type === 'gust') spec = this._gustReaction(opts); else if (type === 'notice') spec = this._noticeReaction(opts);
    else spec = {
      quake:   { dur: 3.4, pose: 'stumble', say: '!' },
      wave:    { dur: 2.6, pose: 'wave', say: opts.kidAudience ? 'star' : 'heart', face: true },
      startle: { dur: 0.8, pose: 'hop', say: '!' },
      cheer:   { dur: 2.4, pose: 'cheer', say: 'star', face: true },
      bow:     { dur: 2.0, pose: 'bow', face: true },
      poke:    { dur: 1.5, pose: 'hop', say: 'heart', face: true },
      splat:   { dur: 1.5, pose: 'splat', say: '!' },
      cmdIdle: { dur: 2.5, pose: 'wave', face: true },
      waveBack: { dur: 1.8, pose: 'wave', say: 'heart' },
    }[type];
    if (!spec) return;
    this.react = { type, t: 0, ...spec };
    this.state = 'react'; ch.pose = spec.pose;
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
  /** Turn to look at something (a position, or the viewer), maybe with an emote - then carry on. */
  _noticeReaction({ toward = 'camera', emote, wave = false, up = false } = {}) {
    const ch = this.ch, w = this.w;
    const yaw = toward === 'camera' || !toward ? w.camYaw : faceYaw(ch.root.position, toward);
    const say0 = emote !== undefined ? emote : pick([null, null, '?', '!', 'heart', 'star']);
    const say = Math.random() < 0.5 ? say0 : null; // most of the time they just look; a bubble is the exception
    return { dur: rnd(2.2, 4.4), pose: 'look', say, lookYaw: yaw, wave };
  }

  // ---- hiding: inside the home, or offstage beyond the frame ---------------------------
  enterHome(sleep) {
    const ch = this.ch; ch.restoreHat(); this.errand = null;
    ch.hidden = true; ch.root.visible = false; this.state = 'hidden'; this.hiddenKind = 'home'; ch.moving = false;
    this.w.theme.onEnterHome?.(ch, sleep);
  }
  exitHome() {
    const ch = this.ch, h = this.w.theme.spots.home[0];
    ch.hidden = false; ch.root.visible = true;
    ch.root.position.set(h.x, 0, h.z); ch.root.rotation.y = h.yaw ?? 0; ch.squash = 0.6;
    this.task = null; this.w.release(ch); this.state = 'idle'; this.timer = rnd(0.5, 3); this.hiddenKind = null;
    this.w.theme.onExitHome?.(ch);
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
    ch.root.position.set(g.far.x, 0, g.far.z); ch.root.rotation.y = faceYaw(g.far, g.edge);
    ch.nextLeaveAt = w.t + rnd(60, 130);
    const dest = w.randomPoint() || g.approach;
    this.begin(w.theme.arriveTask, [g.edge, g.approach, dest]);
  }

  command(x, z) {
    const ch = this.ch;
    if (this.state === 'hidden' && this.hiddenKind === 'home') this.exitHome();
    if (this.state === 'hidden') return;
    this.cancelMicro();
    if (this.task) this.task.exit?.(ch, this.w, this);
    ch.holdItem(null); this.w.release(ch); this.task = null; this.react = null; this.partner = null;
    this.wps = [{ x, z }]; this.wpi = 0; this.state = 'travel'; this.cmd = true; this.travelT = 0; this.stuckT = 0; this.stuckRef = 1e9; this.detours = 0;
    ch.pose = 'idle'; ch.speed = ch.kid ? 3.6 : 3.3;
  }

  afterDrop() {
    this.cancelMicro(); this.w.release(this.ch); this.task = null; this.react = null; this.cmd = false; this.partner = null;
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
  moveToward(tx, tz, dt, speedMul = 1) {
    const ch = this.ch, p = ch.root.position, w = this.w;
    const dx = tx - p.x, dz = tz - p.z, dist = Math.hypot(dx, dz);
    if (dist < 0.001) return 0;
    let px = 0, pz = 0;
    for (const o of w.obstacles) {
      let ox, oz, d, m;
      if (o.type === 'circle') {
        ox = p.x - o.x; oz = p.z - o.z; d = Math.hypot(ox, oz); m = o.r + 0.5;
      } else {
        const nx = clamp(p.x, o.x0, o.x1), nz = clamp(p.z, o.z0, o.z1);
        ox = p.x - nx; oz = p.z - nz; d = Math.hypot(ox, oz);
        m = 0.62; // keep a gentle clearance from building faces so nobody grinds along a wall
        if (d < 1e-3) { ox = 1; oz = 0; d = 1; } // inside the rect: shove out along the short axis
      }
      if (d < m && d >= 0) { const s = (m - Math.min(d, m)) / m * (d > 1e-3 ? 1 : 1); px += (ox / d) * s; pz += (oz / d) * s; }
    }
    for (const c of w.characters) {
      if (c === ch || c.hidden || c.dragged) continue;
      const ox = p.x - c.root.position.x, oz = p.z - c.root.position.z, d = Math.hypot(ox, oz);
      if (d < 0.55 && d > 1e-3) { const s = (0.55 - d) / 0.55; px += (ox / d) * s * 0.8; pz += (oz / d) * s * 0.8; }
    }
    let sx = dx / dist + px * 1.8, sz = dz / dist + pz * 1.8;
    const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
    const want = Math.atan2(sx, sz); let hd = ch.root.rotation.y;
    const diff = wrapAngle(want - hd);
    hd += clamp(diff, -7 * dt, 7 * dt); ch.root.rotation.y = hd;
    const step = Math.min(dist, ch.speed * speedMul * dt * Math.max(0.15, Math.cos(diff)));
    p.x += Math.sin(hd) * step; p.z += Math.cos(hd) * step;
    w.resolve(p, 0.2);
    ch.moving = true;
    return Math.hypot(tx - p.x, tz - p.z);
  }

  turnToward(yaw, dt) {
    const ch = this.ch, diff = wrapAngle(yaw - ch.root.rotation.y);
    ch.root.rotation.y += clamp(diff, -6 * dt, 6 * dt);
  }

  // ---- main update --------------------------------------------------------------------
  update(dt) {
    const ch = this.ch, w = this.w, p = ch.root.position;
    if (ch.dragged) { this.cancelMicro(); ch.moving = false; ch.pose = 'dragged'; return; }

    const seated = this.state === 'perform' && this.wps.length && this.wps[this.wps.length - 1].y != null;
    this.targetY = seated ? this.wps[this.wps.length - 1].y : w.groundY(p.x, p.z);
    p.y = damp(p.y, this.targetY, 14, dt);

    if (this.state === 'hidden') {
      const t = this.task;
      this.timer -= dt;
      if (this.hiddenKind === 'offstage') { if (this.timer <= 0 || w.env.night > 0.7) this.comeBack(); return; }
      if (t?.sleep ? w.env.night < 0.4 : this.timer <= 0) this.exitHome();
      return;
    }

    if (this.state === 'react') {
      const r = this.react; r.t += dt;
      if (r.type === 'quake') ch.pose = r.t < 2.3 ? 'stumble' : r.t < 3.0 ? 'fall' : 'idle';
      if (r.type === 'wave' || r.type === 'cheer' || r.type === 'bow' || r.type === 'poke') this.turnToward(w.camYaw, dt);
      if (r.type === 'wave' && r.t > 1.7) ch.pose = 'idle';
      if ((r.type === 'waveBack' || r.type === 'notice' || r.type === 'gust') && this.faceTo != null) this.turnToward(this.faceTo, r.type === 'gust' ? dt * 1.5 : dt);
      if (r.type === 'notice' && r.wave && r.t > 1.1 && r.t < r.dur - 0.4) ch.pose = 'wave';
      if (r.type === 'gust' && r.style === 'tumble') ch.pose = r.t < 0.9 ? 'stumble' : r.t < 1.5 ? 'fall' : 'idle';
      if (this.push && this.push.t > 0) { const P = ch.root.position, k = this.push.t / this.push.T; P.x += this.push.vx * dt * k; this.w.resolve(P, 0.2); this.push.t -= dt; }
      if (r.t >= r.dur) {
        this.react = null; ch.lookAtYaw(null); ch.pose = 'idle'; this.state = 'idle'; this.timer = rnd(0.3, 1.2);
        if (this.errand) { const ft = this.w.theme.tasks.find((x) => x.id === 'fetchHat'); if (!ft || !this.begin(ft)) { ch.restoreHat(); this.errand = null; } }
      }
      return;
    }

    if (this.state === 'micro') { this.updateMicro(dt); return; }

    if (this.state === 'idle') {
      ch.moving = false;
      if (this.frozen) { this.timer = 1e9; return; } // debug/test: no self-started behaviour (can still react / be pulled into a pair task)
      if (ch.wearingGlasses && (w.env.night > 0.5 || (w.env.precipKind !== 'none' && w.env.precipI > 0.05))) ch.setGlasses(false);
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
      this.travelT += dt; this.microT -= dt;
      const wp = this.wps[this.wpi];
      const d = this.moveToward(wp.x, wp.z, dt);
      if (d < this.stuckRef - 0.05) { this.stuckRef = d; this.stuckT = 0; } else this.stuckT += dt;
      // blocked? try a detour waypoint before giving up (there is no navmesh, only steering + collision)
      if (this.stuckT > 1.4 && this.detours < 2 && !wp.gate && !this.cmd) {
        const q = w.randomPoint(); if (q) { this.wps.splice(this.wpi, 0, q); this.detours++; this.stuckRef = 1e9; this.stuckT = 0; return; }
      }
      if (this.stuckT > 4 || this.travelT > 60) { this.cmd = false; this.endTask(); return; }
      if (d < (wp.y != null ? 0.05 : 0.09)) {
        this.stuckRef = 1e9; this.stuckT = 0; this.wpi++;
        if (this.wpi >= this.wps.length) { this.arrive(); return; }
      }
      if (this.task) { this.checkT += dt; if (this.checkT > 1.5) { this.checkT = 0; this.maybeAbort(); } }
      if (this.state === 'travel' && this.microT <= 0 && !this.cmd && this.task?.micro !== false && !this.partner) this.startMicro();
      return;
    }

    if (this.state === 'perform') {
      ch.moving = false;
      const t = this.task, last = this.wps[this.wps.length - 1];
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
    const c = this.ctx(), t = this.task;
    if (this.cmd || !t || t.sleep || t.hide || t.offstage || t.noAbort) return;
    if (c.night && !c.ch.nightOwl && Math.random() < 0.7) { this.endTask(); return; }
    if (t.outdoor && c.heavy && !c.kid && Math.random() < 0.6) this.endTask();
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
    t.enter?.(ch, this.w, this);
  }
}
