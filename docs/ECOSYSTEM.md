# External libraries and agent discovery

## Evidence boundary

The current public-source survey is in `catalog/external-candidates.json`. It covers **44 requested repositories** through GitHub metadata where available, plus raw public README/package/license files after the anonymous API limit was reached. No credentials were used, no packages executed and no media models were downloaded for the audit.

| Classification in `external-candidates.json` | Count |
|---|---:|
| Adapter **candidates** (not yet runtime-approved) | 29 |
| Workflow or bridge review required | 8 |
| Incompatible with the pinned Three runtime | 2 |
| Separate WebGL canvas / bridge required | 1 |
| Style reference only | 1 |
| Metadata/branch lookup blocked | 3 |

**Adapter candidate never means “install and assume compatibility.”** Each external module must also pass the root AGENTS.md contract: verified license, review of its actual API, one `three@0.185.1`, a normalized external `THREE.Scene` object, fixed-clock updates, no independent renderer/post pipeline, and exact resource restoration. Metadata does not establish these facts.

The audit tool is `node tools/audit-sources.mjs --all` (or `--repos owner/name`). It produces data, not an approval or installation. The three blocked lookups are recorded as unavailable, not falsely marked incompatible.

## High-value candidates

- **[WateryJS](https://github.com/maxliebscher/WateryJS/)** — MIT; observed peer range `>=0.185.1 <0.188`, so version alignment is promising. Evaluate its model/scene mounting and manual update APIs before considering it for water. Keep a software-visible fallback in case reflection/transmission support is unavailable.
- **[camera-controls](https://github.com/yomotsu/camera-controls/)** — MIT with a compatible-looking peer signal. It can be useful to a director if its state is advanced by the harness rather than another scheduler; `CameraDirector` remains the owner of camera projection and shot direction.
- **[three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh/)** — MIT, peer `>=0.159.0`. A strong candidate for spatial queries/collision helpers, without making it a separate renderer.
- **R3F / Drei / Drei Vanilla** — potentially useful object and scene helpers, but React-style root ownership, `useFrame` and renderer setup are not automatically compatible with the harness’s one shared Scene/renderer/fixed capture. Evaluate a thin bridge or export a normalized object root instead of mounting the full app.
- **[Postprocessing](https://github.com/pmndrs/postprocessing)** — observed Zlib, not an automatic replacement for `LookPipeline`. Any shared post-processing change belongs inside that pipeline and needs measured performance/resource checks.
- **[Troika Three Text](https://github.com/protectwise/troika/blob/master/packages/troika-three-text/)** — useful candidate for world-space SDF labels. Check the current monorepo package, font licenses and `sync()` completion before frame capture; the separate older-root lookup is still blocked in the raw survey.
- **Three.quarks and Rapier** — promising for advanced emitters and deterministic physics, respectively. Limit emitters by quality and synchronize stepping explicitly; neither should start a hidden time loop.

## Materials and motion effects

- **[Fibril Motion](https://github.com/pradeepxkapoor/fibril-motion)** — MIT, zero runtime dependencies, WebGL2/Canvas2D fallback and explicit manual stepping/destroy controls. Its `createFibril()` owns its own canvas: **do not directly register it as a StageModule**. Use it as a motion-design or filament reference, or build a genuine geometry/material bridge if that becomes valuable. This is not an automatic cinematic 3D director.
- **[GSAP](https://github.com/greensock/gsap)** — the observed license is its **Standard “no charge” license**, not claimable as MIT. Preserve rights/review before integrating. Any permitted timeline adapter must expose state at a given absolute frame time rather than creating its own export scheduler.
- **three-geospatial, Eteru, Wawa/Nixie and related VFX** — potentially valuable for atmosphere, projects and shimmers. Inspect backend/version/particle budgets and mount only the needed reusable objects. No automatic upgrade to another Three version or WebGPU-only path.

## Cinematography and style sources

**[cpp-3d-styles](https://github.com/petergpt/cpp-3d-styles)** is particularly useful for the director's workflow: hundreds of style recipes, finished examples, editable C++ and an agent guide. Original material is MIT; the repository explicitly excludes third-party footage/audio. Use selected references for camera/lighting/motion/review ideas. It is **not** a plug-in JavaScript runtime, a qualified promise to run its C++ toolchain here, or permission to reuse excluded footage. The full 1.1 GB offline collection was not downloaded for this analysis.

For cinematic materials, draw on strip-light/rim/glow concepts as part of the existing `studio_product` look and renderer, rather than copying an independent compositor. The new `studio-gear-train` and `studio-frame` demonstrate this as a real normalized-adapter workflow.

## Explicit incompatibility found

**[three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer/)** currently reports a peer dependency of **`>=0.187.0`**. That does not satisfy this harness’s pinned **`0.185.1`**. It must not be enabled under a claim of WebGL2/pinned-runtime compatibility. An offline, path-traced look would require a separate, explicitly reviewed renderer/backend decision and real performance/memory measurement; it is not a free material preset.

Likewise, the curated catalog explicitly flags WebGPU/r187-dependent libraries. Preserve ACES and the shared renderer; do not circumvent `package.json.overrides` by copying nested runtimes into a scene.

## What matters most for quality

A shortlist of appropriate high-quality **assets** and sound content usually matters more than installing another large library:

- Use properly licensed HDRIs/PBR textures for realistic light response, not unbounded particle/bloom use.
- Use actual rigged GLB actors/animation for realistic people and animals instead of substituting test primitives.
- For a technical mechanism, build a small detailed subject and a meaningful, clock-driven proof motion. This is the model of `src/studio/gear-train.mjs`.
- Pay attention to camera framing, shadows, textile/metal roughness, restraint, color hierarchy, typography, and scene-specific sound.
- Never include another Three runtime, private character/audio assets or an unreviewed library simply to chase a reference look.

See [DIRECTOR.md](../DIRECTOR.md), [AGENTS.md](../AGENTS.md), and [VALIDATION.md](../VALIDATION.md) for what has actually been exercised in this project.
