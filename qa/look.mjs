// QA-only look camera: render the live world from the PRODUCT camera or from a close-up camera aimed at a world point.
//   node qa/look.mjs out.png                      product view
//   X=-3.2 Z=2.6 MODE=night DIST=7 FOV=30 node qa/look.mjs fire.png     close-up at (X,Z)
// env: MODE day|dusk|night, W/H viewport, POST=0|1|2 (look flag), ADVANCE seconds of sim first, URL base.
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const out = process.argv[2] || 'qa/out/look.png';
const W = +(process.env.W || 1440), H = +(process.env.H || 820);
const q = new URLSearchParams({ sensors: '0', live: '0', dev: '1' }); if (process.env.POST != null) q.set('post', process.env.POST);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage({ viewport: { width: W, height: H } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto((process.env.MW_URL || 'http://127.0.0.1:5173/') + '?' + q, { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 90000 });
await p.evaluate(({ mode, adv, X, Z, DIST, FOV, ELEV }) => {
  const mw = window.__mw, w = mw.world, up = w.update.bind(w); w.update = () => {};
  w.setTimeMode(mode); w.settleHour?.(); w.director.nextEventIn = 1e9;
  for (let i = 0; i < adv * 20; i++) up(0.05);
  if (X != null) {
    const cam = w.camera; w._camera = () => {};                                  // freeze: the harness owns the camera for this shot
    const el = (ELEV ?? 28) * Math.PI / 180;
    cam.position.set(X, Math.sin(el) * DIST + 0.4, Z + Math.cos(el) * DIST); cam.quaternion.identity(); cam.fov = FOV; cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); cam.lookAt(X, 0.5, Z); cam.updateMatrixWorld(true);
  } else for (let i = 0; i < 2; i++) up(0.05);
  w._light(); w.render();
}, { mode: process.env.MODE || 'day', adv: +(process.env.ADVANCE || 30), X: process.env.X != null ? +process.env.X : null, Z: +(process.env.Z || 0), DIST: +(process.env.DIST || 7), FOV: +(process.env.FOV || 30), ELEV: process.env.ELEV != null ? +process.env.ELEV : null });
await p.waitForTimeout(300); await p.screenshot({ path: out });
console.log(JSON.stringify({ out, errs }));
await b.close();
