// The social life of the winter town, end to end. Ten simulated minutes of everybody, then each new behaviour forced and watched:
//   a  wildlife wired (cat, birds, a seed top-up)      b  the sky wired (geese, a falling star)
//   c  the postman's round leaves parcels that survive   d  a firewood run carried home in both arms
//   e  a snowball fight with snow in the air and a cheer f  a sled borrowed, dragged and slid
//   g  melt answers to the temperature                  h  the choir at the church lane on a Wednesday evening
//   i  a house with somebody in it smokes               j  no page errors at all
//   node qa/living2.mjs            (needs the local server on :5173)
import assert from 'node:assert/strict';
import { installFixtureDrain } from './_fixture-drain.mjs';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
// post=0 keeps this 30+ simulated-minute logic soak deterministic and fast under SwiftShader; default post=2 is gated by qa/kiosk.mjs and qa/look-check.mjs.
const URL = (process.env.MW_URL || 'http://127.0.0.1:5173/') + '?theme=victorian&sensors=0&live=0&post=0';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage({ viewport: { width: 900, height: 506 } });
await p.addInitScript(installFixtureDrain);
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(m.text().slice(0, 200)); });
// a wall clock the test can set: the weekday matters (the postman, the choir), the hour matters (the round, the seed)
await p.addInitScript(() => {
  const RD = Date;
  window.__now = new RD(2026, 11, 2, 12, 0, 0).getTime();                       // Wednesday, noon
  window.__setNow = (y, mo, d, h, mi) => { window.__now = new RD(y, mo, d, h, mi, 0).getTime(); };
  class FakeDate extends RD { constructor(...a) { if (a.length) super(...a); else super(window.__now); } static now() { return window.__now; } }
  window.Date = FakeDate;
});
await p.goto(URL, { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length >= 12, null, { timeout: 120000 });

// ---- 0. ten simulated minutes at 0.05 (Wednesday noon) + 4 unforced minutes on Friday 15:00 (sleds ritual): the town runs itself (no forcing)
const sim = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme, st = (o) => (typeof o.stats === 'function' ? o.stats() : o.stats);
  w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 });
  const seen = new Set();
  for (let i = 0; i < 20 * 600; i++) {
    w.update(0.05);
    if (i % 20) continue;
    for (const c of w.characters) if (c.brain.task?.id) seen.add(c.brain.task.id);
  }
  // Friday afternoon (15:40, squarely inside the 15:30-16:30 sleds ritual window): must organically drive kids to pick sledRun without forcing
  window.__setNow(2026, 11, 4, 15, 40);
  const fridaySledders = new Set();
  for (let i = 0; i < 20 * 240; i++) {
    w.update(0.05);
    if (i % 20) continue;
    for (const c of w.characters) if (c.brain.task?.id === 'sledRun') { seen.add('sledRun'); fridaySledders.add(c.name); }
  }
  window.__setNow(2026, 11, 2, 12, 0);
  return { tasks: [...seen].sort(), fridaySledders: [...fridaySledders], hasStaticSled: th.tasks.some((t) => t.id === 'sled'), sledsClearOfBaked: th.props.sleds.every((s) => (th.spots.sledSpot || []).every((b) => Math.hypot(s.home.x - b.x, s.home.z - b.z) > 6)), parcels: st(th.props.parcels), wild: { ...st(th.props.wildlife) }, sky: { ...st(th.props.sky) } };
});
console.log('sim', JSON.stringify(sim));
assert.ok(sim.tasks.length >= 8, 'the town should be doing a spread of things: ' + sim.tasks.join(','));
assert.equal(sim.hasStaticSled, false, 'legacy static sled task must be removed');
assert.ok(sim.tasks.includes('sledRun') && sim.fridaySledders.length >= 1, 'Friday ritual must organically drive sledRun in unforced soak: ' + JSON.stringify({ fridaySledders: sim.fridaySledders }));
assert.equal(sim.sledsClearOfBaked, true, 'live sleds must not duplicate the baked plate sleds at spots.sledSpot');

