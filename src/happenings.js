// HAPPENINGS - the part of the town that is not on a schedule.
//
// Every happening borrows real villagers, walks them with the same brain and walk cycle as everyday life,
// and obeys Physical Conservation of Objects: manufactured props never pop into or out of existence mid-street.
// Villagers fetch and return gear via real depth-occluded house doors (H.fetchFromDoor), real market stands/sheds
// (H.fetchFromStand), or beyond-frame off-screen entries/exits (H.offscreenPt). Only natural weather/wildlife
// elements (fallen branches, drifts, puddles, scooped snowballs, wild creatures) are natural.
import * as THREE from 'three';
import { rnd, pick, clamp, lerp } from './shapes.js';
import { workAtPoint, paintStrokeAt, dipBrushAt, hammerAt, sawAt, twoHandShaftAt } from './handwork.js';
import { buildKit } from './happenings/kit.js';
import { makeGuestPool } from './guests.js';
import MODULES from './happenings/index.js';

const BOOT_QUIET = 150;
const MAX_RUNS = 3, MAX_MAJOR = 1;

const isFn = (f) => typeof f === 'function';
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function makeHappenings({ world, group, updaters, geo: geo0, streetY = 0.05, params = {} }) {
  const dir = world.director;
  const town = (dir.s.town ||= {});
  town.damage ||= []; town.upgrades ||= []; town.stats ||= {}; town.seq ||= 1;
  const lastRun = {};
  const scenarios = new Map(), damageKinds = new Map(), upgradeKinds = new Map();
  const kit = buildKit({ streetY });
  const guestPool = makeGuestPool(world);   // visiting strangers: real rigs, hidden off-screen until a scenario takes one (src/guests.js)
  const root = new THREE.Group(); root.name = 'happenings'; group.add(root);
  const errors = [], log = [];
  // Only engine-observed handoffs/returns may discharge an object's lifecycle. Public tags are
  // author assertions, not proof: returned:true must never suppress the removal-location check.
  const physicallyReturned = new WeakSet(), physicallyTransferred = new WeakSet(), standOrigins = new WeakMap();
  const observedOrigins = new WeakMap(), payloads = new WeakMap();
  const PAYLOADS = { toolbox: ['hammer', 'saw'], paint_can: ['paintbrush'], wood_bucket: ['paintbrush'] };
  function record(run, obj, event, actor = null) {
    let entry = run.conservation.objects.get(obj.uuid);
    if (!entry) {
      entry = { uuid: obj.uuid, name: obj.userData.propName || obj.name || 'prop', origin: observedOrigins.get(obj)?.kind || null, events: [] };
      run.conservation.objects.set(obj.uuid, entry);
    }
    const p = obj.getWorldPosition(new THREE.Vector3());
    entry.events.push({ event, t: +world.t.toFixed(2), actor: actor?.name || null, at: [p.x, p.y, p.z].map((n) => +n.toFixed(3)) });
  }
  function stockContainer(obj, origin) {
    if (payloads.has(obj)) return;
    const tools = (PAYLOADS[obj.userData.propName] || []).map((key) => kit.tool[key]());
    if (!tools.length) return;
    for (const tool of tools) {
      tool.visible = false; obj.add(tool);
      observedOrigins.set(tool, origin); tool.userData._origin = origin;
    }
    payloads.set(obj, tools);
  }
  const naturalScenarios = new Set(['snowballFight', 'ducksAtThePond', 'catOnTheRoof', 'owlWatcher', 'strangeLights', 'wheelbarrowSnow']);
  // Contests may only introduce the three packed layers, never a manufactured item or its container.
  function naturalAllowed(id, obj) {
    if (obj.userData.propName) return false;
    if (id !== 'snowmanContest') return naturalScenarios.has(id);
    let manufactured = false;
    obj.traverse(child => { if (child.userData.propName) manufactured = true; });
    return !manufactured && obj.name === 'packedSnow' && obj.children.length === 3 && obj.children.every(c => c.userData.radius > 0 && c.userData.radius <= .55);
  }
  const trace = (m) => { log.push({ t: +world.t.toFixed(1), m }); if (log.length > 120) log.shift(); };

  // ---------------------------------------------------------------- geography
  const geo = Object.assign({
    streetY, bounds: world.theme?.bounds,
    free: (p) => world.free(p),
    snap(p, maxR = 4) {
      if (world.free(p)) return { x: p.x, z: p.z };
      for (let r = 0.4; r <= maxR; r += 0.4) for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2 + r, q = { x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r }; if (world.free(q)) return q; }
      return null;
    },
    inRect(r, tries = 16) { for (let i = 0; i < tries; i++) { const p = { x: rnd(r.x0, r.x1), z: rnd(r.z0, r.z1) }; if (world.free(p)) return p; } return null; },
  }, geo0);
  geo.viewZ = geo.viewZ || { near: 13, far: -52 };

  // Supply points (market stalls + shed + plaza fallback) resolved lazily after world.theme is mounted
  let supplyPoints = null;
  const getSupplyPoints = () => {
    if (supplyPoints) return supplyPoints;
    supplyPoints = [];
    if (Array.isArray(geo.stalls)) {
      for (const s of geo.stalls) {
        const q = geo.snap({ x: s.x, z: s.z }, 2.5);
        if (q) supplyPoints.push({ x: q.x, z: q.z, kind: 'stall', yaw: s.yaw ?? 0 });
      }
    }
    if (geo.shed) {
      const q = geo.snap({ x: geo.shed.x, z: geo.shed.z + 2.4 }, 3.5);
      if (q) supplyPoints.push({ x: q.x, z: q.z, kind: 'shed', yaw: 0 });
    }
    if (!supplyPoints.length && geo.plazaPt) {
      const q = geo.snap({ x: geo.plazaPt.x - 2.0, z: geo.plazaPt.z + 1.0 }, 3);
      if (q) supplyPoints.push({ x: q.x, z: q.z, kind: 'stall', yaw: 0 });
    }
    return supplyPoints;
  };

  const isOffscreenPt = (p) => !!p && (p.z >= 19 || p.z <= -76 || Math.abs(p.x) >= 24);
  const nearDoorPt = (p, maxD = 3.0) => !!p && (geo.houses || []).some((h) => h?.door && dist(p, h.door) <= maxD);
  const nearStandPt = (p, maxD = 3.8) => !!p && (
    getSupplyPoints().some((s) => dist(p, s) <= maxD)
    || (geo.pond && dist(p, geo.pond) <= (geo.pond.rx || 3.2) + 2.8)
    || (geo.shed && dist(p, geo.shed) <= 4.5)
  );

  // ---------------------------------------------------------------- ledger
  const objs = new Map();
  const ledger = {
    get damage() { return town.damage; }, get upgrades() { return town.upgrades; },
    load() { return town.damage.reduce((s, d) => s + (d.sev || 1), 0); },
    count(kind) { return town.damage.filter((d) => !kind || d.kind === kind).length; },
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
    upgrade(kind, { x, z, yaw = 0, meta = null, anim = true } = {}) {
      const def = upgradeKinds.get(kind); if (!def) throw new Error('unknown upgrade kind: ' + kind);
      const u = { id: town.seq++, kind, x, z, yaw, meta, state: 'built', born: world.t };
      town.upgrades.push(u); dir.dirty = true; mountUpgrade(u, anim); return u;
    },
    upgradeCount(kind) { return town.upgrades.filter((u) => !kind || u.kind === kind).length; },
    wreck(u) {
      if (u.state === 'wrecked') return null;
      const o = objs.get('u' + u.id); if (o) { dispose(o); objs.delete('u' + u.id); }
      u.state = 'wrecked'; dir.dirty = true;
      return ledger.add('rubble', { x: u.x, z: u.z, yaw: u.yaw, sev: 1.5, meta: { rebuild: u.id, was: u.kind } });
    },
    clear() { for (const d of [...town.damage]) ledger.fix(d); },
  };
  /** Never dispose shared GLB BufferGeometries or shared materials! */
  function dispose(o) {
    o.parent?.remove(o);
    o.traverse?.((m) => {
      if (m.geometry && !m.geometry.userData?.shared) m.geometry.dispose?.();
      if (m.material) {
        const ms = Array.isArray(m.material) ? m.material : [m.material];
        for (const mm of ms) if (mm && !mm.userData?.shared) mm.dispose?.();
      }
    });
  }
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

  // ---------------------------------------------------------------- registration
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
  const owner = new Map();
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
    b.cancelMicro(); if (b.state === 'micro') b.state = 'idle';
    // Frozen suppresses choices, not travel. Finish the previous leg now or arrive() can
    // equip an old fishing rod while a scripted receiver waits for their parcel.
    // A door exit owns a lock and must finish before H.walk takes over.
    if (b.task && !b.task.hap && b.state !== 'doorExit' && b.state !== 'doorEnter') b.endTask();
    if (b.cargo) { ch.holdItem(null, 'both', { instant: true }); b.cargo.done?.(ch, world); b.cargo = null; }
    world.release(ch); b.react = null; b.partner = null; b.cmd = false; b.errand = null; b.frozen = true;
  }

  // ---------------------------------------------------------------- one running happening
  let runSeq = 0; const runs = [];
  function startRun(def, why = 'auto', opts = {}) {
    const run = {
      id: ++runSeq, def, why, t: 0, wait: null, gen: null, actors: new Set(), props: [], hooks: [], cleanups: [],
      weather: null, work: new Map(), guests: new Set(), keepouts: new Map(), done: false, ok: true, result: null, opts, started: world.t, lastAct: null,
      conservation: { props: 0, items: 0, violations: [], objects: new Map() },
    };
    const H = makeH(run); run.H = H;
    try { run.gen = def.run(H, snapshotCtx(), opts); } catch (e) { fail(run, e); return null; }
    runs.push(run); trace(`start ${def.id} (${why})`);
    lastRun[def.id] = world.t; town.stats[def.id] = (town.stats[def.id] || 0) + 1; dir.dirty = true;
    advance(run, undefined);
    if (run.done && !run.yielded) { run.skipped = true; town.stats[def.id]--; delete lastRun[def.id]; history.pop(); }
    return run;
  }
  function fail(run, e) { errors.push(`${run.def.id}: ${e?.stack || e}`); if (errors.length > 30) errors.shift(); console.error('[happenings]', run.def.id, e); run.ok = false; endRun(run, 'error'); }
  function advance(run, val) {
    let v = val, guard = 0;
    while (!run.done && guard++ < 50) {
      let r; try { r = run.gen.next(v); } catch (e) { fail(run, e); return; }
      if (r.done) { run.result = r.value; endRun(run, 'done'); return; }
      const w = toWait(r.value); if (!w) { v = undefined; continue; }
      if (w.tick(0)) { v = w.value; continue; }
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
  function checkDropConservation(run, o, atEnd = false) {
    if (!o) return;
    const u = o.userData || {};
    const validNatural = u._originKind === 'natural' && naturalAllowed(run.def.id, o);
    if (validNatural || physicallyReturned.has(o) || physicallyTransferred.has(o)) return;
    // Check world position (if attached to scene root)
    const wp = new THREE.Vector3();
    if (o.parent) o.getWorldPosition(wp); else wp.copy(o.position);
    if (isOffscreenPt(wp)) return;
    const standOrigin = standOrigins.get(o);
    if (standOrigin && dist(wp, standOrigin) < 0.75 && nearStandPt(wp, 1)) return;
    // If still parented inside a hidden actor (inside house door), valid!
    for (const actor of run.actors) {
      if (!actor.hidden || actor.brain.hiddenKind !== 'home') continue;
      let p = o.parent;
      while (p) { if (p === actor.root) return; p = p.parent; }
    }
    run.conservation.violations.push(`vanishedMidStreet:${o.name || u.propName || 'prop'}@(${wp.x.toFixed(1)},${wp.z.toFixed(1)})`);
  }
  function endRun(run, reason) {
    if (run.done) return;
    // Cancellation/timeout stops the activity, not the existence of its equipment. Walk it
    // back first. Keep the run's ownership until the inventory has physically left the scene.
    if (reason !== 'done' && !run.cleaning && (run.props.length || run.guests.size || [...run.actors].some((ch) => ch.__onLadder))) {
      run.cleaning = true; run.endingReason = reason; run.cleanupStarted = world.t;
      try { run.gen.return?.(); } catch { /* interrupted generator */ }
      run.wait = null; run.hooks.length = 0; run.work.clear();
      const H = run.H;
      run.gen = (function* () {
        for (const ch of run.actors) {
          if (ch.guest) { yield H.leave(ch, { farewell: false }); continue; }       // a visitor walks out of frame with their gear before anything else is put away
          ch.reachClear?.();
          if (ch.brain.state === 'doorEnter' || ch.brain.state === 'doorExit') yield H.until(() => !['doorEnter', 'doorExit'].includes(ch.brain.state), 50);
          if (ch.__onLadder) yield H.descendLadder(ch, { x: ch.x, z: ch.z }, { dur: 0.8 });
          ch.__hapRide = null; ch.root.rotation.z = 0;
          if (ch.item && run.props.includes(ch.item)) {
            const origin = observedOrigins.get(ch.item);
            if (origin) yield H.returnToOrigin(ch, ch.item, origin.kind === 'offscreen' ? { kind: 'offscreen', pt: H.offscreenPt('left') } : origin);
          }
        }
        for (const prop of [...run.props]) {
          if (!prop.parent || physicallyReturned.has(prop) || physicallyTransferred.has(prop)) continue;
          let parent = prop.parent, nested = false;
          while (parent && parent !== root) { if (run.props.includes(parent)) { nested = true; break; } parent = parent.parent; }
          if (nested) continue; // cargo travels with its actual container/vehicle
          const origin = observedOrigins.get(prop);
          if (prop.userData._originKind === 'natural' || isOffscreenPt(prop.getWorldPosition(new THREE.Vector3()))) { H.drop(prop); continue; }
          if (origin?.kind === 'offscreen' || standOrigins.has(prop)) {
            const target = standOrigins.get(prop) || origin.pt || H.offscreenPt('left');
            yield H.drive(prop, [prop.position.clone(), target], { speed: 2.2 }); H.drop(prop);
          } else if (origin) {
            const ch = [...run.actors].find((actor) => !actor.item) || H.actors(1, { near: prop.position, min: 1 })?.[0];
            if (!ch) throw new Error('no cleanup carrier for ' + prop.name);
            yield H.returnToOrigin(ch, prop, origin);
          } else throw new Error('cleanup object has no observed origin: ' + prop.name);
        }
      })();
      advance(run, undefined); return;
    }
    if (run.cleaning && reason !== 'done') { run.cleanupFailed = true; run.endingReason = 'cleanup_failed'; }
    reason = run.endingReason || reason;
    run.done = true; run.reason = reason;
    try { run.gen.return?.(); } catch { /* generator already finished */ }
    for (const f of run.cleanups.splice(0).reverse()) { try { f(); } catch (e) { errors.push(`${run.def.id} cleanup: ${e.message}`); } }
    if (reason === 'done' || run.cleaning) {
      for (const o of run.props) checkDropConservation(run, o, true);
    }
    if (run.cleanupFailed) {
      // Preserve visible equipment on a failed return instead of hiding a failure by deletion.
      for (const ch of run.actors) if (ch.item && run.props.includes(ch.item)) { root.attach(ch.item); ch.item = null; ch.carryMode = false; ch.__hapHeld = null; }
    }
    for (const ch of run.actors) releaseActor(run, ch);
    if (!run.cleanupFailed) for (const o of run.props) if (!o.userData.keep) dispose(o);
    run.props.length = 0; run.hooks.length = 0;
    for (const k of run.keepouts.values()) { const i = world.keepouts.indexOf(k); if (i >= 0) world.keepouts.splice(i, 1); } run.keepouts.clear();
    if (run.weather) world.setWeather(run.weather);
    const i = runs.indexOf(run); if (i >= 0) runs.splice(i, 1);
    run.endedAt = world.t; trace(`end ${run.def.id} (${reason}) after ${(world.t - run.started).toFixed(0)}s`);
    history.push({
      id: run.def.id, cat: run.def.cat, t: run.started, dur: +(world.t - run.started).toFixed(1), reason, ok: run.ok,
      conservation: { props: run.conservation.props, items: run.conservation.items, violations: [...run.conservation.violations], objects: [...run.conservation.objects.values()] },
    });
    if (history.length > 120) history.shift();
    sched.lastEnd = world.t; sched.lastCat = run.def.cat;
    if (!run.def.quiet) sched.recentCats.push(run.def.cat); if (sched.recentCats.length > 4) sched.recentCats.shift();
  }
  function releaseActor(run, ch) {
    const b = ch.brain; owner.delete(ch); run.actors.delete(ch); run.work.delete(ch);
    if (ch.guest) {
      // a guest only goes back to the pool once they are out of frame; anything else is a visitor who vanished in the street
      if (!isOffscreenPt(ch.root.position)) run.conservation.violations.push(`guestStillInFrame:${ch.guestLook}@(${ch.x.toFixed(1)},${ch.z.toFixed(1)})`);
      run.guests.delete(ch);
      ch.reachClear?.(); ch.lookAtYaw(null); ch.moving = false; ch.__hapHeld = null; ch.__hapRide = null; b.scripted = null;
      if (b.task?.hap) { b.task.exit?.(ch, world, b); b.endTask('complete'); }
      ch.holdItem(null, 'A', { instant: true }); ch.pose = 'idle'; b.state = 'idle'; b.frozen = true; b.timer = 1e9; world.release(ch);
      world.removeBody(ch); ch.hidden = true; ch.root.visible = false; ch.root.position.set(0, -50, 0); guestPool.give(ch);
      return;
    }
    ch.reachClear?.(); ch.lookAtYaw(null); ch.moving = false;
    ch.__hapRide = null;
    ch.__onLadder = false;
    if (ch.__hapHeld) ch.__hapHeld = null;
    b.frozen = false; b.scripted = null;
    ch.root.rotation.z = 0;
    ch.holdItem(null, 'A', { instant: true });
    if (ch.hidden && b.hiddenKind === 'home') {
      b.exitHome();
      return;
    }
    if (b.state === 'doorEnter' || b.state === 'doorExit') return;
    if (b.task?.hap) { b.task.exit?.(ch, world, b); b.endTask('complete'); }
    else if (b.state === 'idle' || b.state === 'perform') { ch.pose = 'idle'; b.state = 'idle'; b.task = null; }
    ch.pose = 'idle';
    const gy = world.groundY(ch.x, ch.z);
    if (!Number.isFinite(ch.root.position.y) || Math.abs(ch.root.position.y - gy) > 0.15) ch.root.position.y = gy;
    b.timer = rnd(1.2, 4); b.microT = rnd(2, 6);
    if (!world.free({ x: ch.x, z: ch.z })) {
      const q = geo.snap({ x: ch.x, z: ch.z }, 3);
      if (q) {
        if (Math.hypot(q.x - ch.x, q.z - ch.z) <= 0.35) ch.root.position.set(q.x, ch.root.position.y, q.z);
        else b.begin(world.theme.arriveTask, [{ x: q.x, z: q.z, escape: true, tol: 0.25 }]);
      }
    }
  }

  function detour(pts) {
    const b = geo.bounds, out = [], inB = (q) => !b || (q.x > b.minX + 1 && q.x < b.maxX - 1 && q.z > b.minZ + 1 && q.z < b.maxZ - 1);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], n = pts[i + 1]; out.push({ x: a.x, z: a.z });
      if (!n) break; const d = dist(a, n), k = Math.floor(d / 0.9);
      for (let j = 1; j <= k; j++) out.push({ x: a.x + ((n.x - a.x) * j) / (k + 1), z: a.z + ((n.z - a.z) * j) / (k + 1) });
    }
    return out.map((q, i) => (i === 0 || !inB(q) || world.free(q)) ? q : (geo.snap(q, 4) || q));
  }

  function yawTo(ch, to) {
    if (typeof to === 'number') return Number.isFinite(to) ? to : null;
    const q = to && (Number.isFinite(to.x) && Number.isFinite(to.z) ? to : to.position || to.root?.position); if (!q) return null;
    const y = Math.atan2(q.x - ch.x, q.z - ch.z); return Number.isFinite(y) ? y : null;
  }

  /** Helper: turn a small generator into a yieldable waiter so complex multi-step actions (fetchFromDoor, returnToOrigin, etc.) can run in parallel via `yield [opA, opB]`! */
  function toSubWait(genFn) {
    const g = genFn();
    let cur = null, done = false, val = undefined;
    const step = (dt) => {
      if (done) return true;
      if (cur) {
        if (!cur.tick(dt)) return false;
        val = cur.value;
        cur = null;
      }
      let guard = 0;
      while (!done && guard++ < 40) {
        const r = g.next(val);
        if (r.done) { done = true; w.value = r.value; return true; }
        const nw = toWait(r.value);
        if (!nw) { val = undefined; continue; }
        if (nw.tick(0)) { val = nw.value; continue; }
        cur = nw;
        return false;
      }
      return done;
    };
    const w = { value: undefined, tick: step };
    step(0);
    return w;
  }

  // ---------------------------------------------------------------- helper object H
  function makeH(run) {
    const H = {
      run, geo, kit, ledger, rnd, pick, clamp, lerp, THREE, dist, world, root,
      get t() { return run.t; }, get ctx() { return snapshotCtx(); },
      log: (m) => trace(`${run.def.id}: ${m}`),
      chance: (p) => Math.random() < p,
      actors(n, o = {}) {
        let pool = world.characters.filter((c) => claimable(c, o));
        if (o.near) { const k = o.near; pool = pool.map((c) => [c, dist(c.root.position, k) + Math.random() * (o.fuzz ?? 6)]).sort((a, b) => a[1] - b[1]).map((p) => p[0]); if (o.within) { const near = pool.filter((c) => dist(c.root.position, k) <= o.within); if (near.length >= (o.min ?? n)) pool = near; } }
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
          if (b.task !== T) {
            if (b.state === 'idle' || b.state === 'perform') { if (tries >= (o.retries ?? 4)) { ok = false; w.value = false; return true; } begin(); }
            return false;
          }
          if (w.t > (o.timeout ?? 60)) { ok = false; w.value = false; return true; }
          return false;
        } };
        w.tick(0); return w;
      },
      walkAll(pairs, o) { return pairs.map(([c, p, po]) => H.walk(c, p, po ? { ...o, ...po } : o)); },
      /** Run any async generator sub-flow as a yieldable waiter (enables parallel fetches/returns/chores!). */
      sub: toSubWait,
      door(ch, houseOrDoor) {
        if (!ch?.brain) return { enter: () => ({ value: false, tick: () => true }), exit: () => ({ value: false, tick: () => true }) };
        if (!run.actors.has(ch)) H.claim(ch);
        const dApi = world.door(ch, houseOrDoor);
        return {
          ...dApi,
          enter(opts = {}) {
            const b = ch.brain; b.frozen = true; b.scripted = run.def.id;
            return dApi.enter({ ...opts, onDone: () => { b.frozen = true; b.scripted = run.def.id; opts.onDone?.(); } });
          },
          exit(opts = {}) {
            const b = ch.brain; b.frozen = true; b.scripted = run.def.id;
            return dApi.exit({ ...opts, onDone: () => { b.frozen = true; b.scripted = run.def.id; opts.onDone?.(); } });
          },
        };
      },
      ease(ch, to, dur = 0.45, o = {}) {
        if (!ch?.root) return { value: true, tick: () => true };
        let t = 0, from = null, fromRotZ = 0, effDur = dur;
        const arc = o.arc || 0, keepRide = o.keepRide ?? false, targetRotZ = o.rotZ;
        const maxSpdXZ = o.maxSpeed ?? 2.4;
        const maxSpdY = o.maxSpeedY ?? 1.8;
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
      pose(ch, name) { ch.pose = name; },
      face(ch, to) { const yaw = yawTo(ch, to); if (yaw == null) return; ch.brain.faceTo = yaw; ch.brain.turnToward?.(yaw, 99); ch.root.rotation.y = yaw; },
      look(ch, to) { ch.lookAtYaw(to == null ? null : yawTo(ch, to)); },
      item(ch, mesh, hand = 'A', opts = {}) {
        if (!mesh && ch.item && ch.hidden && ch.brain.hiddenKind === 'home') physicallyReturned.add(ch.item);
        if (mesh && opts.origin === 'carried' && !observedOrigins.has(mesh)) {
          const point = opts.fromWorld;
          const container = point && run.props.find((p) => payloads.get(p)?.some((tool) => tool.userData.propName === mesh.userData.propName && tool.parent === p)
            && dist(p.getWorldPosition(new THREE.Vector3()), point) < 0.65 && dist(ch.root.position, point) < 1.8);
          const stored = container && payloads.get(container).find((tool) => tool.userData.propName === mesh.userData.propName && tool.parent === container);
          if (stored) {
            stored.position.copy(mesh.position); stored.rotation.copy(mesh.rotation); stored.scale.copy(mesh.scale);
            stored.children.forEach((child, i) => { if (mesh.children[i]?.material) child.material = mesh.children[i].material; });
            dispose(mesh); mesh = stored; mesh.visible = true;
          } else run.conservation.violations.push(`carriedWithoutSource:${mesh.name || 'item'}@${ch.name}`);
        }
        if (mesh) {
          run.conservation.items++;
          const orig = opts.origin || mesh.userData?._originKind || (mesh.userData?._origin?.kind) || null;
          if (!orig) {
            if (ch.hidden && ch.brain.hiddenKind === 'home') mesh.userData._originKind = 'door';
            else if (isOffscreenPt(ch.root.position)) mesh.userData._originKind = 'offscreen';
            else run.conservation.violations.push(`untrackedItem:${mesh.name || mesh.userData?.propName || 'item'}@${ch.name}`);
          } else {
            mesh.userData._originKind = orig;
            if (orig === 'door' && (!ch.hidden || ch.brain.hiddenKind !== 'home')) {
              run.conservation.violations.push(`doorItemNotAtDoor:${mesh.name || 'item'}@${ch.name}`);
            } else if (orig === 'stand' && !nearStandPt(ch.root.position)) {
              run.conservation.violations.push(`standItemNotAtStand:${mesh.name || 'item'}@${ch.name}`);
            }
          }
          mesh.userData._hapProp = true;
          if (!observedOrigins.has(mesh)) {
            const kind = mesh.userData._originKind;
            if ((kind === 'door' && ch.hidden && ch.brain.hiddenKind === 'home') || (kind === 'stand' && nearStandPt(ch.root.position)) || (kind === 'offscreen' && isOffscreenPt(ch.root.position))) {
              const origin = mesh.userData._origin || { kind, pt: { x: ch.x, z: ch.z } };
              observedOrigins.set(mesh, origin);
              mesh.traverse((child) => { if (child.userData.propName) observedOrigins.set(child, origin); });
              stockContainer(mesh, origin);
            }
          }
          if (!run.props.includes(mesh)) run.props.push(mesh);
        }
        // A staged/cargo object's position is WORLD-space. Reusing it unchanged as a hand-local
        // offset sends a parcel/plank metres away from its carrier even though UUID flags pass.
        if (mesh && mesh.parent && mesh !== ch.item && (observedOrigins.has(mesh) || run.props.includes(mesh))) {
          if (!opts.instant && !opts.fromWorld) opts = { ...opts, fromWorld: mesh.getWorldPosition(new THREE.Vector3()) };
          const meta = mesh.userData.propMeta;
          mesh.position.fromArray(meta?.carryOff || [0, 0, 0]);
          mesh.rotation.fromArray([...(meta?.carryRot || [0, 0, 0]), 'XYZ']);
          if (mesh.userData.authoredScale != null) mesh.scale.setScalar(mesh.userData.authoredScale);
          else mesh.scale.copy(mesh.userData._carryBaseScale || new THREE.Vector3(1, 1, 1));
        }
        // Detach at constant world transform; _stowPrev must not erase a conserved object.
        const prev = ch.item;
        let placed = null;
        if (prev && prev !== mesh && run.props.includes(prev)) {
          root.attach(prev);
          placed = { p: prev.position.clone(), q: prev.quaternion.clone(), s: prev.scale.clone() };
        }
        ch.holdItem(mesh, hand, opts);
        if (placed) { root.add(prev); prev.position.copy(placed.p); prev.quaternion.copy(placed.q); prev.scale.copy(placed.s); }
        if (mesh) record(run, mesh, 'carry', ch);
        if (mesh) mesh.traverse((child) => { if (child !== mesh && child.userData.propName && child.visible) record(run, child, 'cargo', ch); });
        ch.__hapHeld = mesh ? { hand, mesh } : null;
        return mesh;
      },
      react(ch, type, opts) { ch.brain.reactTo(type, opts); },
      notice(pt, o = {}) { world.notice(pt, { radius: o.radius ?? 12, prob: o.prob ?? 0.6, emote: o.emote ?? null }); },
      work(ch, at, o = {}) { run.work.set(ch, { at, o }); },
      stopWork(ch) { run.work.delete(ch); ch.reachClear?.(); },
      wait(sec) { return sec; },
      until(fn, timeout = 60) { let t = 0; return { tick: (dt) => { t += dt; return !!fn() || t > timeout; } }; },
      each(fn) { const h = { fn, t: 0, done: false, tick() { return h.done; } }; run.hooks.push(h); return h; },
      onEnd(fn) { run.cleanups.push(fn); },
      // ---------------------------------------------------------------- visiting guests (src/guests.js)
      /** Take a visitor from the pool: a real rig that appears at an OFF-SCREEN side gate (never mid-street), owned by this run. Null when every guest is out. */
      guest(prefer = [], o = {}) {
        const g = guestPool.take(prefer); if (!g) return null;
        const side = o.side || (Math.random() < 0.5 ? 'left' : 'right'), pt = H.offscreenPt(side), b = g.brain;
        g.baseScale = 1.5 * (world.theme?.charScale ?? 1); g.root.scale.setScalar(g.baseScale);
        g.root.position.set(pt.x, world.groundY(pt.x, pt.z), pt.z); g.root.rotation.y = side === 'left' ? Math.PI / 2 : -Math.PI / 2;
        g.hidden = false; g.root.visible = true; g.pose = 'idle'; g.moving = false; g.__entrySide = side;
        b.cancelMicro?.(); world.release(g); b.task = null; b.state = 'idle'; b.frozen = true; b.scripted = run.def.id; b.timer = 1e9; b.vel.x = b.vel.z = 0; b._lp = null;
        owner.set(g, run); run.actors.add(g); run.guests.add(g); world.addBody(g);
        return g;
      },
      /** The visitor walks out of frame through the OTHER gate (never back the way they came), takes their gear with them, and goes back to the pool. */
      leave(g, { side = null, farewell = true, speed = 1.15 } = {}) {
        return toSubWait(function* () {
          // A cancelled bow, camera duck or statue freeze must not persist into the exit walk.
          guestPool.resetPose(g);
          if (farewell) { H.pose(g, 'wave'); yield H.wait(1.3); H.pose(g, 'idle'); }
          const exitSide = side || (g.__entrySide === 'left' ? 'right' : 'left');
          yield H.walk(g, H.offscreenPt(exitSide), { tol: 0.6, speed, timeout: 220, travelPose: g.item ? 'carry' : 'idle' });
          if (!isOffscreenPt(g.root.position)) throw new Error('guest never left the frame');
          const it = g.item;
          if (it && run.props.includes(it)) { physicallyReturned.add(it); H.item(g, null, g.__hapHeld?.hand || 'A', { instant: true }); H.drop(it); }
          H.release(g);
        });
      },
      /** A prop that rides with a body (a pulled cart, a pushed booth): trails the body's heading and position with a short lag. Stop it with h.stop = true. */
      follow(obj, g, { back = 1.4, side = 0, yawOff = 0, lag = 6 } = {}) {
        const h = { back, side, yawOff, lag, stop: false };     // all live: change h.back to swing a table round to the front of its owner
        H.each((dt) => {
          const yaw = g.root.rotation.y, sx = Math.sin(yaw), sz = Math.cos(yaw), k = Math.min(1, dt * h.lag);
          obj.position.x += (g.root.position.x - sx * h.back + sz * h.side - obj.position.x) * k; obj.position.z += (g.root.position.z - sz * h.back - sx * h.side - obj.position.z) * k;
          let d = yaw + h.yawOff - obj.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); obj.rotation.y += d * Math.min(1, dt * 5);
          return h.stop === true;
        });
        return h;
      },
      /** Hand a carried prop from one body to another: the SAME Object3D leaves the giver's hand and lands in the receiver's, and custody passes -
       *  from then on the prop is the receiver's to put away (their `house` door), so the conservation chain never breaks mid-street. */
      handOver(from, to, prop, { hand = 'A', house = null, dur = 0.4 } = {}) {
        return toSubWait(function* () {
          // An approach is fallible, and ownership can change during either wait.
          function checkCustody() {
            if (from === to || !run.actors.has(from) || !run.actors.has(to) || to.item || to.__hapHeld) throw new Error('handOver: invalid or occupied receiver');
            if (!prop || !observedOrigins.has(prop) || !run.props.includes(prop) || from.item !== prop || from.__hapHeld?.mesh !== prop) throw new Error('handOver: unowned prop');
            let parent = prop.parent;
            while (parent && parent !== from.root) parent = parent.parent;
            if (!parent) throw new Error('handOver: detached prop');
          }
          checkCustody();
          const a = from.root.position, b = to.root.position, gap = dist(a, b);
          if (gap > 1.7) {
            const arrived = yield H.walk(to, { x: a.x + (b.x-a.x)/gap, z: a.z + (b.z-a.z)/gap }, { tol: 0.35, timeout: 25 });
            if (!arrived || !(dist(a,b) <= 1.7)) throw new Error('handOver: approach failed');
          }
          H.face(to, a); H.face(from, b); H.pose(from, 'reach'); H.pose(to, 'reach');
          yield H.wait(0.45);
          checkCustody();
          const wp = prop.getWorldPosition(new THREE.Vector3());
          if (!(dist(a,b) <= 1.7 && dist(a,wp) <= 1.7 && Number.isFinite(wp.y))) throw new Error('handOver: out of reach');
          root.attach(prop); from.item = null; from.carryMode = false; from.__hapHeld = null;
          H.item(to, prop, hand, { fromWorld: wp, dur, origin: 'carried' });
          const h = house || H.nearestHouse(to.root.position, { visible: true }) || H.randomHouse();
          if (h) { const origin = { kind: 'door', house: h }; observedOrigins.set(prop, origin); prop.userData._origin = origin; }
          record(run, prop, 'handover', to);
          yield H.wait(0.5); H.pose(from, 'idle'); H.pose(to, 'carry');
        });
      },
      depositParcel(ch, prop, index) {
        const parcels = world.theme.props.parcels;
        if (!observedOrigins.has(prop) || !prop.parent || dist(ch.root.position, prop.getWorldPosition(new THREE.Vector3())) > 1.5) throw new Error('parcel deposit lacks actual custody');
        if (!parcels.deliverAt(index, prop)) return false;
        physicallyTransferred.add(prop); record(run, prop, 'transfer', ch);
        const i = run.props.indexOf(prop); if (i >= 0) run.props.splice(i, 1);
        return true;
      },
      // Enroll cargo while its observed off-screen carrier is STILL off-screen, before entry.
      enrollCargo(host, prop) {
        const origin = observedOrigins.get(host);
        if (!origin || !isOffscreenPt(host.getWorldPosition(new THREE.Vector3()))) throw new Error('cargo must board its carrier off-screen');
        observedOrigins.set(prop, origin); prop.userData._origin = origin;
        record(run, prop, 'cargo'); return prop;
      },
      prop(obj, { at = null, yaw = null, keep = false, y = null, origin = null, carrier = null } = {}) {
        obj.userData._carryBaseScale ||= obj.scale.clone();
        if (origin === 'natural' && !naturalAllowed(run.def.id, obj)) {
          run.conservation.violations.push(`manufacturedAsNatural:${obj.name || 'prop'}`);
        }
        if (origin === 'staged' && !observedOrigins.has(obj)) {
          run.conservation.violations.push(`stagedWithoutFetch:${obj.name || 'prop'}`);
        }
        if (at) obj.position.set(at.x, y ?? at.y ?? geo.streetY, at.z);
        if (yaw != null) obj.rotation.y = yaw;
        if (origin === 'stand') {
          if (!nearStandPt(obj.position, 1)) run.conservation.violations.push(`standPropNotAtStand:${obj.name || 'prop'}`);
          else standOrigins.set(obj, { x: obj.position.x, z: obj.position.z });
        }
        run.conservation.props++;
        const orig = origin || obj.userData?._originKind || obj.userData?._origin?.kind || null;
        if (!orig) {
          if (isOffscreenPt(obj.position)) obj.userData._originKind = 'offscreen';
          else run.conservation.violations.push(`untrackedProp:${obj.name || obj.userData?.propName || 'prop'}@(${obj.position.x.toFixed(1)},${obj.position.z.toFixed(1)})`);
        } else {
          obj.userData._originKind = orig;
          if (orig === 'offscreen' && !isOffscreenPt(obj.position)) {
            run.conservation.violations.push(`offscreenPropVisible:${obj.name || 'prop'}@(${obj.position.x.toFixed(1)},${obj.position.z.toFixed(1)})`);
          } else if (orig === 'staged' && carrier && dist(carrier.root.position, obj.position) > 3.4) {
            run.conservation.violations.push(`stagedPropFarFromCarrier:${obj.name || 'prop'}`);
          }
        }
        root.add(obj);
        if (!observedOrigins.has(obj) && ((orig === 'offscreen' && isOffscreenPt(obj.position)) || (orig === 'stand' && standOrigins.has(obj)))) {
          const source = { kind: orig, pt: { x: obj.position.x, z: obj.position.z } };
          obj.traverse((child) => observedOrigins.set(child, source));
          stockContainer(obj, source);
        }
        record(run, obj, orig === 'staged' ? 'stage' : 'arrival', carrier);
        obj.traverse((child) => { if (child !== obj && child.userData.propName && child.visible) record(run, child, 'cargo'); });
        if (!run.props.includes(obj)) run.props.push(obj);
        if (keep) obj.userData.keep = true;
        return obj;
      },
      drop(obj) {
        if (!obj) return;
        checkDropConservation(run, obj, false);
        record(run, obj, physicallyReturned.has(obj) ? 'return' : physicallyTransferred.has(obj) ? 'transfer' : 'remove');
        const i = run.props.indexOf(obj); if (i >= 0) run.props.splice(i, 1);
        dispose(obj);
      },
      drive(obj, pts0, o = {}) {
        const pts = o.raw ? pts0 : detour(pts0);
        let i = 0; const sp = o.speed ?? 2.4; if (o.from !== false && pts.length) { obj.position.x = pts[0].x; obj.position.z = pts[0].z; i = 1; }
        const w = { value: null, tick(dt) {
          if (i >= pts.length) return true;
          const tgt = pts[i], dx = tgt.x - obj.position.x, dz = tgt.z - obj.position.z, d = Math.hypot(dx, dz), st = sp * dt;
          if (d <= st + 0.02) { obj.position.x = tgt.x; obj.position.z = tgt.z; i++; } else { obj.position.x += (dx / d) * st; obj.position.z += (dz / d) * st; const want = Math.atan2(dx, dz) + (o.yawOff || 0); let da = want - obj.rotation.y; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI; obj.rotation.y += da * Math.min(1, dt * (o.turn ?? 6)); }
          o.onStep?.(dt, obj, d); return i >= pts.length;
        } }; return w;
      },
      puff(x, y, z, o = {}) { world.fx.puff(x, y, z, o); },
      kick(x, z, n = 4, color = '#f4f8fc') { for (let k = 0; k < n; k++) world.fx.puff(x + rnd(-0.2, 0.2), 0.12, z + rnd(-0.2, 0.2), { color, size: 0.14, grow: 1.4, life: 0.8, vy: rnd(0.3, 0.9), vx: rnd(-0.5, 0.5), vz: rnd(-0.5, 0.5), opacity: 0.6 }); },
      weather(set) { if (!run.weather) { const w = world.weatherTarget; run.weather = { precip: w.precip, intensity: w.intensity, thunder: w.thunder, fog: w.fog, clouds: w.clouds, wind: w.wind }; } world.setWeather(set); },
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
      damageNear(pt, kinds, maxD) { return ledger.nearest(pt, kinds, maxD); },

      // ---------------------------------------------------------------- Physical Conservation & Craft Choreography Helpers
      /** Nearest real market stall or shed supply spot. */
      supplyStand(nearPt = null) {
        const ref = nearPt || geo.plazaPt || { x: 0, z: -7 };
        const pts = getSupplyPoints();
        if (!pts.length) return { x: ref.x, z: ref.z, kind: 'stall', yaw: 0 };
        let best = pts[0], bd = dist(best, ref);
        for (let i = 1; i < pts.length; i++) {
          const d = dist(pts[i], ref);
          if (d < bd) { bd = d; best = pts[i]; }
        }
        return best;
      },
      /** Guaranteed off-screen coordinate beyond the visible Victorian frame. */
      offscreenPt(side = 'front') {
        if (side === 'far') return { x: -1.2, z: -95 };
        if (side === 'left') return { x: -32, z: 2.5 };
        if (side === 'right') return { x: 32, z: 2.5 };
        return { x: (Math.random() < 0.5 ? -1 : 1) * 1.3, z: 25 };
      },
      /**
       * Walk villager to a real house door, enter through depth-occluded doorway, pick up prop inside while hidden,
       * and emerge carrying it cleanly. Yieldable (works inside `yield [...]` for parallel fetching!).
       */
      fetchFromDoor(ch, makeFn, { house = null, hand = 'A', dwell = 0.35, speed = 1.25 } = {}) {
        return toSubWait(function* () {
          const h = house || H.nearestHouse(ch.root.position) || H.randomHouse();
          if (!h) {
            return yield H.fetchFromStand(ch, makeFn, { hand, speed });
          }
          if (dist(ch.root.position, h.door) > 0.75) {
            yield H.walk(ch, h.door, { tol: 0.45, speed });
          }
          const dApi = H.door(ch, h);
          // A door entry can be aborted by the world (a queue at the door, a startle): walk back to the porch and try again before giving up.
          for (let attempt = 0; attempt < 3 && !(ch.hidden && ch.brain.hiddenKind === 'home'); attempt++) {
            if (attempt) { yield H.wait(1.5); if (dist(ch.root.position, h.door) > 0.75) yield H.walk(ch, h.door, { tol: 0.45, speed }); }
            yield dApi.enter();
          }
          if (!ch.hidden || ch.brain.hiddenKind !== 'home') throw new Error('fetch did not enter real house');
          const prop = makeFn();
          const origin = { kind: 'door', house: h };
          prop.userData._origin = origin;
          prop.userData._originKind = 'door';
          H.item(ch, prop, hand, { instant: true, origin: 'door' });
          yield H.wait(dwell);
          yield dApi.exit();
          H.pose(ch, 'carry');
          return { prop, origin, hand, ch };
        });
      },
      /**
       * Walk villager to a real market stall / shed supply point, reach for the prop, lift it smoothly into hand.
       * Yieldable (works inside `yield [...]` for parallel fetching!).
       */
      fetchFromStand(ch, makeFn, { stand = null, near = null, hand = 'A', speed = 1.25 } = {}) {
        return toSubWait(function* () {
          const st = stand || H.supplyStand(near || ch.root.position);
          if (dist(ch.root.position, st) > 0.85) {
            yield H.walk(ch, st, { tol: 0.55, speed });
          }
          if (dist(ch.root.position, st) > 1.0 || !nearStandPt(st, 1.0)) throw new Error('fetch did not reach real stand');
          H.face(ch, st);
          H.pose(ch, 'reach');
          yield H.wait(0.32);
          const prop = makeFn();
          const origin = { kind: 'stand', pt: st };
          prop.userData._origin = origin;
          prop.userData._originKind = 'stand';
          H.item(ch, prop, hand, { fromWorld: { x: st.x, y: geo.streetY + 0.62, z: st.z }, dur: 0.30, origin: 'stand' });
          yield H.wait(0.32);
          H.pose(ch, 'carry');
          return { prop, origin, hand, ch };
        });
      },
      fetchFromOffscreen(ch, makeFn, { side = 'left', hand = 'both', speed = 1.25 } = {}) {
        return toSubWait(function* () {
          const pt = H.offscreenPt(side);
          yield H.walk(ch, pt, { tol: 0.5, speed, timeout: 150 });   // the far gate is ~90 units from the plaza: the 60 s default can expire on a slow or detoured walk
          if (!isOffscreenPt(ch.root.position)) throw new Error('offscreen fetch never left the visible frame');
          const prop = makeFn(), origin = { kind: 'offscreen', pt };
          prop.userData._origin = origin;
          H.item(ch, prop, hand, { instant: true, origin: 'offscreen' });
          return { prop, origin, hand, ch };
        });
      },
      /**
       * Villager walks beside `atPt`, bends/reaches to place their carried prop physically onto the ground/worksite.
       * Preserve the exact carried Object3D; optional stagedMesh supplies only the unfolded size, never replacement identity.
       */
      stageProp(ch, carried, atPt, { yaw = 0, y = null, stagedMesh = null, speed = 1.15 } = {}) {
        return toSubWait(function* () {
          const dst = geo.snap(atPt, 2.5) || atPt;
          if (dist(ch.root.position, dst) > 1.25) {
            yield H.walk(ch, { x: dst.x, z: dst.z }, { tol: 0.65, speed, travelPose: 'carry' });
          }
          H.face(ch, dst);
          H.pose(ch, 'crouch');
          yield H.wait(0.30);
          const oldProp = carried?.prop || ch.item;
          const origin = oldProp && observedOrigins.get(oldProp);
          if (!oldProp || ch.item !== oldProp) throw new Error(`stageProp requires the actual carried object: ${ch.name} expected=${oldProp?.name} held=${ch.item?.name} state=${ch.brain.state}`);
          if (!origin) throw new Error('stageProp requires an observed origin');
          if (dist(ch.root.position, dst) > 1.5) throw new Error('stageProp did not reach its worksite');
          // Detach without Character._stowPrev: its shrinking/removal queue would delete this SAME
          // staged object a few ticks later. Move the physical object down at constant scale instead.
          const from = oldProp.getWorldPosition(new THREE.Vector3());
          root.attach(oldProp); ch.item = null; ch.carryMode = false; ch.__hapHeld = null;
          const to = new THREE.Vector3(dst.x, y ?? world.groundY(dst.x, dst.z), dst.z);
          const startScale = oldProp.scale.clone(), targetScale = stagedMesh?.userData.authoredScale ?? oldProp.userData.authoredScale ?? 1;
          const endScale = new THREE.Vector3(targetScale, targetScale, targetScale);
          const fromRotation = oldProp.quaternion.clone(), toRotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
          let elapsed = 0;
          yield { tick(dt) {
            elapsed += dt; const k = clamp(elapsed / 0.36, 0, 1), e = k * k * (3 - 2 * k);
            oldProp.position.lerpVectors(from, to, e);
            oldProp.scale.copy(startScale).lerp(endScale, e);
            oldProp.quaternion.slerpQuaternions(fromRotation, toRotation, e);
            return k >= 1;
          } };
          const staged = oldProp;
          staged.position.copy(to); staged.rotation.set(0, yaw, 0);
          staged.scale.setScalar(targetScale);
          staged.userData._origin = origin; staged.userData._originKind = 'staged';
          staged.userData._returned = false;
          H.prop(staged, { at: dst, yaw, y: to.y, origin: 'staged', carrier: ch });
          if (stagedMesh && stagedMesh !== staged) dispose(stagedMesh);
          H.pose(ch, 'idle');
          return staged;
        });
      },
      /** Villager bends/reaches to pick a staged ground prop back up into hand cleanly. */
      pickupProp(ch, staged, { hand = 'A', carryMesh = null, speed = 1.15 } = {}) {
        return toSubWait(function* () {
          if (!staged) return null;
          const pt = { x: staged.position.x, z: staged.position.z };
          if (dist(ch.root.position, pt) > 1.25) {
            yield H.walk(ch, pt, { tol: 0.65, speed });
          }
          H.face(ch, pt);
          H.pose(ch, 'crouch');
          yield H.wait(0.28);
          const fromWorld = staged.position.clone();
          const origin = observedOrigins.get(staged);
          if (!origin || dist(ch.root.position, pt) > 1.5) throw new Error('pickupProp requires the real object within reach');
          const held = staged;
          if (carryMesh && staged !== carryMesh) dispose(carryMesh);
          held.userData._origin = origin;
          held.userData._originKind = 'carried';
          held.userData._returned = false;
          H.item(ch, held, hand, { fromWorld, dur: 0.28, origin: 'carried' });
          yield H.wait(0.22);
          H.pose(ch, 'carry');
          return { prop: held, origin, hand, ch };
        });
      },
      /**
       * Carry a held or staged prop back to its physical origin (door occlusion / supply stand / off-screen) and stow it.
       * Yieldable (works inside `yield [...]` for parallel teardowns!).
       */
      returnToOrigin(ch, carriedOrProp, originOverride = null, { speed = 1.25 } = {}) {
        return toSubWait(function* () {
          if (!carriedOrProp) return;
          let carried = carriedOrProp;
          if (carriedOrProp.isObject3D) {
            if (ch.item !== carriedOrProp) {
              carried = yield H.pickupProp(ch, carriedOrProp, { hand: carriedOrProp.userData?.propMeta?.hand || 'A', speed });
            } else {
              carried = { prop: carriedOrProp, origin: originOverride || carriedOrProp.userData?._origin, hand: ch.__hapHeld?.hand || 'A' };
            }
          }
          const prop = carried?.prop || ch.item;
          const hand = carried?.hand || ch.__hapHeld?.hand || 'A';
          const origin = originOverride || carried?.origin || prop?.userData?._origin || { kind: 'stand', pt: H.supplyStand(ch.root.position) };
          if (!prop) return;
          if (ch.item !== prop) yield H.pickupProp(ch, prop, { hand, speed });

          if (origin.kind === 'offscreen') {
            const pt = origin.pt || H.offscreenPt('left');
            yield H.walk(ch, pt, { tol: 0.5, speed, travelPose: 'carry', timeout: 150 });
            if (!isOffscreenPt(ch.root.position)) throw new Error('offscreen return never left the visible frame');
            physicallyReturned.add(prop); H.item(ch, null, hand, { instant: true }); H.drop(prop);
          } else if (origin.kind === 'door' && origin.house) {
            if (dist(ch.root.position, origin.house.door) > 0.75) {
              yield H.walk(ch, origin.house.door, { tol: 0.45, speed, travelPose: 'carry' });
            }
            const dApi = H.door(ch, origin.house);
            for (let attempt = 0; attempt < 3 && !(ch.hidden && ch.brain.hiddenKind === 'home'); attempt++) {   // an aborted entry (door queue, startle): back to the porch, try again
              if (attempt) { yield H.wait(1.5); if (dist(ch.root.position, origin.house.door) > 0.75) yield H.walk(ch, origin.house.door, { tol: 0.45, speed, travelPose: 'carry' }); }
              yield dApi.enter();
            }
            if (!ch.hidden || ch.brain.hiddenKind !== 'home') throw new Error('return failed to enter house');
            physicallyReturned.add(prop);
            prop.userData._returned = true;
            H.item(ch, null, hand, { instant: true });
            H.drop(prop, { returned: true });
            yield H.wait(0.25);
            yield dApi.exit();
            H.pose(ch, 'idle');
          } else {
            const st = origin.pt || H.supplyStand(ch.root.position);
            if (dist(ch.root.position, st) > 0.85) {
              yield H.walk(ch, st, { tol: 0.55, speed, travelPose: 'carry' });
            }
            H.face(ch, st);
            H.pose(ch, 'reach');
            yield H.wait(0.26);
            if (dist(ch.root.position, st) > 1.0 || !nearStandPt(st, 1.0)) throw new Error('return did not reach a real stand');
            // Constant-size physical put-down; Character's pocket stow queue must not erase the prop early.
            const from = prop.getWorldPosition(new THREE.Vector3()); root.attach(prop);
            ch.item = null; ch.carryMode = false; ch.__hapHeld = null;
            const to = new THREE.Vector3(st.x, geo.streetY + 0.62, st.z); let elapsed = 0;
            yield { tick(dt) { elapsed += dt; const k = clamp(elapsed / 0.30, 0, 1); prop.position.lerpVectors(from, to, k); return k >= 1; } };
            physicallyReturned.add(prop);
            H.drop(prop);
            H.pose(ch, 'idle');
          }
        });
      },
      /** Put an actual held tool back INSIDE the supplied container before carrying the container away. */
      packInto(ch, container, { offset = [0, 0.3, 0], visible = false } = {}) {
        return toSubWait(function* () {
          const item = ch.item;
          if (!item || !container?.parent || !run.props.includes(container)) throw new Error('packInto requires held item and staged container');
          const p = container.localToWorld(new THREE.Vector3().fromArray(offset));
          if (dist(ch.root.position, p) > 0.9) yield H.walk(ch, p, { tol: 0.6, travelPose: 'carry' });
          // A second builder can occupy the centre of the box. Approach its near edge
          // instead of packing from a failed or deflected waypoint. Never relax reach.
          if (dist(ch.root.position, p) > 1.0) {
            const bearing = Math.atan2(ch.z - p.z, ch.x - p.x);
            for (const side of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
              const a = bearing + side;
              const edge = { x: p.x + 0.72 * Math.cos(a), z: p.z + 0.72 * Math.sin(a) };
              if (!geo.free(edge) || world.bodies.some(b => b !== ch && !b.hidden && dist(b, edge) < 0.6)) continue;
              yield H.walk(ch, edge, { tol: 0.14, snapR: 0, travelPose: 'carry', timeout: 8 });
              if (dist(ch.root.position, p) <= 1.0) break;
            }
          }
          if (ch.item !== item || !container.parent || dist(ch.root.position, p) > 1.0) throw new Error('packInto never reached container');
          H.pose(ch, 'crouch');
          const start = item.getWorldPosition(new THREE.Vector3()); root.attach(item);
          ch.item = null; ch.carryMode = false; ch.__hapHeld = null;
          let elapsed = 0;
          yield { tick(dt) {
            elapsed += dt; const k = clamp(elapsed / 0.4, 0, 1);
            item.position.lerpVectors(start, p, k * k * (3 - 2 * k));
            return k >= 1;
          } };
          container.attach(item); item.visible = visible; // hidden inside, or visibly strapped to its actual transported container
          if (visible) item.rotation.set(0, 0, 0);
          physicallyTransferred.add(item);
          record(run, item, 'pack', ch);
          H.pose(ch, 'idle');
        });
      },
      /** Retire construction material only when a real persisted upgrade has replaced it at the same site. */
      transitionToUpgrade(prop, upgrade) {
        if (!town.upgrades.includes(upgrade) || !objs.has('u' + upgrade.id)) throw new Error('missing persisted upgrade');
        const p = prop.getWorldPosition(new THREE.Vector3());
        if (dist(p, upgrade) > 2.0) throw new Error('material nowhere near persisted upgrade');
        physicallyTransferred.add(prop); H.drop(prop);
      },
      /** A firewood bundle is consumed only at the existing real fire, after being physically placed there. */
      stokeFire(ch, carried) {
        return toSubWait(function* () {
          const fire = geo.fire;
          const staged = yield H.stageProp(ch, carried, fire);
          yield H.wait(0.5);
          if (dist(staged.position, fire) > 2.5) throw new Error('firewood not delivered to fire');
          const from = staged.position.clone(), to = new THREE.Vector3(fire.x, geo.streetY + 0.16, fire.z);
          let toss = 0;
          yield { tick(dt) { toss += dt; const k = clamp(toss / 0.65, 0, 1); staged.position.lerpVectors(from, to, k); staged.position.y += Math.sin(k * Math.PI) * 0.25; return k >= 1; } };
          world.theme.props.fire?.relight?.(0.8);
          H.kick(fire.x, fire.z, 3, '#ffb347');
          let elapsed = 0;
          yield { tick(dt) { elapsed += dt; staged.scale.setScalar(Math.max(0.01, 1 - elapsed / 3)); return elapsed >= 3; } };
          physicallyTransferred.add(staged); H.drop(staged);
        });
      },
      /** Smoothly step up 1–2 rungs onto a placed ladder (strictly obeys popfree dy <= 0.08 m/tick!). */
      climbLadder(ch, ladderPt, rungH = 0.62, { yaw = null, dur = 0.9 } = {}) {
        return toSubWait(function* () {
          ch.__onLadder = true;
          H.pose(ch, 'reach');
          yield H.ease(ch, { x: ladderPt.x, y: geo.streetY + rungH, z: ladderPt.z }, dur, { keepRide: true, maxSpeedY: 1.3, yaw });
        });
      },
      /** Smoothly step back down off a ladder onto street level and clear ladder elevation flag. */
      descendLadder(ch, standPt, { dur = 0.9 } = {}) {
        return toSubWait(function* () {
          H.pose(ch, 'reach');
          yield H.ease(ch, { x: standPt.x, y: geo.streetY, z: standPt.z }, dur, { keepRide: false, maxSpeedY: 1.3 });
          ch.__onLadder = false;
          H.pose(ch, 'idle');
        });
      },
    };
    return H;
  }

  // ---------------------------------------------------------------- scheduler
  const history = [];
  const params0 = { mode: params.mode || 'auto' };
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
      if (def.cat === 'disaster' && (c.damage > 3 || c.sinceDisaster < (forWatched ? 420 : 1500))) continue;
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
    // A damaged town should not lose every draw to the full events catalogue.
    // Use an ordinary eligible slot, with the same cooldown, crew and physical repairs.
    const repair = c.damageCount && pool.find(([def]) => def.id === 'recover');
    if (repair) {
      const run = startRun(repair[0], why);
      if (run && !run.skipped) return run;
      pool = pool.filter(entry => entry !== repair);
    }
    for (let tries = 0; tries < 4 && pool.length; tries++) {
      let r = Math.random() * pool.reduce((s, p) => s + p[1], 0), sel = pool[0][0]; for (const [d, w] of pool) { r -= w; if (r <= 0) { sel = d; break; } }
      const run = startRun(sel, why); if (run && !run.skipped) return run;
      pool = pool.filter((p) => p[0] !== sel);
    }
    return null;
  }
  function schedule(dt) {
    const e = world.env, v = e.viewer, present = sched.mode === 'watch' || v.present, now = world.t;
    if (present) { sched.watchT += dt; sched.awayT = 0; sched.lastWatched = now; } else { sched.awayT += dt; if (sched.awayT > 25) { sched.watchT = 0; sched.visitRolled = false; } }
    if (present && !sched.present && !sched.visitRolled && now > BOOT_QUIET * 0.4) {
      sched.visitRolled = true; const p = v.audience === 'kid' ? 0.72 : 0.55;
      if (Math.random() < p) sched.nextAt = Math.min(sched.nextAt, now + 5 + Math.pow(Math.random(), 1.6) * 38); else sched.nextAt = Math.max(sched.nextAt, now + rnd(45, 110));
    }
    sched.present = present;
    if (sched.mode === 'off' || now < BOOT_QUIET && sched.mode !== 'watch') return;
    if (now < sched.nextAt || runs.length >= MAX_RUNS) return;
    const c = snapshotCtx(); c.watched = present;
    const run = chooseAndStart(c, present ? 'watched' : 'dormant');
    const base = present ? rnd(32, 110) : rnd(200, 620);
    const restless = present ? clamp(1 - (now - sched.lastAny) / 400, 0.45, 1) : 1;
    sched.nextAt = now + base * restless * (Math.random() < 0.12 ? 2.4 : 1) * (run ? 1 : 0.4);
    if (run) sched.lastAny = now;
  }

  // ---------------------------------------------------------------- recovery crews (physical fetch -> tool-accurate work -> return!)
  const TOOL_TO_WORK_KIND = { hammer: 'hammer', saw: 'saw', shovel: 'shovel', broom: 'sweep', rake: 'rake', paintbrush: 'paint' };
  R.scenario({
    id: 'recover', cat: 'recover', quiet: true, maxDur: 185, cooldown: 14, watch: 1, dormant: 1, major: false,
    weight: (c) => (c.damageCount ? 1.4 + Math.min(c.damage, 8) * 0.9 : 0),
    *run(H) {
      const pool = town.damage.filter((d) => !d.claimed); if (!pool.length) return;
      const item = pick(pool.sort((a, b) => (b.sev || 1) - (a.sev || 1)).slice(0, 4)), def = damageKinds.get(item.kind), spec = def.repair || {};
      const crew = H.actors(clamp(spec.crew ?? (item.sev >= 2 ? 3 : 2), 1, 4), { near: item, fuzz: 10, min: 1, kid: false }) || H.actors(1, { near: item, fuzz: 10 });
      if (!crew) return; item.claimed = true; H.onEnd(() => { item.claimed = false; });
      const toolFn = spec.tool && kit.tool?.[spec.tool];
      const workKind = TOOL_TO_WORK_KIND[spec.tool] || null;
      const stand = H.supplyStand(item);
      // 1. Fetch real tools from nearest supply stand in parallel (no mid-street pop-in!)
      let gears = [];
      if (toolFn) {
        gears = yield crew.map((c) => H.fetchFromStand(c, toolFn, { stand, hand: 'A', speed: 1.3 }));
      }
      // 2. Walk to damage site carrying tools
      const spots = (spec.stand?.(item, geo) || crew.map((_, i) => ({ x: item.x + Math.cos(i * 2.2 + item.yaw) * 1.25, z: item.z + Math.sin(i * 2.2 + item.yaw) * 1.25 })));
      yield crew.map((c, i) => H.walk(c, spots[i] || spots[0], { travelPose: toolFn ? 'carry' : 'idle', speed: 1.2 }));
      // 3. Tool-accurate multi-beat work with dust/snow puffs timed to impact
      const dur = rnd(...(spec.dur || [10, 18])); let e = 0;
      const puffCol = spec.tool === 'shovel' ? '#f4f8fc' : '#d8c098';
      const onHit = (pt) => world.fx.puff(pt.x + rnd(-0.2, 0.2), (spec.y ?? 0.35) + 0.1, pt.z + rnd(-0.2, 0.2), { color: puffCol, size: 0.13, grow: 1.2, life: 0.65, vy: 0.45, opacity: 0.65 });
      crew.forEach((c) => {
        H.face(c, item);
        H.pose(c, spec.pose || 'crouch');
        H.work(c, { x: item.x, y: spec.y ?? 0.35, z: item.z }, {
          kind: workKind,
          rate: spec.rate ?? 4.8,
          amp: 0.08,
          lean: 0.34,
          onStrike: onHit,
          onPush: onHit,
          onScoop: onHit,
        });
      });
      yield (() => { e += 0.05; if (spec.sound) spec.sound(item, e); ledger.progress(item, e / dur); return e >= dur; });
      for (const c of crew) H.stopWork(c);
      ledger.fix(item); town.stats.repaired = (town.stats.repaired || 0) + 1;
      crew.forEach((c) => { H.pose(c, 'cheer'); }); yield 1.2;
      // 4. Carry tools back to the supply stand in parallel
      if (gears.length) {
        yield gears.map((g, i) => H.returnToOrigin(crew[i], g, null, { speed: 1.3 }));
      }
    },
  });

  // ---------------------------------------------------------------- standing props are things people walk round
  const _kbox = new THREE.Box3();
  function trackKeepouts(run) {
    const live = new Set();
    for (const o of run.props) {
      if (!o.parent || o.parent.name !== 'happenings' || !o.visible) continue;          // held in a hand, packed into a cart, or gone: not an obstacle
      let k = run.keepouts.get(o);
      if (!k) {
        _kbox.setFromObject(o); if (_kbox.isEmpty()) continue;
        const sx = _kbox.max.x - _kbox.min.x, sz = _kbox.max.z - _kbox.min.z, hgt = _kbox.max.y - _kbox.min.y;
        if (hgt < 0.25 || Math.max(sx, sz) > 6) continue;                                  // flat markings and set-wide groups are not something to walk round
        k = { x: 0, z: 0, r: clamp(0.5 * Math.max(sx, sz) + 0.08, 0.3, 1.6), dx: (_kbox.min.x + _kbox.max.x) / 2 - o.position.x, dz: (_kbox.min.z + _kbox.max.z) / 2 - o.position.z, crew: run.actors, obj: o };
        run.keepouts.set(o, k); world.keepouts.push(k);
      }
      k.x = o.position.x + k.dx; k.z = o.position.z + k.dz; live.add(o);
    }
    for (const [o, k] of run.keepouts) if (!live.has(o)) { run.keepouts.delete(o); const i = world.keepouts.indexOf(k); if (i >= 0) world.keepouts.splice(i, 1); }
  }

  // ---------------------------------------------------------------- per-frame update
  function dispatchWork(ch, w) {
    const o = w.o || {};
    const kind = o.kind;
    if (kind === 'paint') paintStrokeAt(ch, w.at, o);
    else if (kind === 'dip') dipBrushAt(ch, w.at, o);
    else if (kind === 'hammer') hammerAt(ch, w.at, o);
    else if (kind === 'saw') sawAt(ch, w.at, o);
    else if (kind === 'shovel' || kind === 'sweep' || kind === 'rake' || kind === 'chimney') twoHandShaftAt(ch, w.at, { ...o, mode: kind });
    else workAtPoint(ch, w.at, o);
  }

  function update(dt) {
    tickPops(dt);
    for (const g of world.extraBodies) { g.brain.trackMotion(dt); g.brain.update(dt); g.update(dt, world.camYaw); }
    for (let i = runs.length - 1; i >= 0; i--) {
      const run = runs[i]; if (run.done) continue; run.t += dt;
      if (run.cleaning && world.t - run.cleanupStarted > 600) { fail(run, new Error('physical cleanup exceeded its 600s budget')); continue; }
      if (!run.cleaning && run.t > (run.def.maxDur || 180)) { trace(`${run.def.id}: maxDur`); endRun(run, 'timeout'); continue; }
      for (const [ch, w] of run.work) { if (ch.hidden) continue; dispatchWork(ch, w); }
      if (run.props.length || run.keepouts.size) trackKeepouts(run);
      for (const h of run.hooks.slice()) { h.t += dt; let stop = false; try { stop = h.fn(dt, h.t) === true; } catch (e) { fail(run, e); break; } if (stop) { h.done = true; const hi = run.hooks.indexOf(h); if (hi >= 0) run.hooks.splice(hi, 1); } }
      if (run.done) continue;
      try {
        if (run.wait && run.wait.tick(dt)) { const v = run.wait.value; run.wait = null; advance(run, v); }
      } catch (e) { fail(run, e); }
    }
    schedule(dt);
  }
  updaters.push((dt) => update(dt));

  // ---------------------------------------------------------------- boot
  for (const d of town.damage) { d.claimed = false; const def = damageKinds.get(d.kind); if (def) mount(d, def, false); }
  for (const u of town.upgrades) if (u.state === 'built') mountUpgrade(u, false);
  town.damage = town.damage.filter((d) => damageKinds.has(d.kind));

  const api = {
    ledger, kit, geo, scenarios, damageKinds, upgradeKinds, runs, errors, history, log, sched, town, startRun, get supplyPoints() { return getSupplyPoints(); },
    guestsBusy: () => guestPool.busyCount(),
    list: () => [...scenarios.values()].map((d) => ({ id: d.id, cat: d.cat, major: !!d.major, maxDur: d.maxDur })),
    ids: () => [...scenarios.keys()],
    collectParcel(index) {
      const parcels = world.theme.props.parcels, entry = parcels.parcelAt(index);
      if (!entry) return null;
      const house = geo.houses.find((h) => dist(h.door, entry.door) < 0.1);
      const ch = world.characters.filter((c) => claimable(c) && c.brain.state === 'idle' && !c.brain.forceNext && !c.item && !c.skatesOn).sort((a, b) => dist(a.root.position, entry.door) - dist(b.root.position, entry.door))[0];
      if (!house || !ch) return null;
      const prop = entry.mesh;
      // Custody passes from the persisted doorstep to its recipient's real house door.
      observedOrigins.set(prop, { kind: 'door', house }); physicallyTransferred.delete(prop);
      prop.userData._origin = { kind: 'door', house };
      return api.routine(ch, 'collectParcel', function* (H) {
        H.onEnd(() => parcels.receivedAt(index, prop, physicallyReturned.has(prop)));
        const carry = yield H.pickupProp(ch, prop, { hand: 'both' });
        yield H.returnToOrigin(ch, carry, { kind: 'door', house });
      });
    },
    // Everyday tasks use the SAME fetch/stage/return engine and conservation audit as scenarios.
    // The caller captures task state before handoff; H.walk installs temporary brain tasks.
    routine(ch, id, generator, { maxDur = 480 } = {}) {
      if (!ch?.brain || owner.has(ch)) return null;
      return startRun({ id: 'daily:' + id, cat: 'routine', quiet: true, maxDur,
        *run(H) { H.claim(ch); yield* generator(H); },
      }, 'routine');
    },
    force(id, opts = {}) { const def = scenarios.get(id); if (!def) throw new Error('no scenario ' + id); const run = startRun(def, 'forced', opts); return run ? { id: run.id, done: run.done, ok: run.ok } : null; },
    active: () => runs.map((r) => ({ id: r.def.id, t: +r.t.toFixed(1), actors: [...r.actors].map((c) => c.name), props: r.props.length, waiting: !!r.wait, violations: r.conservation.violations.length })),
    stop(id) { for (const r of runs.slice()) if ((!id || r.def.id === id) && !r.cleaning) endRun(r, 'stopped'); },
    setMode(m) { sched.mode = m; },
    ctx: snapshotCtx, stats: () => ({ ...town.stats, damage: ledger.load(), damageItems: town.damage.length, upgrades: town.upgrades.length, errors: errors.length }),
    update,
  };
  return api;
}
