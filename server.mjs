import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveHarness } from './src/core/server.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3000;
const host = '0.0.0.0';

const harness = await serveHarness(root, { host, port });
console.log(`stage-harness server listening on http://${host}:${port}`);

const shutdown = async () => {
  await harness.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
