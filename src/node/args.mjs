import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT=fileURLToPath(new URL('../..',import.meta.url));

export function cliOptions(extra = {}) {
  return {
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      quality: { type: 'string' },
      fast: { type: 'boolean', default: false },
      software: { type: 'boolean', default: false },
      ...extra,
    },
    strict: true,
  };
}

export function parseArgsFor(extra) {
  return parseArgs(cliOptions(extra));
}

export const flagSoftware = values => values.software || process.env.STAGE_SOFTWARE === '1';

export async function readAudio(sceneFile, scene) {
  if (!scene.audio) return [];
  const audio = Array.isArray(scene.audio) ? scene.audio : [scene.audio];
  return Promise.all(audio.map(async (value, index) => {
    const item = typeof value === 'string' ? { path: value } : { ...value };
    if (!item.path) throw new Error(`audio[${index}] must have a path.`);
    item.path = path.isAbsolute(item.path) ? item.path : path.resolve(PROJECT_ROOT, item.path);
    await fs.access(item.path);
    if (item.volume !== undefined && (!Number.isFinite(item.volume) || item.volume < 0 || item.volume > 8)) throw new Error(`Invalid volume in audio[${index}].`);
    if (item.startSec !== undefined && (!Number.isFinite(item.startSec) || item.startSec < 0)) throw new Error(`Invalid startSec in audio[${index}].`);
    return item;
  }));
}

export function fullFrames(durationSeconds, fps = 24) {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error('Duration must be a positive finite number.');
  const frames = Math.round(durationSeconds * fps);
  if (!frames || Math.abs(frames / fps - durationSeconds) > 1e-7) throw new Error('Duration must land on a 24 FPS frame boundary.');
  return frames;
}
