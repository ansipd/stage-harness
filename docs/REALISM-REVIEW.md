# Real-time video system review

## Bottom line

The project can produce deterministic 3D explanatory videos with synchronized narration, procedural music, effects, and captions. It is **not yet a universal one-sentence-to-photorealism generator**, and a short topic alone does not justify claims of scientific accuracy or high realism.

The strongest demonstrated result is a **guarded, subject-specific explanatory scene**. Broader topics need an agent to research and author appropriate models/assets, factual scope, choreography and audio. Reusing an unrelated registered model would give a video that renders, but it would not be a valid production for that topic.

## Actual native proof

`artifacts/pot-surface-stains-final-lesson/pot-surface-stains-final-lesson.captioned.mp4`

| Item | Measured/observed result |
|---|---|
| Frame geometry | 673 individually rendered frames, not interpolated still images |
| Video | 1920×1080, 24 FPS, H.264/yuv420p |
| Runtime | 28.041666 seconds, including the closing hold |
| Audio | Kokoro `am_michael`, original procedural score and local effects; stereo 48 kHz AAC |
| Audio decode/video decode | Captions and clean master both passed complete decode checks |
| Integrated loudness | −13.8 LUFS (target −14 LUFS) |
| True peak | −1.0 dBFS |
| Peak sampled harness RSS | 2,437,140,480 bytes / 2,324.238 MiB |
| Total render time | 70.9568 seconds |
| Mean frame time | 94.8732 ms |
| p95 frame time | 171.5245 ms |
| Backend | Intel Arc 140T / ANGLE D3D11 hardware WebGL2 |
| Shadow map | 2048 for the balanced preset |
| Browser errors | None |

These are measured on the local workstation, not platform-independent guarantees. A separate full `director lesson` run was also completed in `pot-surface-stains-verified-handoff`, including its saved `production-report.json`; rendering times vary by workload. The captioned output of that complete run also passes full decode validation. The render clock remains 24 FPS even though export throughput averages below real time. Peak RSS includes Node, browser workers and FFmpeg, not the entire system. The listed balanced preset is not the cpu_safe profile.

Two `Invalid value NaN for volume` warnings occurred in FFmpeg's audio log and are preserved. The integrated audio is demonstrably not silent; measured levels and stereo audio streams are consistent with a valid mix. That does not prove an artistic listening assessment by itself.

## What was actually improved

### Visuals and mechanics

- Replaced the water surface fan with **4,512 radial triangles** supporting real interior wave geometry, with separately controlled cutaway topology. These are moving geometry, not an animated image.
- Added opt-in physical water transmission and a version-compatible physical-aluminum upgrade. MeshPhysicalMaterial's incompatible source-copy assumptions were replaced with explicit source properties and cleanup.
- Added a **true underside soot mask** distinct from inner patina. The original look put darkening on inner walls, not the outer bottom asked about.
- Added opt-in burner lighting with scale-aware intensity and **shadow mapping**. This addresses the earlier blue/gold light leak through the pot. The flame cue can shut off explicitly for safety narration.
- Corrected geometry scale used for the pots/stove from oversized illustrative units to approximately stockpot proportions. That is a dimensional art-direction choice, not geometric measurement of the viewer's cookware.
- Downward-facing root normalization and fixed-clock world units are retained. Scale sanity does not, by itself, certify correct engineering, fluid behavior or photographic realism.
- Added an actual downloaded local **CC0 studio HDRI**, with provider-author, size and MD5 records, not a procedural sky alone. Reflections are different from full global illumination.
- Added target-following lens focus so camera moves do not leave the subject on an inappropriate focal plane. It is a cinematic lens approximation, not a physically verified sensor/bokeh model.
- Added controls to suppress decorative sulfur-particle glow. Literal molecules are not meant to be shown at those object-scale dimensions; production mode needs an honest diagram-or-photographic distinction.

### Content and audio production

- Added a supported **curated lesson** with a single director command. It is not a claim that any arbitrary title automatically creates the right high-quality model or factually correct explanation.
- Added local Kokoro narration, actual generated stereo music and local boiling effects to the single-scene preparation pipeline. Previously the single-scene path lacked a corresponding score-preparation stage even though the movie assembler could generate music.
- Added frame-aligned music sections, gain interpolation, valid mood/BPM limits, and duplicate-track prevention on re-preparation.
- Added local offline-voice constraints, retained license/provenance information, and `--skip-tts` metadata persistence for supplied speech files.
- Split soot deposits from other discoloration: no universal claim that every blackened pot is sulfur-related, instantly restored by vinegar, or harmless to repair with one cleaner. Follow cookware instructions and do not mix products. This is not a replacement for manufacturer-specific service guidance or a specific chemical diagnosis.
- Added **explicit narration overflow and overlap rejection** and cue-driven burner/soot/cutaway sequencing. First long versions produced genuine over-capacity lines and an automatically extended movie; simply keeping those outputs would have hidden pacing problems. The delivered lesson measures and spaces actual generated clips rather than truncating them silently.
- Restored a damaged renderer-report declaration and retained the full encoded-video/audio-stream validation. Nested execution now allows useful diagnostics while limiting error-detail size.

### Proven production safeguards

