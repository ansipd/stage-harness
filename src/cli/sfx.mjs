import fs from 'node:fs/promises';
import path from 'node:path';
import { scenePath } from '../node/session.mjs';
import { parseArgsFor } from '../node/args.mjs';
import { synthesizeSceneSfx } from '../node/sfx.mjs';
import { VALID_SFX_TYPES } from '../core/scene-schema.mjs';

const { values, positionals } = parseArgsFor({
  'list-types': { type: 'boolean', default: false },
});

if (values['list-types']) {
  console.log(JSON.stringify({ types: VALID_SFX_TYPES }, null, 2));
  process.exit(0);
}

if (!positionals[0]) {
  throw new Error('Usage: npm run sfx -- <scene.json> [--out path/to/sfx.wav] [--list-types]');
}

const file = scenePath(positionals[0]);
const spec = JSON.parse(await fs.readFile(file, 'utf8'));
if (!Array.isArray(spec.sfx) || spec.sfx.length === 0) {
  throw new Error(`Scene '${path.basename(file)}' has no 'sfx' cue array.`);
}
const result = await synthesizeSceneSfx(file, spec, { outPath: values.out || null });
console.log(JSON.stringify(result, null, 2));
