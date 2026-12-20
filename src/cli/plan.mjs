import fs from 'node:fs/promises';
import path from 'node:path';
import { scenePath, ROOT } from '../node/session.mjs';
import { parseArgsFor } from '../node/args.mjs';
import { validateSceneSpec, lockShotsToVoiceover, snapToFrame } from '../core/scene-schema.mjs';
import { synthesizeSceneVoiceover } from '../node/tts.mjs';

const { values, positionals } = parseArgsFor({
  lock: { type: 'boolean', default: false },
  voice: { type: 'string' },
  provider: { type: 'string' },
  'skip-tts': { type: 'boolean', default: false },
});

if (!positionals[0]) {
  throw new Error('Usage: npm run plan -- <scene.json> [--lock --out scene.locked.json] [--voice name] [--skip-tts]');
}

const file = scenePath(positionals[0]);
const scene = JSON.parse(await fs.readFile(file, 'utf8'));
const registry = JSON.parse(await fs.readFile(path.join(ROOT, 'registry.json'), 'utf8'));
const validation = validateSceneSpec(scene, { registry });

let voiceover = null;
let locked = null;
let finalScene = scene;

if (!values['skip-tts'] && scene.voiceover && validation.ok) {
  voiceover = await synthesizeSceneVoiceover(file, scene, {
    voice: values.voice,
    provider: values.provider,
  });
  if (values.lock) {
    locked = lockShotsToVoiceover(scene, voiceover.segments);
    finalScene = locked.scene;
    const outPath = values.out ? path.resolve(values.out) : file.replace(/\.json$/i, '.locked.json');
    await fs.writeFile(outPath, JSON.stringify(finalScene, null, 2) + '\n');
    locked.outPath = path.relative(process.cwd(), outPath).replace(/\\/g, '/');
  }
}

// Recommend one exact mid-shot frame per shot for fast preview QA.
const previewTimes = (finalScene.shots || []).map(shot => {
  const mid = (Number(shot.fromSec ?? 0) + Number(shot.toSec ?? finalScene.durationSec ?? 0)) * 0.5;
  return Number(snapToFrame(mid, 24).toFixed(4));
});

const report = {
  ok: validation.ok,
  scene: path.relative(process.cwd(), file).replace(/\\/g, '/'),
  summary: validation.summary,
  errors: validation.errors,
  warnings: validation.warnings,
  recommendedPreviewTimes: previewTimes,
  voiceover: voiceover ? {
    provider: voiceover.provider,
    voice: voiceover.voice,
    segments: voiceover.segments.map(s => ({
      id: s.id,
      startSec: s.startSec,
      endSec: s.endSec,
      durationSec: s.durationSec,
      overflowSec: s.overflowSec,
      tempoRatio: s.tempoRatio,
    })),
  } : null,
  locked: locked ? {
    outPath: locked.outPath,
    durationSec: locked.durationSec,
    frames: locked.frames,
    shots: locked.shots,
  } : null,
};

console.log(JSON.stringify(report, null, 2));
if (!validation.ok) process.exitCode = 1;
