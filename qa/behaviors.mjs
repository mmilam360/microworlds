// Behaviour QA for Victorian town: forces every task in Victorian's task catalog to run and checks it is reachable, completes,
// releases held items, and stays on the street, plus verifies piece-by-piece snowman building.
//   node qa/behaviors.mjs          (needs the local server on :5173)
import assert from 'node:assert/strict';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
await page.addInitScript(() => {
  const RD = Date;
  window.__now = new RD(2026, 11, 2, 11, 0, 0).getTime(); // Wednesday 11:00
  window.__setNow = (y, mo, d, h, mi) => { window.__now = new RD(y, mo, d, h, mi, 0).getTime(); };
  class FakeDate extends RD { constructor(...a) { if (a.length) super(...a); else super(window.__now); } static now() { return window.__now; } }
  window.Date = FakeDate;
});
await page.goto(`${BASE}?sensors=0&live=0&post=0`, { waitUntil: 'load' }); // post=0: deterministic catalog task runner
await page.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });

const res = await page.evaluate(() => {
  const mw = window.__mw, w = mw.world, th = w.theme, P = th.props;
  w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 });
  w.director.nextEventIn = 1e9;
  const shedSt = P.setpieces?.state; if (shedSt) shedSt.nextBlow = 1e9;
  mw.advance(2);

  const adult = w.characters.find((c) => c.name === 'Mara');
  const partner = w.characters.find((c) => c.name === 'Kai');
  const kid = w.characters.find((c) => c.kid);
  const kid2 = w.characters.find((c) => c.kid && c !== kid);
  const otto = w.characters.find((c) => c.name === 'Otto');
  const vera = w.characters.find((c) => c.name === 'Vera');
  const bram = w.characters.find((c) => c.name === 'Bram');

  const iso = (keep) => {
    // End and physically drain outstanding generator-owned errands before this fixture resets
    // brains/visibility. Otherwise the fixture itself hides an active courier mid-return.
    P.happenings.stop();
    for (let i = 0; i < 12000 && P.happenings.runs.length; i++) w.update(0.05);
    if (P.happenings.runs.length) throw new Error('fixture could not drain physical inventory');
    for (const c of w.characters) {
      c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.forceNext = null; c.brain.post = null; c.brain.revenge = null; c.holdItem(null); w.release(c);
      if (keep.includes(c)) { c.hidden = false; c.root.visible = true; c.brain.state = 'idle'; c.brain.hiddenKind = null; c.brain.timer = 1e9; c.brain.frozen = false; }
      else { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; c.brain.frozen = true; }
    }
  };

  // Skip internal-only or chained/sub-step tasks that require an initiator or prior step (covered explicitly in victorian.mjs/living2.mjs)
  // Also skip repairHouse (requires days of aging to trigger; tested in town-growth.mjs)
  const SKIP = new Set(['sleep', 'fetchHat', 'snowPlace', 'postLeave', 'stepInside', 'convalesce', 'bringSoup', 'benchTalk', 'choir', 'repairHouse']);
  const out = [];
  for (const task of th.tasks) {
    if (task.sleep || task.internal || SKIP.has(task.id)) continue;
    const isKidTask = task.id === 'sledRun' || task.id === 'snowball';
    const ch = task.id === 'postRound' ? otto : isKidTask ? kid : adult;
    const pr = isKidTask ? kid2 : partner;
    iso([ch, pr]);
    ch.root.position.set(2, w.groundY(2, -4), -4);
    pr.root.position.set(5, w.groundY(5, -4), -4);
    if (task.id === 'skate' || task.id === 'skateOff') ch.setSkates(true); else if (ch.skatesOn) ch.setSkates(false);
    if (task.id === 'rebuild' && shedSt?.standing) P.setpieces.poke.collapse();
    if (task.id === 'postRound' && w.director.state?.vic) w.director.state.vic.postDay = null;
    if (task.id === 'snowball') ch.brain.forceTarget = pr;
    if (task.id === 'buildProject') { P.projects.state.today = 0; P.projects.state.day = -1; }
    if (task.id === 'snowScoop') { P.folk[0].sm.setStage(0); P.folk[0].by = null; }

    const began = ch.brain.begin(task);
    ch.brain.forceTarget = null;
    let tPerform = null, tDone = null, maxY = 0;
    const win = task.offstage ? 300 : task.errand ? 260 : 140;
    for (let t = 0; t < win; t += 0.05) {
      w.update(0.05);
      maxY = Math.max(maxY, ch.root.position.y);
      const st = ch.brain.state;
      if (tPerform == null && (st === 'perform' || st === 'hidden')) tPerform = +t.toFixed(1);
      // A generator-owned errand can be idle BETWEEN walking legs while still carrying its
      // real load. Require ownership release, not a transient leg boundary, before judging it.
      if (tPerform != null && st === 'idle' && !ch.brain.task && !ch.brain.scripted && !ch.brain.frozen) { tDone = +t.toFixed(1); break; }
    }
    if (ch.skatesOn && task.id !== 'skateOff') ch.setSkates(false);
    out.push({ task: task.id, began, tPerform, tDone, holding: !!ch.item, maxY: +maxY.toFixed(2) });
  }

  // Piece-by-piece snowman progress check (Victorian snowbuild.js)
  for (const fk of P.folk) { fk.sm.setStage(0); fk.by = null; }
  const f = P.folk[0], sm = f.sm;
  iso([adult]); adult.brain.snowSite = null;
  adult.root.position.set(f.x + 1.5, w.groundY(f.x + 1.5, f.z - 1.5), f.z - 1.5);
  for (let t = 0; t < 80 && sm.stage < 2; t += 0.05) {
    if (adult.brain.state === 'idle' && !adult.brain.task) {
      adult.brain.timer = 1e9;
      const next = adult.brain.forceNext || 'snowScoop'; adult.brain.forceNext = null;
      adult.brain.begin(th.tasks.find((x) => x.id === next));
    }
    w.update(0.05);
  }
  return { theme: th.id, tasks: out, snowStage: sm.stage };
});

console.log('theme:', res.theme, 'checked:', res.tasks.length, 'snowStage:', res.snowStage);
for (const r of res.tasks) console.log(JSON.stringify(r));
assert.equal(res.theme, 'victorian');
assert.ok(res.tasks.length >= 20, `expected >= 20 Victorian tasks checked, got ${res.tasks.length}`);
for (const r of res.tasks) {
  assert.ok(r.began, `${r.task}: task did not start`);
  assert.ok(r.tPerform != null, `${r.task}: never reached perform/hidden`);
  assert.ok(r.tDone != null, `${r.task}: never finished`);
  assert.equal(r.holding, false, `${r.task}: still holding item after finishing`);
  assert.ok(r.maxY < 0.8, `${r.task}: character floated (maxY ${r.maxY})`);
}
assert.ok(res.snowStage >= 2, `snowman build should advance stages (got ${res.snowStage})`);
await browser.close();
assert.equal(errors.length, 0, 'console errors: ' + JSON.stringify(errors));
console.log('BEHAVIORS_PASS');
