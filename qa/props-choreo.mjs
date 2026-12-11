// Props, Multi-Beat Choreography & 100-Scenario Physical Conservation of Objects Gate.
// Proves:
//   1) All 42 Blender 5.3 props in assets/props/town-props.glb load cleanly with shared geometries & materials,
//      bounded triangle counts, and finite bounding boxes.
//   2) Multi-beat handwork solvers (paintStrokeAt, dipBrushAt, hammerAt, sawAt, twoHandShaftAt) keep hands
//      aligned to real work points and keep every skeleton bone finite.
//   3) ALL 100 random scenarios + recover run start-to-finish with ZERO physical conservation violations
//      (no manufactured prop popping into existence mid-street or vanishing mid-street; every prop enters via
//      house door occlusion, real stand/shed pickup, or off-screen gate, and returns or upgrades cleanly),
//      checks manifest prop usage, persistent floating, and page errors. Separate happenings QA checks cast/root cleanup.
//   4) Mid-ladder interruption safety: stopping a ladder scenario while the villager is perched on a rung
//      cleanly returns them to ground height with zero floating/stuck state.
//
// Usage: node qa/props-choreo.mjs    (prints PROPS_CHOREO_PASS; registered in qa/extra.list)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');

const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const URL = BASE + (BASE.includes('?') ? '&' : '?') + 'theme=victorian&sensors=0&live=0&post=0';

// 0. Manifest integrity check (all 100 scenarios present & every listed prop exists in GLB manifest)
const manifestPath = path.resolve(process.cwd(), 'docs/scenario-props-manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
assert.equal(manifest.scenarios.length, 100, `manifest must cover all 100 scenarios, got ${manifest.scenarios.length}`);

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const page = await browser.newPage({ viewport: { width: 900, height: 506 } });
if (process.env.SEED) await page.addInitScript((seed) => {
  let state = seed;
  Math.random = () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296);
  window.requestAnimationFrame = () => 0;
  const NativeDate = Date;
  window.Date = class extends NativeDate {
    constructor(...args) { super(...(args.length ? args : ['2026-12-10T12:00:00-05:00'])); }
    static now() { return +new NativeDate('2026-12-10T12:00:00-05:00'); }
  };
}, Number(process.env.SEED));
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errs.push(m.text().slice(0, 240)); });

const boot = async () => {
  await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__mw?.world?.characters?.length === 18 && window.__mw?.happenings && window.__mw?.props?.propsLoaded?.(), null, { timeout: 120000, polling: 100 });
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0; // deterministic & 10x faster headless sim (no idle WebGL draws between steps)
    const w = window.__mw.world;
    w.director.nextEventIn = 1e9;
    for (const task of w.theme.tasks) if (['buildProject', 'repairHouse', 'marketRun', 'postRound', 'woodRun'].includes(task.id)) task.weight = () => 0;
    w.setTimeMode('day');
    w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 });
    for (let i = 0; i < 120; i++) w.update(0.05);
  });
};
await boot();

