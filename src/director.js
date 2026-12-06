// The Director makes the world feel alive rather than scripted. It never tells a character what to do; it only shapes the odds:
//   - a DAILY MOOD (seeded by the date, so today feels different from yesterday but is stable all day)
//   - drifting PERSONALITIES (energy / sociable / brave / tidy) that wander a little every day
//   - MEMORY, so a character does not fall into a loop (recent activities become less likely, untried ones more)
//   - RELATIONSHIPS: friends seek each other out, rivals have snowball fights, and it all persists
//   - RANDOM HAPPENINGS (shooting stars, birds, snow sliding off the roof, an aurora, ...), spaced irregularly
//   - things that PERSIST between visits (presents pile up under the tree, small snow folk are left standing)
//
// Storage + RNG are injectable so all of this is unit-tested (tests/director.test.js).

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

export function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function seeded(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const MOODS = {
  playful:     { social: 1.5, active: 1.4, calm: 0.7, rate: 1.2 },
  cozy:        { calm: 1.7, indoor: 1.3, active: 0.65, social: 1.1, rate: 0.9 },
  busy:        { creative: 1.7, chore: 1.5, social: 0.8, rate: 1.0 },
  festive:     { creative: 1.35, social: 1.35, music: 1.6, rate: 1.4 },
  sleepy:      { calm: 1.5, active: 0.55, rate: 0.7 },
  adventurous: { adventure: 2.4, active: 1.2, calm: 0.75, rate: 1.3 },
};

// what kind of thing each activity is; unknown activities are neutral
export const TAGS = {
  snowball: ['social', 'active'], chat: ['social', 'calm'], warm: ['calm'], cocoa: ['calm', 'indoor'], snowman: ['creative', 'active'],
  decorate: ['creative'], skate: ['active'], carry: ['chore'], dance: ['active', 'social', 'music'], snowAngel: ['active'],
  leave: ['adventure'], read: ['calm'], fish: ['calm'], sunbathe: ['calm'], sandcastle: ['creative'], skipStone: ['calm'], coconut: [],
};

const HAT_COLORS = ['#f2c14e', '#e8736a', '#4b5d73', '#9b6be0', '#4fb3a9', '#d9453f', '#7bc4a4', '#f2a03d', '#5b8bd9', '#e86ea8'];
const SCARF_COLORS = ['#fff4d6', '#e8736a', '#ffe08a', '#7bc4a4', '#f2c14e', '#d9453f', '#9ad1e8', '#c9a7ff', '#ff9f68'];
const BULB_SETS = [
  ['#ff6b6b', '#ffd166', '#6bd6ff', '#9be28a', '#ffffff'], ['#ffd166', '#ff9a6b', '#fff0b0', '#ff7b8a', '#ffffff'],
  ['#6bd6ff', '#9ad1e8', '#c9a7ff', '#ffffff', '#9be28a'], ['#ff6b6b', '#ffffff', '#ff6b6b', '#ffffff', '#9be28a'],
  ['#ffd166', '#ffd166', '#fff0b0', '#ffe08a', '#ffffff'],
];
const DEFAULT_TRAITS = { Mara: [0.65, 0.8, 0.5, 0.6], Kai: [0.55, 0.5, 0.75, 0.5], Nana: [0.35, 0.7, 0.4, 0.8], Pip: [0.9, 0.85, 0.6, 0.3], Juno: [0.8, 0.45, 0.9, 0.4], Suki: [0.85, 0.75, 0.45, 0.35], Rudi: [0.5, 0.6, 0.6, 0.7], Bram: [0.45, 0.4, 0.55, 0.85], Otto: [0.7, 0.55, 0.65, 0.75], Vera: [0.6, 0.8, 0.5, 0.55], Milo: [0.95, 0.7, 0.4, 0.3], Ivy: [0.8, 0.6, 0.55, 0.5] };
const KEY = 'mw-world-v1';

// What each person wants, and which activities satisfy it. Needs drift down over time (faster in the cold, in the dark,
// while walking), and doing the right thing fills them back up, so what someone does next has a reason.
const NEED_FOR = { warm: 'warm', cocoa: 'warm', visitHome: 'warm', inside: 'warm', skate: 'fun', snowball: 'fun', dance: 'fun', snowAngel: 'fun', rollSnowball: 'fun', carry: 'fun', decorate: 'fun', snowman: 'fun', chat: 'social', wander: 'rest' };
const GIVES = { warm: { warm: 0.05 }, cocoa: { warm: 0.035, rest: 0.03 }, visitHome: { warm: 0.06, rest: 0.04 }, inside: { warm: 0.05, rest: 0.03 }, skate: { fun: 0.05 }, snowball: { fun: 0.05, social: 0.04 }, dance: { fun: 0.07, social: 0.02 }, snowAngel: { fun: 0.05 }, rollSnowball: { fun: 0.04 }, decorate: { fun: 0.025 }, snowman: { fun: 0.03 }, chat: { social: 0.07 }, chatPartner: { social: 0.07 }, stokeFire: { warm: 0.02 }, deliverParcel: { social: 0.01 }, sleep: { rest: 0.08 }, wander: { rest: 0.01 } };

export class Director {
  constructor(world, { storage = null, now = () => new Date(), rng = Math.random } = {}) {
    this.w = world; this.storage = storage; this.nowFn = now; this.rng = rng;
    this.dayKey = ''; this.dirty = false; this.saveT = 15; this.nextEventIn = 20 + rng() * 30; this.recentEvents = [];
    this.memory = new Map(); this.s = this._load();
    this._rollDay();
  }

  // ------------------------------------------------------------------ persistence
  _load() {
    let s = null; try { s = JSON.parse(this.storage?.getItem(KEY) || 'null'); } catch { s = null; }
    return { v: 1, days: 0, lastDay: '', traits: {}, aff: {}, gifts: 0, folk: 0, evAt: {}, stats: {}, ...(s || {}), village: { logs: 6, folk: 0, saplings: [], ...((s && s.village) || {}) }, project: { ...((s && s.project) || {}) }, houses: { ...((s && s.houses) || {}) } };
  }
  save() { if (!this.dirty || !this.storage) return; try { this.storage.setItem(KEY, JSON.stringify(this.s)); this.dirty = false; } catch { /* storage full or blocked */ } }
  get state() { return this.s; }

  // ------------------------------------------------------------------ world age & disaster gating
  worldAge() {
    const d = this.s.days || 0;
    if (d < 2) return 0;      // days 0–1: starter phase
    if (d < 4) return 2;      // days 2–3: early phase
    if (d < 7) return 4;      // days 4–6: mid phase
    if (d < 9) return 7;      // days 7–8: late phase
    return 8;                 // day 8+: disasters unlocked
  }
  disastersUnlocked() { return (this.s.days || 0) >= 8; }

  // ------------------------------------------------------------------ the day
  dayStamp() { const d = this.nowFn(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }
  _rollDay() {
    const key = this.dayStamp(); this.dayKey = key;
    const r = seeded(hashStr(key + '|mood'));
    const names = Object.keys(MOODS); this.mood = names[Math.floor(r() * names.length)];
    this.tint = r();                                             // 0..1 seed for daily palettes
    if (this.s.lastDay !== key) {
      this.s.days += 1; this.s.lastDay = key;
      // personalities wander a little each day; friendships and grudges cool off
      const dr = seeded(hashStr(key + '|drift'));
      for (const name of Object.keys(this.s.traits)) for (let i = 0; i < 4; i++) this.s.traits[name][i] = clamp(this.s.traits[name][i] + (dr() - 0.5) * 0.28, 0.15, 1);
      for (const k of Object.keys(this.s.aff)) this.s.aff[k] *= 0.88;
      if (dr() < 0.65) this.s.gifts = Math.min(9, this.s.gifts + 1); // a new present appears most days
      const vg = this.s.village; vg.logs = Math.min(14, vg.logs + 3);  // firewood gets cut while nobody is watching
      if (vg.saplings.length < 14) vg.saplings.push({ born: this.s.days, u: dr(), v: dr() }); // and a young pine takes root somewhere new
      this._ageHouses(dr);  // age houses each day: weather damage accumulates
      this.memory?.clear();
      this.dirty = true;
    }
  }
  _ageHouses(dr) {
    const houses = this.s.houses;
    for (const houseId in houses) {
      const h = houses[houseId];
      if (!h) continue;
      h.weatherDamageAccum = (h.weatherDamageAccum || 0) + 0.075 + dr() * 0.03;
      h.daysInState = (h.daysInState || 0) + 1;
      if (h.state === 'pristine' && h.weatherDamageAccum >= 1.0) {
        h.state = 'weathered'; h.weatherDamageAccum = 0; h.daysInState = 0;
      } else if (h.state === 'weathered' && h.weatherDamageAccum >= 1.0) {
        h.state = 'needs-repair'; h.weatherDamageAccum = 0; h.daysInState = 0;
      }
    }
  }
  getHouseState(houseId) {
    const h = this.s.houses[houseId];
    return h || { state: 'pristine', daysInState: 0, weatherDamageAccum: 0, lastRepaired: null, repairProgress: 0, occupant: null };
  }
  startHouseRepair(houseId) {
    const h = this.s.houses[houseId];
    if (h && h.state === 'needs-repair') { h.state = 'repairing'; h.repairProgress = 0; h.daysInState = 0; this.dirty = true; return true; }
    return false;
  }
  tickHouseRepair(houseId, dt) {
    const h = this.s.houses[houseId];
    if (h && h.state === 'repairing') { h.repairProgress = (h.repairProgress || 0) + dt; return h.repairProgress; }
    return 0;
  }
  completeHouseRepair(houseId) {
    const h = this.s.houses[houseId];
    if (h) { h.state = 'pristine'; h.weatherDamageAccum = 0; h.daysInState = 0; h.lastRepaired = this.w.t ?? 0; h.repairProgress = 0; this.dirty = true; }
  }
  traits(name) {
    if (!this.s.traits[name]) { const d = DEFAULT_TRAITS[name] || [0.5, 0.5, 0.5, 0.5]; this.s.traits[name] = d.map((x) => clamp(x + (this.rng() - 0.5) * 0.2, 0.15, 1)); this.dirty = true; }
    const [energy, social, brave, tidy] = this.s.traits[name]; return { energy, social, brave, tidy };
  }
  /** Changes what a character is wearing from one day to the next. */
  dayOutfit(name, outfit) {
    if (!outfit) return outfit;
    const r = seeded(hashStr(this.dayKey + '|' + name)); const o = { ...outfit };
    if (o.hat) o.hat = { ...o.hat, color: HAT_COLORS[Math.floor(r() * HAT_COLORS.length)] };
    if (o.scarf) o.scarf = SCARF_COLORS[Math.floor(r() * SCARF_COLORS.length)];
    return o;
  }
  bulbPalette() { return BULB_SETS[Math.floor(this.tint * BULB_SETS.length) % BULB_SETS.length]; }

  // ------------------------------------------------------------------ choosing activities
  tagsOf(id) { return TAGS[id] || []; }
  /** Multiplier on the base weight of an activity for this character right now. */
  weightFactor(ch, task) {
    const tags = this.tagsOf(task.id), mood = MOODS[this.mood], t = this.traits(ch.name);
    let m = 1;
    for (const tag of tags) {
      if (mood[tag]) m *= mood[tag];
      if (tag === 'active') m *= lerp(0.6, 1.5, t.energy);
      else if (tag === 'calm') m *= lerp(1.5, 0.6, t.energy);
      else if (tag === 'social') m *= lerp(0.5, 1.6, t.social);
      else if (tag === 'adventure') m *= lerp(0.4, 1.8, t.brave);
      else if (tag === 'creative' || tag === 'chore') m *= lerp(0.6, 1.5, t.tidy);
    }
    const need = NEED_FOR[task.id]; if (need) m *= 0.35 + 2.05 * (1 - this.need(ch, need));   // wants steer choices
    // memory: the more recently and often something was done, the less likely; things not tried lately get a bump
    const mem = this.memory.get(ch.name) || [], now = this.w.t ?? 0;
    let recent = 0; for (const e of mem) if (e.id === task.id) recent += now - e.t < 360 ? 1 : 0.35;
    if (recent) m *= Math.pow(0.22, Math.min(recent, 2.5)); else if (task.id !== 'wander' && !String(task.id).startsWith('sleep')) m *= 1.3;
    return m;
  }
  noteTask(ch, id) {
    const mem = this.memory.get(ch.name) || []; mem.push({ id, t: this.w.t ?? 0 }); if (mem.length > 7) mem.shift(); this.memory.set(ch.name, mem);
    this.s.stats[id] = (this.s.stats[id] || 0) + 1; this.dirty = true;
  }

  // ------------------------------------------------------------------ needs
  need(ch, key) { return this.needsOf(ch)[key]; }
  needsOf(ch) { return (ch.needs ||= { warm: 0.7 + this.rng() * 0.25, fun: 0.45 + this.rng() * 0.4, social: 0.4 + this.rng() * 0.4, rest: 0.8 + this.rng() * 0.15 }); }
  tickNeeds(dt, ctx) {
    for (const ch of this.w.characters) {
      const n = this.needsOf(ch), st = ch.brain?.state, id = ch.brain?.task?.id;
      const cold = 1 + (ctx.night ?? 0) * 0.8 + (ctx.precip && ctx.precip !== 'none' ? 0.6 : 0) + (ctx.cold ? 0.3 : 0);
      n.warm -= dt * 0.0045 * cold; n.fun -= dt * 0.0035; n.social -= dt * 0.0035; n.rest -= dt * (st === 'travel' ? 0.0045 : 0.0018);
      const gv = GIVES[id] || ch.brain?.task?.givesNeeds;
      if ((st === 'perform' || st === 'hidden') && id && gv) for (const k in gv) if (k in n) n[k] += gv[k] * dt;
      for (const k in n) n[k] = clamp(n[k], 0, 1);
    }
  }

  // ------------------------------------------------------------------ relationships
  _k(a, b) { return a < b ? `${a}|${b}` : `${b}|${a}`; }
  affinity(a, b) { return this.s.aff[this._k(a, b)] || 0; }
  bond(a, b, delta) { const k = this._k(a, b); this.s.aff[k] = clamp((this.s.aff[k] || 0) + delta, -1, 1); this.dirty = true; }
  /** Picks a partner from `pool`: chats favour friends, fights favour rivals and the playful - with plenty of randomness. */
  pickPartner(ch, pool, kind = 'chat') {
    if (!pool.length) return null;
    const ws = pool.map((o) => {
      const a = this.affinity(ch.name, o.name);
      const base = kind === 'fight' ? 0.7 + Math.abs(a) * 0.9 + (a < -0.25 ? 0.8 : 0) + this.traits(o.name).energy * 0.5 : 0.6 + Math.max(-0.5, a * 1.5) + this.traits(o.name).social * 0.5;
      return Math.max(0.08, base * (0.55 + this.rng() * 0.9));
    });
    let r = this.rng() * ws.reduce((x, y) => x + y, 0);
    for (let i = 0; i < pool.length; i++) { r -= ws[i]; if (r <= 0) return pool[i]; }
    return pool[pool.length - 1];
  }

  // ------------------------------------------------------------------ happenings
  /** `ctx` = { night, daylight, cold, precip, lively }; the theme supplies the events. */
  _eligible(ctx) {
    const now = this.w.t ?? 0, list = this.w.theme?.events || [];
    const ready = list.filter((e) => now - (this._evLast?.[e.id] ?? -1e9) > (e.cooldown ?? 120) && e.weight(ctx) > 0);
    // avoid repeats, but never let the repeat-memory starve a theme that only has a few events available right now
    const keep = Math.max(1, Math.min(2, Math.floor(ready.length / 2))); const recent = this.recentEvents.slice(-keep);
    let pool = ready.filter((e) => !recent.includes(e.id)); if (!pool.length) pool = ready.filter((e) => e.id !== this.recentEvents[this.recentEvents.length - 1]);
    return pool.map((e) => [e, e.weight(ctx)]);
  }
  pickEvent(ctx) {
    const pool = this._eligible(ctx); if (!pool.length) return null;
    let r = this.rng() * pool.reduce((x, p) => x + p[1], 0);
    for (const [e, wt] of pool) { r -= wt; if (r <= 0) return e; }
    return pool[0][0];
  }
  trigger(id) {
    const e = (this.w.theme?.events || []).find((x) => x.id === id); if (!e) return false;
    this._evLast ||= {}; this._evLast[id] = this.w.t ?? 0; this.recentEvents.push(id); if (this.recentEvents.length > 3) this.recentEvents.shift();
    e.start(this.w, this); return true;
  }
  update(dt, ctx) {
    if (this.dayStamp() !== this.dayKey) {
      const prevDay = this.dayKey;
      this._rollDay();
      this.save();
      this.onDayRoll?.({ prevDay, dayKey: this.dayKey, days: this.s.days, mood: this.mood });
    }
    this.tickNeeds(dt, ctx);
    this.saveT -= dt; if (this.saveT <= 0) { this.saveT = 300; this.save(); }  // save every 5 min instead of 15s to reduce flash wear
    this.nextEventIn -= dt;
    if (this.nextEventIn <= 0) {
      const e = this.pickEvent(ctx);
      if (e) this.trigger(e.id);
      this.nextEventIn = (45 + this.rng() * 140) / (MOODS[this.mood].rate || 1);   // irregular, never a metronome
    }
  }
}
