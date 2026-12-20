import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgsFor } from '../node/args.mjs';
import { ROOT } from '../node/session.mjs';
import {
  searchEcosystem,
  checkThreeCompat,
  normalizeAdapterId,
  buildRegistryEntry,
  generateAdapterTemplate,
} from '../core/ecosystem.mjs';

const APPROVED_LICENSES = new Set(['MIT', 'Apache-2.0', 'CC0-1.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC']);

async function fetchJsonWithTimeout(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'stage-harness-discover/1.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function inspectNpmPackage(pkgName, pinnedThree) {
  const encoded = encodeURIComponent(pkgName);
  const data = await fetchJsonWithTimeout(`https://registry.npmjs.org/${encoded}`);
  const latestTag = data['dist-tags']?.latest;
  const latest = latestTag ? data.versions?.[latestTag] : null;
  if (!latest) throw new Error(`Could not resolve latest version for '${pkgName}'.`);
  const compat = checkThreeCompat({
    name: latest.name,
    description: latest.description,
    keywords: latest.keywords,
    peerDependencies: latest.peerDependencies,
  }, pinnedThree);
  return {
    package: latest.name,
    version: latest.version,
    license: latest.license || 'UNKNOWN',
    licenseApproved: APPROVED_LICENSES.has(String(latest.license || '')),
    description: latest.description || '',
    homepage: latest.homepage || null,
    peerDependencies: latest.peerDependencies || {},
    compatibility: compat,
  };
}

async function liveSearch(query, pinnedThree) {
  const out = { npm: [], github: [], polyhaven: [] };
  const q = encodeURIComponent(`three ${query}`);

  const results = await Promise.allSettled([
    fetchJsonWithTimeout(`https://registry.npmjs.org/-/v1/search?text=${q}&size=6`),
    fetchJsonWithTimeout(`https://api.github.com/search/repositories?q=${encodeURIComponent(`${query} threejs`)}&sort=stars&per_page=5`),
    fetchJsonWithTimeout(`https://api.polyhaven.com/assets?t=all`),
  ]);

  if (results[0].status === 'fulfilled') {
    out.npm = (results[0].value.objects || []).map(o => {
      const p = o.package;
      return {
        package: p.name,
        version: p.version,
        description: p.description || '',
        url: p.links?.npm || null,
        compatibility: checkThreeCompat({ name: p.name, description: p.description, keywords: p.keywords }, pinnedThree),
      };
    });
  } else {
    out.npmError = results[0].reason?.message || 'npm search unavailable';
  }

  if (results[1].status === 'fulfilled') {
    out.github = (results[1].value.items || []).map(r => ({
      repo: r.full_name,
      stars: r.stargazers_count,
      license: r.license?.spdx_id || 'UNKNOWN',
      description: r.description || '',
      url: r.html_url,
      compatibility: checkThreeCompat({ name: r.name, description: r.description, keywords: r.topics || [] }, pinnedThree),
    }));
  } else {
    out.githubError = results[1].reason?.message || 'GitHub search unavailable';
  }

  if (results[2].status === 'fulfilled') {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = [];
    for (const [id, info] of Object.entries(results[2].value || {})) {
      const hay = `${id} ${info.name || ''} ${(info.categories || []).join(' ')} ${(info.tags || []).join(' ')}`.toLowerCase();
      if (terms.some(t => t.length >= 3 && hay.includes(t))) {
        hits.push({
          id,
          name: info.name,
          type: info.type === 0 ? 'hdris' : info.type === 1 ? 'textures' : 'models',
          downloads: info.download_count || 0,
          license: 'CC0-1.0',
        });
      }
    }
    hits.sort((a, b) => b.downloads - a.downloads);
    out.polyhaven = hits.slice(0, 6);
  } else {
    out.polyhavenError = results[2].reason?.message || 'Poly Haven unavailable';
  }

  return out;
}

function pickPolyhavenFile(filesJson, assetType, res) {
  if (assetType === 'hdris') {
    const bucket = filesJson?.hdri?.[res] || filesJson?.hdri?.['1k'] || Object.values(filesJson?.hdri || {})[0];
    return bucket?.hdr?.url || bucket?.exr?.url || null;
  }
  if (assetType === 'models') {
    const bucket = filesJson?.gltf?.[res] || filesJson?.gltf?.['1k'] || Object.values(filesJson?.gltf || {})[0];
    return bucket?.gltf?.url || null;
  }
  // textures: grab Diffuse / Color map
  const diff = filesJson?.Diffuse || filesJson?.Color || filesJson?.albedo;
  const bucket = diff?.[res] || diff?.['1k'] || (diff ? Object.values(diff)[0] : null);
  return bucket?.jpg?.url || bucket?.png?.url || null;
}

