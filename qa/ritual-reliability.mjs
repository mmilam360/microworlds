// A daily habit has to be reliable: at about twenty to eight the old woman feeds the birds. The feeder is ONE spot, and any villager may
// scatter seed there, so some mornings somebody else was already at it and her appointment had nowhere to happen (qa/victorian.mjs flaked
// about one run in twelve on exactly this). Measures the real thing in the live world: for every villager, the weight Brain.choose() rolls for
// 'bird-feeding' at 07:52 on a Monday. Nobody but Nana may have any; Nana must; and the same measure at 11:00 must show other villagers WITH
// weight (control: the probe can see an unreserved feeder, it is not just always saying zero).
//   node qa/ritual-reliability.mjs        (needs the local server on :5173, or REPO=/path to serve a copy)
import assert from 'node:assert/strict';
import { installFixtureDrain } from './_fixture-drain.mjs';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
let base = process.env.MW_URL || 'http://127.0.0.1:5173/', closeStatic = () => {};
if (process.env.REPO) {
  const http = await import('node:http'), fs = await import('node:fs'), path = await import('node:path'), root = path.resolve(process.env.REPO);
  const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary' };
  const srv = http.createServer((req, res) => { let q = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (q === '/') q = '/index.html'; const f = path.normalize(path.join(root, q)); if (!f.startsWith(root + path.sep) || !['/index.html', '/styles.css', '/src/', '/companion/', '/models/', '/vendor/', '/assets/'].some((a) => q === a || q.startsWith(a))) { res.writeHead(404); return res.end(); } fs.readFile(f, (e, buf) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); res.end(buf); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}/`; closeStatic = () => srv.close();
}
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const rows = [];
try {
  for (const seed of [1, 2, 3, 4]) {
    const p = await b.newPage({ viewport: { width: 900, height: 506 } });
    await p.addInitScript(installFixtureDrain);
    await p.addInitScript((seed) => { let s = seed; Math.random = () => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296); window.requestAnimationFrame = () => 0; }, seed);
    await p.goto(base + '?theme=victorian&sensors=0&live=0&post=0', { waitUntil: 'load' });
    await p.waitForFunction(() => window.__mw?.world?.characters?.length >= 12, null, { timeout: 300000, polling: 100 });
    const r = await p.evaluate(() => {
      const w = window.__mw.world, dir = w.director, th = w.theme;
      w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 });
      for (let i = 0; i < 600; i++) w.update(0.05);
            const birdsAt = (hour, min) => {
        dir.nextEventIn = 1e9; dir.nowFn = () => new Date(2026, 11, 7, hour, min, 0); window.__mwDrain();
        for (const c of w.characters) { c.brain.forceNext = null; c.brain.revenge = null; c.brain.endTask?.(); c.brain.state = 'idle'; c.brain.timer = 0.1; c.hidden = false; c.root.visible = true; c.brain.lastTask = null; }
        const out = {};
        for (const c of w.characters) {
          const ctx = c.brain.ctx(); let wt = 0;
          for (const t of th.tasks) if (t.id === 'bird-feeding') wt = t.weight(ctx, w);
          out[c.name] = +wt.toFixed(2);
        }
        return out;
      };
      return { morning: birdsAt(7, 52), midday: birdsAt(11, 0) };
    });
    rows.push({ seed, ...r }); console.log('seed', seed, JSON.stringify(r));
    await p.close();
  }
  for (const r of rows) {
    const others = Object.entries(r.morning).filter(([n]) => n !== 'Nana'), blocking = others.filter(([, wt]) => wt > 0).map(([n]) => n);
    assert.deepEqual(blocking, [], `seed ${r.seed}: at 07:52 ${blocking.join(', ')} can still take the bird feeder, so Nana's appointment can find it occupied`);
    assert.ok(r.morning.Nana > 20, `seed ${r.seed}: Nana's own appointment weight is only ${r.morning.Nana}`);
    const free = Object.entries(r.midday).filter(([n, wt]) => n !== 'Nana' && wt > 0).length;
    assert.ok(free >= 3, `control failed: at 11:00 only ${free} other villagers have any weight for the feeder, so this probe could not see a reserved one`);
  }
  console.log('RITUAL_RELIABILITY_PASS seeds=' + rows.length);
} finally { await b.close(); closeStatic(); }
