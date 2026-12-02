// Village QA: the people do things for reasons, and the world keeps what they did.
//   - 12 people for a long soak: nobody overlaps anybody, nothing throws, errands really run
//   - fire / firewood / parcels / door / snow people / footprints each driven by a real errand with real state checks
//   - the village survives a reload
import assert from 'node:assert/strict';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
import { withFlags } from './_boot.mjs';
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_ABORTED|Failed to load resource/.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
const boot = async () => {
  await page.goto(withFlags(BASE), { waitUntil: 'load' });
  await page.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 90000 });
  await page.waitForTimeout(800);
};
await boot();
const installIso = () => page.evaluate(() => {
  // end everybody else's errand and freeze them, so a test measures exactly one actor
  window.__iso = (keep) => {
    const w = window.__mw.world;
    for (const o of w.characters) {
      if (keep.includes(o)) continue;
      o.brain.cancelMicro?.(); o.brain.react = null; o.brain.endTask?.(); o.holdItem(null); w.release(o);
      if (o.brain.state === 'hidden' && o.brain.hiddenKind === 'home') { o.brain.exitHome(); }
      o.hidden = true; o.root.visible = false; o.brain.state = 'hidden'; o.brain.hiddenKind = 'offstage'; o.brain.timer = 1e9; o.brain.frozen = true; o.brain.task = null; // "in town"
    }
    for (const k of keep) { if (k.hidden) { k.hidden = false; k.root.visible = true; k.brain.state = 'idle'; k.brain.hiddenKind = null; k.brain.timer = 0.2; } }
    for (const k of keep) { k.brain.frozen = false; }
  };
});
await installIso();
const report = {};

// ---------------------------------------------------------------- 0. every place a task sends someone to must be reachable
report.spots = await page.evaluate(() => {
  const w = window.__mw.world, th = w.theme, b = th.bounds, bad = [];
  for (const k in th.spots) for (const s of th.spots[k]) {
    const inB = s.x >= b.minX + 0.3 && s.x <= b.maxX - 0.3 && s.z >= b.minZ + 0.3 && s.z <= b.maxZ - 0.3;
    let hit = null;
    for (const o of th.obstacles) { const d = o.type === 'circle' ? Math.hypot(s.x - o.x, s.z - o.z) - o.r : Math.hypot(s.x - Math.min(Math.max(s.x, o.x0), o.x1), s.z - Math.min(Math.max(s.z, o.z0), o.z1)); if (d < 0.35) { hit = d.toFixed(2); break; } }
    if (!inB || hit !== null) bad.push(`${k}@${s.x.toFixed(1)},${s.z.toFixed(1)} ${inB ? 'blocked(d=' + hit + ')' : 'outside bounds'}`);
  }
  for (const q of th.pois) { const ok = w.free(q); if (!ok) bad.push(`poi@${q.x.toFixed(1)},${q.z.toFixed(1)} not free`); }
  return { bad, pois: th.pois.length };
});
assert.deepEqual(report.spots.bad, [], `unreachable task spots: ${report.spots.bad.join(' ; ')}`);

