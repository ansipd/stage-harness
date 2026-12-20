import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import * as THREE from 'three';
import { normalizeObject, seededRandom, disposeHierarchy } from '../src/core/geometry.mjs';
import { validateParams } from '../src/core/contract.mjs';

test('normalization is Y-up, finite, scaled in metres and grounded', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 3), new THREE.MeshBasicMaterial());
  mesh.position.y = -.5;
  const root = normalizeObject(mesh, { centerXZ: true, targetHeightMeters: 2 });
  assert.deepEqual(root.userData.stageSize, [4, 2, 6]);
  assert.ok(Math.abs(root.userData.stageBounds.min.y) < 1e-7);
  assert.equal(root.userData.units, 'metres');
  assert.equal(root.userData.normalized, true);
});

test('invalid scale is rejected rather than corrected silently', () => {
  const invalid = new THREE.Mesh(new THREE.BoxGeometry(6000, 1, 1), new THREE.MeshBasicMaterial());
  assert.throws(() => normalizeObject(invalid), /5000/);
  invalid.position.y = Number.NaN;
  assert.throws(() => normalizeObject(new THREE.Group()), /no measurable geometry/);
});

test('disposal is idempotent for shared references in one hierarchy', () => {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, material));
  let geometries = 0, materials = 0;
  geometry.addEventListener('dispose', () => geometries++);
  material.addEventListener('dispose', () => materials++);
  disposeHierarchy(group);
  assert.equal(geometries, 1);
  assert.equal(materials, 1);
});

test('seeded random generation is reproducible', () => {
  const a = seededRandom(1), b = seededRandom(1);
  assert.ok(Array.from({ length: 16 }, a).every(value => value === b()));
});

test('parameter schemas enforce defaults and true integers', () => {
  const schema = { properties: { count: { type: 'integer', default: 12, minimum: 1 } } };
  assert.equal(validateParams(schema, {}).count, 12);
  assert.throws(() => validateParams(schema, { count: 1.2 }), /integer/);
  assert.throws(() => validateParams(schema, { count: '12' }), /integer/);
});

test('Three has exactly one dependency and one override', async () => {
  const pkg = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies.three, '0.185.1');
  assert.equal(pkg.overrides.three, pkg.dependencies.three);
  assert.equal(THREE.REVISION, '185');
});
