import assert from 'node:assert/strict';
import { chromium } from '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${process.env.MW_URL || 'http://127.0.0.1:5189'}/?sensors=0&live=0&post=0&happen=0`);
  await page.waitForFunction(() => window.__mw?.growth(), null, { timeout: 120000 });
  // Pause real-time frames: the manual step below is the simulation clock (no render-speed luck in the evidence).
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
  const initial = await page.evaluate(() => { window.__mw.world.setTimeMode('day'); return window.__mw.growth(); });
  assert.equal(initial.built, Math.ceil(initial.total / 2));
  console.log('initial', JSON.stringify(initial));
  const stages = new Set();
  // The first four construction jobs are paced from t=120 s; allow a full first hour for them to finish.
  for (let i = 0; i < 180; i++) {
    const result = await page.evaluate(() => { window.__mw.advance(20); return window.__mw.growth(); });
    for (const v of Object.values(result.stages)) stages.add(v);
    if (i % 5 === 0) console.log('progress', JSON.stringify(result));
    if (result.built > initial.built) break;
  }
  const grown = await page.evaluate(() => { window.__mw.world.flushSave(); return window.__mw.growth(); });
  assert.ok(grown.jobs >= 4, `construction did not complete: ${JSON.stringify(grown)}`);
  assert.ok(grown.built > initial.built);
  assert.ok(stages.has(1) && stages.has(2) && stages.has(3), `missing stages ${[...stages]}`);
  const routes = await page.evaluate(() => {
    const w = window.__mw.world, g = w.theme.props.growth;
    return g.sites.filter(s => g.isBuilt(s.id)).map(s => ({ id: s.id, active: !!w.theme.doorFor(s.id), route: w.route({ x: 0, z: -6 }, [s.door.porch]).length }));
  });
  assert.ok(routes.every(r => r.active && r.route > 0));
  await page.reload();
  await page.waitForFunction(() => window.__mw?.growth(), null, { timeout: 120000 });
  const restored = await page.evaluate(() => window.__mw.growth());
  assert.deepEqual(restored.stages, grown.stages);
  assert.equal(restored.jobs, grown.jobs);
  assert.ok(restored.elapsed >= grown.elapsed);
  assert.deepEqual(errors, []);
  console.log('TOWN_GROWTH_PASS', JSON.stringify({ built: grown.built, jobs: grown.jobs, seenStages: [...stages], restored: restored.built, routes: routes.length }));
} finally { await browser.close(); }