// ---- a. the wild life is wired: a cat, birds, and bird-feeding itself tops up the feeder (not a decoupled clock timer)
const wild = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme, P = th.props, W = P.wildlife, st = (o) => (typeof o.stats === 'function' ? o.stats() : o.stats);
  window.__mwDrain();
  const t0 = { w: typeof W?.update, s: typeof P.sky?.update };
  // Drain seed completely, set clock to 07:40 without Nana feeding -> clock alone must NOT silently add 4 h of seed
  for (let i = 0; i < 10; i++) W.update(3600, w.env);
  window.__setNow(2026, 11, 2, 7, 40); w.setTimeMode('day'); w.director.nextEventIn = 1e9;
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.state = 'idle'; c.brain.timer = 1e9; c.brain.frozen = true; }
  for (let i = 0; i < 40; i++) w.update(0.05);
  const clockOnly = +st(W).seedHours.toFixed(2);
  // Now Nana actually performs bird-feeding -> seedHours must rise
  const nana = w.characters.find((c) => c.name === 'Nana') || w.characters[0];
  const bf = th.tasks.find((t) => t.id === 'bird-feeding');
  const fs = th.spots.birdFeeder[0];
  nana.hidden = false; nana.root.visible = true; nana.brain.hiddenKind = null; nana.brain.frozen = false;
  nana.root.position.set(fs.x + 1.2, w.groundY(fs.x, fs.z), fs.z);
  const beganFeed = nana.brain.begin(bf);
  for (let i = 0; i < 20 * 25 && st(W).seedHours < 3; i++) w.update(0.05);
  const afterFeed = +st(W).seedHours.toFixed(2);
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.frozen = false; c.brain.timer = 0.2; }
  window.__setNow(2026, 11, 2, 12, 0);
  const a = { ...st(W) }; W.addSeed(3); const b = { ...st(W) };
  return { ...t0, clockOnly, beganFeed, afterFeed, a, b };
});
console.log('wildlife', JSON.stringify(wild));
assert.equal(wild.w, 'function', 'the theme must expose the wildlife');
assert.equal(typeof wild.a.catPresent, 'boolean');
assert.equal(typeof wild.a.seedHours, 'number');
assert.equal(wild.clockOnly, 0, `fixed 07:40 clock alone must not top up seed without bird-feeding (${wild.clockOnly})`);
assert.ok(wild.beganFeed && wild.afterFeed >= 3.5, `bird-feeding must call wildlife.addSeed() (began=${wild.beganFeed}, seed=${wild.afterFeed})`);
assert.ok(wild.b.seedHours >= 3, `addSeed(3) must top the feeder up (seedHours ${wild.b.seedHours})`);
// the cat is not a villager sitting down: five minutes of the real town and its body never enters a wall, a fence or a bench (soft ones included)
const catRun = await p.evaluate(() => {
  const w = window.__mw.world, W = w.theme.props.wildlife, R = 0.12; w.setTimeMode('day');
  // the cat's sits last 60-180 s and its perches are drawn from Math.random: unseeded, a 5-minute window occasionally holds under 200 moving frames
  // (measured over 34 seeds: min 325, one unseeded outlier at 159). Seeded, the same code scores the same on every run.
  let rs = 7 * 2654435761 >>> 0 || 1; Math.random = () => { rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; return ((rs >>> 0) % 1e9) / 1e9; };
  const inside = (x, z) => w.obstacles.some((o) => (o.type === 'circle' ? Math.hypot(x - o.x, z - o.z) < o.r + R : x > o.x0 - R && x < o.x1 + R && z > o.z0 - R && z < o.z1 + R));
  let framesIn = 0, moved = 0, maxStep = 0, px = null, pz = null;
  for (let i = 0; i < 20 * 300; i++) {
    w.update(0.05); const s = W.stats;
    if (inside(s.catX, s.catZ)) framesIn++;
    if (px != null) { const d = Math.hypot(s.catX - px, s.catZ - pz); if (d > 0.001) moved++; if (d > maxStep) maxStep = d; }
    px = s.catX; pz = s.catZ;
  }
  return { framesIn, moved, maxStep: +maxStep.toFixed(3) };
});
console.log('cat', JSON.stringify(catRun));
assert.equal(catRun.framesIn, 0, 'the cat never stands inside a bench, a fence or a house: ' + JSON.stringify(catRun));
assert.ok(catRun.maxStep < 0.2, `the cat walks and trots, it never jumps (max step ${catRun.maxStep} m in 50 ms)`);
assert.ok(catRun.moved > 200, `the cat moves about in five minutes (${catRun.moved} moving frames)`);

