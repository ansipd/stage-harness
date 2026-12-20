import fs from 'node:fs/promises';
import path from 'node:path';
import { StageSession, scenePath, safeStem } from '../node/session.mjs';
import { parseArgsFor, flagSoftware } from '../node/args.mjs';

async function main() {
  const { values, positionals } = parseArgsFor({ times: { type: 'string', default: '0' } });
  if (!positionals[0]) throw new Error('Usage: npm run preview <scene.json> -- --times 0,2,5 [--out artifacts/preview]');
  const file = scenePath(positionals[0]);
  const spec = JSON.parse(await fs.readFile(file, 'utf8'));
  const times = [...new Set(values.times.split(',').map(value => Number(value.trim())))];
  if (!times.length || times.some(time => !Number.isFinite(time) || time < 0 || Math.abs(time * 24 - Math.round(time * 24)) > 1e-7)) {
    throw new Error('All preview times must be nonnegative, exact 24 FPS frame times (e.g. 0,0.5,2).');
  }
  const folder = path.resolve(values.out || `artifacts/previews/${safeStem(spec.name || path.basename(file, '.json'))}`);
  await fs.mkdir(folder, { recursive: true });
  const session = await StageSession.open({ software: flagSoftware(values) });
  const report = { scene: path.basename(file), backend: null, frames: [] };
  try {
    const info = await session.loadScene(file, { quality: values.quality, fast: values.fast });
    report.backend = info.device;
    report.quality = info.quality;
    for (const time of times.sort((a, b) => a - b)) {
      const buffer = await session.seek(time);
      const filename = path.join(folder, `t${time.toFixed(3)}.png`);
      await fs.writeFile(filename, buffer);
      report.frames.push({ seconds: time, path: filename, bytes: buffer.length });
      console.log(`PREVIEW ${time.toFixed(3)}s ${filename}`);
    }
    const statsBeforeCleanup = await session.health();
    report.gpuMemory = statsBeforeCleanup.memory;
    report.errors = session.page.errors;
    if (report.errors.length) throw new Error(JSON.stringify(report.errors));
    await fs.writeFile(path.join(folder, 'preview-report.json'), JSON.stringify(report, null, 2));
  } finally { await session.dispose(); }
}
await main();
