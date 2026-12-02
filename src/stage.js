// The scene director. The camera is fixed and villagers are small, so what makes the frame worth watching is that the part of
// the picture where they are biggest and sharpest (front and middle of the floor) has SEVERAL separate things going on - a
// circle at the fire, a skater, a delivery, two people chopping - rather than one big huddle with everyone else drifting off.
// It never tells anyone what to do: it only nudges the odds of what an idle villager picks next, exactly like the Director's moods.
//
//   scene  = a cluster of 2+ villagers within a few steps of each other, inside the stage zone
//   want   = how many separate scenes the frame should have right now (three by day, two at night)
//
// factor(ch, task): when there are fewer scenes than wanted, tasks that happen away from every existing scene get likelier
// (they start a new one), tasks that would join an already big scene get less likely, and tasks that would turn a lone
// pair into a proper scene get a nudge. Tasks with no known place are untouched.

const LINK = 3.4;                                                                // people closer than this are in the same scene

export class Stage {
  constructor(world, opts = {}) {
    this.w = world; this.on = opts.on !== false; this.acc = 0; this.every = 0.5;
    this.occ = 0; this.scenes = []; this.want = 3; this._dest = new Map(); this._theme = null; this.learned = new Map();
  }

  get zone() { return this.w.theme?.stageZone || { x0: -17, x1: 17, z0: -3.5, z1: 7 }; }
  inZone(p) { const z = this.zone; return p.x >= z.x0 && p.x <= z.x1 && p.z >= z.z0 && p.z <= z.z1; }

  /** Where a task happens, if it has a fixed place: the middle of its spots that lie inside the zone (cached per theme). */
  destOf(task) {
    if (this._theme !== this.w.theme) { this._theme = this.w.theme; this._dest.clear(); }
    if (this._dest.has(task.id)) return this._dest.get(task.id);
    let d = null;
    if (task.offstage || task.hide) d = { away: true };
    else if (task.spot) {
      const list = (this.w.theme.spots?.[task.spot] || []).filter((s) => this.inZone(s));
      if (list.length) { const x = list.reduce((a, s) => a + s.x, 0) / list.length, z = list.reduce((a, s) => a + s.z, 0) / list.length; d = { x, z, r: Math.max(1.5, ...list.map((s) => Math.hypot(s.x - x, s.z - z))) }; }
    }
    if (!d) {                                                                        // no fixed spot (walks to a point, rolls a ball, chops a tree): where do people actually end up doing it?
      const l = this.learned.get(task.id);
      if (l && l.n >= 4 && l.spread < 4.2 && this.inZone(l)) return { x: l.x, z: l.z, r: Math.max(1.8, l.spread) };
      return null;
    }
    this._dest.set(task.id, d); return d;
  }

  update(dt) {
    this.acc += dt; if (this.acc < this.every) return; this.acc = 0;
    const w = this.w, day = 1 - (w.env?.night ?? 0);
    this.want = day > 0.5 ? 3 : 2;
    for (const c of w.characters) {                                                 // learn where each kind of task really happens
      const b = c.brain; if (c.hidden || b.state !== 'perform' || !b.task || b.task.spot) continue;
      const l = this.learned.get(b.task.id) || { x: c.x, z: c.z, n: 0, spread: 0 }, a = l.n < 4 ? 0.34 : 0.1;
      l.spread += (Math.hypot(c.x - l.x, c.z - l.z) - l.spread) * a; l.x += (c.x - l.x) * a; l.z += (c.z - l.z) * a; l.n++; this.learned.set(b.task.id, l);
    }
    const vis = w.characters.filter((c) => !c.hidden && !c.dragged && this.inZone(c.root.position));
    this.occ = vis.length;
    const comp = new Map(); let id = 0;                                             // single-linkage clusters
    for (const a of vis) { if (comp.has(a)) continue; const stack = [a]; comp.set(a, id); while (stack.length) { const q = stack.pop(); for (const c of vis) if (!comp.has(c) && Math.hypot(q.x - c.x, q.z - c.z) < LINK) { comp.set(c, id); stack.push(c); } } id++; }
    const groups = Array.from({ length: id }, () => []); for (const [c, g] of comp) groups[g].push(c);
    this.scenes = groups.filter((g) => g.length >= 2).map((g) => ({ n: g.length, x: g.reduce((a, c) => a + c.x, 0) / g.length, z: g.reduce((a, c) => a + c.z, 0) / g.length }));
  }

  factor(ch, task) {
    if (!this.on || task.sleep) return 1;
    const d = this.destOf(task); if (!d) return 1;
    const deficit = this.want - this.scenes.length;                                 // > 0: the frame needs another scene
    if (d.away) return deficit > 0 && this.occ < this.want * 2 ? 0.8 : 1;           // do not all wander off while the stage is thin
    let near = null, nd = 1e9;
    for (const s of this.scenes) { const dd = Math.hypot(s.x - d.x, s.z - d.z); if (dd < nd) { nd = dd; near = s; } }
    const joins = near && nd < LINK + d.r;
    if (deficit > 0) {
      if (!joins) return 1 + Math.min(2, deficit) * 0.95;                           // starts a scene somewhere new
      if (near.n >= 3) return 0.3;                                                  // yet another body in a scene that already reads adds nothing
      return 1.2;
    }
    if (joins && near.n >= 6) return 0.8;                                           // enough scenes: still avoid one giant huddle
    return 1;
  }
}
