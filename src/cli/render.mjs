import fs from 'node:fs/promises';
import path from 'node:path';
import { StageSession, scenePath, safeStem } from '../node/session.mjs';
import { parseArgsFor, flagSoftware, fullFrames, readAudio } from '../node/args.mjs';
import { FfmpegFramePipe } from '../node/ffmpeg-frame-pipe.mjs';
import { synthesizeSceneVoiceover, muxVoiceoverOntoVideo } from '../node/tts.mjs';
import { synthesizeSceneSfx } from '../node/sfx.mjs';
import { validateSceneSpec } from '../core/scene-schema.mjs';
import { buildDuckVolumeExpr } from '../core/tts-timeline.mjs';
import { resolveQuality } from '../core/quality.mjs';
import { MemoryMonitor } from '../core/memory-monitor.mjs';
import { findFfmpeg } from '../core/platform.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const rounded = x => Number(x.toFixed(4));

async function probeVideo(filePath) {
  const { stdout } = await exec(findFfmpeg('ffprobe'), ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', filePath], { maxBuffer: 2 * 1024 ** 2 });
  return JSON.parse(stdout);
}

async function isValidChunk(chunkPath, { width, height, fps, frames }) {
  try {
    const media = await probeVideo(chunkPath);
    const v = media.streams?.find(s => s.codec_type === 'video');
    return Boolean(v && v.codec_name === 'h264' && v.width === width && v.height === height && v.r_frame_rate === `${fps}/1` && Number(v.nb_frames) === frames);
  } catch {
    return false;
  }
}

async function burnCaptionsOnto(inputMp4, assPath, outputMp4) {
  const assArg = path.relative(process.cwd(), assPath).replace(/\\/g, '/');
  await exec(findFfmpeg('ffmpeg'), [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', inputMp4, '-vf', `subtitles=${assArg}`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
    '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', outputMp4,
  ]);
}

async function renderChunked(file, spec, output, values, { audio, voiceover, duration, fps, requestedQuality }) {
  const chunkSec = Number(values['chunk-sec']);
  if (!Number.isFinite(chunkSec) || chunkSec <= 0) throw new Error('--chunk-sec must be a positive number.');
  const totalFrames = fullFrames(duration, fps);
  const framesPerChunk = Math.max(fps, Math.round(chunkSec * fps));
  const stem = safeStem(spec.name || path.basename(file, '.json'));
  const chunkDir = path.join(path.dirname(output), `.chunks-${stem}`);
  await fs.mkdir(chunkDir, { recursive: true });

  const resolvedQ = resolveQuality({ quality: requestedQuality, fast: values.fast, software: flagSoftware(values) });
  const expectedWidth = spec.aspect === '16:9' ? resolvedQ.height : resolvedQ.width;
  const expectedHeight = spec.aspect === '16:9' ? resolvedQ.width : resolvedQ.height;

  const chunks = [];
  for (let startFrame = 0, idx = 0; startFrame < totalFrames; startFrame += framesPerChunk, idx++) {
    const frames = Math.min(framesPerChunk, totalFrames - startFrame);
    const chunkPath = path.join(chunkDir, `chunk-${String(idx).padStart(3, '0')}.mp4`);
    chunks.push({ idx, startFrame, startSec: startFrame / fps, frames, path: chunkPath });
  }

  let width = expectedWidth, height = expectedHeight, device = null, quality = resolvedQ;
  let maxRss = 0;
  const started = performance.now();
  const renderedStats = [];

  for (const chunk of chunks) {
    if (values.resume && await isValidChunk(chunk.path, { width, height, fps, frames: chunk.frames })) {
      console.log(`CHUNK ${chunk.idx + 1}/${chunks.length} [${chunk.startSec.toFixed(2)}s, ${chunk.frames}f] SKIPPED (resume)`);
      continue;
    }
    const session = await StageSession.open({ software: flagSoftware(values) });
    let pipe = null;
    let memory = null;
    try {
      const info = await session.loadScene(file, { quality: requestedQuality, fast: values.fast });
      width = info.quality.width; height = info.quality.height;
      device = info.device; quality = info.quality;
      if (values.resume && await isValidChunk(chunk.path, { width, height, fps, frames: chunk.frames })) {
        console.log(`CHUNK ${chunk.idx + 1}/${chunks.length} [${chunk.startSec.toFixed(2)}s, ${chunk.frames}f] SKIPPED (resume)`);
        continue;
      }
      await session.seek(chunk.startSec);
      pipe = new FfmpegFramePipe({ output: chunk.path, width, height, frameCount: chunk.frames, fps, audio: [], budgetQuality: info.quality.simplifiedShaders });
      memory = new MemoryMonitor(session.cdp, pipe.process.pid);
      memory.start(250);
      const t0 = performance.now();
      for (let f = 0; f < chunk.frames; f++) {
        if (f) await session.step();
        const jpeg = await session.snapshot('jpeg');
        await pipe.write(jpeg);
      }
      await pipe.close();
      const metrics = await memory.stop();
      maxRss = Math.max(maxRss, metrics.maxSampledRssBytes || 0);
      if (session.page.errors.length) throw new Error(`Browser errors in chunk ${chunk.idx}: ${JSON.stringify(session.page.errors)}`);
      renderedStats.push({ idx: chunk.idx, frames: chunk.frames, wallSec: rounded((performance.now() - t0) / 1000) });
      console.log(`CHUNK ${chunk.idx + 1}/${chunks.length} [${chunk.startSec.toFixed(2)}s, ${chunk.frames}f] DONE (${renderedStats.at(-1).wallSec}s)`);
    } finally {
      if (memory?.timer) await memory.stop();
      if (pipe && pipe.process.exitCode === null) await pipe.abort();
      await session.dispose();
    }
  }

  // Losslessly concatenate all video-only chunks.
  const listPath = path.join(chunkDir, 'concat.txt');
  await fs.writeFile(listPath, chunks.map(c => `file '${path.basename(c.path)}'`).join('\n') + '\n');
  const videoOnly = path.join(chunkDir, 'video-only.mp4');
  await exec(findFfmpeg('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c:v', 'copy', videoOnly]);

  // Final mux with voiceover + ducked SFX + loudness normalization.
  await fs.mkdir(path.dirname(output), { recursive: true });
  const captionedOut = values['burn-captions'] && voiceover?.assPath ? output.replace(/\.mp4$/i, '.captioned.mp4') : null;
  if (voiceover) {
    await muxVoiceoverOntoVideo({ videoIn: videoOnly, outClean: output, outCaptioned: captionedOut, sfxTracks: audio, timeline: voiceover });
  } else if (audio.length) {
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', videoOnly];
    for (const item of audio) { if (item.loop) args.push('-stream_loop', '-1'); args.push('-i', item.path); }
    const mix = audio.map((item, i) => `[${i + 1}:a]adelay=${Math.round((item.startSec || 0) * 1000)}:all=1,volume=${item.volume ?? 1}[a${i}]`);
    mix.push(`${audio.map((_, i) => `[a${i}]`).join('')}amix=inputs=${audio.length}:duration=longest:normalize=0,alimiter=limit=.94,aresample=48000[aout]`);
    args.push('-filter_complex', mix.join(';'), '-map', '0:v:0', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-shortest', '-movflags', '+faststart', output);
    await exec(findFfmpeg('ffmpeg'), args);
  } else {
    await fs.copyFile(videoOnly, output);
  }

  const media = await probeVideo(output);
  const video = media.streams.find(s => s.codec_type === 'video');
  if (!video || video.codec_name !== 'h264' || Number(video.nb_frames) !== totalFrames) {
    throw new Error(`Concatenated media validation failed: ${JSON.stringify(video)}`);
  }

  if (!values['keep-chunks']) await fs.rm(chunkDir, { recursive: true, force: true });
  const report = {
    status: 'passed',
    mode: 'chunked',
    chunks: chunks.length,
    renderedChunks: renderedStats,
    output: { path: output, bytes: (await fs.stat(output)).size, frames: totalFrames },
    captionedOutput: captionedOut,
    video: { width: video.width, height: video.height, fps, declaredDurationSec: duration, encodedDurationSec: Number(video.duration), codec: video.codec_name, pixelFormat: video.pix_fmt },
    backend: device,
    quality,
    performance: { wallSeconds: rounded((performance.now() - started) / 1000) },
    memory: { maxSampledRssBytes: maxRss },
    audioTracks: audio.length,
    voiceover: voiceover ? { provider: voiceover.provider, voice: voiceover.voice, segments: voiceover.segments.length, assPath: voiceover.assPath, srtPath: voiceover.srtPath } : null,
  };
  await fs.writeFile(output + '.stats.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  return report;
}

async function renderWithBackend(file, output, values, forcedFailure = null) {
  const spec = JSON.parse(await fs.readFile(file, 'utf8'));
  const validation = validateSceneSpec(spec);
  if (!validation.ok) throw new Error(`Scene validation failed:\n- ${validation.errors.join('\n- ')}`);

  const fps = 24;
  const duration = values.duration ? Number(values.duration) : spec.durationSec ?? 3;
  const frameCount = fullFrames(duration, fps);
  const audio = await readAudio(file, spec);
  // Synthesize declarative procedural SFX cues if present.
  const procSfx = !values['skip-sfx'] && spec.sfx?.length ? await synthesizeSceneSfx(file, spec) : null;
  if (procSfx) audio.push(procSfx);

  const voiceover = !values['skip-tts'] && spec.voiceover
    ? await synthesizeSceneVoiceover(file, spec, { voice: values.voice, provider: values['tts-provider'] })
    : null;
  const requestedQuality = values.quality || spec.quality || 'balanced';

  if (values['chunk-sec']) {
    return renderChunked(file, spec, output, values, { audio, voiceover, duration, fps, requestedQuality });
  }

  const session = await StageSession.open({ software: flagSoftware(values) });
  let pipe = null;
  let memory;
  const timeRecords = [];
  const started = performance.now();
  try {
    const info = await session.loadScene(file, { quality: requestedQuality, fast: values.fast });
    await session.seek(0);
    const width = info.quality.width, height = info.quality.height;
    const outputDirectory = path.dirname(output);
    await fs.mkdir(outputDirectory, { recursive: true });
    pipe = new FfmpegFramePipe({ output, width, height, frameCount, fps, audio, voiceover, budgetQuality: info.quality.simplifiedShaders });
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
    const media = await probeVideo(encoded.path);
    const video = media.streams.find(stream => stream.codec_type === 'video');
    if (video.codec_name !== 'h264' || video.width !== width || video.height !== height || video.r_frame_rate !== `${fps}/1` || Number(video.nb_frames) !== frameCount) {
      throw new Error(`Encoded media validation failed: ${JSON.stringify(video)}`);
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
      audioTracks: audio.length,
      voiceover: voiceover ? {
        provider: voiceover.provider,
        voice: voiceover.voice,
        segments: voiceover.segments.length,
        assPath: voiceover.assPath,
        srtPath: voiceover.srtPath,
      } : null,
      browserErrors: session.page.errors,
      inheritedBackendFailure: forcedFailure,
    };
    if (report.browserErrors.length) throw new Error(`Browser errors: ${JSON.stringify(report.browserErrors)}`);
    // Full encoded verification covers both streams, not only dimensions and format metadata.
    await exec(findFfmpeg('ffmpeg'), ['-hide_banner','-nostdin','-v','error','-xerror','-i', encoded.path, '-f', 'null', '-']);
    report.fullEncodedDecode = 'passed';
    if (['cpu_safe','low'].includes(requestedQuality) && report.memory.maxSampledRssBytes >= 2147483648) throw new Error('cpu_safe/low uses more than 2GB RAM.');
    if (values['burn-captions'] && voiceover?.assPath) {
      const captionedOut = output.replace(/\.mp4$/i, '.captioned.mp4');
      await burnCaptionsOnto(encoded.path, voiceover.assPath, captionedOut);
      report.captionedOutput = captionedOut;
    }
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

const { values, positionals } = parseArgsFor({
  duration: { type: 'string' },
  'chunk-sec': { type: 'string' },
  resume: { type: 'boolean', default: false },
  'keep-chunks': { type: 'boolean', default: false },
  'skip-tts': { type: 'boolean', default: false },
  'skip-sfx': { type: 'boolean', default: false },
  'burn-captions': { type: 'boolean', default: false },
  voice: { type: 'string' },
  'tts-provider': { type: 'string' },
});
if (!positionals[0] || (!values.out && !positionals[1])) {
  throw new Error('Usage: npm run render <scene.json> -- --out out/movie.mp4 [--quality cpu_safe] [--chunk-sec 4 --resume] [--burn-captions]');
}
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
