// Look at one happening: boots the town, forces a scenario, and writes a cropped screenshot around the action at chosen moments.
//   node qa/hap-shot.mjs kickabout --at=3,9,20            (seconds into the scenario)     --mode=day|night|dusk   --full  (whole frame too)
//   node qa/hap-shot.mjs windstorm --at=4,12 --weather=snow
// Output: qa/out/hap-<id>-<sec>.png (crop) and -full.png. Prints which villagers it used and where they were.
import fs from 'node:fs';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const args = process.argv.slice(2), id = args.find((a) => !a.startsWith('--'));
const opt = (k, d) => (args.find((a) => a.startsWith('--' + k + '=')) || '').split('=')[1] ?? d;
if (!id) { console.error('usage: node qa/hap-shot.mjs <scenario-id> [--at=3,9,20] [--mode=day] [--full]'); process.exit(2); }
const at = opt('at', '4,12').split(',').map(Number), mode = opt('mode', 'day'), OUT = '/home/mm/microworlds/qa/out', W = 1600, Hh = 900;
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const p = await b.newPage({ viewport: { width: W, height: Hh } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(m.text().slice(0, 240)); });
await p.goto(BASE + '?theme=victorian&sensors=0&live=0&dev=1', { waitUntil: 'load' });
await p.waitForFunction(() => window.__mw?.world?.characters?.length >= 12 && window.__mw?.happenings, null, { timeout: 120000 });
await p.evaluate(([mode, wx]) => { const w = window.__mw.world; document.body.classList.add('nopanel'); w.setTimeMode(mode); w.setWeather(wx === 'snow' ? { precip: 'snow', intensity: 0.4, clouds: 0.5, wind: 0.2 } : { precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 }); for (let i = 0; i < 600; i++) w.update(0.05); const H = window.__mw.happenings; H.setMode('off'); H.stop(); for (const c of w.characters) if (c.hidden) c.brain.exitHome(); for (let i = 0; i < 100; i++) w.update(0.05); }, [mode, opt('weather', 'none')]);
const r = await p.evaluate((id) => window.__mw.happenings.force(id), id);
console.log('forced', id, JSON.stringify(r));
let t = 0;
for (const s of at) {
  await p.evaluate((dt) => window.__mw.advance(dt), s - t); t = s;
  await p.waitForTimeout(700);
  const info = await p.evaluate(([W, H]) => {
    const mw = window.__mw, w = mw.world, THREE = mw.THREE, act = mw.happenings.runs.flatMap((r) => [...r.actors]);
    const pts = act.map((c) => [c.x, 1.0, c.z]);
    for (const r of mw.happenings.runs) for (const o of r.props) if (o.parent) pts.push([o.position.x, 0.6, o.position.z]);
    for (const d of mw.happenings.ledger.damage) pts.push([d.x, 0.4, d.z]);
    if (!pts.length) return { n: 0 };
    const sc = pts.map((q) => { const v = new THREE.Vector3(q[0], q[1], q[2]).project(w.camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; });
    const xs = sc.map((q) => q[0]), ys = sc.map((q) => q[1]);
    return { n: act.length, who: act.map((c) => `${c.name}:${c.pose}@${c.x.toFixed(1)},${c.z.toFixed(1)}`), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], active: mw.happenings.active().map((a) => a.id), dmg: mw.happenings.ledger.damage.length };
  }, [W, Hh]);
  if (args.includes('--full') || !info.box) await p.screenshot({ path: `${OUT}/hap-${id}-${s}-full.png` });
  if (info.box) {
    const pad = 150, [x0, y0, x1, y1] = info.box, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cw = Math.min(W, Math.max(560, x1 - x0 + pad * 2)), ch = Math.min(Hh, Math.max(350, y1 - y0 + pad * 2));
    const clip = { x: Math.max(0, Math.min(W - cw, cx - cw / 2)), y: Math.max(0, Math.min(Hh - ch, cy - ch / 2)), width: cw, height: ch };
    await p.screenshot({ path: `${OUT}/hap-${id}-${s}.png`, clip });
  }
  console.log(`t=${s}s`, JSON.stringify(info));
}
console.log('errors', JSON.stringify(errs));
await b.close();
