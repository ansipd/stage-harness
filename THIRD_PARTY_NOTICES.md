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

## Field Notes / Director Kit 02 source material (ISC)

The user-supplied `D:\Three Js\video\Director-Kit-02.zip` includes an ISC license. Its timed narration and timed gear script are preserved in `episodes/gear-studio-proof/`, together with `DIRECTOR-KIT-LICENSE.txt`. The kit's independent renderer and bundled Three runtime are not mounted here.

```text
ISC License
Copyright (c) 2026 Field Notes contributors

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

## Local Kokoro narration

The installed `kokoro-js@1.2.1` identifies its license as Apache-2.0; see its packaged LICENSE. Local weights/voices and any separately versioned service providers retain their own terms. No complete redistribution-license audit was performed for those bundled resources in this review; this note is not blanket clearance to republish them. The generator and captions in this session were executed locally, without sending the script to an online narration provider. No API key was used for the local speech proof. Do not imitate identifiable voices without permission or confuse a decoding check with a listening/artistic-quality assessment.

## Public research references: Fibril Motion and cpp-3d-styles

The public MIT documentation for <https://github.com/pradeepxkapoor/fibril-motion> and <https://github.com/petergpt/cpp-3d-styles> was reviewed; those implementations are not bundled here. Fibril owns its canvas and is not directly a compatible existing-scene adapter. The cpp project has a distinct C++ toolchain and excludes third-party footage/audio, which is not licensed by this reference. Integration roles and limits are documented in `docs/ECOSYSTEM.md`.

## Poly Haven studio environment (CC0)

`assets/environments/studio_small_09_1k.hdr` is **Studio Small 09** by **Sergej Majboroda**, provided by [Poly Haven](https://polyhaven.com/a/studio_small_09) under [CC0](https://polyhaven.com/license). The retrieved license page permits commercial use, modification, and redistribution without attribution, although credit is appreciated. That is distinct from the separate live-API terms. The asset's 1,615,248 downloaded bytes match the provider's MD5 `d5d7eb9d26d341d6aa4d11c1a54fd97c`. Provenance and [public API terms](https://github.com/Poly-Haven/Public-API) are retained in `assets/environments/`. This environment is a local reflection/lighting asset, not an additional Three runtime, a full ray-traced lighting solution, or an automatic proof of photographic realism.
