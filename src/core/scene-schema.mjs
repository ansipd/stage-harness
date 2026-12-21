import { validateVoiceoverSpec } from './tts-timeline.mjs';

export const VALID_ASPECTS = Object.freeze(['9:16', '16:9']);
export const VALID_QUALITIES = Object.freeze(['cpu_safe', 'low', 'balanced_fast', 'balanced']);
export const VALID_LOOKS = Object.freeze([
  'realistic_day',
  'realistic_storm',
  'anime_cinematic',
  'realistic_kitchen',
  'studio_product',
  'golden_hour',
]);
export const VALID_SFX_TYPES = Object.freeze([
  'ambience-boil',
  'ambience-wind',
  'ambience-rain',
  'ambience-room',
  'whoosh',
  'pop',
  'splash',
  'fizz',
  'shimmer',
  'chime',
  'impact',
  'click',
]);
export const VALID_EASINGS = Object.freeze([
  'linear',
  'smoothstep',
  'smooth',
  'easeIn',
  'easeInOut',
  'easeOut',
  'easeOutCubic',
  'expoOut',
  'backOut',
]);

const SAFE_ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const SAFE_ADAPTER = /^[a-z][a-z0-9-]{1,63}$/;

export function snapToFrame(seconds, fps = 24) {
  return Math.round(seconds * fps) / fps;
}

/**
 * Strictly validate an entire `scene.json` specification before rendering or planning.
 * Returns `{ ok: boolean, errors: string[], warnings: string[], summary: object }`.
 */
