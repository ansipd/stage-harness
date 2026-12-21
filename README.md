# stage-harness

Deterministic Three.js composition and headless rendering for portrait or landscape cinematic 24 FPS MP4s. Plain JavaScript, native ES modules, no application bundler, one shared scene, one pinned Three.js version, and software GPU fallback.

## Agent-first video production

Start with [DIRECTOR.md](DIRECTOR.md), root [AGENTS.md](AGENTS.md) and [the source-library review](docs/ECOSYSTEM.md). `npm run director` routes content intake, validation, voice/shot locking, native previews, verification and full MP4 rendering. A real source-file-driven example is `scenes/gear-studio-proof.json`, with supplied narration and the shared-Three `studio-gear-train` and `studio-frame` adapters. No additional renderer or duplicate runtime.

**Source, model quality and factual direction determine the result.** Intake-generated adapters are explicitly drafts until their geometry, framing and licensed source have been reviewed. This is not a promise of automatic photorealism from a topic sentence.

## Quick start

Requirements:
- Node.js 22+ (tested with 25.2.1).
- Google Chrome, Chromium or Microsoft Edge. `STAGE_CHROME` can override its executable path.
- FFmpeg/FFprobe. Use PATH, `%LOCALAPPDATA%\RiverPilot\ffmpeg\...`, or `STAGE_FFMPEG` / `STAGE_FFPROBE`.

From this directory:

```powershell
npm install

# Machine probe and capture benchmark
npm run probe
npm run benchmark

# Visual QA at exact 24-FPS frame times
npm run preview -- scenes/demo-storm.json --times 0.5,2,4 --quality cpu_safe

# Full five-second storm film, even on an unavailable/accelerated GPU
npm run render -- scenes/demo-storm.json --out artifacts/demo-storm.mp4 --quality cpu_safe --software

# Three-second integration gate
npm run render -- scenes/core-smoke.json --out artifacts/core-smoke.mp4 --quality cpu_safe

# All four gates for all starter adapters
npm run verify

# One adapter
npm run verify -- glb-actor
```

Use `--fast` on a balanced scene for a 720×1280, reduced-cost render. `--software` forces SwiftShader; `STAGE_SOFTWARE=1` is equivalent. Both commands export from a real 3D scene and a fixed clock; nothing is interpolated between downloaded stills or a slideshow.

Read [ARCHITECTURE.md](ARCHITECTURE.md) for machine measurements, why each tool was selected, quality profiles, resource ownership, and the evidence layout.

## Scene format

```json
{
  "name": "storm-scene",
  "seed": 554875682,
  "fps": 24,
  "durationSec": 5,
  "aspect": "9:16",
  "quality": "low",
  "look": "realistic_storm",
  "modules": [
    {"id":"terrain","adapter":"terrain","params":{"widthMeters":84,"depthMeters":76,"resolution":72}},
    {"id":"weather","adapter":"weather","params":{"count":4000,"seed":91,"wind":1.2}},
    {"id":"runner","adapter":"glb-actor","params":{
      "url":"assets/your-character.glb",
      "targetHeightMeters":1.8,
      "clipName":"Run",
      "speedMetersPerSec":1.5,
      "waypoints":[[0,0],[1,2],[3,3]],
      "loop":true
    }}
  ],
  "shots": [
    {
      "fromSec":0,"toSec":2.5,
      "from":{"position":[3,2,6],"target":[0,0.8,0],"fov":43},
      "to":{"position":[2,2.5,5],"target":[0,1,0],"fov":40},
      "followId":"runner",
      "targetOffset":[0,0.7,0],
      "followOffset":[2.2,1.7,4],
      "easing":"smoothstep",
      "handheld":{"amplitude":0.015,"frequency":0.6,"seed":4}
    },
    {
      "fromSec":2.5,"toSec":5,
      "from":{"position":[-5,3,8],"target":[0,0.8,0],"fov":43}
    }
  ],
  "audio":[{"path":"assets/rain.wav","volume":0.55,"startSec":0,"loop":true}]
}
```

- `fps` is strictly **24**. Durations and preview times must land on a frame boundary.
- `aspect` accepts `9:16` or `16:9` and swaps output dimensions accordingly.
- Looks are `realistic_day`, `realistic_storm`, `anime_cinematic`.
- Asset and audio paths are **project-relative**. Keep GLBs, textures and audio under the project. Scenes run on a loopback HTTP server; they do not download unrestricted remote assets during video export.
- Audio accepts a string path or objects `{path, volume, startSec, loop}`. Multiple tracks mix into AAC 48 kHz audio with gain limiting. Even a silent scene remains valid video.
- Every module binding has a unique object `id`. Follow targets refer to those ids, not an implementation-specific Three.js object reference.

## Adapter contract

A registry entry describes `module`, `license`, `tags`, `vramCostMiB`, `paramsSchema` and optional `requires`. Only requested adapters and required dependencies are imported.

```js
import * as THREE from 'three';

export default {
  async mount(ctx, params) {
    const local = new THREE.Mesh(geometry, material);
    const root = ctx.addObject(local, params.id, {
      centerXZ: true,
      targetHeightMeters: params.height,
    });

    return {
      root,
      update(dt, elapsed) {
        // This is the ONLY animation clock.
        // Do not register requestAnimationFrame or read wall time to advance objects.
        local.rotation.y = elapsed * 0.1;
      },
      dispose() {
        local.geometry.dispose();
        material.dispose();
        root.removeFromParent();
      },
      // Optional: a true deterministic absolute seek.
      seek(seconds) { local.rotation.y = seconds * 0.1; },
    };
  },
};
```