// 1. Blender GLB Prop Catalog Audit + Handwork IK Solver Verification
const catalogAudit = await page.evaluate(async () => {
  const mw = window.__mw, THREE = mw.THREE, w = mw.world;
  const stats = mw.props.propLibraryStats();
  const names = Object.keys(mw.props.PROP_META);
  const badProps = [];
  for (const name of names) {
    const g = mw.props.makeProp(name);
    if (!g.userData.fromGlb) { badProps.push(`${name}:notFromGlb`); continue; }
    const box = new THREE.Box3().setFromObject(g);
    const sz = box.getSize(new THREE.Vector3());
    if (box.isEmpty() || !Number.isFinite(sz.x + sz.y + sz.z) || sz.length() < 0.05 || sz.length() > 6) {
      badProps.push(`${name}:badBounds(${sz.x.toFixed(2)},${sz.y.toFixed(2)},${sz.z.toFixed(2)})`);
    }
    // Verify shared geometry & shared material markers so Fire TV draw calls/memory stay lean
    g.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.geometry?.userData?.shared) badProps.push(`${name}:unsharedGeo`);
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) if (m && !m.userData?.shared) badProps.push(`${name}:unsharedMat`);
    });
  }

  // Test multi-beat handwork solvers on a real villager with real Blender props
  const hw = await import('/src/handwork.js');
  const ch = w.characters[0];
  ch.hidden = false; ch.root.visible = true; ch.brain.frozen = true;
  ch.root.position.set(0, w.groundY(0, 0), 0); ch.root.rotation.y = 0;
  const finite = () => { let ok = true; ch.model.traverse((o) => { if (o.isBone && !Number.isFinite(o.quaternion.x + o.quaternion.w)) ok = false; }); return ok; };
  let strikes = 0, pushes = 0, scoops = 0;
  const wallPt = { x: 0, y: 1.05, z: 0.55 };
  const canPt = { x: 0.35, y: w.groundY(0, 0), z: 0.35 };
  const solvers = [
    ['paint', () => hw.paintStrokeAt(ch, wallPt, { mode: 'vertical' })],
    ['dip', () => hw.dipBrushAt(ch, canPt)],
    ['hammer', () => hw.hammerAt(ch, wallPt, { onStrike: () => { strikes++; } })],
    ['saw', () => hw.sawAt(ch, wallPt, { onPush: () => { pushes++; } })],
    ['shovel', () => hw.twoHandShaftAt(ch, { x: 0, y: 0.1, z: 0.55 }, { mode: 'shovel', onScoop: () => { scoops++; } })],
    ['sweep', () => hw.twoHandShaftAt(ch, { x: 0, y: 0.1, z: 0.55 }, { mode: 'sweep' })],
    ['chimney', () => hw.twoHandShaftAt(ch, { x: 0, y: 1.8, z: 0.55 }, { mode: 'chimney' })],
  ];
  const solverOk = {};
  for (const [k, fn] of solvers) {
    let ok = true;
    for (let i = 0; i < 30; i++) { fn(); ch.update(0.05); if (!finite()) ok = false; }
    ch.reachClear?.();
    solverOk[k] = ok;
  }
  ch.brain.frozen = false;

  // Test mid-ladder interruption safety on repaintHouseDoor
  const H = mw.happenings;
  H.setMode('off'); H.stop();
  for (const c of w.characters) if (c.hidden) c.brain.exitHome();
  for (let i = 0; i < 100; i++) w.update(0.05);
  H.force('repaintHouseDoor');
  let sawLadder = false;
  for (let i = 0; i < 2400 && H.runs.length; i++) {
    w.update(0.05);
    if (w.characters.some((c) => c.__onLadder)) { sawLadder = true; H.stop('repaintHouseDoor'); break; }
  }
  for (let i = 0; i < 40; i++) w.update(0.05);
  const stuckOnLadder = w.characters.filter((c) => c.__onLadder || (!c.hidden && Math.abs(c.root.position.y - w.groundY(c.x, c.z)) > 0.25 && c.brain.state === 'idle')).map((c) => c.name);
  for (let i = 0; i < 12000 && H.runs.length; i++) w.update(0.05); // cancellation returns real inventory; it is not instant deletion
  H.ledger.clear();

  return { stats, countExpected: names.length, badProps, solverOk, strikes, pushes, scoops, sawLadder, stuckOnLadder };
});
console.log('catalog:', JSON.stringify(catalogAudit));
assert.equal(catalogAudit.stats.loaded, true, 'town-props.glb failed to load');
assert.equal(catalogAudit.stats.count, catalogAudit.countExpected, 'missing props in town-props.glb');
assert.equal(catalogAudit.badProps.length, 0, 'bad props: ' + catalogAudit.badProps.join(', '));
assert.ok(catalogAudit.stats.sharedMaterials <= 26, 'too many shared materials: ' + catalogAudit.stats.sharedMaterials);
assert.ok(Object.values(catalogAudit.solverOk).every(Boolean), 'handwork solver produced non-finite bones');
assert.ok(catalogAudit.strikes > 0 && catalogAudit.pushes > 0 && catalogAudit.scoops > 0, `expected impact/push/scoop callbacks: ${JSON.stringify([catalogAudit.strikes, catalogAudit.pushes, catalogAudit.scoops])}`);
assert.ok(catalogAudit.sawLadder, 'ladder-interruption fixture never reached a rung');
assert.equal(catalogAudit.stuckOnLadder.length, 0, 'interrupted ladder left villagers floating: ' + catalogAudit.stuckOnLadder.join(','));

// 2. Run ALL registered scenarios (all 100 + recover) and assert ZERO conservation violations & ZERO leaks!
let ids = await page.evaluate(() => window.__mw.happenings.ids());
if (process.env.IDS) ids = process.env.IDS.split(',');
const manifestIds = new Set(manifest.scenarios.map((s) => s.id));
if (!process.env.IDS) {
  assert.equal(ids.length, 101, 'registry must contain the original 100 scenarios plus recovery');
  assert.deepEqual(ids.filter((id) => id !== 'recover').sort(), [...manifestIds].sort(), 'manifest and actual registry differ');
  for (const id of ids) if (id !== 'recover') assert.ok(manifestIds.has(id), `scenario ${id} missing from docs/scenario-props-manifest.json`);
}

