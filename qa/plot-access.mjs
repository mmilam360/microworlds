// Probe placement and routing for every construction stage, not completion of the jobs.
import assert from 'node:assert/strict';
import { chromium } from '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  await page.goto(`${process.env.MW_URL || 'http://127.0.0.1:5173/'}?sensors=0&live=0&post=0`);
  await page.waitForFunction(() => window.__mw?.growth());
  const result = await page.evaluate(async () => {
    const { findPath } = await import('/src/nav.js');
    const w = window.__mw.world, g = w.theme.props.growth;
    const task = w.theme.tasks.find(t => t.id === 'buildTown');
    const missing = g.sites.filter(s => !g.isBuilt(s.id));
    const failures = [], from = { x: 0, z: -6 };
    g.state.elapsed = 90000;
    for (const site of missing) {
      for (let stage = 0; stage < 4; stage++) {
        g.state.work[site.id] = stage;
        g.refresh();
        const br = { st: {} }, actor = { name: 'probe' };
        const point = task.waypoints(null, w, actor, br)?.[0];
        task.exit(actor, w, br);
        if (!point || br.st.site !== site || !w.free(point)) failures.push([site.id, stage, 'placement']);
        else {
          w.route(from, [point]);
          if (!findPath(w._nav.grid, from, point)) failures.push([site.id, stage, 'route']);
        }
      }
      g.state.work[site.id] = 4;
      g.refresh();
    }
    return { plots: missing.length, failures };
  });
  assert.equal(result.plots, 29);
  assert.deepEqual(result.failures, []);
  console.log('PLOT_ACCESS_PASS', result.plots);
} finally { await browser.close(); }
