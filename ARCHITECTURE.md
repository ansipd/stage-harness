# stage-harness architecture

## Purpose

A modular, deterministic **Three.js** cinematic rendering harness. A `scene.json` selects a shared look, a camera director and a small set of adapters. Node.js orchestrates fixed-frame browser rendering, capture and FFmpeg encoding. Adapter authors supply objects, motion and disposal—not a second scene or rendering loop.

The original rigged test mesh and synthesized test audio in `assets/fixtures/` were created for this project. They are not downloaded character assets.

## Phase 0: measured machine probe

Probe date: **2026-12-19**. Raw results are in `artifacts/phase0/machine-probe.json`.

| Component | Observed value |
|---|---|
| CPU | Intel Core Ultra 7 255H, 16 cores / 16 logical processors |
| Memory | 16 GB total (about 3 GB available during the probe while other work was active) |
| OS | Windows 11 Home, 10.0.26300 |
| GPU | Intel Arc 140T, 8 GB; driver 32.0.101.9150 |
| JavaScript | Node.js 25.2.1, npm 11.6.2 |
| Browser | Installed Google Chrome, driven by Playwright Core without downloading another browser |
| Video | Portable FFmpeg with `libx264` and FFprobe |

**Hardware WebGL2:** `ANGLE (Intel, Intel(R) Arc(TM) 140T GPU (8GB) ... Direct3D11 ... D3D11)` produced 3 draw calls and 5,762 triangles, with zero browser or shader errors.

**Software WebGL2:** `--use-angle=swiftshader --enable-unsafe-swiftshader` produced the same scene through `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) ...), SwiftShader driver)`. This is an actual tested software fallback, not a theoretical branch.

WebGPU was available and identified the Intel `xe-lpg` architecture. **WebGL2 is intentionally still the renderer** because it works with the broadest existing Three.js scene libraries. GPU selection is based on the WebGL renderer string rather than assuming a WebGPU presence proves acceleration.

Raf was disabled during the probe. The proof scene advanced only through `step(1.0/24)`, and `blockedRafCalls` remained **0**.

### Capture benchmark

A 240-instance, shadowed benchmark scene was stepped for **48 real frames** (two seconds at 24 FPS) in a **native 720×1280** canvas. Every candidate fed its real canvas frames through stdin into FFmpeg, `libx264`, and `yuv420p`. First-frame readback was decoded through FFmpeg to verify actual picture data. Values below are measured on this machine; they are not render-time guarantees for other scenes.

| Capture method | Wall time | Export throughput | Mean frame capture | Maximum sampled aggregate RAM |
|---|---:|---:|---:|---:|
| CDP screenshot, PNG | 7.461 s | 6.43 FPS | 152.33 ms | 948.88 MiB |
| CDP screenshot, JPEG | 5.740 s | 8.36 FPS | 77.10 ms | 970.87 MiB |
| Canvas PNG → stdin | 3.828 s | 12.54 FPS | 77.60 ms | 992.23 MiB |
| **Canvas JPEG → stdin** | **2.810 s** | **17.08 FPS** | **50.96 ms** | **994.90 MiB** |

Sources: `tools/benchmark.mjs`, `artifacts/phase0/capture-benchmark.json`, and four actual two-second MP4s in `artifacts/phase0/`.

Raw CDP and canvas PNG exports produced identical MP4 byte sizes, a useful check that the direct canvas route is not a blank-screen shortcut. FFmpeg memory measurement uses `SystemInfo.getProcessInfo` at browser scope, plus `tasklist` on Windows and the Node/FFmpeg PIDs. It reports **maximum sampled working-set RSS**, not a fictitious instantaneous total and not the machine's RAM while Blender or unrelated processes run concurrently.

### Selected stack

- **Runtime:** existing Node.js, current JavaScript and native ES modules. No TypeScript compilation, framework or application bundler is needed for the harness itself. This keeps startup, installed dependencies and disk use small.
- **Renderer:** one pinned `three@0.185.1`, using `THREE.WebGLRenderer` with ACES Filmic tone mapping and one shared scene. Browser `importmap` resolves `three` and `three/addons/` to that same installation. npm `overrides` also pins `three:0.185.1` for third-party repositories.
- **Capture:** **raw canvas JPEG at quality 0.92** for video export, selected from the final benchmark. **Lossless PNG** remains the snapshot format for visual QA and clock verification.
- **Encoding:** backpressure-aware stdin streaming to `libx264`, `yuv420p`, AAC audio at 48 kHz where tracks are supplied. Frame files are required only for requested previews. No slideshow, frame interpolation or unbounded image-sequence accumulation is used.
- **GPU fallback:** explicit or automatic `--use-angle=swiftshader` launch. Software mode uses smaller shadow maps, no bloom, simplified materials, and hard particle caps.
- **Memory:** module-owned resource tracking, shared-asset reference counts for cloned rigged actors, and measured GPU-counter disposal checks. No claim is made that an arbitrarily huge uploaded asset fits every machine; the budget is measured and rejected rather than ignored.

All probe scripts remain available so selections can be revisited on other hardware:

```powershell
npm run probe
node tools/server-smoke.mjs
npm run benchmark
```

## Architecture map

### Fixed clock and frame export

`src/browser/stage-runner.mjs` initializes the renderer, global look and requested module bindings. The browser bootstrap disables `requestAnimationFrame`. Runtime `update(dt, elapsed)` is called by the runner; the renderer's `setAnimationLoop(callback)` override rejects external render loops.

