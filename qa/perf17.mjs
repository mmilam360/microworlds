// 1080p performance audit for Microworlds (local Playwright + SwiftShader).
// Reports:
//   - real rAF frame intervals (avg/p95/FPS) and how much sim time advanced vs wall time
//   - per-frame simulation (world.update) vs render (world.render) cost, measured around the live loop
//   - synchronous cost breakdown: simulation, full frame, scene+shadow, scene only, post delta
//   - actual renderer.info draw calls / triangles for the full frame, scene, shadow pass, and post passes
//   - canvas / post-target / shadow-map configuration at 1920x1080
// Usage: PORT=5371 node serve.mjs &  ->  node qa/perf17.mjs   (MW_URL overrides http://127.0.0.1:5371)
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');

const BASE = process.env.MW_URL || 'http://127.0.0.1:5371';
const MEASURE_MS = Number(process.env.PERF17_MS || 6000);
const ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'];
const browser = await chromium.launch({ args: ARGS });

try {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|swiftshader|GPU stall|GroupMarker|Automatic fallback/i.test(m.text())) {
      errors.push(`console: ${m.text().slice(0, 200)}`);
    }
  });

  await page.goto(`${BASE}/?sensors=0&live=0`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__mw?.world?.t > 0 && window.__mw.world.themeId === 'victorian', null, { timeout: 180000 });

  // Deterministic daytime scene and full default post quality (locked so the adaptive downgrade
  // cannot silently turn a slow software rasterizer into a lower-quality look mid-audit).
  await page.evaluate(() => {
    const w = window.__mw.world;
    w.post.setLevel(2, true);
    w.setTimeMode('day');
    for (let i = 0; i < 100; i++) w.update(0.05);
  });
  // Let the GPU process compile shaders and settle its pipeline before sampling real frames.
  await page.waitForTimeout(1500);

  // ---- 1. Real live-loop frame timing with update/render instrumentation
  const raw = await page.evaluate(async (measureMs) => {
    const mw = window.__mw, w = mw.world;
    const stats = { frames: 0, gaps: [], updateMs: 0, renderMs: 0, updateCalls: 0 };
    const origUpdate = w.update.bind(w), origRender = w.render.bind(w);
    w.update = (dt) => { const t = performance.now(); origUpdate(dt); stats.updateMs += performance.now() - t; stats.updateCalls++; };
    w.render = () => { const t = performance.now(); origRender(); stats.renderMs += performance.now() - t; };

    const simStart = w.t;
    const wallStart = performance.now();
    let last = null;
    await new Promise((resolve) => {
      const raf = (now) => {
        if (last != null) { stats.frames++; stats.gaps.push(now - last); }
        last = now;
        const elapsed = performance.now() - wallStart;
        if ((elapsed >= measureMs && stats.frames >= 3) || elapsed >= measureMs * 3.5) resolve();
        else requestAnimationFrame(raf);
      };
      requestAnimationFrame(raf);
    });
    const wallSeconds = (performance.now() - wallStart) / 1000;
    return { ...stats, wallSeconds, simSeconds: w.t - simStart };
  }, MEASURE_MS);

  const gaps = [...raw.gaps].sort((a, b) => a - b);
  const pct = (p) => gaps[Math.min(gaps.length - 1, Math.floor(p * (gaps.length - 1)))];
  const meanGap = raw.gaps.reduce((a, b) => a + b, 0) / Math.max(1, raw.gaps.length);
  const realtime = {
    frames: raw.frames,
    wallSeconds: +raw.wallSeconds.toFixed(2),
    avgFrameMs: +meanGap.toFixed(2),
    p50FrameMs: +pct(0.5).toFixed(2),
    p95FrameMs: +pct(0.95).toFixed(2),
    maxFrameMs: +Math.max(...raw.gaps).toFixed(2),
    framesOver250ms: raw.gaps.filter((g) => g > 250).length,
    fps: +(1000 / meanGap).toFixed(2),
    simSeconds: +raw.simSeconds.toFixed(2),
    simVsWall: +(raw.simSeconds / raw.wallSeconds).toFixed(3),
    updateMsPerFrame: +(raw.updateMs / Math.max(1, raw.frames)).toFixed(2),
    renderMsPerFrame: +(raw.renderMs / Math.max(1, raw.frames)).toFixed(2),
    simStepsPerFrame: +(raw.updateCalls / Math.max(1, raw.frames)).toFixed(2),
  };

  // ---- 2. Configuration, draw calls/triangles (incl shadow vs post), and synchronous costs
  const detail = await page.evaluate(() => {
    const mw = window.__mw, w = mw.world, r = w.renderer, gl = r.getContext(), info = r.info;
    const median = (arr) => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
    const px = new Uint8Array(4);
    // Chromium forwards WebGL to a GPU process; gl.finish() only queues the fence. A 1x1
    // readPixels blocks until the frame is actually rasterized, so it captures true render cost.
    const syncGpu = () => {
      r.setRenderTarget(null);
      gl.finish();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    };
    const time = (fn, runs = 5) => {
      fn();
      const samples = [];
      for (let i = 0; i < runs; i++) {
        const t = performance.now();
        fn();
        samples.push(performance.now() - t);
      }
      return { medianMs: +median(samples).toFixed(2), minMs: +Math.min(...samples).toFixed(2), samples: samples.map((v) => +v.toFixed(2)) };
    };
    const timeGpu = (fn, runs = 4) => {
      fn(); syncGpu();
      const samples = [];
      for (let i = 0; i < runs; i++) {
        syncGpu();
        const t = performance.now();
        fn();
        syncGpu();
        samples.push(performance.now() - t);
      }
      return { medianMs: +median(samples).toFixed(2), minMs: +Math.min(...samples).toFixed(2), samples: samples.map((v) => +v.toFixed(2)) };
    };
    const measureInfo = (fn) => {
      const prevAuto = info.autoReset; info.autoReset = false;
      info.reset(); fn();
      const out = {
        calls: info.render.calls ?? info.render.frame,
        triangles: info.render.triangles,
        lines: info.render.lines,
        points: info.render.points,
      };
      info.autoReset = prevAuto;
      return out;
    };
    const diff = (a, b) => ({
      calls: a.calls - b.calls,
      triangles: a.triangles - b.triangles,
      lines: a.lines - b.lines,
      points: a.points - b.points,
    });
    const add = (a, b) => ({
      calls: a.calls + b.calls,
      triangles: a.triangles + b.triangles,
      lines: a.lines + b.lines,
      points: a.points + b.points,
    });

    // Ensure desktop shadow updates run for both draw-call and timing comparisons.
    const shadowAuto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = true;
    r.shadowMap.needsUpdate = true;
    w._shadowEvery = 1;

    // Keep the live-loop wrappers from step 1 only for w.render/w.update; direct renderer calls bypass them.
    const fullInfo = measureInfo(() => { r.shadowMap.needsUpdate = true; w.render(); });
    r.shadowMap.needsUpdate = true;
    const directInfo = measureInfo(() => { r.shadowMap.needsUpdate = true; r.render(w.scene, w.camera); });
    const shadowOn = r.shadowMap.enabled;
    r.shadowMap.enabled = false;
    const sceneInfo = measureInfo(() => { r.render(w.scene, w.camera); });
    r.shadowMap.enabled = shadowOn;
    const shadowInfo = diff(directInfo, sceneInfo);
    const postInfo = diff(fullInfo, directInfo);
    const scenePlus = add(sceneInfo, shadowInfo);

    // Timings: simulation on the JS thread; renders GPU-synced with readPixels so the
    // software rasterizer / GPU work is charged to the phase that caused it.
    const simCost = time(() => w.update(1 / 60), 7);
    const fullCost = timeGpu(() => { r.shadowMap.needsUpdate = true; w.render(); }, 4);
    const directCost = timeGpu(() => { r.shadowMap.needsUpdate = true; r.render(w.scene, w.camera); }, 4);
    r.shadowMap.enabled = false;
    const sceneCost = timeGpu(() => { r.render(w.scene, w.camera); }, 4);
    r.shadowMap.enabled = shadowOn;

    const buf = r.getDrawingBufferSize(new w.camera.position.constructor());
    const rect = r.domElement.getBoundingClientRect();
    const post = w.post;
    r.shadowMap.autoUpdate = shadowAuto;
    const sun = w.sun;
    return {
      config: {
        viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio },
        css: { w: +rect.width.toFixed(1), h: +rect.height.toFixed(1) },
        drawingBuffer: { w: buf.x, h: buf.y },
        pixelRatio: r.getPixelRatio(),
        post: {
          level: post?.level ?? null, forced: !!post?.forced, ok: !!post?.ok,
          target: post?.W && post?.H ? { w: post.W, h: post.H, msaa: post.scene.samples } : null,
          bloomPasses: post?.bloomPasses ?? null,
          taps: post?.level >= 2 ? post?.highTaps : post ? Math.min(10, post.highTaps) : null,
        },
        shadows: {
          enabled: r.shadowMap.enabled, type: r.shadowMap.type,
          autoUpdate: r.shadowMap.autoUpdate, every: w._shadowEvery,
          mapSize: sun?.shadow?.mapSize ? { w: sun.shadow.mapSize.x, h: sun.shadow.mapSize.y } : null,
          sunCastShadow: !!sun?.castShadow,
        },
        renderer: {
          geometries: info.memory.geometries, textures: info.memory.textures,
          programs: info.programs?.length ?? null,
        },
      },
      drawCalls: {
        fullFrame: fullInfo,
        scene: sceneInfo,
        shadowPass: shadowInfo,
        postPasses: postInfo,
        scenePlusShadow: scenePlus,
      },
      costsMs: {
        simulationUpdate: simCost,
        fullFrameRender: fullCost,
        scenePlusShadowDirect: directCost,
        sceneOnlyDirect: sceneCost,
        // Full post pipeline minus direct-to-canvas rendering: MSAA half-float target cost +
        // scene resolve + bloom + composite (scene drawing itself is compared separately above).
        postPipelineDeltaMedian: +(fullCost.medianMs - directCost.medianMs).toFixed(2),
      },
    };
  });

  // ---- 3. Bottleneck roll-up + sanity assertions
  const dc = detail.drawCalls;
  const costs = detail.costsMs;
  const bottleneck = {
    dominantPhase: costs.fullFrameRender.medianMs >= costs.simulationUpdate.medianMs ? 'render' : 'simulation',
    syncedRenderMs: costs.fullFrameRender.medianMs,
    syncedSimMs: costs.simulationUpdate.medianMs,
    gpuBoundMsPerFrame: +(realtime.avgFrameMs - realtime.updateMsPerFrame - realtime.renderMsPerFrame).toFixed(2),
    renderSplit: {
      sceneCalls: dc.scene.calls,
      shadowCalls: dc.shadowPass.calls,
      postCalls: dc.postPasses.calls,
    },
    syncRenderSplitMs: {
      total: costs.fullFrameRender.medianMs,
      scenePlusShadow: costs.scenePlusShadowDirect.medianMs,
      postPipelineDelta: costs.postPipelineDeltaMedian,
      sceneOnly: costs.sceneOnlyDirect.medianMs,
      postPipelineShareOfRenderPct: +(costs.postPipelineDeltaMedian / Math.max(0.01, costs.fullFrameRender.medianMs) * 100).toFixed(1),
      postQuadPasses: dc.postPasses.calls,
      postQuadTriangles: dc.postPasses.triangles,
    },
  };

  console.log('PERF17_REALTIME', JSON.stringify(realtime));
  console.log('PERF17_CONFIG', JSON.stringify(detail.config));
  console.log('PERF17_DRAWCALLS', JSON.stringify(detail.drawCalls));
  console.log('PERF17_COSTS_MS', JSON.stringify(detail.costsMs));
  console.log('PERF17_BOTTLENECK', JSON.stringify(bottleneck));
  console.log('PERF17_PASS', JSON.stringify({ frames: realtime.frames, fps: realtime.fps, calls: dc.fullFrame.calls, triangles: dc.fullFrame.triangles, drawBuffer: detail.config.drawingBuffer }));

  // Correctness/sanity checks (not performance thresholds — hardware varies).
  assert.equal(detail.config.drawingBuffer.w, 1920);
  assert.equal(detail.config.drawingBuffer.h, 1080);
  assert.equal(detail.config.post.level, 2, 'default post quality must be level 2');
  assert.ok(realtime.frames >= 3, 'too few real frames sampled');
  assert.ok(realtime.avgFrameMs > 0);
  assert.ok(dc.fullFrame.calls > 0 && dc.fullFrame.triangles > 0);
  assert.ok(dc.scene.calls > 0 && dc.scene.triangles > 0, 'scene must draw geometry');
  assert.ok(dc.shadowPass.calls > 0, 'desktop shadow pass should draw shadow casters');
  assert.ok(dc.postPasses.calls > 0, 'post pipeline should draw fullscreen passes');
  assert.equal(dc.fullFrame.calls, dc.scenePlusShadow.calls + dc.postPasses.calls);
  assert.equal(dc.fullFrame.triangles, dc.scenePlusShadow.triangles + dc.postPasses.triangles);
  assert.equal(costs.scenePlusShadowDirect.medianMs > 0, true);
  assert.deepEqual(errors, [], `page errors: ${errors.join('; ')}`);
} finally {
  await browser.close();
}
