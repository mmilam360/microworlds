// Happenings battery: every registered scenario is forced in a fresh, quiet town and watched to the end.
//   per scenario:  it starts (somebody was free), it finishes on its own (not a timeout / error), nobody is left claimed, held up, or
//                  holding a prop, nothing it added is left in the world (except what it deliberately wrote to the ledger), no page errors.
//   then:          a 25-minute unattended soak of the scheduler (as if somebody were watching all the time) with the same checks,
//                  and the recovery crews must have worked the ledger back down (never a hard reset: the damage goes down by repair).
//   node qa/happenings.mjs                (needs the local server on :5173)
//   IDS=kickabout,windstorm node qa/happenings.mjs      SHARD=1/3 node qa/happenings.mjs      SOAK=0 to skip the soak
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const URL = (process.env.MW_URL || 'http://127.0.0.1:5173/') + '?theme=victorian&sensors=0&live=0&post=0';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage({ viewport: { width: 900, height: 506 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(m.text().slice(0, 240)); });
const boot = async () => {
  await p.goto(URL, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length >= 12 && window.__mw?.happenings, null, { timeout: 120000 });
  await p.evaluate(() => { const w = window.__mw.world; w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 }); for (let i = 0; i < 400; i++) w.update(0.05); });
};
await boot();

let ids = await p.evaluate(() => window.__mw.happenings.ids());
if (process.env.IDS) ids = process.env.IDS.split(',');
if (process.env.SHARD) { const [i, n] = process.env.SHARD.split('/').map(Number); ids = ids.filter((_, k) => k % n === i - 1); }
console.log('scenarios:', ids.length, ids.join(','));

// one scenario, start to finish, inside the page (fast: no rendering)
const runOne = (id) => p.evaluate((id) => {
  const mw = window.__mw, w = mw.world, H = mw.happenings;
  const ordinaryWeights = w.theme.tasks.filter((t) => ['buildProject','repairHouse','marketRun','postRound','woodRun'].includes(t.id)).map((t) => [t,t.weight]);
  for (const [task] of ordinaryWeights) task.weight = () => 0; // forced scenarios are isolated; the unattended soak below tests ordinary concurrency
  H.setMode('off'); H.stop();
  for (let i = 0; i < 12000 && H.runs.length; i++) w.update(0.05);
  if (H.runs.length) throw new Error('fixture could not drain inventory before scenario');
  w.setTimeMode('day');
  w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 }); for (let i = 0; i < 100; i++) w.update(0.05);
  for (const c of w.characters) if (c.hidden) c.brain.exitHome();
  for (let i = 0; i < 120; i++) w.update(0.05);                                              // let everybody settle into ordinary tasks
  const before = { children: H.ledger.damage.length + H.ledger.upgrades.filter((u) => u.state === 'built').length, load: H.ledger.load() };
  const rootN = () => w.theme.group.children.find((g) => g.name === 'happenings').children.length;
  const baseRoot = rootN();
  if (id === 'recover' && !H.ledger.count()) H.ledger.add('branch', { x: 1.2, z: -8, sev: 1 });
  const def = H.scenarios.get(id), t0 = w.t;
  const r = H.force(id);
  if (!r) return { id, started: false, why: 'force returned null (threw during start)', errors: [...H.errors] };
  const seen = new Set(); let nan = false, nanWho = null, maxSim = (def.maxDur || 180) + 30, steps = 0, thrown = null;
  try {
    while (H.runs.some((x) => x.def.id === id) && (w.t - t0) < maxSim) {
      w.update(0.05); steps++;
      if (steps % 20 === 0) for (const r2 of H.runs) for (const a of r2.actors) seen.add(a.name);
      if (steps % 10 === 0) for (const c of w.characters) { const q = c.root.position; if (!Number.isFinite(q.x + q.y + q.z) && !nan) { nan = true; nanWho = c.name + ' pose=' + c.pose + ' state=' + c.brain.state + ' task=' + (c.brain.task?.id || '-') + ' run=' + H.runs.map((x) => x.def.id).join('+'); } }
    }
  } catch (e) { thrown = String(e.stack || e).split('\n').slice(0, 4).join(' <- '); H.stop(id); }
  const hist = H.history.filter((h) => h.id === id).pop() || null;
  const holding = w.characters.filter((c) => seen.has(c.name) && c.item).map((c) => c.name);               // right at the end: anybody who took part must have put everything down
  for (let i = 0; i < 100; i++) w.update(0.05);
  const left = w.characters.filter((c) => c.brain.frozen || c.brain.scripted || c.brain.task?.hap).map((c) => c.name + ':' + (c.brain.task?.id || c.brain.state));
  const lying = w.characters.filter((c) => ['lie', 'collapsed', 'ride', 'rideBike', 'kneel', 'fall'].includes(c.pose) && c.brain.state === 'idle').map((c) => c.name + ':' + c.pose);
  // "floating" must persist: ordinary villagers stepping off a bench are idle for under half a second at the sit height (measured in a hap-free 20-minute town), which a single sample can catch
  const offGround = () => w.characters.filter((c) => !c.hidden && Math.abs(c.root.position.y - w.groundY(c.x, c.z)) > 0.35 && c.brain.state === 'idle').map((c) => c.name);
  const low1 = offGround(); for (let i = 0; i < 40; i++) w.update(0.05); const low2 = offGround();
  const lowY = low1.filter((n) => low2.includes(n));
  const leaked = rootN() - baseRoot - (H.ledger.damage.length + H.ledger.upgrades.filter((u) => u.state === 'built').length - before.children);
  const out = { id, started: !r.done || !!hist, skipped: r.done && !hist, finished: !H.runs.some((x) => x.def.id === id), hist, simSecs: +(w.t - t0).toFixed(1), left, holding, lying, lowY, leaked, nan, nanWho, thrown, errors: [...H.errors], loadAfter: H.ledger.load() };
  for (const [task, weight] of ordinaryWeights) task.weight = weight;
  H.errors.length = 0; return out;
}, id);

