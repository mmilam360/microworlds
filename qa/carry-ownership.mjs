// Real movement-leg aborts must not destroy inventory owned by the outer scenario.
// Also checks same-UUID stage/pickup, hand-local transforms, and physical cancel/timeout teardown.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const base = process.env.MW_URL || 'http://127.0.0.1:5173/';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-webgl'] });
const results = [];
try {
 for (const seed of [1, 2, 3]) for (const mode of ['retry', 'cancel', 'timeout', 'ladder', 'reaction', 'separation']) {
  const page = await browser.newPage({ timezoneId: 'America/New_York' });
  await page.addInitScript((seed) => {
    // Do not let asset latency choose how many simulation ticks precede the fixture.
    window.requestAnimationFrame = () => 0;
    const D = Date, t = D.parse('2026-12-13T17:00:00Z');
    window.Date = class extends D { constructor(...args) { super(...(args.length ? args : [t])); } static now() { return t; } };
    let s = seed; Math.random = () => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296);
  }, seed);
  await page.goto(base + '?theme=victorian&sensors=0&live=0&post=0');
  await page.waitForFunction(() => window.__mw?.happenings && window.__mw.props.propsLoaded(), null, { polling: 100 });
  const result = await page.evaluate(({seed, mode}) => {
   const mw = window.__mw, w = mw.world, H = mw.happenings, THREE = mw.THREE;
   window.requestAnimationFrame = () => 0; H.setMode('off'); w.director.nextEventIn = 1e9;
   w.setTimeMode('day'); w.settleHour();
   for (const t of w.theme.tasks) if (['buildProject','repairHouse','marketRun','postRound','woodRun'].includes(t.id)) t.weight = () => 0;
   for (let i=0;i<160;i++) w.update(.05);
   const id = 'qaOwnership', trace = [], staged = [];
   let actor, heldUuid, injected = false, heldAtCancel = false, maxGap = 0;
   H.scenarios.set(id, {id, cat:'qa', quiet:true, maxDur:300, *run(h) {
    actor = h.actors(1, {near:h.geo.plazaPt, min:1})?.[0];
    if (!actor) throw new Error('fixture has no actor');
    const name = mode === 'ladder' ? 'step_ladder' : 'timber_plank';
    const carry = yield h.fetchFromStand(actor, () => mw.props.makeProp(name, {carry:true}), {hand:'both'});
    heldUuid = carry.prop.uuid;
    const site = h.geo.snap({x:2,z:-7}, 3);
    yield h.walk(actor, site, {tol:.4});
    const prop = yield h.stageProp(actor, carry, site);
    staged.push(prop.uuid);
    if (mode === 'ladder') { yield h.climbLadder(actor, prop.position, .62); yield h.wait(2); yield h.descendLadder(actor, prop.position); }
    const picked = yield h.pickupProp(actor, prop, {hand:'both'});
    staged.push(picked.prop.uuid);
    yield h.returnToOrigin(actor, picked);
   }});
   H.force(id);
   for(let i=0;i<18000 && H.runs.some(r=>r.def.id===id);i++) {
    const run = H.runs.find(r=>r.def.id===id);
    if(actor?.item && !actor.item.userData.glide) {
     const p = actor.item.getWorldPosition(new THREE.Vector3());
     maxGap = Math.max(maxGap, p.distanceTo(actor.root.getWorldPosition(new THREE.Vector3())));
    }
    const onLeg = actor?.item && actor.brain.state==='travel' && actor.brain.task?.hap && actor.brain.travelT>1;
    if(!injected && (mode==='ladder' ? actor?.__onLadder : onLeg)) {
     injected = true; const before = actor.item;
     if (mode !== 'ladder' && (before.uuid !== heldUuid || actor.__hapHeld?.mesh !== before)) {
      throw new Error(`seed ${seed} ${mode}: movement leg does not own the fetched prop`);
     }
     if(mode==='retry' || mode==='reaction') { if(mode==='retry') actor.brain.endTask('stuck'); else actor.brain.reactTo('startle'); trace.push({event:mode==='retry'?'movementAbort':'roomReaction', sameItem:actor.item===before, uuid:before.uuid}); }
     else if(mode==='separation') {
      // separate() can install an ordinary arrive leg while the outer run still owns the SAME parcel.
      actor.brain.endTask('wedged');
      actor.brain.begin(w.theme.arriveTask, [{x:actor.x,z:actor.z,tol:.3}]);
      actor.brain.endTask(); // completion of the temporary arrive leg (the captured giftExchange failure)
      trace.push({event:'separationArriveComplete',sameItem:actor.item===before,uuid:before.uuid});
     }
     else if(mode==='timeout') run.t = run.def.maxDur + .1;
     else { H.stop(id); heldAtCancel = !!before && actor.item===before; }
    }
    w.update(.05);
   }
   const hist=H.history.findLast(r=>r.id===id);
   for(let i=0;i<80;i++)w.update(.05);
   const root=w.theme.group.children.find(g=>g.name==='happenings');
   const leaked=root.children.filter(o=>o.userData._hapProp && !o.userData.persistent).map(o=>o.name);
   return {seed,mode,injected,heldAtCancel,heldUuid,staged,maxGap,trace,hist,errors:[...H.errors],leaked,
    left:w.characters.filter(c=>c.brain.scripted===id || c.brain.task?.hap || c.__onLadder).map(c=>c.name),
    nan:w.characters.some(c=>!Number.isFinite(c.x+c.z+c.root.position.y))};
  }, {seed,mode});
  results.push(result);
  console.log(JSON.stringify({seed,mode,reason:result.hist?.reason,injected:result.injected,maxGap:+result.maxGap.toFixed(3),errors:result.errors,violations:result.hist?.conservation.violations,leaked:result.leaked,left:result.left}));
  assert.ok(result.injected, 'fixture never reached the targeted transition');
  assert.ok(result.hist?.ok, 'run failed');
  assert.equal(result.hist.reason, mode === 'retry' || mode === 'reaction' || mode === 'separation' ? 'done' : mode === 'timeout' ? 'timeout' : 'stopped');
  assert.deepEqual(result.errors, []); assert.deepEqual(result.hist.conservation.violations, []);
  assert.deepEqual(result.leaked, []); assert.deepEqual(result.left, []); assert.equal(result.nan, false);
  assert.ok(result.maxGap < 2.25, 'world-space position was reused as a hand-local offset');
  if(mode==='retry' || mode==='reaction' || mode==='separation') { assert.ok(result.trace[0].sameItem, 'movement retry/room reaction detached the actual carried item'); assert.ok(result.staged.every(uuid=>uuid===result.heldUuid), 'staging/pickup changed object identity'); }
  if(mode==='cancel') assert.ok(result.heldAtCancel, 'cancellation erased the prop instead of returning it');
  await page.close();
 }
 // Negative controls: after release, or for an unowned ordinary item, normal cleanup still detaches it.
 const control = await browser.newPage();
 await control.goto(base + '?theme=victorian&sensors=0&live=0&post=0');
 await control.waitForFunction(() => window.__mw?.world?.characters?.length === 18);
 const cleanup = await control.evaluate(() => {
  const w=window.__mw.world, ch=w.characters[0], T=window.__mw.THREE;
  const prop=new T.Group(); ch.holdItem(prop,'A',{instant:true});
  ch.__hapHeld={mesh:prop}; ch.brain.scripted=null; ch.brain.task=w.theme.arriveTask; ch.brain.endTask();
  const released=ch.item===null;
  const ordinary=new T.Group(); ch.holdItem(ordinary,'A',{instant:true});
  ch.__hapHeld={mesh:prop}; ch.brain.scripted='qaOwnership'; ch.brain.task=w.theme.arriveTask; ch.brain.endTask();
  return {released,unowned:ch.item===null};
 });
 assert.deepEqual(cleanup,{released:true,unowned:true});
 await control.close();
 console.log(`CARRY_OWNERSHIP_PASS cases=${results.length} cleanupControls=2`);
} finally {
 if (process.env.MW_EVIDENCE) fs.writeFileSync(process.env.MW_EVIDENCE, JSON.stringify(results,null,2));
 await browser.close();
}
