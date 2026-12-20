# Hidden Systems Lab — Video Monetization Plan Harness

A separate, **Long-Form-First** production harness built beside `stage-harness` targeting two high-CPM, non-health US/UK niches where real cameras cannot go:

1. **Industrial Automation & Hidden Tech Systems** (*$14–$30 CPM*, very low competition) — subsea fiber cables, quantum cryostats, lights-out dark warehouses.
2. **Civil Engineering & Structural Physics** (*$10–$22 CPM*, low competition) — earthquake-damped skyscrapers, slurry sea tunnels, suspension bridge anchorages.

*Health/medical topics are explicitly excluded by policy.*

## One Workflow → Both Formats (No Double Work)
- **Primary Output (`16:9`, 8–12 min):** Mid-roll-eligible long-form documentary explainer with 5 acts, 3+ bespoke 3D cutaway moments, sponsor integration slot, 3+ verifiable sources, and `-14 LUFS` audio.
- **Secondary Output (`9:16`, 35–45s):** Companion Short automatically sliced from the strongest visual act of the exact same episode (`npm run bundle` + `npm run extract-short`) strictly to pull subscribers back into the long-form master.

## Quick Commands (run from `video-monetization-plan/`)
```bash
npm run slate                        # View all 6 flagship episodes & craft status
npm run policy                       # Enforce YouTube policy, 3+ sources, 3+ bespoke moments, anti-template check
npm run bundle -- ep01-subsea-cables # Generate 16:9 chapter sheet + 9:16 Companion Short extraction spec
npm run teleprompter -- ep01-subsea-cables
npm run voice -- ep01-subsea-cables --file /path/to/your-voice.wav  # Human voice (or --tts for draft timing)
npm run extract-short -- --master path/to/16x9.mp4 --start 60 --duration 42 --out out/ep01-short.mp4
npm run vfx -- "eteru laser mist"    # Discover stage-harness + Eteru-ThreeJS-VFX WebGL 2 modules
npm run scorecard -- --log ep01-subsea-cables --views 8400 --ctr 6.2 --avd 47 --subs 115 --usuk 54
```
