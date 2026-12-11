# Milestone 2 — large-display resolution (authorized, after the activity release)

## Priority / current evidence

Michael reports poor image quality on a 75-inch TV; intended frame is approximately 45 inches. Milestone 1 remains the complete, verified 100-scenario activity/prop/motion/conservation release. Do not change display quality or camera composition before that release ships.

The current TV-preset values reported by the coordinator (`dprCap: 1.0`, `postMaxDim: 1280`, `postMsaa: 0`, `prefer1080Plates: true`; desktop `postMaxDim: 2880`) are candidate contributors, NOT measurements of Michael's TV or casting path. Inspect current code again before implementation.

## Measurement gate

- [ ] Identify native TV/player browser versus AirPlay/screen mirroring. Ask exact physical player/Fire TV model and path at this phase only, if still unknown.
- [ ] Record CSS viewport, devicePixelRatio, canvas width/height, actual WebGL drawing-buffer size, every internal post-processing buffer, selected source-plate image and natural dimensions.
- [ ] Record renderer/device, WebGL limits (texture/renderbuffer size, samples), texture and render-target memory, scene draw calls/triangles, CPU/JS memory, frame pacing median/p95/p99 and dropped/stalled-frame rate.
- [ ] Separate native-render limitations from mirroring scale, encoder/compression and receiver scaling. Browser emulation is not a physical-TV result.

## Implementation / acceptance

- [ ] First target a measured, genuinely native-1080p quality option, with source plates sharp enough for the actual output. Do not merely sharpen or upscale a 1280-wide buffer.
- [ ] Preserve fixed composition/camera, small miniature characters, restrained tilt shift, room coupling, local-only camera/mic and pure scene/no HUD. No zoom or character enlargement to hide resolution loss.
- [ ] Balance shadows, particles and post cost before sacrificing meaningful image detail. Keep the lower-GPU fallback explicitly selectable/documented; never silently lower resolution to pass FPS.
- [ ] Evaluate higher/native-4K presentation only on actual hardware capable of it. No untested Fire TV native-4K promise, purchases, engine rewrite or platform-port detour.
- [ ] Compare the exact same scene/time/weather at unchanged composition; inspect close detail and whole-frame look internally.
- [ ] Report exact output/internal/source-plate dimensions, texture budget, frame pacing and device/path caveats. Report this as milestone 2 separately from the activity release.
