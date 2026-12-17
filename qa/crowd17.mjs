// Forced slipAmbulance crowd proof (Playwright, local server on :5372).
// Exercises the large natural onlooker crowd and the original small variant:
//   - large: several bystanders arrive in staggered fashion, take distinct reachable open spots,
//     stay clear of the patient/carriers and cart lane, face the patient, never teleport/steal busy actors,
//     and the rescue still finishes cleanly; cancelling mid-gather releases every claimant.
//   - small: only the original single witness is cast and the rescue finishes cleanly.
//   node qa/crowd17.mjs            (MW_URL optional override; otherwise serves this worktree on 5372)
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 5372);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm',
  '.tflite': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary',
};
const ALLOW = ['/index.html', '/styles.css', '/src/', '/companion/', '/models/', '/vendor/', '/assets/'];
let server = null, BASE = process.env.MW_URL || null;
if (!BASE) {
  server = http.createServer((req, res) => {
    let q = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (q === '/') q = '/index.html';
    const file = path.normalize(path.join(ROOT, q));
    if (!file.startsWith(ROOT + path.sep) || !ALLOW.some((a) => q === a || q.startsWith(a))) { res.writeHead(404); return res.end('not found'); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(buf);
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(PORT, '127.0.0.1', resolve); });
  BASE = `http://127.0.0.1:${PORT}/`;
}
const URL = BASE + (BASE.includes('?') ? '&' : '?') + 'theme=victorian&sensors=0&live=0&post=0';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const SEED = Number(process.env.SEED || 17);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });

async function fresh() {
  const p = await b.newPage({ viewport: { width: 900, height: 506 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(m.text().slice(0, 240)); });
  await p.addInitScript((seed) => {
    let s = seed >>> 0;
    Math.random = () => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296);
  }, SEED);
  await p.goto(URL, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length >= 12 && window.__mw?.happenings, null, { timeout: 120000 });
  await p.evaluate(() => {
    const w = window.__mw.world;
    w.setTimeMode('day');
    w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.15, wind: 0.12 });
    for (let i = 0; i < 400; i++) w.update(0.05);
    const ordinary = w.theme.tasks.filter((t) => ['buildTown', 'buildProject', 'repairHouse', 'marketRun', 'postRound', 'woodRun'].includes(t.id));
    for (const t of ordinary) t.weight = () => 0;
    window.__mw.happenings.setMode('off');
    for (let i = 0; i < 100; i++) w.update(0.05);
    for (const c of w.characters) if (c.hidden) c.brain.exitHome();
    for (let i = 0; i < 120; i++) w.update(0.05);
    // drain any ordinary inventory activity the way the main battery does
    const H = window.__mw.happenings;
    const pending = () => w.characters.filter((c) => ordinary.some((t) => t.id === c.brain.task?.id));
    let ticks = 0;
    while (H.runs.length || pending().length) {
      if (ticks++ > 24000) throw new Error('fixture drain stalled');
      w.update(0.05);
    }
    H.errors.length = 0; H.history.length = 0;
  });
  p.errs = errs;
  return p;
}

