import assert from 'node:assert/strict';
import fs from 'node:fs';
import { quietScenarios } from './quiet-scenarios.mjs';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
try {
  const p = await b.newPage({ viewport: { width: 900, height: 506 } });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => { window.requestAnimationFrame = () => 0; });
  await p.goto((process.env.MW_URL || 'http://127.0.0.1:5173/') + '?theme=victorian&sensors=0&live=0&post=0');
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18 && window.__mw?.happenings, null, { timeout: 120000, polling: 100 });
  const result = await p.evaluate((source) => {
    const quietScenarios = (0, eval)('(' + source + ')');
    const w = window.__mw.world, H = window.__mw.happenings;
    w.director.nextEventIn = 1e9; H.setMode('off'); w.setTimeMode('day');
    const weights = w.theme.tasks.filter((t) => ['buildProject','repairHouse','marketRun','postRound','woodRun'].includes(t.id)).map((t) => [t,t.weight]);
    for (const [t] of weights) t.weight = () => 0;
    quietScenarios();
    const actor = w.characters.find((c) => c.name === 'Vera'), task = w.theme.tasks.find((t) => t.id === 'woodRun');
    actor.brain.endTask(); actor.hidden = false; actor.root.visible = true;
    const gate = w.theme.gates.find((g) => g.id === 'far');
    actor.root.position.set(gate.approach.x, w.groundY(gate.approach.x,gate.approach.z), gate.approach.z);
    actor.brain.begin(task); // real pending ordinary traveler; there is no H.run yet
    const before = { runs: H.runs.map((r) => r.def.id), actor: actor.name, task: actor.brain.task.id };
    const observed = new Set(), hold = actor.holdItem;
    actor.holdItem = function (o,...args) { if (o && this.brain.scripted === 'daily:woodRun') observed.add(o); return hold.call(this,o,...args); };
    const audit = quietScenarios();
    actor.holdItem = hold;
    const real = audit.completed.find((h) => h.id === 'daily:woodRun');
    const custody = { uuids: [...observed].map((o) => o.uuid), detached: [...observed].every((o) => !o.parent), held: [...observed].some((o) => actor.item === o), history: real };
    // Negative controls use real engine runs; no log is cleared to make a failure pass.
    const badRun = H.routine(actor,'fixtureBad',function* (HH) { yield HH.wait(0.1); });
    badRun.ok = false;
    let failedAudit = null; try { quietScenarios(); } catch (e) { failedAudit = e.message; }
    const restore = weights.every(([t]) => t.weight() === 0);
    for (const [t, weight] of weights) t.weight = weight;
    return { before, audit, custody, failedAudit, weightsSuppressedDuringDrain: restore, weightsRestored: weights.every(([t,weight]) => t.weight === weight) };
  }, quietScenarios.toString());
  console.log(JSON.stringify(result));
  if (process.env.MW_EVIDENCE) fs.writeFileSync(process.env.MW_EVIDENCE, JSON.stringify(result,null,2));
  assert.deepEqual(result.before.runs, [], 'RED predicate must see no live runs while woodRun is pending');
  assert.equal(result.before.task,'woodRun');
  assert.ok(result.audit.ticks > 0, 'runs-only quiet check would incorrectly finish immediately');
  assert.equal(result.custody.history.reason, 'done');
  assert.equal(result.custody.history.ok,true);
  assert.deepEqual(result.custody.history.conservation.violations,[]);
  assert.equal(result.custody.uuids.length,1,'real woodRun must conserve exactly the same bundle');
  assert.equal(result.custody.history.conservation.objects.filter((o) => result.custody.uuids.includes(o.uuid)).length,1);
  assert.equal(result.custody.detached,true); assert.equal(result.custody.held,false);
  assert.match(result.failedAudit,/did not complete cleanly/, 'a failed ambient run must fail fixture audit');
  assert.ok(result.weightsSuppressedDuringDrain && result.weightsRestored);
  assert.deepEqual(errors,[]);
  console.log('QUIET_SCENARIOS_PROOF_PASS');
} finally { await b.close(); }
