import crypto from 'node:crypto';

export const TICKS_PER_SECOND = 10_000_000;

export const DEFAULT_VOICEOVER = {
  provider: 'edge',
  voice: 'en-US-AndrewNeural',
  rate: '+4%',
  pitch: '+0Hz',
  volume: '+0%',
  duckSfx: true,
  duckLevel: 0.32,
  targetLufs: -14,
  autoFit: true,
  maxTempo: 1.18,
  leadTrim: true,
};

export const KOKORO_VOICES = [
  { shortName: 'am_michael', gender: 'Male', locale: 'en-US', style: 'Documentary narrator (default)' },
  { shortName: 'am_adam', gender: 'Male', locale: 'en-US', style: 'Warm clear explainer' },
  { shortName: 'am_fenrir', gender: 'Male', locale: 'en-US', style: 'Deep authoritative' },
  { shortName: 'am_onyx', gender: 'Male', locale: 'en-US', style: 'Rich cinematic baritone' },
  { shortName: 'am_eric', gender: 'Male', locale: 'en-US', style: 'Crisp analytical' },
  { shortName: 'am_liam', gender: 'Male', locale: 'en-US', style: 'Modern conversational' },
  { shortName: 'am_puck', gender: 'Male', locale: 'en-US', style: 'Energetic upbeat' },
  { shortName: 'am_echo', gender: 'Male', locale: 'en-US', style: 'Calm neutral' },
  { shortName: 'bm_george', gender: 'Male', locale: 'en-GB', style: 'British documentary classic' },
  { shortName: 'bm_daniel', gender: 'Male', locale: 'en-GB', style: 'British broadcast clear' },
  { shortName: 'bm_fable', gender: 'Male', locale: 'en-GB', style: 'British storytelling' },
  { shortName: 'bm_lewis', gender: 'Male', locale: 'en-GB', style: 'British deep calm' },
  { shortName: 'af_heart', gender: 'Female', locale: 'en-US', style: 'Natural expressive lead' },
  { shortName: 'af_bella', gender: 'Female', locale: 'en-US', style: 'Warm studio narrator' },
  { shortName: 'af_nicole', gender: 'Female', locale: 'en-US', style: 'Soft intimate explainer' },
  { shortName: 'af_sarah', gender: 'Female', locale: 'en-US', style: 'Clear broadcast tone' },
  { shortName: 'bf_emma', gender: 'Female', locale: 'en-GB', style: 'British studio narrator' },
  { shortName: 'bf_isabella', gender: 'Female', locale: 'en-GB', style: 'British calm documentary' },
];

/** Convert percentage rate strings (e.g. "+4%", "-10%") or numbers to Kokoro speed multiplier. */
export function parseKokoroSpeed(rate) {
  if (typeof rate === 'number' && Number.isFinite(rate)) {
    return Number(Math.max(0.6, Math.min(1.6, rate)).toFixed(3));
  }
  const s = String(rate ?? '').trim();
  const pct = s.match(/^([+-]?\d+(?:\.\d+)?)%$/);
  if (pct) {
    return Number(Math.max(0.6, Math.min(1.6, 1 + Number(pct[1]) / 100)).toFixed(3));
  }
  const num = Number(s);
  if (Number.isFinite(num) && num > 0) {
    return Number(Math.max(0.6, Math.min(1.6, num)).toFixed(3));
  }
  return 1.0;
}

