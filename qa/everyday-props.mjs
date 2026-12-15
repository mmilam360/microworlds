// Focused everyday-prop conservation proof for the refined projects/setpieces/townlife modules.
// Exercises five manifest everyday tasks against the real app+latest happenings engine, then checks the
// engine's own daily:* lifecycle histories (carry/stage/return/transfer events and conservation violations).
//   MW_URL=http://127.0.0.1:5461/ node refined/everyday-proof.mjs
import fs from 'node:fs';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const OUT = process.env.MW_EVIDENCE;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await (await browser.newContext({ viewport: { width: 800, height: 500 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_ABORTED|Failed to load resource/.test(m.text())) errors.push(m.text()); });
await page.goto(`${BASE}?sensors=0&live=0&post=0`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });

const steps = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world, th = w.theme, H = th.props.happenings;
  w.director.nextEventIn = 1e9; w.setTimeMode('day');
  w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 });
  const setNow = (h) => { w.director.nowFn = () => new Date(2026, 11, 2, h, 0); };
  setNow(11);
  const iso = (keep) => {
    for (const o of w.characters) {
      o.brain.cancelMicro?.(); o.brain.react = null; o.brain.endTask?.(); o.holdItem(null); w.release(o);
      if (keep.includes(o)) { o.hidden = false; o.root.visible = true; o.brain.state = 'idle'; o.brain.hiddenKind = null; o.brain.timer = 0.2; o.brain.frozen = false; }
      else { o.hidden = true; o.root.visible = false; o.brain.state = 'hidden'; o.brain.hiddenKind = 'offstage'; o.brain.timer = 1e9; o.brain.frozen = true; }
    }
  };
  const runTask = (id, ch, setup, maxSec = 300) => {
    const before = H.history.length, task = th.tasks.find((t) => t.id === id);
    iso([ch]); ch.brain.endTask?.(); ch.brain.state = 'idle'; ch.brain.hiddenKind = null; ch.brain.timer = 0.1; ch.holdItem(null);
    setup?.();
    const began = ch.brain.begin(task);
    let t = 0, maxSpeedRatio = 0;
    const started = () => H.history.slice(before).some((h) => h.id === 'daily:' + id);
    for (; t < maxSec * 20; t++) {
      mw.advance(0.05);
      if (id === 'woodRun' && ch.brain.scripted === 'daily:woodRun' && ch.brain.state === 'travel') maxSpeedRatio = Math.max(maxSpeedRatio, ch.speed / ch.pace());
      if (started()) break;
      const live = H.runs.some((r) => r.def.id === 'daily:' + id);
      if (!live && !ch.brain.task && t > 200) break; // task rejected/skipped before any routine could start
    }
    const hist = H.history.slice(before).filter((h) => h.id === 'daily:' + id);
    const events = (h, name) => (h?.conservation.objects || []).filter((o) => o.name === name).map((o) => o.events.map((e) => e.event));
    return {
      id, began, secs: +(t * 0.05).toFixed(1), maxSpeedRatio, taskAfter: ch.brain.task?.id || null, itemAfter: ch.item?.userData?.propName || ch.item?.name || null,
      runs: hist.map((h) => ({ id: h.id, reason: h.reason, ok: h.ok, dur: h.dur, props: h.conservation.props, items: h.conservation.items,
        violations: h.conservation.violations, objects: (h.conservation.objects || []).map((o) => ({ name: o.name, origin: o.origin, events: o.events.map((e) => e.event) })) })),
      sackEvents: events(hist[0], 'mail_sack'), bundleEvents: events(hist[0], 'firewood_bundle'),
      toolboxEvents: events(hist[0], 'toolbox'), basketEvents: events(hist[0], 'market_basket'), hammerEvents: events(hist[0], 'hammer'),
    };
  };

  // 1) post round: one real sack from a door, carried over the whole route, returned through the door.
  setNow(11);
  if (H.runs.length) throw new Error('Cannot reset a fixture with inventory in flight');
  // No autonomous errand may claim the fixture's owner during warm-up. iso() releases the chosen actor.
  for (const c of w.characters) { c.brain.endTask?.(); c.holdItem(null); c.brain.frozen = true; }
  const P = th.props.parcels;
  P.stats().parcels.forEach((n, i) => { if (n) P.collectAt(i); });
  for (let i = 0; i < 40 * 20; i++) mw.advance(0.05);
  const otto = w.characters.find((c) => c.name === 'Otto') || w.characters.find((c) => !c.kid);
  if (w.director.state?.vic) w.director.state.vic.postDay = null;
  const d0 = P.stats().delivered;
  const post = runTask('postRound', otto, () => { otto.root.position.set(-8, w.groundY(-8, -2), -2); }, 260);
  post.delivered = P.stats().delivered - d0;
  post.parcels = P.stats().parcels.filter((n) => n > 0).length;

  // 2) wood run: real off-screen fetch past the far gate, same bundle carried home and burned at the fire.
  setNow(11);
  const wch = w.characters.find((c) => !c.kid && c.name !== 'Otto') || w.characters.find((c) => !c.kid);
  const gate = th.gates.find((g) => g.id === 'far');
  const wood = runTask('woodRun', wch, () => { wch.root.position.set(gate.approach.x, w.groundY(gate.approach.x, gate.approach.z + 5), gate.approach.z + 5); }, 250);

  // 3) one real building unit, gear fetched/staged/returned, contribution counted only after return.
  setNow(11);
  const kai = w.characters.find((c) => c.name === 'Kai') || w.characters.find((c) => !c.kid);
  const Pr = th.props.projects;
  const w0 = Pr.state.work + Pr.state.done.length * 100;
  const build = runTask('buildProject', kai, () => { const s = Pr.built[0].site; kai.root.position.set(s.x + 1.0, w.groundY(s.x + 1.0, s.z + 0.5), s.z + 0.5); }, 140);
  build.gained = Pr.state.work + Pr.state.done.length * 100 - w0;
  build.workToday = Pr.workToday();

  // 4) market basket: real stall pickup, physically carried through a real house door.
  setNow(11);
  const mk = w.characters.find((c) => !c.kid && c !== otto && c !== kai) || w.characters.find((c) => !c.kid);
  const market = runTask('marketRun', mk, () => { mk.root.position.set(0, w.groundY(0, -5), -5); }, 120);

  // 5) skate arc: bench pickup, skates on, glide, skates off and returned.
  setNow(11);
  const sk = w.characters[1]; if (sk.skatesOn) sk.setSkates(false);
  const seen = new Set(); let on = false, offAgain = false, glide = 0, abortedReturn = false;
  iso([sk]); sk.root.position.set(-20, w.groundY(-20, -6), -6); sk.brain.state = 'idle'; sk.brain.timer = 0.1;
  const beforeSk = H.history.length;
  const skBegan = sk.brain.begin(th.tasks.find((t) => t.id === 'skateGear'));
  for (let t = 0; t < 180 * 20; t++) {
    mw.advance(0.05); const id = sk.brain.task?.id; if (id) seen.add(id);
    if (!abortedReturn && id === 'skateOff' && sk.brain.state === 'travel') { sk.brain.endTask('stuck'); abortedReturn = true; }
    if (sk.skatesOn) on = true;
    if (id === 'skate' && sk.brain.state === 'travel') glide++;
    if (on && !sk.skatesOn) { offAgain = true; break; }
  }
  const skate = { id: 'skateGear', began: skBegan, seen: [...seen].join('>'), on, offAgain, glide, abortedReturn, itemAfter: sk.item?.userData?.propName || sk.item?.name || null,
    runs: H.history.slice(beforeSk).filter((h) => h.id.startsWith('daily:')).map((h) => ({ id: h.id, reason: h.reason, ok: h.ok, violations: h.conservation.violations })) };

  return { post, wood, build, market, skate, errors: H.errors.slice(-5) };
});

