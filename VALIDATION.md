# Validation results

All validation below was run locally on the machine described in [ARCHITECTURE.md](ARCHITECTURE.md).

## Phase 0 — machine and stack selection

- Hardware WebGL2 via ANGLE / D3D11 on Intel Arc 140T: actual 3D scene, **3 draw calls / 5,762 triangles**, zero browser/shader errors.
- Forced SwiftShader via Vulkan: the same scene rendered on the **actual software driver**, with zero browser/shader errors.
- Fixed-step proof: `requestAnimationFrame` disabled and zero RAF calls.
- Four actual 48-frame capture-to-MP4 measurements recorded in `artifacts/phase0/capture-benchmark.json`.
- Selected raw-canvas JPEG at quality 0.92: **48 frames in 2.810 s**, **17.08 export FPS**, **50.96 ms mean capture**, **994.90 MiB maximum sampled aggregate RSS**. Faster than either CDP method on the finalized measurement.

## Phase 1 — deterministic full-scene video gate

**PASS** — `artifacts/core-smoke.mp4`

- **H.264 / yuv420p**, **720×1280**, **24/1 fps**
- **72 decoded frames / 3.000 seconds**
- **AAC, stereo, 48,000 Hz**, from the original deterministic test-tone fixture
- **Zero browser or shader errors**
- Actual Core Ultra / Arc D3D11 hardware backend
- **4.0552 s total**, **31.2834 ms mean frame**, **42.8148 ms p95 frame**, **17.7542 FPS export throughput**
- **1,121,259,520 bytes / 1,069.3164 MiB** maximum sampled harness RSS

See `artifacts/core-smoke.mp4.stats.json`.

## Phase 2 — core, look pipeline, camera and adapters

Implemented normalizer, seeded construction, fixed clock, model/actor waypoints, terrain-height grounding, camera cuts/eases/target following/handheld offsets, three look presets, weather instancing, decoded GLB + rig cloning, focal-length interpolation and shared resource ownership. Details in [ARCHITECTURE.md](ARCHITECTURE.md).

## Phase 3 — automated adapter verification

**PASS** — `terrain`, `weather`, and `glb-actor`, including the rigged GLB fixture's animation clip.

Each adapter passed all four checks:
- Zero exceptions and zero WebGL/shader errors.
- Valid, finite, nonnegative metered bounds, max extent below 5000 m.
- Actual pixel differences after exactly 24 fixed updates; zero browser RAF calls.
- Geometry and texture counts exactly restored to their warmed baseline after disposal.

The gate disables reference-only shadow-target allocation and warms shared PBR lookup resources before measuring adapter memory. Diagnostic traces identify the actor's bone-texture allocation and its explicit disposal; they do not confuse it with shared shadow or PBR lookup textures. The test does not relax this memory criterion.

`weather` also passed under **forced SwiftShader**, with the actual software device string captured in the report. Evidence:
- `artifacts/verify/summary.json`
- `artifacts/verify/terrain.json`
- `artifacts/verify/weather.json` — the software variant
- `artifacts/verify/glb-actor.json`
- `artifacts/verify/<id>/frame-0.png` and `frame-24.png`

## Phase 4 — five-second stress render

**PASS** — `artifacts/demo-storm.mp4`, **forced software backend**

| Measure | Result |
|---|---|
| Backend | `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)` |
| Profile | cpu_safe software fallback, 512 shadow map, 900 rain particles |
| Resolution | Native 720×1280, portrait |
| Video | H.264 / yuv420p, 24/1 fps |
| Decode-checked frames | 120 |
| Duration | 5.000 seconds |
| Total wall time | 12.3287 seconds |
| Mean + p95 frame time | 88.3953 ms + 101.2442 ms |
| Export throughput | 9.7333 FPS, with a fixed 24 FPS movie clock |
| Maximum sampled harness RSS | **1,072,148,480 bytes / 1,022.4805 MiB**, below 2 GiB |
| Browser errors | 0 |

`artifacts/previews/demo-storm/` includes **0.5 s**, **2.0 s**, and **4.0 s** PNGs on real frame boundaries. They were inspected: rain, wet terrain and terrain-following puddles, perspective change, and lightning-driven illumination are visible. The scene uses two hard-cut shots.

## Additional checks

- **6/6 unit tests passed**: normalization dimensions and grounding, invalid bounds, shared-reference disposal, seeded randomness, integer parameters, exact Three dependency pin.
- **Local HTTP security smoke test passed**: module serving works, root escapes are rejected.
- **All source JavaScript files pass `node --check`.**
- `npm ls three --all` shows **one `three@0.185.1 overridden`** dependency; no duplicate in the current tree.
- Video and audio metadata independently verified with FFprobe: smoke includes stereo 48 kHz AAC, and storm has the expected silent-video stream as configured.
- Full original rigged-model GLB is generated locally; external actor files are not silently substituted for it, and the fixture has its own CC0 declaration.

The original baseline code and generated proof were also delivered as `stage-harness-delivery.zip`. Reproduction commands are in `README.md`. The initial harness was later published to the authorized private GitHub repository; subsequent changes are separately reviewed and committed there.

## Narrated kitchen explainer

**PASS** — `artifacts/why-pot-bottom-black.mp4`, rendered with the harness using hardware WebGL2 / Intel Arc 140T through ANGLE D3D11.

| Measure | Result |
|---|---|
| Format | Native 1080×1920 portrait, balanced profile |
| Video | H.264 High / yuv420p, 24/1 fps |
| Frames and duration | 1,142 decoded frames, 47.583333 seconds |
| Audio | AAC stereo, 48 kHz, matching 47.583333 seconds |
| Camera shots | Six, including flame, soot and cleanup views |
| Wall time / mean frame | 52.9578 s / 41.8305 ms |
| Maximum sampled harness RSS | 2,051,493,888 bytes / 1,956.457 MiB across 60 samples |
| Browser exceptions / shader errors | 0 |

FFprobe independently verified both streams, and the completed MP4's entire video and audio streams were decoded with FFmpeg without error. A final encoded-frame storyboard (`artifacts/why-pot-bottom-black-storyboard.png`) was inspected after camera corrections. It shows the pot and eggs, a yellow flame, darkening lower metal, a blue flame, cleaning guidance, and the heat-oxide distinction. It is labelled as an exaggerated 3D illustration rather than a measured simulation or live recording.

Both `kitchen-soot` and `story-captions` passed all four adapter gates (bounds, visible clock-derived motion, exact geometry/texture restoration, zero browser errors); all five current registry adapters passed. The full-frame comparison samples average RGB over a grid so small text and motion cannot disappear between sparse point samples. Narration is locally generated from the included script with offline English SAPI Microsoft Zira; water/room ambience is original synthesized audio. The scene, full transcript, captions, and WAV assets stay editable. See `docs/kitchen-soot-demo.md`.
