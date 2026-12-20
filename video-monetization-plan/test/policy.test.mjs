import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  validateEpisodePolicy,
  buildDualFormatBundle,
  buildTeleprompterSheet,
  estimateRevenueModel,
  evaluateValidationScorecard,
} from '../src/policy-engine.mjs';

const policy = JSON.parse(await fs.readFile(new URL('../config/channel-policy.json', import.meta.url), 'utf8'));
const slate = JSON.parse(await fs.readFile(new URL('../data/slate-10.json', import.meta.url), 'utf8'));

test('all 6 flagship Long-Form episodes across both non-health niches pass policy & studio-craft gates', () => {
  assert.equal(slate.episodes.length, 6);
  for (const ep of slate.episodes) {
    const res = validateEpisodePolicy(ep, slate.episodes, policy);
    assert.equal(res.passed, true, `${ep.id} failed: ${JSON.stringify(res.blockers)}`);
    assert.equal(res.midRollEligible, true);
    assert.ok(ep.niche === 'industrial-hidden-tech' || ep.niche === 'civil-structural-physics');
  }
});

test('policy gate blocks health/medical topics, thin templated scripts, and missing bespoke 3D moments', () => {
  const badEp = {
    id: 'ep-bad',
    niche: 'health',
    title: 'Heart cure advice',
    mechanism: 'Something',
    hook: 'As your doctor, here is medical advice.',
    sources: ['https://example.com'],
    originality: { thesis: 'short', humanReviewed: false, notCopiedTranslation: true },
    disclosure: {},
    longForm: { targetDurationSec: 200, acts: [{ id: 'only', targetSec: 200, narration: 'hi' }], bespokeVisualMoments: [] },
    companionShort: { extractFromAct: 'missing', targetDurationSec: 10 },
    visualSignature: { ...slate.episodes[0].visualSignature },
  };
  const res = validateEpisodePolicy(badEp, slate.episodes, policy);
  assert.equal(res.passed, false);
  const codes = new Set(res.blockers.map(b => b.code));
  assert.ok(codes.has('DISALLOWED_NICHE'));
  assert.ok(codes.has('EXCLUDED_CATEGORY'));
  assert.ok(codes.has('INSUFFICIENT_SOURCES'));
  assert.ok(codes.has('FORBIDDEN_PERSONA'));
  assert.ok(codes.has('LOW_VISUAL_CRAFT'));
  assert.ok(codes.has('LONGFORM_DURATION'));
  assert.ok(codes.has('INVALID_COMPANION_SHORT'));
  assert.ok(codes.has('TEMPLATE_REPETITION'));
});

test('buildDualFormatBundle outputs both 16:9 Long-Form chapters and 9:16 Companion Short extract from one episode', () => {
  const bundle = buildDualFormatBundle(slate.episodes[0]);
  assert.equal(bundle.longForm.aspectRatio, '16:9');
  assert.equal(bundle.longForm.midRollEligible, true);
  assert.ok(bundle.longForm.youtubeChaptersText.startsWith('00:00 '));
  assert.equal(bundle.companionShort.aspectRatio, '9:16');
  assert.equal(bundle.companionShort.derivedFromAct, 'layer-peel');
  assert.ok(bundle.companionShort.extractWindowSec.durationSec >= 25);
});

test('buildTeleprompterSheet marks the companion short source act and sponsor slot', () => {
  const sheet = buildTeleprompterSheet(slate.episodes[0]);
  assert.ok(sheet.markdown.includes('COMPANION SHORT SOURCE'));
  assert.ok(sheet.markdown.includes('Sponsor Integration Slot'));
});

test('estimateRevenueModel highlights Long-Form + Sponsorship dominance over Shorts pool', () => {
  const model = estimateRevenueModel({ longFormViews: 50000, shortsViews: 100000, policy });
  assert.ok(model.combinedLongFormPerVideoUsd.low > model.shortsPoolUsd.high * 200);
});

test('evaluateValidationScorecard returns accurate long-form verdicts', () => {
  assert.equal(evaluateValidationScorecard([{ views: 5000 }], policy).verdict, 'INSUFFICIENT_DATA');
  const winners = Array.from({ length: 6 }, (_, i) => ({
    episodeId: `ep${i}`, views: 9000, ctrPct: 6.4, avgViewDurationPct: 48, usUkAudiencePct: 58, subsGained: 120,
  }));
  assert.equal(evaluateValidationScorecard(winners, policy).verdict, 'SCALE_AND_PITCH_SPONSORS');
});