async function fetchPolyhavenAsset(assetId, assetType = 'hdris', res = '1k') {
  const safeId = assetId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!['hdris', 'textures', 'models'].includes(assetType)) {
    throw new Error(`--type must be hdris, textures, or models (got '${assetType}').`);
  }
  const filesJson = await fetchJsonWithTimeout(`https://api.polyhaven.com/files/${safeId}`, 12000);
  const url = pickPolyhavenFile(filesJson, assetType, res);
  if (!url) throw new Error(`No downloadable ${res} file found for Poly Haven '${safeId}' (${assetType}).`);

  const targetDir = path.join(ROOT, 'assets', 'polyhaven', assetType, safeId);
  await fs.mkdir(targetDir, { recursive: true });
  const ext = path.extname(new URL(url).pathname) || '.bin';
  const filePath = path.join(targetDir, `${safeId}${ext}`);
  const resp = await fetch(url, { headers: { 'User-Agent': 'stage-harness-discover/1.0' } });
  if (!resp.ok) throw new Error(`Download failed: HTTP ${resp.status} for ${url}`);
  const buf = Buffer.from(await resp.arrayBuffer());
  await fs.writeFile(filePath, buf);

  // If GLTF has relative sidecar buffers/textures, download them alongside.
  let sidecars = 0;
  if (ext === '.gltf') {
    const bucket = filesJson?.gltf?.[res] || filesJson?.gltf?.['1k'];
    const includeMap = bucket?.gltf?.include || {};
    for (const [relPath, meta] of Object.entries(includeMap)) {
      if (!meta?.url || relPath.includes('..')) continue;
      const dest = path.join(targetDir, relPath);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      const sResp = await fetch(meta.url, { headers: { 'User-Agent': 'stage-harness-discover/1.0' } });
      if (sResp.ok) {
        await fs.writeFile(dest, Buffer.from(await sResp.arrayBuffer()));
        sidecars++;
      }
    }
  }

  await fs.writeFile(path.join(targetDir, 'LICENSE.json'), JSON.stringify({
    source: 'Poly Haven',
    assetId: safeId,
    type: assetType,
    license: 'CC0-1.0',
    url,
    downloadedAt: new Date().toISOString(),
  }, null, 2));

  return {
    assetId: safeId,
    type: assetType,
    license: 'CC0-1.0',
    file: path.relative(ROOT, filePath).replace(/\\/g, '/'),
    bytes: buf.length,
    sidecars,
    usageHint: assetType === 'hdris'
      ? `Set lookOptions.envUrl = "${path.relative(ROOT, filePath).replace(/\\/g, '/')}"`
      : assetType === 'models'
        ? `Mount in glb-actor with params.url = "${path.relative(ROOT, filePath).replace(/\\/g, '/')}"`
        : `Load via THREE.TextureLoader inside an adapter`,
  };
}

async function main() {
  const registryPath = path.join(ROOT, 'registry.json');
  const catalogPath = path.join(ROOT, 'catalog', 'libraries.json');
  const referencesPath = path.join(ROOT, 'catalog', 'references.json');
  const registry = JSON.parse(await fs.readFile(registryPath, 'utf8'));
  const catalog = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
  let references = { references: [] };
  try { references = JSON.parse(await fs.readFile(referencesPath, 'utf8')); } catch {}
  const pinnedThree = catalog.pinnedThreeVersion || registry.threeVersion || '0.185.1';

  const { values, positionals } = parseArgsFor({
    live: { type: 'boolean' },
    references: { type: 'boolean' },
    'inspect-npm': { type: 'string' },
    'fetch-polyhaven': { type: 'string' },
    type: { type: 'string' },
    res: { type: 'string' },
    scaffold: { type: 'string' },
    desc: { type: 'string' },
    npm: { type: 'string' },
    tags: { type: 'string' },
    register: { type: 'boolean' },
  });

  if (values.references) {
    console.log(JSON.stringify(references, null, 2));
    return;
  }

  if (values['inspect-npm']) {
    const info = await inspectNpmPackage(values['inspect-npm'], pinnedThree);
    console.log(JSON.stringify(info, null, 2));
    return;
  }

  if (values['fetch-polyhaven']) {
    const res = await fetchPolyhavenAsset(values['fetch-polyhaven'], values.type || 'hdris', values.res || '1k');
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (values.scaffold) {
    const id = normalizeAdapterId(values.scaffold);
    const outFile = path.join(ROOT, 'src', 'adapters', `${id}.mjs`);
    let exists = false;
    try { await fs.access(outFile); exists = true; } catch {}
    if (exists) throw new Error(`Adapter file already exists: src/adapters/${id}.mjs`);

    const code = generateAdapterTemplate({
      id,
      description: values.desc || `Custom ${id} adapter.`,
      npmPackage: values.npm || null,
    });
    await fs.writeFile(outFile, code, 'utf8');

    let registered = false;
    if (values.register) {
      registry.adapters[id] = buildRegistryEntry({
        id,
        description: values.desc || `Custom ${id} adapter.`,
        tags: values.tags ? values.tags.split(',') : [id, 'custom'],
        npmPackage: values.npm || null,
      });
      await fs.writeFile(registryPath, `${JSON.stringify(registry, null, 2)}\n`, 'utf8');
      registered = true;
    }

    console.log(JSON.stringify({
      created: `src/adapters/${id}.mjs`,
      registered,
      nextStep: registered
        ? `npm run verify -- ${id} --software`
        : `Add '${id}' to registry.json (or re-run with --register), then run: npm run verify -- ${id} --software`,
    }, null, 2));
    return;
  }

  const query = positionals.join(' ').trim();
  const report = searchEcosystem(query, { registry, catalog, references });
  if (values.live && query) {
    report.live = await liveSearch(query, pinnedThree);
  }
  console.log(JSON.stringify(report, null, 2));
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