// ---- b. the sky is wired: geese can be called across, a star can be made to fall
const sky = await p.evaluate(() => {
  const w = window.__mw.world, S = w.theme.props.sky, st = (o) => (typeof o.stats === 'function' ? o.stats() : o.stats);
  const t0 = typeof S.update;
  S.forceGeese(); for (let i = 0; i < 3; i++) w.update(0.05);
  const g = { ...st(S) };
  S.forceStar(); for (let i = 0; i < 3; i++) w.update(0.05);
  const s = { ...st(S) };
  return { t0, g, s };
});
console.log('sky', JSON.stringify(sky));
assert.equal(sky.t0, 'function', 'the theme must expose the sky');
assert.ok(sky.g.geeseSeen >= 1 && sky.g.geeseActive >= 1, 'forceGeese should put a line of geese over the town: ' + JSON.stringify(sky.g));
assert.ok(sky.s.starActive >= 1, 'forceStar should set a star falling: ' + JSON.stringify(sky.s));
// and the falling star is something you can SEE: the same night frame with and without the streak differs in a visible dash high in the frame
const starPx = await p.evaluate(() => {
  const w = window.__mw.world, S = w.theme.props.sky; w.setTimeMode('night');
  for (let i = 0; i < 40; i++) w.update(0.05);
  let mesh = null; w.scene.traverse((o) => { if (o.userData?.mw === 'star') mesh = o; });
  S.forceStar(); for (let i = 0; i < 5; i++) w.update(0.05);
  const cv = w.renderer.domElement, W = cv.width, H = cv.height;
  const grab = () => { w.render(); const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.drawImage(cv, 0, 0); return g.getImageData(0, 0, W, H).data; };
  const on = grab(); mesh.visible = false; const off = grab(); mesh.visible = true;
  let n = 0, strong = 0, maxY = 0;
  for (let k = 0; k < on.length; k += 4) { const d = on[k] - off[k] + on[k + 1] - off[k + 1] + on[k + 2] - off[k + 2]; if (d > 24) { n++; if (d > 120) strong++; maxY = Math.max(maxY, Math.floor(k / 4 / W)); } }
  for (let i = 0; i < 20; i++) w.update(0.05);
  return { n, strong, bottom: +(maxY / H).toFixed(3) };
});
console.log('starPixels', JSON.stringify(starPx));
assert.ok(starPx.n >= 25 && starPx.strong >= 10, 'the falling star must draw a visible streak: ' + JSON.stringify(starPx));
assert.ok(starPx.bottom < 0.16, 'the streak stays in the top of the frame: ' + JSON.stringify(starPx));

// ---- c. the postman: a parcel on a doorstep that stays put until somebody takes it in
const post = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme, P = th.props;
  window.__mwDrain();
  window.__setNow(2026, 11, 2, 12, 0); w.setTimeMode('day'); w.director.nextEventIn = 1e9;   // no gust or visitor in the middle of the round
  w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 });
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.react = null; c.brain.forceNext = null; c.brain.post = null; c.brain.state = 'idle'; c.brain.timer = 12; c.hidden = false; c.root.visible = true; c.brain.hiddenKind = null; c.holdItem(null); c.brain.frozen = false; }
  const st0 = P.parcels.stats();
  for (let i = 0; i < st0.parcels.length; i++) if (st0.parcels[i]) P.parcels.collectAt(i);
  for (let t = 0; t < 2400 && P.parcels.stats().parcels.some(Boolean); t++) w.update(0.05); // real recipient fetches, not a timer deleting the meshes
  window.__mwDrain();
  const task = th.tasks.find((t) => t.id === 'postRound');
  const otto = w.characters.find((c) => c.name === 'Otto') || w.characters.find((c) => !c.kid);
  otto.brain.endTask?.(); otto.brain.react = null; otto.brain.forceNext = null; otto.brain.post = null; otto.brain.state = 'idle'; otto.hidden = false; otto.root.visible = true; otto.brain.hiddenKind = null; otto.holdItem(null);
  if (w.director.state?.vic) w.director.state.vic.postDay = null;
  otto.root.position.set(-8, w.groundY(-8, -2), -2);
  otto.brain.timer = 0.01;
  const began = otto.brain.begin(task);
  const start = P.parcels.stats().delivered;
  let t = 0, left = false, away = false; const doors = new Set();
  for (; t < 240 * 20; t++) {
    w.update(0.05);
    P.parcels.stats().parcels.forEach((n, i) => { if (n > 0) doors.add(i); });
    if (P.parcels.stats().delivered > start) left = true;
    if (otto.brain.task?.id === 'postLeave' || (left && otto.hidden)) { away = true; break; }
  }
  const st = P.parcels.stats(), ndoors = P.parcels.stats().delivered - start;
  w.director.save?.();
  const door = st.parcels.findIndex((n) => n > 0);
  const persisted = (w.director.state.vic.parcels || []).length;         // the doorstep list is written into the saved state
  const parcelUuid = P.parcels.parcelAt(door)?.mesh.uuid;
  P.parcels.collectAt(door);
  let t2 = 0;
  for (; t2 < 120 * 20; t2++) { w.update(0.05); if (!P.parcels.stats().parcels[door]) break; }
  const gone = !P.parcels.stats().parcels[door], after = +(t2 * 0.05).toFixed(1);
  const physicalReturn = P.happenings.history.some((h) => h.id === 'daily:collectParcel' && h.ok && h.conservation.objects.some((o) => o.uuid === parcelUuid && o.events.some((e) => e.event === 'return')));
  window.__mwDrain();
  for (const c of w.characters) c.brain.endTask?.();
  return { began, left, away, ndoors, doors: [...doors], secs: +(t * 0.05).toFixed(1), st, door, gone, after, persisted, physicalReturn };
});
console.log('post', JSON.stringify(post));
assert.ok(post.began, 'the postman must be able to start his round');
assert.ok(post.left && post.door >= 0, 'the round should leave a parcel on a doorstep: ' + JSON.stringify(post.st));
assert.ok(post.persisted >= 1, 'a parcel left out must be written into the saved town state');
assert.ok(post.gone && post.physicalReturn && post.after >= 1 && post.after < 120, `the SAME parcel must be fetched and carried through a real door within a bounded route (gone=${post.gone}, physical=${post.physicalReturn}, after=${post.after}s)`);
assert.ok(post.ndoors >= 3 && post.doors.length >= 3, `the round visits several doors (${post.ndoors} parcels at ${post.doors})`);
assert.ok(post.away, 'after the round the postman leaves up the lane');
// a real reload, straight away and with no save from the test: the parcels still on the steps come back where they were
const before = await p.evaluate(() => { const w = window.__mw.world; return w.theme.props.parcels.stats().parcels.map((n, i) => (n ? i : -1)).filter((i) => i >= 0); });
await p.reload({ waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length >= 12, null, { timeout: 120000 });
const afterReload = await p.evaluate(() => (window.__mw.world.update(0.05), window.__mw.world.theme.props.parcels.stats()).parcels.map((n, i) => (n ? i : -1)).filter((i) => i >= 0));
console.log('reload', JSON.stringify({ before, afterReload }));
assert.ok(before.length >= 1, 'parcels should still be out before the reload');
assert.deepEqual(afterReload, before, 'the parcels on the doorsteps survive a page reload');
// the round was today's: after the reload the postman does not set off on a second one (and tomorrow he would)
const once = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme, task = th.tasks.find((t) => t.id === 'postRound');
  const otto = w.characters.find((c) => c.name === 'Otto') || w.characters.find((c) => !c.kid);
  otto.hidden = false; otto.root.visible = true; otto.brain.state = 'idle';
  window.__setNow(2026, 11, 2, 10, 0); w.setTimeMode('day'); const today = task.weight(otto.brain.ctx(), w);
  window.__setNow(2026, 11, 3, 10, 0); const tomorrow = task.weight(otto.brain.ctx(), w);
  window.__setNow(2026, 11, 2, 12, 0);
  return { today, tomorrow, postDay: w.director.state.vic?.postDay ?? null };
});
console.log('postOnce', JSON.stringify(once));
assert.equal(once.today, 0, 'one round a day, remembered across the reload: ' + JSON.stringify(once));
assert.ok(once.tomorrow > 0, 'the next morning there is a round again: ' + JSON.stringify(once));
// and the household takes them in by itself after a while (no test help)
const taken = await p.evaluate(() => { const w = window.__mw.world; let t = 0; for (; t < 400 * 20; t++) { w.update(0.05); if (!w.theme.props.parcels.stats().parcels.some((n) => n > 0)) break; } return +(t * 0.05).toFixed(0); });
console.log('takenIn', taken);
assert.ok(taken < 400, `left-out parcels are taken in after a plausible while (still out after ${taken}s)`);

