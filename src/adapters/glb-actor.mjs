import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import { disposeHierarchy, disposeSkeletons } from '../core/geometry.mjs';

export const paramsSchema = {
  type: 'object',
  properties: {
    url: { type: 'string' },
    clipName: { type: 'string' },
    /** Optional sequence of clips: [{ name, atSec, fadeSec?, loop?, timeScale? }] */
    clipSchedule: { type: 'array' },
    targetHeightMeters: { type: 'number', default: 1.8, minimum: 0.001, maximum: 100 },
    speedMetersPerSec: { type: 'number', default: 0.65, minimum: 0, maximum: 100 },
    waypoints: { type: 'array' },
    loop: { type: 'boolean', default: true },
    yawOffset: { type: 'number', default: 0, minimum: -7, maximum: 7 },
    /** Subtle breathing / idle weight shift so even static humans feel alive. */
    breathing: { type: 'boolean', default: true },
    /** Optional word-boundary lip-sync envelope array: [{ startSec, endSec }] */
    lipSyncWords: { type: 'array' },
    /** Optional static expression weights: { smile: 0.4, browDown: 0.2 } */
    expressions: { type: 'object' },
  },
  required: ['url'],
};

const caches = new WeakMap();
function cacheFor(ctx) {
  if (!caches.has(ctx)) caches.set(ctx, new Map());
  return caches.get(ctx);
}

async function acquire(ctx, url) {
  const map = cacheFor(ctx);
  let entry = map.get(url);
  if (!entry) {
    entry = { refs: 0, source: null };
    entry.refs++;
    entry.promise = new Promise((resolve, reject) => {
      const draco = new DRACOLoader();
      draco.setDecoderPath('/vendor/three/examples/jsm/libs/draco/');
      const loader = new GLTFLoader();
      loader.setDRACOLoader(draco);
      entry.draco = draco;
      loader.load(url, gltf => { entry.source = gltf; resolve(gltf); }, undefined, reject);
    });
    map.set(url, entry);
  } else {
    entry.refs++;
  }
  try {
    const gltf = await entry.promise;
    return { entry, clone: cloneRig(gltf.scene), animations: gltf.animations };
  } catch (error) {
    entry.refs--;
    if (!entry.refs) map.delete(url);
    throw error;
  }
}

function release(entry) {
  entry.refs--;
  if (entry.refs > 0) return;
  if (entry.source) disposeHierarchy(entry.source.scene, { closeImages: true });
  entry.draco?.dispose();
  entry.source = null;
  entry.promise = null;
}

function removeObjectOwnedCamerasAndLights(root) {
  const unwanted = [];
  root.traverse(object => { if (object.isLight || object.isCamera) unwanted.push(object); });
  for (const object of unwanted) object.removeFromParent();
}

function collectMorphMeshes(root) {
  const meshes = [];
  root.traverse(obj => {
    if (obj.isMesh && obj.morphTargetDictionary && obj.morphTargetInfluences) {
      meshes.push(obj);
    }
  });
  return meshes;
}

const MOUTH_KEYS = ['jawOpen', 'mouthOpen', 'viseme_aa', 'viseme_O', 'aa', 'open', 'talk'];
const BLINK_KEYS = ['eyeBlinkLeft', 'eyeBlinkRight', 'blink', 'eyesClosed'];

function setMorphWeight(meshes, candidateNames, weight) {
  for (const mesh of meshes) {
    const dict = mesh.morphTargetDictionary;
    for (const key of candidateNames) {
      if (dict[key] !== undefined) {
        mesh.morphTargetInfluences[dict[key]] = Math.max(0, Math.min(1, weight));
      }
    }
  }
}

/** Deterministic speaking mouth openness in [0, 1] from word boundary spans. */
function computeLipSyncWeight(words, elapsed) {
  if (!Array.isArray(words) || !words.length) return 0;
  for (const w of words) {
    const s = Number(w.startSec);
    const e = Number(w.endSec);
    if (elapsed < s || elapsed > e) continue;
    const dur = Math.max(0.05, e - s);
    const u = (elapsed - s) / dur;
    // Syllable-like oscillation inside each word boundary.
    const env = Math.sin(u * Math.PI);
    const syl = 0.55 + 0.45 * Math.sin(u * Math.PI * 3.0);
    return Math.max(0, Math.min(1, env * syl * 0.85));
  }
  return 0;
}

