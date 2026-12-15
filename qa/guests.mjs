// Visitors are real people: every stranger scenario must bring a rigged guest in through the edge of town with a REAL walk cycle, stand somewhere
// in view long enough to read what they are doing, never walk through a bench, the fire, a house or a villager, and leave by the OTHER gate.
// The same analysis (qa/_guest-metrics.mjs) also judges three deliberately bad visitors; if it does not flag them the checks are decoration.
//   node qa/guests.mjs                  IDS=lostTraveler,fortuneTeller   SEEDS=1,2   CONTROLS=0 to skip the negative controls
import assert from 'node:assert/strict';
import { quietScenarios } from './quiet-scenarios.mjs';
import { analyzeGuest, analyzeBear } from './_guest-metrics.mjs';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
let base = process.env.MW_URL || 'http://127.0.0.1:5173/';
let closeStatic = () => {};
if (process.env.REPO) {   // serve a repo copy ourselves (read-only, no node_modules needed): REPO=/path/to/clone node qa/guests.mjs
  const http = await import('node:http'), fs = await import('node:fs'), path = await import('node:path'), root = path.resolve(process.env.REPO);
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary' };
  const ALLOW = ['/index.html', '/styles.css', '/src/', '/companion/', '/models/', '/vendor/', '/assets/'];
  const srv = http.createServer((req, res) => { let q = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (q === '/') q = '/index.html'; const f = path.normalize(path.join(root, q)); if (!f.startsWith(root + path.sep) || !ALLOW.some((a) => q === a || q.startsWith(a))) { res.writeHead(404); return res.end(); } fs.readFile(f, (e, buf) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(buf); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}/`; closeStatic = () => srv.close();
}
const STRANGERS = ['peddlerCart', 'travelingMusician', 'mysteryParcel', 'lostTraveler', 'theStatue', 'fortuneTeller', 'puppetShow', 'mailCoach', 'bearAtTheEdge', 'tinkerAndKettle', 'wanderingPhotographer'];
const ANIMALS = new Set(['bearAtTheEdge']);        // visitors that are not people: judged by analyzeBear, not analyzeGuest
const ids = process.env.IDS ? process.env.IDS.split(',') : STRANGERS;
const seeds = (process.env.SEEDS || '1').split(',').map(Number);
const EXEMPT_GATE = new Set((process.env.EXEMPT_GATE || '').split(',').filter(Boolean));   // scenarios whose visitor legitimately leaves the way they came (none, by design)
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const out = []; const problems = [];
const record = (p) => p.evaluate(({ id }) => {
  const mw = window.__mw, w = mw.world, H = mw.happenings, T = mw.THREE;
  const ordinary = w.theme.tasks.filter((t) => ['buildProject', 'repairHouse', 'marketRun', 'postRound', 'woodRun'].includes(t.id)).map((t) => [t, t.weight]);
  for (const [t] of ordinary) t.weight = () => 0;
  H.setMode('off'); w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 });
  for (let i = 0; i < 100; i++) w.update(0.05);
  for (const c of w.characters) if (c.hidden) c.brain.exitHome();
  for (let i = 0; i < 120; i++) w.update(0.05);
  window.__quietScenarios();
  const rootN = () => w.theme.group.children.find((g) => g.name === 'happenings').children.length, base0 = rootN();
  const led0 = H.ledger.damage.length + H.ledger.upgrades.filter((u) => u.state === 'built').length;
  const def = H.scenarios.get(id), t0 = w.t, r = H.force(id);
  if (!r) return { id, started: false, errors: [...H.errors] };
  const solid = w.obstacles.filter((o) => !o.soft), soft = w.obstacles.filter((o) => o.soft), v = new T.Vector3();
  const depth = (o, x, z) => (o.type === 'circle' ? o.r - Math.hypot(x - o.x, z - o.z) : (x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1 ? Math.min(x - o.x0, o.x1 - x, z - o.z0, o.z1 - z) : -1));
  const steps = [], last = new Map(); const maxSim = (def.maxDur || 180) + 30;
  while (H.runs.some((x) => x.def.id === id) && w.t - t0 < maxSim) {
    w.update(0.05);
    const guests = [];
    for (const g of (w.extraBodies || [])) {
      const p = g.root.position, lp = last.get(g), sp = lp ? Math.hypot(p.x - lp.x, p.z - lp.z) / 0.05 : 0; last.set(g, { x: p.x, z: p.z });
      const yaw = g.root.rotation.y; let fL = null, fR = null;
      if (g.bones?.footL && g.bones?.footR) { g.bones.footL.getWorldPosition(v); fL = (v.x - p.x) * Math.sin(yaw) + (v.z - p.z) * Math.cos(yaw); g.bones.footR.getWorldPosition(v); fR = (v.x - p.x) * Math.sin(yaw) + (v.z - p.z) * Math.cos(yaw); }
      let ob = 0, obName = null; for (const o of solid) { const d = depth(o, p.x, p.z); if (d > ob) { ob = d; obName = o.name || o.type; } }
      for (const o of soft) { const d = depth(o, p.x, p.z) - 0.2; if (d > ob) { ob = d; obName = 'bench'; } }
      let vmin = 9; for (const c of w.characters) if (!c.hidden) vmin = Math.min(vmin, Math.hypot(c.root.position.x - p.x, c.root.position.z - p.z));
      guests.push({ n: g.name, x: +p.x.toFixed(2), z: +p.z.toFixed(2), sp: +sp.toFixed(2), pose: g.pose, fL: fL == null ? null : +fL.toFixed(3), fR: fR == null ? null : +fR.toFixed(3), ob, obName, vmin });
    }
    let bear = null;
    for (const r2 of H.runs) for (const o of r2.props) if (o.name === 'brownBear') {
      const q = o.getWorldPosition(v), lp = last.get(o), sp2 = lp ? Math.hypot(q.x - lp.x, q.z - lp.z) / 0.05 : 0; last.set(o, { x: q.x, z: q.z });
      bear = { x: +q.x.toFixed(2), z: +q.z.toFixed(2), sp: +sp2.toFixed(2), legs: o.children.filter((c) => c.isGroup).slice(1).map((c) => +c.rotation.x.toFixed(3)) };
    }
    steps.push({ t: +(w.t - t0).toFixed(2), guests, bear });
  }
  const hist = H.history.filter((h) => h.id === id).pop() || null;
  for (let i = 0; i < 60; i++) w.update(0.05);
  const res = { id, started: true, reason: hist?.reason ?? 'missing', ok: hist?.ok ?? false, dur: +(w.t - t0).toFixed(1), violations: hist?.conservation?.violations || [], leaked: rootN() - base0 - ((H.ledger.damage.length + H.ledger.upgrades.filter((u) => u.state === 'built').length) - led0), errors: [...H.errors], steps, end: { extraBodies: (w.extraBodies || []).length, poolBusy: window.__mw.happenings.guestsBusy?.() ?? 0 } };
  for (const [t, wt] of ordinary) t.weight = wt;
  H.errors.length = 0; return res;
}, { id: p.__id });

async function fresh(seed) {
  const p = await b.newPage({ viewport: { width: 900, height: 506 } });
  await p.addInitScript((seed) => { let s = seed; Math.random = () => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296); window.requestAnimationFrame = () => 0; }, seed);
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.errs = errs;
  await p.goto(base + '?theme=victorian&sensors=0&live=0&post=0', { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18 && window.__mw?.happenings && window.__mw?.props?.propsLoaded?.(), null, { timeout: 300000, polling: 100 });
  await p.evaluate((src) => { window.__quietScenarios = (0, eval)('(' + src + ')'); const w = window.__mw.world; w.director.nextEventIn = 1e9; w.setTimeMode('day'); for (let i = 0; i < 300; i++) w.update(0.05); }, quietScenarios.toString());
  return p;
}

try {
  for (const seed of seeds) for (const id of ids) {
    const p = await fresh(seed); p.__id = id;
    const tr = await record(p);
    const res = tr.started === false ? { fails: ['did not start'], facts: {} } : ANIMALS.has(id) ? analyzeBear(tr) : analyzeGuest(tr, { expectOtherGate: !EXEMPT_GATE.has(id) });
    if (ANIMALS.has(id) && !res.fails.length && process.env.CONTROLS !== '0') {   // negative control for the animal metric: the same walk with the legs held still must be flagged
      const frozen = { ...tr, steps: tr.steps.map((s) => ({ ...s, bear: s.bear && { ...s.bear, legs: s.bear.legs.map(() => 0) } })) };
      const c = analyzeBear(frozen); if (!c.fails.some((f) => /legs do not swing/.test(f))) { res.fails.push('negative control: a bear with frozen legs was NOT flagged'); }
      else console.log('ok   control bear-frozen-legs flagged: ' + c.fails.find((f) => /legs/.test(f)));
    }
    if (p.errs.length) res.fails.push('page errors: ' + p.errs.slice(0, 2).join(' | '));
    console.log(res.fails.length ? 'FAIL' : 'ok  ', id.padEnd(22), 'seed', seed, 'dur', tr.dur ?? '-', JSON.stringify(res.facts).slice(0, 330), res.fails.length ? '\n      ' + res.fails.join('\n      ') : '');
    out.push({ id, seed, ...res }); if (res.fails.length) problems.push({ id, seed, fails: res.fails });
    await p.close();
  }
  // negative controls: three visitors that break the rules ON PURPOSE must each be flagged by the same analysis
  if (process.env.CONTROLS !== '0') {
    const p = await fresh(1);
    await p.evaluate(() => {
      const H = window.__mw.happenings, base = { cat: 'qa', maxDur: 120, cooldown: 0, watch: 1, dormant: 1, major: false, weight: () => 0 };
      const street = { x: -1.5, z: -9 };
      // 1. in through the left gate, 14 m up the street, straight back out the left gate: no stop, no action
      H.scenarios.set('qaBareTurn', { id: 'qaBareTurn', ...base, *run(HH) { const g = HH.guest([], { side: 'left' }); if (!g) return; yield HH.walk(g, street, { tol: 0.5 }); yield HH.leave(g, { side: 'left', farewell: false }); } });
      // 2. walks properly but the rig's animation is dead: the root moves, the feet do not
      H.scenarios.set('qaFrozenFeet', { id: 'qaFrozenFeet', ...base, *run(HH) { const g = HH.guest([], { side: 'left' }); if (!g) return; g.mixer.update = () => {}; yield HH.walk(g, street, { tol: 0.5 }); yield HH.wait(4); yield HH.leave(g, { side: 'right', farewell: false }); } });
      // 3. stops in the street, then is dragged straight through the plaza bonfire
      H.scenarios.set('qaThroughFire', { id: 'qaThroughFire', ...base, *run(HH) { const g = HH.guest([], { side: 'left' }); if (!g) return; yield HH.walk(g, street, { tol: 0.5 }); yield HH.wait(4); const f = HH.geo.fire; HH.each(() => { g.root.position.x = f.x; g.root.position.z = f.z; return false; }); yield HH.wait(1); yield HH.leave(g, { side: 'right', farewell: false }); } });
    }).catch((e) => { problems.push({ id: 'controls', fails: ['could not register controls: ' + e.message] }); });
    const expect = { qaBareTurn: /U-turn|gate they came in by|never stands/, qaFrozenFeet: /no walk cycle/, qaThroughFire: /walks into/ };
    for (const cid of Object.keys(expect)) {
      p.__id = cid; const tr = await record(p);
      const res = tr.started === false ? { fails: ['did not start'] } : analyzeGuest(tr);
      const flagged = res.fails.some((f) => expect[cid].test(f));
      console.log(flagged ? 'ok  ' : 'FAIL', 'control', cid.padEnd(14), flagged ? 'flagged: ' + res.fails.filter((f) => expect[cid].test(f))[0] : 'NOT FLAGGED: ' + JSON.stringify(res.fails));
      if (!flagged) problems.push({ id: 'control:' + cid, fails: ['negative control was not flagged'] });
      await p.evaluate(() => { const H = window.__mw.happenings; H.stop(); });
    }
    await p.close();
  }
} finally { await b.close(); closeStatic(); }
if (process.env.OUT) (await import('node:fs')).writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
console.log(problems.length ? 'GUESTS_RED ' + JSON.stringify(problems).slice(0, 1500) : `GUESTS_PASS scenarios=${ids.length} seeds=${seeds.length}`);
process.exit(problems.length ? 1 : 0);