// ---- d. the firewood run: out past the gate, back with an armful, set down at the door
const wood = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme;
  window.__mwDrain();
  window.__setNow(2026, 11, 2, 11, 0); w.setTimeMode('day'); w.director.nextEventIn = 1e9;
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.react = null; c.brain.forceNext = null; c.brain.state = 'idle'; c.brain.timer = 6; c.hidden = false; c.root.visible = true; c.brain.hiddenKind = null; c.holdItem(null); c.brain.frozen = false; }
  const task = th.tasks.find((t) => t.id === 'woodRun');
  const ch = w.characters.find((c) => !c.kid && c.name !== 'Otto') || w.characters.find((c) => !c.kid);
  const gate = th.gates.find((g) => g.id === 'far');
  ch.root.position.set(gate.approach.x, w.groundY(gate.approach.x, gate.approach.z), gate.approach.z + 5);
  ch.brain.timer = 0.01;
  const began = ch.brain.begin(task);
  let itemFrames = 0, hid = false, t = 0, done = false, back = null, maxStep = 0, px = null;
  for (; t < 250 * 20; t++) {
    w.update(0.05);
    if ((ch.brain.task?.id === 'woodRun' || ch.brain.scripted === 'daily:woodRun') && ch.item) itemFrames++;
    if (ch.hidden) { hid = true; px = null; }
    else if (hid) {
      if (!back) back = { x: ch.x, z: ch.z, gate: +Math.hypot(ch.x - gate.edge.x, ch.z - gate.edge.z).toFixed(2) };
      if (px) maxStep = Math.max(maxStep, Math.hypot(ch.x - px.x, ch.z - px.z));
      px = { x: ch.x, z: ch.z };
    }
    if (!ch.brain.task && !ch.brain.scripted && t > 40) { done = true; break; }
  }
  return { began, itemFrames, hid, done, back, maxStep: +maxStep.toFixed(2), secs: +(t * 0.05).toFixed(1), name: ch.name, taskId: ch.brain.task?.id || null };
});
console.log('wood', JSON.stringify(wood));
assert.ok(wood.began, 'the wood run must start');
assert.ok(wood.hid, 'the woodpile trip is made out of the frame (hidden while gathering)');
assert.ok(wood.itemFrames > 0, `the log bundle must be carried while it is the wood run (saw ${wood.itemFrames} frames)`);
assert.ok(wood.done, `the run should finish at the door (still ${wood.taskId} after ${wood.secs}s)`);
assert.ok(wood.back && wood.back.gate < 3, 'the wood comes back in through the gate it went out by: ' + JSON.stringify(wood.back));
assert.ok(wood.maxStep < 0.5, `the walk home is a walk, no jumps (max step ${wood.maxStep} m in 50 ms)`);