/** Normalize & validate a scene's `voiceover` direction block. */
export function validateVoiceoverSpec(spec, { durationSec = null } = {}) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new TypeError('voiceover spec must be an object.');
  }
  const provider = String(spec.provider || DEFAULT_VOICEOVER.provider).toLowerCase();
  if (!['auto', 'kokoro', 'edge', 'gemini', 'local'].includes(provider)) {
    throw new RangeError(`Unsupported voiceover provider '${provider}'. Expected auto, kokoro, edge, gemini, or local.`);
  }
  const rawSegments = spec.segments;
  if (!Array.isArray(rawSegments) || rawSegments.length === 0) {
    throw new Error('voiceover.segments must be a non-empty array.');
  }

  const defaultVoiceForProvider = provider === 'gemini'
    ? 'Kore'
    : provider === 'kokoro'
      ? 'am_michael'
      : DEFAULT_VOICEOVER.voice;

  const defaults = {
    provider,
    voice: spec.voice || defaultVoiceForProvider,
    rate: spec.rate ?? DEFAULT_VOICEOVER.rate,
    pitch: spec.pitch ?? DEFAULT_VOICEOVER.pitch,
    volume: spec.volume ?? DEFAULT_VOICEOVER.volume,
    style: spec.style || '',
    language: spec.language || 'en-US',
    duckSfx: spec.duckSfx ?? DEFAULT_VOICEOVER.duckSfx,
    duckLevel: Number.isFinite(spec.duckLevel) ? Math.max(0.05, Math.min(1, spec.duckLevel)) : DEFAULT_VOICEOVER.duckLevel,
    targetLufs: Number.isFinite(spec.targetLufs) ? spec.targetLufs : DEFAULT_VOICEOVER.targetLufs,
    autoFit: spec.autoFit ?? DEFAULT_VOICEOVER.autoFit,
    maxTempo: Number.isFinite(spec.maxTempo) ? Math.max(1.0, Math.min(1.35, spec.maxTempo)) : DEFAULT_VOICEOVER.maxTempo,
    leadTrim: spec.leadTrim ?? DEFAULT_VOICEOVER.leadTrim,
    outputDir: spec.outputDir || null,
    model: spec.model || null,
  };

  const seenIds = new Set();
  const segments = rawSegments.map((seg, i) => {
    if (!seg || typeof seg !== 'object') throw new TypeError(`voiceover.segments[${i}] must be an object.`);
    const id = String(seg.id || `line-${i + 1}`).trim();
    if (!id || !/^[a-zA-Z0-9._-]+$/.test(id)) throw new Error(`Invalid segment id '${id}'.`);
    if (seenIds.has(id)) throw new Error(`Duplicate voiceover segment id '${id}'.`);
    seenIds.add(id);

    const text = String(seg.text || '').trim();
    if (!text) throw new Error(`voiceover.segments[${i}] (${id}) is missing text.`);
    const startSec = Number(seg.startSec);
    if (!Number.isFinite(startSec) || startSec < 0) {
      throw new RangeError(`voiceover.segments[${i}] (${id}) startSec must be a non-negative finite number.`);
    }
    if (durationSec !== null && startSec >= durationSec) {
      throw new RangeError(`voiceover.segments[${i}] (${id}) startSec (${startSec}) must be < durationSec (${durationSec}).`);
    }
    let maxDurationSec = seg.maxDurationSec !== undefined ? Number(seg.maxDurationSec) : null;
    if (maxDurationSec !== null && (!Number.isFinite(maxDurationSec) || maxDurationSec <= 0)) {
      throw new RangeError(`voiceover.segments[${i}] (${id}) maxDurationSec must be positive.`);
    }

    return {
      id,
      text,
      startSec,
      maxDurationSec,
      caption: seg.caption !== undefined ? String(seg.caption) : null,
      highlightWords: Array.isArray(seg.highlightWords) ? seg.highlightWords.map(String) : [],
      highlightColor: seg.highlightColor || null,
      voice: seg.voice || defaults.voice,
      rate: seg.rate ?? defaults.rate,
      pitch: seg.pitch ?? defaults.pitch,
      volume: seg.volume ?? defaults.volume,
      style: seg.style ?? defaults.style,
      language: seg.language ?? defaults.language,
      pauseAfterSec: Number.isFinite(seg.pauseAfterSec) && seg.pauseAfterSec >= 0 ? seg.pauseAfterSec : 0.12,
    };
  });

  // Sort chronologically so slot bounds are computed deterministically.
  segments.sort((a, b) => a.startSec - b.startSec);

  // Infer slot ceilings when omitted so segments never bleed into the next line or past scene end.
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const nextStart = i + 1 < segments.length ? segments[i + 1].startSec : durationSec;
    if (nextStart !== null && seg.startSec >= nextStart) {
      throw new RangeError(`voiceover segment '${seg.id}' overlaps or shares startSec with the next segment.`);
    }
    if (seg.maxDurationSec === null && nextStart !== null) {
      const gap = nextStart - seg.startSec - seg.pauseAfterSec;
      if (gap > 0.25) seg.maxDurationSec = Number(gap.toFixed(4));
    }
  }

  return { ...defaults, segments };
}

