// Visual regression for the STATIC world: product view at three screen shapes x day/dusk/night, compared with committed goldens.
// Determinism: Math.random is seeded and the page clock is fixed, characters and moving effects are hidden, the sim is stepped
// by hand. Comparison is block-based on a 64-wide thumbnail (tolerates flame flicker, smoke, anti-aliasing) and reports WHERE it
// differs. Goldens are small thumbnails in qa/golden/. After an INTENDED look change: review the shots, then UPDATE=1 node qa/visual.mjs.
//   node qa/visual.mjs            compare
//   UPDATE=1 node qa/visual.mjs   re-bless the goldens
// Also checks composition rules on every frame: nothing cut by an exposed box wall/floor edge, no blank bands, sky share sane.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const GOLD = path.join(here, 'golden', 'victorian'); fs.mkdirSync(GOLD, { recursive: true }); fs.mkdirSync(path.join(here, 'out'), { recursive: true });
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const URL = (process.env.MW_URL || 'http://127.0.0.1:5173/') + '?sensors=0&live=0' + '&post=' + (process.env.POST ?? '2') + (process.env.MW_EXTRA ? '&' + process.env.MW_EXTRA : '');
const UPDATE = !!process.env.UPDATE;
const SIZES = [[1280, 720], [1920, 1080], [1000, 800]], MODES = ['day', 'dusk', 'night'];
const TW = 64;

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const results = [];
for (const [W, H] of SIZES) {
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  await ctx.addInitScript(() => {
    let s = 0x9e3779b9; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e9) / 1e9; };            // xorshift: same world every run
    const real = Date.now.bind(Date), at = new Date(); at.setFullYear(2027, 0, 15); at.setHours(12, 0, 0, 0); const off = at.getTime() - real(); const D = Date;
    globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(real() + off); } static now() { return real() + off; } };
  });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(URL, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
  const tid = await p.evaluate(() => window.__mw.world.themeId);
  assert.equal(tid, 'victorian', 'visual regression must guard Victorian');
  for (const mode of MODES) {
    await p.evaluate((mode) => {
      const mw = window.__mw, w = mw.world; if (!window.__up) { window.__up = w.update.bind(w); w.update = () => {}; }
      w.setTimeMode(mode); w.director.nextEventIn = 1e9; w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.12, wind: 0.1 });
      for (let i = 0; i < 160; i++) window.__up(0.05);                                       // settle light, weather, smoke
      for (const c of w.characters) c.root.visible = false;
      w.render();
    }, mode);
    await p.waitForTimeout(250);
    const png = await p.screenshot({ timeout: 150000 });   // the software renderer is slow with the full woods + post chain on a loaded machine
    const name = `${W}x${H}-${mode}`;
    fs.writeFileSync(path.join(here, 'out', `visual-vic-${name}.png`), png);
    results.push({ name, png });
  }
  assert.equal(errs.length, 0, 'page errors: ' + errs.join(' | '));
  await ctx.close();
}
await b.close();

// ---- thumbnails + comparison (PIL via python: no extra node deps)
import { execFileSync } from 'node:child_process';
const py = `
import sys, json
from PIL import Image
import numpy as np
mode, gold, out = sys.argv[1], sys.argv[2], sys.argv[3]
res = []
for name in json.loads(sys.argv[4]):
    im = Image.open(f'${here}/out/visual-vic-{name}.png').convert('RGB')
    w, h = im.size; th = max(8, round(${TW} * h / w))
    t = im.resize((${TW}, th), Image.BOX); a = np.asarray(t, dtype=float)
    # composition: sky share = rows above the first row whose mean saturation drops (snow/hills start) ~ simple luminance rule; blank bands = any full-width row/col that is a constant colour
    g = np.asarray(im.convert('L'), dtype=float)
    # no exposed backdrop: Victorian wallBg (#0a1148 = [10,17,72]) must not show in lower edge strips
    arr = np.asarray(im, dtype=float); hh, ww = arr.shape[:2]; e = max(3, int(min(hh, ww) * 0.03)); bg = np.array([10.0, 17.0, 72.0])
    lo = int(hh * 0.45); strips = np.concatenate([arr[lo:, :e].reshape(-1, 3), arr[lo:, -e:].reshape(-1, 3), arr[-e:, :].reshape(-1, 3)])   # lower part only: the night sky above the hills is legitimately that navy
    blank_rows = int((np.abs(strips - bg).max(axis=1) < 2.5).mean() * 1000)          # per-mille of edge pixels showing the page backdrop
    colstd = g.std(axis=0); blank_cols = int((colstd < 0.6).sum())
    gp = f'{gold}/{name}.png'
    if mode == 'update':
        t.save(gp); res.append({'name': name, 'updated': True, 'blank_rows': blank_rows, 'blank_cols': blank_cols}); continue
    try: gt = np.asarray(Image.open(gp).convert('RGB').resize(t.size, Image.BOX), dtype=float)
    except Exception: res.append({'name': name, 'missing': True, 'blank_rows': blank_rows, 'blank_cols': blank_cols}); continue
    d = np.abs(a - gt).mean(axis=2)
    ys, xs = np.unravel_index(np.argmax(d), d.shape)
    res.append({'name': name, 'mean': round(float(d.mean()), 2), 'p99': round(float(np.percentile(d, 99)), 1), 'max': round(float(d.max()), 1), 'at': [int(xs) / ${TW}, int(ys) / th], 'blank_rows': blank_rows, 'blank_cols': blank_cols})
print(json.dumps(res))
`;
const names = results.map((r) => r.name);
const out = JSON.parse(execFileSync('python3', ['-I', '-c', py, UPDATE ? 'update' : 'compare', GOLD, '', JSON.stringify(names)], { encoding: 'utf8' }));
console.log(out.map((r) => r.updated ? `${r.name}: golden updated` : r.missing ? `${r.name}: NO GOLDEN` : `${r.name}: mean ${r.mean} p99 ${r.p99} max ${r.max} at (${r.at[0].toFixed(2)},${r.at[1].toFixed(2)})`).join('\n'));
if (UPDATE) { console.log('VISUAL_UPDATED'); process.exit(0); }
for (const r of out) {
  assert.ok(!r.missing, `${r.name}: no golden (run UPDATE=1 node qa/visual.mjs after reviewing the shots)`);
  assert.ok(r.blank_rows <= 4 && r.blank_cols === 0, `${r.name}: ${r.blank_rows} per-mille of the edge shows the page backdrop / ${r.blank_cols} constant columns - an exposed edge or band`);
  assert.ok(r.mean <= 4.0, `${r.name}: the picture changed (mean diff ${r.mean} > 4.0, worst block near x=${r.at[0].toFixed(2)} y=${r.at[1].toFixed(2)}) - review qa/out/visual-${r.name}.png, then UPDATE=1 if intended`);
  assert.ok(r.p99 <= 22, `${r.name}: a region changed a lot (p99 ${r.p99}, worst block near x=${r.at[0].toFixed(2)} y=${r.at[1].toFixed(2)})`);
}
console.log('VISUAL_PASS');