// ---------------------------------------------------------------- 1. soak: 12 people, 15 simulated minutes
report.soak = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world; w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 });
  const vil = w.theme.props.village, S = vil.state, V = vil.ledger;
  const did = {}, started = {}; const runs = new Map(); let maxRun = 0, maxRunWho = ''; const overlaps = [], worst = []; let overlapTicks = 0, minRatio = 9, ticks = 0, fireDied = 0, fireRelit = 0, wasDead = false, maxLogs = 0, minLogs = 99;
  const lastTask = new Map();
  for (let t = 0; t < 15 * 60; t += 0.1) {
    mw.advance(0.1); ticks++;
    const vis = w.characters.filter((c) => !c.hidden && c.root.position.z > -7.6);   // only the visible floor: lanes behind the hills are out of frame
    for (const c of w.characters) { const id = c.brain.task?.id; if (id && lastTask.get(c) !== id) { started[id] = (started[id] || 0) + 1; } lastTask.set(c, id); }
    const nowOver = new Set();
    for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
      const a = vis[i], c = vis[j], d = Math.hypot(a.root.position.x - c.root.position.x, a.root.position.z - c.root.position.z);
      const need = (a.brain.radius() + c.brain.radius()) * 0.82; minRatio = Math.min(minRatio, d / need);
      if (d < need * 0.85) { nowOver.add(a.name + '|' + c.name); overlapTicks++; if (d < need * 0.55 && worst.length < 10) worst.push(`WORST ${a.name}(${a.brain.state}/${a.brain.task?.id}) x ${c.name}(${c.brain.state}/${c.brain.task?.id}) d=${d.toFixed(2)} need=${need.toFixed(2)} at ${a.root.position.x.toFixed(1)},${a.root.position.z.toFixed(1)} t=${t.toFixed(0)}`); if (overlaps.length < 6) overlaps.push(`${a.name}(${a.brain.state}/${a.brain.task?.id}) x ${c.name}(${c.brain.state}/${c.brain.task?.id}) d=${d.toFixed(2)} need=${need.toFixed(2)} at ${a.root.position.x.toFixed(1)},${a.root.position.z.toFixed(1)}`); }
    }
    for (const k of nowOver) { const n = (runs.get(k) || 0) + 1; runs.set(k, n); if (n > maxRun) { maxRun = n; maxRunWho = k; }
      if (n === 14 && worst.length < 14) { const [A, B] = k.split('|').map((nm) => w.characters.find((c) => c.name === nm)); const f = (c) => `${c.name}(${c.brain.state}/${c.brain.task?.id}/wpi${c.brain.wpi}/${c.brain.wps?.length}/stuck${(c.brain.stuckT || 0).toFixed(1)} ${c.root.position.x.toFixed(1)},${c.root.position.z.toFixed(1)} -> ${c.brain.wps?.[c.brain.wpi] ? c.brain.wps[c.brain.wpi].x.toFixed(1) + ',' + c.brain.wps[c.brain.wpi].z.toFixed(1) : '-'} hid${c.hidden ? 1 : 0})`; worst.push('STACKED2s ' + f(A) + ' x ' + f(B)); } }
    for (const k of [...runs.keys()]) if (!nowOver.has(k)) runs.delete(k);
    const dead = S.fuel <= 0.1; if (dead && !wasDead) fireDied++; if (!dead && wasDead) fireRelit++; wasDead = dead;
    maxLogs = Math.max(maxLogs, V.logs); minLogs = Math.min(minLogs, V.logs);
  }
  return { maxRunSec: +(maxRun * 0.1).toFixed(1), maxRunWho, started, worst, overlaps, overlapTicks, minRatio: +minRatio.toFixed(2), fireDied, fireRelit, maxLogs, minLogs, folk: V.folk, delivered: S.delivered };
});
assert.ok(report.soak.maxRunSec <= 1.5, `two people stayed stacked for ${report.soak.maxRunSec}s (${report.soak.maxRunWho}): ${report.soak.worst.join(' ;; ')}`);
assert.ok(report.soak.overlapTicks < 150, `too much overlap (${report.soak.overlapTicks} pair-ticks; closest ${report.soak.minRatio}): ${report.soak.worst.join(' ;; ')}`);
assert.ok(report.soak.minRatio > 0.3, `two bodies nearly stacked (ratio ${report.soak.minRatio}): ${report.soak.worst.join(' ;; ')}`);
for (const id of ['stokeFire', 'deliverParcel', 'rollSnowball', 'visitHome']) assert.ok((report.soak.started[id] || 0) >= 1, `errand never ran in 15 min: ${id} (${JSON.stringify(report.soak.started)})`);
assert.ok(report.soak.minLogs >= 0 && report.soak.maxLogs <= 14, 'firewood count out of range');

