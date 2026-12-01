import fs from 'node:fs';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto('http://127.0.0.1:5173', { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.theme);
await page.evaluate(() => { document.querySelector('#optLive').checked = false; });
await page.click('#goNoSensors');
await page.keyboard.press('2');
await page.click('#timeSeg button[data-v="day"]');
await page.evaluate(() => { window.__mw.advance(3); const s = window.__mw.world.theme.props.snowman; s.set(1); window.__mw.advance(1); });
const info = await page.evaluate(() => {
  const s = window.__mw.world.theme.props.snowman;
  const THREE_v = (o) => { const v = {}; o.getWorldPosition({ set(x, y, z) { v.x = x; v.y = y; v.z = z; }, x: 0, y: 0, z: 0, setFromMatrixPosition() { } }); return v; };
  const w = window.__mw.world; const g = s.group; g.updateWorldMatrix(true, false);
  const e = g.matrixWorld.elements;
  return { progress: s.progress, groupVisible: g.visible, parentVisible: g.parent?.visible, pos: [e[12], e[13], e[14]], scale: g.scale.x, kids: g.children.map((c) => [c.type, c.visible, +c.position.y.toFixed(2), c.scale.x.toFixed(2)]),
    theme: w.themeId };
});
console.log(JSON.stringify(info));
const pos = await page.evaluate(() => { const w = window.__mw.world; const v = new w.camera.position.constructor(3.5, 0.8, 1.7).project(w.camera); const r = w.renderer.domElement.getBoundingClientRect(); return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height }; });
await page.evaluate(() => window.__mw.world.render()); await page.waitForTimeout(400);
await page.screenshot({ path: '/home/mm/microworlds/qa/out/debug-snowman.png', clip: { x: pos.x - 150, y: pos.y - 150, width: 300, height: 300 } });
console.log('clip around', JSON.stringify(pos));
await browser.close();
