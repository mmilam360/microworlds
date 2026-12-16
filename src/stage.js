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
    this.occ = 0; this.scenes = []; this.loners = []; this.want = 3; this._dest = new Map(); this._theme = null; this.learned = new Map();
  }

  get zone() { return this.w.theme?.stageZone || { x0: -17, x1: 17, z0: -3.5, z1: 7 }; }
  inZone(p) { const z = this.zone; return p.x >= z.x0 && p.x <= z.x1 && p.z >= z.z0 && p.z <= z.z1; }

  /** Where a task happens, if it has a fixed place: its spots inside the zone (cached per theme). */
  destOf(task) {
    if (this._theme !== this.w.theme) { this._theme = this.w.theme; this._dest.clear(); }
    if (this._dest.has(task.id)) return this._dest.get(task.id);
    let d = null;
    if (task.offstage || task.hide) d = { away: true };
    else if (task.spot) {
      const all = this.w.theme.spots?.[task.spot] || [];
      const list = all.filter((s) => this.inZone(s));
      if (list.length) {
        const x = list.reduce((a, s) => a + s.x, 0) / list.length, z = list.reduce((a, s) => a + s.z, 0) / list.length;
        const r = Math.max(1.5, ...list.map((s) => Math.hypot(s.x - x, s.z - z)));
        // Compact spot groups (e.g. around the bonfire) behave as one anchor; spread-out spots (benches/trees across town)
        // keep their individual positions so a huddle at one bench does not falsely penalize benches on the far side of town.
        d = r <= 4.5 ? { x, z, r } : { spots: list.map((s) => ({ x: s.x, z: s.z })) };
      } else if (all.length) {
        d = { away: true };                                                          // every spot for this task lies outside the stage zone
      }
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
    for (const c of w.characters) {                                                 // learn where each fixed-place task really happens (never partner/social tasks that happen anywhere)
      const b = c.brain; if (c.hidden || b.state !== 'perform' || !b.task || b.task.spot || b.task.partner || b.task.partnerPick || b.task.id === 'chat') continue;
      const l = this.learned.get(b.task.id) || { x: c.x, z: c.z, n: 0, spread: 0 }, a = l.n < 4 ? 0.34 : 0.1;
      l.spread += (Math.hypot(c.x - l.x, c.z - l.z) - l.spread) * a; l.x += (c.x - l.x) * a; l.z += (c.z - l.z) * a; l.n++; this.learned.set(b.task.id, l);
    }
    const vis = w.characters.filter((c) => !c.hidden && !c.dragged && this.inZone(c.root.position));
    this.occ = vis.length;
    // Scale target scene count to awake stage population: a 12-awake Victorian night (~9 on stage) needs a 3rd-scene buffer so 2 scenes stay steady.
    this.want = (day > 0.5 || this.occ >= 9) ? 3 : 2;
    const comp = new Map(); let id = 0;                                             // single-linkage clusters
    for (const a of vis) { if (comp.has(a)) continue; const stack = [a]; comp.set(a, id); while (stack.length) { const q = stack.pop(); for (const c of vis) if (!comp.has(c) && Math.hypot(q.x - c.x, q.z - c.z) < LINK) { comp.set(c, id); stack.push(c); } } id++; }
    const groups = Array.from({ length: id }, () => []); for (const [c, g] of comp) groups[g].push(c);
    this.scenes = groups.filter((g) => g.length >= 2).map((g) => ({ n: g.length, x: g.reduce((a, c) => a + c.x, 0) / g.length, z: g.reduce((a, c) => a + c.z, 0) / g.length }));
    this.loners = groups.filter((g) => g.length === 1).map((g) => ({ x: g[0].x, z: g[0].z }));
  }

  factor(ch, task) {
    if (!this.on || task.sleep) return 1;
    const deficit = this.want - this.scenes.length;                                 // > 0: the frame needs another scene
    // Social / partner tasks naturally create a 2-person scene wherever two villagers meet: encourage when scenes are scarce.
    if (task.partner || task.partnerPick || task.id === 'chat') return deficit > 0 ? 1 + Math.min(2, deficit) * 0.9 : 1;
    const d = this.destOf(task);
    // A villager cannot start a second scene by joining their own spot.
    const loners = this.w.env?.night > 0.5 && ch?.root?.position
      ? this.loners.filter(l => Math.hypot(l.x - ch.root.position.x, l.z - ch.root.position.z) > 0.4)
      : this.loners;
    if (!d) {
      const l = this.learned.get(task.id);
      if (deficit > 0 && ((l && l.n >= 4 && l.spread > 6) || task.id === 'stargaze' || task.id === 'wander')) return 0.55;
      return 1;
    }
    if (d.away) return deficit > 0 ? (this.occ < this.want * 2 ? 0.55 : 0.7) : 1;    // keep awake villagers on stage while scenes are scarce
    if (d.spots) {
      let free = 0, pairLoner = 0, smallJoin = 0;
      for (const p of d.spots) {
        let near = null, nd = 1e9;
        for (const s of this.scenes) { const dd = Math.hypot(s.x - p.x, s.z - p.z); if (dd < nd) { nd = dd; near = s; } }
        if (!near || nd >= LINK + 1.5) {
          if (loners.some((l) => Math.hypot(l.x - p.x, l.z - p.z) < LINK + 1.5)) pairLoner++;
          else free++;
        } else if (near.n < 3) smallJoin++;
      }
      if (deficit > 0) {
        if (pairLoner > 0) return 1 + Math.min(2, deficit) * 1.6;                   // turns a lone villager into a new 2-person scene (paired via preferSlots)
        if (smallJoin > 0) return 1.25;
        if (free > 0) return 1 + Math.min(2, deficit) * 0.25;                       // modest seed for an empty spread-out spot without scattering loners
        return 0.3;
      }
      return free === 0 && pairLoner === 0 && smallJoin === 0 ? 0.8 : 1;
    }
    let near = null, nd = 1e9;
    for (const s of this.scenes) { const dd = Math.hypot(s.x - d.x, s.z - d.z); if (dd < nd) { nd = dd; near = s; } }
    const joins = near && nd < LINK + d.r;
    if (deficit > 0) {
      if (!joins) {
        const pairsLoner = loners.some((l) => Math.hypot(l.x - d.x, l.z - d.z) < LINK + d.r);
        return 1 + Math.min(2, deficit) * (pairsLoner ? 1.6 : 0.65);                // strongly pair up a loner; seed empty in-zone anchors
      }
      if (near.n >= 3) return 0.3;                                                  // yet another body in a scene that already reads adds nothing
      return 1.2;
    }
    if (joins && near.n >= 6) return 0.8;                                           // enough scenes: still avoid one giant huddle
    return 1;
  }

  /** When scenes are scarce and a task has spread-out spots (benches, pond edge), prefer open in-zone slots that actually pair with a loner instead of scattering to an empty corner. */
  preferSlots(pool, ch) {
    if (!this.on || pool.length <= 1) return null;
    const deficit = this.want - this.scenes.length;
    if (deficit <= 0) return null;
    const inZ = pool.filter((s) => this.inZone(s));
    if (!inZ.length) return null;
    const awayFromBig = (s) => this.scenes.every((sc) => sc.n < 3 || Math.hypot(sc.x - s.x, sc.z - s.z) >= LINK + 1.2);
    const nearLoner = inZ.filter((s) => awayFromBig(s) && this.loners.some((l) => Math.hypot(l.x - s.x, l.z - s.z) < LINK && (!ch?.root?.position || Math.hypot(l.x - ch.root.position.x, l.z - ch.root.position.z) > 0.4)));
    if (nearLoner.length) return nearLoner;
    const joinSmall = inZ.filter((s) => awayFromBig(s) && this.scenes.some((sc) => sc.n === 2 && Math.hypot(sc.x - s.x, sc.z - s.z) < LINK));
    if (joinSmall.length) return joinSmall;
    return null;
  }
}