// ---- e. a snowball fight: snow in the air (puffs with gravity), a duck or a hit, and a cheer at the end
const fight = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme;
  window.__mwDrain();
  w.director.nextEventIn = 1e9;
  const shedSt = th.props.setpieces?.state; if (shedSt) shedSt.nextBlow = w.t + 1e6;
  let calls = 0;
  const orig = w.fx.puff.bind(w.fx);
  w.fx.puff = (x, y, z, o = {}) => { if (o.tag === 'snowball') calls++; return orig(x, y, z, o); };
  w._later = [];
  if (shedSt?.anim) shedSt.anim = null;
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.forceNext = null; c.brain.revenge = null; if (c.skatesOn) c.setSkates(false); c.brain.state = 'idle'; c.brain.timer = 1e9; c.hidden = false; c.root.visible = true; c.brain.hiddenKind = null; c.holdItem(null); c.brain.frozen = true; }
  const kids = w.characters.filter((c) => c.kid).slice(0, 2), [A, B] = kids;
  A.brain.frozen = false; B.brain.frozen = false;
  A.root.position.set(-3, w.groundY(-3, 4), 4); B.root.position.set(3, w.groundY(3, 5), 5);
  A.brain.timer = 0.01; B.brain.timer = 0.01;
  const task = th.tasks.find((t) => t.id === 'snowball');
  A.brain.forceTarget = B;                                                 // a pair, not whoever happens to be nearest
  const began = A.brain.begin(task);
  A.brain.forceTarget = null;
  let cheerA = false, cheerB = false, dodges = 0, hits = 0, t = 0, throws = 0;
  for (; t < 70 * 20; t++) {
    w.update(0.05);
    if (A.pose === 'cheer') cheerA = true;
    if (B.pose === 'cheer') cheerB = true;
    if (B.brain.st?.dodgeT > 0) dodges++;
    if (B.brain.st?.hitT > 0) hits++;
    if (A.brain.st?.throws != null) throws = A.brain.st.throws;
    if (!A.brain.task && t > 40) break;
  }
  const endedA = !A.brain.task, endedB = B.brain.task?.id !== 'snowballPartner';
  w.fx.puff = orig;
  for (const c of w.characters) c.brain.endTask?.();
  return { began, calls, cheerA, cheerB, endedA, endedB, throws, dodges: dodges > 0, hits: hits > 0, paired: !!A.brain.lastTask };
});
console.log('fight', JSON.stringify(fight));
assert.ok(fight.began, 'the pair task must start with two kids');
assert.ok(fight.calls >= 6, `the thrown snow must be visible in the air (${fight.calls} puffs)`);
assert.ok(fight.cheerA && fight.cheerB, 'both of them end with a cheer: ' + JSON.stringify(fight));
assert.ok(fight.endedA && fight.endedB, 'both of them finish the fight');
assert.ok(fight.throws >= 4 && fight.throws <= 8, `four to eight throws (${fight.throws})`);
assert.ok(fight.dodges || fight.hits, 'the target should duck or be hit at least once');

