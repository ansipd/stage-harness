import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCardiacState } from '../src/adapters/heart-attack.mjs';
import { renderMusicBuffers, MUSIC_MOODS } from '../src/node/music.mjs';

test('computeCardiacState progresses smoothly from healthy sinus rhythm to occluded ischemic heart', () => {
  const healthy = computeCardiacState(0.5, { blockageStartSec: 3.0, fullClotSec: 9.0 });
  const mid = computeCardiacState(6.0, { blockageStartSec: 3.0, fullClotSec: 9.0 });
  const blocked = computeCardiacState(12.5, { blockageStartSec: 3.0, fullClotSec: 9.0 });

  assert.ok(healthy.clot < 0.01);
  assert.ok(healthy.flowSpeed > 0.98);
  assert.ok(mid.plaque > healthy.plaque && mid.clot > healthy.clot);
  assert.ok(blocked.clot > 0.99);
  assert.ok(blocked.ischemia > 0.95);
  assert.ok(blocked.flowSpeed < 0.15);
  assert.ok(blocked.bpm > healthy.bpm);
});

test('renderMusicBuffers produces deterministic audible stereo scores for all moods', () => {
  for (const mood of Object.keys(MUSIC_MOODS)) {
    const a = renderMusicBuffers({ mood, durationSec: 2.0, volume: 0.3 });
    const b = renderMusicBuffers({ mood, durationSec: 2.0, volume: 0.3 });
    assert.deepEqual(a.left, b.left);
    let energy = 0;
    for (let i = 0; i < a.left.length; i += 20) energy += Math.abs(a.left[i]);
    assert.ok(energy > 2, `Expected audible music energy for mood '${mood}', got ${energy}`);
  }
});

test('ecosystem checkThreeCompat flags WebGPU/r187+ as incompatible and accepts WebGL2 packages', async () => {
  const { checkThreeCompat } = await import('../src/core/ecosystem.mjs');
  const badWebGpu = checkThreeCompat({ name: 'cool-dof', description: 'WebGPU TSL bokeh renderer', peerDependencies: { three: '>=0.187.0' } }, '0.185.1');
  assert.equal(badWebGpu.status, 'incompatible');
  assert.ok(badWebGpu.reasons.length > 0);

  const badVersion = checkThreeCompat({ name: 'future-fx', description: 'Particle lib', peerDependencies: { three: '>=0.188.0' } }, '0.185.1');
  assert.equal(badVersion.status, 'incompatible');

  const okPkg = checkThreeCompat({ name: 'troika-three-text', description: 'SDF 3D text for Three.js', peerDependencies: { three: '>=0.125.0' } }, '0.185.1');
  assert.equal(okPkg.status, 'compatible');
});

test('searchEcosystem prioritizes built-in adapters, surfaces compatible libraries, and warns on incompatible ones', async () => {
  const { searchEcosystem, generateAdapterTemplate, buildRegistryEntry } = await import('../src/core/ecosystem.mjs');
  const fs = await import('node:fs/promises');
  const registry = JSON.parse(await fs.readFile('registry.json', 'utf8'));
  const catalog = JSON.parse(await fs.readFile('catalog/libraries.json', 'utf8'));

  const heartRes = searchEcosystem('realistic human heart attack anatomy', { registry, catalog });
  assert.equal(heartRes.builtInAdapters[0].id, 'heart-attack');
  assert.ok(heartRes.recommendedLibraries.some(e => e.id === 'z-anatomy' || e.id === 'humanoit'));

  const dofRes = searchEcosystem('depth of field bokeh dof camera', { registry, catalog });
  assert.ok(dofRes.incompatibleWarnings.some(e => e.id === 'three-cinematic-dof'));

  const code = generateAdapterTemplate({ id: 'Ocean Water!', description: 'Animated waves', npmPackage: 'three' });
  assert.ok(code.includes('disposeHierarchy'));
  assert.ok(code.includes('seek(seconds)'));
  assert.ok(!code.includes('requestAnimationFrame('));

  const reg = buildRegistryEntry({ id: 'Ocean Water!', tags: ['Water', 'Ocean'], npmPackage: 'three' });
  assert.equal(reg.module, '/adapters/ocean-water.mjs');
  assert.deepEqual(reg.tags, ['water', 'ocean']);
});

test('references catalog preserves all 14 X/Twitter benchmarks plus Eteru VFX and matches discovery queries', async () => {
  const { searchEcosystem } = await import('../src/core/ecosystem.mjs');
  const fs = await import('node:fs/promises');
  const registry = JSON.parse(await fs.readFile('registry.json', 'utf8'));
  const catalog = JSON.parse(await fs.readFile('catalog/libraries.json', 'utf8'));
  const references = JSON.parse(await fs.readFile('catalog/references.json', 'utf8'));

  assert.equal(references.references.length, 15);
  const xCount = references.references.filter(r => r.url.startsWith('https://x.com/')).length;
  assert.equal(xCount, 14);
  for (const ref of references.references) {
    assert.ok(ref.url.startsWith('https://'));
    assert.ok(ref.id && ref.author && ref.summary);
  }

  const waterRes = searchEcosystem('river waves wateryjs', { registry, catalog, references });
  assert.ok(waterRes.recommendedLibraries.some(e => e.id === 'wateryjs'));
  assert.ok(waterRes.matchedReferences.some(r => r.id === 'maxliebscher-wateryjs'));

  const envRes = searchEcosystem('silverscreen shader environments', { registry, catalog, references });
  assert.ok(envRes.recommendedLibraries.some(e => e.id === 'silverscreen'));
  assert.ok(envRes.matchedReferences.some(r => r.id === 'gokayfem-silverscreen-50envs'));

  const vfxRes = searchEcosystem('eteru lightning mist vfx', { registry, catalog, references });
  assert.ok(vfxRes.recommendedLibraries.some(e => e.id === 'eteru-threejs-vfx'));
  assert.ok(vfxRes.matchedReferences.some(r => r.id === 'sunnev-eteru-threejs-vfx'));
});


