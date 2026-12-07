// A cold start must look like the hour it is: nobody runs for the door when the page opens.
// Boots the real Victorian product page at DEFAULT post=2 with the browser clock set to several local hours (noon, dusk, night,
// small hours), verifies nonblank first render + 18 villagers + time-to-first-frame, steps 30 s from the very first frame, and checks
// walking pace, night sleepers (max 6, already tucked in), and a smooth capped nightfall.
//   node qa/boot.mjs        (needs the local server on :5173)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const URL = (process.env.MW_URL || 'http://127.0.0.1:5173/') + '?sensors=0&live=0'; // default Victorian + default post=2
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });

async function boot(hour, minute = 0, after = null) {
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(([h, m]) => {                          // the page's own clock, as if it were h:m local time
    const real = Date.now.bind(Date), at = new Date(); at.setHours(h, m, 0, 0); const off = at.getTime() - real(); const D = Date;
    globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(real() + off); } static now() { return real() + off; } };
  }, [hour, minute]);
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errs.push(m.text().slice(0, 200)); });
  const t0 = Date.now();
  await p.goto(URL, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18 && window.__mw.world.t > 0, null, { timeout: 120000 });
  const firstFrameMs = Date.now() - t0;
  const r = await p.evaluate((after) => {
    const mw = window.__mw, w = mw.world;
    // Measure first rendered frame at default post=2 before disabling render for fast deterministic sim stepping
    w.render();
    const cv = w.renderer.domElement, tc = document.createElement('canvas'); tc.width = 64; tc.height = 36;
    const g = tc.getContext('2d'); g.drawImage(cv, 0, 0, 64, 36); const d = g.getImageData(0, 0, 64, 36).data;
    const seenCol = new Set(); for (let i = 0; i < d.length; i += 4) seenCol.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
    const up = w.update.bind(w); w.update = () => {}; w.render = () => {};      // drive the sim by hand from here
    const prev = new Map(), out = { theme: w.themeId, chars: w.characters.length, postLevel: w.post?.level ?? null, distinctColors: seenCol.size, maxRatio: 0, worst: null, inBed0: 0, maxBound: 0, maxBedTotal: 0, samples: 0, night0: 0 };
    const isGliding = (c) => c.skatesOn || (c.brain.task?.id === 'sledRun' && !!c.brain.st?.gdur);
    const sample = (dtS, label, glid = null) => {
      let bound = 0, bed = 0;
      for (const c of w.characters) {
        if (c.brain.task?.sleep) bound += c.hidden ? 0 : 1; if (c.brain.task?.sleep) bed++;
        const p0 = prev.get(c), now = { x: c.root.position.x, z: c.root.position.z, hidden: c.hidden };
        const gliding = isGliding(c) || (glid && glid.has(c));
        if (p0 && !p0.hidden && !now.hidden && c.brain.state !== 'react' && !gliding && dtS > 0) {
          const v = Math.hypot(now.x - p0.x, now.z - p0.z) / dtS, ratio = v / c.pace();
          if (v < 6 && ratio > out.maxRatio) { out.maxRatio = +ratio.toFixed(2); out.worst = `${c.name} ${(v).toFixed(2)}u/s vs pace ${c.pace().toFixed(2)} (${c.brain.task?.id || c.brain.state}) at ${label}`; }
        }
        prev.set(c, now);
      }
      out.maxBound = Math.max(out.maxBound, bound); out.maxBedTotal = Math.max(out.maxBedTotal, bed); out.samples++;
    };
    const run = (sec, label) => {
      for (let i = 0, n = Math.round(sec / 0.25); i < n; i++) {
        const glid = new Set();
        for (const c of w.characters) if (isGliding(c)) glid.add(c);
        for (let k = 0; k < 5; k++) {
          up(0.05);
          for (const c of w.characters) if (isGliding(c)) glid.add(c);
        }
        sample(0.25, label + ' t=' + w.t.toFixed(1), glid);
      }
    };
    out.night0 = +w.env.night.toFixed(2);
    out.inBed0 = w.characters.filter((c) => c.hidden && c.brain.hiddenKind === 'home' && c.brain.task?.sleep).length;
    out.hiddenAtStart = w.characters.filter((c) => c.hidden).length;
    sample(0, 'start'); run(30, 'boot');
    if (after === 'nightfall') { run(40, 'day'); out.maxRatio = 0; out.maxBound = 0; out.maxBedTotal = 0; w.setTimeMode('night'); run(150, 'nightfall'); out.nightfall = true; }
    out.inBedEnd = w.characters.filter((c) => c.hidden && c.brain.hiddenKind === 'home' && c.brain.task?.sleep).length;
    return out;
  }, after);
  await ctx.close();
  return { hour, firstFrameMs, ...r, errs };
}

