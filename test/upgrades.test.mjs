import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { validateSceneSpec, lockShotsToVoiceover, VALID_SFX_TYPES } from '../src/core/scene-schema.mjs';
import { buildAssFromSpec, validateCaptionSafeZones } from '../src/core/tts-timeline.mjs';
import { renderSfxBuffers } from '../src/node/sfx.mjs';
import { analyzeRgbFrame, framePixelDelta } from '../src/core/qa-metrics.mjs';
import { solveFramingCamera, EASINGS } from '../src/browser/camera-director.mjs';

test('validateSceneSpec checks modules, shots, beats, transitions, SFX, and voiceover', () => {
  const valid = validateSceneSpec({
    name: 'unit-scene',
    fps: 24,
    durationSec: 12,
    aspect: '9:16',
    quality: 'low',
    look: 'studio_product',
    modules: [{ id: 'hero', adapter: 'boiling-pot' }],
    shots: [
      {
        id: 'open',
        fromSec: 0,
        toSec: 6,
        frameId: 'hero',
        fillRatio: 0.62,
        easing: 'expoOut',
        transition: { type: 'dip_black', durationSec: 0.25 },
        beats: [{ atSec: 2.5, zoom: 1.08, durationSec: 0.32 }],
      },
    ],
    sfx: [{ type: 'whoosh', startSec: 0.1, volume: 0.5 }],
    voiceover: {
      provider: 'edge',
      segments: [{ id: 's1', startSec: 0.3, text: 'Hello world.' }],
    },
  }, { registry: { adapters: { 'boiling-pot': {} } } });
  assert.equal(valid.ok, true, JSON.stringify(valid.errors));
  assert.equal(valid.summary.frames, 288);

  const invalid = validateSceneSpec({
    fps: 30,
    durationSec: -1,
    modules: [{ id: 'bad', adapter: 'missing-adapter' }],
    shots: [{ id: 'x', fromSec: 5, toSec: 2, frameId: 'ghost', transition: { type: 'wipe_star' } }],
    sfx: [{ type: 'laser_cat', startSec: 0 }],
  }, { registry: { adapters: { 'boiling-pot': {} } } });
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.length >= 5);
});

test('lockShotsToVoiceover computes exact frame-aligned shot boundaries from measured TTS', () => {
  const scene = {
    name: 'lock-test',
    fps: 24,
    durationSec: 10,
    shots: [
      { id: 's1', fromSec: 0, toSec: 5, voiceSegmentIds: ['a', 'b'] },
      { id: 's2', fromSec: 5, toSec: 10, voiceSegmentIds: ['c'] },
    ],
    voiceover: {
      segments: [
        { id: 'a', startSec: 0, text: 'One' },
        { id: 'b', startSec: 2, text: 'Two' },
        { id: 'c', startSec: 6, text: 'Three' },
      ],
    },
    captions: {
      titleBanner: { startSec: 0.2, endSec: 4.0, text: 'Title' },
      tags: [{ startSec: 0, endSec: 5, text: 'ONE' }, { startSec: 5, endSec: 10, text: 'TWO' }],
    },
  };
  const locked = lockShotsToVoiceover(scene, [
    { id: 'a', durationSec: 1.4 },
    { id: 'b', durationSec: 1.6 },
    { id: 'c', durationSec: 2.1 },
  ]);
  assert.equal(Math.abs(locked.durationSec * 24 - Math.round(locked.durationSec * 24)) < 1e-6, true);
  assert.ok(locked.shots[0].toSec < locked.shots[1].fromSec);
  assert.equal(locked.scene.voiceover.segments.length, 3);
  assert.ok(locked.scene.voiceover.segments[2].startSec > locked.shots[1].fromSec);
});

test('word-highlight karaoke ASS captions and 9:16 safe-zone checks work accurately', () => {
  const ass = buildAssFromSpec({
    name: 'karaoke',
    durationSec: 5,
    captions: { mode: 'word-highlight', wordsPerCue: 3, highlightColor: '&H0000FFFF&' },
  }, [{
    id: 'l1',
    text: 'Science is awesome',
    startSec: 0.2,
    endSec: 1.6,
    wordBoundaries: [
      { text: 'Science', startSec: 0.2, endSec: 0.6 },
      { text: 'is', startSec: 0.65, endSec: 0.85 },
      { text: 'awesome', startSec: 0.9, endSec: 1.5 },
    ],
  }], { width: 720, height: 1280 });
  assert.match(ass, /\\fscx108\\fscy108\}Science/);
  assert.match(ass, /\\fscx108\\fscy108\}awesome/);
  const safe = validateCaptionSafeZones(ass, { width: 720, height: 1280 });
  assert.equal(safe.ok, true);

  const badAss = 'Style: Caption,DejaVu Sans,38,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,2,2,2,10,10,20,1\n';
  const badSafe = validateCaptionSafeZones(badAss, { width: 720, height: 1280 });
  assert.equal(badSafe.ok, false);
  assert.equal(badSafe.issues.length, 2);
});

test('renderSfxBuffers is deterministic and generates energy for every cue type', () => {
  const cues = VALID_SFX_TYPES.map((type, i) => ({ type, startSec: i * 0.05, durationSec: 0.4, volume: 0.7 }));
  const a = renderSfxBuffers(cues, { durationSec: 1.2, seed: 55 });
  const b = renderSfxBuffers(cues, { durationSec: 1.2, seed: 55 });
  assert.deepEqual(a.left, b.left);
  let energy = 0;
  for (let i = 0; i < a.left.length; i += 10) energy += Math.abs(a.left[i]);
  assert.ok(energy > 5, `Expected audible SFX energy, got ${energy}`);
});

test('solveFramingCamera positions camera further for narrow portrait than landscape', () => {
  const box = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1.5, 1));
  const portrait = solveFramingCamera(box, { fov: 43, aspect: 9 / 16, fillRatio: 0.62 });
  const landscape = solveFramingCamera(box, { fov: 43, aspect: 16 / 9, fillRatio: 0.62 });
  assert.ok(portrait.distance > landscape.distance);
  assert.ok(Math.abs(portrait.target.y - 0.75) < 1e-6);
  assert.equal(typeof EASINGS.expoOut, 'function');
  assert.equal(typeof EASINGS.backOut, 'function');
});

test('analyzeRgbFrame catches black, blown-out, flat frames and passes textured scene', () => {
  const w = 32, h = 32;
  const black = Buffer.alloc(w * h * 3, 0);
  const blackRes = analyzeRgbFrame(black, w, h);
  assert.equal(blackRes.ok, false);
  assert.ok(blackRes.defects.some(d => d.code === 'UNDEREXPOSED'));

  const white = Buffer.alloc(w * h * 3, 255);
  const whiteRes = analyzeRgbFrame(white, w, h);
  assert.equal(whiteRes.ok, false);
  assert.ok(whiteRes.defects.some(d => d.code === 'OVEREXPOSED'));

  const checker = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const hi = ((x >> 2) + (y >> 2)) % 2 === 0;
      checker[i] = hi ? 210 : 42;
      checker[i + 1] = hi ? 185 : 58;
      checker[i + 2] = hi ? 140 : 75;
    }
  }
  const goodRes = analyzeRgbFrame(checker, w, h);
  assert.equal(goodRes.ok, true);
  assert.ok(goodRes.metrics.sharpnessScore > 5);
  assert.equal(framePixelDelta(checker, checker), 0);
  assert.ok(framePixelDelta(checker, black) > 60);
});
