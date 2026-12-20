import fs from 'node:fs/promises';
import path from 'node:path';
import { scenePath } from '../node/session.mjs';
import { parseArgsFor, readAudio } from '../node/args.mjs';
import { synthesizeSceneVoiceover, muxVoiceoverOntoVideo, listEdgeVoices, listKokoroVoices } from '../node/tts.mjs';

const { values, positionals } = parseArgsFor({
  provider: { type: 'string' },
  voice: { type: 'string' },
  rate: { type: 'string' },
  force: { type: 'boolean', default: false },
  mux: { type: 'string' },
  'out-captioned': { type: 'string' },
  'captions-out': { type: 'string' },
  'list-voices': { type: 'boolean', default: false },
  locale: { type: 'string', default: 'en-' },
});

if (values['list-voices']) {
  const voices = String(values.provider || '').toLowerCase() === 'kokoro'
    ? listKokoroVoices(values.locale)
    : await listEdgeVoices(values.locale);
  console.log(JSON.stringify(voices, null, 2));
  process.exit(0);
}

if (!positionals[0]) {
  throw new Error(
    'Usage: npm run tts -- <scene.json> [--provider kokoro|edge|gemini|local] [--voice am_michael] [--force] [--mux clean.mp4 --out out-clean.mp4 --out-captioned out.mp4]'
  );
}

const file = scenePath(positionals[0]);
const spec = JSON.parse(await fs.readFile(file, 'utf8'));
if (!spec.voiceover) {
  throw new Error(`Scene '${path.basename(file)}' does not contain a 'voiceover' direction block.`);
}

const timeline = await synthesizeSceneVoiceover(file, spec, {
  provider: values.provider,
  voice: values.voice,
  rate: values.rate,
  force: values.force,
  captionsOut: values['captions-out'],
});

const summary = {
  scene: timeline.scene,
  provider: timeline.provider,
  voice: timeline.voice,
  voiceMaster: timeline.relativeVoiceMasterPath,
  srt: path.relative(process.cwd(), timeline.srtPath).replace(/\\/g, '/'),
  ass: path.relative(process.cwd(), timeline.assPath).replace(/\\/g, '/'),
  duckSpans: timeline.duckSpans,
  segments: timeline.segments.map(s => ({
    id: s.id,
    startSec: s.startSec,
    endSec: s.endSec,
    durationSec: s.durationSec,
    maxDurationSec: s.maxDurationSec,
    tempoRatio: s.tempoRatio,
    overflowSec: s.overflowSec,
    words: s.wordBoundaries.length,
    cacheHit: s.cacheHit,
  })),
};

if (values.mux) {
  if (!values.out) throw new Error('--mux requires --out <clean-output.mp4>.');
  const sfxTracks = await readAudio(file, spec);
  const muxed = await muxVoiceoverOntoVideo({
    videoIn: values.mux,
    outClean: values.out,
    outCaptioned: values['out-captioned'] || null,
    sfxTracks,
    timeline,
  });
  summary.muxed = muxed;
}

console.log(JSON.stringify(summary, null, 2));