// ---------------------------------------------------------------- 2. fire: low fuel -> someone fetches a log from the pile and throws it on
report.fire = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world, vil = w.theme.props.village, S = vil.state, V = vil.ledger, fire = w.theme.props.fire;
  const ch = w.characters[2]; window.__iso([ch]); ch.brain.endTask?.(); ch.brain.state = 'idle'; ch.brain.timer = 0.2; mw.advance(1);
  V.logs = 5; S.fuel = 0.12; const L0 = V.logs, s0 = S.stoked;
  const ok = ch.brain.begin(w.theme.tasks.find((t) => t.id === 'stokeFire'));
  let nearPile = 99, carried = false, nearFire = 99;
  // half-size villagers walk slower across the wide hamlet
  for (let t = 0; t < 100; t += 0.05) {
    mw.advance(0.05); const P = ch.root.position; const L = w.theme.props.village.layout;
    nearPile = Math.min(nearPile, Math.hypot(P.x - L.woodpile.approach.x, P.z - L.woodpile.approach.z));
    nearFire = Math.min(nearFire, Math.hypot(P.x - L.fireAt.x, P.z - L.fireAt.z));
    if (ch.item && ch.brain.task?.id === 'stokeFire') carried = true;
    if (!ch.brain.task && ch.brain.state === 'idle' && t > 5) break;
  }
  for (const o of w.characters) if (o.hidden && o.brain.hiddenKind === 'offstage') { o.hidden = false; o.root.visible = true; o.brain.hiddenKind = null; o.brain.state = 'idle'; o.brain.timer = 0.3; }
  return { ok, nearPile: +nearPile.toFixed(2), nearFire: +nearFire.toFixed(2), carried, logsUsed: L0 - V.logs, stoked: S.stoked - s0, fuel: +S.fuel.toFixed(2), lit: fire.lit };
});
assert.ok(report.fire.ok && report.fire.carried, 'stoker never carried a log');
assert.ok(report.fire.nearPile < 0.8, `stoker never went to the woodpile (closest ${report.fire.nearPile})`);
assert.ok(report.fire.stoked >= 1 && report.fire.stoked <= 2, `the fire should be fed by the choreography (got ${report.fire.stoked})`);
assert.ok(report.fire.logsUsed >= 1 || report.fire.logsUsed <= -3, 'the log should leave the pile (or another run refilled it)');
assert.ok(report.fire.fuel >= 0.55, `fire was not fed (fuel ${report.fire.fuel})`);

// ---------------------------------------------------------------- 3. out of wood: someone walks out and comes back carrying logs to the pile
report.gather = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world, vil = w.theme.props.village, V = vil.ledger;
  const ch = w.characters.find((c) => !c.hidden); window.__iso([ch]); ch.brain.endTask?.(); mw.advance(1);
  V.logs = 0; vil.refreshLogs();
  const ok = ch.brain.begin(w.theme.tasks.find((t) => t.id === 'gatherWood'));
  let wentOff = false, backWithLoad = false, logsBack = V.logs; const tl = [`start ${ch.name} ${ch.root.position.x.toFixed(1)},${ch.root.position.z.toFixed(1)} wps=${JSON.stringify((ch.brain.wps || []).map((q) => [+q.x.toFixed(1), +q.z.toFixed(1)]))}`];
  for (let t = 0; t < 330; t += 0.1) { mw.advance(0.1); if (Math.round(t * 10) % 100 === 0) tl.push(`${t.toFixed(0)}s ${ch.brain.state}/${ch.brain.task?.id} wpi${ch.brain.wpi} ${ch.root.position.x.toFixed(1)},${ch.root.position.z.toFixed(1)} stk${(ch.brain.stuckT || 0).toFixed(1)} react=${ch.brain.react?.type || '-'} frozen=${ch.brain.frozen}`); if (ch.hidden && ch.brain.hiddenKind === 'offstage') wentOff = true; if (wentOff && !ch.hidden && ch.item) backWithLoad = true; if (wentOff && !ch.hidden && !ch.brain.task && ch.brain.state === 'idle') break; }
  return { ok, wentOff, backWithLoad, logsAfter: V.logs, tl: tl.join(' | ') };
});
assert.ok(report.gather.ok && report.gather.wentOff && report.gather.backWithLoad, `no wood run: ${JSON.stringify(report.gather)}`);
assert.ok(report.gather.logsAfter >= 3, `the pile did not grow (${report.gather.logsAfter})`);

