import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateVoiceoverSpec,
  hashSegment,
  fitTempoRatio,
  normalizeWordBoundaries,
  computeDuckEnvelopes,
  buildSrt,
  buildAssFromSpec,
  buildDuckVolumeExpr,
  formatSrtTime,
  formatAssTime,
} from '../src/core/tts-timeline.mjs';

test('validateVoiceoverSpec sorts segments, infers slot ceilings, and rejects duplicates', () => {
  const spec = validateVoiceoverSpec({
    provider: 'edge',
    voice: 'en-US-AndrewNeural',
    segments: [
      { id: 'b', startSec: 4.0, text: 'Second line.' },
      { id: 'a', startSec: 0.5, text: 'First line.' },
    ],
  }, { durationSec: 10 });

  assert.equal(spec.segments[0].id, 'a');
  assert.equal(spec.segments[1].id, 'b');
  assert.ok(spec.segments[0].maxDurationSec > 3.2 && spec.segments[0].maxDurationSec < 3.5);
  assert.ok(spec.segments[1].maxDurationSec > 5.7 && spec.segments[1].maxDurationSec < 6.0);

  assert.throws(() => validateVoiceoverSpec({
    segments: [
      { id: 'dup', startSec: 0, text: 'One' },
      { id: 'dup', startSec: 2, text: 'Two' },
    ],
  }), /Duplicate/);
});

test('hashSegment is deterministic and sensitive to voice/rate/text changes', () => {
  const base = { id: 's1', voice: 'en-US-AndrewNeural', rate: '+4%', pitch: '+0Hz', volume: '+0%', text: 'Hello.' };
  assert.equal(hashSegment(base, 'edge'), hashSegment({ ...base }, 'edge'));
  assert.notEqual(hashSegment(base, 'edge'), hashSegment({ ...base, rate: '+10%' }, 'edge'));
  assert.notEqual(hashSegment(base, 'edge'), hashSegment({ ...base, text: 'Hello!' }, 'edge'));
});

test('fitTempoRatio clamps acceleration naturally and never slows down short lines', () => {
  assert.equal(fitTempoRatio(2.0, 3.0, 1.18), 1.0);
  assert.equal(fitTempoRatio(3.3, 3.0, 1.18), 1.1);
  assert.equal(fitTempoRatio(5.0, 3.0, 1.18), 1.18);
});

test('normalizeWordBoundaries converts 100ns Edge ticks with tempo scaling and trim offset', () => {
  const words = normalizeWordBoundaries([
    { offset: 500_000, duration: 2_000_000, text: 'Hello' },
    { offset: 3_000_000, duration: 5_000_000, text: 'world' },
  ], 1.0, 0.02);
  assert.equal(words.length, 2);
  assert.equal(words[0].text, 'Hello');
  assert.equal(words[0].startSec, 0.03);
  assert.equal(words[0].endSec, 0.23);
  assert.equal(words[1].startSec, 0.28);
});

test('computeDuckEnvelopes merges close lines and buildDuckVolumeExpr stays valid FFmpeg syntax', () => {
  const spans = computeDuckEnvelopes([
    { startSec: 0.3, endSec: 2.0 },
    { startSec: 2.2, endSec: 4.1 },
    { startSec: 6.5, endSec: 8.0 },
  ]);
  assert.equal(spans.length, 2);
  assert.ok(spans[0].startSec < 0.3 && spans[0].endSec > 4.1);
  const expr = buildDuckVolumeExpr(spans, { baseVolume: 0.9, duckLevel: 0.3 });
  assert.match(expr, /^0\.9-0\.63\*max\(clip\(/);
});

test('SRT and ASS formatters produce synced cue output', () => {
  assert.equal(formatSrtTime(65.432), '00:01:05,432');
  assert.equal(formatAssTime(65.432), '0:01:05.43');
  const measured = [{ id: 's1', text: 'Boiling eggs!', caption: null, startSec: 0.25, endSec: 1.85 }];
  const srt = buildSrt(measured);
  assert.match(srt, /00:00:00,250 --> 00:00:01,850/);
  const ass = buildAssFromSpec({
    name: 'demo',
    durationSec: 10,
    captions: { tags: [{ startSec: 0.2, endSec: 4, text: 'INTRO' }] },
  }, measured);
  assert.match(ass, /Dialogue: 0,0:00:00\.20,0:00:04\.00,Tag/);
  assert.match(ass, /Boiling eggs!/);
});

test('kokoro provider validates cleanly, defaults to am_michael, and parses speed multipliers', async () => {
  const { KOKORO_VOICES, parseKokoroSpeed } = await import('../src/core/tts-timeline.mjs');
  const spec = validateVoiceoverSpec({
    provider: 'kokoro',
    segments: [{ id: 'hook', startSec: 0, text: 'Ninety-nine percent of the internet crosses the ocean floor.' }],
  }, { durationSec: 12 });
  assert.equal(spec.provider, 'kokoro');
  assert.equal(spec.voice, 'am_michael');
  assert.ok(KOKORO_VOICES.some(v => v.shortName === 'am_michael'));
  assert.ok(KOKORO_VOICES.some(v => v.shortName === 'bm_george'));
  assert.equal(parseKokoroSpeed('+4%'), 1.04);
  assert.equal(parseKokoroSpeed('-10%'), 0.9);
  assert.equal(parseKokoroSpeed(1.2), 1.2);
  assert.equal(parseKokoroSpeed(2.5), 1.6);
  assert.notEqual(
    hashSegment(spec.segments[0], 'kokoro'),
    hashSegment(spec.segments[0], 'edge')
  );
});
