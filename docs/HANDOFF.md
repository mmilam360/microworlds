# Microworlds — Architecture & Verification Notes

## Product Invariants

- **Zero UI**: the product frame renders only the scene (`#glass canvas`). No DOM overlays, HUD, start card, badges, or speech bubbles. Dev controls exist only behind `?dev=1` (`src/devpanel.js`).
- **Fixed window camera**: perspective shift-lens camera locked to `PLATE_CAM` (`[0, 17, 56]` -> `[0, 3.62, -10]`). Sensors never move or steer the camera; only window resize refits the lens (`qa/camera-lock.mjs`).
- **Autonomous daily life**: no click/drag villager control, no gesture recognition. Room sensors act through `AmbientMapper` (`src/ambient.js`) as physical forces (gusts, noise, rare tremor, light steps, presence).
- **Local-only privacy**: webcam frames are shrunk to 80x60 luma in-page and discarded; MediaPipe FaceDetector runs locally in WASM on CPU; nothing is uploaded or stored.
- **Single Victorian runtime**: all legacy themes (`winterbox`, `island`, `winter`), `src/kenneyrig.js`, and `vendor/kenney/` have been removed. Any `?theme=` value falls back cleanly to `victorian`.
- **No emoji** anywhere in UI or copy.

## Runtime Architecture (`src/`)

- `main.js` — entry point, KayKit + Victorian preload, sensor wiring, kiosk resilience (`wakeLock` re-acquire, hidden-tab pause, `pagehide` flush), and read-only `window.__mw` test hooks (`advance(sec)`, `snapshot()`, `telemetry()`, `happenings`).
- `world.js` — WebGLRenderer, fixed shift-lens camera, day/dusk/night lighting keyframes, weather easing, projectiles, obstacle resolution, and telemetry.
- `victorian.js` — pre-rendered plate shader (`assets/victorian/{day,dusk,night}.jpg`, `depth.png`, `layout.json`), 18-villager cast, town tasks, and subsystem wiring.
- `post.js`, `stage.js`, `weather.js`, `props.js`, `shapes.js`, `sound.js`, `devpanel.js` — tilt-shift/bloom post chain, scene director staging, precipitation/puffs, Victorian props (`makeFire`, `makeSnowman`, `makeBall`, `makeCloud`, `firePoolTex`), geometry helpers, optional audio (`?sound=1`), and dev panel (`?dev=1`).
- `kaykitrig.js`, `characters.js`, `handwork.js` — KayKit GLB villagers (`vendor/kaykit/`), clip-priority animation selector, live hat fitting, two-bone arm reach, and base `Character` class.
- `brain.js`, `nav.js`, `npc.js`, `snowmemory.js` — autonomous task loop, obstacle-aware grid routing with trampled-snow weighting, separation, reactions, and pair coordination.
- `director.js`, `arcs.js`, `rituals.js`, `activities.js`, `activities-data.js` — live midnight day rollover, daily moods/outfits, persistent affinities, multi-day arcs, weekly rituals, and validated activity catalog.
- `townlife.js`, `setpieces.js`, `projects.js`, `snowbuild.js`, `parcels.js`, `wildlife.js`, `sky.js` — Victorian errands, skating, marshmallow roasting, sledding, shed rebuild, greenhouse/gazebo construction, temperature-sensitive snowmen, parcels, birds/cat, and sky crossings.
- `happenings.js` + `happenings/*.js` — motion-gated scenario engine (~100 scenarios across 9 modules), persistent damage/upgrade ledger, and recovery crews.
- `sensors.js`, `analysis.js`, `ambient.js`, `live.js` — local webcam/mic capture, signal analyzers, ambient force mapper, and on-device solar + Open-Meteo/wttr.in weather sync.

## Verification

- Unit tests: `npm test` (`node --test tests/`), including `tests/reachability.test.js` proving every retained `src/` module is reachable from `src/main.js` and no removed legacy modules are imported.
- Browser gates (`qa/*.mjs`): driven via Playwright Chromium against `http://127.0.0.1:5173` using `window.__mw.advance(seconds)` for deterministic simulation ticks. Full battery is orchestrated by `scripts/verify.mjs` (including `qa/extra.list` -> `qa/happenings.mjs`). Post-deploy smoke check is `qa/live-check.mjs`.
