# Third-party notices

## stage-harness

The harness's original code is MIT-licensed; see `LICENSE`.

## three.js

**three@0.185.1**, MIT license, copyright © 2010-2026 three.js authors.

Installed by npm. Its dependency files retain the upstream license at `node_modules/three/LICENSE`, including relevant notices in `examples/jsm/libs/` and decoder libraries. The vendor source is not copied into a second runtime by this harness.

## Playwright

**playwright-core@1.61.1**, Apache License 2.0.

Installed by npm. See `node_modules/playwright-core/LICENSE` and `node_modules/playwright-core/NOTICE` (where present). The project's local tools drive an already installed browser; another bundled browser distribution is not included in the delivery ZIP.

## FFmpeg / FFprobe

Portable binaries are external tools, not included in the delivery ZIP. Used here from BtbN FFmpeg Builds: <https://github.com/BtbN/FFmpeg-Builds>. Their respective FFmpeg, external-library, GPL/lgpl and codec notices apply to their distribution. The harness does not wrap them as Three.js modules or carry their binaries in the source bundle.

## Original test fixture

`assets/fixtures/rigged-cube.glb` is original generated geometry and skeletal animation created for this project, declared **CC0-1.0**. It is a small test rig, not an upstream character model, not a user-provided `character.glb`, and not a downloaded asset. CC0-1.0: <https://creativecommons.org/publicdomain/zero/1.0/>

`assets/fixtures/test-tone.wav` is original deterministic synthesized audio created by `tools/generate-fixtures.mjs`, provided as part of these project materials under the project license.

No unreviewed GitHub model library or external actor asset is bundled. New adapters must pass the license and compatibility review described in `README.md`.
