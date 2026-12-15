# Quality audit: interpretation and frame review

## Run

From the isolated `site` directory:

```sh
python3 -m unittest discover -s qa/scenario-quality-audit -v
python3 qa/scenario-quality-audit/audit.py
```

Outputs: `out/report.md` (101-row evidence matrix) and `out/results.json` (all source paths, SHA-256 fingerprints, trace variants, full proposal specifications and dimension evidence). No server, source mutation or deploy is performed. Default evidence root is `/home/mm/.cache/mw-work/scenario-audit`; flags can override evidence, repo and output roots.

## What the audit can establish

- Completion is checked separately: started, done, ok, within maxDur, no timeout, errors or conservation violations. This is historical runtime completion, not present-build verification and not a post-run soak certification.
- Required manifest prop names must exist in the recorded conservation inventory. All-listed checks apply to authored scenarios. `recover` has damage-dependent tool alternatives, so a branch-only fixture cannot be failed for not also using every snow/repair tool. Unexercised recovery tools are reported separately. Inventory presence does not prove correct gripping, size, visibility or material quality.
- Dwell requires at least 3 contiguous seconds of visible (not hidden), scenario-attributed actor action at under 0.5 m/s, or a recorded work hook. Gaps over 0.5 s reset continuity. Idle waiting, ordinary tasks after release, movement with an action label and sparse screenshots cannot supply standing action dwell. Moving spectacles such as a passing sleigh may be legitimate despite a standing-dwell gap; these need a scenario-specific on-screen duration check.
- Ending support uses a late return/transfer/pack, closing pose sustained for 2 s, or ledger delta. These remain proxies. Cleanup/remove, merely finishing the generator, and dispersal alone do not prove a readable narrative ending.
- Animation remains unverified without mixer/clip/bone telemetry or dense video. A `pose` string, actor displacement or a finished generator cannot prove articulation. The legacy-figure flag is evidence of an older trace representation, not proof that current guests still use it.
- Visual verdicts are retained as a separate historical source, including reported missing details and images viewed. Scores below 2 are counted as dimension gaps, not averaged into a pass. Proposal specifications are stored with hashes and text; their presence never counts as implemented behavior.

## Provenance and clocks

The catalog identifies baseline `b9e75ce`. The isolated target still has that HEAD but contains uncommitted integration changes; the archived traces identify other working copies and do not contain per-source content hashes. Matching Git HEAD therefore cannot certify this target. All 101 current-build results remain unverified.

Keep both traces for `kickabout` and `fenceCollapse`: prefer the reviewed `neon/work` baseline, but preserve alternate lane traces rather than combining before/after evidence. Historical evidence is not silently replaced with an improved lane variant.

The archived harness records samples and screenshot timestamps relative to scenario start, but conservation events in absolute world time. Its warmup is 120+60+80 ticks at 0.05 s, giving a 13 s event offset. This audit subtracts 13 s (or explicit `eventTimeOffset`) before checking late resolution. The former analyzer compared incompatible clocks and could credit an early return as an ending. Tests cover that false positive.

## Representative frame inspection performed in this run

Evidence paths below are relative to `/home/mm/.cache/mw-work/scenario-audit/lanes/neon/work/`.

| Evidence opened | Conservative finding |
|---|---|
| `kickabout/focus.jpg` and full `kickabout/shots/051.jpg` | Football is not confidently resolvable at full-frame scale. The trace inventory can support football presence but cannot establish readability. This agrees with the historical fail despite its former coarse 12/12 score. Do not call the ball absent. |
| `travelingMusician/focus.jpg` | Instrument and performance are not confidently identifiable in this sheet. Sparse frames cannot prove walking or strumming. The proposal's tip basket and loaf are intended additions, not proof that they already exist. |
| `kiteFlying/focus.jpg` | A small red/orange diamond is visible near t=41 s. A tether/tail and clear actor-to-kite connection are not resolvable. Retrieval and ending cannot be certified from these selected stills. |
| `ponyRide/focus.jpg` | Pony and mounted rider are identifiable in middle frames, with unmounted pony before/after. Actual mounting/dismounting transitions, gait and final off-screen exit are not established by six sparse stills. The sole historical visual pass is not sufficient for animation certification. |

Vision-tool caution: initial sheet reviews incorrectly described changing digital crops as camera movement and overstated unresolvable objects as absent. Those claims are rejected. The harness uses a fixed camera; `focus.jpg` deliberately changes crops. The full kickabout frame was inspected with that correction and returned **not resolvable**, not absent. This audit does not convert uncertain vision prose into engine facts.

## Controls

The test suite has a synthetic positive proxy fixture, then independently removes action, a required prop, sufficient dwell, and narrative-ending evidence while leaving runtime completion successful. Additional controls reject disconnected samples, action after release, movement-only action dwell and a wrong clock comparison. A real archived `kickabout` trace is copied in memory and stripped of `football`: original prop check supports it, changed trace fails the prop requirement, while both retain completion. No archived evidence is edited. Recovery-tool alternatives and page-error failure also have controls.

## Remaining evidence gaps

- Missing historical visual verdicts and screenshots: `windstorm`, `thaw`.
- Missing proposal specs: `fenceBuild`, `ponyRide`, `thaw`, `windstorm`. A `fenceBuild.spec.error.json` file is not a completed specification.
- All 101 scenarios need current-build provenance and dense animation evidence before an animation or whole-quality pass can be claimed.
- A single seed, daytime/mostly clear weather, quiet fixture and 5 s shot cadence do not cover normal crowded operation, brief end beats, night/weather variants, occlusion, joint motion, or all recovery damage branches.
- Prop inventory has broad coverage but cannot detect missing kite string/tail, unreadable football, wrong-hand attachment, wrong tool action, or a missing specification-only prop. Those remain visual/spec requirements, not inventory passes.

Only this new audit directory is owned by this task; existing source and QA files were not changed.
