import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import { disposeHierarchy, disposeSkeletons } from '../core/geometry.mjs';

export const paramsSchema = {
  type: 'object', properties: {
    url: { type: 'string' },
    clipName: { type: 'string' },
    targetHeightMeters: { type: 'number', default: 1.8, minimum: .001, maximum: 100 },
    speedMetersPerSec: { type: 'number', default: .65, minimum: 0, maximum: 100 },
    waypoints: { type: 'array' },
    loop: { type: 'boolean', default: true },
    yawOffset: { type: 'number', default: 0, minimum: -7, maximum: 7 },
  }, required: ['url'],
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

export default {
  async mount(ctx, params) {
    const assetUrl = new URL(params.url, `http://${location.host}/`);
    if (assetUrl.origin !== location.origin || assetUrl.protocol !== 'http:') {
      throw new Error('Actor assets must be local project files, not runtime remote downloads.');
    }
    const asset = await acquire(ctx, assetUrl.pathname);
    removeObjectOwnedCamerasAndLights(asset.clone);
    const normalized = ctx.addObject(asset.clone, params.id || 'actor', {
      targetHeightMeters: params.targetHeightMeters, centerXZ: true, ownsResources: false,
    });
    const size = normalized.userData.stageSize;
    const mixer = new THREE.AnimationMixer(asset.clone);
    let action;
    const clip = params.clipName
      ? THREE.AnimationClip.findByName(asset.animations, params.clipName)
      : asset.animations[0];
    if (params.clipName && !clip) throw new Error(`Animation clip '${params.clipName}' was not found in ${params.url}.`);
    if (clip) {
      action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.play();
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
    const baseZ = normalized.rotation.z;
    function update(dt, elapsed) {
      if (totalDistance > 0 && params.speedMetersPerSec > 0) {
        let traveled = params.speedMetersPerSec * elapsed;
        const segment = params.loop ? segments.find(item => traveled < item.cumulative) || segments.at(-1)
          : (() => { traveled = Math.min(traveled, totalDistance); return segments.find(item => traveled <= item.cumulative) || segments.at(-1); })();
        const before = segment.cumulative - segment.distance;
        const alpha = THREE.MathUtils.clamp((traveled - before) / segment.distance, 0, 1);
        normalized.position.x = THREE.MathUtils.lerp(segment.a.x, segment.b.x, alpha);
        normalized.position.z = THREE.MathUtils.lerp(segment.a.y, segment.b.y, alpha);
        if (segment.distance > 0) normalized.rotation.y = Math.atan2(segment.b.x - segment.a.x, segment.b.y - segment.a.y) + params.yawOffset;
      }
      normalized.position.y = ctx.getTerrainHeight(normalized.position.x, normalized.position.z);
      if (asset.animations.length) mixer.update(dt);
    }
    update(0, 0);
    return {
      root: normalized,
      debugResources() {
        const info = [];
        for (const [owner, root] of [['clone',normalized],['source',asset.entry.source?.scene]]) {
          root?.traverse(object => {
            if (object.isSkinnedMesh) info.push({owner,node:object.name,boneTextureId:object.skeleton?.boneTexture?.id ?? null});
          });
        }
        return info;
      },
      update,
      seek(seconds) { mixer.setTime(seconds); update(0, seconds); },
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
