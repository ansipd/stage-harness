import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DURATION_SEC,
  FPS,
  SHOT_TIMING,
  computeTimelineState,
} from '../src/adapters/boiling-pot-math.mjs';

test('shot timing covers full 30-second video continuously on frame boundaries', () => {
  assert.equal(SHOT_TIMING[0].fromSec, 0);
  assert.equal(SHOT_TIMING.at(-1).toSec, DURATION_SEC);
  for (let i = 0; i < SHOT_TIMING.length; i++) {
    const shot = SHOT_TIMING[i];
    assert.equal((shot.fromSec * FPS) % 1, 0);
    assert.equal((shot.toSec * FPS) % 1, 0);
    if (i > 0) assert.equal(shot.fromSec, SHOT_TIMING[i - 1].toSec);
  }
});

test('cutaway opens cleanly for Shot 2 and closes for Shots 1, 3, and 4', () => {
  assert.equal(computeTimelineState(2.0).cutaway, 0);
  assert.equal(computeTimelineState(9.5).cutaway, 1);
  assert.equal(computeTimelineState(17.5).cutaway, 0);
  assert.equal(computeTimelineState(26.5).cutaway, 0);
});

test('oxidation builds through Shot 3 and lemon wipe restores gleaming silver in Shot 4', () => {
  const s0 = computeTimelineState(0);
  const s1 = computeTimelineState(5.5);
  const s2 = computeTimelineState(13.0);
  const s3 = computeTimelineState(21.5);
  const s4 = computeTimelineState(28.5);
  assert.ok(s0.oxidation < s1.oxidation);
  assert.ok(s1.oxidation < s2.oxidation);
  assert.ok(s2.oxidation < s3.oxidation);
  assert.ok(s3.oxidation > 0.9);
  assert.equal(s4.cleanWipe, 1);
  assert.equal(s4.effectiveOxidation, 0);
});

test('lemon slice falls, splashes at 23.5s, and triggers fizzing burst', () => {
  assert.equal(computeTimelineState(21.0).lemonVisible, false);
  const falling = computeTimelineState(23.0);
  const impact = computeTimelineState(23.5);
  const fizzing = computeTimelineState(24.2);
  assert.equal(falling.lemonVisible, true);
  assert.ok(falling.lemonY > impact.lemonY);
  assert.ok(fizzing.fizzIntensity > 0.8);
});