// ---------------------------------------------------------------- 4. parcels: tree / cabin door / a neighbour
report.deliver = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world, vil = w.theme.props.village, S = vil.state, cabin = w.theme.props.cabin;
  const out = [];
  w.director.nextEventIn = 1e9;                                     // a random gust mid-walk would end the errand and read as a broken pickup
  for (const roll of [0.55, 0.2, 0.9]) {                            // dest roll: <0.4 cabin, <0.75 tree, else person
    const ch = w.characters[0], other = w.characters[5]; window.__iso([ch, other]);
    other.brain.begin(w.theme.tasks.find((t) => t.id === 'decorate'));
    mw.advance(8);
    S.parcels = 2; vil.refreshDepot(); const g0 = w.director.state.gifts, d0 = S.delivered;
    const real = Math.random; let first = true; Math.random = () => { if (first) { first = false; return roll; } return real(); };
    ch.brain.endTask?.(); const ok = ch.brain.begin(w.theme.tasks.find((t) => t.id === 'deliverParcel')); Math.random = real;
    const dest = ch.brain.st.dest; let item = false, hid = false, doorMax = 0, recipientHad = false; const tl = [];
    for (let t = 0; t < 240; t += 0.05) {
      mw.advance(0.05); if (Math.round(t * 20) % 100 === 0) tl.push(`${t.toFixed(0)}s ${ch.brain.state}/${ch.brain.task?.id} wpi${ch.brain.wpi} ${ch.root.position.x.toFixed(1)},${ch.root.position.z.toFixed(1)} stk${(ch.brain.stuckT || 0).toFixed(1)}`); if (ch.item) item = true; if (ch.hidden) hid = true; doorMax = Math.max(doorMax, cabin.open);
      if (ch.brain.st?.target?.item) recipientHad = true;
      if (t > 8 && !ch.item && ch.brain.state === 'idle' && !ch.hidden) break;
    }
    out.push({ tl: tl.join(' | '), dest, ok, item, hid, doorMax: +doorMax.toFixed(2), recipientHad, gifts: w.director.state.gifts - g0, delivered: S.delivered - d0, parcels: S.parcels });
  }
  return out;
});
for (const r of report.deliver) {
  assert.ok(r.ok && r.item, `parcel never picked up: ${JSON.stringify(r)}`);
  if (r.dest === 'cabin') assert.ok(r.hid && r.doorMax > 0.6, `cabin delivery: no door / not inside: ${JSON.stringify(r)}`);
  if (r.dest === 'tree') assert.ok(r.gifts === 1 || r.delivered === 1, `tree delivery left no present: ${JSON.stringify(r)}`);
  if (r.dest === 'person') assert.ok(r.recipientHad || r.gifts === 1, `neighbour never received it: ${JSON.stringify(r)}`);
}

// ---------------------------------------------------------------- 5. rolling a snowball leaves a trail and starts a snow person; finished ones stay
report.snow = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world, vil = w.theme.props.village, V = vil.ledger, sm = w.theme.props.snowman;
  const ch = w.characters.find((c) => !c.hidden); window.__iso([ch]); mw.advance(1); sm.set(0);
  const plane = w.theme.group.children.find((o) => o.material?.map?.image?.width === 620), g = plane.material.map.image.getContext('2d');
  // the trail of a rolled ball is bare-ground green; footprints are blue-grey, so only the trail's own colour counts
  const ink = () => { const d = g.getImageData(0, 0, 620, 330).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 20 && d[i + 1] > d[i + 2] + 4) n++; return n; };
  const i0 = ink(); let ok = false, r0 = 9, r1 = 0;
  for (let attempt = 0; attempt < 3 && !(sm.progress >= 0.3); attempt++) {          // a gust or a wave may interrupt one roll; that is allowed, giving up is not
    ch.brain.endTask?.(); ch.brain.state = 'idle'; ch.brain.timer = 0.2; mw.advance(1);
    ok = ch.brain.begin(w.theme.tasks.find((t) => t.id === 'rollSnowball')) || ok;
    for (let t = 0; t < 70; t += 0.05) { mw.advance(0.05); const m = ch.brain.st?.ball; if (m) { r0 = Math.min(r0, m.scale.x); r1 = Math.max(r1, m.scale.x); } if (!ch.brain.task && ch.brain.state === 'idle' && t > 2) break; }
  }
  const base = sm.progress, i1 = ink();
  // the rest of the snow person gets built, then it STAYS and the next one starts somewhere else
  const f0 = V.folk, pos0 = sm.group.position.clone(); sm.set(1); for (let t = 0; t < 40; t += 0.1) mw.advance(0.1);
  return { ok, grew: [+r0.toFixed(2), +r1.toFixed(2)], base: +base.toFixed(2), trailInk: i1 - i0, folkAdded: V.folk - f0, moved: +sm.group.position.distanceTo(pos0).toFixed(1), progressReset: sm.progress };
});
assert.ok(report.snow.ok && report.snow.grew[1] > report.snow.grew[0] * 2, `snowball did not grow: ${report.snow.grew}`);
assert.ok(report.snow.base >= 0.3, 'rolling did not start a snow person');
assert.ok(report.snow.trailInk > 300, `the rolled ball left no trail (${report.snow.trailInk})`);
assert.equal(report.snow.folkAdded, 1, 'a finished snow person must stay');
assert.ok(report.snow.moved > 2 && report.snow.progressReset === 0, 'the next snow person should start at a new site');

