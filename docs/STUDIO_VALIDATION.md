# Studio toolkit validation

Current worktree: `feature/cinematic-director`. These are measured results, not a promise of universal automatic quality or compatibility with every external library. Nothing here has been committed or pushed as part of this work.

## Actual completed harness example

**`artifacts/studio-gear/gear-train-studio.mp4`**

- **13.75 seconds, 330 native frames, 1920×1080, 24 FPS, H.264/yuv420p**.
- Uses the existing `StageRunner` and shared `stage-gear-train` / `studio-frame` adapters, not an independent video reader or a duplicated Three.js bundle.
- Fixed `1/24` stepping and deterministic absolute seek; real changing gear rotations and explicit **12:36 = 3:1** ratio/counters, not still-frame interpolation.
- Branded intro, close-ups, count proof and outro in a shared studio look. Chapter labels, readable typography and a subtle cyan/amber backdrop were inspected at each of five shots and through a storyboard extracted from the final encoded movie.
- Uses the supplied original gear narration/effects WAV (`episodes/gear-studio-proof/audio/gears.mix.wav`), with source and ISC notice preserved.
- Full video and audio streams were decoded with FFmpeg `-xerror`: **PASS**.
- Encoded audio: AAC, 48 kHz mono, matching the supplied mix.

Measured on this computer (not a guarantee for other hardware):

| Measure | Result |
|---|---|
| Backend | Hardware WebGL2 / Intel Arc 140T through ANGLE D3D11 |
| Profile | Balanced, native 1920×1080 |
| Total wall time | **33.2608 seconds** |
| Mean scene-to-buffer frame time | **82.7357 ms** |
| p95 scene-to-buffer frame time | **110.5886 ms** |
| Wall export throughput | **9.9216 fps** (the video's actual timeline is fixed 24 fps) |
| Peak sampled harness RSS | **2,069,282,816 bytes / 1,973.422 MiB** across 30 samples |
| Browser errors | **0** |
| File size | **8,852,331 bytes** |

RSS covers the Node, FFmpeg and browser workers reported by CDP; it is not a claim about the whole system.

## CPU-safe software fallback export

**`artifacts/studio-gear/cpu-safe-smoke.mp4`** — same adapters and a deliberately short 72-frame excerpt, not a substituted still or abbreviated mockup.

| Measure | Result |
|---|---|
| Backend | SwiftShader via ANGLE, forced software WebGL2 |
| Profile | cpu_safe software, shadows 512, particles <=900, post-processing off |
| Output | **1280×720, 24 FPS, 72 native frames, 3.000 seconds** |
| Total wall time | **16.0725 seconds** |
| Mean frame time | **173.2593 ms** |
| p95 frame time | **260.8824 ms** |
| Peak sampled harness RSS | **1,189,388,288 bytes / 1,134.289 MiB** across 9 samples |
| 2 GiB cap | **PASS** |
| Browser errors | **0** |

This proves renderability without discrete-GPU acceleration. Speed will vary with scene/model complexity; offline export rate is intentionally separate from the output frame clock.

## All registered adapters: four gates

`npm run verify -- --software` was extended to run **every registry adapter**, not only the original starter three. **All nine passed** with real browser creation/shader execution, normalized finite bounds, pixel changes on the shared clock and exact post-disposal geometry/texture counts returning to the warmed baseline. There were zero browser RAF calls (no autonomous render loop).

| Adapter | Changed sample values / 288 |
|---|---:|
| studio-gear-train | 18 |
| studio-frame | 39 |
| terrain | 21 |
| weather | 149 |
| glb-actor | 66 |
| boiling-pot | 229 |
| forest-oak | 174 |
| vfx-pack | 248 |
| heart-attack | 144 |
| subsea-cable | 106 |

Memory comparisons use a warmed shared-scene baseline so shared PBR/environment allocations are not mistaken for adapter leaks. GPU-memory counters are not invented measurements of total RAM, and software verification is not used as proof of photorealism or accurate engineering/medical facts.

The frame digest now averages RGB over a 12×8 grid of **native pixel blocks**, rather than sparse individual pixel picks. This made the gate sensitive to small moving markers and text while preserving the requirement that actual motion—not clock time alone—produce image changes. The camera/plane positioning was inspected in the normalized hierarchy.

## Tests and package/runtime checks

- **33 tests pass** across original normalization/time/audio/adapter helpers and new studio/content/camera/ratio cases.
- `npm run build` passes syntax checking for the harness and new studio/director modules.
- `npm ls three --all` shows exactly one overridden `three@0.185.1`.
- HTTP root-confinement check passes; new `src/studio/` helpers are served only through the allowed local alias.
- Content intake worked from the timed script through schema validation: five shots, 13.75 s, 330 frames and preserved narration/source.
- **33/33 unit tests, full test suite PASS**, plus the separate full 9-adapter software gate and native media decode.
- Optional camera projection validation rejects unsupported projection values and unsupported orthographic depth-of-field, rather than silently using incorrect projection math.

## Local neural narration proof

`npm run director -- prepare scenes/kokoro-local-smoke.json` ran the actual planner using the **local Kokoro implementation** with `am_michael` and **no API key**.

Generated spoken clip was measured at **2.9167 seconds**. Shot locking retained a 4-second scene (96 frames), exact 24 fps boundaries and no timing overflow. This demonstrates working local neural speech generation on this machine; see `artifacts/verify/kokoro-local/` and the episode/tool's cache for the produced clips and timings.

Do not infer an approved listening test or human-perceived naturalness from file duration alone. Pronunciation and artistic delivery still require review. First-time model acquisition/caching may require network access and qualified model/license checks; future fully air-gapped machines need previously cached allowed models or supplied narration.

## Reusable agent/package deliverables

- `AGENTS.md`: strict production contracts and review requirements.
- `DIRECTOR.md`: current content-first workflow and API options.
- `skills/stage-director/SKILL.md`: discoverable instructions for other agents.
- `production/episode-brief.example.json`: structured content/claim/reference planning example.
- `src/cli/director.mjs`: non-overwriting source-file episode intake, validation and routing for existing preparation/preview/render/verify paths.
- `src/studio/materials.mjs`, `gear-train.mjs`: reusable physical materials and model/animation helpers.
- `src/adapters/studio-frame.mjs`, `studio-gear-train.mjs`: normalized, clock-driven, disposable scene modules.
- `catalog/external-candidates.json` and `docs/ECOSYSTEM.md`: public source/license/bridge screening, explicitly not a guarantee of compatibility.
- `artifacts/studio-gear/`: actual MP4s, reports, storyboards and native shot previews; `artifacts/verify/`: real per-adapter gate evidence.

The toolkit teaches how to build appropriate models, align voice and animation, and assess actual output. It does **not** solve arbitrary-topic photorealism, supply professional human assets, or make every public library compatible. Current source changes are local-only until a separate user-authorized commit/push.
