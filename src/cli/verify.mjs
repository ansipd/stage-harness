import fs from 'node:fs/promises';
import path from 'node:path';
import { StageSession, ROOT } from '../node/session.mjs';
import { parseArgsFor, flagSoftware } from '../node/args.mjs';

const APPROVED_LICENSES = new Set(['MIT','Apache-2.0','CC0-1.0']);

async function verify(id, values) {
  const registry = JSON.parse(await fs.readFile(path.join(ROOT,'registry.json'),'utf8'));
  const definition = registry.adapters[id];
  if (!definition) throw new Error(`Unknown adapter '${id}'. Available: ${Object.keys(registry.adapters).join(', ')}`);
  if (!APPROVED_LICENSES.has(definition.license)) throw new Error(`${id}: license '${definition.license}' is not approved. Complete license review before mounting.`);
  if (!definition.module.startsWith('/adapters/')) throw new Error(`${id}: unsafe adapter import path.`);
  const binding = { id: 'verify-target', adapter: id, params: {} };
  if (id === 'glb-actor') binding.params = {
    url: 'assets/fixtures/rigged-cube.glb', targetHeightMeters: 1.25,
    waypoints: [[-0.8,0],[0.8,0.35]], speedMetersPerSec: 1.15,
  };
  if (id === 'weather') binding.params = { count: 200, areaMeters: 28, heightMeters: 16, mistCount: 5, seed: 71 };
  if (id === 'terrain') binding.params = { widthMeters: 40, depthMeters: 34, resolution: 24, seed: 61 };
  if (id === 'boiling-pot') binding.params = { seed: 1042, bubbleCount: 120, sulfurCount: 80, mineralCount: 50, steamCount: 8 };
  if (id === 'forest-oak') binding.params = { seed: 5221, heightMeters: 8.2, branchDepth: 3, leafClusters: 240, groveCount: 1, gardenGrass: 160, wildflowers: 28 };
  if (id === 'vfx-pack') binding.params = { preset: 'sunbeams_dust', areaMeters: 8, heightMeters: 6, particleCount: 100, shaftCount: 4 };
  if (id === 'heart-attack') binding.params = { seed: 9012, blockageStartSec: 0.25, fullClotSec: 0.9, rbcCount: 64, showRibcage: true };
  if (id === 'subsea-cable') binding.params = { seed: 7741, peelProgress: 0.72, pulseSpeed: 1.2, particleCount: 90 };
  for (const required of definition.requires || []) {
    if (required !== 'terrain') throw new Error(`No default scene provider has been reviewed for '${required}'.`);
  }
  const lookMap = {
    'boiling-pot': 'realistic_kitchen',
    'forest-oak': 'golden_hour',
    'vfx-pack': 'golden_hour',
    'heart-attack': 'studio_product',
    'subsea-cable': 'studio_product',
  };
  const shotMap = {
    'boiling-pot': [{ fromSec: 0, toSec: 1, from: { position: [0.92, 0.94, 1.48], target: [0, 0.36, 0], fov: 42 }, easing: 'linear' }],
    'forest-oak': [{ fromSec: 0, toSec: 1, from: { position: [8.4, 4.3, 16.2], target: [0, 4.2, 0], fov: 44 }, easing: 'linear' }],
    'vfx-pack': [{ fromSec: 0, toSec: 1, from: { position: [0, 3.0, 9.2], target: [0, 2.8, 0], fov: 46 }, easing: 'linear' }],
    'heart-attack': [{ fromSec: 0, toSec: 1, from: { position: [0.22, 1.38, 3.85], target: [0.02, 1.24, 0], fov: 40 }, easing: 'linear' }],
    'subsea-cable': [{ fromSec: 0, toSec: 1, from: { position: [3.8, 2.4, 8.4], target: [0.45, 0.9, 0], fov: 40 }, easing: 'linear' }],
  };
  const scene = {
    name: `verify-${id}`, fps: 24, durationSec: 1, quality: 'cpu_safe',
    look: lookMap[id] || 'realistic_day', mode: 'verify', seed: 38145483,
    modules: [binding],
    shots: shotMap[id] || [{ fromSec: 0, toSec: 1, from: { position: [4.6,3.2,6.5], target: [0,.65,0], fov: 45 }, easing: 'linear' }],
  };
  const session = await StageSession.open({ software: flagSoftware(values) });
  const report = { adapter: id, license: definition.license, checks: {}, metrics: {}, passed: false };
  try {
    const info = await session.loadSceneFromValue(scene, { quality: 'cpu_safe' });
    report.device = info.device;
    const beforePng = await session.snapshot('png');
    const before = await session.page.evaluate(() => window.stage.runner.baselineMemory || window.stage.memory());
    const first = await session.page.evaluate(() => window.stage.digest());
    const bounds = await session.page.evaluate(() => window.stage.bounds());
    let sane = bounds.length > 0;
    for (const entry of bounds) {
      sane &&= entry.normalized && [...entry.min,...entry.max,...entry.size].every(Number.isFinite);
      sane &&= Math.max(...entry.size) > 0 && Math.max(...entry.size) <= 5000;
    }
    report.checks.bounds = { passed: sane, entries: bounds };
    await session.seek(1);
    const afterPng = await session.snapshot('png');
    const after = await session.page.evaluate(() => window.stage.digest());
    let different = 0;
    for (let i = 0; i < Math.min(first.length,after.length); i++) if (first[i] !== after[i]) different++;
    report.checks.clock = { passed: different > 0, changedSampleBytes: different, totalSampleBytes: first.length };
    report.metrics.actorBefore = await session.page.evaluate(() => {
      const handle = window.stage.runner.modules[0]?.mounted;
      window.__resourceReader = handle?.debugResources;
      return handle?.debugResources?.() || null;
    });
    const disposed = await session.page.evaluate(async () => await window.stage.disposeModules());
    report.checks.dispose = {
      before, after: disposed,
      boneResources: await session.page.evaluate(() => window.__resourceReader?.() || null),
      geometriesRestored: before.geometries === disposed.geometries,
      texturesRestored: before.textures === disposed.textures,
      passed: before.geometries === disposed.geometries && before.textures === disposed.textures,
    };
    report.checks.zeroErrors = { passed: session.page.errors.length === 0, errors: session.page.errors };
    report.rafCalls = await session.page.evaluate(() => window.stage.rafCalls());
    report.checks.clock.rafCalls = report.rafCalls;
    report.checks.clock.passed &&= report.rafCalls === 0;
    report.metrics.textureTrace = await session.page.evaluate(() => window.stage.runner.textureTrace || []);
    report.metrics.textureUploads = await session.page.evaluate(() => window.stage.runner.textureUploads || []);
    report.passed = Object.values(report.checks).every(check => check.passed);
    report.metrics.device = info.device;
    report.metrics.quality = info.quality;
    const frameFolder = path.join(ROOT,'artifacts','verify',id);
    await fs.mkdir(frameFolder,{recursive:true});
    await fs.writeFile(path.join(frameFolder,'frame-0.png'), beforePng);
    await fs.writeFile(path.join(frameFolder,'frame-24.png'), afterPng);
  } catch (error) {
    report.error = error.stack || error.message;
    report.passed = false;
  } finally {
    await session.dispose();
  }
  const folder = path.join(ROOT,'artifacts','verify');
  await fs.mkdir(folder,{recursive:true});
  await fs.writeFile(path.join(folder,`${id}.json`),JSON.stringify(report,null,2));
  return report;
}

const { values, positionals } = parseArgsFor({});
const registryForAll = JSON.parse(await fs.readFile(path.join(ROOT, 'registry.json'), 'utf8'));
if (!positionals.length) {
  const results = [];
  for (const id of Object.keys(registryForAll.adapters)) { const result = await verify(id, values); results.push(result); }
  const summary = path.join(ROOT,'artifacts','verify','summary.json');
  await fs.writeFile(summary,JSON.stringify(results,null,2));
  console.log(JSON.stringify(results.map(result => ({ id:result.adapter, passed:result.passed, checks:result.checks })),null,2));
  if (results.some(result => !result.passed)) process.exitCode = 1;
} else {
  const result = await verify(positionals[0], values);
  console.log(JSON.stringify(result,null,2));
  if (!result.passed) process.exitCode = 1;
}
