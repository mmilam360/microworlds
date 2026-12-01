# Microworlds

**Live demo (temp link on our VPS): https://microworlds.159.195.14.37.sslip.io/**  (HTTPS, so the camera and microphone work on an iPhone, an Android phone or a laptop. Hold a phone sideways for the biggest view.)

## What it is

Microworlds is a web prototype of a digital picture frame, built with Three.js. Chibi characters live in an isometric miniature with two themes: Island and Winter. The world reacts to camera and microphone input and can match local weather and daylight; you can also trigger reactions by hand.

## Quick start

1. From the repo root, run `npm ci` if dependencies are not installed, then run `node serve.mjs`.
2. Open [http://localhost:5173](http://localhost:5173) in your browser.
3. Click **Start** to enable the selected options and respond to any permission prompts, or click **Start without sensors** to skip the camera and microphone. Uncheck the live weather option if you also want to skip the location request.

For camera and microphone access on an iPhone, see [iOS Safari](docs/IOS_SAFARI.md).

## What the sensors see and the privacy stance

- **Camera:** The page shrinks frames to 80x60 pixels for motion and brightness analysis. A jump shakes the frame, a wave gets a response, and sudden movement startles the characters. Brightness changes affect the world's lighting. The MediaPipe face detector runs locally in WebAssembly on the video feed for presence, face counts, and head position. It detects faces, not identities. Motion can still indicate presence if face detection is unavailable.
- **Microphone:** The page listens for the sound of a blow and turns it into a gust in the diorama.
- **Live weather:** When enabled, the browser sends your coordinates to Open-Meteo to fetch current weather and sunrise and sunset times. If location is unavailable or denied, it uses Cleveland, Ohio. Leave live weather off and use a preset to avoid the location request.

All camera and microphone analysis happens locally in the page. The app does not upload or store camera frames, audio, or face detections.

## Controls

The side panel starts hidden. Click **Controls** or press `H` to show it. The panel has buttons for manual reactions, theme, time, weather, and audience, as well as sensor status and sensitivity settings. No camera or microphone is needed for manual controls.

| Key | Action |
| --- | --- |
| `1` / `2` | Switch to Island / Winter |
| `E` | Trigger an earthquake |
| `G` | Trigger a gust |
| `W` | Wave hello |
| `X` | Startle the characters |
| `C` | Make the characters cheer |
| `L` | Toggle simulated room lights |
| `N` | Toggle between Night and Auto time |
| `R` | Set rain |
| `S` | Set snow |
| `T` | Set storm |
| `O` | Set fog |
| `F` | Toggle fullscreen where the browser supports it |
| `H` | Hide or show the side panel |
| `K` | Force Kid audience mode; choose **Auto** in the panel to switch back |

## Interacting

Click or tap a character to select and poke it. Drag it to carry it, then release to set it down. Click or tap an open spot on the ground to send the selected character there.

On their own, characters wander, chat, and sometimes walk out of the frame. They sleep at night. In Winter they build a snowman; on the Island they skip stones and fish.

## Architecture map

- [`src/main.js`](src/main.js): Starts the app, wires controls and sensors to the world, runs the frame loop, and exposes test hooks.
- [`src/world.js`](src/world.js): Runs the world simulation and handles rendering, the isometric camera, lighting, and pointer input.
- [`src/themes.js`](src/themes.js): Builds the Island and Winter scenes and defines their activities, paths, and exits.
- [`src/brain.js`](src/brain.js): Chooses character tasks and handles movement, task progress, and reactions.
- [`src/npc.js`](src/npc.js): Defines shared character routines and coordinates activities between pairs.
- [`src/characters.js`](src/characters.js): Builds the chibi cast and handles posing, animation, and held items.
- [`src/props.js`](src/props.js): Builds scene props such as trees, lamps, the fire, and the snowman.
- [`src/weather.js`](src/weather.js): Renders rain, snow, splashes, and clouds.
- [`src/sensors.js`](src/sensors.js): Captures camera and microphone input, runs face detection, and emits sensor events.
- [`src/analysis.js`](src/analysis.js): Measures motion, light changes, and blows from sensor samples and estimates audience mode from face position.
- [`src/live.js`](src/live.js): Gets location, fetches Open-Meteo data, and maps weather and daylight into world settings.
- [`src/shapes.js`](src/shapes.js): Provides shared geometry, materials, and math helpers.

## Testing

Run the unit tests with `node --test tests/`. If your Node version does not accept the directory argument, use `node --test tests/*.test.js`.

With the server running, use the `qa/*.mjs` browser harnesses:

- `node qa/smoke.mjs` checks rendering and world reactions and saves screenshots to `qa/out/`.
- `node qa/behaviors.mjs` exercises character tasks and pointer controls.
- `node qa/gates.mjs` checks that characters walk out of the frame and back in.

The harnesses use Playwright with Chromium and look for Playwright at `/home/mm/ontonite-ops-audit/node_modules/playwright` by default. Set `PLAYWRIGHT` to your installation's `playwright/index.mjs` if it lives elsewhere. These tests start without sensors; use the [iPhone checklist](docs/IOS_SAFARI.md#manual-qa-on-an-iphone) to test the actual hardware in Safari.

## Roadmap

- Connect frame hardware: mmWave radar for presence, an ambient light sensor, a MEMS microphone, and a time-of-flight (ToF) camera for depth.
- Replace procedural art with authored glTF assets.
- Add theme packs beyond Island and Winter.

## Winter-only demo build

The default (and only exposed) world is the **snow shadow-box**: a wall-mounted frame you look into, built from real depth layers so it shifts with your head when the camera tracks you. The older island and flat-winter diorama remain in `src/themes.js` for later (press 3 for the island, 2 for flat winter).

Weather comes from Open-Meteo, then wttr.in, then a cached copy; sunrise and sunset are computed on the device, so day and night always follow the real sun for your location even when the weather lookup is down.

Deploy: it is a plain static site (no build step). `scripts/vendor.mjs` copies three.js and the face detector into `vendor/`; push to `master` and GitHub Pages serves it.

## How the frame reacts (the physical-environment model)

The little people are **not a game** and cannot be clicked, dragged or told what to do. The frame never recognises gestures: waving, jumping or pacing in place does nothing. The room acts on the world the way it would on a real object on a wall (`src/ambient.js`, tested in `tests/ambient.test.js`):

| What happens in the room | What the world does |
|---|---|
| Someone walks or runs past the sensor quickly | A **gust of wind** blows the way they moved. A few react (hold a hat, brace, turn their back, tumble); hats can blow off and get chased down. A slow stroll is only a faint breeze. |
| A sudden loud noise (door slam, clap, bark) | Some of them startle or look around. Never everyone, never the same way twice. |
| A heavy low thump (rare) | A small tremor of the frame. This is the **only** thing that shakes it. |
| Music, a party, a lively room | The little people get more energetic (dancing, games). |
| Lights go out / come on | Night falls / the day returns, with real sunrise and sunset for your location. |
| Someone stands in front of it | Now and then (not on a timer) one of them notices and may wave. Kids get more attention. |
| Real weather outside | The same weather inside (snow, clouds, fog, wind, storms). |

On top of that the **Director** (`src/director.js`) keeps the world from feeling scripted: a daily mood, drifting personalities, friendships and rivalries that persist, memory so nobody repeats themselves, outfits that change each day, and irregular happenings (a fox wanders through, birds cross the sky, a shooting star, the aurora, snow slides off the roof, a hot-air balloon drifts by, a new present appears under the tree and stays). Everything is saved on the device, so the world is a little different every time you check in.

Tests: `node --test tests/` (unit), `node qa/environment.mjs` (the behaviours above, end to end), `node qa/smoke.mjs`, `node qa/behaviors.mjs`, `node qa/gates.mjs`, `node qa/tv-shot.mjs` (full-bleed check).