`ctx` exposes:

| Field | Meaning |
|---|---|
| `scene` | Shared `THREE.Scene`. No repository-owned scene is created. |
| `camera` | One director-controlled perspective or orthographic camera. |
| `renderer` | One shared WebGL2 renderer. An external render loop is explicitly rejected. |
| `quality` | Frozen quality profile with dimensions, particle and shadow caps. |
| `getTerrainHeight(x,z)` | Height in metres for normal actor/prop grounding. |
| `addObject()` | Mandatory normalized mounting: finite box, metre/Y-up scale, base at y=0. |
| `getObject(id)` | Look up a registered normalized object for target/camera relationships. |
| `seededRandom(seed)` | Seeded local PRNG. Use when constructing positions or variations. |
| `environment` | Read-only look values, including deterministic lightning strength. |

### Studio additions

`studio-gear-train` provides a normalized, configurable integer-ratio gear pair with an explicit proof counter. `studio-frame` supplies a native-resolution gradient backdrop, chapter titles, progress bars and optional mechanism metrics in the same WebGL renderer, with deterministic seeking and full resource cleanup.

For technical macro compositions, use `camera.projection: "orthographic"` with `frustumHeightMeters`; per-shot heights and roll are supported. Depth of field requires a perspective camera and is rejected for orthographic scenes rather than silently degrading.

### GPU resources

Owned geometries, materials, textures, skeleton textures and decoder workers **must** be released. Don't call `.dispose()` on a geometry or material shared with another live object. Use reference counting/context-owned caches for shared GLBs and uniforms.

Rigged actors use `SkeletonUtils.clone()`, because a regular `Object3D.clone()` does not correctly restore a skeleton's references. Instance-specific skeleton textures are disposed by the actor. The underlying GLB mesh/material cache retains ownership until its last reference is released.

## Verification behavior

`npm run verify` boots each adapter in isolation in `cpu_safe`, with a stable camera and unanimated daylight look. It checks:

1. **Zero exceptions/WebGL shader errors.** Page errors, HTTP asset errors and shader failures are preserved in the report.
2. **Valid normalized bounds.** Mounted roots are normalized and have finite, nonempty extents <= 5000 metres.
3. **Clock proof.** 24 `1/24` updates yield changed readback pixels; zero browser RAF calls are tolerated by the frame counter.
4. **Exact resource restoration.** `renderer.info.memory.geometries` and `.textures` return to the warmed shared-scene baseline.

The gate disables shared shadow-target allocation so renderer-wide, shared shadow allocations cannot be mistaken for an adapter leak. It pre-warms shared PBR lookup resources for the same reason. Actual shadowed rendering and multiple cuts are then exercised in `scenes/demo-storm.json`.

Actual first/24th-frame images and machine-readable results are under `artifacts/verify/`. Failed gates return a nonzero exit code rather than silently continuing.

## Adding a GitHub library

1. Review and preserve the upstream license. Current registry allow-list: MIT, Apache-2.0, CC0-1.0. Review asset licenses independently.
2. Verify it can mount in an external `THREE.Scene`, advance with manual update calls, and accept a shared sky, light rig and post pipeline. A repo that requires its own renderer/composer is not silently treated as compatible.
3. Vendor the source or install the package while keeping **exactly one** `three@0.185.1`. `package.json.overrides` enforces the dependency root. TypeScript-only vendor code may be compiled for that dependency, but must not pull in another Three.js runtime.
4. Write a thin adapter and normalize its root. Keep assets local, meters consistent, and particle budgets below the active profile.
5. Run `npm run verify -- <adapter-id>` until errors, scale, clock and resource-disposal checks all pass.
6. Leave registry tags, cost estimates, license, params schema and dependencies for later scene composition.

`npm ls three --all` can show the dependency tree. This doesn't attempt to bypass a bundled duplicate Three.js copy inside unreviewed vendor code.

## Diagnostics and reproducibility

Failed loads identify browser console errors, module URL failures and shader errors. Local HTTP serving is confined to the project on 127.0.0.1. `STAGE_HTTP_DEBUG=1` adds asset-path diagnostics when needed.

- `artifacts/phase0/` — browser backends, two-second benchmark films and measurements.
- `artifacts/core-smoke.mp4(.stats.json)` — 72-frame integration and mixed-audio gate.
- `artifacts/verify/` — adapter evidence.
- `artifacts/previews/demo-storm/` — 0.5, 2.0 and 4.0 second PNG previews.
- `artifacts/demo-storm.mp4(.stats.json)` — 120-frame storm stress, active backend, FPS, per-frame timings and RSS.

Memory reports use maximum **sampled working-set RSS** for harness Node, FFmpeg and CDP-reported browser workers, not whole-system usage. CPU-safe/low runs fail if that value reaches 2 GiB. GPU info-memory is separately evaluated by the adapter verification gate.

## License

Harness code is MIT. Three.js is MIT; Playwright is Apache-2.0; FFmpeg is provided by its own distribution. See `LICENSE` and preserve the notices for dependencies and assets when redistributing them. The original test fixture is explicitly CC0-1.0; it is not a substitute for a supplied actor model.
