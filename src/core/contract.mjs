/**
 * @typedef {import('three').WebGLRenderer} WebGLRenderer
 * @typedef {import('three').Scene} Scene
 * @typedef {import('three').PerspectiveCamera} PerspectiveCamera
 *
 * @typedef {object} StageContext
 * @property {Scene} scene Shared scene, never a repository-owned scene.
 * @property {PerspectiveCamera} camera One shared director-controlled camera.
 * @property {WebGLRenderer} renderer One shared renderer.
 * @property {object} quality Immutable profile for this capture.
 * @property {(x:number,z:number)=>number} getTerrainHeight
 * @property {(object:import('three').Object3D, id:string)=>import('three').Group} addObject Normalizes and mounts.
 * @property {(id:string)=>import('three').Object3D|undefined} getObject
 * @property {(seed:number)=>()=>number} seededRandom
 * @property {object} environment Read-only unified look state.
 *
 * @typedef {object} MountedStageObject
 * @property {import('three').Object3D} root normalizeObject must be used for this mount.
 * @property {(dt:number,elapsed:number)=>void} update Fixed-clock update ONLY.
 * @property {()=>void} dispose Remove objects and release ALL owned GPU resources.
 * @property {(seconds:number)=>void} [seek] Optional absolute-clock seek.
 *
 * @typedef {object} StageModule
 * @property {(ctx:StageContext,params:object)=>Promise<MountedStageObject>|MountedStageObject} mount
 */

export const STAGE_CONTRACT_VERSION = 1;

export function assertAdapterHandle(handle, id) {
  if (!handle?.root?.isObject3D) throw new TypeError(`${id}: mount must return a Three.js Object3D root.`);
  if (typeof handle.update !== 'function') throw new TypeError(`${id}: update(dt, elapsed) is required.`);
  if (typeof handle.dispose !== 'function') throw new TypeError(`${id}: dispose() is required.`);
  return handle;
}

export function validateParams(schema = {}, params = {}) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) throw new TypeError('Module params must be an object.');
  const out = { ...params };
  for (const [key, property] of Object.entries(schema.properties || {})) {
    if (out[key] === undefined && property.default !== undefined) out[key] = property.default;
    if (out[key] === undefined) {
      if (schema.required?.includes(key)) throw new Error(`Missing required module parameter '${key}'.`);
      continue;
    }
    const value = out[key];
    const expected = property.type;
    const actual = Array.isArray(value) ? 'array' : expected === 'integer' && typeof value === 'number' && Number.isInteger(value) ? 'integer' : typeof value;
    if (expected && actual !== expected) throw new TypeError(`${key}: expected ${expected}, got ${actual}.`);
    if (['number', 'integer'].includes(actual) && !Number.isFinite(value)) throw new Error(`${key}: must be finite.`);
    if (property.minimum !== undefined && value < property.minimum) throw new RangeError(`${key}: must be >= ${property.minimum}.`);
    if (property.maximum !== undefined && value > property.maximum) throw new RangeError(`${key}: must be <= ${property.maximum}.`);
    if (property.enum && !property.enum.includes(value)) throw new RangeError(`${key}: expected one of ${property.enum.join(', ')}.`);
  }
  for (const key of schema.required || []) {
    if (out[key] === undefined || out[key] === null || out[key] === '') throw new Error(`Missing required module parameter '${key}'.`);
  }
  return out;
}
