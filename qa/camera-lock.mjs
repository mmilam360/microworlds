// The frame's perspective must NEVER change: whatever the room does (a person walking through the picture, lights flipping,
// claps, a face coming and going), the camera position and projection stay identical frame after frame.
// Uses Chrome's fake camera/mic: motion.y4m = a body crossing the frame both ways with pauses; lights.y4m = the lamp
// flipping every 4 s. A real window resize is the one thing allowed to change the projection (aspect), and is tested separately.
//   node qa/camera-lock.mjs          (needs the local server on :5173)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const media = path.join(here, 'out', 'fakemedia');
if (!['lights.y4m', 'motion.y4m', 'clap.wav'].every((f) => existsSync(path.join(media, f)))) { mkdirSync(media, { recursive: true }); execFileSync('python3', [path.join(here, 'make-fakemedia.py'), media], { stdio: 'inherit' }); }
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const URL = (process.env.MW_URL || 'http://127.0.0.1:5173/') + '?live=0'; // default Victorian + default post=2
const SECONDS = +(process.env.SECONDS || 24);
const flags = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'];

async function run(video) {
  const b = await chromium.launch({ args: [...flags, `--use-file-for-fake-video-capture=${path.join(media, video)}`, `--use-file-for-fake-audio-capture=${path.join(media, 'clap.wav')}`] });
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 }, permissions: ['camera', 'microphone'] });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(URL, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__mw?.world?.characters?.length === 18 && window.__mw.sensors.state.camera, null, { timeout: 120000 });
  const meta = await p.evaluate(() => ({ theme: window.__mw.world.themeId, postLevel: window.__mw.world.post?.level ?? null, cam: [window.__mw.world.camera.position.x, window.__mw.world.camera.position.y, window.__mw.world.camera.position.z] }));
  await p.evaluate(() => {
    const mw = window.__mw, w = mw.world, s = mw.sensors, rec = (window.__cam = { n: 0, max: 0, first: null, worst: null, presence: 0, head: 0, motionFrames: 0, events: [] });
    w.render = () => {};                                                  // measure the camera, not SwiftShader
    const snap = () => { const c = w.camera; w._camera(); const m = c.projectionMatrix.elements; return [c.position.x, c.position.y, c.position.z, c.fov, m[0], m[5], m[8], m[9], c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w]; };
    const tick = () => {
      const v = snap(); rec.n++;
      if (s.state.presence) rec.presence++; if (s.state.head.valid) rec.head++; if (s.state.motion.energy > 0.01) rec.motionFrames++;
      if (!rec.first) rec.first = v;
      let d = 0; for (let i = 0; i < v.length; i++) d = Math.max(d, Math.abs(v[i] - rec.first[i]));
      if (d > rec.max) { rec.max = d; rec.worst = { at: +w.t.toFixed(2), v, quake: !!w.q }; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    s.on('presence', (e) => rec.events.push(['presence', e.present])); s.on('lightStep', (e) => rec.events.push(['lightStep', e.dir]));
  });
  await p.waitForTimeout(SECONDS * 1000);
  const R = await p.evaluate(() => window.__cam);
  // a window resize is allowed to refit the lens - but only to the same value for the same size (no drift)
  await p.setViewportSize({ width: 1280, height: 720 }); await p.waitForTimeout(250);
  const A = await p.evaluate(() => { const w = window.__mw.world; w._camera(); return [w.camera.fov, w.camera.projectionMatrix.elements[0]]; });
  await p.setViewportSize({ width: 960, height: 540 }); await p.waitForTimeout(250);
  const B = await p.evaluate(() => { const w = window.__mw.world; w._camera(); return [w.camera.fov, w.camera.projectionMatrix.elements[0]]; });
  await p.setViewportSize({ width: 1280, height: 720 }); await p.waitForTimeout(250);
  const A2 = await p.evaluate(() => { const w = window.__mw.world; w._camera(); return [w.camera.fov, w.camera.projectionMatrix.elements[0]]; });
  await b.close();
  return { video, ...meta, ...R, resizeStable: A.every((x, i) => Math.abs(x - A2[i]) < 1e-9), errs };
}

const out = [];
for (const video of ['motion.y4m', 'lights.y4m']) {
  const r = await run(video);
  out.push({ video, theme: r.theme, postLevel: r.postLevel, cam: r.cam, frames: r.n, maxDeviation: +r.max.toFixed(6), worst: r.worst && { at: r.worst.at, quake: r.worst.quake }, presenceFrames: r.presence, headFrames: r.head, motionFrames: r.motionFrames, events: r.events.length, resizeStable: r.resizeStable, errs: r.errs });
}
console.log(JSON.stringify(out));
for (const r of out) {
  assert.equal(r.theme, 'victorian', `${r.video}: expected victorian theme`);
  assert.equal(r.postLevel, 2, `${r.video}: expected default post=2`);
  assert.deepEqual(r.cam, [0, 17, 56], `${r.video}: expected fixed Victorian camera [0,17,56]`);
  assert.equal(r.errs.length, 0, 'page errors: ' + r.errs.join(' | '));
  assert.ok(r.frames > SECONDS * 15, `${r.video}: too few frames sampled (${r.frames})`);
  assert.ok(r.motionFrames > 20 || r.video !== 'motion.y4m', `${r.video}: the fake body never registered as motion (${r.motionFrames}) - the test would prove nothing`);
  assert.ok(r.maxDeviation < 1e-9, `${r.video}: the camera moved by ${r.maxDeviation} (worst ${JSON.stringify(r.worst)}) - the perspective must never change`);
  assert.ok(r.resizeStable, `${r.video}: the same window size gave different lenses`);
}
console.log('CAMERA_LOCK_PASS');
