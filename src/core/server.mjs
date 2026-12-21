import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav', '.mp4': 'video/mp4', '.bin': 'application/octet-stream',
};

/** Static server scoped to this harness. No directory browsing or outside paths. */
export async function serveHarness(root, { host = '127.0.0.1', port = 0 } = {}) {
  const absoluteRoot = path.resolve(root);
  const aliases = {
    '/': absoluteRoot,
    '/browser/': path.join(absoluteRoot, 'src/browser/'),
    '/core/': path.join(absoluteRoot, 'src/core/'),
    '/studio/': path.join(absoluteRoot, 'src/studio/'),
    '/adapters/': path.join(absoluteRoot, 'src/adapters/'),
    '/vendor/three/': path.join(absoluteRoot, 'node_modules/three/'),
  };
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      let file;
      if (pathname === '/') {
        file = path.join(absoluteRoot, 'src/browser/index.html');
      } else {
        for (const [prefix, directory] of Object.entries(aliases).sort((a,b)=>b[0].length-a[0].length)) {
          if (prefix === '/' || pathname.startsWith(prefix)) {
            file = path.resolve(directory, pathname.slice(prefix.length));
            if(prefix === '/') file = path.resolve(directory, '.' + pathname);
            if (pathname.endsWith('/')) file = path.join(file, 'index.html');
            break;
          }
        }
      }
      if (!file || (!file.startsWith(absoluteRoot + path.sep) && file !== absoluteRoot)) {
        if(process.env.STAGE_HTTP_DEBUG)console.error('HTTP_ROOT_BLOCK',JSON.stringify({pathname,absoluteRoot,file}));
        res.writeHead(403); res.end('Forbidden'); return;
      }
      const stat = await fsp.stat(file);
      if (!stat.isFile()) throw new Error('Not a file');
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Content-Length': stat.size, 'Cache-Control': 'no-store',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      });
      fs.createReadStream(file).pipe(res);
    } catch (error) {
      if(process.env.STAGE_HTTP_DEBUG)console.error('HTTP_FILE_ERROR',JSON.stringify({url:req.url,root:absoluteRoot,error:error.message}));
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end(`Not found: ${error.message}`);
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();
  return {
    server,
    url: `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${address.port}`,
    async close() { await new Promise(resolve => server.close(resolve)); },
  };
}
