# Explainer: why a pot bottom turns black while boiling eggs

An original, narrated Three.js scene generated through the harness, with a procedural brushed-metal pot, a gas stove, water, eggs, animated bubbles, flame variation, soot deposition and readable captions.

## What the short explains

- **A common cause is soot**, produced by incomplete combustion from an oxygen-poor gas flame—not the eggs themselves.
- Low oxygen can contribute to a more luminous yellow flame and carbon particles that deposit on the hot metal.
- A clean burner, suitable air/fuel adjustment, mostly blue flame and ventilation reduce inappropriate soot. Do not dismantle gas fittings for a quick fix; get a service technician for persistent smoky flames.
- Rainbow or straw-colored heat discoloration is **not the same thing as soot**; it can be a thin oxide/temper film on steel.
- Other sources of dark deposit can include burnt food, boil-over or cookware wear. This illustration does not diagnose an unseen pot or a particular stove.

Let the pot cool completely before removing residue. A mild baking-soda paste, dish soap and a soft cloth are gentle options. Follow the cookware manufacturer's care instructions and avoid harsh scouring, particularly on non-stick coatings. Persistent yellow smoke, or a gas smell, should stop use and be checked rather than ignored.

The narration explicitly labels soot particles and glow as exaggerated for clarity. This is an **illustrated educational simulation, not a laboratory measurement or live recording**.

## Generated pieces

- `scenes/why-pot-bottom-black.json` — editable shot timings, six camera scenes, seed and audio mix.
- `src/adapters/kitchen-soot.mjs` — procedural room, stove, pot, eggs, water, brushwork, bubble motion, flame and soot: two real animated effects synchronized with the fixed clock.
- `src/adapters/story-captions.mjs` — camera-facing, normalized CanvasTexture heading/body blocks.
- `tools/generate-soot-narration.ps1` — offline English SAPI narration using Microsoft Zira and measured clip durations.
- `tools/make-soot-audio.mjs` — original synthesized quiet boiling ambience, with no downloaded sample recording or music.
- `assets/soot-narration/` — six speech clips, an original ambience WAV, `cues.json` and `transcript.txt`.

`why-pot-bottom-black.json` currently lasts about 47.6 seconds at 24 FPS, with six timed sections: introduction, oxygen starvation, soot formation, blue flame, cleaning, and oxide distinctions. Captions are in-scene geometry with a proper base at y=0, so normalization does not displace them above the camera frustum.

## Regenerate

From the harness root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/generate-soot-narration.ps1
node tools/make-soot-audio.mjs
npm run preview -- scenes/why-pot-bottom-black.json --times 0.5,7.5,17,26
npm run render -- scenes/why-pot-bottom-black.json --out artifacts/why-pot-bottom-black.mp4
```

Balanced mode produces native **1080×1920** frames. Add `--quality cpu_safe` for native **720×1280** or `--software` to force the tested SwiftShader fallback. Offline narration requires an English SAPI voice; the model and synthesized visuals do not require any online asset downloads.

To change the explanation or timing, edit the clips and shot angles in `tools/generate-soot-narration.ps1`. It recalculates each shot from the measured duration of its speech and keeps those timestamps on the 24 FPS frame boundary. Edit `params.seed`, the flame range, and the procedural brush/soot textures to change appearance, not just captions.

## Adapter validation

`kitchen-soot` and `story-captions` are included under their own MIT registry entries, with schemas and explicit resource ownership. `npm run verify` finds all current adapters and checks initialization, bounds, visible deterministic frame motion and restoration of GPU geometry/texture counts after disposal.

The property that makes surface reflection convincing here is a **shared, lightweight PMREM environment** from `LookPipeline`; it is not a hidden texture download or a per-adapter lighting rig.