export function validateSceneSpec(spec, { registry = null } = {}) {
  const errors = [];
  const warnings = [];
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return { ok: false, errors: ['scene.json must be a JSON object.'], warnings, summary: null };
  }

  const fps = spec.fps ?? 24;
  if (fps !== 24) errors.push(`fps must be 24 (got ${fps}).`);

  const durationSec = Number(spec.durationSec);
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    errors.push(`durationSec must be a positive finite number (got ${spec.durationSec}).`);
  } else if (Math.abs(durationSec * 24 - Math.round(durationSec * 24)) > 1e-6) {
    warnings.push(`durationSec (${durationSec}) is not an exact 24 FPS frame boundary; snapped value is ${snapToFrame(durationSec, 24)}.`);
  }

  const aspect = spec.aspect || '9:16';
  if (!VALID_ASPECTS.includes(aspect)) {
    errors.push(`aspect must be one of ${VALID_ASPECTS.join(', ')} (got '${aspect}').`);
  }

  const quality = spec.quality || 'balanced';
  if (!VALID_QUALITIES.includes(quality)) {
    errors.push(`quality must be one of ${VALID_QUALITIES.join(', ')} (got '${quality}').`);
  }

  const look = spec.look || 'realistic_day';
  const projection = spec.camera?.projection || 'perspective';
  if (!['perspective','orthographic'].includes(projection)) errors.push(`camera.projection '${projection}' is unsupported.`);
  if (spec.camera?.frustumHeightMeters !== undefined && (!Number.isFinite(spec.camera.frustumHeightMeters) || spec.camera.frustumHeightMeters <= 0)) {
    errors.push('camera.frustumHeightMeters must be finite and positive.');
  }
  if (projection === 'orthographic' && spec.lookOptions?.dof) errors.push('Orthographic camera does not support lookOptions.dof in the shared pipeline.');
  for (const [name,vector] of Object.entries(spec.camera || {})) {
    if (['position','target'].includes(name) && (!Array.isArray(vector) || vector.length!==3 || !vector.every(Number.isFinite))) errors.push(`camera.${name} must be a finite [x,y,z] array.`);
  }
  if (!VALID_LOOKS.includes(look)) {
    warnings.push(`Unknown look '${look}'; runtime will fall back to 'realistic_day'. Valid: ${VALID_LOOKS.join(', ')}.`);
  }

  // Modules validation
  const moduleIds = new Set();
  if (!Array.isArray(spec.modules) || spec.modules.length === 0) {
    errors.push('scene.modules must be a non-empty array.');
  } else {
    for (let i = 0; i < spec.modules.length; i++) {
      const mod = spec.modules[i];
      if (!mod || typeof mod !== 'object') {
        errors.push(`modules[${i}] must be an object.`);
        continue;
      }
      if (!SAFE_ID.test(mod.id || '')) errors.push(`modules[${i}].id '${mod.id}' is invalid or unsafe.`);
      else if (moduleIds.has(mod.id)) errors.push(`Duplicate module id '${mod.id}'.`);
      else moduleIds.add(mod.id);

      if (!SAFE_ADAPTER.test(mod.adapter || '')) errors.push(`modules[${i}].adapter '${mod.adapter}' is invalid.`);
      else if (registry?.adapters && !registry.adapters[mod.adapter]) {
        errors.push(`modules[${i}].adapter '${mod.adapter}' is not registered in registry.json.`);
      }
    }
  }

  // Shots validation
  if (!Array.isArray(spec.shots) || spec.shots.length === 0) {
    warnings.push('scene.shots is empty; CameraDirector will use a static default angle.');
  } else {
    for (let i = 0; i < spec.shots.length; i++) {
      const shot = spec.shots[i];
      const sid = shot?.id || `shot-${i + 1}`;
      const from = Number(shot?.fromSec ?? 0);
      const to = Number(shot?.toSec ?? durationSec);
      if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to < from) {
        errors.push(`shots[${i}] (${sid}) has invalid time range [${from}, ${to}].`);
      }
      if (Number.isFinite(durationSec) && to > durationSec + 1e-4) {
        warnings.push(`shots[${i}] (${sid}) ends at ${to}s, past durationSec (${durationSec}s).`);
      }
      if ([shot?.from?.frustumHeightMeters,shot?.to?.frustumHeightMeters].some(value => value !== undefined && (!Number.isFinite(value) || value <= 0))) {
        errors.push(`shots[${i}] (${sid}) has an invalid orthographic frustum height.`);
      }
      if (shot?.easing && !VALID_EASINGS.includes(shot.easing)) {
        warnings.push(`shots[${i}] (${sid}) uses unknown easing '${shot.easing}'.`);
      }
      if (shot?.followId && moduleIds.size && !moduleIds.has(shot.followId)) {
        errors.push(`shots[${i}] (${sid}) references unknown followId '${shot.followId}'.`);
      }
      if (shot?.frameId && moduleIds.size && !moduleIds.has(shot.frameId)) {
        errors.push(`shots[${i}] (${sid}) references unknown frameId '${shot.frameId}'.`);
      }
      if (shot?.beats !== undefined) {
        if (!Array.isArray(shot.beats)) errors.push(`shots[${i}] (${sid}).beats must be an array.`);
        else {
          for (const beat of shot.beats) {
            if (!Number.isFinite(beat?.atSec)) errors.push(`shots[${i}] (${sid}) beat missing finite atSec.`);
            if (beat?.zoom !== undefined && (!Number.isFinite(beat.zoom) || beat.zoom < 0.7 || beat.zoom > 1.6)) {
              errors.push(`shots[${i}] (${sid}) beat zoom must be within [0.7, 1.6].`);
            }
          }
        }
      }
      if (shot?.transition) {
        const t = shot.transition.type;
        if (t && !['cut', 'dip_black', 'dip_white', 'flash'].includes(t)) {
          errors.push(`shots[${i}] (${sid}).transition.type '${t}' is unsupported.`);
        }
      }
    }
  }

  // Procedural SFX validation
  if (spec.sfx !== undefined) {
    if (!Array.isArray(spec.sfx)) errors.push('scene.sfx must be an array.');
    else {
      for (let i = 0; i < spec.sfx.length; i++) {
        const cue = spec.sfx[i];
        if (!VALID_SFX_TYPES.includes(cue?.type)) {
          errors.push(`sfx[${i}].type '${cue?.type}' is invalid. Valid: ${VALID_SFX_TYPES.join(', ')}.`);
        }
        if (!Number.isFinite(cue?.startSec) || cue.startSec < 0) {
          errors.push(`sfx[${i}].startSec must be a non-negative finite number.`);
        }
        if (cue?.volume !== undefined && (!Number.isFinite(cue.volume) || cue.volume < 0 || cue.volume > 4)) {
          errors.push(`sfx[${i}].volume must be within [0, 4].`);
        }
      }
    }
  }

  // Voiceover validation
  let voiceoverCount = 0;
  if (spec.voiceover) {
    try {
      const vo = validateVoiceoverSpec(spec.voiceover, { durationSec: Number.isFinite(durationSec) ? durationSec : null });
      voiceoverCount = vo.segments.length;
    } catch (err) {
      errors.push(`voiceover: ${err.message}`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    summary: {
      name: spec.name || 'unnamed',
      fps,
      durationSec: Number.isFinite(durationSec) ? durationSec : null,
      frames: Number.isFinite(durationSec) ? Math.round(durationSec * fps) : null,
      aspect,
      quality,
      look,
      modules: spec.modules?.length || 0,
      shots: spec.shots?.length || 0,
      sfxCues: spec.sfx?.length || 0,
      audioTracks: Array.isArray(spec.audio) ? spec.audio.length : spec.audio ? 1 : 0,
      voiceoverSegments: voiceoverCount,
      captionsMode: spec.captions?.mode || 'sentence',
    },
  };
}

/**
 * Audio-first shot locking: derive exact frame-aligned shot boundaries (`fromSec`, `toSec`)
 * and total `durationSec` directly from measured TTS voiceover segment durations so audio
 * and visuals never drift or leave awkward dead air.
 *
 * Each shot can optionally declare `voiceSegmentIds: string[]`. Otherwise segments are
 * grouped evenly across shots in chronological order.
 */
export function lockShotsToVoiceover(scene, measuredSegments, { leadInSec = 0.25, intraGapSec = 0.28, shotGapSec = 0.45, tailOutSec = 0.85, fps = 24 } = {}) {
  if (!Array.isArray(measuredSegments) || !measuredSegments.length) {
    throw new Error('lockShotsToVoiceover requires at least one measured voiceover segment.');
  }
  const cloned = structuredClone(scene);
  const segById = new Map(measuredSegments.map(s => [s.id, s]));
  const shots = cloned.shots || [];
  if (!shots.length) throw new Error('Scene has no shots to lock.');

  // Assign each shot its ordered list of voice segments.
  const assignments = [];
  const explicitlyAssigned = shots.some(s => Array.isArray(s.voiceSegmentIds) && s.voiceSegmentIds.length > 0);
  if (explicitlyAssigned) {
    for (const shot of shots) {
      const ids = shot.voiceSegmentIds || [];
      assignments.push(ids.map(id => {
        const seg = segById.get(id);
        if (!seg) throw new Error(`Shot '${shot.id}' references unknown voice segment '${id}'.`);
        return seg;
      }));
    }
  } else {
    const perShot = Math.max(1, Math.ceil(measuredSegments.length / shots.length));
    let cursor = 0;
    for (let i = 0; i < shots.length; i++) {
      const remainingShots = shots.length - i;
      const take = remainingShots === 1 ? measuredSegments.length - cursor : Math.min(perShot, measuredSegments.length - cursor);
      assignments.push(measuredSegments.slice(cursor, cursor + take));
      cursor += take;
    }
  }

  // Re-pack segment start times and shot boundaries cleanly on 24 FPS boundaries.
  const lockedSegments = [];
  const lockedTags = [];
  let cursorSec = 0;

  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    const shotStart = snapToFrame(cursorSec, fps);
    const segs = assignments[i];
    let t = shotStart + (i === 0 ? leadInSec : 0.22);

    for (let j = 0; j < segs.length; j++) {
      const seg = segs[j];
      const dur = Number(seg.durationSec || 1.5);
      const startSec = Number(t.toFixed(3));
      const endSec = Number((startSec + dur).toFixed(3));
      lockedSegments.push({ id: seg.id, startSec, endSec, durationSec: dur });
      t = endSec + (j + 1 < segs.length ? intraGapSec : 0);
    }

    const contentEnd = segs.length ? t : shotStart + 2.0;
    const isLast = i === shots.length - 1;
    const shotEnd = snapToFrame(contentEnd + (isLast ? tailOutSec : shotGapSec), fps);
    shot.fromSec = shotStart;
    shot.toSec = isLast ? shotEnd : Math.max(shotStart + 1 / fps, snapToFrame(shotEnd - 1 / fps, fps));

    if (cloned.captions?.tags?.[i]) {
      lockedTags.push({
        ...cloned.captions.tags[i],
        startSec: Number((shotStart + 0.12).toFixed(2)),
        endSec: Number(Math.max(shotStart + 0.5, shotEnd - 0.18).toFixed(2)),
      });
    }
    cursorSec = shotEnd;
  }

  const totalDurationSec = snapToFrame(cursorSec, fps);
  cloned.durationSec = totalDurationSec;

  const lockedMap = new Map(lockedSegments.map(s => [s.id, s]));
  if (cloned.voiceover?.segments) {
    cloned.voiceover.segments = cloned.voiceover.segments.map(seg => {
      const timing = lockedMap.get(seg.id);
      if (!timing) return seg;
      return {
        ...seg,
        startSec: timing.startSec,
        maxDurationSec: Number((timing.durationSec + 0.25).toFixed(3)),
      };
    });
  }
  if (lockedTags.length && cloned.captions) {
    cloned.captions.tags = lockedTags;
    if (cloned.captions.titleBanner && shots[0]) {
      cloned.captions.titleBanner.startSec = Number((shots[0].fromSec + 0.15).toFixed(2));
      cloned.captions.titleBanner.endSec = Number(Math.max(1.0, shots[0].toSec - 0.15).toFixed(2));
    }
  }

  return {
    scene: cloned,
    durationSec: totalDurationSec,
    frames: Math.round(totalDurationSec * fps),
    shots: shots.map(s => ({ id: s.id, fromSec: s.fromSec, toSec: s.toSec })),
    segments: lockedSegments,
  };
}
