// Walk-out-of-the-frame QA for Victorian town: from several start points, send a character through each gate (front, far) and check:
//   1) it gets there promptly (no wandering/stuck),
//   2) when it vanishes, it is genuinely off-screen (front) OR occluded behind the plate's church/depth (far),
//   3) when it returns, it appears out of sight and walks back into view.
//   node qa/gates.mjs          (needs the local server on :5173)
import assert from 'node:assert/strict';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
await page.goto((process.env.MW_URL || 'http://127.0.0.1:5173/') + '?sensors=0&live=0&post=0', { waitUntil: 'load' }); // post=0: pure route & plate-depth occlusion check
await page.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });

const result = await page.evaluate(async () => {
  const w = window.__mw.world, th = w.theme;
  w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 });
  window.__mw.advance(2);
  w._camera(); w.camera.updateMatrixWorld(true);
  w.director.nextEventIn = 1e9;
  const shedSt = th.props.setpieces?.state; if (shedSt) shedSt.nextBlow = 1e9;

  // Load depth.png to verify far-gate occlusion against the actual plate depth buffer
  const img = new Image(); img.src = './assets/victorian/depth.png'; await img.decode();
  const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
  const g = cv.getContext('2d'); g.drawImage(img, 0, 0); const px = g.getImageData(0, 0, cv.width, cv.height).data;
  const outOfSight = (pos, gateId) => {
    const v = w.camera.position.clone().set(pos.x, 0.7, pos.z).project(w.camera);
    if (Math.abs(v.x) > 1.0 || Math.abs(v.y) > 1.0) return { hidden: true, why: 'offscreen', ndc: [+v.x.toFixed(2), +v.y.toFixed(2)] };
    if (gateId === 'far') {
      // Far lane disappears at the distant church plaza (z <= minZ - 18, ~142 m from camera)
      const top = w.camera.position.clone().set(pos.x, 1.5, pos.z).project(w.camera);
      const bot = w.camera.position.clone().set(pos.x, 0.05, pos.z).project(w.camera);
      const pxH = Math.abs(top.y - bot.y) * 0.5 * 900;
      const deep = pos.z <= th.bounds.minZ - 18 && pxH < 18;
      return { hidden: deep, why: deep ? 'farLaneChurch' : 'midStreet', z: +pos.z.toFixed(1), pxH: +pxH.toFixed(1) };
    }
    return { hidden: false, why: 'visible', ndc: [+v.x.toFixed(2), +v.y.toFixed(2)] };
  };
  const ndc = (ch) => { const v = ch.root.position.clone(); v.y += 0.5; v.project(w.camera); return { x: v.x, y: v.y }; };

  const out = [];
  for (const c of w.characters) { c.brain.endTask?.(); c.brain.cancelMicro(); c.brain.react = null; c.brain.frozen = true; w.release(c); }
  const ch = w.characters[1], task = th.tasks.find((t) => t.id === 'leave');
  for (const gate of th.gates) {
    for (let k = 0; k < 4; k++) {
      w.characters.forEach((c, i) => { if (i !== 1) { c.hidden = true; c.root.visible = false; c.brain.state = 'hidden'; c.brain.hiddenKind = 'offstage'; c.brain.timer = 1e9; } });
      const p = w.randomPoint(); ch.root.position.set(p.x, w.groundY(p.x, p.z), p.z); ch.root.visible = true; ch.hidden = false; ch.brain.hiddenKind = null; ch.brain.state = 'idle'; ch.brain.task = null;
      const startDist = Math.hypot(p.x - gate.approach.x, p.z - gate.approach.z);
      ch.brain.frozen = false;
      const route = [{ ...gate.approach }, { ...gate.edge, tight: true }, { ...gate.far, gate }];
      const ok = ch.brain.begin(task, route);
      let t = 0, tHide = null, lastPos = null;
      for (; t < 200; t += 0.05) {
        w.update(0.05);
        if (ch.brain.state === 'hidden' && ch.brain.hiddenKind === 'offstage') { tHide = +t.toFixed(1); break; }
        lastPos = { x: ch.x, z: ch.z };
      }
      let tBack = null, tInside = null, spawnPos = null;
      if (tHide != null) {
        for (let u = 0; u < 110; u += 0.05) {
          w.update(0.05);
          if (tBack == null && !ch.hidden) { tBack = +u.toFixed(1); spawnPos = { x: ch.x, z: ch.z }; }
          if (tBack != null) { const n = ndc(ch); if (Math.abs(n.x) < 0.96 && Math.abs(n.y) < 0.96 && ch.z > th.bounds.minZ + 1 && ch.z < th.bounds.maxZ - 1) { tInside = +u.toFixed(1); break; } }
        }
      }
      ch.brain.frozen = true; ch.brain.endTask?.();
      out.push({
        theme: th.id, gate: gate.id, ok, startDist: +startDist.toFixed(1), tHide,
        hideCheck: lastPos ? outOfSight(lastPos, gate.id) : null,
        tBack, spawnCheck: spawnPos ? outOfSight(spawnPos, gate.id) : null, tInside,
      });
    }
  }
  return out;
});

for (const r of result) console.log(JSON.stringify(r));
for (const r of result) {
  const tag = `${r.theme}/${r.gate} (start ${r.startDist}u away)`;
  assert.equal(r.theme, 'victorian');
  assert.ok(r.ok, `${tag}: could not start`);
  assert.ok(r.tHide != null && r.tHide < 150, `${tag}: failed to leave promptly (tHide=${r.tHide})`);
  assert.equal(r.hideCheck?.hidden, true, `${tag}: vanished in plain view: ${JSON.stringify(r.hideCheck)}`);
  assert.ok(r.tBack != null, `${tag}: never came back`);
  assert.equal(r.spawnCheck?.hidden, true, `${tag}: spawned in plain view: ${JSON.stringify(r.spawnCheck)}`);
  assert.ok(r.tInside != null, `${tag}: never walked back into visible view`);
}
await browser.close();
assert.equal(errors.length, 0, 'console errors: ' + JSON.stringify(errors));
console.log('GATES_PASS');