- Three.js remains **one pinned `0.185.1`** inside the shared harness.
- Scene roots require normalization into metres, Y-up and grounded bases; managed resources still need explicit cleanup.
- Fixed frame-step/export logic drives geometry, lighting uniforms and lesson cues. In-process render loops cannot override it.
- The curated topic selector refuses unrelated topics rather than silently choosing a gear, forest or saucepan by accident.
- All **38 tests pass**, including water topology, ratio motion helpers, source routing, real stereo WAV production, timed music transitions, no-speech metadata persistence, and dependency/license checks. These tests do not establish image quality or audio artistry.

## What still prevents a claim of “pure realism”

1. **Subject quality is the dominant limit.** The pot, eggs, flame and kitchen surfaces are visibly procedural. They do not become photographed objects merely by enabling a roughness map, bloom or an HDRI. High-quality assets need better silhouettes, contact detail, correctly scaled pores/brushing, believable food interaction, realistic shaping, and appropriate sharing of light and shadow.
2. **Realistic people and environments are not solved.** The available rigged cube is a test fixture, not a believable human. Emotion, cloth/hair, eye appearance, material displacement, varied acting, realistic hand contact, and convincing conversational interaction remain real asset and animation problems.
3. **The look is not full physical light transport.** This uses real-time raster lighting, approximate environment reflections, selective physically based materials and cinematic effects. There is no claim of full GI or an offline raytracer. `three-gpu-pathtracer`'s observed r187+ peer requirement is not compatible with the current pinned runtime without a separate approved technical migration.
4. **The mechanism is illustrative, not a science simulator.** Flame colour, water waves, egg bobbing, embryo/skinning, soot deposition and cleanup are artistic deterministic approximations—not measured combustion, CFD, chemistry reaction rates or verified appliance diagnosis. Nothing should be presented as high fidelity just because it moves smoothly.
5. **One topic has a controlled production recipe; the rest are not proven.** For new topics, there is still a real research, modeling, licensing, framing and validation job. `director init` is not an unrestricted language-model/scenario generator and does not know an appropriate subject without a source or assets. A topic script can use local neural speech, but the intended mechanism and image must still be designed correctly.
6. **Sound delivery needs human review.** Local Kokoro generates real speech and the mixer produces meaningful audio, but passing duration/codec/loudness checks do not prove pronunciation, acting quality, emotional fit, recording naturalness, music taste, or polished mastering. Current original score is synthetic music, not a studio recording or automatically appropriate replacement for a composer. Kokoro supplied no per-word boundaries for these clips, so word-precise highlighting is not established. Caption sentence boundaries still come from the measured audio segments.
7. **Scientific rights/approvals need real references.** The lighting asset is CC0 and has explicit local provenance; character models, third-party footage, photographs, text references, voices and background recordings each need independent rights/permission checks. No uncatalogued asset can be treated as automatically cleared for redistribution. This review does not replace a specialist safety or chemistry review when the topic requires one.
8. **General-purpose generation still lacks asset curation and subject/camera assessment.** A default high-quality actor and scene library will require approved GLBs/rigged motion clips, real materials, lens-specific spacing and composition, and meaningful interaction—not more default primitives or another unrelated plugin.

## Recommended next work, in priority order

1. Acquire or author subject-specific licensed assets that are genuinely suitable for photo-level quality, then normalize and verify them with the same adapter and tooling. Include realistic contact details, not just base silhouettes. The next benchmark should compare the same topic at each asset quality level, audibly review the actual mix and recall the known limits.
2. Convert the curated workflow into a **brief-to-production approval pipeline for additional topics**: explicit sources, intended misconception, factual confidence, proof shot, licensed model/camera/motion choices, native-frame review, and a release report distinguishing proof from production approval.
3. Add semantic scene QA beyond bounds and frame diffs: missing subject, accidental intersections, visible integrity of particles, caption readability, clip transitions, actual burned-in image inspection and sound-level/attention checks. There is still no honest automatic approval signal for visual realism.
4. Profile optional richly-shaded and software branches independently: actual refractions, shadows and post passes cost memory/time. The balanced scene is much heavier than the earlier minimal demo. Software tier should retain simplified shaders/shadows and measured native evidence rather than be presented as identical to hardware.
5. Add listening and pronunciation/alignment review as an explicit production step. Consider a licensed local ASR/caption alignment path for when word-precise subtitles matter; do not substitute approximate word timings and present them as measured speech alignment.
6. Evaluate permissively licensed asset tooling such as Manifold or suitable water libraries only against a concrete missing feature, license, clock, normalization and four-gate proof. Do not adopt Cinematic/Jolteon/Fibril as another renderer—or Sculta without addressing its GPL licensing boundary—just to claim a more realistic renderer.

## What is reproducible now

- `npm run plan -- scenes/<scene>.json --lock --out scenes/<scene>.json` for measured narration + original local music.
- `npm run render -- scenes/<scene>.json --out <out.mp4> --burn-captions` for the full native 24 fps media pipeline.
- `npm run director -- lesson --topic "why bottom of pot turns black while boiling eggs"` for the guarded curated lesson, with explicit version output behavior and validation. Generic prompts still need a suitable source/model recipe or new adapter before production.

This is a useful production foundation, not a finished replacement for high-quality 3D artists, cinematographers, factual reviewers, voice actors, or sound editors. Work performed locally has not been automatically committed, pushed, or approved for deployment.