steps.repairs = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world, H = mw.happenings, D = w.director, results = [];
  window.requestAnimationFrame = () => 0; H.setMode('off'); H.stop();
  for (let i = 0; i < 12000 && H.runs.length; i++) w.update(.05);
  for (const task of w.theme.tasks) task.weight = () => 0;
  for (const h of Object.values(D.s.houses)) h.state = 'pristine';
  const actor = w.characters.find((c) => !c.kid);
  for (const c of w.characters) { c.brain.endTask(); c.brain.frozen = c !== actor; c.hidden = c !== actor; c.root.visible = c === actor; c.brain.state = c === actor ? 'idle' : 'hidden'; c.brain.hiddenKind = c === actor ? null : 'offstage'; c.brain.timer = 1e9; }
  for (const index of [0, 1]) {
    const id = 'house_' + index, house = H.geo.houses[index], h = D.s.houses[id];
    actor.brain.endTask(); actor.brain.frozen = false; actor.hidden = false; actor.root.visible = true; actor.brain.hiddenKind = null; actor.brain.state = 'idle';
    if (actor.skatesOn) actor.setSkates(false);
    const spot = H.geo.snap({x:house.door.x + Math.sin(house.yaw) * .9, z:house.door.z + Math.cos(house.yaw) * .9}, 3);
    h.state = 'needs-repair'; h.repairSpot = {...spot,yaw:house.yaw};
    actor.root.position.set(spot.x,w.groundY(spot.x,spot.z),spot.z);
    let atCompletion = null;
    const original = D.completeHouseRepair;
    D.completeHouseRepair = function (key) { const run = H.runs.find((r) => r.def.id === 'daily:repairHouse'); atCompletion = {key,progress:h.repairProgress,inventory:run?.props.length ?? -1}; return original.call(this,key); };
    const before = H.history.length, began = actor.brain.begin(w.theme.tasks.find((t) => t.id === 'repairHouse'));
    for(let i=0;i<22000 && !H.history.slice(before).some((r)=>r.id==='daily:repairHouse');i++) w.update(.05);
    const hist = H.history.slice(before).find((r)=>r.id==='daily:repairHouse');
    D.completeHouseRepair = original;
    results.push({id,began,state:h.state,atCompletion,hist,errors:[...H.errors]});
  }
  return results;
});