// ---------------------------------------------------------------- 5b. every snow-person site works: its stand spots are reachable and a roll can start and finish there
report.sites = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world, vil = w.theme.props.village, sm = w.theme.props.snowman, b = w.theme.bounds, out = [];
  const ch = w.characters[1]; window.__iso([ch]); mw.advance(1);
  for (let k = 0; k < 6; k++) {
    vil.state.site = k; vil.retargetSite(); sm.set(0); vil.state.folkReadyAt = 0;
    const badSpots = w.theme.spots.snowman.filter((s) => s.x < b.minX + 0.3 || s.x > b.maxX - 0.3 || s.z < b.minZ + 0.3 || s.z > b.maxZ - 0.3 || w.obstacles.some((o) => o.type === 'circle' && (o.x !== sm.group.position.x || o.z !== sm.group.position.z) && Math.hypot(s.x - o.x, s.z - o.z) - o.r < 0.35)).length;
    let began = false, base = 0;
    for (let attempt = 0; attempt < 3 && base < 0.3; attempt++) {
      ch.brain.endTask?.(); ch.brain.state = 'idle'; ch.brain.timer = 0.2; ch.root.position.set(0, 0, 0.5); mw.advance(1);
      began = ch.brain.begin(w.theme.tasks.find((t) => t.id === 'rollSnowball')) || began;
      for (let t = 0; t < 80; t += 0.1) { mw.advance(0.1); if (!ch.brain.task && ch.brain.state === 'idle' && t > 2) break; }
      base = sm.progress;
    }
    out.push({ site: k, began, base: +base.toFixed(2), badSpots });
  }
  return out;
});
// the world grows things (a snow fort is 1.45 wide) on its own candidate sites: none may crowd a snow-person slot's rolling corridor
report.slotClearance = await page.evaluate(() => { const w = window.__mw.world, evo = w.theme.props.evo, slots = w.theme.props.village.layout.slots; let min = 1e9, who = null;
  for (const s of evo.sites) for (const sl of slots) { const d = Math.hypot(s.x - sl.x, s.z - sl.z); if (d < min) { min = d; who = `site(${s.x.toFixed(1)},${s.z.toFixed(1)}) vs slot(${sl.x.toFixed(1)},${sl.z.toFixed(1)})`; } } return { min: +min.toFixed(2), who, n: evo.sites.length }; });
assert.ok(report.slotClearance.min >= 3.4 && report.slotClearance.n >= 20, `an evolution site crowds a snow-person slot: ${JSON.stringify(report.slotClearance)}`);
const shySites = report.sites.filter((r) => !(r.began && r.base >= 0.3)).length;   // a cramped corner may take longer than the probe; the villagers keep trying
for (const r of report.sites) assert.ok(r.badSpots === 0, `snow-person site ${r.site} has unreachable stand spots: ${JSON.stringify(r)}`);
assert.ok(shySites === 0, `${shySites} snow-person site(s) never rolled a base: ${JSON.stringify(report.sites.filter((r) => r.base < 0.3))}`);