// ---- f. a sled: borrowed (the prop leaves the snow), dragged, then a real glide
const sled = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme, P = th.props; w.director.nextEventIn = 1e9;
  window.__mwDrain();
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.state = 'idle'; c.brain.timer = 6; c.hidden = false; c.root.visible = true; c.brain.hiddenKind = null; c.holdItem(null); c.brain.frozen = false; }
  const R = 0.25, solid = (x, z) => !w.free({ x, z }) || w.obstacles.some((o) => (o.type === 'circle' ? Math.hypot(x - o.x, z - o.z) < o.r + R : x > o.x0 - R && x < o.x1 + R && z > o.z0 - R && z < o.z1 + R));   // benches count: a sled is not someone sitting down
  const kid = w.characters.find((c) => c.kid && c.name !== 'Pip') || w.characters.find((c) => c.kid);
  kid.root.position.set(9, w.groundY(9, 6), 6); kid.brain.timer = 0.01;
  const task = th.tasks.find((t) => t.id === 'sledRun');
  const began = kid.brain.begin(task);
  let hiddenSled = false, glideFrames = 0, maxSpeed = 0, t = 0, done = false, blocked = 0;
  let px = kid.x, pz = kid.z;
  for (; t < 120 * 20; t++) {
    w.update(0.05);
    if (P.sleds.some((s) => s.by === kid && s.group.visible === false)) hiddenSled = true;
    if (kid.brain.task?.id === 'sledRun' && kid.brain.st?.gdur) {
      glideFrames++;
      for (let k = 0; k <= 5; k++) if (solid(px + (kid.x - px) * k / 5, pz + (kid.z - pz) * k / 5)) { blocked++; break; }   // the drawn frame AND the stretch since the last one
      const sp = Math.hypot(kid.x - px, kid.z - pz) / 0.05; if (sp > maxSpeed) maxSpeed = sp;
    }
    px = kid.x; pz = kid.z;
    if (!kid.brain.task && t > 40) { done = true; break; }
  }
  const handBack = P.sleds.some((s) => s.group.visible && s.by === null);
  const leftClear = P.sleds.every((s) => !s.group.visible || !solid(s.x, s.z));
  for (const c of w.characters) c.brain.endTask?.();
  // two children at once: never the same sled; a third finds none free
  const kids = w.characters.filter((c) => c.kid).slice(0, 3);
  for (const c of w.characters) if (!kids.includes(c)) { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; }   // bystanders offstage: no stray snowball ends the run
  kids.forEach((c, i) => { c.root.position.set(6 + i * 1.5, w.groundY(6, 6), 6); c.brain.timer = 0.01; });
  const got = kids.map((c) => (c.brain.begin(task) ? c.brain.sled?.sled : null));
  const two = got[0] && got[1] && got[0] !== got[1] && got[0].by === kids[0] && got[1].by === kids[1], third = !got[2];
  // an interrupted run puts the sled back: before pick-up it simply stays where it is, after pick-up it is set down on clear snow
  const s1 = got[1], at1 = s1 && { x: s1.x, z: s1.z }; kids[1].brain.endTask();
  const untouched = !!s1 && s1.by === null && s1.group.visible && s1.x === at1.x && s1.z === at1.z;
  let carried = false, why = null;
  const endT = kids[0].brain.endTask.bind(kids[0].brain), reT = kids[0].brain.reactTo.bind(kids[0].brain);
  kids[0].brain.endTask = () => { why ??= { end: kids[0].brain.task?.id, st: kids[0].brain.state, stuckT: +(kids[0].brain.stuckT || 0).toFixed(1), at: [+kids[0].x.toFixed(1), +kids[0].z.toFixed(1)] }; return endT(); };
  kids[0].brain.reactTo = (ty, o) => { why ??= { react: ty }; return reT(ty, o); };
  for (let t = 0; t < 60 * 20 && !carried; t++) { w.update(0.05); carried = !!got[0] && got[0].by === kids[0] && !got[0].group.visible; }
  delete kids[0].brain.endTask; delete kids[0].brain.reactTo;
  kids[0].brain.reactTo('quake');
  const dropped = !!got[0] && got[0].by === null && got[0].group.visible && !solid(got[0].x, got[0].z) && !kids[0].item;
  for (const c of w.characters) { c.brain.endTask?.(); if (c.brain.hiddenKind === 'offstage') { c.hidden = false; c.root.visible = true; c.brain.state = 'idle'; c.brain.hiddenKind = null; c.brain.timer = 1; } }
  return { began, hiddenSled, glideFrames, blocked, maxSpeed: +maxSpeed.toFixed(1), done, handBack, leftClear, two, third, untouched, carried, dropped, why };
});
console.log('sled', JSON.stringify(sled));
assert.ok(sled.began, 'a kid must be able to borrow a sled');
assert.ok(sled.hiddenSled, 'the sled prop must leave the snow while it is carried');
assert.ok(sled.glideFrames > 0 && sled.maxSpeed > 5, `the glide must move the child fast (max ${sled.maxSpeed} m/s)`);
assert.equal(sled.blocked, 0, 'the slide never runs through a bench, a fence or a house');
assert.ok(sled.done && sled.handBack, 'the sled goes back into the snow where the last slide stopped');
assert.ok(sled.leftClear, 'a sled is never left inside a bench or a fence');
assert.ok(sled.two && sled.third, 'two children never take the same sled, and a third waits: ' + JSON.stringify(sled));
assert.ok(sled.untouched, 'a run given up before the pick-up leaves the sled where it was, free again');
assert.ok(sled.carried && sled.dropped, 'a run interrupted while dragging sets the sled down on clear snow, free again: ' + JSON.stringify(sled));

