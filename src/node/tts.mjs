import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { EdgeTTS } from '@andresaya/edge-tts';
import { findFfmpeg } from '../core/platform.mjs';
import { safeStem } from './session.mjs';
import {
  validateVoiceoverSpec,
  hashSegment,
  fitTempoRatio,
  normalizeWordBoundaries,
  computeDuckEnvelopes,
  buildSrt,
  buildAssFromSpec,
  buildDuckVolumeExpr,
  KOKORO_VOICES,
  parseKokoroSpeed,
} from '../core/tts-timeline.mjs';

const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const kokoroInstanceCache = new Map();

async function getKokoroModel({ modelId = KOKORO_MODEL_ID, dtype = process.env.KOKORO_DTYPE || 'q8', device = process.env.KOKORO_DEVICE || 'cpu' } = {}) {
  const key = `${modelId}|${dtype}|${device}`;
  if (!kokoroInstanceCache.has(key)) {
    const promise = (async () => {
      const { KokoroTTS } = await import('kokoro-js');
      return KokoroTTS.from_pretrained(modelId, { dtype, device });
    })();
    kokoroInstanceCache.set(key, promise);
  }
  return kokoroInstanceCache.get(key);
}

async function synthesizeWithKokoro(segment, outRawPath, modelOverride = null) {
  const modelId = modelOverride || KOKORO_MODEL_ID;
  const tts = await getKokoroModel({ modelId });
  const voice = segment.voice && !segment.voice.includes('Neural') ? segment.voice : 'am_michael';
  const speed = parseKokoroSpeed(segment.rate);
  const audio = await tts.generate(segment.text, { voice, speed });
  await audio.save(outRawPath);
  return { rawExt: '.wav', provider: 'kokoro', voice, wordBoundaries: [] };
}

/** List curated Apache-2.0 Kokoro-82M voices (optionally filtered by locale prefix). */
export function listKokoroVoices(localePrefix = 'en-') {
  return KOKORO_VOICES.filter(v => !localePrefix || v.locale.toLowerCase().startsWith(localePrefix.toLowerCase()));
}

const exec = promisify(execFile);
const PROJECT_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TARGET_SAMPLE_RATE = 48000;

/** Probe exact duration in seconds of any audio file via ffprobe. */
export async function probeAudioDuration(filePath) {
  const { stdout } = await exec(findFfmpeg('ffprobe'), [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    filePath,
  ]);
  const sec = Number(stdout.trim());
  if (!Number.isFinite(sec) || sec <= 0) throw new Error(`Could not measure audio duration for ${filePath}`);
  return sec;
}

/** Trim leading silence and normalize raw TTS clip to 48 kHz mono WAV. */
async function normalizeClipToWav(rawPath, outWavPath, { trimSilence = true, tempo = 1.0 } = {}) {
  const filters = [];
  if (trimSilence) {
    filters.push('silenceremove=start_periods=1:start_duration=0.02:start_threshold=-46dB');
    // Trim excessive trailing dead air while keeping natural decay.
    filters.push('areverse,silenceremove=start_periods=1:start_duration=0.03:start_threshold=-48dB,areverse');
  }
  if (tempo > 1.005) {
    filters.push(`atempo=${tempo.toFixed(4)}`);
  }
  // Gentle broadcast voice EQ + compression so narration cuts cleanly over SFX.
  filters.push('highpass=f=85');
  filters.push('equalizer=f=3200:width_type=o:width=1.4:g=2.2');
  filters.push('acompressor=threshold=-20dB:ratio=2.8:attack=8:release=110:makeup=2.5dB');
  filters.push(`aresample=${TARGET_SAMPLE_RATE}`);

  await exec(findFfmpeg('ffmpeg'), [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', rawPath,
    '-af', filters.join(','),
    '-ac', '1',
    '-ar', String(TARGET_SAMPLE_RATE),
    '-c:a', 'pcm_s16le',
    outWavPath,
  ]);
}

async function synthesizeWithEdge(segment, outRawPath) {
  const tts = new EdgeTTS();
  const options = {
    rate: segment.rate,
    pitch: segment.pitch,
    volume: segment.volume,
    outputFormat: 'audio-24khz-96kbitrate-mono-mp3',
    timeout: 25000,
  };
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const result = await tts.generate(segment.text, segment.voice, options);
      if (!result?.audio?.length) throw new Error('Edge TTS returned empty audio buffer.');
      await fs.writeFile(outRawPath, result.audio);
      return {
        rawExt: '.mp3',
        provider: 'edge',
        wordBoundaries: result.wordBoundaries || [],
      };
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise(r => setTimeout(r, 600 * attempt));
    }
  }
  throw new Error(`Edge TTS failed for segment '${segment.id}': ${lastError?.message || lastError}`);
}