const rows = [], failures = [];
for (const id of ids) {
  const e0 = errs.length; const r = await runOne(id); r.pageErrors = errs.slice(e0); rows.push(r);
  const bad = [];
  if (!r.started || r.skipped) bad.push('did not start (nobody free / threw)');
  if (r.started && r.hist && r.hist.reason !== 'done') bad.push('ended by ' + r.hist.reason);
  if (r.started && !r.finished) bad.push('never finished within maxDur+30');
  if (r.left?.length) bad.push('still scripted: ' + r.left.join(','));
  if (r.holding?.length) bad.push('still holding a prop: ' + r.holding.join(','));
  if (r.lying?.length) bad.push('left in a pose: ' + r.lying.join(','));
  if (r.lowY?.length) bad.push('left off the ground: ' + r.lowY.join(','));
  if (r.leaked > 0) bad.push('leaked ' + r.leaked + ' objects in the happenings group');
  if (r.nan) bad.push('NaN position: ' + r.nanWho);
  if (r.thrown) bad.push('world.update threw: ' + r.thrown);
  if (r.errors?.length) bad.push('engine errors: ' + r.errors.join(' | ').slice(0, 300));
  if (r.pageErrors.length) bad.push('page errors: ' + r.pageErrors.join(' | ').slice(0, 300));
  console.log(bad.length ? 'FAIL' : 'ok  ', id.padEnd(22), 'sim', String(r.simSecs).padStart(6) + 's', r.hist ? r.hist.reason : '-', bad.join('; '));
  if (bad.length) failures.push({ id, bad });
  // between scenarios: the town goes back to normal so the next one starts from a clean street
  if (r.nan || r.thrown) { await boot(); } else await p.evaluate(() => { const H = window.__mw.happenings; H.ledger.clear(); });          // a poisoned world is rebuilt so one bug is reported once
}

