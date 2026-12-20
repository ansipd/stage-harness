import * as THREE from 'three';
import { Box3, Group, Vector3 } from 'three';

/**
 * Force world units to metres, Y-up, and the object's base to world y=0.
 * A neutral outer group preserves the imported tree's bind pose and local axes.
 */
function bindPoseBounds(object) {
  const bounds = new Box3();
  object.traverse(child => {
    if (child.isSkinnedMesh) {
      child.geometry.computeBoundingBox();
      // Measure raw bind-pose geometry. Box3.setFromObject() also consults
      // skinned bind matrices, which would apply a ground translation twice.
      bounds.union(child.geometry.boundingBox.clone().applyMatrix4(child.matrixWorld));
    } else if (child.isMesh || child.isLine || child.isPoints || child.isSprite) {
      bounds.union(new Box3().setFromObject(child, true));
    }
  });
  return bounds;
}

export function normalizeObject(object, { targetHeightMeters, centerXZ = false, name = '', ownsResources = true, options = {} } = {}) {
  if (!object?.isObject3D) throw new TypeError('normalizeObject expects a Three.js Object3D.');
  object.updateWorldMatrix(true, true);
  const box = bindPoseBounds(object);
  if (box.isEmpty()) throw new Error(`${name || object.name || 'Imported root'} has no measurable geometry.`);
  const dimensions = box.getSize(new Vector3());
  if (![...dimensions.toArray(), ...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite)) {
    throw new Error(`${name || object.name}: non-finite bounding box.`);
  }
  if (dimensions.x > 5000 || dimensions.y > 5000 || dimensions.z > 5000) {
    throw new RangeError(`${name || object.name}: dimensions exceed 5000 metres.`);
  }
  if (targetHeightMeters !== undefined && (!Number.isFinite(targetHeightMeters) || targetHeightMeters <= 0)) {
    throw new RangeError('targetHeightMeters must be a positive finite number.');
  }
  if (targetHeightMeters !== undefined && dimensions.y <= 1e-12) {
    throw new Error(`${name || 'Object'} has zero height; cannot scale by targetHeightMeters.`);
  }
  const scale = targetHeightMeters === undefined ? 1 : targetHeightMeters / dimensions.y;
  const wrapper = new Group();
  wrapper.name = name || object.name || 'normalized-object';
  wrapper.add(object);
  const center = box.getCenter(new Vector3());
  object.position.x -= centerXZ ? center.x : box.min.x;
  object.position.y -= box.min.y;
  if (centerXZ) object.position.z -= center.z;
  wrapper.scale.multiplyScalar(scale);
  wrapper.updateWorldMatrix(true, true);
  const normalizedBounds = bindPoseBounds(wrapper);
  if (!Number.isFinite(normalizedBounds.min.y) || Math.abs(normalizedBounds.min.y) > 1e-4) {
    throw new Error(`${wrapper.name}: failed to ground base at y=0 (min=${normalizedBounds.min.y}).`);
  }
  const size = normalizedBounds.getSize(new Vector3());
  if (size.x > 5000 || size.y > 5000 || size.z > 5000 || [...size.toArray()].some(x => !Number.isFinite(x))) {
    throw new RangeError(`${wrapper.name}: normalized bounds are invalid or too large.`);
  }
  wrapper.userData.stageBounds = normalizedBounds.clone();
  wrapper.userData.stageSize = size.toArray();
  wrapper.userData.ownsResources = options.ownsResources !== false;
  wrapper.userData.normalized = true;
  wrapper.userData.up = 'Y';
  wrapper.userData.units = 'metres';
  return wrapper;
}

export function seededRandom(seed = 1) {
  let a = (Number(seed) || 1) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEXTURE_SLOTS = [
  'map','alphaMap','aoMap','bumpMap','normalMap','displacementMap',
  'roughnessMap','metalnessMap','emissiveMap','envMap','clearcoatMap',
  'clearcoatNormalMap','clearcoatRoughnessMap','sheenColorMap','iridescenceMap',
  'iridescenceThicknessMap','specularColorMap','specularIntensityMap',
  'transmissionMap','thicknessMap','gradientMap','matcap','lightMap','anisotropyMap',
];

export function materialTextures(material) {
  const found = new Set();
  for (const key of TEXTURE_SLOTS) {
    if (material?.[key]?.isTexture) found.add(material[key]);
  }
  for (const uniform of Object.values(material?.uniforms || {})) {
    const value = uniform?.value;
    if (value?.isTexture) found.add(value);
    else if (Array.isArray(value)) for (const x of value) if (x?.isTexture) found.add(x);
  }
  return found;
}

/** Dispose owned GPU resources only; successful mount must grant ownership. */
export function disposeSkeletons(root) {
  if (!root) return;
  const skeletons = new Set();
  root.traverse(object => { if (object.isSkinnedMesh && object.skeleton) skeletons.add(object.skeleton); });
  for (const skeleton of skeletons) skeleton.dispose();
}

export function disposeHierarchy(root, { scene, closeImages = false } = {}) {
  if (!root) return;
  if (scene && root.parent === scene) scene.remove(root);
  else if (root.parent) root.parent.remove(root);
  const geometries = new Set(), materials = new Set(), textures = new Set(), skeletons = new Set();
  root.traverse(object => {
    if (object.isSkinnedMesh && object.skeleton) skeletons.add(object.skeleton);
    if (object.geometry?.isBufferGeometry) geometries.add(object.geometry);
    const source = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    for (const material of source) {
      if (material?.isMaterial) {
        materials.add(material);
        for (const texture of materialTextures(material)) textures.add(texture);
      }
    }
  });
  for (const skeleton of skeletons) skeleton.dispose();
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) {
    texture.dispose();
    const image = texture.source?.data;
    if (closeImages && image?.close instanceof Function) image.close();
  }
}

export function materialForQuality(THREE_NS, params, quality) {
  if (quality.simplifiedShaders) {
    return new THREE_NS.MeshLambertMaterial({
      color: params.color, map: params.map, normalMap: params.normalMap,
      transparent: params.transparent, opacity: params.opacity,
      side: params.side, depthWrite: params.depthWrite, fog: true,
    });
  }
  return new THREE_NS.MeshStandardMaterial(params);
}