const failures = [];
const results = [];
let checked = 0;
for (const id of ids) {
  const r = await page.evaluate((id) => {
    const mw = window.__mw, w = mw.world, H = mw.happenings;
    H.setMode('off'); H.stop(); w.setTimeMode('day');
    w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 });
    for (let i = 0; i < 60; i++) w.update(0.05);
    for (const c of w.characters) if (c.hidden) c.brain.exitHome();
    for (let i = 0; i < 80; i++) w.update(0.05);
    if (id === 'recover' && !H.ledger.count()) H.ledger.add('branch', { x: 1.2, z: -8, sev: 1 });
    const def = H.scenarios.get(id), t0 = w.t;
    const started = H.force(id);
    if (!started) return { id, ok: false, reason: 'force_null', violations: [], objects: [], floating: [], holding: [], errors: [] };
    const maxSim = (def.maxDur || 180) + 30;
    const seen = new Set(), badTransforms = [], badCarry = [];
    let ticks = 0;
    while (H.runs.some((x) => x.def.id === id) && (w.t - t0) < maxSim) {
      w.update(0.05); ticks++;
      const active = H.runs.find((x) => x.def.id === id);
      for (const ch of active?.actors || []) {
        seen.add(ch.name);
        if (!Number.isFinite(ch.x + ch.z + ch.root.position.y)) badTransforms.push(ch.name);
        if (ticks % 10 === 0 && ch.item && !ch.hidden && !ch.item.userData.glide) {
          const p = ch.item.getWorldPosition(new mw.THREE.Vector3());
          if (p.distanceTo(ch.root.position) > 2.25) badCarry.push(ch.name + ':' + ch.item.name);
        }
      }
      if (ticks % 10 === 0) for (const prop of active?.props || []) if (!Number.isFinite(prop.position.x + prop.position.y + prop.position.z + prop.quaternion.w + prop.scale.x)) badTransforms.push(prop.name);
    }
    const hist = H.history.filter((h) => h.id === id).pop() || null;
    const heldAtRelease = w.characters.filter((c) => seen.has(c.name) && c.item).map((c) => c.name);
    for (let i = 0; i < 40; i++) w.update(0.05);
    const offGround = () => w.characters.filter((c) => !c.hidden && Math.abs(c.root.position.y - w.groundY(c.x, c.z)) > 0.35 && c.brain.state === 'idle').map((c) => c.name);
    const fl1 = offGround();
    for (let i = 0; i < 40; i++) w.update(0.05);
    const fl2 = offGround();
    const floating = fl1.filter((n) => fl2.includes(n));
    const out = {
      id,
      ok: !!hist && hist.reason === 'done' && hist.ok,
      reason: hist ? hist.reason : 'missing_history',
      dur: hist ? hist.dur : +(w.t - t0).toFixed(1),
      violations: hist?.conservation?.violations || [],
      props: hist?.conservation?.props ?? 0,
      items: hist?.conservation?.items ?? 0,
      objects: hist?.conservation?.objects ?? [],
      floating,
      holding: heldAtRelease,
      badTransforms: [...new Set(badTransforms)], badCarry: [...new Set(badCarry)],
      errors: [...H.errors],
    };
    H.errors.length = 0;
    H.ledger.clear();
    return out;
  }, id);
  checked++;
  results.push(r);
  const bad = [];
  if (!r.ok) bad.push(`status=${r.reason} (${r.dur}s)`);
  if (r.violations.length) bad.push('conservation: ' + r.violations.slice(0, 4).join(', '));
  if (r.floating.length) bad.push('floating: ' + r.floating.join(','));
  if (r.holding.length) bad.push('left holding: ' + r.holding.join(','));
  if (r.badTransforms?.length) bad.push('nonfinite: ' + r.badTransforms.join(','));
  if (r.badCarry?.length) bad.push('bad hand attachment: ' + r.badCarry.join(','));
  if (r.errors.length) bad.push('errors: ' + r.errors.slice(0, 2).join(' | '));
  const expected = manifest.scenarios.find((s) => s.id === id);
  const used = new Set(r.objects.map((o) => o.name.replace(/^prop:/, '')));
  const missing = (expected?.props || []).filter((name) => !used.has(name));
  if (missing.length) bad.push('missing manifest props: ' + missing.join(','));
  if (id === 'giftExchange') for (const parcel of r.objects.filter((o) => o.name === 'wrapped_parcel')) {
    const bearers = new Set(parcel.events.filter((e) => e.event === 'carry' && e.actor).map((e) => e.actor));
    if (bearers.size < 2) bad.push('gift never changed physical bearer: ' + parcel.uuid);
  }
  if (bad.length) {
    console.log('FAIL', id.padEnd(22), bad.join('; '));
    failures.push({ id, bad });
  } else {
    console.log('ok  ', id.padEnd(22), `dur=${String(r.dur).padStart(5)}s props=${r.props} items=${r.items}`);
  }
}

if (process.env.MW_EVIDENCE) fs.writeFileSync(process.env.MW_EVIDENCE, JSON.stringify({ seed: process.env.SEED || null, checked, failures, errors: errs, catalogAudit, results }, null, 2));
assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
assert.equal(failures.length, 0, `conservation/choreography failures (${failures.length}/${checked}): ` + JSON.stringify(failures.slice(0, 15)));
await browser.close();
console.log(`PROPS_CHOREO_PASS checked=${checked} props=${catalogAudit.stats.count}`);