async function synthesizeWithGemini(segment, outRawPath, modelOverride = null) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not set; use provider "edge" (default) or set GEMINI_API_KEY to use Gemini TTS.');
  }
  const model = modelOverride || 'gemini-3.8-flash-lite-tts';
  const body = {
    model,
    input: [
      {
        type: 'text',
        text: segment.text,
        annotations: [
          {
            type: 'speech_metadata',
            style: segment.style || 'Clear, engaging science explainer narrator',
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: segment.language || 'en-US',
          voice: segment.voice || 'Kore',
        },
      ],
    },
    store: false,
  };
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
      'User-Agent': 'stage-harness-tts',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini TTS HTTP ${response.status} for '${segment.id}': ${errText.slice(0, 400)}`);
  }
  const data = await response.json();
  const audioB64 = data?.output_audio?.data;
  if (!audioB64) throw new Error(`Gemini TTS returned no audio data for '${segment.id}'.`);
  await fs.writeFile(outRawPath, Buffer.from(audioB64, 'base64'));
  return { rawExt: '.wav', provider: 'gemini', wordBoundaries: [] };
}

async function synthesizeWithLocal(segment, outRawPath) {
  for (const bin of ['espeak-ng', 'espeak']) {
    try {
      await exec(bin, ['-w', outRawPath, segment.text]);
      return { rawExt: '.wav', provider: 'local', wordBoundaries: [] };
    } catch { /* try next */ }
  }
  throw new Error('No local TTS binary (espeak-ng / espeak) found on PATH.');
}

function resolveProvider(requested) {
  if (requested === 'auto') {
    if (process.env.GEMINI_API_KEY) return 'gemini';
    return 'edge';
  }
  return requested;
}

/** List available Edge neural voices (optionally filtered by locale prefix). */
export async function listEdgeVoices(localePrefix = 'en-') {
  const tts = new EdgeTTS();
  const voices = await tts.getVoices();
  return voices
    .filter(v => !localePrefix || String(v.Locale || '').toLowerCase().startsWith(localePrefix.toLowerCase()))
    .map(v => ({
      shortName: v.ShortName,
      gender: v.Gender,
      locale: v.Locale,
      personalities: v.VoiceTag?.VoicePersonalities || [],
      scenarios: v.VoiceTag?.TailoredScenarios || [],
    }));
}

/**
 * Synthesize (with deterministic content-hash cache), measure, slot-fit,
 * and assemble a complete 48 kHz narration stem + timeline + SRT + ASS files
 * for a `scene.json` containing a `voiceover` direction block.
 */
export async function synthesizeSceneVoiceover(sceneFile, scene, options = {}) {
  if (!scene.voiceover) return null;
  const spec = validateVoiceoverSpec(scene.voiceover, { durationSec: scene.durationSec ?? null });
  const provider = resolveProvider(options.provider || spec.provider);
  const voiceOverride = options.voice || null;
  const rateOverride = options.rate || null;
  const force = Boolean(options.force);
  const stem = safeStem(scene.name || path.basename(sceneFile, '.json'));
  const outputDir = path.resolve(
    PROJECT_ROOT,
    options.outDir || spec.outputDir || path.join('assets', 'audio', 'generated', stem)
  );
  const cacheDir = path.join(outputDir, 'cache');
  await fs.mkdir(cacheDir, { recursive: true });

  const measuredSegments = [];
  for (const rawSeg of spec.segments) {
    const seg = {
      ...rawSeg,
      ...(voiceOverride ? { voice: voiceOverride } : {}),
      ...(rateOverride ? { rate: rateOverride } : {}),
    };
    const key = hashSegment(seg, provider);
    const rawExt = provider === 'edge' ? '.mp3' : '.wav';
    const rawPath = path.join(cacheDir, `${seg.id}-${key}${rawExt}`);
    const metaPath = path.join(cacheDir, `${seg.id}-${key}.meta.json`);
    const baseWavPath = path.join(cacheDir, `${seg.id}-${key}.base.wav`);
    const fitWavPath = path.join(outputDir, `${seg.id}.wav`);

    let cachedHit = false;
    let wordBoundaries = [];
    if (!force) {
      try {
        await fs.access(rawPath);
        const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
        wordBoundaries = meta.wordBoundaries || [];
        cachedHit = true;
      } catch { /* cache miss */ }
    }

    if (!cachedHit) {
      if (provider === 'kokoro') {
        const res = await synthesizeWithKokoro(seg, rawPath, spec.model);
        wordBoundaries = res.wordBoundaries;
      } else if (provider === 'edge') {
        const res = await synthesizeWithEdge(seg, rawPath);
        wordBoundaries = res.wordBoundaries;
      } else if (provider === 'gemini') {
        const res = await synthesizeWithGemini(seg, rawPath, spec.model);
        wordBoundaries = res.wordBoundaries;
      } else {
        const res = await synthesizeWithLocal(seg, rawPath);
        wordBoundaries = res.wordBoundaries;
      }
      await fs.writeFile(metaPath, JSON.stringify({ id: seg.id, provider, voice: seg.voice, key, wordBoundaries }, null, 2));
    }

    // Measure untrimmed vs trimmed natural clip length so we know exact speech duration.
    const rawDurationSec = await probeAudioDuration(rawPath);
    await normalizeClipToWav(rawPath, baseWavPath, { trimSilence: spec.leadTrim, tempo: 1.0 });
    const baseDurationSec = await probeAudioDuration(baseWavPath);
    const trimOffsetSec = Math.max(0, (rawDurationSec - baseDurationSec) * 0.45);

    const tempoRatio = spec.autoFit ? fitTempoRatio(baseDurationSec, seg.maxDurationSec, spec.maxTempo) : 1.0;
    if (tempoRatio > 1.005) {
      await normalizeClipToWav(rawPath, fitWavPath, { trimSilence: spec.leadTrim, tempo: tempoRatio });
    } else {
      await fs.copyFile(baseWavPath, fitWavPath);
    }

    const durationSec = await probeAudioDuration(fitWavPath);
    const endSec = seg.startSec + durationSec;
    const overflowSec = seg.maxDurationSec ? Math.max(0, durationSec - seg.maxDurationSec) : 0;

    measuredSegments.push({
      id: seg.id,
      text: seg.text,
      caption: seg.caption,
      provider,
      voice: seg.voice,
      rate: seg.rate,
      cacheHit: cachedHit,
      path: fitWavPath,
      relativePath: path.relative(PROJECT_ROOT, fitWavPath).replace(/\\/g, '/'),
      startSec: Number(seg.startSec.toFixed(4)),
      endSec: Number(endSec.toFixed(4)),
      durationSec: Number(durationSec.toFixed(4)),
      rawDurationSec: Number(rawDurationSec.toFixed(4)),
      maxDurationSec: seg.maxDurationSec,
      tempoRatio,
      overflowSec: Number(overflowSec.toFixed(4)),
      wordBoundaries: normalizeWordBoundaries(wordBoundaries, tempoRatio, trimOffsetSec).map(w => ({
        text: w.text,
        startSec: Number((seg.startSec + w.startSec).toFixed(4)),
        endSec: Number((seg.startSec + w.endSec).toFixed(4)),
      })),
    });
  }

  // Assemble the full-length 48 kHz mono narration stem aligned to exact frame time.
  const totalDurationSec = Number(scene.durationSec || Math.max(...measuredSegments.map(s => s.endSec)) + 0.5);
  const voiceMasterPath = path.join(outputDir, 'voiceover.wav');
  const ffmpegArgs = ['-hide_banner', '-loglevel', 'error', '-y'];
  for (const s of measuredSegments) ffmpegArgs.push('-i', s.path);
  const mixParts = measuredSegments.map((s, i) => `[${i}:a]adelay=${Math.round(s.startSec * 1000)}:all=1[v${i}]`);
  const mixInputs = measuredSegments.map((_, i) => `[v${i}]`).join('');
  // Pad cleanly to full scene duration so standalone stem matches the MP4 length 1:1.
  mixParts.push(
    `${mixInputs}amix=inputs=${measuredSegments.length}:duration=longest:normalize=0,apad=whole_dur=${totalDurationSec},atrim=0:${totalDurationSec},alimiter=limit=0.95,aresample=${TARGET_SAMPLE_RATE}[vout]`
  );
  ffmpegArgs.push(
    '-filter_complex', mixParts.join(';'),
    '-map', '[vout]',
    '-ac', '2',
    '-ar', String(TARGET_SAMPLE_RATE),
    '-c:a', 'pcm_s16le',
    voiceMasterPath
  );
  await exec(findFfmpeg('ffmpeg'), ffmpegArgs);

  const duckSpans = computeDuckEnvelopes(measuredSegments);
  const srtPath = path.join(outputDir, `${stem}.srt`);
  const assPath = options.captionsOut ? path.resolve(options.captionsOut) : path.join(outputDir, `${stem}.ass`);
  const timelinePath = path.join(outputDir, 'voiceover-timeline.json');
  const aspect = scene.aspect === '16:9' ? { width: 1280, height: 720 } : { width: 720, height: 1280 };

  await fs.writeFile(srtPath, buildSrt(measuredSegments));
  await fs.writeFile(assPath, buildAssFromSpec(scene, measuredSegments, aspect));

  const timeline = {
    scene: scene.name || stem,
    provider,
    voice: voiceOverride || spec.voice,
    durationSec: totalDurationSec,
    sampleRate: TARGET_SAMPLE_RATE,
    duckSfx: spec.duckSfx,
    duckLevel: spec.duckLevel,
    targetLufs: spec.targetLufs,
    voiceMasterPath,
    relativeVoiceMasterPath: path.relative(PROJECT_ROOT, voiceMasterPath).replace(/\\/g, '/'),
    srtPath,
    assPath,
    duckSpans,
    segments: measuredSegments,
  };
  await fs.writeFile(timelinePath, JSON.stringify(timeline, null, 2));
  return timeline;
}

/**
 * Re-mux an already-rendered video MP4 with the synthesized narration stem +
 * automatically ducked SFX tracks + optional ASS burned captions, without
 * re-rendering any 3D frames.
 */
export async function muxVoiceoverOntoVideo({ videoIn, outClean, outCaptioned = null, sfxTracks = [], timeline }) {
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', path.resolve(videoIn), '-i', timeline.voiceMasterPath];
  for (const sfx of sfxTracks) {
    if (sfx.loop) args.push('-stream_loop', '-1');
    args.push('-i', path.resolve(sfx.path));
  }

  const filterParts = [];
  const mixLabels = [];

  // Voice track stays upfront at clean presence.
  filterParts.push('[1:a]volume=1.08[voice]');
  mixLabels.push('[voice]');

  // SFX beds duck smoothly whenever narration is speaking.
  for (let i = 0; i < sfxTracks.length; i++) {
    const sfx = sfxTracks[i];
    const baseVol = sfx.volume ?? 0.85;
    const delayMs = Math.round((sfx.startSec || 0) * 1000);
    const volFilter = timeline.duckSfx
      ? `volume='${buildDuckVolumeExpr(timeline.duckSpans, { baseVolume: baseVol, duckLevel: timeline.duckLevel })}':eval=frame`
      : `volume=${baseVol}`;
    filterParts.push(`[${i + 2}:a]adelay=${delayMs}:all=1,${volFilter}[sfx${i}]`);
    mixLabels.push(`[sfx${i}]`);
  }

  filterParts.push(
    `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=longest:normalize=0,` +
    `atrim=0:${timeline.durationSec},` +
    `loudnorm=I=${timeline.targetLufs}:TP=-1.0:LRA=9,` +
    `aresample=${TARGET_SAMPLE_RATE}[aout]`
  );

  await fs.mkdir(path.dirname(path.resolve(outClean)), { recursive: true });
  args.push(
    '-filter_complex', filterParts.join(';'),
    '-map', '0:v:0',
    '-map', '[aout]',
    '-c:v', 'copy',
    '-c:a', 'aac',
    '-b:a', '192k',
    '-ar', String(TARGET_SAMPLE_RATE),
    '-shortest',
    '-movflags', '+faststart',
    path.resolve(outClean)
  );
  await exec(findFfmpeg('ffmpeg'), args);

  if (outCaptioned) {
    // Use relative path for FFmpeg libass subtitle filter to avoid colon escaping issues.
    const assArg = path.relative(process.cwd(), timeline.assPath).replace(/\\/g, '/');
    await exec(findFfmpeg('ffmpeg'), [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', path.resolve(outClean),
      '-vf', `subtitles=${assArg}`,
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'copy',
      '-movflags', '+faststart',
      path.resolve(outCaptioned),
    ]);
  }
  return { outClean: path.resolve(outClean), outCaptioned: outCaptioned ? path.resolve(outCaptioned) : null };
}
