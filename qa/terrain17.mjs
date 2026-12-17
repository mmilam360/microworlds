// Terrain-17 QA: real Victorian ground contact, curb walking, snowman blocker lifecycle, large snow-pile
// avoidance/cleanup in a real browser. Serves this worktree on 127.0.0.1:5374 and closes it afterwards.
//   node qa/terrain17.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 5374);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };
const allowed = ['/index.html', '/tv.html', '/sensor.html', '/styles.css', '/src/', '/companion/', '/models/', '/vendor/', '/assets/', '/docs/art-reference.png'];
const server = http.createServer((req, res) => {
  let q = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (q === '/') q = '/index.html';
  const f = path.normalize(path.join(ROOT, q));
  if (!f.startsWith(ROOT + path.sep) || !allowed.some((a) => q === a || q.startsWith(a))) { res.writeHead(404); return res.end('not found'); }
  fs.readFile(f, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(PORT, '127.0.0.1', resolve); });
const base = `http://127.0.0.1:${PORT}/`;
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 506 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errs.push(m.text().slice(0, 240)); });
  await page.addInitScript(() => {
    let s = 7; Math.random = () => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296);
    window.requestAnimationFrame = () => 0;
  });
  await page.goto(base + '?theme=victorian&sensors=0&live=0&post=0', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__mw?.world?.characters?.length === 18 && window.__mw?.happenings && window.__mw?.world?.theme?.props?.terrainObstacles, null, { timeout: 300000, polling: 100 });

  const res = await page.evaluate(() => {
    const mw = window.__mw, w = mw.world, T = mw.THREE, th = w.theme, H = mw.happenings, P = th.props;
    w.director.nextEventIn = 1e9; H.setMode('off'); H.stop();
    for (let i = 0; i < 400 && H.runs.length; i++) w.update(0.05);
    w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.05 });
    const tick = (n = 1) => { for (let i = 0; i < n; i++) w.update(0.05); };
    tick(20);
    const ice = th.spots.iceFish[0], bank = th.spots.pondEdge[0];
    const heights = {
      slab: P.terrain.height(0, -10), snow: P.terrain.height(-10, 9.5), snowman: P.terrain.height(P.folk[0].x, P.folk[0].z),
      ice: th.groundY(ice.x, ice.z), iceLift: +(th.groundY(ice.x, ice.z) - th.groundY(0, 6)).toFixed(4),
      bank: th.groundY(bank.x, bank.z), rimLift: +(th.groundY(bank.x, bank.z) - th.groundY(0, 6)).toFixed(4),
      snowmanGroupY: P.folk[0].sm.group.position.y,
    };
    // find a clear curb crossing on the east side of the main street (only that slab is present there)
    const kai = w.characters.find((c) => c.name === 'Kai');
    for (const c of w.characters) if (c !== kai) { c.brain.endTask?.(); c.brain.frozen = true; c.hidden = true; c.root.visible = false; }
    const iso = () => {
      kai.brain.endTask?.(); kai.brain.cancelMicro(); kai.brain.react = null; kai.brain.forceNext = null; kai.brain.cmd = false;
      kai.hidden = false; kai.root.visible = true; kai.brain.frozen = false; kai.brain.state = 'idle'; kai.brain.timer = 1e9; kai.pose = 'idle';
      kai.holdItem(null); w.release(kai);
    };
    const walkLine = (x0, x1, z) => {
      iso();
      kai.root.position.set(x0, th.groundY(x0, z), z);
      for (let i = 0; i < 10; i++) w.update(0.05);
      kai.brain.command(x1, z);
      let prevY = kai.root.position.y, maxStep = 0, maxLag = 0, reached = false, minX = 9, maxX = -9;
      const poses = new Set();
      for (let i = 0; i < 30 * 20 && !reached; i++) {
        w.update(0.05);
        const p = kai.root.position, gy = th.groundY(p.x, p.z);
        maxStep = Math.max(maxStep, Math.abs(p.y - prevY)); prevY = p.y;
        maxLag = Math.max(maxLag, Math.abs(p.y - gy));
        poses.add(kai.pose);
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        if (Math.hypot(p.x - x1, p.z - z) < 0.22) reached = true;
      }
      return { reached, maxStep: +maxStep.toFixed(4), maxLag: +maxLag.toFixed(4), startY: +th.groundY(x0, z).toFixed(3), endY: +th.groundY(x1, z).toFixed(3), y: +kai.root.position.y.toFixed(3), maxX: +maxX.toFixed(2), poses: [...poses] };
    };
    let cz = null;
    for (let z = 10; z >= -43; z -= 0.5) {
      if ([2.6, 3.1, 3.7, 4.3, 4.9].every((x) => w.free({ x, z }))) { cz = z; break; }
    }
    const down = walkLine(2.8, 4.9, cz);
    const up = walkLine(4.9, 2.8, cz);

    // large temporary snow pile: blocker appears at world coords, ordinary walker detours, cleanup removes it
    const baselineObstacles = w.obstacles.length;
    let pile = null;
    H.scenarios.set('qaPile17', { id: 'qaPile17', cat: 'qa', maxDur: 90, cooldown: 0, watch: 1, dormant: 1, major: false, weight: () => 0,
      *run(HH) { pile = HH.prop(HH.kit.snowPile(0.75, 0.4), { at: { x: 0, z: -12 }, origin: 'natural' }); yield 80; } });
    H.force('qaPile17');
    tick(12);
    const pileOb = w.obstacles.find((o) => o.name === 'snowPile') || null;
    const box = new T.Box3().setFromObject(pile);
    const cx = (box.min.x + box.max.x) / 2, czp = (box.min.z + box.max.z) / 2;
    iso();
    kai.root.position.set(-4.5, th.groundY(-4.5, -12), -12);
    for (let i = 0; i < 20; i++) w.update(0.05);
    kai.brain.command(4.5, -12);
    let minD = 99, reached = false;
    for (let i = 0; i < 40 * 20 && !reached; i++) {
      w.update(0.05);
      const p = kai.root.position;
      minD = Math.min(minD, Math.hypot(p.x - cx, p.z - czp));
      if (Math.hypot(p.x - 4.5, p.z + 12) < 0.6) reached = true;
    }
    const pileName = pile?.name || null;
    H.stop('qaPile17');
    for (let i = 0; i < 400 && H.runs.length; i++) w.update(0.05);
    tick(4);
    const afterPileObstacles = w.obstacles.filter((o) => o.name === 'snowPile').length;
    const afterPileTotal = w.obstacles.length;

    // persistent damage drift: world coords + ledger fix cleanup
    const before = new Set(P.happenings && th.group.children.find((g) => g.name === 'happenings').children);
    const drift = H.ledger.add('drift', { x: -6, z: -8, yaw: 1.1, sev: 1 });
    tick(8);
    const rootH = th.group.children.find((g) => g.name === 'happenings');
    const newChild = rootH.children.find((c) => !before.has(c));
    const dbox = newBox(newChild);
    const driftOb = w.obstacles.filter((o) => o.name === 'snowPile').sort((a, b) => Math.hypot(a.x + 6, a.z + 8) - Math.hypot(b.x + 6, b.z + 8))[0] || null;
    const driftCenter = dbox ? { x: (dbox.min.x + dbox.max.x) / 2, z: (dbox.min.z + dbox.max.z) / 2 } : null;
    H.ledger.fix(drift);
    tick(8);
    const afterDrift = w.obstacles.filter((o) => o.name === 'snowPile' && Math.hypot(o.x + 6, o.z + 8) < 1.2).length;
    function newBox(o) { return o ? new T.Box3().setFromObject(o) : null; }

    // snowman: real stage placement adds its circle; melting keeps it solid until the figure fades, then removes it
    const f = P.folk[0];
    const mara = w.characters.find((c) => c.name === 'Mara');
    for (const c of w.characters) if (c !== mara && c !== kai) { c.brain.frozen = true; c.hidden = true; c.root.visible = false; }
    mara.brain.endTask?.(); mara.brain.cancelMicro(); mara.brain.react = null; mara.brain.forceNext = null;
    mara.hidden = false; mara.root.visible = true; mara.brain.frozen = false; mara.brain.state = 'idle'; mara.brain.timer = 1e9; mara.pose = 'idle';
    f.sm.setStage(0); f.by = null; tick(2);
    const hadOb = !!f.ob;
    mara.root.position.set(f.x + 0.68, th.groundY(f.x + 0.68, f.z), f.z);
    mara.brain.snowSite = f; f.by = mara;
    const placeTask = th.tasks.find((t) => t.id === 'snowPlace');
    mara.brain.begin(placeTask);
    let snowOb = false;
    for (let i = 0; i < 6 * 20 && !snowOb; i++) { w.update(0.05); snowOb = !!f.ob && w.obstacles.includes(f.ob); }
    const placedStage = f.sm.stage;
    P.growth.refresh();
    if (!w.obstacles.includes(f.ob)) throw Error('growth removed snowman blocker');
    const snowObR = f.ob?.r ?? null;
    mara.brain.endTask?.(); mara.brain.frozen = true; mara.brain.state = 'idle'; mara.hidden = true; mara.root.visible = false;
    tick(8);
    f.sm.melt();
    tick(1);
    const obDuringMelt = !!f.ob && w.obstacles.includes(f.ob) && f.sm.visible;
    tick(360);
    const obAfterMelt = !!f.ob || w.obstacles.includes(f.ob);

    return {
      cz, heights, down, up,
      pile: { obstacle: pileOb ? { x: +pileOb.x.toFixed(3), z: +pileOb.z.toFixed(3), r: +pileOb.r.toFixed(3), terrain: !!pileOb.terrain } : null,
        worldCenter: { x: +cx.toFixed(3), z: +czp.toFixed(3) }, name: pileName, minD: +minD.toFixed(2), reached,
        after: afterPileObstacles, afterTotal: afterPileTotal, baselineObstacles },
      drift: { obstacle: driftOb ? { x: +driftOb.x.toFixed(3), z: +driftOb.z.toFixed(3), r: +driftOb.r.toFixed(3) } : null, center: driftCenter ? { x: +driftCenter.x.toFixed(3), z: +driftCenter.z.toFixed(3) } : null, after: afterDrift },
      snowman: { y: +f.y.toFixed(3), groupY: +f.sm.group.position.y.toFixed(3), hadOb, snowOb, snowObR, obDuringMelt, obAfterMelt, stage: placedStage, afterStage: f.sm.stage, visible: f.sm.visible },
    };
  });
  console.log(JSON.stringify(res, null, 2));
  assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
  // real heights
  assert.ok(Math.abs(res.heights.slab - 0.05) < 1e-6, 'cobble slab height');
  assert.ok(Math.abs(res.heights.snow) < 1e-6, 'snow height');
  assert.ok(Math.abs(res.heights.snowmanGroupY) < 1e-6 && Math.abs(res.snowman.groupY) < 1e-6, 'snowman sits on real snow');
  assert.equal(res.heights.iceLift, 0.075, 'pond ice lift contract');
  assert.ok(res.heights.rimLift < 0.01, 'pond bank is back on snow/street');
  // curb walking both directions: real height change, smooth damped feet, no step-down pose/pop
  assert.ok(res.cz != null, 'no clear curb crossing found');
  for (const [label, r] of [['down', res.down], ['up', res.up]]) {
    assert.ok(r.reached, label + ' walker never reached destination');
    assert.ok(Math.abs(r.startY - r.endY) > 0.045, label + ' line did not cross a real curb');
    assert.ok(r.maxStep < 0.012, `${label}: feet popped ${r.maxStep} m in one 50 ms frame`);
    assert.ok(r.maxLag < 0.04, `${label}: feet lagged terrain by ${r.maxLag} m`);
    assert.ok(!r.poses.includes('chairUp'), label + ' walker tripped into chairUp at the curb: ' + r.poses.join(','));
  }
  // large pile: true world coordinates, hard obstacle, ordinary detour, cleanup
  assert.ok(res.pile.obstacle && res.pile.obstacle.terrain, 'large pile has a terrain obstacle');
  assert.ok(Math.abs(res.pile.obstacle.x - res.pile.worldCenter.x) < 0.06 && Math.abs(res.pile.obstacle.z - res.pile.worldCenter.z) < 0.06, 'pile obstacle not at true world bbox centre');
  assert.ok(res.pile.reached, 'walker did not get past the pile');
  assert.ok(res.pile.minD >= res.pile.obstacle.r + 0.16, `walker clipped the large pile: minD ${res.pile.minD} vs r ${res.pile.obstacle.r}`);
  assert.equal(res.pile.after, 0, 'temporary pile obstacle leaked after cleanup');
  assert.equal(res.pile.afterTotal, res.pile.baselineObstacles, 'obstacle count not restored after pile cleanup');
  // persistent drift: true world centre under yaw, ledger fix removes blocker
  assert.ok(res.drift.obstacle && res.drift.center, 'drift obstacle missing');
  assert.ok(Math.abs(res.drift.obstacle.x - res.drift.center.x) < 0.08 && Math.abs(res.drift.obstacle.z - res.drift.center.z) < 0.08, 'rotated drift obstacle not at world bbox centre');
  assert.equal(res.drift.after, 0, 'drift obstacle leaked after ledger fix');
  // snowman lifecycle
  assert.equal(res.snowman.hadOb, false, 'stage 0 heap should not have a hard blocker before placing');
  assert.ok(res.snowman.snowOb && res.snowman.stage >= 1, 'placed snowman did not add its blocker');
  assert.ok(res.snowman.obDuringMelt, 'snowman blocker vanished while figure was still visibly melting');
  assert.equal(res.snowman.obAfterMelt, false, 'snowman blocker stayed after figure melted away');
  console.log('TERRAIN17_PASS');
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