const check = (cond, label, detail) => steps.checks.push({ ok: !!cond, label, detail });
steps.checks = [];
const clean = (r) => r.runs.length > 0 && r.runs.every((x) => x.reason === 'done' && x.ok && x.violations.length === 0);
const ev = (a) => (a || []).flat();
check(clean(steps.post) && steps.post.delivered >= 3, 'postRound daily:* done, clean, >=3 parcels', steps.post);
check(ev(steps.post.sackEvents).includes('carry') && ev(steps.post.sackEvents).includes('return'), 'postal sack carried AND returned through a door', steps.post.sackEvents);
check(clean(steps.wood) && ev(steps.wood.bundleEvents).includes('carry') && ev(steps.wood.bundleEvents).includes('transfer'), 'wood bundle fetched, carried, transferred into the fire', steps.wood);
check(steps.wood.maxSpeedRatio > 0 && steps.wood.maxSpeedRatio <= 1.05, 'wood carrier walks at their normal pace, not a speed override', steps.wood);
check(clean(steps.build) && steps.build.gained === 1, 'buildProject: exactly one unit after gear return', steps.build);
check(clean(steps.market) && ev(steps.market.basketEvents).includes('carry') && ev(steps.market.basketEvents).includes('return'), 'market basket carried and delivered through a door', steps.market);
check(steps.skate.began && steps.skate.seen.includes('skate') && steps.skate.offAgain && steps.skate.abortedReturn, 'skate arc completes even after an aborted bench return', steps.skate);
for (const repair of steps.repairs) check(repair.began && repair.state === 'pristine' && repair.atCompletion?.progress >= 180 - 1e-6 && repair.atCompletion?.inventory === 0 && repair.hist?.reason === 'done' && repair.hist?.ok && repair.hist.conservation.violations.length === 0 && repair.errors.length === 0, 'repair ' + repair.id + ': real 180s work and all gear returned before completion', repair);
const pass = steps.checks.every((c) => c.ok) && errors.length === 0;
const report = { pass, base: BASE, errors, steps };
if (OUT) fs.writeFileSync(OUT, JSON.stringify(report, null, 1));
console.log(JSON.stringify({ pass, checks: steps.checks.map((c) => ({ ok: c.ok, label: c.label, detail: c.ok ? undefined : c.detail })), errors, counts: {
  post: { delivered: steps.post.delivered, secs: steps.post.secs, sack: steps.post.sackEvents },
  wood: { secs: steps.wood.secs, bundle: steps.wood.bundleEvents },
  build: { gained: steps.build.gained, secs: steps.build.secs, toolbox: steps.build.toolboxEvents, hammer: steps.build.hammerEvents },
  market: { secs: steps.market.secs, basket: steps.market.basketEvents },
  skate: steps.skate,
} }, null, 1));
await browser.close();
if (pass) console.log('EVERYDAY_PROPS_PASS');
process.exit(pass ? 0 : 1);