// ---- g. melt answers to the temperature (and no live weather is the neutral rate)
const melt = await p.evaluate(() => {
  const w = window.__mw.world, P = w.theme.props, f = P.folk[0], sm = f.sm;
  const rates = { cold: P.meltRateFor(-10), mid: P.meltRateFor(0), warm: P.meltRateFor(10), none: P.meltRateFor(null) };
  const measure = (tempC) => {
    w.tempC = tempC; sm.setStage(1); sm.melt();
    for (let i = 0; i < 80; i++) { sm.rate = P.meltRateFor(w.tempC); sm.update(0.05); }
    return +sm.parts[0].grow.toFixed(3);
  };
  const cold = measure(-10), warm = measure(6);
  w.tempC = null; sm.setStage(0); sm.melt();
  return { rates, cold, warm };
});
console.log('melt', JSON.stringify(melt));
assert.equal(melt.rates.cold, 0.6); assert.equal(melt.rates.warm, 4); assert.equal(melt.rates.none, 1);
assert.ok(Math.abs(melt.rates.mid - 1.57) < 0.02, 'freezing sits at about 1.57: ' + melt.rates.mid);
assert.ok(melt.warm < melt.cold * 0.7, `a thaw must melt visibly faster (cold ${melt.cold} vs warm ${melt.warm})`);

// ---- h. the choir: Wednesday evening, the lane in front of the church, a handful of them standing together
const choir = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme, P = th.props;
  window.__mwDrain();
  window.__setNow(2026, 11, 2, 18, 45); w.setTimeMode('dusk'); w.director.nextEventIn = 1e9;
  w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.2, wind: 0.1 });
  for (const c of w.characters) { c.brain.endTask?.(); if (c.skatesOn) c.setSkates(false); c.hidden = false; c.root.visible = true; c.brain.state = 'idle'; c.brain.hiddenKind = null; c.brain.timer = 0.1; c.brain.lastTask = null; c.holdItem(null); c.brain.frozen = false; }
  const gate = th.gates.find((g) => g.id === 'far'), names = ['Vera', 'Nana', 'Elsie', 'Bram', 'Otto', 'Hugo'];
  names.forEach((n, i) => {
    const c = w.characters.find((q) => q.name === n); if (!c) return;
    const x = gate.approach.x + (i % 2 ? 0.55 : -0.55), z = gate.approach.z + 5 + i * 1.1;
    c.root.position.set(x, w.groundY(x, z), z);
  });
  const choirTask = th.tasks.find((t) => t.id === 'choir');
  const vera = w.characters.find((c) => c.name === 'Vera');
  const boosted = vera ? choirTask.weight(vera.brain.ctx(), w) : 0;      // the ritual must be what pulls them here
  const outsider = w.characters.find((c) => !names.includes(c.name) && !c.kid), offWeight = outsider ? choirTask.weight(outsider.brain.ctx(), w) : -1;
  window.__setNow(2026, 11, 1, 18, 45); const tuesday = vera ? choirTask.weight(vera.brain.ctx(), w) : -1; window.__setNow(2026, 11, 2, 18, 45);
  const joined = new Set();
  const at = P.choirAt;
  let best = 0, snapshot = [], t = 0; const stay = new Map();
  for (; t < 240 * 20; t++) {
    w.update(0.05);
    if (t % 20) continue;
    const near = w.characters.filter((c) => c.brain.task?.id === 'choir' && c.brain.state === 'perform' && Math.hypot(c.x - at.x, c.z - at.z) < 5);
    for (const c of w.characters) if (c.brain.task?.id === 'choir') joined.add(c.name);
    for (const c of near) stay.set(c.name, (stay.get(c.name) || 0) + 1);
    if (near.length > best) { best = near.length; snapshot = near.map((c) => [c.name, c.brain.state, c.pose]); }
  }
  const singing = snapshot.filter(([, st, pose]) => st === 'perform' && pose !== 'idle');
  return { at, best, boosted: +boosted.toFixed(2), offWeight, tuesday, outsiders: [...joined].filter((n) => !names.includes(n)), snapshot, singing: singing.map((s) => s[0]), stayed: [...stay.values()].filter((n) => n >= 30).length };
});
console.log('choir', JSON.stringify(choir));
assert.ok(choir.boosted >= 1.5, 'the choir ritual must boost the choir task: ' + choir.boosted);
assert.equal(choir.offWeight, 0, 'somebody who is not in the choir never goes to sing');
assert.equal(choir.tuesday, 0, 'there is no choir on a Tuesday evening');
assert.deepEqual(choir.outsiders, [], 'only the choir walks up to the church to sing');
assert.ok(choir.best >= 3, `three or more of the choir should gather at the church lane: ${JSON.stringify(choir.snapshot)} (best ${choir.best})`);
assert.ok(choir.stayed >= 3, `three or more stand there thirty seconds or longer (${choir.stayed})`);
assert.ok(choir.singing.length >= 3, 'they stand singing, not idling: ' + JSON.stringify(choir.snapshot));

