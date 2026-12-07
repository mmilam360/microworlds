// Lightning photosensitivity matrix: every strike kind is measured against the SAME scene's own pre-flash frame, dry and wet,
// at night and dusk. The original qa/lightning.mjs only measures a barely-damp night street, so a flash that lifts a dark,
// puddled (wetness ~0.85) street too much slipped through.
//   node qa/lightning-wet.mjs            (prints LIGHTNING_WET_PASS)
//   LW_PRINT=1 node qa/lightning-wet.mjs (prints the table, never asserts - for before/after comparisons)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-lightning-wet-'));
const PRINT_ONLY = !!process.env.LW_PRINT;

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await (await b.newContext({ viewport: { width: +(process.env.LW_W || 1280), height: +(process.env.LW_H || 720) } })).newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_FAILED|net::/.test(m.text())) errs.push(m.text().slice(0, 200)); });

await p.goto(`${BASE}?theme=victorian&sensors=0&live=0&post=2&stage=0&happen=0&dev=1&rainseed=77`, { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18, null, { timeout: 120000 });
await p.evaluate(() => {
  document.body.classList.add('nopanel');
  const w = window.__mw.world;
  window.__origUp = w.update.bind(w);
  w.update = () => {};
  w.director.nextEventIn = 1e9;
});

// scene: time of day + rain + a forced ground wetness, then settle with no strike active
async function prep(mode, wet) {
  return p.evaluate(({ mode, wet }) => {
    const w = window.__mw.world;
    w.setTimeMode(mode); w.settleHour();
    w.lightning.setEnabled(false);
    w.setRainRegime('downpour', { lock: true });
    w.setWeather({ precip: 'rain', intensity: +(window.__lwInt ?? 0.9), thunder: true, fog: +(window.__lwFog ?? 0.1), clouds: 1.0, wind: +(window.__lwWind ?? 0.55) });
    for (let i = 0; i < 100; i++) window.__origUp(0.05);
    w.setWetness(wet);
    for (let i = 0; i < 4; i++) window.__origUp(0.05);        // let the shader uniforms (wet, puddles) pick the forced value up
    w.setWetness(wet);
    w.lightning.active = null; w.lightning.skyFlash = 0; w.lightning.groundFlash = 0; w.lightning.boltIntensity = 0;
    w.boltFx.sync(w.lightning);
    window.__origUp(0.0005);
    w.render();
    return { wetness: w.rainStorm.wetness, puddles: w.rainStorm.puddles };
  }, { mode, wet });
}

const SCENES = (process.env.LW_SCENES ? JSON.parse(process.env.LW_SCENES) : [['night', 0], ['night', 0.85], ['dusk', 0], ['dusk', 0.85]]);
await p.evaluate((o) => Object.assign(window, o), { __lwInt: process.env.LW_INT ? +process.env.LW_INT : undefined, __lwFog: process.env.LW_FOG ? +process.env.LW_FOG : undefined, __lwWind: process.env.LW_WIND ? +process.env.LW_WIND : undefined });
const KINDS = ['mid', 'near'];
const meta = {};
for (const [mode, wet] of SCENES) {
  for (const kind of KINDS) {
    const tag = `${mode}-w${wet}-${kind}`;
    const m = await prep(mode, wet);
    meta[tag] = m;
    await p.screenshot({ path: path.join(TMP, `${tag}-pre.png`) });
    const st = await p.evaluate((kind) => {
      const w = window.__mw.world;
      w.lightning.setEnabled(true);
      w.triggerLightning(kind);
      window.__origUp(0.015);
      w.render();
      return { bolt: w.boltFx.mesh.visible };
    }, kind);
    meta[tag].bolt = st.bolt;
    await p.screenshot({ path: path.join(TMP, `${tag}-peak.png`) });
  }
}

const py = `
import json, sys
import numpy as np
from PIL import Image
TMP = sys.argv[1]; tags = json.loads(sys.argv[2])
def luma(fn):
    a = np.asarray(Image.open(f'{TMP}/{fn}').convert('RGB'), dtype=float)
    return a[:,:,0]*0.2126 + a[:,:,1]*0.7152 + a[:,:,2]*0.0722
out = {}
for t in tags:
    pre = float(luma(f'{t}-pre.png').mean()); pk = float(luma(f'{t}-peak.png').mean())
    out[t] = {'pre': round(pre, 2), 'peak': round(pk, 2), 'rel': round((pk - pre) / max(1.0, pre) * 100, 2), 'of255': round((pk - pre) / 255 * 100, 2)}
print(json.dumps(out))
`;
const tags = Object.keys(meta);
const res = JSON.parse(execFileSync('python3', ['-I', '-c', py, TMP, JSON.stringify(tags)], { encoding: 'utf8' }));
fs.rmSync(TMP, { recursive: true, force: true });
await b.close();

console.log('scene                 wet    pre    peak   rel%    of255%  bolt');
for (const t of tags) console.log(t.padEnd(21), String(meta[t].wetness.toFixed(2)).padStart(4), String(res[t].pre).padStart(7), String(res[t].peak).padStart(7), String(res[t].rel).padStart(7), String(res[t].of255).padStart(8), meta[t].bolt);
if (PRINT_ONLY) process.exit(0);

// The documented ceilings are mid <= +30% relative / +25% of full scale and near <= +35% / +35% (qa/lightning.mjs). This matrix holds the
// town to ~15% below the relative ones (mid +25%, near +30%): the same flash reads bigger on a darker or soaked plate, and a bolt that
// lands over a bright patch adds a few points, so a pass here keeps the documented ceilings true on a real wall.
const CAP = { mid: { rel: 25, of255: 25 }, near: { rel: 30, of255: 35 } };
for (const t of tags) {
  const kind = t.endsWith('near') ? 'near' : 'mid', r = res[t];
  assert.ok(meta[t].bolt, `${t}: the strike must still draw a visible bolt`);
  if (t.includes('-w0.85')) assert.ok(meta[t].wetness >= 0.8 && meta[t].puddles >= 0.7, `${t}: scene must actually be wet and puddled (${JSON.stringify(meta[t])})`);
  assert.ok(r.rel <= CAP[kind].rel, `${t}: relative luma lift ${r.rel}% exceeds the ${CAP[kind].rel}% cap`);
  assert.ok(r.of255 <= CAP[kind].of255, `${t}: lift ${r.of255}% of full scale exceeds the ${CAP[kind].of255}% cap`);
  assert.ok(r.rel > 12, `${t}: the flash must still read as a flash (only +${r.rel}%)`);
}
assert.deepEqual(errs, [], 'page errors: ' + errs.join(' | '));
console.log('LIGHTNING_WET_PASS');
