/**
 * Renders an exact frame-aligned segment [startSec, startSec + durationSec)
 * of a stage-harness scene using StageSession + FfmpegFramePipe so long
 * software-rendered videos can be produced safely in deterministic chunks.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { StageSession, scenePath } from '../src/node/session.mjs';
import { parseArgsFor, flagSoftware, fullFrames } from '../src/node/args.mjs';
import { FfmpegFramePipe } from '../src/node/ffmpeg-frame-pipe.mjs';

const { values, positionals } = parseArgsFor({
  startSec: { type: 'string', default: '0' },
  duration: { type: 'string', default: '6' },
});
if (!positionals[0] || !values.out) {
  throw new Error('Usage: node tools/render-chunk.mjs <scene.json> --startSec 0 --duration 6 --out out/chunks/s0.mp4 [--quality low --software]');
}

const file = scenePath(positionals[0]);
const output = path.resolve(values.out);
const startSec = Number(values.startSec);
const durationSec = Number(values.duration);
const fps = 24;
const startFrame = Math.round(startSec * fps);
const frameCount = fullFrames(durationSec, fps);
const spec = JSON.parse(await fs.readFile(file, 'utf8'));

const session = await StageSession.open({ software: flagSoftware(values) });
let pipe = null;
const started = performance.now();
try {
  const info = await session.loadScene(file, { quality: values.quality || spec.quality || 'low', fast: values.fast });
  const width = info.quality.width;
  const height = info.quality.height;
  await fs.mkdir(path.dirname(output), { recursive: true });
  pipe = new FfmpegFramePipe({ output, width, height, frameCount, fps, audio: [], budgetQuality: info.quality.simplifiedShaders });

  await session.seek(startFrame / fps);
  for (let i = 0; i < frameCount; i++) {
    const t0 = performance.now();
    if (i > 0) await session.step();
    const jpeg = await session.snapshot('jpeg');
    await pipe.write(jpeg);
    const ms = performance.now() - t0;
    if ((i + 1) % 24 === 0 || i === frameCount - 1) {
      const wall = (performance.now() - started) / 1000;
      console.log(`CHUNK [${startSec}s+${durationSec}s] FRAME ${i + 1}/${frameCount} | ${ms.toFixed(1)}ms | ${(i + 1) / wall}fps`);
    }
  }
  const encoded = await pipe.close();
  console.log(JSON.stringify({ status: 'ok', output: encoded.path, frames: encoded.frames, bytes: encoded.bytes, wallSec: Number(((performance.now() - started) / 1000).toFixed(2)) }));
} finally {
  if (pipe && pipe.process.exitCode === null) await pipe.abort();
  await session.dispose();
}
