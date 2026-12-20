/**
 * Pure, unit-testable policy compliance, studio-quality gate, dual-output
 * (Long-Form 16:9 + Companion Short 9:16) planner, sponsorship + RPM math,
 * and long-form-first validation scorecard.
 */

function tokenizeSignature(sig = {}) {
  const raw = [
    sig.cameraStyle,
    sig.palette,
    sig.heroObject,
    sig.eteruPreset,
    ...(sig.adapters || []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return new Set(raw.split(/[^a-z0-9]+/).filter(t => t.length >= 3));
}

export function jaccardSimilarity(setA, setB) {
  if (!setA.size && !setB.size) return 0;
  let intersection = 0;
  for (const item of setA) if (setB.has(item)) intersection++;
  const union = setA.size + setB.size - intersection;
  return union > 0 ? Number((intersection / union).toFixed(3)) : 0;
}

export function median(values) {
  const nums = values.filter(n => Number.isFinite(n)).sort((a, b) => a - b);
  if (!nums.length) return 0;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : Number(((nums[mid - 1] + nums[mid]) / 2).toFixed(2));
}

export function fmtTimestamp(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * Evaluate a Long-Form-First episode against YouTube's Inauthentic Content Policy,
 * excluded sensitive categories (health/medical), and studio-grade craft gates.
 */
export function validateEpisodePolicy(episode, allEpisodes = [], channelPolicy = {}) {
  const rules = channelPolicy.policyRules || {};
  const excluded = new Set((channelPolicy.excludedCategories || []).map(c => c.toLowerCase()));
  const blockers = [];
  const warnings = [];

  // 1) Niche & excluded sensitive category guard (no health/medical topics)
  const allowedNiches = new Set((channelPolicy.niches || []).map(n => n.id));
  if (allowedNiches.size && !allowedNiches.has(episode.niche)) {
    blockers.push({ code: 'DISALLOWED_NICHE', message: `Niche '${episode.niche}' is outside approved high-CPM niches: ${[...allowedNiches].join(', ')}.` });
  }
  if (excluded.has(String(episode.niche || '').toLowerCase()) || excluded.has(String(episode.category || '').toLowerCase())) {
    blockers.push({ code: 'EXCLUDED_CATEGORY', message: 'Sensitive category excluded by channel policy.' });
  }

  // 2) Original thesis & scientific/engineering citations
  const minSources = rules.minSources ?? 3;
  const validSources = (episode.sources || []).filter(s => typeof s === 'string' && /^https?:\/\//.test(s.trim()));
  if (validSources.length < minSources) {
    blockers.push({ code: 'INSUFFICIENT_SOURCES', message: `Needs at least ${minSources} verifiable http(s) sources (found ${validSources.length}).` });
  }
  if (!episode.originality?.thesis || episode.originality.thesis.trim().length < 30) {
    blockers.push({ code: 'MISSING_THESIS', message: 'Missing original engineering/physics thesis (>= 30 characters).' });
  }
  if (episode.originality?.notCopiedTranslation === false) {
    blockers.push({ code: 'COPIED_CONTENT', message: 'Episode must be original, not a translation or reupload.' });
  }

  // 3) Forbidden persona / health-advice phrase check
  const textBlob = [
    episode.title,
    episode.hook,
    episode.mechanism,
    ...(episode.longForm?.acts || []).map(a => a.narration),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  for (const pattern of rules.forbiddenPersonaPatterns || []) {
    if (textBlob.includes(pattern.toLowerCase())) {
      blockers.push({ code: 'FORBIDDEN_PERSONA', message: `Contains policy-risk phrase: "${pattern}".` });
    }
  }

  // 4) Studio craft bar: multi-act structure & bespoke 3D visual moments (anti-AI-slop)
  const acts = episode.longForm?.acts || [];
  const bespoke = episode.longForm?.bespokeVisualMoments || [];
  const longDur = Number(episode.longForm?.targetDurationSec || 0);
  const minActs = rules.minDistinctActs ?? 4;
  const minBespoke = rules.minBespokeVisualMoments ?? 3;

  if (acts.length < minActs) {
    blockers.push({ code: 'INSUFFICIENT_ACTS', message: `Long-form needs >= ${minActs} distinct narrative acts (found ${acts.length}).` });
  }
  if (bespoke.length < minBespoke) {
    blockers.push({ code: 'LOW_VISUAL_CRAFT', message: `Needs >= ${minBespoke} bespoke 3D visual moments (found ${bespoke.length}) to prevent low-effort templated videos.` });
  }
  if (longDur < (rules.minLongFormDurationSec ?? 480) || longDur > (rules.maxLongFormDurationSec ?? 900)) {
    blockers.push({
      code: 'LONGFORM_DURATION',
      message: `Long-form duration ${longDur}s must be ${rules.minLongFormDurationSec ?? 480}s–${rules.maxLongFormDurationSec ?? 900}s for mid-roll eligibility.`,
    });
  }

  // 5) Companion Short derived cleanly from the same Long-Form act
  const shortSec = Number(episode.companionShort?.targetDurationSec || 0);
  const extractActId = episode.companionShort?.extractFromAct;
  if (!extractActId || !acts.some(a => a.id === extractActId)) {
    blockers.push({ code: 'INVALID_COMPANION_SHORT', message: `companionShort.extractFromAct ('${extractActId || 'missing'}') must reference a real act inside longForm.acts.` });
  }
  if (shortSec < (rules.minShortTeaserSec ?? 25) || shortSec > (rules.maxShortTeaserSec ?? 58)) {
    blockers.push({ code: 'SHORT_TEASER_DURATION', message: `Companion Short teaser (${shortSec}s) must be ${rules.minShortTeaserSec ?? 25}s–${rules.maxShortTeaserSec ?? 58}s.` });
  }

  // 6) Anti-template visual distinctiveness across slate
  const mySig = tokenizeSignature(episode.visualSignature);
  if (!episode.visualSignature?.heroObject || !episode.visualSignature?.cameraStyle) {
    blockers.push({ code: 'MISSING_VISUAL_SIGNATURE', message: 'Define unique heroObject and cameraStyle.' });
  }
  const maxSim = rules.maxVisualSimilarity ?? 0.60;
  let highestSimilarity = 0;
  let mostSimilarId = null;
  for (const other of allEpisodes) {
    if (!other || other.id === episode.id) continue;
    const sim = jaccardSimilarity(mySig, tokenizeSignature(other.visualSignature));
    if (sim > highestSimilarity) {
      highestSimilarity = sim;
      mostSimilarId = other.id;
    }
  }
  if (highestSimilarity > maxSim) {
    blockers.push({
      code: 'TEMPLATE_REPETITION',
      message: `Visual signature too similar (${highestSimilarity}) to '${mostSimilarId}' (max ${maxSim}).`,
    });
  }

  // 7) Disclosure & human editorial review
  if (rules.requireDisclosureDecision && typeof episode.disclosure?.alteredOrSynthetic !== 'boolean') {
    blockers.push({ code: 'DISCLOSURE_MISSING', message: 'Set disclosure.alteredOrSynthetic (true/false) explicitly.' });
  }
  if (!episode.disclosure?.reviewed) {
    warnings.push({ code: 'DISCLOSURE_UNREVIEWED', message: 'Verify YouTube Studio Altered/Synthetic Content checkbox before uploading.' });
  }
  if (!episode.originality?.humanReviewed) {
    warnings.push({ code: 'HUMAN_REVIEW_PENDING', message: 'Complete final human accuracy & script review before uploading.' });
  }
  if ((episode.voiceover?.mode || 'human') === 'tts') {
    warnings.push({ code: 'DRAFT_TTS_ACTIVE', message: 'Replace draft TTS with your own human voiceover when possible for maximum trust & YPP safety.' });
  }

  return {
    episodeId: episode.id,
    niche: episode.niche,
    title: episode.title,
    passed: blockers.length === 0,
    uploadReady: blockers.length === 0 && warnings.every(w => w.code !== 'HUMAN_REVIEW_PENDING' && w.code !== 'DISCLOSURE_UNREVIEWED'),
    longFormSec: longDur,
    midRollEligible: longDur >= (rules.minLongFormDurationSec ?? 480),
    sourcesCount: validSources.length,
    bespokeMomentsCount: bespoke.length,
    highestSimilarity,
    mostSimilarId,
    voiceMode: episode.voiceover?.mode || 'human',
    blockers,
    warnings,
  };
}

/**
 * Derive BOTH the 16:9 Long-Form production bundle (chapters, sponsor slot, act timeline)
 * AND the 9:16 Companion Short extraction spec from a SINGLE episode definition.
 */
export function buildDualFormatBundle(episode) {
  const acts = episode.longForm?.acts || [];
  let cursor = 0;
  const chapters = acts.map(act => {
    const startSec = cursor;
    const dur = Number(act.targetSec || 0);
    cursor += dur;
    return {
      id: act.id,
      startSec,
      endSec: cursor,
      timestamp: fmtTimestamp(startSec),
      durationSec: dur,
      narration: act.narration,
    };
  });

  const targetAct = chapters.find(c => c.id === episode.companionShort?.extractFromAct) || chapters[0] || null;
  const shortDur = Number(episode.companionShort?.targetDurationSec || 42);
  const clipStartSec = targetAct ? targetAct.startSec : 0;
  const clipEndSec = targetAct ? Math.min(targetAct.endSec, clipStartSec + shortDur) : shortDur;

  return {
    episodeId: episode.id,
    title: episode.title,
    niche: episode.niche,
    longForm: {
      aspectRatio: '16:9',
      resolution: '1920x1080',
      fps: 24,
      totalDurationSec: cursor,
      totalDurationFormatted: fmtTimestamp(cursor),
      midRollEligible: cursor >= 480,
      sponsorSlot: episode.longForm?.sponsorSlot || null,
      youtubeChaptersText: chapters.map(c => `${c.timestamp} ${c.id.replace(/-/g, ' ').replace(/\b\w/g, m => m.toUpperCase())}`).join('\n'),
      bespokeVisualMoments: episode.longForm?.bespokeVisualMoments || [],
      acts: chapters,
    },
    companionShort: {
      aspectRatio: '9:16',
      resolution: '720x1280',
      fps: 24,
      derivedFromAct: targetAct?.id || null,
      extractWindowSec: { startSec: clipStartSec, endSec: clipEndSec, durationSec: clipEndSec - clipStartSec },
      ctaToLongForm: episode.companionShort?.ctaToLongForm || 'Watch the full 3D engineering breakdown linked below.',
      ffmpegCropFilter: 'scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280',
    },
    visualSignature: episode.visualSignature,
    sources: episode.sources || [],
  };
}

/**
 * Generate a full paced human voiceover teleprompter script for the Long-Form episode
 * (marking the exact act to read punchily for the companion Short extract).
 */
export function buildTeleprompterSheet(episode, { targetWpm = 148 } = {}) {
  const bundle = buildDualFormatBundle(episode);
  const lines = [
    `# Teleprompter — ${episode.title}`,
    '',
    `- **Niche:** \`${episode.niche}\``,
    `- **Long-Form Master:** 16:9 (${bundle.longForm.totalDurationFormatted}) · Mid-roll ready: **${bundle.longForm.midRollEligible ? 'YES' : 'NO'}**`,
    `- **Companion Short Extract:** Act \`${bundle.companionShort.derivedFromAct}\` (${bundle.companionShort.extractWindowSec.startSec}s–${bundle.companionShort.extractWindowSec.endSec}s)`,
    `- **Hero 3D Object:** ${episode.visualSignature?.heroObject || 'TBD'}`,
    `- **Eteru VFX Cue:** ${episode.visualSignature?.eteruPreset || 'None'}`,
    `- **Target Pace:** ~${targetWpm} words/min (calm, authoritative US/UK documentary delivery)`,
    '',
    '## Recording Quick Checklist',
    '- Record 48 kHz mono `.wav` in a quiet room (15–20 cm from mic, pop filter).',
    '- Pause 0.5s between acts so FFmpeg trims cleanly and locks 3D camera cuts.',
    `- Drop recording into: \`npm run voice -- ${episode.id} --file /path/to/voice.wav\``,
    '',
    '## Hook Line',
    `> ${episode.hook}`,
    '',
    '## Long-Form Acts (16:9 Master)',
    '',
  ];

  for (const act of bundle.longForm.acts) {
    const isShortSource = act.id === bundle.companionShort.derivedFromAct;
    lines.push(`### [${act.timestamp}] ${act.id.toUpperCase()} (${act.durationSec}s)${isShortSource ? '  ★ COMPANION SHORT SOURCE' : ''}`);
    lines.push(`> ${act.narration}`);
    lines.push('');
  }

  if (bundle.longForm.sponsorSlot) {
    lines.push(`## Sponsor Integration Slot (${fmtTimestamp(bundle.longForm.sponsorSlot.atSec)}, ${bundle.longForm.sponsorSlot.durationSec}s)`);
    lines.push(`- **Ideal Fit:** ${bundle.longForm.sponsorSlot.fit}`);
    lines.push('');
  }

  lines.push('## Companion Short Bridge CTA (9:16 Teaser End)');
  lines.push(`> ${bundle.companionShort.ctaToLongForm}`);
  lines.push('');
  lines.push('## Verified Sources (Paste Into Description)');
  for (const src of episode.sources || []) lines.push(`- ${src}`);
  lines.push('');

  return {
    markdown: lines.join('\n'),
    actsCount: bundle.longForm.acts.length,
    totalDurationSec: bundle.longForm.totalDurationSec,
  };
}

/**
 * Side-by-side revenue model showing Long-Form AdSense + Sponsorship Integration vs Shorts pool.
 */
export function estimateRevenueModel({ longFormViews = 50000, shortsViews = 100000, policy = {} } = {}) {
  const lf = policy.benchmarks?.longFormRpmUsd || { low: 6.5, mid: 11.5, high: 18.0 };
  const sh = policy.benchmarks?.shortsRpmUsd || { low: 0.01, mid: 0.04, high: 0.07 };
  const sp = policy.benchmarks?.sponsorMidRollCpmUsd || { low: 30, high: 60 };

  const adLow = Number(((longFormViews / 1000) * lf.low).toFixed(2));
  const adMid = Number(((longFormViews / 1000) * lf.mid).toFixed(2));
  const adHigh = Number(((longFormViews / 1000) * lf.high).toFixed(2));
  const sponsorLow = Number(((longFormViews / 1000) * sp.low).toFixed(2));
  const sponsorHigh = Number(((longFormViews / 1000) * sp.high).toFixed(2));
  const shortsMid = Number(((shortsViews / 1000) * sh.mid).toFixed(2));

  return {
    longFormViews,
    shortsViews,
    longFormAdSenseUsd: { low: adLow, mid: adMid, high: adHigh },
    sponsorMidRollUsd: { low: sponsorLow, high: sponsorHigh },
    combinedLongFormPerVideoUsd: { low: Number((adLow + sponsorLow).toFixed(2)), high: Number((adHigh + sponsorHigh).toFixed(2)) },
    shortsPoolUsd: { low: Number(((shortsViews / 1000) * sh.low).toFixed(2)), mid: shortsMid, high: Number(((shortsViews / 1000) * sh.high).toFixed(2)) },
  };
}

/**
 * Long-Form-First validation scorecard (tracks 6–10 long-form episodes, CTR, AVD, US/UK share).
 */
export function evaluateValidationScorecard(uploads = [], policy = {}) {
  const th = policy.tenEpisodeValidation || {
    minLongFormUploads: 6,
    scaleTargets: { medianViews: 5000, avgViewDurationPct: 42, avgCtrPct: 5.5, minUsUkPct: 45 },
    iterateTargets: { medianViews: 1000, avgCtrPct: 4.0 },
  };
  const count = uploads.length;
  const avg = key => count ? Number((uploads.reduce((a, u) => a + Number(u[key] || 0), 0) / count).toFixed(2)) : 0;

  const stats = {
    uploadsLogged: count,
    minForVerdict: th.minLongFormUploads,
    medianViews: median(uploads.map(u => Number(u.views || 0))),
    totalViews: uploads.reduce((a, u) => a + Number(u.views || 0), 0),
    totalSubsGained: uploads.reduce((a, u) => a + Number(u.subsGained || 0), 0),
    avgCtrPct: avg('ctrPct'),
    avgViewDurationPct: avg('avgViewDurationPct'),
    avgUsUkPct: avg('usUkAudiencePct'),
  };

  if (count < th.minLongFormUploads) {
    return {
      verdict: 'INSUFFICIENT_DATA',
      recommendation: `Publish and log ${th.minLongFormUploads - count} more long-form episodes before scaling or pivoting.`,
      stats,
    };
  }

  const s = th.scaleTargets;
  if (
    stats.medianViews >= s.medianViews &&
    stats.avgViewDurationPct >= s.avgViewDurationPct &&
    stats.avgCtrPct >= s.avgCtrPct &&
    stats.avgUsUkPct >= s.minUsUkPct
  ) {
    return {
      verdict: 'SCALE_AND_PITCH_SPONSORS',
      recommendation: 'Strong US/UK retention & CTR. Increase cadence slightly and pitch CAD/cloud/hardware mid-roll sponsors ($30–$60 CPM).',
      stats,
    };
  }

  const it = th.iterateTargets;
  if (stats.medianViews >= it.medianViews || stats.avgCtrPct >= it.avgCtrPct) {
    return {
      verdict: 'ITERATE_THUMBNAIL_AND_FIRST_30S',
      recommendation: 'Topic interest exists. Tighten the thumbnail visual contrast, title curiosity gap, and first-30-second 3D reveal.',
      stats,
    };
  }

  return {
    verdict: 'PIVOT_ANGLE_OR_NICHE',
    recommendation: 'CTR and median views are below viability thresholds. Test sharper high-contrast engineering mysteries before investing in more episodes.',
    stats,
  };
}