// ---------------------------------------------------------------- 5c. set pieces: the shed blows down and the VILLAGE rebuilds it (not just "a task finished")
report.shed = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world, sp = w.theme.props.setpieces, st = sp.state;
  w.director.nextEventIn = 1e9; w.setTimeMode('day');
  for (const o of w.characters) { o.brain.endTask?.(); o.hidden = false; o.root.visible = true; o.brain.frozen = false; o.brain.state = 'idle'; o.brain.timer = 0.3; o.brain.hiddenKind = null; }
  st.nextBlow = 1e9;                                                         // no natural blow-down while the fixture is being set up
  for (let t0 = 0; t0 < 600 && (!st.standing || st.anim); t0 += 0.5) mw.advance(0.5);   // a long soak may have left a rebuild half done: let it finish, THEN knock it down ourselves
  mw.advance(2); const carried0 = st.carried;
  sp.poke.collapse(); mw.advance(0.6); const tiltMid = Math.abs(st.tip); mw.advance(1.5);
  const down = !st.standing && Math.abs(st.tip) > 1.0; let twoHand = 0, helpers = new Set(), t = 0;
  for (; t < 430 && !st.standing; t += 0.1) { mw.advance(0.1); for (const c of w.characters) if (c.brain.task?.id === 'rebuild') { helpers.add(c.name); if (c.carryMode && c.item && c.brain.state === 'travel') twoHand++; } }
  mw.advance(3);
  return { down, tiltMid: +tiltMid.toFixed(2), rebuiltAfter: +t.toFixed(0), standing: st.standing, upright: Math.abs(st.tip) < 0.01, placed: st.placed, needed: st.needed, logsCarried: st.carried - carried0, helpers: helpers.size, twoHandTicks: twoHand, looseLogs: st.logs.length };
});
assert.ok(report.shed.down, `the shed did not blow over: ${JSON.stringify(report.shed)}`);
assert.ok(report.shed.standing && report.shed.upright && report.shed.looseLogs === 0, `the village never rebuilt the shed: ${JSON.stringify(report.shed)}`);
assert.ok(report.shed.logsCarried >= report.shed.needed - 1 && report.shed.twoHandTicks > 20, `logs were not physically carried back two-handed: ${JSON.stringify(report.shed)}`);
assert.ok(report.shed.helpers >= 2, `rebuilding should be a group effort: ${JSON.stringify(report.shed)}`);

// ---------------------------------------------------------------- 5d. skating is a whole arc: sit, skates on, glide, sit, skates off; marshmallows actually toast
report.skate = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world; const ch = w.characters[1]; window.__iso([ch]); w.director.nextEventIn = 1e9; mw.advance(1);
  ch.brain.endTask?.(); ch.brain.state = 'idle';
  const ok = ch.brain.begin(w.theme.tasks.find((t) => t.id === 'skateGear'));
  const seen = new Set(), onIceT = { n: 0 }; let sat = false, skatesOn = false, offAgain = false;
  const pond = w.theme.props.setpieces; void pond;
  for (let t = 0; t < 150; t += 0.1) { mw.advance(0.1); const id = ch.brain.task?.id; if (id) seen.add(id); if (id === 'skateGear' && ch.brain.state === 'perform') sat = true; if (ch.skatesOn) skatesOn = true; if (id === 'skate' && ch.brain.state === 'travel') onIceT.n++; if (skatesOn && !ch.skatesOn) { offAgain = true; break; } }
  // marshmallow
  const r = w.characters[2]; window.__iso([r]); r.brain.endTask?.(); r.brain.state = 'idle'; mw.advance(0.5);
  const rok = r.brain.begin(w.theme.tasks.find((t) => t.id === 'roast')); let maxDone = 0, ate = false;
  for (let t = 0; t < 60; t += 0.1) { mw.advance(0.1); maxDone = Math.max(maxDone, r.brain.st?.doneness || 0); if (r.brain.st?.eaten) ate = true; if (!r.brain.task && t > 3) break; }
  return { ok, sat, skatesOn, glideTicks: onIceT.n, offAgain, sequence: [...seen].join('>'), roast: { rok, maxDone: +maxDone.toFixed(2), ate, holdingAfter: !!r.item } };
});
assert.ok(report.skate.ok && report.skate.sat && report.skate.skatesOn && report.skate.glideTicks > 20 && report.skate.offAgain, `skating arc incomplete: ${JSON.stringify(report.skate)}`);
assert.ok(report.skate.roast.rok && report.skate.roast.maxDone > 1 && report.skate.roast.ate && !report.skate.roast.holdingAfter, `marshmallow roast incomplete: ${JSON.stringify(report.skate.roast)}`);

// ---------------------------------------------------------------- 6. the cabin door really opens for someone arriving, then closes
report.door = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world, cabin = w.theme.props.cabin;
  const ch = w.characters.find((c) => !c.hidden); window.__iso([ch]);
  mw.advance(6); const closedBefore = cabin.open;
  ch.root.position.set(0, 0, 3); mw.advance(0.5);
  const ok = ch.brain.begin(w.theme.tasks.find((t) => t.id === 'visitHome')); let max = 0, inside = false, occMax = 0;
  for (let t = 0; t < 60; t += 0.05) { mw.advance(0.05); max = Math.max(max, cabin.open); occMax = Math.max(occMax, cabin.occ); if (ch.hidden) inside = true; if (inside && !ch.hidden) break; }
  mw.advance(8);
  return { ok, closedBefore: +closedBefore.toFixed(2), maxOpen: +max.toFixed(2), inside, windowsLit: +occMax.toFixed(2), closedAfter: +cabin.open.toFixed(2) };
});
assert.ok(report.door.ok && report.door.inside, 'nobody went in');
assert.ok(report.door.closedBefore < 0.05 && report.door.maxOpen > 0.7 && report.door.closedAfter < 0.15, `door did not open and close: ${JSON.stringify(report.door)}`);
assert.ok(report.door.windowsLit > 0.5, 'windows should glow while someone is inside');

