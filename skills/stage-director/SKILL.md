---
name: cinematic-director
description: Produce and verify deterministic, high-quality 3D explainer videos with stage-harness. Use when asked to turn a topic, story, mechanism, lesson or licensed asset into a cinematic video, shot sequence or reusable Three.js model.
---

# Cinematic Director with stage-harness

Read `AGENTS.md` and `DIRECTOR.md` at the project root before editing anything. They define the single-renderer, pinned-Three, deterministic-clock, normalized-model, license and verification contracts. Follow them rather than dropping an external scene/bundle into the renderer.

## Starting a new episode

Use `npm run director -- init <slug> --topic "<topic>" --source <UTF-8 story or supported timed JSON> --adapter <existing-or-new-adapter>` to create a non-overwriting episode scaffold with source and optional supplied audio preserved. New adapter scaffolds are explicitly drafts: author the correct subject geometry, not a caption-swapped primitive.

For an existing complete scene, check it with `npm run director -- check <scene.json>`.

## Choosing quality over short cuts

Use a revised content brief with a claim, misconception, proof mechanism and known exaggerations. Give each important beat an observable model change, a camera purpose and a readable end frame. Reuse actual subject-specific mechanisms (`studio-gear-train` for gear ratios), licensed GLB actors, or a properly reviewed custom adapter.

Select a look that fits the content—not a generic dark background on everything. Use `studio_product` for product/diagram work, optional `studio-frame` for branding, and orthographic macro cameras when a technical silhouette matters. Consider reviewed cinematography libraries such as MIT-licensed `cpp-3d-styles` as references, not JavaScript dependencies.

Use local Kokoro when verified, or cleared existing narration. Online audio models are optional. Retain measured speech alignment, user-approved text, sound levels and SRT/ASS where needed.

## Never stop at "it rendered"

1. `npm run director -- verify <adapter-id> --software` for a new adapter (fix all four gates).
2. `npm run director -- prepare <scene.json>` for audio/shot locking, or validate the pre-recorded configuration.
3. Preview and inspect native frames from representative times and aspect ratios.
4. Fix framing, materials, intersections, exposure and semantic/proof issues before the long render.
5. Render every frame natively at 24 FPS via the existing exporter; verify MP4 dimensions, frame count, codec, audio and full decode.
6. Give the user the video, editable source/scene, source/licenses, preview evidence and honest limitations. Do not claim guarantees automatically supported by this procedural toolkit.

No second Three runtime, renderer-owned sky/compositor, wall-clock export, or unnormalized mount. If a library owns a canvas/WebGL context (for example Fibril), assess a true geometry/material bridge or use it as an isolated reference only—it is not automatically a compatible StageModule.
