import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseArgsFor } from '../node/args.mjs';
import { findFfmpeg } from '../core/platform.mjs';
import { synthesizeMusicBed } from '../node/music.mjs';

const exec = promisify(execFile);

async function probeDuration(filePath) {
  const { stdout } = await exec(findFfmpeg('ffprobe'), [
    '-v', 'error', '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1', filePath,
  ]);
  const d = Number(stdout.trim());
  if (!Number.isFinite(d) || d <= 0) throw new Error(`Invalid duration for clip ${filePath}`);
  return d;
}

const { values, positionals } = parseArgsFor({
  transition: { type: 'string', default: 'fade' },
  'transition-sec': { type: 'string', default: '0.45' },
  music: { type: 'string' },
});

if (!positionals[0] || !values.out) {
  throw new Error('Usage: npm run movie -- <movie.json> --out out/feature.mp4 [--transition fade] [--transition-sec 0.45]');
}

const manifestPath = path.resolve(positionals[0]);
const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
const clips = manifest.clips;
if (!Array.isArray(clips) || clips.length < 1) {
  throw new Error('movie.json must include a non-empty `clips` array of rendered MP4 paths.');
}

const resolvedClips = [];
for (const item of clips) {
  const clipPath = path.resolve(path.dirname(manifestPath), typeof item === 'string' ? item : item.path);
  const durationSec = await probeDuration(clipPath);
  resolvedClips.push({ path: clipPath, durationSec, transition: item.transition || manifest.transition || values.transition });
}

const xf = Math.max(0.1, Number(manifest.transitionSec ?? values['transition-sec']));
const output = path.resolve(values.out);
await fs.mkdir(path.dirname(output), { recursive: true });

// Compute total output duration accounting for crossfades.
let totalSec = resolvedClips.reduce((acc, c) => acc + c.durationSec, 0) - xf * Math.max(0, resolvedClips.length - 1);
totalSec = Math.max(0.5, Number(totalSec.toFixed(3)));

const musicMood = values.music || manifest.music?.mood || null;
const musicStem = musicMood
  ? await synthesizeMusicBed(manifest.name || 'movie', {
      mood: musicMood,
      durationSec: totalSec,
      volume: manifest.music?.volume ?? 0.22,
      bpm: manifest.music?.bpm ?? null,
    })
  : null;

const args = ['-hide_banner', '-loglevel', 'error', '-y'];
for (const clip of resolvedClips) args.push('-i', clip.path);
if (musicStem) args.push('-i', musicStem.path);

if (resolvedClips.length === 1) {
  if (musicStem) {
    args.push(
      '-filter_complex', `[0:a][1:a]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.0:LRA=9,aresample=48000[aout]`,
      '-map', '0:v:0', '-map', '[aout]',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', output
    );
  } else {
    args.push('-c', 'copy', '-movflags', '+faststart', output);
  }
} else {
  const filters = [];
  let vLabel = '[0:v]';
  let aLabel = '[0:a]';
  let offset = resolvedClips[0].durationSec - xf;

  for (let i = 1; i < resolvedClips.length; i++) {
    const nextV = `v${i}`;
    const nextA = `a${i}`;
    const tr = resolvedClips[i].transition || 'fade';
    filters.push(`${vLabel}[${i}:v]xfade=transition=${tr}:duration=${xf}:offset=${Math.max(0, offset).toFixed(3)}[${nextV}]`);
    filters.push(`${aLabel}[${i}:a]acrossfade=d=${xf}:c1=tri:c2=tri[${nextA}]`);
    vLabel = `[${nextV}]`;
    aLabel = `[${nextA}]`;
    offset += resolvedClips[i].durationSec - xf;
  }

  let finalA = aLabel;
  if (musicStem) {
    const mIdx = resolvedClips.length;
    filters.push(`${aLabel}[${mIdx}:a]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.0:LRA=9,aresample=48000[amaster]`);
    finalA = '[amaster]';
  }
  args.push(
    '-filter_complex', filters.join(';'),
    '-map', vLabel, '-map', finalA,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', output
  );
}

await exec(findFfmpeg('ffmpeg'), args);
console.log(JSON.stringify({
  status: 'passed',
  output,
  clips: resolvedClips.length,
  durationSec: totalSec,
  music: musicStem ? musicStem.relativePath : null,
}, null, 2));