/** Deterministic SHA-256 cache key for a single synthesized segment. */
export function hashSegment(segment, provider = 'edge') {
  const payload = JSON.stringify({
    v: 1,
    provider,
    voice: segment.voice,
    rate: segment.rate,
    pitch: segment.pitch,
    volume: segment.volume,
    style: segment.style || '',
    language: segment.language || 'en-US',
    text: segment.text,
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

/** Compute a natural, clamped FFmpeg `atempo` ratio to fit a clip inside its slot. */
export function fitTempoRatio(actualSec, maxSec, maxTempo = DEFAULT_VOICEOVER.maxTempo) {
  if (!Number.isFinite(actualSec) || actualSec <= 0) return 1.0;
  if (!Number.isFinite(maxSec) || maxSec <= 0 || actualSec <= maxSec) return 1.0;
  const needed = actualSec / maxSec;
  return Number(Math.min(maxTempo, Math.max(1.0, needed)).toFixed(4));
}

/** Convert Edge TTS 100ns boundary objects into second-based word timings. */
export function normalizeWordBoundaries(boundaries = [], tempoRatio = 1.0, trimOffsetSec = 0) {
  const scale = tempoRatio > 0 ? tempoRatio : 1.0;
  return boundaries
    .map(b => {
      const rawStart = Number(b.offset ?? 0) / TICKS_PER_SECOND;
      const rawDur = Number(b.duration ?? 0) / TICKS_PER_SECOND;
      const startSec = Math.max(0, (rawStart - trimOffsetSec) / scale);
      const durSec = Math.max(0.02, rawDur / scale);
      return {
        text: String(b.text || '').trim(),
        startSec: Number(startSec.toFixed(4)),
        endSec: Number((startSec + durSec).toFixed(4)),
      };
    })
    .filter(b => b.text.length > 0);
}

/** Merge adjacent speaking windows into clean SFX ducking spans. */
export function computeDuckEnvelopes(measuredSegments, { padBeforeSec = 0.08, padAfterSec = 0.16, mergeGapSec = 0.25 } = {}) {
  const spans = measuredSegments
    .map(s => ({
      startSec: Math.max(0, s.startSec - padBeforeSec),
      endSec: s.endSec + padAfterSec,
    }))
    .sort((a, b) => a.startSec - b.startSec);

  const merged = [];
  for (const span of spans) {
    const prev = merged[merged.length - 1];
    if (prev && span.startSec <= prev.endSec + mergeGapSec) {
      prev.endSec = Math.max(prev.endSec, span.endSec);
    } else {
      merged.push({ ...span });
    }
  }
  return merged.map(s => ({
    startSec: Number(s.startSec.toFixed(3)),
    endSec: Number(s.endSec.toFixed(3)),
  }));
}

export function formatSrtTime(seconds) {
  const clamped = Math.max(0, seconds);
  const msTotal = Math.round(clamped * 1000);
  const h = Math.floor(msTotal / 3_600_000);
  const m = Math.floor((msTotal % 3_600_000) / 60_000);
  const s = Math.floor((msTotal % 60_000) / 1000);
  const ms = msTotal % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function formatAssTime(seconds) {
  const clamped = Math.max(0, seconds);
  const csTotal = Math.round(clamped * 100);
  const h = Math.floor(csTotal / 360_000);
  const m = Math.floor((csTotal % 360_000) / 6000);
  const s = Math.floor((csTotal % 6000) / 100);
  const cs = csTotal % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/** Generate standard SRT captions aligned to measured voiceover segment boundaries. */
export function buildSrt(measuredSegments) {
  return measuredSegments
    .map((seg, i) => `${i + 1}\n${formatSrtTime(seg.startSec)} --> ${formatSrtTime(seg.endSec)}\n${seg.text}\n`)
    .join('\n');
}

function escapeAssText(text) {
  return String(text).replace(/\r?\n/g, '\\N');
}

/**
 * Generate vertical-ready ASS captions synced to the actual measured voiceover
 * timings (with optional chapter tags & opening title from `scene.captions`).
 */
export function buildAssFromSpec(scene, measuredSegments, { width = 720, height = 1280 } = {}) {
  const cap = scene.captions || {};
  const title = cap.title || scene.name || 'stage-harness';
  const fontName = cap.fontName || 'DejaVu Sans';
  const isPortrait = height >= width;
  const scale = isPortrait ? width / 720 : width / 1280;
  const titleSize = Math.round((cap.titleFontSize || 34) * scale);
  const captionSize = Math.round((cap.fontSize || 38) * scale);
  const tagSize = Math.round((cap.tagFontSize || 24) * scale);
  const marginX = Math.round(52 * scale);
  const marginCaptionV = Math.round((isPortrait ? 116 : 64) * scale);
  const marginTitleV = Math.round((isPortrait ? 74 : 46) * scale);
  const marginTagV = Math.round((isPortrait ? 38 : 22) * scale);

  const lines = [
    '[Script Info]',
    `Title: ${title}`,
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Title,${fontName},${titleSize},&H00FFFFFF,&H00FFFFFF,&H000B1117,&H90000000,-1,0,0,0,100,100,0.5,0,1,3,2,8,${marginX},${marginX},${marginTitleV},1`,
    `Style: Caption,${fontName},${captionSize},&H00FFFFFF,&H00FFE066,&H000C1219,&HB0000000,-1,0,0,0,100,100,0.2,0,1,3.5,2,2,${marginX},${marginX},${marginCaptionV},1`,
    `Style: Tag,${fontName},${tagSize},&H009CD4FF,&H00FFFFFF,&H000B1117,&H80000000,-1,0,0,0,100,100,1.6,0,1,2.5,1,8,${marginX},${marginX},${marginTagV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  // Optional chapter tags & title banner
  if (Array.isArray(cap.tags)) {
    for (const tag of cap.tags) {
      lines.push(`Dialogue: 0,${formatAssTime(tag.startSec)},${formatAssTime(tag.endSec)},Tag,,0,0,0,,${escapeAssText(tag.text)}`);
    }
  }
  if (cap.titleBanner?.text) {
    lines.push(
      `Dialogue: 0,${formatAssTime(cap.titleBanner.startSec ?? 0.2)},${formatAssTime(cap.titleBanner.endSec ?? 5.6)},Title,,0,0,0,,${escapeAssText(cap.titleBanner.text)}`
    );
  }

  // Spoken captions locked tightly to actual measured audio durations
  const tailHoldSec = Number.isFinite(cap.tailHoldSec) ? cap.tailHoldSec : 0.14;
  const mode = cap.mode || 'sentence';

  if (mode === 'word-highlight') {
    const wordsPerCue = Math.max(2, Math.min(7, Number(cap.wordsPerCue || 4)));
    const accent = cap.highlightColor || '&H003CE2FF&';
    for (const seg of measuredSegments) {
      if (Array.isArray(seg.wordBoundaries) && seg.wordBoundaries.length > 0) {
        const words = seg.wordBoundaries;
        for (let g = 0; g < words.length; g += wordsPerCue) {
          const chunk = words.slice(g, g + wordsPerCue);
          for (let a = 0; a < chunk.length; a++) {
            const active = chunk[a];
            const wStart = active.startSec;
            const wEnd = a + 1 < chunk.length
              ? Math.max(wStart + 0.08, chunk[a + 1].startSec)
              : Math.max(wStart + 0.14, active.endSec + 0.08);
            const styled = chunk.map((w, idx) =>
              idx === a ? `{\\c${accent}\\fscx108\\fscy108}${w.text}{\\c&H00FFFFFF&\\fscx100\\fscy100}` : w.text
            ).join(' ');
            lines.push(`Dialogue: 0,${formatAssTime(wStart)},${formatAssTime(wEnd)},Caption,,0,0,0,,${escapeAssText(styled)}`);
          }
        }
        continue;
      }
      // Graceful fallback when a provider didn't supply word boundaries.
      const start = Math.max(0, seg.startSec - 0.04);
      const end = seg.endSec + tailHoldSec;
      const text = seg.caption !== null && seg.caption !== undefined ? seg.caption : seg.text;
      lines.push(`Dialogue: 0,${formatAssTime(start)},${formatAssTime(Math.max(start + 0.15, end))},Caption,,0,0,0,,${escapeAssText(text)}`);
    }
  } else {
    for (let i = 0; i < measuredSegments.length; i++) {
      const seg = measuredSegments[i];
      const nextStart = i + 1 < measuredSegments.length ? measuredSegments[i + 1].startSec : (scene.durationSec ?? seg.endSec + tailHoldSec);
      const start = Math.max(0, seg.startSec - 0.04);
      const end = Math.min(nextStart - 0.03, seg.endSec + tailHoldSec);
      const text = seg.caption !== null && seg.caption !== undefined ? seg.caption : seg.text;
      lines.push(`Dialogue: 0,${formatAssTime(start)},${formatAssTime(Math.max(start + 0.15, end))},Caption,,0,0,0,,${escapeAssText(text)}`);
    }
  }

  return lines.join('\n') + '\n';
}

/**
 * Validate ASS subtitle margins against Shorts/Reels/TikTok 9:16 UI safe zones.
 */
export function validateCaptionSafeZones(assText, { width = 720, height = 1280 } = {}) {
  const issues = [];
  const isPortrait = height >= width;
  const minBottomMargin = Math.round(isPortrait ? height * 0.075 : height * 0.06);
  const minSideMargin = Math.round(width * 0.06);
  for (const line of String(assText).split('\n')) {
    if (!line.startsWith('Style: ')) continue;
    const cols = line.slice(7).split(',');
    const name = cols[0];
    const align = Number(cols[18]);
    const marginL = Number(cols[19]);
    const marginR = Number(cols[20]);
    const marginV = Number(cols[21]);
    if (marginL < minSideMargin || marginR < minSideMargin) {
      issues.push(`Style '${name}' side margin (${marginL}/${marginR}px) is below safe minimum (${minSideMargin}px).`);
    }
    if ([1, 2, 3].includes(align) && marginV < minBottomMargin) {
      issues.push(`Style '${name}' bottom margin (${marginV}px) may collide with mobile player controls (< ${minBottomMargin}px).`);
    }
  }
  return { ok: issues.length === 0, issues, minBottomMargin, minSideMargin };
}

/**
 * Build an FFmpeg volume expression that smoothly ducks SFX under spoken lines.
 * Output stays strictly finite and valid in FFmpeg 4.4+ `volume=eval=frame`.
 */
export function buildDuckVolumeExpr(duckSpans, { baseVolume = 1.0, duckLevel = 0.32, fadeSec = 0.12 } = {}) {
  if (!duckSpans || !duckSpans.length) return String(baseVolume);
  const low = Number((baseVolume * duckLevel).toFixed(4));
  const high = Number(baseVolume.toFixed(4));
  const diff = Number((high - low).toFixed(4));
  const f = Number(Math.max(0.02, fadeSec).toFixed(3));

  // Take maximum speech envelope across spans (each in [0, 1] trapezoidal ramp).
  const terms = duckSpans.map(s => {
    const a = Number(s.startSec.toFixed(3));
    const b = Number(s.endSec.toFixed(3));
    return `clip((t-${a})/${f},0,1)*clip((${b}-t)/${f},0,1)`;
  });
  const envExpr = terms.reduce((acc, term) => `max(${acc},${term})`);
  return `${high}-${diff}*${envExpr}`;
}
