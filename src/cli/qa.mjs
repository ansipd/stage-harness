import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseArgsFor } from '../node/args.mjs';
import { findFfmpeg } from '../core/platform.mjs';
import { analyzeRgbFrame, framePixelDelta } from '../core/qa-metrics.mjs';
import { validateCaptionSafeZones } from '../core/tts-timeline.mjs';

const exec = promisify(execFile);

async function probeImageSize(filePath) {
  const { stdout } = await exec(findFfmpeg('ffprobe'), [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height',
    '-of', 'csv=p=0:s=x', filePath,
  ]);
  const [w, h] = stdout.trim().split('x').map(Number);
  if (!w || !h) throw new Error(`Could not determine dimensions of ${filePath}`);
  return { width: w, height: h };
}

async function decodeToRgb(filePath, { width, height }) {
  const { stdout } = await exec(findFfmpeg('ffmpeg'), [
    '-hide_banner', '-loglevel', 'error',
    '-i', filePath,
    '-frames:v', '1',
    '-f', 'rawvideo',
    '-pix_fmt', 'rgb24',
    '-',
  ], { encoding: 'buffer', maxBuffer: width * height * 4 + 1024 });
  return stdout;
}

const { values, positionals } = parseArgsFor({
  ass: { type: 'string' },
  'min-shot-delta': { type: 'string', default: '3.0' },
  'out-json': { type: 'string' },
});

if (!positionals.length) {
  throw new Error('Usage: npm run qa -- <dir-of-pngs | image1.png image2.png ...> [--ass captions.ass] [--out-json qa-report.json]');
}

let files = [];
for (const target of positionals) {
  const resolved = path.resolve(target);
  const stat = await fs.stat(resolved);
  if (stat.isDirectory()) {
    const entries = await fs.readdir(resolved);
    files.push(...entries.filter(f => /\.(png|jpe?g|webp)$/i.test(f)).sort().map(f => path.join(resolved, f)));
  } else {
    files.push(resolved);
  }
}
if (!files.length) throw new Error('No image files found for QA analysis.');

const minDelta = Number(values['min-shot-delta']);
const results = [];
let prevRgb = null;
let prevSize = null;
let firstSize = null;

for (const file of files) {
  const size = await probeImageSize(file);
  if (!firstSize) firstSize = size;
  const rgb = await decodeToRgb(file, size);
  const report = analyzeRgbFrame(rgb, size.width, size.height);
  if (prevRgb && prevSize && prevSize.width === size.width && prevSize.height === size.height) {
    const delta = framePixelDelta(prevRgb, rgb);
    report.deltaFromPrev = delta;
    if (delta < minDelta) {
      report.defects.push({
        code: 'STATIC_CUT',
        severity: 'warn',
        message: `Pixel delta ${delta} from previous frame is below threshold (${minDelta}).`,
      });
    }
  }
  results.push({ file: path.relative(process.cwd(), file).replace(/\\/g, '/'), ...report });
  prevRgb = rgb;
  prevSize = size;
}

let captionSafeZones = null;
if (values.ass && firstSize) {
  const assText = await fs.readFile(path.resolve(values.ass), 'utf8');
  captionSafeZones = validateCaptionSafeZones(assText, firstSize);
}

const ok = results.every(r => r.ok) && (!captionSafeZones || captionSafeZones.ok);
const summary = {
  ok,
  framesChecked: results.length,
  errors: results.reduce((acc, r) => acc + r.defects.filter(d => d.severity === 'error').length, 0),
  warnings: results.reduce((acc, r) => acc + r.defects.filter(d => d.severity === 'warn').length, 0),
  captionSafeZones,
  frames: results,
};

if (values['out-json']) {
  await fs.mkdir(path.dirname(path.resolve(values['out-json'])), { recursive: true });
  await fs.writeFile(path.resolve(values['out-json']), JSON.stringify(summary, null, 2));
}
console.log(JSON.stringify(summary, null, 2));
if (!ok) process.exitCode = 1;