- **Frame 0:** mount and apply time zero, render and capture it.
- **Subsequent frames:** `step(1.0 / 24)`, update shared environment, update modules in dependency order, update the camera, render once, capture once.
- **Preview seeks:** use an adapter's absolute `seek()` support, or reset and replay fixed `1/24` updates without rendering intermediate frames.
- **Stateless frame times:** weather and camera paths use the supplied elapsed seconds, not wall-clock time. Imported animation mixers use fixed `dt` updates. Primitives needing randomness use a seeded PRNG during construction.

### Adapter contract

```js
export default {
  async mount(ctx, params) {
    // Build a local object, attach it with ctx.addObject().
    return {
      root,
      update(dt, elapsed) { /* only fixed-clock changes */ },
      dispose() { /* release all owned GPU geometry, materials, textures */ },
      seek(seconds) { /* optional absolute seek */ },
    };
  },
};
```

`ctx` exposes the shared scene, camera and renderer, `quality`, `getTerrainHeight(x,z)`, `addObject(root,id,options)`, `getObject(id)`, `seededRandom(seed)`, and read-only unified environment state. No renderer replacement or post-processing ownership is exposed to modules.

`registry.json` supplies the root, dependencies, tags, approximate `vramCostMiB`, JSON-schema-like parameter validation and a **license gate**. Only adapters explicitly named in the scene (plus their declared dependencies) enter the import list. Then their roots are normalized and mounted.

### Meters, coordinates and normalized mounting

`src/core/geometry.mjs` computes a finite bounding box before normalizing, rejects entries exceeding 5,000 m, optionally applies `targetHeightMeters`, and places **base y = 0** in a neutral outer group. Child bind poses are preserved; scene units are **1 unit = 1 metre, Y-up**. Terrain uses the same local/world coordinate convention, and its sampled height function supplies actor foot placement.

Rigged GLBs are `SkeletonUtils.clone()`d. Embedded cameras and lights are removed so a model cannot introduce a second camera or lighting rig. A per-context cache shares immutable source GLBs between actor instances; disposal of shared geometry occurs only when the last source reference goes away. The central ownership metadata prevents generic cleanup from prematurely disposing resources owned by that cache.

### Look and camera

`src/browser/look-pipeline.mjs` owns the sky, fog, lights, exposure, and optional balanced-profile bloom. The renderer always uses ACES Filmic.

- `realistic_day`: sky gradient, sunlight, soft shadows and light atmospheric fog.
- `realistic_storm`: dark overcast sky, rain haze, wet puddle specularity and fixed-time lightning at 2.0, 2.2, 4.0 and 4.18 seconds.
- `anime_cinematic`: vibrant rims, warmer sun, stylized color rig and modest bloom.

Modules animate their own objects; only the look owns the external environment. `src/browser/camera-director.mjs` uses one camera for hard shot cuts, eased per-shot movement, `followId` target tracking, follow/target offsets, interpolation of focal length and deterministic subtle handheld motion.

### Adapters included

- `terrain`: procedural measured heightfield, seeded soil texture, terrain-height query, and instanced grass swaying on the clock. Wet terrain has geometry-following puddle patches.
- `weather`: seeded instanced rain, capped by profile, moving mist sprites and visible lightning rays. Every frame is derived from elapsed seconds; no live timer or per-frame randomness.
- `glb-actor`: GLB loading, optional Draco support, rig-aware clone, `AnimationMixer`, waypoint movement, face direction and terrain-height grounding.

### Protocol for adding a GitHub library

1. Inspect the upstream license; current automatic allow-list is MIT, Apache-2.0 or CC0-1.0. Preserve upstream license notices for its vendored source/assets.
2. Confirm it can mount geometry into an externally owned `THREE.Scene`, advance through manual `update(dt)`, and let the shared scene own sky/lighting/post-processing. Do not silently accept incompatible global scene-central libraries.
3. Install or vendor source without a duplicate Three.js instance. Use the pinned dependency and an adapter-local import or bundled dependency when TypeScript requires compilation.
4. Write a thin adapter. Normalize the root; do not load arbitrary runtime remote assets in a deterministic capture.
5. Run `npm run verify -- <adapter-id>`. It rejects initialization errors and shader errors, invalid/empty/oversized bounds, unnormalized mounts, non-advancing pixel output and failure to restore baseline GPU geometry/texture counts.
6. Only after all four checks pass, keep the module and its tags/schema/license metadata in the registry.

## Quality profiles

| Profile | Output, portrait/shape | Shadow cap | Particle cap | Post / materials |
|---|---|---:|---:|---|
| `cpu_safe` | 720×1280 | 512 | 900 | Off / simplified |
| `low` | 720×1280 | 1024 | 1,400 | Off / simplified |
| `balanced_fast` | 720×1280 | 1024 | 1,800 | Light/bloom off on fallback |
| `balanced` | 1080×1920 | 2048 | 4,500 | Moderate bloom / Standard PBR |

`16:9` swaps width and height, using the same capture and memory profile. All capture formats match the canvas's native pixels. `cpu_safe` and `low` reject measured harness RSS ≥ 2 GiB. Balanced quality is tailored for the actual Arc 140T, but is also tested through the simpler software path.

## Reports and evidence

- `artifacts/phase0/` — machine, browser and capture evidence.
- `artifacts/core-smoke.mp4` and `.stats.json` — three-second, 72-frame exit gate.
- `artifacts/verify/<adapter>.json` and `verify/<adapter>/frame-0.png`, `frame-24.png` — actual adapter gate evidence.
- `artifacts/previews/demo-storm/` — 0.5, 2.0 and 4.0-second visual QA frames.
- `artifacts/demo-storm.mp4` and `.stats.json` — five-second actual stress capture, backend, frame timings and sampled RAM.

Every success claim is intended to come from these generated reports and media, not from a successful source-code compilation alone.
