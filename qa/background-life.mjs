// No scripted cut, no cancellation, no clearing the ledger: observe a busy town, then let it finish its jobs.
import assert from 'node:assert/strict';
import { quietScenarios, routineTaskIds } from './quiet-scenarios.mjs';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const base = process.env.MW_URL || 'http://127.0.0.1:5173/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const failures = [];
try {
  for (const seed of [7, 19]) {
    const p = await b.newPage({ timezoneId: 'America/New_York' });
    p.on('pageerror', e => failures.push(e.message));
    await p.addInitScript(seed => {
      window.requestAnimationFrame = () => 0;
      let s = seed; Math.random = () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296;
      const D = Date, t = D.parse('2026-12-13T17:00:00Z');
      window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [t])); } static now() { return t; } };
    }, seed);
    await p.goto(base + '?sensors=0&live=0&post=0');
    await p.waitForFunction(() => window.__mw?.happenings && __mw.props.propsLoaded(), null, {polling:100, timeout:75000});
    const watch = await p.evaluate(ids => {
      const { world:w, happenings:H } = __mw;
      w.setTimeMode('day'); w.settleHour(); w.setWeather({ precip:'none', intensity:0, fog:0, clouds:.15, thunder:false, wind:.12 });
      H.setMode('watch'); H.sched.nextAt = w.t + 5;
      let idle = 0, gap = 0, concurrent = 0, peak = 0, repairs = 0, prior = 0;
      const bad = new Set();
      for (let t=0; t<1500; t++) {
        for (let i=0; i<20; i++) w.update(.05);
        const moving = w.characters.some(c => !c.hidden && (c.moving || c.brain.task));
        idle = moving ? 0 : idle+1; gap = Math.max(idle,gap);
        if (H.runs.some(r=>r.def.cat==='routine') && H.runs.some(r=>r.def.cat!=='routine')) concurrent++;
        const load = H.ledger.load(); peak=Math.max(load,peak); repairs+=Math.max(0,prior-load); prior=load;
        if (load < 0 || !Number.isFinite(load)) bad.add('invalid damage load');
        if (w.characters.some(c=>!Number.isFinite(c.x+c.z+c.root.position.y))) bad.add('invalid pose');
        if (H.history.length>=120) bad.add('history overflow');
      }
      const ordinary=H.history.filter(h=>h.cat==='routine').length, events=H.history.length-ordinary;
      H.setMode('off');
      for (const t of w.theme.tasks) if (ids.includes(t.id)) t.weight=()=>0;
      return { ordinary,events,concurrent,gap,peak,repairs,bad:[...bad] };
    }, routineTaskIds);
    await p.evaluate(quietScenarios);
    const end = await p.evaluate(() => {
      const {world:w,happenings:H}=__mw;
      for (let i=0; i<20*900 && (H.ledger.count() || H.runs.length); i++) {
        if (!H.runs.length && i%20===0) H.force('recover');
        w.update(.05);
      }
      return {errors:H.errors, runs:H.runs.length, load:H.ledger.load(), damage:H.ledger.count(), held:w.characters.filter(c=>c.brain.frozen||c.brain.scripted||c.__hapHeld||c.brain.task?.hap).map(c=>c.name),
        guests:w.extraBodies.length, keepouts:w.keepouts.length, n:H.history.length,
        failed:H.history.filter(h=>h.reason!=='done'||!h.ok||h.conservation.violations.length).map(h=>[h.id,h.reason,h.conservation.violations])};
    });
    console.log(JSON.stringify({seed,watch,end}));
    if(watch.events<8||watch.ordinary<1||!watch.concurrent||watch.gap>30||watch.bad.length||end.errors.length||end.runs||end.load||end.damage||end.held.length||end.guests||end.keepouts||end.failed.length||end.n>=120) failures.push(seed);
    await p.close();
  }
} finally { await b.close(); }
assert.deepEqual(failures, []);
console.log('BACKGROUND_LIFE_PASS seeds=2');
