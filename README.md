# Microworlds

**Live demo:** https://microworlds.159.195.14.37.sslip.io/ (HTTPS, so camera and microphone sensors work on desktop and mobile browsers).

## What it is

Microworlds is an autonomous living miniature town for a wall display, built with Three.js over pre-rendered Victorian plates (`assets/victorian/`) and depth occlusion. Eighteen articulate KayKit villagers live out daily routines, multi-day arcs, seasonal projects, wildlife interactions, and ~100 emergent happenings inside a fixed window (`PLATE_CAM` at `[0, 17, 56]` looking toward `[0, 3.62, -10]`).

The product page shows **only the rendered scene**: no DOM overlays, no HUD, no start card, no settings, no speech bubbles, and no click/drag control over villagers. Developer tooling exists only behind `?dev=1`.

## Quick start

1. From the repo root, run `npm ci` if dependencies are not installed, then `npm start` (runs `node serve.mjs` on `http://127.0.0.1:5173`).
2. Open [http://localhost:5173](http://localhost:5173) in your browser.
3. Optional query flags:
   - `?dev=1` shows the developer panel (time, weather presets, simulated room events, sensor telemetry).
   - `?sensors=0` disables camera and microphone capture.
   - `?live=0` disables geolocation and live weather fetches.
   - `?sound=1` enables procedural world audio (off by default).
   - `?post=0|1|2` selects post-processing level (default `2`).
   - `?theme=` any unknown or legacy value falls back cleanly to `victorian`.

For camera and microphone access on an iPhone, see [iOS Safari](docs/IOS_SAFARI.md).

## How the frame reacts (physical-environment model)

Villagers are autonomous daily life, not a game. The frame does not recognize gestures and never moves or steers the camera. Local room sensors map into physical ambient forces (`src/ambient.js`, unit-tested in `tests/ambient.test.js`):

| What happens in the room | What the world does |
| --- | --- |
| Someone walks or runs past quickly | A **gust of wind** blows in the direction of motion. Some villagers brace, hold hats, or chase blown-off hats; a slow stroll creates only a faint breeze. |
| A sudden loud noise (door slam, clap, bark) | Nearby villagers startle or glance around in varied ways. |
| A heavy low thump (rare) | A brief tremor of the diorama (never the camera). |
| Sustained music or a lively room | Villagers become more energetic (dancing, games, happenings). |
| Room lights switch off / on | Night falls or day returns, with real sunrise and sunset for your location. |
| Someone stands in front of the frame | Occasionally a villager notices and waves; kids get more attention. |
| Real weather outside | Matching weather inside (clear, rain, snow, fog, wind, storms) plus temperature-driven snow melt and cold breath. |

## Privacy stance

- **Camera:** Video frames are downscaled in-page to 80x60 pixels for motion and brightness analysis, then discarded. MediaPipe FaceDetector runs locally in WebAssembly (`vendor/mediapipe/wasm/vision_wasm_internal.*` + `models/blaze_face_short_range.tflite`) on CPU for presence and audience estimation only (faces, never identities).
- **Microphone:** Analyzed locally in-page for loudness, claps, low thumps, and air gusts.
- **Live weather:** Fetches current conditions from Open-Meteo (with wttr.in fallback and local cache). Sunrise and sunset are computed on-device from coordinates (browser geolocation, IP fallback, or default Cleveland, OH).

All camera and microphone analysis happens locally in the browser. Nothing from the camera or microphone is uploaded or stored.

## Architecture map

- [`src/main.js`](src/main.js): Boots Victorian Microworlds, wires sensors and live weather, runs the fixed-step simulation and kiosk resilience loop (`wakeLock`, hidden-tab pause, `pagehide` flush), and exposes read-only `window.__mw` test hooks.
- [`src/world.js`](src/world.js): Renderer, fixed shift-lens perspective camera, day/dusk/night lighting rig, weather easing, projectiles, obstacle resolution, and telemetry.
- [`src/victorian.js`](src/victorian.js): Victorian plate shader + depth occlusion, layout loading (`assets/victorian/layout.json`), 18-villager cast, town tasks, and subsystem wiring.
- [`src/post.js`](src/post.js): Miniature tilt-shift depth-of-field and bloom post-processing chain (`?post=0|1|2`).
- [`src/stage.js`](src/stage.js): Scene director nudging foreground staging and pairing without overriding autonomy.
- [`src/kaykitrig.js`](src/kaykitrig.js) & [`src/characters.js`](src/characters.js): Articulate KayKit GLB character rig (`vendor/kaykit/`) with clip-priority state machine, live hat fitting, two-bone arm reach (`src/handwork.js`), and procedural fallback base class.
- [`src/brain.js`](src/brain.js), [`src/nav.js`](src/nav.js), [`src/npc.js`](src/npc.js): Utility-weighted autonomous task selection, grid pathfinding with trampled snow memory (`src/snowmemory.js`), separation, reactions, and pair coordination.
- [`src/director.js`](src/director.js), [`src/arcs.js`](src/arcs.js), [`src/rituals.js`](src/rituals.js): Multi-day progression with live midnight calendar rollover, daily outfits/moods, persistent relationships, multi-day arcs, and weekly rituals.
- [`src/townlife.js`](src/townlife.js), [`src/setpieces.js`](src/setpieces.js), [`src/projects.js`](src/projects.js), [`src/snowbuild.js`](src/snowbuild.js), [`src/parcels.js`](src/parcels.js), [`src/wildlife.js`](src/wildlife.js), [`src/sky.js`](src/sky.js), [`src/activities.js`](src/activities.js), [`src/activities-data.js`](src/activities-data.js): Everyday Victorian town life (errands, skating, bonfire roasting, sledding, shed rebuild, greenhouse/gazebo builds, snowmen with temperature melt, postman parcels, birds and cat, geese and falling stars).
- [`src/happenings.js`](src/happenings.js) & `src/happenings/*.js`: Motion-gated scenario engine with ~100 happenings across 9 modules, persistent damage/upgrade ledger, and recovery crews (see [docs/happenings.md](docs/happenings.md)).
- [`src/props.js`](src/props.js), [`src/weather.js`](src/weather.js), [`src/shapes.js`](src/shapes.js), [`src/sound.js`](src/sound.js), [`src/devpanel.js`](src/devpanel.js): Reusable fire/snowman/snowball/cloud props, weather particles, geometry helpers, optional audio, and `?dev=1` panel.
- [`src/sensors.js`](src/sensors.js), [`src/analysis.js`](src/analysis.js), [`src/ambient.js`](src/ambient.js), [`src/live.js`](src/live.js): Local sensor hub, signal analyzers, ambient force mapper, and on-device solar + weather sync.

## Testing

- Unit tests: `npm test` (`node --test tests/`), including `tests/reachability.test.js` which verifies every retained `src/` module is reachable from the Victorian runtime.
- Individual browser QA suites (with `node serve.mjs` running on `:5173`): `node qa/boot.mjs`, `node qa/camera-lock.mjs`, `node qa/kiosk.mjs`, `node qa/rollover.mjs`, `node qa/victorian.mjs`, `node qa/living2.mjs`, `node qa/animation-audit.mjs`, `node qa/happenings.mjs`, `node qa/visual.mjs`, `node qa/smoke.mjs`, `node qa/environment.mjs`, `node qa/layout.mjs`, `node qa/look-check.mjs`, `node qa/legibility.mjs`, `node qa/feedback.mjs`.
- Full verification battery: `node scripts/verify.mjs` (or `node scripts/verify.mjs quick` for a fast loop).

Deploy is a plain static site with no build step. `scripts/vendor.mjs` copies runtime dependencies from `node_modules` into `vendor/`.