// Force one branch by controlling only the scenario's first RNG draw; the rest of the town stays seeded normally.
const result = await (async () => {
  try {
    const report = {};

    // ---------------- 1) large crowd + rescue + clean finish ----------------
    {
      const p = await fresh();
      const large = await p.evaluate(() => {
        const mw = window.__mw, w = mw.world, H = mw.happenings;
        const busy = w.characters.find((c) => !c.hidden);
        busy.brain.frozen = true; busy.brain.scripted = 'qaBusy'; busy.brain.timer = 1e9;
        const rootN = () => w.theme.group.children.find((g) => g.name === 'happenings').children.length;
        const baseRoot = rootN(), t0 = w.t;
        const orig = Math.random; let first = true;
        Math.random = () => { if (first) { first = false; return 0.01; } return orig(); };
        const r = H.force('slipAmbulance');
        Math.random = orig;
        if (!r) return { started: false, errors: [...H.errors] };
        const run = H.runs.find((x) => x.id === r.id);
        const cast = [...run.actors];
        const names = cast.map((c) => c.name);
        const extras = names.slice(4);
        const extraSet = new Set(extras);
        const V = cast[0], K = cast[1], C0 = cast[2], C1 = cast[3];
        const lastPos = new Map(cast.map((c) => [c.name, { x: c.x, z: c.z }]));
        const arrivedAt = {}, watchPos = {}, departAt = {}, maxStep = {};
        let maxMove = 0, snapshots = null, sawCollapse = false, sawLie = false, cartMovedAt = null;
        for (let step = 0; step < 6000 && H.runs.some((x) => x.id === r.id); step++) {
          w.update(0.05);
          const t = +(w.t - t0).toFixed(2);
          if (V.pose === 'collapsed') sawCollapse = true;
          if (V.pose === 'lie') sawLie = true;
          for (const c of cast) {
            const lp = lastPos.get(c.name), d = Math.hypot(c.x - lp.x, c.z - lp.z);
            if (extraSet.has(c.name) || c === K) maxMove = Math.max(maxMove, d);
            if (extraSet.has(c.name)) {
              maxStep[c.name] = Math.max(maxStep[c.name] || 0, d);
              if (c.brain.state === 'travel' && c.brain.task?.id === 'hap:slipAmbulance' && departAt[c.name] == null && d > 0.01) departAt[c.name] = t;
              if (c.pose === 'watch' && arrivedAt[c.name] == null) {
                arrivedAt[c.name] = t;
                watchPos[c.name] = { x: c.x, z: c.z, yaw: c.root.rotation.y, pose: c.pose };
              }
            }
            lastPos.set(c.name, { x: c.x, z: c.z });
          }
          if (cartMovedAt == null && run.props[0]) {
            const cart = run.props[0];
            if (Math.hypot(cart.position.x - 1.0, cart.position.z - 25) > 0.5) cartMovedAt = t;
          }
          if (Object.keys(arrivedAt).length === extras.length && !snapshots) {
            snapshots = {
              t,
              V: { x: V.x, z: V.z },
              K: { x: K.x, z: K.z, yaw: K.root.rotation.y, pose: K.pose },
              C0: { x: C0.x, z: C0.z }, C1: { x: C1.x, z: C1.z },
              cart: run.props[0] ? { x: run.props[0].position.x, z: run.props[0].position.z } : null,
              extras: cast.slice(4).map(c => ({ name: c.name, x: c.x, z: c.z, yaw: c.root.rotation.y, pose: c.pose })),
              open: [K, ...cast.slice(4)].every(c => w.free({ x: c.x, z: c.z })),
            };
          }
        }
        const hist = H.history.filter((h) => h.id === 'slipAmbulance').pop() || null;
        const left = [...names, busy.name].filter((n) => {
          const c = w.characters.find((q) => q.name === n);
          return n !== busy.name && (c.brain.frozen || c.brain.scripted || c.brain.task?.hap);
        });
        const holding = extras.filter((n) => w.characters.find((c) => c.name === n).item);
        const notIdle = extras.filter((n) => w.characters.find((c) => c.name === n).pose !== 'idle');
        const busyAfter = { frozen: busy.brain.frozen, scripted: busy.brain.scripted };
        return {
          started: true, names, extras, extraCount: extras.length, V: V.name,
          arrivedAt, watchPos, departAt, maxStep, maxMove,
          snapshots, sawCollapse, sawLie, cartMovedAt,
          hist: hist && { reason: hist.reason, ok: hist.ok, dur: hist.dur, violations: hist.conservation.violations },
          left, holding, notIdle, busyName: busy.name, busyAfter,
          leaked: rootN() - baseRoot, sim: +(w.t - t0).toFixed(1),
          errors: [...H.errors],
        };
      });
      assert.equal(large.pageErrors, undefined);
      assert.ok(large.started, 'slipAmbulance large variant did not start: ' + JSON.stringify(large.errors));
      assert.equal(large.errors.length, 0, 'engine errors: ' + large.errors.join(' | '));
      assert.ok(large.extraCount >= 3, `large variant should gather extra onlookers, got ${large.extraCount}`);
      assert.equal(large.arrivedAt ? Object.keys(large.arrivedAt).length : 0, large.extraCount, 'every claimed onlooker should reach a safe spot: ' + JSON.stringify(large.arrivedAt));
      assert.ok(large.snapshots, 'never reached full gathering snapshot');
      const snap = large.snapshots;
      if (process.env.DEBUG_CROWD) console.log(snap);
      assert.ok(large.sawCollapse && large.sawLie, 'rescue must continue through collapse and lift');
      assert.ok(large.cartMovedAt != null && large.cartMovedAt <= large.hist.dur, 'cart must roll in during the rescue');
      assert.equal(large.hist?.reason, 'done', 'large variant rescue should end done: ' + JSON.stringify(large.hist));
      assert.equal(large.hist?.ok, true);
      assert.deepEqual(large.hist?.violations, []);
      assert.ok(large.hist.dur < 225, 'rescue did not block on the crowd: dur ' + large.hist.dur);
      assert.equal(large.leaked, 0, 'large variant leaked props');
      assert.deepEqual(large.left, [], 'actors left claimed/frozen after end');
      assert.deepEqual(large.holding, [], 'onlookers left holding props');
      assert.deepEqual(large.notIdle, [], 'onlookers left in a watch/stuck pose after end');
      assert.notEqual(large.busyName, undefined);
      assert.ok(!large.names.includes(large.busyName), 'busy actor was stolen into the crowd: ' + large.busyName);
      assert.deepEqual(large.busyAfter, { frozen: true, scripted: 'qaBusy' }, 'busy actor was modified/released by the scenario');

      // Staggered departures and arrivals (not a single simultaneous rush)
      const deps = Object.values(large.departAt).sort((a, b) => a - b);
      assert.equal(deps.length, large.extraCount, 'every onlooker should start from a real walk: ' + JSON.stringify(large.departAt));
      for (let i = 1; i < deps.length; i++) assert.ok(deps[i] - deps[i - 1] >= 0.15, 'onlookers departed in one clump: ' + JSON.stringify(deps));
      const arr = Object.values(large.arrivedAt).sort((a, b) => a - b);
      assert.ok(arr[arr.length - 1] - arr[0] >= 1.0, 'onlookers arrived in one clump: ' + JSON.stringify(large.arrivedAt));
      assert.ok(Object.values(large.maxStep).every((d) => d < 0.35), 'onlooker teleported: ' + JSON.stringify(large.maxStep));

      // Distinct, reachable, spaced safe onlooker spots facing the patient
      const onlookers = [{ name: 'K', ...snap.K }, ...snap.extras];
      for (const o of onlookers) {
        assert.ok(snap.open, 'spectator inside obstacle');
        const dx = snap.V.x - o.x, dz = snap.V.z - o.z, len = Math.hypot(dx, dz);
        const dot = (Math.sin(o.yaw) * dx + Math.cos(o.yaw) * dz) / len;
        assert.ok(dot > 0.9, `${o.name} is not facing the patient (dot ${dot.toFixed(3)})`);
        assert.ok(len >= 1.3, `${o.name} is in the patient/carrier work area (${len.toFixed(2)}m)`);
        const dC0 = Math.hypot(snap.C0.x - o.x, snap.C0.z - o.z), dC1 = Math.hypot(snap.C1.x - o.x, snap.C1.z - o.z);
        assert.ok(Math.min(dC0, dC1) >= 1.2, `${o.name} blocks the carriers (${Math.min(dC0, dC1).toFixed(2)}m)`);
      }
      for (let i = 0; i < onlookers.length; i++) for (let j = i + 1; j < onlookers.length; j++) {
        const d = Math.hypot(onlookers[i].x - onlookers[j].x, onlookers[i].z - onlookers[j].z);
        assert.ok(d >= 1.0, `onlookers ${onlookers[i].name}/${onlookers[j].name} overlap (${d.toFixed(2)}m)`);
      }
      // snapshots extras and K are in free space (recheck in page would need world.free; approximate with bounds/known target)
      report.large = {
        extras: large.extraCount, depart: deps, arrive: arr, dur: large.hist.dur,
        spots: onlookers.map((o) => [o.name, +o.x.toFixed(2), +o.z.toFixed(2)]),
      };
      report.pageErrors = [...p.errs];
      assert.deepEqual(report.pageErrors, [], 'page errors: ' + report.pageErrors.join(' | '));
      await p.close();

      // verify watch spots are free ground via world.free in a fresh page later? Do it in cancellation page same geometry not needed.
    }

    // ---------------- 2) cancel mid-gather releases everyone ----------------
    {
      const p = await fresh();
      const cancel = await p.evaluate(() => {
        const mw = window.__mw, w = mw.world, H = mw.happenings;
        const orig = Math.random; let first = true;
        Math.random = () => { if (first) { first = false; return 0.01; } return orig(); };
        const r = H.force('slipAmbulance'); Math.random = orig;
        if (!r) return { started: false, errors: [...H.errors] };
        const run = H.runs.find((x) => x.id === r.id);
        const names = [...run.actors].map((c) => c.name);
        const extras = names.slice(4);
        const t0 = w.t; let watched = 0, stoppedAt = null;
        for (let i = 0; i < 4000 && H.runs.some((x) => x.id === r.id); i++) {
          w.update(0.05);
          if (stoppedAt == null) watched = extras.filter((n) => w.characters.find((c) => c.name === n).pose === 'watch').length;
          if (!stoppedAt && watched >= Math.min(2, extras.length)) {
            stoppedAt = +(w.t - t0).toFixed(2);
            H.stop('slipAmbulance');
          }
        }
        const gone = !H.runs.some((x) => x.def.id === 'slipAmbulance');
        const hist = H.history.filter((h) => h.id === 'slipAmbulance').pop() || null;
        const still = [];
        for (const n of names) {
          const c = w.characters.find((q) => q.name === n);
          if (c.brain.frozen || c.brain.scripted || c.brain.task?.hap) still.push(n);
        }
        const leftovers = extras.filter((n) => {
          const c = w.characters.find((q) => q.name === n);
          return c.item || c.pose === 'watch';
        });
        return {
          started: true, extraCount: extras.length, watched, stoppedAt, gone,
          hist: hist && { reason: hist.reason, ok: hist.ok, dur: hist.dur },
          still, leftovers, errors: [...H.errors], sim: +(w.t - t0).toFixed(1),
        };
      });
      assert.ok(cancel.started, 'cancel run did not start: ' + JSON.stringify(cancel.errors));
      assert.ok(cancel.extraCount >= 3, 'cancel run lacks large crowd');
      assert.ok(cancel.stoppedAt != null && cancel.watched >= Math.min(2, cancel.extraCount), 'never cancelled during gathering: ' + JSON.stringify(cancel));
      assert.ok(cancel.gone, 'cancelled run survived cleanup: ' + JSON.stringify(cancel));
      assert.equal(cancel.hist?.reason, 'stopped', 'cancel should record stopped: ' + JSON.stringify(cancel.hist));
      assert.deepEqual(cancel.still, [], 'cancelled crowd left claimed/frozen: ' + cancel.still.join(','));
      assert.deepEqual(cancel.leftovers, [], 'cancelled crowd left watching/holding: ' + cancel.leftovers.join(','));
      assert.equal(cancel.errors.length, 0, 'engine errors on cancel: ' + cancel.errors.join(' | '));
      report.cancel = { extras: cancel.extraCount, watched: cancel.watched, stoppedAt: cancel.stoppedAt, cleanupSim: cancel.sim };
      report.pageErrors = [...p.errs];
      assert.deepEqual(report.pageErrors, [], 'page errors: ' + report.pageErrors.join(' | '));
      await p.close();
    }

    // ---------------- 3) small variant still intact ----------------
    {
      const p = await fresh();
      const small = await p.evaluate(() => {
        const mw = window.__mw, w = mw.world, H = mw.happenings;
        const orig = Math.random; let first = true;
        Math.random = () => { if (first) { first = false; return 0.99; } return orig(); };
        const t0 = w.t;
        const r = H.force('slipAmbulance'); Math.random = orig;
        if (!r) return { started: false, errors: [...H.errors] };
        const run = H.runs.find((x) => x.id === r.id);
        const castN = run.actors.size;
        for (let i = 0; i < 6000 && H.runs.some((x) => x.id === r.id); i++) w.update(0.05);
        const hist = H.history.filter((h) => h.id === 'slipAmbulance').pop() || null;
        const left = w.characters.filter((c) => (c.brain.frozen || c.brain.scripted || c.brain.task?.hap) && c.brain.scripted === 'slipAmbulance').map((c) => c.name);
        return {
          started: true, castN, hist: hist && { reason: hist.reason, ok: hist.ok, dur: hist.dur, violations: hist.conservation.violations },
          left, errors: [...H.errors], sim: +(w.t - t0).toFixed(1),
        };
      });
      assert.ok(small.started, 'small variant did not start: ' + JSON.stringify(small.errors));
      assert.equal(small.castN, 4, 'small variant should keep the original four-person cast');
      assert.equal(small.hist?.reason, 'done', 'small variant should finish done: ' + JSON.stringify(small.hist));
      assert.equal(small.hist?.ok, true);
      assert.deepEqual(small.hist?.violations, []);
      assert.deepEqual(small.left, [], 'small variant left actors claimed');
      assert.equal(small.errors.length, 0, 'small variant errors: ' + small.errors.join(' | '));
      report.small = { cast: small.castN, dur: small.hist.dur };
      report.pageErrors = [...p.errs];
      assert.deepEqual(report.pageErrors, [], 'page errors: ' + report.pageErrors.join(' | '));
      await p.close();
    }
    return report;
  } finally {
    await b.close();
    if (server) await new Promise((r) => server.close(r));
  }
})();

console.log('crowd17', JSON.stringify(result));
console.log('CROWD17_PASS');
process.exit(0);
