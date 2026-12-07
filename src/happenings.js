// HAPPENINGS - the part of the town that is not on a schedule.
//
// The villagers already have days (tasks, needs, moods). A happening is different: a small thing that goes WRONG, or right, or
// strange - two kids start kicking a ball about in the street, somebody slips on the ice and the town carries them off on a cart,
// a storm takes down the fence and the village spends the next ten minutes putting it back, a stranger wheels a cart of ribbons
// through the square. Nothing here is a cutscene: every happening borrows real villagers, walks them with the same brain and the
// same walk cycle as everything else, and hands them back when it is over.
//
//   WHO DECIDES WHEN      the scheduler (bottom of this file). Unwatched, the town is quiet: a mundane thing every few minutes, a
//                         little tidying, almost never a disaster. When somebody stands at the frame the dice are rolled ONCE for that
//                         visit (about one visit in two sees something start, after a random 5-40 s) and then the gaps stay irregular.
//                         It never fires on arrival every time - that would be a doorbell, not a world.
//   NEVER A HARD RESET    damage is a persisted LEDGER (director.state.town): a fallen branch, a broken fence, a drift across the
//                         street, a wrecked stall. The recovery crews (core scenario 'recover') clear it, so a storm is followed by a
//                         visible rebuild, and permanent improvements (flower boxes, a new fence, a painted door) accumulate over days
//                         until the next disaster takes a few of them back to rubble that the village rebuilds.
//
// AUTHORING A SCENARIO  (docs/happenings.md has the full contract; src/happenings/*.js are the real examples)
//
//   export default function register(R) {
//     R.scenario({
//       id: 'kickabout', cat: 'sport', maxDur: 140, cooldown: 600,
//       watch: 1.2, dormant: 0.4,                        // multipliers on the weight when somebody is / is not watching
//       weight: (c) => (c.precipI > 0.3 ? 0 : 1) * (c.night > 0.6 ? 0 : 1),
//       *run(H, c) {
//         const kids = H.actors(2, { kid: true, near: H.geo.plazaPt }); if (!kids) return;     // not enough free people: just do not start
//         const [a, b] = kids; const ball = H.prop(makeBall(), { at: H.geo.plazaPt });
//         yield H.walkAll([[a, p1], [b, p2]]);
//         ...
//       },
//     });
//   }
//
// The generator YIELDS what it is waiting for: a number (seconds), a function (waits until it returns truthy), H.walk(...) /
// H.walkAll(...) / H.drive(...) (the thing finished), or an array of those (all of them). Everything a run touches - the people it
// claimed, the props it added, the weather it set, the listeners it hung - is released automatically when it ends, whether it
// finished, threw, or ran past maxDur. The ledger is the one thing a run is allowed to leave behind.
import * as THREE from 'three';
import { rnd, pick, clamp, lerp } from './shapes.js';
import { workAtPoint } from './handwork.js';
import { buildKit } from './happenings/kit.js';
import MODULES from './happenings/index.js';

const BOOT_QUIET = 150;                       // world seconds after opening before anything unscripted happens
const MAX_RUNS = 3, MAX_MAJOR = 1;           // at most three things going on at once, and only one of them a big one
const ABORT_LOG = 40;

