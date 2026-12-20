# AI Video Director Guide (`stage-harness`)

Use this exact workflow to turn **any** video prompt into a deterministic, realistic, audio-synced 24 FPS MP4 using `stage-harness`.

## 1. End-to-End Autonomous Loop

1. **Write `scenes/<slug>.json`** with `modules`, `shots`, `look`, `sfx`, `voiceover`, and `captions`.
2. **Validate & Auto-Lock Timing (Audio-First):**
   ```bash
   npm run plan -- scenes/<slug>.json --lock --out scenes/<slug>.json
   ```
   - Validates the entire scene against `registry.json`.
   - Synthesizes & caches neural voiceover (`edge` zero-config default, or `gemini` with `GEMINI_API_KEY`).
   - Re-packs `shots[].fromSec/toSec`, `durationSec`, and caption tags to exact **24 FPS** boundaries around measured spoken durations.
   - Prints `recommendedPreviewTimes` (one exact mid-shot frame per shot).
3. **Verify Custom Adapters (only if writing a new module):**
   ```bash
   npm run verify -- <adapter-id> --software
   ```
4. **Render Preview Frames & Run Automated QA Critic:**
   ```bash
   npm run preview -- scenes/<slug>.json -- --times <t1,t2,t3,t4> --out out/previews/<slug> --software
   npm run qa -- out/previews/<slug> --ass assets/audio/generated/<slug>/<slug>.ass --out-json out/previews/<slug>/qa.json
   ```
   - Fix any `UNDEREXPOSED`, `OVEREXPOSED`, `LOW_CONTRAST_OR_FLAT`, `HIGHLIGHT_CLIP`, `STATIC_CUT`, or caption safe-zone issues before rendering the full video.
5. **Render Full Video (Chunked & Resumable on CPU):**
   ```bash
   npm run render -- scenes/<slug>.json -- --out out/<slug>.mp4 --quality low --chunk-sec 4 --resume --burn-captions --software
   ```
   - Automatically synthesizes `sfx` + cached `voiceover`, ducks SFX smoothly under speech, normalizes loudness to `-14 LUFS`, concatenates chunks losslessly, and outputs both clean (`out/<slug>.mp4`) and captioned (`out/<slug>.captioned.mp4`) MP4s.
6. **Fast Audio-Only Re-Mux (No 3D Re-Render):**
   ```bash
   npm run tts -- scenes/<slug>.json -- --mux out/<video-only>.mp4 --out out/<clean>.mp4 --out-captioned out/<captioned>.mp4
   ```

*(On Linux headless containers without system Chrome, prefix CLI commands with `STAGE_CHROME=/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell`.)*

## 2. Scene Spec Capabilities

- **Look Presets (`look`):** `realistic_day`, `realistic_storm`, `anime_cinematic`, `realistic_kitchen`, `studio_product`, `golden_hour`.
- **Look Overrides (`lookOptions`):** `{ exposure, envIntensity, fogDensity, keyColor, rimColor, vignette, warmth, contrast, envUrl }`.
- **Camera Director (`shots[]`):**
  - **Auto-framing:** set `frameId: "<moduleId>"`, `fillRatio: 0.62`, `azimuthDeg`, `elevationDeg` to compute exact 9:16 or 16:9 distance automatically from `stageBounds`.
  - **Easings:** `linear`, `smoothstep`, `easeIn`, `easeInOut`, `easeOut`, `easeOutCubic`, `expoOut`, `backOut`.
  - **Beat micro-zooms:** `beats: [{ "atSec": 2.4, "zoom": 1.08, "durationSec": 0.34 }]`.
  - **Cut transitions:** `transition: { "type": "dip_black" | "dip_white" | "flash", "durationSec": 0.25 }`.
- **Voiceover Direction (`voiceover`):**
  - `provider`: `"edge"` (default, zero-config + exact word boundaries), `"gemini"` (`GEMINI_API_KEY`), `"local"` (`espeak-ng`/`espeak`), or `"auto"`.
  - Automatic SHA-256 content-hash caching, silence trim, clamped `atempo` slot-fitting, EQ/compression, SFX ducking (`duckSfx`, `duckLevel`), and `-14 LUFS` loudness.
  - Discover voices with `npm run tts -- --list-voices --locale en-`.
