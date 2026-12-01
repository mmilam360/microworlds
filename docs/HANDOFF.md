# Microworlds — handoff to Opus 5.5

You are taking over a working web prototype: an interactive living diorama ("digital picture frame on a wall")
built with Three.js. The owner (Michael) wants a mini-world of cartoon NPCs living their daily life inside a
framed isometric diorama, reacting to real sensors (webcam motion/face, mic blow, room lights, live weather).
Art direction: the Airbnb commercial "collectible diorama" look (see docs/art-reference.png): warm peach/terracotta
base, aqua as the single saturated anchor, matte toy-vinyl materials, soft studio light, chunky rounded readable
silhouettes, dense little storytelling props, gentle vignette-free framing.

## Run and verify (all commands from /home/mm/microworlds)

- Server: `node serve.mjs` (http://localhost:5173) — may already be running (check `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5173/`).
- Unit tests (pure signal/weather logic): `node --test tests/`  → 14 tests, currently PASS.
- Behaviour QA (headless Chromium): `HOME=/home/mm TMPDIR=/home/mm/.cache/tmp timeout 295 node qa/behaviors.mjs`
  Forces every task in both themes; asserts each begins, reaches its spot, finishes, drops held items, never floats.
- Visual smoke: `HOME=/home/mm TMPDIR=/home/mm/.cache/tmp timeout 295 node qa/smoke.mjs` (screenshots to qa/out/, asserts quake/night-sleep/rain-shelter/fire-blow-out/room-dark behaviours).
- Walk-in/out gates: `HOME=/home/mm ... node qa/gates.mjs` (20 cases: characters must visibly exit and re-enter the frame).
- Screenshots land in `qa/out/`; review them with a vision call before claiming visual progress.
- Deterministic sim for tests: `window.__mw.advance(seconds)` steps the sim in 50 ms ticks (headless software GL is
  frame-rate limited, so NEVER rely on wall-clock waits); `window.__mw.screenOf(name)`, `__mw.groundAt(x,y)`,
  `__mw.snapshot()`, `__mw.extent()` (projected diorama bounds) are also available.

CURRENT STATE: unit tests 14/14 PASS; smoke.mjs PASS; gates.mjs PASS; behaviors.mjs FAILS on exactly one case
(island/skipStone never reaches tDone — details below). Everything else passes. Do not regress green suites.

## Architecture (src/)

- `main.js` — bootstrap, panel wiring, sensor→world event mapping, main loop, `window.__mw` test hooks.
- `world.js` — renderer, orthographic isometric camera (45°/33°, head-tracked parallax), lighting rig with
  night/dusk/day keyframes + overcast grading (CSS filter on the canvas + fog + CSS sky gradient), quake/gust,
  projectiles (`launch(mesh, from, to, dur, {arc, ease, onLand})`), obstacle resolver with walkway lanes,
  pointer (select/poke/drag/carry/command), snapshot(). No overlays: the frame shows ONLY the canvas.
- `themes.js` — ISLAND and WINTER diorama builders returning `{id, group, obstacles, spots, gates, walkways,
  bounds, precipMap, sky, props, tasks, micros, outfits, groundY, update, onBlow, onQuake, splashZones}`.
  Tasks: utility-weighted `(ctx) => weight`; waypoints `(ctx, world, ch, brain) => [{x,z,y?,yaw?}]`;
  enter/update/exit hooks. NPCs sit at seats via spot.y sleep at night indoors (spots.home, hidden), and leave
  through gates (walkways off the slab edge, past the frame).
- `brain.js` — Brain: choose/begin/travel/perform with stuck-detection + detours, reactions (quake/gust/wave/
  splat...), micro-actions layer (theme.micros, may interrupt travel), hidden states (home vs offstage),
  revenge targeting, frozen flag (test-only: no self-started behaviour, still accepts pair invites).
- `npc.js` — commonTasks (wander/sleep/inside/chat/leave), commonMicros (adjust hat, stretch, yawn, wave at
  neighbour...), makePairTask (two-character coordination: initiator picks partner + meeting point, partner is
  pulled in via beginPartner), arriveTask.
- `characters.js` — chibi figure built from rounded primitives; joint-damped poses (30+ poses incl. trip, hop1,
  throw, sneeze, shiver, read, talk, drink, skate, angel...); speech bubble emotes (icon glyphs only, no emoji);
  sunglasses (setGlasses on/off), detachable flip-flops (loseSandal/restoreSandal), holdItem(mesh, 'A'|'B'|'front').
- `props.js` — fire (blowable), palms with detachable coconuts? (palms expose trunkTop; fruits are spawned by the
  coconut task), pines, snowman (staged build), sandcastle, lamp, log seats, presents, ball/book makers.
- `weather.js` — instanced rain/snow, splash rings (theme.splashZones selects water vs land), puffs, screen-space
  clouds that fade at frame edges.
- `sensors.js` + `analysis.js` — webcam motion/lights/presence (pure logic unit-tested; no gesture recognition - see ambient.js), MediaPipe local
  face detector (model copy in models/), mic blow detector. All local, nothing uploaded.
- `live.js` — Open-Meteo weather + sunrise/sunset + geolocation (pure mapWeather/daylightFactor are unit-tested).

## Known conventions (must keep)

- No text/UI overlays inside the frame; only in-scene letters (speech emotes as symbol glyphs).
- No emoji in game UI; canvas-drawn glyphs only.
- Preserve route/module seams; characters must remain swappable for glTF art later (Character needs only
  root+joint groups).
- English UI copy, plain and short.
- Tasks must be reachable: never silently fail begin() on the first blocked random pick (retry points).
- Keep QA green; extend behaviours.mjs with a case for any NEW task you add.

## OPEN BUG (first job)

island/skipStone never finishes in behaviours.mjs, no errors thrown:
`{"task":"skipStone","began":true,"tPerform":51.6,"tDone":null,"endPose":"idle","finalState":"travel"}`.
Arrival itself took 51.6 sim-seconds (task list order: it runs after ~10 healthy tasks), then the char left
'perform' and was last seen in 'travel' — the 90s loop never observed 'idle' again. Suspects to check first:
the task's `update` fires pebbles while `br.timer < 1.2 - br.st.n*0.22` (timer semantics), the `waypoints`
free-retry pool could return a water-adjacent spot, or the trip-on-flip-flop micro's manual repositioning
fighting the travel steering. Instrument with a positions trail (see qa/debug-gate.mjs pattern) if needed, find
the root cause, fix the SYSTEM (not the test), and show the green line plus a 6-line explanation of the cause.

## Remaining scope after the bug

1. ART pass per docs/ART_DIRECTION.md (Airbnb-reference translation): palette per theme, matte materials,
   softer overcast/night grades, prop-density storytelling (cooler/floats/towels style), water edge treatment,
   framed "studio" day look. Keep cozy night glows.
2. Two review requests in one Opus session afterwards: behaviour-code review (races, leaks, unreachable states)
   and a gameplay feel pass (are idle micros frequent enough? is night interesting? do gates read naturally?).
3. `README.md` (run instructions, sensor permissions browser caveats, PWA/fullscreen), `docs/NOTES` on iOS Safari
   (untested — MediaPipe/wasm caveats).
4. Final evidence run: fresh qa/out screenshots per theme × 2-3 times of day, unit+behaviour+gates+smoke PASS lines.

## Ground rules for this collaboration

- Do not invent APIs: everything you reference above EXISTS; when unsure, read the file (paths given verbatim).
- Output exact file edits as unified diffs or full-file writes for the named files only; never touch tests to
  make a failing case pass except by fixing the system.
- Secrets: none in this repo; do not add any.