const isFn = (f) => typeof f === 'function';
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function makeHappenings({ world, group, updaters, geo: geo0, streetY = 0.05, params = {} }) {
  const dir = world.director;
  const town = (dir.s.town ||= {});
  town.damage ||= []; town.upgrades ||= []; town.stats ||= {}; town.seq ||= 1;
  const lastRun = {};                                              // scenario id -> world.t it last started (not saved: world.t restarts with every page load)
  const scenarios = new Map(), damageKinds = new Map(), upgradeKinds = new Map();
  const kit = buildKit({ streetY });
  const root = new THREE.Group(); root.name = 'happenings'; group.add(root);
  const errors = [], log = [];
  const trace = (m) => { log.push({ t: +world.t.toFixed(1), m }); if (log.length > 120) log.shift(); };

  // ---------------------------------------------------------------- geography the scenarios can lean on
  const geo = Object.assign({
    streetY, bounds: world.theme?.bounds,
    free: (p) => world.free(p),
    /** the nearest standable point to p (walks outward in rings); null if the whole neighbourhood is solid */
    snap(p, maxR = 4) {
      if (world.free(p)) return { x: p.x, z: p.z };
      for (let r = 0.4; r <= maxR; r += 0.4) for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2 + r, q = { x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r }; if (world.free(q)) return q; }
      return null;
    },
    /** a random standable point inside a rect {x0,x1,z0,z1} */
    inRect(r, tries = 16) { for (let i = 0; i < tries; i++) { const p = { x: rnd(r.x0, r.x1), z: rnd(r.z0, r.z1) }; if (world.free(p)) return p; } return null; },
  }, geo0);
  geo.viewZ = geo.viewZ || { near: 13, far: -52 };                // the part of the street the camera actually frames

  // ---------------------------------------------------------------- the ledger: what the town has been through
  const objs = new Map();                                          // ledger id -> the live Object3D
  const ledger = {
    get damage() { return town.damage; }, get upgrades() { return town.upgrades; },
    /** how bad is it out there: 0 clean, 1 a mess to tidy, 3+ a town that needs a day of work */
    load() { return town.damage.reduce((s, d) => s + (d.sev || 1), 0); },
    count(kind) { return town.damage.filter((d) => !kind || d.kind === kind).length; },
    /** Break something. kind must be registered (R.damageKind). Returns the ledger item. */
    add(kind, { x, z, yaw = rnd(0, Math.PI * 2), sev = 1, meta = null, quiet = false } = {}) {
      const def = damageKinds.get(kind); if (!def) throw new Error('unknown damage kind: ' + kind);
      const item = { id: town.seq++, kind, x, z, yaw, sev, born: world.t, meta };
      town.damage.push(item); dir.dirty = true; mount(item, def, !quiet); return item;
    },
    fix(item) {
      const i = town.damage.indexOf(item); if (i < 0) return false;
      town.damage.splice(i, 1); dir.dirty = true; const o = objs.get(item.id); objs.delete(item.id);
      if (o) { for (let k = 0; k < 5; k++) world.fx.puff(item.x + rnd(-0.5, 0.5), 0.3, item.z + rnd(-0.5, 0.5), { color: '#f4f8fc', size: 0.22, grow: 1.8, life: 1.1, vy: 0.5, opacity: 0.7 }); dispose(o); }
      const def = damageKinds.get(item.kind); def?.onFixed?.(item, api);
      if (item.meta?.rebuild != null) { const up = town.upgrades.find((u) => u.id === item.meta.rebuild); if (up) { up.state = 'built'; mountUpgrade(up, true); } }
      return true;
    },
    progress(item, k) { const o = objs.get(item.id); if (!o) return; const def = damageKinds.get(item.kind); if (def?.progress) def.progress(o, clamp(k, 0, 1), item); else { o.scale.setScalar(lerp(1, 0.35, clamp(k, 0, 1))); } },
    obj(item) { return objs.get(item.id) || null; },
    nearest(pt, kinds = null, maxD = 1e9) {
      let best = null, bd = maxD; for (const d of town.damage) { if (kinds && !kinds.includes(d.kind)) continue; if (d.claimed) continue; const k = dist(d, pt); if (k < bd) { bd = k; best = d; } } return best;
    },
    /** a permanent improvement: it stays, it is saved, and a disaster can knock it back to rubble that gets rebuilt */
    upgrade(kind, { x, z, yaw = 0, meta = null, anim = true } = {}) {
      const def = upgradeKinds.get(kind); if (!def) throw new Error('unknown upgrade kind: ' + kind);
      const u = { id: town.seq++, kind, x, z, yaw, meta, state: 'built', born: world.t };
      town.upgrades.push(u); dir.dirty = true; mountUpgrade(u, anim); return u;
    },
    upgradeCount(kind) { return town.upgrades.filter((u) => !kind || u.kind === kind).length; },
    /** a disaster takes an improvement back to rubble (it is rebuilt by the recovery crews, never silently restored) */
    wreck(u) {
      if (u.state === 'wrecked') return null;
      const o = objs.get('u' + u.id); if (o) { dispose(o); objs.delete('u' + u.id); }
      u.state = 'wrecked'; dir.dirty = true;
      return ledger.add('rubble', { x: u.x, z: u.z, yaw: u.yaw, sev: 1.5, meta: { rebuild: u.id, was: u.kind } });
    },
    clear() { for (const d of [...town.damage]) ledger.fix(d); },
  };
  function dispose(o) { o.parent?.remove(o); o.traverse?.((m) => { m.geometry?.dispose?.(); if (m.material && !m.material.userData?.shared) m.material.dispose?.(); }); }
  function mount(item, def, anim) {
    const o = def.build(item, kit); if (!o) return; o.position.set(item.x, geo.streetY, item.z); o.rotation.y = item.yaw; root.add(o); objs.set(item.id, o);
    if (anim) { o.userData.pop = { t: 0, dur: 0.55 }; o.scale.setScalar(0.01); }
  }
  function mountUpgrade(u, anim) {
    if (u.state !== 'built') return; const def = upgradeKinds.get(u.kind); if (!def) return;
    const o = def.build(u, kit); if (!o) return; o.position.set(u.x, geo.streetY, u.z); o.rotation.y = u.yaw; root.add(o); objs.set('u' + u.id, o);
    if (anim) { o.userData.pop = { t: 0, dur: 0.7 }; o.scale.setScalar(0.01); }
  }
  function tickPops(dt) {
    for (const o of objs.values()) { const p = o.userData.pop; if (!p) continue; p.t += dt; const k = clamp(p.t / p.dur, 0, 1), e = 1 - (1 - k) ** 3, s = e * (1 + Math.sin(k * Math.PI) * 0.08); o.scale.setScalar(Math.max(0.01, s)); if (k >= 1) { o.scale.setScalar(1); delete o.userData.pop; } }
  }

  // ---------------------------------------------------------------- registration (what happenings/*.js call)
  const R = {
    kit, geo,
    scenario(def) {
      if (!def?.id || !def.run) throw new Error('scenario needs id and run');
      scenarios.set(def.id, { cat: 'misc', maxDur: 180, cooldown: 600, watch: 1, dormant: 0, major: false, weight: () => 1, ...def });
    },
    damageKind(id, def) { damageKinds.set(id, { repair: {}, ...def }); },
    upgradeKind(id, def) { upgradeKinds.set(id, def); },
  };
  for (const m of MODULES) { try { m(R); } catch (e) { errors.push('register: ' + (e.stack || e.message)); console.error('[happenings] register failed', e); } }

  // ---------------------------------------------------------------- actors
  const owner = new Map();                                         // Character -> Run that has claimed them
  const sleeping = (b) => b.task?.sleep || b.task?.hide;
  function claimable(ch, o = {}) {
    const b = ch.brain; if (!b || owner.has(ch) || b.frozen || ch.dragged) return false;
    if (b.state === 'doorEnter') return false;
    if (b.state === 'doorExit') {
      if (b.task?.sleep) return false;
    } else if (ch.hidden) {
      if (!(o.home && b.hiddenKind === 'home' && !b.task?.sleep && world.env.night < 0.7)) return false;
    } else if (b.state === 'react' || b.state === 'hidden') return false;
    if (b.cargo || (b.task && (b.task.offstage || b.task.sleep))) return false;
    if (b.task?.errand && !b.task.hap && !o.errands) return false;
    if (o.kid === true && !ch.kid) return false; if (o.kid === false && ch.kid) return false;
    if (o.exclude?.includes(ch)) return false; if (o.only && !o.only.includes(ch.name)) return false;
    return true;
  }
  function prepare(ch) {
    const b = ch.brain;
    if (ch.hidden && b.state === 'hidden' && b.hiddenKind === 'home') b.exitHome();
    b.cancelMicro(); if (b.state === 'micro') b.state = 'idle'; if (b.task && !b.task.hap) { try { b.task.exit?.(ch, world, b); } catch { /* a task that cannot exit cleanly is being replaced anyway */ } }
    if (b.cargo) { ch.holdItem(null, 'both', { instant: true }); b.cargo.done?.(ch, world); b.cargo = null; }
    world.release(ch); b.react = null; b.partner = null; b.cmd = false; b.errand = null; b.frozen = true;
  }

  // ---------------------------------------------------------------- one running happening
  let runSeq = 0; const runs = [];
  function startRun(def, why = 'auto', opts = {}) {
    const run = { id: ++runSeq, def, why, t: 0, wait: null, gen: null, actors: new Set(), props: [], hooks: [], cleanups: [], weather: null, work: new Map(), done: false, ok: true, result: null, opts, started: world.t, lastAct: null };
    const H = makeH(run); run.H = H;
    try { run.gen = def.run(H, snapshotCtx(), opts); } catch (e) { fail(run, e); return null; }
    runs.push(run); trace(`start ${def.id} (${why})`);
    lastRun[def.id] = world.t; town.stats[def.id] = (town.stats[def.id] || 0) + 1; dir.dirty = true;
    advance(run, undefined);
    if (run.done && !run.yielded) { run.skipped = true; town.stats[def.id]--; delete lastRun[def.id]; history.pop(); }     // found nobody free / nothing to do: it never really happened
    return run;
  }
  function fail(run, e) { errors.push(`${run.def.id}: ${e?.stack || e}`); if (errors.length > 30) errors.shift(); console.error('[happenings]', run.def.id, e); run.ok = false; endRun(run, 'error'); }
  function advance(run, val) {
    let v = val, guard = 0;
    while (!run.done && guard++ < 50) {
      let r; try { r = run.gen.next(v); } catch (e) { fail(run, e); return; }
      if (r.done) { run.result = r.value; endRun(run, 'done'); return; }
      const w = toWait(r.value); if (!w) { v = undefined; continue; }
      if (w.tick(0)) { v = w.value; continue; }            // already satisfied (a zero wait, an arrived walk)
      run.wait = w; run.yielded = (run.yielded || 0) + 1; return;
    }
    if (guard >= 50) fail(run, new Error('scenario yielded 50 times without waiting'));
  }
  function toWait(y) {
    if (y == null || y === true) return null;
    if (typeof y === 'number') { let left = y; return { tick: (dt) => ((left -= dt) <= 0) }; }
    if (isFn(y)) { return { tick: () => !!y() }; }
    if (Array.isArray(y)) { const ws = y.map(toWait).filter(Boolean); return { get value() { return ws.map((w) => w.value); }, tick: (dt) => { let all = true; for (const w of ws) if (!w.done && !(w.done = w.tick(dt))) all = false; return all; } }; }
    if (isFn(y.tick)) return y;
    return null;
  }
  function endRun(run, reason) {
    if (run.done) return; run.done = true; run.reason = reason;
    try { run.gen.return?.(); } catch { /* generator already finished */ }
    for (const f of run.cleanups.splice(0).reverse()) { try { f(); } catch (e) { errors.push(`${run.def.id} cleanup: ${e.message}`); } }
    for (const ch of run.actors) releaseActor(run, ch);
    for (const o of run.props) if (!o.userData.keep) dispose(o);
    run.props.length = 0; run.hooks.length = 0;
    if (run.weather) world.setWeather(run.weather);
    const i = runs.indexOf(run); if (i >= 0) runs.splice(i, 1);
    run.endedAt = world.t; trace(`end ${run.def.id} (${reason}) after ${(world.t - run.started).toFixed(0)}s`);
    history.push({ id: run.def.id, cat: run.def.cat, t: run.started, dur: +(world.t - run.started).toFixed(1), reason, ok: run.ok }); if (history.length > 60) history.shift();
    sched.lastEnd = world.t; sched.lastCat = run.def.cat;
    if (!run.def.quiet) sched.recentCats.push(run.def.cat); if (sched.recentCats.length > 4) sched.recentCats.shift();
  }
  function releaseActor(run, ch) {
    const b = ch.brain; owner.delete(ch); run.actors.delete(ch); run.work.delete(ch);
    ch.reachClear?.(); ch.lookAtYaw(null); ch.moving = false;
    ch.__hapRide = null;
    if (ch.__hapHeld) ch.__hapHeld = null;
    b.frozen = false; b.scripted = null;
    ch.root.rotation.z = 0;
    ch.holdItem(null, 'A', { instant: true });
    if (ch.hidden && b.hiddenKind === 'home') {
      // If a scenario ended early while the actor was indoors, walk them back out cleanly through the door
      b.exitHome();
      return;
    }
    if (b.state === 'doorEnter' || b.state === 'doorExit') return;
    if (b.task?.hap) { b.task.exit?.(ch, world, b); b.endTask('complete'); }
    else if (b.state === 'idle' || b.state === 'perform') { ch.pose = 'idle'; b.state = 'idle'; b.task = null; }
    ch.pose = 'idle';
    const gy = world.groundY(ch.x, ch.z);
    if (!Number.isFinite(ch.root.position.y) || Math.abs(ch.root.position.y - gy) > 2.5) ch.root.position.y = gy;
    b.timer = rnd(1.2, 4); b.microT = rnd(2, 6);
    if (!world.free({ x: ch.x, z: ch.z })) {
      const q = geo.snap({ x: ch.x, z: ch.z }, 3);
      if (q) {
        if (Math.hypot(q.x - ch.x, q.z - ch.z) <= 0.35) ch.root.position.set(q.x, ch.root.position.y, q.z);
        else b.begin(world.theme.arriveTask, [{ x: q.x, z: q.z, escape: true, tol: 0.25 }]);
      }
    }
  }

  /** A route for a PROP (cart, bike, sleigh): densified, and any sample that lands inside a house, the bonfire, a bench or a stall is pushed out to the nearest standable point, so it goes round instead of through. Samples outside the village are left alone (that is how things enter and leave). */
  function detour(pts) {
    const b = geo.bounds, out = [], inB = (q) => !b || (q.x > b.minX + 1 && q.x < b.maxX - 1 && q.z > b.minZ + 1 && q.z < b.maxZ - 1);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], n = pts[i + 1]; out.push({ x: a.x, z: a.z });
      if (!n) break; const d = dist(a, n), k = Math.floor(d / 0.9);
      for (let j = 1; j <= k; j++) out.push({ x: a.x + ((n.x - a.x) * j) / (k + 1), z: a.z + ((n.z - a.z) * j) / (k + 1) });
    }
    return out.map((q, i) => (i === 0 || !inB(q) || world.free(q)) ? q : (geo.snap(q, 4) || q));
  }

  /** Yaw from a character toward a point, a Vector3, a character or an Object3D (anything with x/z or .position). null when it cannot be worked out - NaN must never reach a rotation (it spreads to everyone who steps aside for that walker). */
  function yawTo(ch, to) {
    if (typeof to === 'number') return Number.isFinite(to) ? to : null;
    const q = to && (Number.isFinite(to.x) && Number.isFinite(to.z) ? to : to.position || to.root?.position); if (!q) return null;
    const y = Math.atan2(q.x - ch.x, q.z - ch.z); return Number.isFinite(y) ? y : null;
  }

  // ---------------------------------------------------------------- the helper object a scenario gets
  function makeH(run) {
    const H = {
      run, geo, kit, ledger, rnd, pick, clamp, lerp, THREE, dist, world, root,
      get t() { return run.t; }, get ctx() { return snapshotCtx(); },
      log: (m) => trace(`${run.def.id}: ${m}`),
      chance: (p) => Math.random() < p,
      /** claim n free villagers. Returns an array (already claimed, brains held) or null if there are not enough. */
      actors(n, o = {}) {
        let pool = world.characters.filter((c) => claimable(c, o));
        if (o.near) { const k = o.near; pool = pool.map((c) => [c, dist(c.root.position, k) + Math.random() * (o.fuzz ?? 6)]).sort((a, b) => a[1] - b[1]).map((p) => p[0]); if (o.within) { const near = pool.filter((c) => dist(c.root.position, k) <= o.within); if (near.length >= (o.min ?? n)) pool = near; } }      // within is a preference: with too few people close by, the nearest ones are used
        else pool.sort(() => Math.random() - 0.5);
        if (o.prefer) pool.sort((a, b) => (o.prefer(b) ? 1 : 0) - (o.prefer(a) ? 1 : 0));
        if (pool.length < (o.min ?? n)) return null;
        const got = pool.slice(0, n); for (const c of got) H.claim(c); return got;
      },
      claim(ch) {
        if (!ch?.brain) { errors.push(`${run.def.id}: claim of a non-character`); return false; }
        if (owner.has(ch)) return owner.get(ch) === run;
        prepare(ch); owner.set(ch, run); run.actors.add(ch); ch.brain.scripted = run.def.id; return true;
      },
      release(ch) { if (run.actors.has(ch)) releaseActor(run, ch); },
      free: () => world.characters.filter((c) => claimable(c)).length,
      /** Walk somebody there with the real brain (routes round houses, same walk cycle). Resolves true on arrival, false if they could not get there. */
      walk(ch, pt, o = {}) {
        if (!ch?.brain) { errors.push(`${run.def.id}: walk of a non-character`); return { value: false, tick: () => true }; }
        if (!run.actors.has(ch)) H.claim(ch);
        if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.z)) { errors.push(`${run.def.id}: walk to a non-finite point`); return { value: false, tick: () => true }; }
        const b = ch.brain; let target = geo.snap(pt, o.snapR ?? 3) || pt; let tries = 0, ok = null, T = null;
        const begin = () => {
          tries++;
          if (ch.hidden && b.hiddenKind === 'home') { b.exitHome(); return 'waitDoor'; }
          if (b.state === 'doorExit' || b.state === 'doorEnter') return 'waitDoor';
          b.cancelMicro();
          T = { id: 'hap:' + run.def.id, hap: true, dur: [1e6, 1e6], errand: true, noAbort: true, stormProof: true, micro: false, outdoor: false, pose: o.pose || 'idle', travelPose: o.travelPose || (ch.item ? 'carry' : 'idle'), speed: o.run ? 1.9 : (o.speed || 1) };
          const wp = { x: target.x, z: target.z, tol: o.tol ?? 0.3 }; if (o.yaw != null) wp.yaw = o.yaw;
          const keep = ch.item, keepHand = ch.__hapHeld?.hand; world.release(ch);
          const started = b.begin(T, [wp]); if (keep && ch.item !== keep) ch.holdItem(keep, keepHand || 'A', { instant: true });
          if (!started) { ok = false; return false; }
          b.frozen = true; b.scripted = run.def.id; if (o.run) ch.speed = ch.pace() * 1.9; return true;
        };
        const w = { value: null, t: 0, tick(dt) {
          if (ok !== null) return true; w.t += dt;
          if (!T) {
            const st = begin();
            if (st === 'waitDoor') { T = null; if (w.t > (o.timeout ?? 60)) { ok = false; w.value = false; return true; } return false; }
            if (!st) { w.value = false; return true; }
            return false;
          }
          if (b.task === T && b.state === 'perform') { ok = true; w.value = true; return true; }
          if (b.task !== T) {                                      // knocked off (a gust, a snowball, a stuck step): get up and try again
            if (b.state === 'idle' || b.state === 'perform') { if (tries >= (o.retries ?? 4)) { ok = false; w.value = false; return true; } begin(); }
            return false;
          }
          if (w.t > (o.timeout ?? 60)) { ok = false; w.value = false; return true; }
          return false;
        } };
        w.tick(0); return w;
      },
      walkAll(pairs, o) { return pairs.map(([c, p]) => H.walk(c, p, o)); },
      /** Physical doorway enter/exit for happenings (wraps world.door while keeping actor ownership). */
      door(ch, houseOrDoor) {
        if (!ch?.brain) return { enter: () => ({ value: false, tick: () => true }), exit: () => ({ value: false, tick: () => true }) };
        if (!run.actors.has(ch)) H.claim(ch);
        const dApi = world.door(ch, houseOrDoor);
        return {
          ...dApi,
          enter(opts = {}) {
            const b = ch.brain; b.frozen = true; b.scripted = run.def.id;
            const waiter = dApi.enter({ ...opts, onDone: () => { b.frozen = true; b.scripted = run.def.id; opts.onDone?.(); } });
            return waiter;
          },
          exit(opts = {}) {
            const b = ch.brain; b.frozen = true; b.scripted = run.def.id;
            const waiter = dApi.exit({ ...opts, onDone: () => { b.frozen = true; b.scripted = run.def.id; opts.onDone?.(); } });
            return waiter;
          },
        };
      },
      /** Smoothly interpolate a character's position/elevation/tilt over `dur` seconds, scaling duration by distance so peak speed never teleports. */
      ease(ch, to, dur = 0.45, o = {}) {
        if (!ch?.root) return { value: true, tick: () => true };
        let t = 0, from = null, fromRotZ = 0, effDur = dur;
        const arc = o.arc || 0, keepRide = o.keepRide ?? false, targetRotZ = o.rotZ;
        const maxSpdXZ = o.maxSpeed ?? 2.4; // smoothstep peak = 1.5 * maxSpdXZ <= 3.6 m/s (<= 0.18 m/tick at 20 Hz)
        const maxSpdY = o.maxSpeedY ?? 1.8; // smoothstep peak <= 2.7 m/s (<= 0.135 m/tick at 20 Hz)
        return {
          value: true,
          tick(dt) {
            if (!from) {
              from = ch.root.position.clone();
              fromRotZ = ch.root.rotation.z;
              ch.__hapRide = true;
              const tx0 = to.x ?? from.x, ty0 = to.y ?? from.y, tz0 = to.z ?? from.z;
              const dxz = Math.hypot(tx0 - from.x, tz0 - from.z), dy = Math.abs(ty0 - from.y);
              effDur = Math.max(dur, dxz / maxSpdXZ, dy / maxSpdY, arc ? (Math.PI * Math.abs(arc)) / 3.2 : 0);
            }
            t += dt;
            const u = effDur > 1e-4 ? clamp(t / effDur, 0, 1) : 1;
            const e = u * u * (3 - 2 * u);
            const tx = to.x ?? from.x, ty = to.y ?? from.y, tz = to.z ?? from.z;
            ch.root.position.set(
              lerp(from.x, tx, e),
              lerp(from.y, ty, e) + Math.sin(u * Math.PI) * arc,
              lerp(from.z, tz, e),
            );
            if (targetRotZ != null) ch.root.rotation.z = lerp(fromRotZ, targetRotZ, e);
            if (o.yaw != null) ch.root.rotation.y = o.yaw;
            o.onStep?.(u, e);
            if (u >= 1) {
              if (!keepRide) ch.__hapRide = null;
              return true;
            }
            return false;
          },
        };
      },
      /** stand still where you are and hold a pose (an authored clip name from the pose table in kaykitrig.js) */
      pose(ch, name) { ch.pose = name; },
      face(ch, to) { const yaw = yawTo(ch, to); if (yaw == null) return; ch.brain.faceTo = yaw; ch.brain.turnToward?.(yaw, 99); ch.root.rotation.y = yaw; },
      look(ch, to) { ch.lookAtYaw(to == null ? null : yawTo(ch, to)); },
      item(ch, mesh, hand = 'A', opts = {}) { if (mesh) { mesh.userData._hapProp = true; run.props.push(mesh); } ch.holdItem(mesh, hand, opts); ch.__hapHeld = mesh ? { hand } : null; return mesh; },
      react(ch, type, opts) { ch.brain.reactTo(type, opts); },
      /** everybody nearby glances over (and may wave a hand): the town noticing, not a command */
      notice(pt, o = {}) { world.notice(pt, { radius: o.radius ?? 12, prob: o.prob ?? 0.6, emote: o.emote ?? null }); },
      /** pressing/hammering at a point from where they stand, every frame, until stopWork. at = {x, y, z} */
      work(ch, at, o = {}) { run.work.set(ch, { at, o }); },
      stopWork(ch) { run.work.delete(ch); ch.reachClear?.(); },
      wait(sec) { return sec; },
      until(fn, timeout = 60) { let t = 0; return { tick: (dt) => { t += dt; return !!fn() || t > timeout; } }; },
      /** run fn(dt, t) every frame until the run ends (or fn returns true); yieldable so `yield H.each(fn)` waits until fn returns true */
      each(fn) { const h = { fn, t: 0, done: false, tick() { return h.done; } }; run.hooks.push(h); return h; },
      onEnd(fn) { run.cleanups.push(fn); },
      /** add an Object3D to the world for the length of the run (unless keep). at = {x, z, y?}; returns the object */
      prop(obj, { at = null, yaw = null, keep = false, y = null } = {}) {
        if (at) obj.position.set(at.x, y ?? at.y ?? geo.streetY, at.z); if (yaw != null) obj.rotation.y = yaw;
        root.add(obj); run.props.push(obj); if (keep) obj.userData.keep = true; return obj;
      },
      drop(obj) { const i = run.props.indexOf(obj); if (i >= 0) run.props.splice(i, 1); dispose(obj); },
      /** move a prop along a polyline at a speed; the prop faces the way it travels (yawOff to correct a model). Resolves at the end. */
      drive(obj, pts0, o = {}) {
        const pts = o.raw ? pts0 : detour(pts0);
        let i = 0; const sp = o.speed ?? 2.4; if (o.from !== false && pts.length) { obj.position.x = pts[0].x; obj.position.z = pts[0].z; i = 1; }      // the first point is where it starts (pass from:false to start from where it stands)
        const w = { value: null, tick(dt) {
          if (i >= pts.length) return true;
          const tgt = pts[i], dx = tgt.x - obj.position.x, dz = tgt.z - obj.position.z, d = Math.hypot(dx, dz), st = sp * dt;
          if (d <= st + 0.02) { obj.position.x = tgt.x; obj.position.z = tgt.z; i++; } else { obj.position.x += (dx / d) * st; obj.position.z += (dz / d) * st; const want = Math.atan2(dx, dz) + (o.yawOff || 0); let da = want - obj.rotation.y; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI; obj.rotation.y += da * Math.min(1, dt * (o.turn ?? 6)); }
          o.onStep?.(dt, obj, d); return i >= pts.length;
        } }; return w;
      },
      puff(x, y, z, o = {}) { world.fx.puff(x, y, z, o); },
      /** dust / snow kicked up at ground level */
      kick(x, z, n = 4, color = '#f4f8fc') { for (let k = 0; k < n; k++) world.fx.puff(x + rnd(-0.2, 0.2), 0.12, z + rnd(-0.2, 0.2), { color, size: 0.14, grow: 1.4, life: 0.8, vy: rnd(0.3, 0.9), vx: rnd(-0.5, 0.5), vz: rnd(-0.5, 0.5), opacity: 0.6 }); },
      /** change the weather for the length of the run; the previous setting returns at the end */
      weather(set) { if (!run.weather) { const w = world.weatherTarget; run.weather = { precip: w.precip, intensity: w.intensity, thunder: w.thunder, fog: w.fog, clouds: w.clouds, wind: w.wind }; } world.setWeather(set); },
      /** a random standable point on the framed part of the street */
      streetPt(o = {}) { const s = geo.street; return geo.inRect({ x0: s.x0 + 0.3, x1: s.x1 - 0.3, z0: o.z0 ?? Math.max(s.z0, geo.viewZ.far), z1: o.z1 ?? Math.min(s.z1, geo.viewZ.near) }) || { x: 0, z: -6 }; },
      houseDoor(i) { return geo.houses[i]; },
      nearestHouse(pt, o = {}) {
        const b = geo.bounds;
        let best = null, bd = 1e9;
        for (const h of geo.houses) {
          if (o.visible !== false && (h.door.z < geo.viewZ.far || h.door.z > geo.viewZ.near + 4)) continue;
          if (b && (h.door.x <= b.minX + 0.6 || h.door.x >= b.maxX - 0.6 || h.door.z <= b.minZ + 0.6 || h.door.z >= b.maxZ - 0.6)) continue;
          const d = dist(h.door, pt); if (d < bd) { bd = d; best = h; }
        }
        return best;
      },
      randomHouse(o = {}) {
        const b = geo.bounds;
        const L = geo.houses.filter((h) => h.door.z > geo.viewZ.far && h.door.z < geo.viewZ.near + 4
          && (!b || (h.door.x > b.minX + 0.6 && h.door.x < b.maxX - 0.6 && h.door.z > b.minZ + 0.6 && h.door.z < b.maxZ - 0.6))
          && (!o.within || dist(h.door, o.within.pt) < o.within.r));
        return L.length ? pick(L) : null;
      },
      /** The ledger item nearest to pt of these kinds, claimed so another crew does not walk to it too. */
      damageNear(pt, kinds, maxD) { return ledger.nearest(pt, kinds, maxD); },
    };
    return H;
  }

  // ---------------------------------------------------------------- the scheduler: when does something happen
  const history = [];
  const params0 = { mode: params.mode || 'auto' };                // 'auto' | 'off' (tests drive it by hand) | 'watch' (demo: always as if watched)
  const sched = { mode: params0.mode, nextAt: BOOT_QUIET + rnd(60, 240), watchT: 0, awayT: 999, present: false, visitRolled: false, lastEnd: 0, lastCat: null, recentCats: [], lastWatched: 0, restless: 0, lastAny: 0 };
  function snapshotCtx() {
    const e = world.env, watched = sched.mode === 'watch' || (e.viewer.present && world.t > 20), d = dir.nowFn();
    return {
      t: world.t, night: e.night, precip: e.precipKind, precipI: e.precipI, wind: e.wind, thunder: e.thunder, fog: e.fog, hour: d.getHours() + d.getMinutes() / 60, day: dir.s.days || 0, month: d.getMonth(),
      mood: dir.mood, watched, watchT: sched.watchT, audience: e.viewer.audience, people: e.viewer.people,
      damage: ledger.load(), damageCount: town.damage.length, upgrades: town.upgrades.length, free: world.characters.filter((c) => claimable(c)).length,
      active: runs.map((r) => r.def.id), activeCats: runs.map((r) => r.def.cat), lastCat: sched.lastCat, sinceEnd: world.t - sched.lastEnd,
      sinceDisaster: world.t - Math.max(0, ...Object.entries(lastRun).filter(([id]) => scenarios.get(id)?.cat === 'disaster').map(([, t]) => t)),
      snowy: e.precipKind === 'snow' && e.precipI > 0.25, rainy: e.precipKind === 'rain' && e.precipI > 0.25, stormy: e.thunder || e.wind > 0.55 || (e.precipI > 0.6),
    };
  }
  function eligible(c, forWatched) {
    const out = [];
    for (const def of scenarios.values()) {
      if (runs.some((r) => r.def.id === def.id)) continue;
      if (world.t - (lastRun[def.id] ?? -1e9) < (def.cooldown ?? 600)) continue;
      if (def.major && runs.some((r) => r.def.major)) continue;
      if (def.cat === 'disaster' && (c.damage > 3 || c.sinceDisaster < (forWatched ? 420 : 1500))) continue;       // let the town recover before the next one
      let w = 0; try { w = def.weight(c) || 0; } catch (e) { errors.push(`weight ${def.id}: ${e.message}`); }
      w *= forWatched ? def.watch : def.dormant; if (w <= 0) continue;
      if (c.recentCats?.includes?.(def.cat)) w *= 0.45;
      if (def.cat === sched.lastCat) w *= 0.5;
      out.push([def, w]);
    }
    return out;
  }
  function chooseAndStart(c, why) {
    const rec = { ...c, recentCats: sched.recentCats };
    let pool = eligible(rec, c.watched); if (!pool.length) return null;
    for (let tries = 0; tries < 4 && pool.length; tries++) {
      let r = Math.random() * pool.reduce((s, p) => s + p[1], 0), sel = pool[0][0]; for (const [d, w] of pool) { r -= w; if (r <= 0) { sel = d; break; } }
      const run = startRun(sel, why); if (run && !run.skipped) return run;      // a scenario that finds nobody free ends at once: try something else
      pool = pool.filter((p) => p[0] !== sel);
    }
    return null;
  }
  function schedule(dt) {
    const e = world.env, v = e.viewer, present = sched.mode === 'watch' || v.present, now = world.t;
    if (present) { sched.watchT += dt; sched.awayT = 0; sched.lastWatched = now; } else { sched.awayT += dt; if (sched.awayT > 25) { sched.watchT = 0; sched.visitRolled = false; } }
    // somebody walks up (after at least 25 s of nobody): roll the visit. Roughly one in two sees something start, 5-40 s in; the rest just get a living town.
    if (present && !sched.present && !sched.visitRolled && now > BOOT_QUIET * 0.4) {
      sched.visitRolled = true; const p = v.audience === 'kid' ? 0.72 : 0.55;
      if (Math.random() < p) sched.nextAt = Math.min(sched.nextAt, now + 5 + Math.pow(Math.random(), 1.6) * 38); else sched.nextAt = Math.max(sched.nextAt, now + rnd(45, 110));
    }
    sched.present = present;
    if (sched.mode === 'off' || now < BOOT_QUIET && sched.mode !== 'watch') return;
    if (now < sched.nextAt || runs.length >= MAX_RUNS) return;
    const c = snapshotCtx(); c.watched = present;
    const run = chooseAndStart(c, present ? 'watched' : 'dormant');
    // the next gap: irregular and heavy-tailed. Watched: a nudge every minute or two, shorter the longer nothing has happened. Unwatched: minutes.
    const base = present ? rnd(32, 110) : rnd(200, 620);
    const restless = present ? clamp(1 - (now - sched.lastAny) / 400, 0.45, 1) : 1;
    sched.nextAt = now + base * restless * (Math.random() < 0.12 ? 2.4 : 1) * (run ? 1 : 0.4);
    if (run) sched.lastAny = now;
  }

  // ---------------------------------------------------------------- the recovery crews: damage becomes work (core scenarios)
  R.scenario({
    id: 'recover', cat: 'recover', quiet: true, maxDur: 170, cooldown: 14, watch: 1, dormant: 1, major: false,
    weight: (c) => (c.damageCount ? 1.4 + Math.min(c.damage, 8) * 0.9 : 0),
    *run(H) {
      const pool = town.damage.filter((d) => !d.claimed); if (!pool.length) return;
      const item = pick(pool.sort((a, b) => (b.sev || 1) - (a.sev || 1)).slice(0, 4)), def = damageKinds.get(item.kind), spec = def.repair || {};
      const crew = H.actors(clamp(spec.crew ?? (item.sev >= 2 ? 3 : 2), 1, 4), { near: item, fuzz: 10, min: 1, kid: false }) || H.actors(1, { near: item, fuzz: 10 });
      if (!crew) return; item.claimed = true; H.onEnd(() => { item.claimed = false; });
      const tool = spec.tool && kit.tool?.[spec.tool];
      const spots = (spec.stand?.(item, geo) || crew.map((_, i) => ({ x: item.x + Math.cos(i * 2.2 + item.yaw) * 1.25, z: item.z + Math.sin(i * 2.2 + item.yaw) * 1.25 })));
      crew.forEach((c, i) => { if (tool) H.item(c, tool(), 'A'); });
      const walks = crew.map((c, i) => H.walk(c, spots[i] || spots[0], { travelPose: tool ? 'carry' : 'idle' }));
      yield walks;
      const dur = rnd(...(spec.dur || [12, 24])); let e = 0;
      crew.forEach((c, i) => { H.face(c, item); H.pose(c, spec.pose || 'crouch'); H.work(c, { x: item.x, y: spec.y ?? 0.35, z: item.z }, { rate: spec.rate ?? 4.5, amp: 0.06, lean: 0.3 }); });
      yield (() => { e += 0.05; if (spec.sound) spec.sound(item, e); ledger.progress(item, e / dur); return e >= dur; });
      for (const c of crew) H.stopWork(c);
      ledger.fix(item); town.stats.repaired = (town.stats.repaired || 0) + 1;
      crew.forEach((c, i) => { H.pose(c, 'cheer'); }); yield 1.6;
    },
  });

  // ---------------------------------------------------------------- the per-frame update
  function update(dt) {
    tickPops(dt);
    for (let i = runs.length - 1; i >= 0; i--) {
      const run = runs[i]; if (run.done) continue; run.t += dt;
      if (run.t > (run.def.maxDur || 180)) { trace(`${run.def.id}: maxDur`); endRun(run, 'timeout'); continue; }
      for (const [ch, w] of run.work) { if (ch.hidden) continue; workAtPoint(ch, w.at, w.o); }
      for (const h of run.hooks.slice()) { h.t += dt; let stop = false; try { stop = h.fn(dt, h.t) === true; } catch (e) { fail(run, e); break; } if (stop) { h.done = true; const hi = run.hooks.indexOf(h); if (hi >= 0) run.hooks.splice(hi, 1); } }
      if (run.done) continue;
      if (run.wait && run.wait.tick(dt)) { const v = run.wait.value; run.wait = null; advance(run, v); }
    }
    schedule(dt);
  }
  updaters.push((dt) => update(dt));

  // ---------------------------------------------------------------- boot: put back what the town has been through
  for (const d of town.damage) { d.claimed = false; const def = damageKinds.get(d.kind); if (def) mount(d, def, false); }
  for (const u of town.upgrades) if (u.state === 'built') mountUpgrade(u, false);
  town.damage = town.damage.filter((d) => damageKinds.has(d.kind));

  // ---------------------------------------------------------------- the test / debug surface (no way for a visitor to reach it)
  const api = {
    ledger, kit, geo, scenarios, damageKinds, upgradeKinds, runs, errors, history, log, sched, town, startRun,
    list: () => [...scenarios.values()].map((d) => ({ id: d.id, cat: d.cat, major: !!d.major, maxDur: d.maxDur })),
    ids: () => [...scenarios.keys()],
    /** start a scenario by hand (tests, demos). Resolves nothing: step the world and read active()/history. */
    force(id, opts = {}) { const def = scenarios.get(id); if (!def) throw new Error('no scenario ' + id); const run = startRun(def, 'forced', opts); return run ? { id: run.id, done: run.done, ok: run.ok } : null; },
    active: () => runs.map((r) => ({ id: r.def.id, t: +r.t.toFixed(1), actors: [...r.actors].map((c) => c.name), props: r.props.length, waiting: !!r.wait })),
    stop(id) { for (const r of runs.slice()) if (!id || r.def.id === id) endRun(r, 'stopped'); },
    setMode(m) { sched.mode = m; },
    ctx: snapshotCtx, stats: () => ({ ...town.stats, damage: ledger.load(), damageItems: town.damage.length, upgrades: town.upgrades.length, errors: errors.length }),
    update,
  };
  return api;
}