const cases = [[12, 0, null], [18, 30, null], [22, 0, null], [3, 0, null], [12, 0, 'nightfall']];
const rows = [];
for (const [h, m, after] of cases) rows.push({ label: after || `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, ...(await boot(h, m, after)) });

// Legacy / unknown ?theme= values must fall back cleanly to Victorian at default post=2 with zero errors.
const fallbacks = [];
for (const badTheme of ['winterbox', 'bogus']) {
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.goto((process.env.MW_URL || 'http://127.0.0.1:5173/') + `?theme=${badTheme}&sensors=0&live=0`, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18 && window.__mw.world.t > 0, null, { timeout: 120000 });
  const info = await p.evaluate(() => {
    const w = window.__mw.world; w.render();
    const cv = w.renderer.domElement, tc = document.createElement('canvas'); tc.width = 64; tc.height = 36;
    const g = tc.getContext('2d'); g.drawImage(cv, 0, 0, 64, 36); const d = g.getImageData(0, 0, 64, 36).data;
    const seen = new Set(); for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
    return { theme: w.themeId, chars: w.characters.length, postLevel: w.post?.level ?? null, distinctColors: seen.size, cam: w.camera.position.toArray().map((v) => +v.toFixed(3)) };
  });
  await ctx.close();
  fallbacks.push({ requested: badTheme, ...info, errs });
}
await b.close();
console.log(rows.map((r) => `${r.label}: theme=${r.theme} chars=${r.chars} post=${r.postLevel} colors=${r.distinctColors} firstFrame=${r.firstFrameMs}ms night=${r.night0} inBedAtStart=${r.inBed0} maxHeadingToBed=${r.maxBound} maxInBedOrBound=${r.maxBedTotal} inBedEnd=${r.inBedEnd} fastest=${r.maxRatio}x pace ${r.worst ? '[' + r.worst + ']' : ''}`).join('\n'));
console.log(fallbacks.map((f) => `fallback(${f.requested}): theme=${f.theme} chars=${f.chars} post=${f.postLevel} colors=${f.distinctColors} cam=${JSON.stringify(f.cam)} errs=${f.errs.length}`).join('\n'));

for (const f of fallbacks) {
  assert.equal(f.theme, 'victorian', `?theme=${f.requested}: expected fallback to victorian, got ${f.theme}`);
  assert.equal(f.chars, 18, `?theme=${f.requested}: expected 18 villagers`);
  assert.equal(f.postLevel, 2, `?theme=${f.requested}: expected default post=2`);
  assert.deepEqual(f.cam, [0, 17, 56], `?theme=${f.requested}: expected fixed Victorian camera`);
  assert.ok(f.distinctColors > 35, `?theme=${f.requested}: first frame looks blank (${f.distinctColors} colors)`);
  assert.equal(f.errs.length, 0, `?theme=${f.requested}: page errors ${f.errs.join(' | ')}`);
}

for (const r of rows) {
  assert.equal(r.theme, 'victorian', `${r.label}: expected victorian theme`);
  assert.equal(r.chars, 18, `${r.label}: expected 18 villagers`);
  assert.equal(r.postLevel, 2, `${r.label}: expected default post=2`);
  assert.ok(r.distinctColors > 35, `${r.label}: first rendered frame looks blank (${r.distinctColors} colors)`);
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
assert.ok(fall.inBedEnd >= 3 && fall.inBedEnd <= 6, `nightfall: ${fall.inBedEnd} sleepers ended up in bed (expected 3..6)`);
console.log('BOOT_PASS');