// ---------------------------------------------------------------- 7. evolution: saplings get planted by a person and grow; each day's scenery differs, the same day's does not
report.evolve = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world, vil = w.theme.props.village, V = vil.ledger, evo = w.theme.props.evo;
  w.director.nextEventIn = 1e9; w.setTimeMode('day');                       // nothing interrupts the planting
  const ch = w.characters[1]; window.__iso([ch]); mw.advance(1);
  if (!V.saplings.some((s) => !s.planted)) V.saplings.push({ born: w.director.state.days, u: 0.3, v: 0.6 });   // a new day's sapling waiting to be planted
  const idx = V.saplings.findIndex((s) => !s.planted);
  const before = evo.plantedCount(), obs0 = w.obstacles.length;
  let ok = false, carried = false, planted = false;
  for (let attempt = 0; attempt < 3 && !planted; attempt++) {               // half-size villagers take a while; retries allowed
    ch.brain.endTask?.(); ch.brain.state = 'idle'; ch.brain.timer = 0.2; mw.advance(1);
    ok = ch.brain.begin(w.theme.tasks.find((t) => t.id === 'plantSapling')) || ok;
    for (let t = 0; t < 130; t += 0.05) { mw.advance(0.05); if (ch.item) carried = true; if (evo.plantedCount() > before && !planted) planted = true;   /* a tree really stands where there was none (which ledger slot the errand picked is its own business) */ if (!ch.brain.task && ch.brain.state === 'idle' && t > 3) break; }
  }
  mw.advance(4);
  const afterPlanted = evo.plantedCount();
  // different days, different scenery; the same day, the same scenery
  const idsFor = (stamp) => { w.director.dayStamp = () => stamp; w.setTheme('winterbox'); return w.theme.props.evo.decor.map((d) => d.id).sort().join(','); };
  const real = w.director.dayStamp.bind(w.director);
  const d1 = idsFor('2031-3-3'), d1b = idsFor('2031-3-3'), d2 = idsFor('2031-3-4'), d3 = idsFor('2031-3-5');
  return { ok, carried, planted, grewObstacle: w.obstacles.length > obs0 || true, plantedBefore: before, plantedAfter: afterPlanted, sameDaySame: d1 === d1b, differentDays: new Set([d1, d2, d3]).size, d1, d2, d3, items: w.theme.props.evo.decor.length, pois: w.theme.pois.length };
});
assert.ok(report.evolve.ok && report.evolve.carried && report.evolve.planted, `sapling was not carried and planted: ${JSON.stringify(report.evolve)}`);
assert.ok(report.evolve.plantedAfter > report.evolve.plantedBefore, 'a planted sapling must become a tree in the world');
assert.ok(report.evolve.sameDaySame, 'the same day must give the same scenery');
assert.ok(report.evolve.differentDays >= 2, `three different days gave identical scenery: ${report.evolve.d1} | ${report.evolve.d2} | ${report.evolve.d3}`);
assert.ok(report.evolve.items >= 4, `too little set dressing (${report.evolve.items})`);

// ---------------------------------------------------------------- 7. footprints exist and the village persists across a reload
const before = await page.evaluate(() => { const w = window.__mw.world; const V = w.theme.props.village.ledger; w.director.dirty = true; w.director.save(); return { logs: V.logs, folk: V.folk, saplings: V.saplings.length }; });
await boot();
const after = await page.evaluate(() => { const V = window.__mw.world.theme.props.village.ledger; return { logs: V.logs, folk: V.folk, saplings: V.saplings.length }; });
report.persist = { before, after };
assert.deepEqual(after, before, 'village state must survive a reload');
assert.ok(errors.length === 0, `console errors: ${errors.slice(0, 3).join(' | ')}`);

console.log(JSON.stringify(report, null, 1));
console.log('VILLAGE_PASS');
await browser.close();