// ---- the unattended soak: the scheduler, as if watched, for 25 simulated minutes
let soak = null;
if (process.env.SOAK !== '0') {
  soak = await p.evaluate(() => {
    const mw = window.__mw, w = mw.world, H = mw.happenings; H.stop(); H.ledger.clear(); H.errors.length = 0; H.history.length = 0;
    w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 });
    H.setMode('watch'); H.sched.nextAt = w.t + 5; const seen = {}; let peakLoad = 0, maxConc = 0, maxSecsNoRecovery = 0, since = 0;
    const T = 25 * 60; for (let i = 0; i < T * 20; i++) {
      w.update(0.05);
      if (i % 20 === 0) { peakLoad = Math.max(peakLoad, H.ledger.load()); maxConc = Math.max(maxConc, H.runs.length); if (H.ledger.load() > 0 && !H.runs.some((r) => r.def.id === 'recover')) { since += 1; maxSecsNoRecovery = Math.max(maxSecsNoRecovery, since); } else since = 0; }
    }
    for (const h of H.history) seen[h.id] = (seen[h.id] || 0) + 1;
    H.setMode('off'); for (let i = 0; i < 20 * 400; i++) { w.update(0.05); if (!H.runs.length) { if (!H.ledger.count()) break; if (i % 20 === 0) H.force('recover'); } }       // no new events: let the crews finish what is left (the scheduler would send them; it is off here)
    H.stop();
    for (let i = 0; i < 12000 && H.runs.length; i++) w.update(0.05);
    const stuck = w.characters.filter((c) => c.brain.frozen || c.brain.scripted).map((c) => c.name);
    return { seen, kinds: Object.keys(seen).length, total: H.history.filter((h) => h.cat !== 'routine').length, ordinaryTotal: H.history.filter((h) => h.cat === 'routine').length, conservationFailures: H.history.filter((h) => !h.ok || h.conservation?.violations.length).map((h) => ({id:h.id,reason:h.reason,violations:h.conservation?.violations})), peakLoad, maxConc, maxSecsNoRecovery, loadEnd: H.ledger.load(), upgrades: H.ledger.upgrades.length, errors: [...H.errors], stuck, badRuns: H.history.filter((h) => h.reason === 'timeout' || h.reason === 'error' || h.reason === 'cleanup_failed').map((h) => h.id + ':' + h.reason + ':' + Math.round(h.dur || 0)), reasons: H.history.reduce((m, h) => { m[h.reason] = (m[h.reason] || 0) + 1; return m; }, {}), repaired: H.town.stats.repaired || 0 };
  });
  console.log('soak', JSON.stringify(soak));
  if (soak.errors.length) failures.push({ id: 'soak', bad: ['engine errors: ' + soak.errors.join(' | ').slice(0, 300)] });
  if (soak.conservationFailures.length) failures.push({ id: 'soak', bad: ['conservation failures: ' + JSON.stringify(soak.conservationFailures)] });
  if (soak.stuck.length) failures.push({ id: 'soak', bad: ['left scripted: ' + soak.stuck.join(',')] });
  if (soak.reasons.error || soak.reasons.timeout) failures.push({ id: 'soak', bad: ['runs ended badly: ' + JSON.stringify(soak.reasons) + ' ' + soak.badRuns.join(',')] });
  if (soak.total < 8) failures.push({ id: 'soak', bad: ['too little happened in 25 minutes watched: ' + soak.total] });
  if (soak.loadEnd > 0) failures.push({ id: 'soak', bad: ['the town did not recover: damage load ' + soak.loadEnd] });
}
if (errs.length) failures.push({ id: 'page', bad: errs.slice(0, 5) });
await b.close();
console.log(failures.length ? 'HAPPENINGS_RED ' + JSON.stringify(failures) : 'HAPPENINGS_GREEN HAPPENINGS_PASS scenarios=' + rows.length);
process.exit(failures.length ? 1 : 0);
