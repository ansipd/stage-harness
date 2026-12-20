import * as THREE from 'three';
import { seededRandom } from '../core/geometry.mjs';

function vector(value, fallback) {
  const actual = value ?? fallback;
  if (!Array.isArray(actual) || actual.length !== 3 || !actual.every(Number.isFinite)) {
    throw new Error('Camera positions, targets and offsets must be finite [x,y,z] arrays.');
  }
  return new THREE.Vector3(...actual);
}

export const EASINGS = {
  linear: t => t,
  smoothstep: t => t * t * (3 - 2 * t),
  smooth: t => t * t * (3 - 2 * t),
  easeIn: t => t * t * t,
  easeInOut: t => t < .5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2,
  easeOut: t => 1 - (1 - t) ** 3,
  easeOutCubic: t => 1 - (1 - t) ** 3,
  expoOut: t => t >= 1 ? 1 : 1 - Math.pow(2, -10 * t),
  backOut: t => { const c1 = 1.70158; const c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
};

/**
 * Pure auto-framing solver: computes a camera `position` and `target` so the
 * given axis-aligned bounding box fills `fillRatio` of a perspective frustum.
 */
export function solveFramingCamera(bounds, { fov = 43, aspect = 9 / 16, fillRatio = 0.62, azimuthDeg = 22, elevationDeg = 22 } = {}) {
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const vFov = THREE.MathUtils.degToRad(fov);
  const hFov = 2 * Math.atan(Math.tan(vFov * 0.5) * Math.max(0.25, aspect));
  const halfHeight = Math.max(0.05, size.y * 0.5);
  const halfWidth = Math.max(0.05, Math.hypot(size.x, size.z) * 0.42);
  const distV = halfHeight / (Math.tan(vFov * 0.5) * Math.max(0.2, Math.min(0.95, fillRatio)));
  const distH = halfWidth / (Math.tan(hFov * 0.5) * Math.max(0.2, Math.min(0.95, fillRatio)));
  const distance = Math.max(distV, distH) + Math.max(size.x, size.z) * 0.25;
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  const el = THREE.MathUtils.degToRad(elevationDeg);
  const horiz = Math.cos(el) * distance;
  const position = new THREE.Vector3(
    center.x + Math.sin(az) * horiz,
    center.y + Math.sin(el) * distance,
    center.z + Math.cos(az) * horiz,
  );
  return { position, target: center, distance };
}

function computeBeatZoom(beats, elapsed) {
  if (!Array.isArray(beats) || !beats.length) return 1.0;
  let multiplier = 1.0;
  for (const beat of beats) {
    const at = Number(beat.atSec);
    const dur = Math.max(0.08, Number(beat.durationSec ?? 0.36));
    const zoom = Math.max(0.75, Math.min(1.5, Number(beat.zoom ?? 1.07)));
    if (elapsed < at || elapsed > at + dur) continue;
    const u = (elapsed - at) / dur;
    // Snappy attack, smooth release back to baseline FOV.
    const pulse = u < 0.25 ? Math.sin((u / 0.25) * Math.PI * 0.5) : Math.cos(((u - 0.25) / 0.75) * Math.PI * 0.5);
    multiplier *= 1 + (zoom - 1) * Math.max(0, pulse);
  }
  return multiplier;
}

function computeTransition(shot, elapsed) {
  const tr = shot?.transition;
  if (!tr || !tr.type || tr.type === 'cut') return { alpha: 0, color: 0x000000 };
  const dur = Math.max(0.08, Number(tr.durationSec ?? 0.24));
  const local = elapsed - shot.fromSec;
  if (local >= 0 && local < dur) {
    const fadeIn = 1 - local / dur;
    const color = tr.type === 'dip_white' || tr.type === 'flash' ? 0xffffff : 0x000000;
    const maxAlpha = tr.type === 'flash' ? 0.72 : 1.0;
    return { alpha: Math.max(0, Math.min(1, fadeIn * fadeIn * maxAlpha)), color };
  }
  return { alpha: 0, color: 0x000000 };
}

export class CameraDirector {
  constructor(shots, objects, { aspect = 9 / 16 } = {}) {
    if (!Array.isArray(shots)) throw new Error('scene.shots must be an array.');
    this.objects = objects;
    this.aspect = aspect;
    this.transitionState = { alpha: 0, color: 0x000000 };
    this.position = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.shots = shots.map((shot, index) => {
      const id = shot.id || `shot-${index + 1}`;
      if (shot.frameId && !objects.has(shot.frameId)) {
        throw new Error(`${id}: unknown frameId '${shot.frameId}'. Mount that object first.`);
      }
      const fromFov = Number(shot.from?.fov ?? shot.fov ?? 43);
      const toFov = Number(shot.to?.fov ?? shot.from?.fov ?? shot.fov ?? 43);
      let fromPosition, toPosition, fromTarget, toTarget;

      if (shot.frameId && !shot.from?.position) {
        const bounds = objects.get(shot.frameId).bounds;
        const startFrame = solveFramingCamera(bounds, {
          fov: fromFov,
          aspect: this.aspect,
          fillRatio: shot.fillRatio ?? 0.62,
          azimuthDeg: shot.from?.azimuthDeg ?? shot.azimuthDeg ?? 24,
          elevationDeg: shot.from?.elevationDeg ?? shot.elevationDeg ?? 22,
        });
        const endFrame = solveFramingCamera(bounds, {
          fov: toFov,
          aspect: this.aspect,
          fillRatio: shot.to?.fillRatio ?? (shot.fillRatio ?? 0.62) * 1.12,
          azimuthDeg: shot.to?.azimuthDeg ?? (shot.from?.azimuthDeg ?? shot.azimuthDeg ?? 24) - 14,
          elevationDeg: shot.to?.elevationDeg ?? (shot.from?.elevationDeg ?? shot.elevationDeg ?? 22) - 4,
        });
        fromPosition = startFrame.position;
        fromTarget = startFrame.target;
        toPosition = shot.to?.position ? vector(shot.to.position, endFrame.position.toArray()) : endFrame.position;
        toTarget = shot.to?.target ? vector(shot.to.target, endFrame.target.toArray()) : endFrame.target;
      } else {
        fromPosition = vector(shot.from?.position, [5, 3.2, 7]);
        toPosition = vector(shot.to?.position, shot.from?.position || [5, 3.2, 7]);
        fromTarget = vector(shot.from?.target, [0, .6, 0]);
        toTarget = vector(shot.to?.target, shot.from?.target || [0, .6, 0]);
      }

      return {
        ...shot,
        fromSec: Number(shot.fromSec ?? 0),
        toSec: Number(shot.toSec ?? Infinity),
        fromPosition,
        toPosition,
        fromTarget,
        toTarget,
        fromFov,
        toFov,
        easing: EASINGS[shot.easing] ? shot.easing : 'smoothstep',
        followOffset: vector(shot.followOffset, [0, 0, 0]),
        targetOffset: vector(shot.targetOffset, [0, .65, 0]),
        id,
      };
    });
    for (const shot of this.shots) {
      if (!Number.isFinite(shot.fromSec) || shot.toSec < shot.fromSec) throw new Error(`Invalid shot time range in ${shot.id}.`);
      if (!Number.isFinite(shot.fromFov) || !Number.isFinite(shot.toFov) || shot.fromFov < 2 || shot.toFov > 150) throw new Error(`Invalid camera FOV in ${shot.id}.`);
      if (shot.followId && !objects.has(shot.followId)) throw new Error(`${shot.id}: unknown followId '${shot.followId}'. Mount that object first.`);
      const palm = shot.handheld;
      if (palm && typeof palm === 'object' && (!Number.isFinite(palm.amplitude ?? .018) || (palm.amplitude ?? .018) > .12)) throw new Error(`${shot.id}: handheld must be subtle (<=0.12m).`);
    }
  }

  subjectPosition(shot) {
    if (!shot.followId) return null;
    const object = this.objects.get(shot.followId)?.root;
    if (!object) throw new Error(`Missing target ${shot.followId} while rendering.`);
    return object.getWorldPosition(new THREE.Vector3()).add(shot.targetOffset);
  }

  apply(camera, elapsed) {
    if (!this.shots.length) {
      camera.position.set(5, 3.2, 7);
      camera.lookAt(0, .6, 0);
      this.transitionState = { alpha: 0, color: 0x000000 };
      return;
    }
    const shot = [...this.shots].reverse().find(candidate => elapsed >= candidate.fromSec && elapsed <= candidate.toSec) || this.shots[0];
    const range = shot.toSec - shot.fromSec;
    const t = Number.isFinite(range) && range > 0 ? THREE.MathUtils.clamp((elapsed - shot.fromSec) / range, 0, 1) : 0;
    const eased = EASINGS[shot.easing](t);
    this.position.lerpVectors(shot.fromPosition, shot.toPosition, eased);
    this.target.lerpVectors(shot.fromTarget, shot.toTarget, eased);
    const subject = this.subjectPosition(shot);
    if (subject) {
      this.target.copy(subject);
      this.position.add(shot.followOffset);
    }
    const handheld = shot.handheld === true ? { amplitude: .018, frequency: .7, seed: 9 } : shot.handheld;
    if (handheld) {
      const amount = handheld.amplitude ?? .018;
      const hz = handheld.frequency ?? .7;
      const phase = seededRandom(handheld.seed ?? 9)() * Math.PI * 2;
      this.position.x += (Math.sin(elapsed * hz * 2.1 + phase) + .3 * Math.sin(elapsed * hz * 4.3)) * amount;
      this.position.y += Math.sin(elapsed * hz * 2.74 + phase * .71) * amount * .48;
      this.target.x += Math.sin(elapsed * hz * 3.8 + phase * 1.35) * amount * .21;
    }
    camera.position.copy(this.position);
    camera.lookAt(this.target);
    const baseFov = THREE.MathUtils.lerp(shot.fromFov, shot.toFov, eased);
    const beatZoom = computeBeatZoom(shot.beats, elapsed);
    camera.fov = THREE.MathUtils.clamp(baseFov / beatZoom, 12, 120);
    camera.updateProjectionMatrix();
    this.transitionState = computeTransition(shot, elapsed);
  }
}
