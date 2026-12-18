// Tight character-level close-up + motion-strip visual audit for Microworlds.
// Usage: node qa/closeup-audit.mjs [url] [outDir]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const URL = process.argv[2] || 'http://127.0.0.1:5498/?theme=victorian&sensors=0&live=0';
const OUT = process.argv[3] || '/home/mm/.hermes/profiles/cody/cache/scratch/closeup';
mkdirSync(OUT, { recursive: true });

const { chromium } = await import('/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => Boolean(window.__mw?.world?.characters?.length), { timeout: 25000 });
await page.waitForTimeout(2500);

// Helper: project all visible characters to 2D screen coords
const sampleChars = () => page.evaluate(() => {
  const w = window.__mw.world;
  const cam = w.persp;
  const W = window.innerWidth, H = window.innerHeight;
  const out = [];
  for (const ch of w.characters) {
    if (ch.hidden) continue;
    const p = ch.root.position.clone();
    p.y += 0.55;
    p.project(cam);
    if (p.z < -1 || p.z > 1) continue;
    const sx = (p.x * 0.5 + 0.5) * W;
    const sy = (-p.y * 0.5 + 0.5) * H;
    if (sx < 80 || sx > W - 80 || sy < 80 || sy > H - 80) continue;
    out.push({
      name: ch.name,
      task: ch.brain?.task?.id || 'idle',
      state: ch.brain?.state || 'none',
      pose: ch.pose || 'idle',
      moving: Boolean(ch.moving),
      x: +ch.x.toFixed(2),
      y: +ch.root.position.y.toFixed(2),
      z: +ch.z.toFixed(2),
      sx: Math.round(sx),
      sy: Math.round(sy),
    });
  }
  // Prefer characters closest to foreground (larger z) and doing interesting tasks
  out.sort((a, b) => b.z - a.z);
  return out;
});

const manifest = { url: URL, errors, captures: [] };
const chars = await sampleChars();
const picked = chars.slice(0, 3);

for (const c of picked) {
  const safeTask = c.task.replace(/[^a-z0-9_-]/gi, '_');
  const frames = [];
  for (let f = 0; f < 2; f++) {
    if (f > 0) await page.waitForTimeout(700);
    const live = (await sampleChars()).find((o) => o.name === c.name) || c;
    const size = 140;
    const clip = {
      x: Math.max(0, Math.min(1280 - size, live.sx - size / 2)),
      y: Math.max(0, Math.min(720 - size, live.sy - size / 2)),
      width: size,
      height: size,
    };
    const file = join(OUT, `${c.name}_${safeTask}_f${f}.png`);
    await page.screenshot({ path: file, clip });
    frames.push({ f, file, task: live.task, pose: live.pose, y: live.y, sx: live.sx, sy: live.sy });
  }
  manifest.captures.push({ name: c.name, initialTask: c.task, frames });
}

writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
await browser.close();
console.log('CLOSEUP_AUDIT_OK', JSON.stringify({ count: manifest.captures.length, errors: errors.length, out: OUT }));
if (errors.length) process.exit(1);