// ---- i. a house with somebody in it: its chimney smokes, and only its chimney
const amb = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme;
  window.__mwDrain();
  window.__setNow(2026, 11, 2, 20, 30); w.setTimeMode('dusk'); w.director.nextEventIn = 1e9;
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.react = null; c.brain.forceNext = null; c.brain.state = 'idle'; c.brain.timer = 1e9; c.hidden = false; c.root.visible = true; c.brain.hiddenKind = null; c.holdItem(null); c.brain.frozen = true; }   // everyone else stays out of doors for the whole measurement (frozen prevents waveAtNeighbour->waveBack from clearing timer)
  let n = 0, xs = [];
  const orig = w.fx.puff.bind(w.fx);
  w.fx.puff = (x, y, z, o = {}) => { if (o.tag === 'homeSmoke') { n++; xs.push(+x.toFixed(2)); } return orig(x, y, z, o); };
  for (let t = 0; t < 10 * 20; t++) w.update(0.05);
  const quiet = n;                                                                 // nobody indoors: no home smoke
  const task = th.tasks.find((t) => t.id === 'stepInside');
  const ch = w.characters.find((c) => c.name === 'Hugo');
  ch.root.position.set(th.props.home.x, w.groundY(th.props.home.x, th.props.home.z), th.props.home.z);
  ch.brain.frozen = false; ch.brain.timer = 0.01; ch.brain.begin(task);
  let inside = false, hidden = false;
  for (let t = 0; t < 30 * 20; t++) { w.update(0.05); if (t === 20 * 20) { inside = ch.hidden && ch.brain.hiddenKind === 'home'; hidden = ch.hidden; } }   // a visit lasts 28 s at least: look while it is certainly still on
  w.fx.puff = orig;
  const spread = xs.length ? Math.max(...xs) - Math.min(...xs) : 0;
  return { quiet, smoke: n - quiet, inside, spread: +spread.toFixed(2), hidden };
});
console.log('ambience', JSON.stringify(amb));
assert.ok(amb.inside && amb.hidden, 'the villager should be indoors for this');
assert.equal(amb.quiet, 0, `no house smoke while every door is empty (${amb.quiet} puffs)`);
assert.ok(amb.smoke >= 5, `an occupied house should smoke at its chimney (${amb.smoke} puffs in 30 s)`);
assert.ok(amb.spread < 2.5, `only the occupied house should smoke (chimney x spread ${amb.spread})`);

// ---- i2. a whole street indoors: never more than six houses smoke, and a chimney never gets two plumes at once
const cap = await p.evaluate(() => {
  const w = window.__mw.world, th = w.theme, P = th.props;
  window.__mwDrain();
  window.__setNow(2026, 11, 2, 20, 30); w.setTimeMode('dusk'); w.director.nextEventIn = 1e9;
  const doors = P.houseDoors, people = w.characters.slice(0, Math.min(w.characters.length, doors.length, 10));
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.react = null; c.brain.forceNext = null; c.brain.state = 'idle'; c.brain.timer = 1e9; c.hidden = false; c.root.visible = true; c.brain.hiddenKind = null; c.holdItem(null); c.brain.frozen = true; }
  people.forEach((c, i) => { const d = doors[i]; c.root.position.set(d.x, w.groundY(d.x, d.z), d.z); });
  w.update(0.05);                                                                  // each is seen at their own door...
  people.forEach((c) => { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'home'; c.brain.timer = 1e9; });   // ...and goes in
  const plumes = new Map(), orig = w.fx.puff.bind(w.fx);
  w.fx.puff = (x, y, z, o = {}) => { if (y > 3) { const k = x.toFixed(1) + ',' + z.toFixed(1), e = plumes.get(k) || { home: 0, idle: 0 }; if (o.tag === 'homeSmoke') e.home++; else if (!o.tag) e.idle++; plumes.set(k, e); } return orig(x, y, z, o); };
  let maxOcc = 0;
  for (let t = 0; t < 30 * 20; t++) { w.update(0.05); maxOcc = Math.max(maxOcc, P.occupied().reduce((a, b) => a + b, 0)); }
  w.fx.puff = orig;
  const homes = [...plumes.values()].filter((e) => e.home > 0).length, both = [...plumes.values()].filter((e) => e.home > 0 && e.idle > 0).length;
  for (const c of people) { c.hidden = false; c.root.visible = true; c.brain.state = 'idle'; c.brain.hiddenKind = null; c.brain.timer = 1; }
  return { indoors: people.length, maxOcc, homes, both };
});
console.log('smokeCap', JSON.stringify(cap));
assert.ok(cap.indoors >= 8, 'the check needs more households in than the cap: ' + JSON.stringify(cap));
assert.equal(cap.maxOcc, 6, 'six lit houses at most, and the cap is reached with a full street in: ' + JSON.stringify(cap));
assert.ok(cap.homes >= 4 && cap.homes <= 6, 'between four and six chimneys smoke for the occupied houses (doors can share a chimney): ' + JSON.stringify(cap));
assert.equal(cap.both, 0, 'an occupied house\'s chimney never gets the idle drift on top: ' + JSON.stringify(cap));

// ---- j. nothing threw the whole way through
assert.equal(errs.length, 0, 'page errors: ' + errs.slice(0, 3).join(' | '));
await b.close();
console.log('LIVING2_OK');
console.log('LIVING2_PASS');