- **Captions (`captions`):**
  - `mode: "sentence"` (clean phrase cues) or `mode: "word-highlight"` (active-word karaoke Shorts/Reels highlight powered by Edge TTS word boundaries).
- **Procedural SFX (`sfx[]`):**
  - Reusable 48 kHz stereo cues: `ambience-boil`, `ambience-wind`, `ambience-rain`, `ambience-room`, `whoosh`, `pop`, `splash`, `fizz`, `shimmer`, `chime`, `impact`, `click`.
- **Shared PBR Materials (`src/core/materials.mjs`):**
  - Call `createMaterialKit(seed, { quality })` inside adapters for paired color/bump/roughness textures (`brushedMetal`, `darkSlateTile`, `warmWood`, `concrete`, `waterSurface`) with tracked `dispose()`.
- **Cinematic Depth of Field (`lookOptions.dof`):**
  - Optional hardware `BokehPass`: `{ "focus": 4.0, "aperture": 0.00018, "maxblur": 0.006 }` (automatically bypassed on `cpu_safe` software renders).
- **Registered Master Adapters (`registry.json`):**
  - `terrain` — Procedural heightfield, puddles, instanced grass.
  - `weather` — Instanced rain, mist, deterministic lightning.
  - `glb-actor` — Rigged GLB actors (e.g. exported from **Humanoit**, Blender, or Mixamo) with `clipSchedule` crossfades, word-boundary morph-target `lipSyncWords`, `expressions`, blinking, breathing, and terrain-grounded waypoints.
  - `forest-oak` — Realistic procedural English Oak, recursive tapered branching, fissured bark PBR maps, lobed alpha-tested leaf clusters, forest grove scattering, garden grass, wildflowers, and deterministic wind sway.
  - `vfx-pack` — Reusable god-ray light shafts, dust motes, fireflies, embers, smoke plumes, and pulse shockwaves.
  - `heart-attack` — Anatomical beating human heart, translucent ribcage silhouette, coronary artery plaque/clot occlusion, flowing red blood cells, and ischemic tissue transition.
  - `boiling-pot` — Aluminum pot, gas stove, eggs cutaway, PBR oxidation shader, boiling bubbles, sulfur particles, steam, and lemon reveal.
- **Music & Multi-Scene Movies (`npm run movie`):**
  - Synthesize mood-matched 48 kHz stereo music beds (`wonder`, `documentary`, `tension`, `emotional`, `upbeat`) and stitch multiple rendered acts with `xfade` / `acrossfade` transitions and `-14 LUFS` mastering:
    ```bash
    npm run movie -- movie.json --out out/feature.mp4 --music emotional
    ```

## 3. Finding & Integrating External Libraries / Assets (Maximum Realism)

Whenever a topic needs something not already in `registry.json` (e.g., photorealistic human characters, medical organ GLBs, oceans/sky, 3D text labels, physics, particle VFX, or CC0 HDRIs/textures), run `npm run discover`:

```bash
# 1) Check built-in adapters first + curated catalog + live npm/GitHub/Poly Haven search
npm run discover -- "realistic ocean water" --live

# 2) Inspect any npm package for Three.js 0.185.1 WebGL2 compatibility & license before installing
npm run discover -- --inspect-npm troika-three-text

# 3) Download verified CC0 HDRIs, PBR textures, or 3D models from Poly Haven
npm run discover -- --fetch-polyhaven spruce_sunrise --type hdris --res 1k

# 4) Scaffold a compliant zero-rAF StageModule adapter & register it in registry.json
npm run discover -- --scaffold ocean-water --npm three --tags water,ocean --register
npm run verify -- ocean-water --software
```

Curated compatibility metadata lives in `catalog/libraries.json` (automatically flags incompatible WebGPU/r187+ libraries such as `three-cinematic-dof` and `swash-beach` and routes agents to working WebGL2 alternatives like `lookOptions.dof` or `Water.js`).

All saved X/Twitter visual and technical benchmarks live in `catalog/references.json` and are automatically matched in `npm run discover -- "<topic>"` or listed in full with:
```bash
npm run discover -- --references
```


