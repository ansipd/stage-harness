import fs from 'node:fs/promises';
import path from 'node:path';
import { scenePath, ROOT } from '../node/session.mjs';
import { parseArgsFor } from '../node/args.mjs';
import { validateSceneSpec, lockShotsToVoiceover, snapToFrame } from '../core/scene-schema.mjs';
import { synthesizeSceneVoiceover } from '../node/tts.mjs';
import { synthesizeMusicBed } from '../node/music.mjs';
import { validateMusicPlan } from '../core/audio-plan.mjs';

const { values, positionals } = parseArgsFor({
  lock: { type: 'boolean', default: false },
  voice: { type: 'string' },
  provider: { type: 'string' },
  'skip-tts': { type: 'boolean', default: false },
  offline: { type: 'boolean', default: false },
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
let musicPlan = null;

const offlineVoice = values.offline || scene.production?.offlineVoiceServices;
if (offlineVoice && !values['skip-tts'] && scene.voiceover) {
  const provider = values.provider || scene.voiceover.provider || 'kokoro';
  if (provider.toLowerCase() !== 'kokoro') throw new Error(`Offline narration requires local Kokoro, not '${provider}'. Use local-supplied narration or --skip-tts.`);
}
if (scene.music && validation.ok) {
  const validatedMusic = validateMusicPlan(scene.music, scene.durationSec, scene.fps || 24); // VALIDATE FPOS
  if (validatedMusic) {
    const stem = await synthesizeMusicBed(scene.name || path.basename(file,'.json'), {...validatedMusic,durationSec:scene.durationSec});
    scene.audio = [...(scene.audio || []).filter(track => (typeof track === 'string' ? track : track.id) !== 'music-score'), {
      id:'music-score',role:'music',path:stem.relativePath,volume:validatedMusic.mixVolume,startSec:0,
    }];
    musicPlan = {provider:'local-original-synthesis',...stem,mixVolume:validatedMusic.mixVolume};
  }
}

if (!values['skip-tts'] && scene.voiceover && validation.ok) {
  voiceover = await synthesizeSceneVoiceover(file, scene, {
    voice: values.voice,
    provider: values.provider,
  });
  if (values.lock) {
    for (const segment of voiceover.segments) {
      if ((segment.overflowSec ?? 0) > 0.0001) throw new Error(`${segment.id}: narration exceeds its slot by ${segment.overflowSec.toFixed(3)}s. Shorten or reschedule it; do not silently truncate speech.`);
    }
    for (let i=1;i<voiceover.segments.length;i++) {
      if (voiceover.segments[i].startSec < voiceover.segments[i-1].endSec - 1e-6) throw new Error(`Narration '${voiceover.segments[i].id}' overlaps the preceding line.`);
    }
    locked = lockShotsToVoiceover(scene, voiceover.segments);
    finalScene = locked.scene;
    const outPath = values.out ? path.resolve(values.out) : file.replace(/\.json$/i, '.locked.json');
    await fs.writeFile(outPath, JSON.stringify(finalScene, null, 2) + '\n');
    locked.outPath = path.relative(process.cwd(), outPath).replace(/\\/g, '/');
  }
}

if (values.lock && !voiceover) {
  // Skipping synthesis must not discard newly prepared music/mix metadata.
  locked = {
    scene,
    durationSec: scene.durationSec,
    frames: Math.round(scene.durationSec * (scene.fps || 24)),
    shots: (scene.shots || []).map(shot => ({fromSec:shot.fromSec,toSec:shot.toSec})),
  };
  finalScene = scene;
  const outPath = values.out ? path.resolve(values.out) : file.replace(/\.json$/i, '.locked.json');
  await fs.writeFile(outPath, JSON.stringify(finalScene, null, 2) + '\n');
  locked.outPath = path.relative(process.cwd(), outPath).replace(/\\/g, '/');
}

// Recommend one exact mid-shot frame per shot for fast preview QA.
const previewTimes = (finalScene.shots || []).map(shot => {
  const mid = (Number(shot.fromSec ?? 0) + Number(shot.toSec ?? finalScene.durationSec ?? 0)) * 0.5;
  return Number(snapToFrame(mid, 24).toFixed(4));
});

  const report = {
  music: musicPlan,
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
