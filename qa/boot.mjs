// A cold start must look like the hour it is: nobody runs for the door when the page opens.
// Boots the real page with the browser clock set to several local hours (noon, dusk, night, small hours), steps the sim
// 30 s from the very first frame and measures what each villager actually does (displacement per second against their own
// walking pace), who is already in bed at t=0, and how many are ever on their way to bed at once.
// Also: a sudden nightfall AFTER the opening grace (the dusk path) is capped and walked, never a stampede.
//   node qa/boot.mjs        (needs the local server on :5173)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const URL = (process.env.MW_URL || 'http://127.0.0.1:5173/') + '?dev=1&sensors=0&live=0';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });

async function boot(hour, minute = 0, after = null) {
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(([h, m]) => {                          // the page's own clock, as if it were h:m local time
    const real = Date.now.bind(Date), at = new Date(); at.setHours(h, m, 0, 0); const off = at.getTime() - real(); const D = Date;
    globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(real() + off); } static now() { return real() + off; } };
  }, [hour, minute]);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(URL, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 90000 });
  const r = await p.evaluate((after) => {
    const mw = window.__mw, w = mw.world, up = w.update.bind(w); w.update = () => {}; w.render = () => {};      // drive the sim by hand from here
    const prev = new Map(), out = { maxRatio: 0, worst: null, inBed0: 0, maxBound: 0, maxBedTotal: 0, firstSleepers: [], samples: 0, night0: 0 };
    const sample = (dtS, label) => {
      let bound = 0, bed = 0;
      for (const c of w.characters) {
        if (c.brain.task?.sleep) bound += c.hidden ? 0 : 1; if (c.brain.task?.sleep) bed++;
        const p0 = prev.get(c), now = { x: c.root.position.x, z: c.root.position.z, hidden: c.hidden };
        if (p0 && !p0.hidden && !now.hidden && c.brain.state !== 'react' && !c.skatesOn && dtS > 0) {   // (gliding on skates is faster by design)
          const v = Math.hypot(now.x - p0.x, now.z - p0.z) / dtS, ratio = v / c.pace();
          if (v < 6 && ratio > out.maxRatio) { out.maxRatio = +ratio.toFixed(2); out.worst = `${c.name} ${(v).toFixed(2)}u/s vs pace ${c.pace().toFixed(2)} (${c.brain.task?.id || c.brain.state}) at ${label}`; }
        }
        prev.set(c, now);
      }
      out.maxBound = Math.max(out.maxBound, bound); out.maxBedTotal = Math.max(out.maxBedTotal, bed); out.samples++;
    };
    const run = (sec, label) => { for (let i = 0, n = Math.round(sec / 0.25); i < n; i++) { for (let k = 0; k < 5; k++) up(0.05); sample(0.25, label + ' t=' + w.t.toFixed(1)); } };
    out.night0 = +w.env.night.toFixed(2);
    out.inBed0 = w.characters.filter((c) => c.hidden && c.brain.hiddenKind === 'home' && c.brain.task?.sleep).length;
    out.hiddenAtStart = w.characters.filter((c) => c.hidden).length;
    sample(0, 'start'); run(30, 'boot');
    if (after === 'nightfall') { run(40, 'day'); out.maxRatio = 0; out.maxBound = 0; out.maxBedTotal = 0; w.setTimeMode('night'); run(90, 'nightfall'); out.nightfall = true; }
    out.inBedEnd = w.characters.filter((c) => c.hidden && c.brain.hiddenKind === 'home').length;
    return out;
  }, after);
  await ctx.close();
  return { hour, ...r, errs };
}

const cases = [[12, 0, null], [18, 30, null], [22, 0, null], [3, 0, null], [12, 0, 'nightfall']];
const rows = [];
for (const [h, m, after] of cases) rows.push({ label: after || `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, ...(await boot(h, m, after)) });
await b.close();
console.log(rows.map((r) => `${r.label}: night=${r.night0} inBedAtStart=${r.inBed0} hiddenAtStart=${r.hiddenAtStart} maxHeadingToBed=${r.maxBound} maxInBedOrBound=${r.maxBedTotal} inBedEnd=${r.inBedEnd} fastest=${r.maxRatio}x pace ${r.worst ? '[' + r.worst + ']' : ''}`).join('\n'));

for (const r of rows) {
  assert.equal(r.errs.length, 0, `${r.label}: page errors ${r.errs.join(' | ')}`);
  assert.ok(r.maxRatio <= 1.5, `${r.label}: somebody ran at ${r.maxRatio}x their walking pace - ${r.worst}`);
  assert.ok(r.maxBedTotal <= 6, `${r.label}: ${r.maxBedTotal} villagers in bed or heading there at once (cap is 6 so a night crew stays up)`);
}
const night = rows.filter((r) => ['22:00', '03:00'].includes(r.label));
for (const r of night) {
  assert.equal(r.inBed0, 6, `${r.label}: at night the sleepers should already be in bed when the page opens (${r.inBed0}), not walking to the door`);
  assert.equal(r.maxBound, 0, `${r.label}: ${r.maxBound} villagers set off for bed after the page opened`);
}
for (const r of rows.filter((r) => ['12:00', '18:30'].includes(r.label))) assert.equal(r.inBed0, 0, `${r.label}: nobody should be asleep in the daytime`);
const fall = rows.find((r) => r.label === 'nightfall');
assert.ok(fall.inBedEnd >= 3 && fall.inBedEnd <= 7, `nightfall: ${fall.inBedEnd} ended up inside (a few asleep, a night crew up)`);
console.log('BOOT_PASS');
