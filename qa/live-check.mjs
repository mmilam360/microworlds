// Post-deploy smoke test of the LIVE site: boots in a real browser, the world builds, nobody is stuck at the door, no page errors,
// the camera is the fixed window, the picture is not blank. Exit 0 = healthy.   node qa/live-check.mjs [url]
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const THEME = process.env.THEME || 'victorian';          // what the live site shows by default; THEME=winterbox checks the old box
const BASE_URL = (process.argv[2] || 'https://microworlds.159.195.14.37.sslip.io/');
const URL = BASE_URL + `?theme=${THEME}&sensors=0&live=0`;
// Test that the bare root (real visitor path) doesn't serve the app on 404s (Caddy should not use try_files)
await (async () => {
  const test = await chromium.launch({ headless: true });
  const ctx = await test.createBrowserContext();
  const testPage = await ctx.newPage();
  try {
    const res = await testPage.goto(BASE_URL + 'nonexistent-module-404-check.js', { waitUntil: 'domcontentloaded' });
    if (res.status() !== 404) throw new Error(`Expected 404 for nonexistent path, got ${res.status()}`);
  } finally { await testPage.close(); await ctx.close(); await test.close(); }
})();
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_ABORTED/.test(m.text())) errs.push(m.text().slice(0, 160)); });
const bad = []; p.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) bad.push(r.status() + ' ' + r.url().slice(-60)); });
await p.goto(URL, { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length >= 12, null, { timeout: 90000 });
await p.waitForTimeout(2500);
const r = await p.evaluate(() => { const w = window.__mw.world, c = w.camera; w._camera(); const px = w.renderer.domElement; return { chars: w.characters.length, cabins: !!w.theme.props.cabin, cam: [c.position.x, c.position.y, c.position.z].map((v) => +v.toFixed(3)), hidden: w.characters.filter((x) => x.hidden).length, t: +w.t.toFixed(1), w: px.width, h: px.height }; });
const png = await p.screenshot(); await b.close();
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
fs.writeFileSync('/tmp/live-check.png', png);
const stat = JSON.parse(execFileSync('python3', ['-I', '-c', "import json;from PIL import Image;import numpy as np;a=np.asarray(Image.open('/tmp/live-check.png').convert('L'),dtype=float);print(json.dumps({'std':round(float(a.std()),1),'mean':round(float(a.mean()),1)}))"], { encoding: 'utf8' }));
console.log(JSON.stringify({ ...r, ...stat, errs: errs.slice(0, 3), bad: bad.slice(0, 3) }));
assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
assert.equal(bad.length, 0, 'failed requests: ' + bad.join(' | '));
assert.ok((THEME === 'victorian' || r.cabins) && r.chars >= 12, 'the world did not build');
if (THEME === 'victorian') assert.deepEqual(r.cam, [0, 17, 56], 'the camera is not the plate window: ' + r.cam);
else assert.ok(r.cam[1] > 30 && r.cam[2] > 60, 'the camera is not the fixed window: ' + r.cam);
assert.ok(stat.std > 18, `the picture is blank-ish (std ${stat.std})`);
console.log('LIVE_OK');
