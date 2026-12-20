import * as THREE from 'three';
import { seededRandom } from '../core/geometry.mjs';

function vector(value, fallback) {
  const actual = value ?? fallback;
  if (!Array.isArray(actual) || actual.length !== 3 || !actual.every(Number.isFinite)) {
    throw new Error('Camera positions, targets and offsets must be finite [x,y,z] arrays.');
  }
  return new THREE.Vector3(...actual);
}

const EASINGS = {
  linear: t => t,
  smoothstep: t => t * t * (3 - 2 * t),
  smooth: t => t * t * (3 - 2 * t),
  easeInOut: t => t < .5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2,
  easeOut: t => 1 - (1 - t) ** 3,
};

export class CameraDirector {
  constructor(shots, objects) {
    if (!Array.isArray(shots)) throw new Error('scene.shots must be an array.');
    this.shots = shots.map((shot, index) => ({
      ...shot,
      fromSec: Number(shot.fromSec ?? 0),
      toSec: Number(shot.toSec ?? Infinity),
      fromPosition: vector(shot.from?.position, [5, 3.2, 7]),
      toPosition: vector(shot.to?.position, shot.from?.position || [5, 3.2, 7]),
      fromTarget: vector(shot.from?.target, [0, .6, 0]),
      toTarget: vector(shot.to?.target, shot.from?.target || [0, .6, 0]),
      fromFov: Number(shot.from?.fov ?? shot.fov ?? 43),
      toFov: Number(shot.to?.fov ?? shot.from?.fov ?? shot.fov ?? 43),
      easing: EASINGS[shot.easing] ? shot.easing : 'smoothstep',
      followOffset: vector(shot.followOffset, [0, 0, 0]),
      targetOffset: vector(shot.targetOffset, [0, .65, 0]),
      id: shot.id || `shot-${index + 1}`,
    }));
    this.objects = objects;
    this.position = new THREE.Vector3();
    this.target = new THREE.Vector3();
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
    camera.fov = THREE.MathUtils.lerp(shot.fromFov, shot.toFov, eased);
    camera.updateProjectionMatrix();
  }
}