export default {
  async mount(ctx, params) {
    const assetUrl = new URL(params.url, `${location.origin}/`);
    if (assetUrl.origin !== location.origin || (assetUrl.protocol !== 'http:' && assetUrl.protocol !== 'https:')) {
      throw new Error('Actor assets must be local project files, not runtime remote downloads.');
    }
    const asset = await acquire(ctx, assetUrl.pathname);
    removeObjectOwnedCamerasAndLights(asset.clone);
    const normalized = ctx.addObject(asset.clone, params.id || 'actor', {
      targetHeightMeters: params.targetHeightMeters, centerXZ: true, ownsResources: false,
    });
    const baseScaleY = normalized.scale.y;
    const baseScaleX = normalized.scale.x;
    const baseScaleZ = normalized.scale.z;
    const morphMeshes = collectMorphMeshes(asset.clone);

    const mixer = new THREE.AnimationMixer(asset.clone);
    const actionMap = new Map();
    const schedule = Array.isArray(params.clipSchedule) && params.clipSchedule.length
      ? [...params.clipSchedule].sort((a, b) => (a.atSec ?? 0) - (b.atSec ?? 0))
      : null;

    if (schedule) {
      for (const item of schedule) {
        const clip = THREE.AnimationClip.findByName(asset.animations, item.name);
        if (!clip) throw new Error(`clipSchedule clip '${item.name}' not found in ${params.url}.`);
        if (!actionMap.has(item.name)) {
          const action = mixer.clipAction(clip);
          action.setLoop(item.loop === false ? THREE.LoopOnce : THREE.LoopRepeat, item.loop === false ? 1 : Infinity);
          if (item.loop === false) action.clampWhenFinished = true;
          if (Number.isFinite(item.timeScale)) action.timeScale = item.timeScale;
          action.play();
          action.setEffectiveWeight(0);
          actionMap.set(item.name, action);
        }
      }
    } else {
      const clip = params.clipName
        ? THREE.AnimationClip.findByName(asset.animations, params.clipName)
        : asset.animations[0];
      if (params.clipName && !clip) throw new Error(`Animation clip '${params.clipName}' was not found in ${params.url}.`);
      if (clip) {
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.play();
        actionMap.set(clip.name, action);
      }
    }

    const points = (params.waypoints || [[0, 0]]).map((point, index) => {
      if (!Array.isArray(point) || point.length < 2 || !point.slice(0, 2).every(Number.isFinite)) {
        throw new Error(`Invalid waypoint ${index}: expected finite [x,z] coordinates.`);
      }
      return new THREE.Vector2(point[0], point[1]);
    });
    const segments = [];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const distance = a.distanceTo(b);
      if (distance > 1e-7) segments.push({ a, b, distance, cumulative: distance + (segments.at(-1)?.cumulative || 0) });
    }
    if (points.length > 1 && params.loop) {
      const a = points.at(-1), b = points[0], distance = a.distanceTo(b);
      if (distance > 1e-7) segments.push({ a, b, distance, cumulative: distance + (segments.at(-1)?.cumulative || 0) });
    }
    const totalDistance = segments.at(-1)?.cumulative || 0;

    function applyScheduleWeights(elapsed) {
      if (!schedule) return;
      for (const action of actionMap.values()) action.setEffectiveWeight(0);
      let activeIdx = 0;
      for (let i = 0; i < schedule.length; i++) {
        if (elapsed >= (schedule[i].atSec ?? 0)) activeIdx = i;
      }
      const cur = schedule[activeIdx];
      const curAction = actionMap.get(cur.name);
      const fade = Math.max(0.05, Number(cur.fadeSec ?? 0.35));
      const local = elapsed - (cur.atSec ?? 0);
      if (activeIdx > 0 && local < fade) {
        const prev = schedule[activeIdx - 1];
        const prevAction = actionMap.get(prev.name);
        const w = Math.max(0, Math.min(1, local / fade));
        prevAction?.setEffectiveWeight(1 - w);
        curAction?.setEffectiveWeight(w);
      } else {
        curAction?.setEffectiveWeight(1);
      }
    }

    function applyExpressions(elapsed) {
      if (!morphMeshes.length) return;
      if (params.expressions && typeof params.expressions === 'object') {
        for (const [k, v] of Object.entries(params.expressions)) {
          if (Number.isFinite(v)) setMorphWeight(morphMeshes, [k], v);
        }
      }
      if (params.lipSyncWords?.length) {
        setMorphWeight(morphMeshes, MOUTH_KEYS, computeLipSyncWeight(params.lipSyncWords, elapsed));
      }
      // Subtle deterministic human blink every ~3.8s.
      const blinkCycle = elapsed % 3.85;
      const blink = blinkCycle > 3.65 ? Math.sin(((blinkCycle - 3.65) / 0.2) * Math.PI) : 0;
      setMorphWeight(morphMeshes, BLINK_KEYS, blink);
    }

    function update(dt, elapsed) {
      if (totalDistance > 0 && params.speedMetersPerSec > 0) {
        let traveled = params.speedMetersPerSec * elapsed;
        const segment = params.loop
          ? segments.find(item => traveled < item.cumulative) || segments.at(-1)
          : (() => { traveled = Math.min(traveled, totalDistance); return segments.find(item => traveled <= item.cumulative) || segments.at(-1); })();
        const before = segment.cumulative - segment.distance;
        const alpha = THREE.MathUtils.clamp((traveled - before) / segment.distance, 0, 1);
        normalized.position.x = THREE.MathUtils.lerp(segment.a.x, segment.b.x, alpha);
        normalized.position.z = THREE.MathUtils.lerp(segment.a.y, segment.b.y, alpha);
        if (segment.distance > 0) normalized.rotation.y = Math.atan2(segment.b.x - segment.a.x, segment.b.y - segment.a.y) + params.yawOffset;
      }
      normalized.position.y = ctx.getTerrainHeight(normalized.position.x, normalized.position.z);
      if (params.breathing) {
        const breath = Math.sin(elapsed * 1.45) * 0.008;
        normalized.scale.set(baseScaleX * (1 + breath * 0.45), baseScaleY * (1 + breath), baseScaleZ * (1 + breath * 0.45));
      }
      applyScheduleWeights(elapsed);
      if (asset.animations.length) mixer.update(dt);
      applyExpressions(elapsed);
    }

    update(0, 0);
    return {
      root: normalized,
      debugResources() {
        const info = [];
        for (const [owner, root] of [['clone', normalized], ['source', asset.entry.source?.scene]]) {
          root?.traverse(object => {
            if (object.isSkinnedMesh) info.push({ owner, node: object.name, boneTextureId: object.skeleton?.boneTexture?.id ?? null });
          });
        }
        return info;
      },
      update,
      seek(seconds) {
        applyScheduleWeights(seconds);
        mixer.setTime(seconds);
        update(0, seconds);
      },
      dispose() {
        mixer.stopAllAction();
        mixer.uncacheRoot(asset.clone);
        disposeSkeletons(normalized);
        normalized.removeFromParent();
        release(asset.entry);
      },
    };
  },
};
