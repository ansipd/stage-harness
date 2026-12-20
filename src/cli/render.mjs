import fs from 'node:fs/promises';
import path from 'node:path';
import { StageSession, scenePath, safeStem } from '../node/session.mjs';
import { parseArgsFor, flagSoftware, fullFrames, readAudio } from '../node/args.mjs';
import { FfmpegFramePipe } from '../node/ffmpeg-frame-pipe.mjs';
import { MemoryMonitor } from '../core/memory-monitor.mjs';
import { findFfmpeg } from '../core/platform.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const rounded = x => Number(x.toFixed(4));

async function renderWithBackend(file, output, values, forcedFailure = null) {
  const spec = JSON.parse(await fs.readFile(file, 'utf8'));
  const fps = 24;
  const duration = values.duration ? Number(values.duration) : spec.durationSec ?? 3;
  const frameCount = fullFrames(duration, fps);
  const audio = await readAudio(file, spec);
  const requestedQuality = values.quality || spec.quality || 'balanced';
  const session = await StageSession.open({ software: flagSoftware(values) });
  let pipe = null;
  let memory;
  const timeRecords = [];
  const started = performance.now();
  try {
    const info = await session.loadScene(file, { quality: requestedQuality, fast: values.fast });
    if (values.quality && info.quality.id !== values.quality && !session.software && !values.fast) {
      // Any requested software profile's dimensions are still validated below.
    }
    await session.seek(0);
    const width = info.quality.width, height = info.quality.height;
    const outputDirectory = path.dirname(output);
    await fs.mkdir(outputDirectory, { recursive: true });
    pipe = new FfmpegFramePipe({ output, width, height, frameCount, fps, audio, budgetQuality: info.quality.simplifiedShaders });
    memory = new MemoryMonitor(session.cdp, pipe.process.pid);
    memory.start(200);
    for (let frame = 0; frame < frameCount; frame++) {
      const before = performance.now();
      if (frame) await session.step();
      const jpeg = await session.snapshot('jpeg');
      await pipe.write(jpeg);
      const cost = performance.now() - before;
      timeRecords.push(cost);
      if (!Number.isFinite(cost) || jpeg.length === 0) throw new Error(`Invalid capture at frame ${frame}.`);
      if ((frame + 1) % 24 === 0 || frame === frameCount - 1) {
        console.log(`FRAME ${frame + 1}/${frameCount} | ${cost.toFixed(1)}ms | ${(frame + 1) / (performance.now() - started) * 1000}fps export`);
      }
    }
    const encoded = await pipe.close();
    const metrics = await memory.stop();
    if (['cpu_safe','low'].includes(requestedQuality) && metrics.maxSampledRssBytes >= 2147483648) throw new Error(`cpu_safe/low memory budget exceeded: ${metrics.maxSampledRssBytes / 1024 ** 2} MiB`);
    const { stdout } = await exec(findFfmpeg('ffprobe'), ['-v','error','-show_streams','-show_format','-of','json',encoded.path], { maxBuffer: 2 * 1024 ** 2 });
    const media = JSON.parse(stdout);
    const video = media.streams.find(stream => stream.codec_type === 'video');
    if (video.codec_name !== 'h264' || video.width !== width || video.height !== height || video.r_frame_rate !== `${fps}/1` || Number(video.nb_frames) !== frameCount) {
      throw new Error(`Encoded media validation failed: ${stdout}`);
    }
    const sortedTimes = timeRecords.toSorted((a,b) => a-b);
    const report = {
      status: 'passed', output: encoded,
      video: { width, height, fps, declaredDurationSec: duration, encodedDurationSec: Number(video.duration), codec: video.codec_name, pixelFormat: video.pix_fmt },
      backend: info.device, quality: info.quality,
      performance: {
        wallSeconds: rounded((performance.now() - started) / 1000),
        meanFrameMs: rounded(timeRecords.reduce((a,b) => a+b,0) / timeRecords.length),
        p95FrameMs: rounded(sortedTimes[Math.floor(sortedTimes.length * .95)]),
        exportFps: rounded(frameCount / ((performance.now() - started) / 1000)),
      },
      memory: metrics,
      audioTracks: audio.length, browserErrors: session.page.errors,
      inheritedBackendFailure: forcedFailure,
    };
    if (report.browserErrors.length) throw new Error(`Browser errors: ${JSON.stringify(report.browserErrors)}`);
    if (['cpu_safe','low'].includes(requestedQuality) && report.memory.maxSampledRssBytes >= 2147483648) throw new Error('cpu_safe/low uses more than 2GB RAM.');
    await fs.writeFile(output + '.stats.json', JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    return report;
  } finally {
    if (memory && !memory.timer) { /* stop was already called */ }
    if (memory && memory.timer) await memory.stop();
    if (pipe && pipe.process.exitCode === null) await pipe.abort();
    await session.dispose();
  }
}

const { values, positionals } = parseArgsFor({ duration: { type: 'string' } });
if (!positionals[0] || (!values.out && !positionals[1])) throw new Error('Usage: npm run render <scene.json> -- --out artifacts/movie.mp4 [--quality cpu_safe]');
const file = scenePath(positionals[0]);
const output = path.resolve(values.out || positionals[1]);
try {
  await renderWithBackend(file, output, values);
} catch (error) {
  const unavailable = /webgl context|Error creating WebGL|webglcontextlost|THREE.WebGLRenderer/i.test(error.message);
  if (!flagSoftware(values) && unavailable) {
    console.warn('Hardware WebGL became unavailable; restarting the entire capture in SwiftShader to keep deterministic output.');
    await renderWithBackend(file, output, { ...values, software: true }, error.message);
  } else throw error;
}
