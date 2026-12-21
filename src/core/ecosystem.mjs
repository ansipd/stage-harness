/**
 * Pure, deterministic ecosystem discovery & adapter scaffolding helpers.
 * No network calls, no filesystem side effects — safe to unit-test directly.
 */

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'for', 'of', 'in', 'on', 'to', 'with', 'how',
  'what', 'why', 'is', 'are', 'make', 'create', 'show', 'video', '3d', 'real',
  'realistic', 'best', 'use', 'need', 'like', 'more', 'very',
]);

export function tokenizeQuery(query) {
  return String(query || '')
    .toLowerCase()
    .replace(/[^a-z0-9@/_-]+/g, ' ')
    .split(/\s+/)
    .map(t => t.trim())
    .filter(t => t.length >= 2 && !STOP_WORDS.has(t));
}

export function parseThreeMinor(versionOrRange) {
  const s = String(versionOrRange || '');
  const match = s.match(/0\.(\d{2,3})\./) || s.match(/\br(\d{2,3})\b/i);
  return match ? Number(match[1]) : null;
}

/**
 * Evaluate whether an npm package or catalog entry is safe to integrate
 * with stage-harness's pinned Three.js WebGL2 version (default 0.185.1).
 */
export function checkThreeCompat(meta = {}, pinnedVersion = '0.185.1') {
  const pinnedMinor = parseThreeMinor(pinnedVersion) ?? 185;
  const reasons = [];
  const hay = `${meta.name || ''} ${meta.description || meta.summary || ''} ${(meta.keywords || meta.tags || []).join(' ')}`.toLowerCase();
  const peerThree = meta.peerDependencies?.three || meta.threePeer || null;

  if (/\bwebgpu\b|\bwebgpurenderer\b/.test(hay) && !/\bwebgl\b/.test(hay)) {
    reasons.push('Targets WebGPU-only rendering; stage-harness runs WebGL2 + SwiftShader fallback.');
    return { status: 'incompatible', pinnedVersion, peerThree, reasons };
  }
  if (/\btsl\b/.test(hay) && /\bthree\/tsl\b|\bnode material\b|\bwebgpu\b/.test(hay)) {
    reasons.push('Depends on WebGPU/TSL node materials rather than WebGL2 shaders.');
    return { status: 'incompatible', pinnedVersion, peerThree, reasons };
  }

  if (peerThree) {
    const reqMinor = parseThreeMinor(peerThree);
    const hasGreaterOrEq = />=|>\s*0\.\d+/.test(peerThree) || /\^0\./.test(peerThree);
    if (reqMinor !== null && reqMinor > pinnedMinor && hasGreaterOrEq) {
      reasons.push(`Requires three '${peerThree}', newer than pinned ${pinnedVersion}.`);
      return { status: 'incompatible', pinnedVersion, peerThree, reasons };
    }
    if (reqMinor !== null && reqMinor < pinnedMinor - 25 && !/[>=^]/.test(peerThree)) {
      reasons.push(`Pinned to older three '${peerThree}' (may have deprecated APIs on ${pinnedVersion}).`);
      return { status: 'caution', pinnedVersion, peerThree, reasons };
    }
  }

  if (/\br18[6-9]\b|\br19\d\b|0\.18[6-9]\./.test(hay)) {
    reasons.push(`References Three.js newer than pinned ${pinnedVersion}.`);
    return { status: 'caution', pinnedVersion, peerThree, reasons };
  }

  return { status: 'compatible', pinnedVersion, peerThree, reasons: [] };
}

function scoreTokens(tokens, fields) {
  let score = 0;
  const matched = new Set();
  for (const token of tokens) {
    for (const [text, weight] of fields) {
      if (!text) continue;
      const lower = String(text).toLowerCase();
      if (lower === token) {
        score += weight * 2.2;
        matched.add(token);
      } else if (lower.includes(token)) {
        score += weight;
        matched.add(token);
      }
    }
  }
  return { score: Number(score.toFixed(2)), matched: [...matched] };
}

/**
 * Search both built-in registry.json adapters and curated catalog/libraries.json
 * entries so an AI agent always checks local modules first, then compatible external tools.
 */
export function searchEcosystem(query, { registry = { adapters: {} }, catalog = { entries: [] }, references = { references: [] } } = {}) {
  const tokens = tokenizeQuery(query);
  const builtInAdapters = [];
  for (const [id, def] of Object.entries(registry.adapters || {})) {
    const res = scoreTokens(tokens, [
      [id, 4],
      [(def.tags || []).join(' '), 3],
      [def.source || '', 1.8],
    ]);
    if (tokens.length === 0 || res.score > 0) {
      builtInAdapters.push({
        id,
        license: def.license,
        tags: def.tags || [],
        summary: def.source || '',
        score: res.score,
        matched: res.matched,
      });
    }
  }
  builtInAdapters.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

  const recommendedLibraries = [];
  const incompatibleWarnings = [];
  for (const entry of catalog.entries || []) {
    const res = scoreTokens(tokens, [
      [entry.id, 4],
      [entry.name, 3.2],
      [(entry.tags || []).join(' '), 3],
      [entry.summary || '', 1.5],
    ]);
    if (tokens.length === 0 || res.score > 0) {
      const item = { ...entry, score: res.score, matched: res.matched };
      if (entry.status === 'incompatible') incompatibleWarnings.push(item);
      else recommendedLibraries.push(item);
    }
  }
  recommendedLibraries.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  incompatibleWarnings.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

  const matchedReferences = [];
  for (const ref of references.references || []) {
    const res = scoreTokens(tokens, [
      [ref.id, 3],
      [ref.author, 3],
      [ref.category, 2.5],
      [(ref.tags || []).join(' '), 3],
      [ref.summary || '', 1.5],
    ]);
    if (tokens.length === 0 || res.score > 0) {
      matchedReferences.push({ ...ref, score: res.score, matched: res.matched });
    }
  }
  matchedReferences.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

  return {
    query,
    tokens,
    pinnedThreeVersion: catalog.pinnedThreeVersion || registry.threeVersion || '0.185.1',
    builtInAdapters,
    recommendedLibraries,
    incompatibleWarnings,
    matchedReferences,
  };
}

export function normalizeAdapterId(raw) {
  const id = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!id) throw new Error('Adapter id must contain alphanumeric characters.');
  return id;
}

export function buildRegistryEntry({
  id,
  description = 'Custom procedural or library-backed StageModule adapter.',
  tags = ['custom'],
  license = 'MIT',
  vramCostMiB = 12,
  npmPackage = null,
}) {
  const safeId = normalizeAdapterId(id);
  const srcNote = npmPackage ? `${description} (powered by ${npmPackage})` : description;
  return {
    module: `/adapters/${safeId}.mjs`,
    license,
    source: srcNote,
    tags: [...new Set(tags.map(t => String(t).trim().toLowerCase()).filter(Boolean))],
    vramCostMiB,
    paramsSchema: {
      type: 'object',
      properties: {
        seed: { type: 'integer', default: 1001, minimum: 0, maximum: 100000 },
        scale: { type: 'number', default: 1.0, minimum: 0.05, maximum: 50.0 },
      },
    },
  };
}

export function generateAdapterTemplate({
  id,
  description = 'Custom StageModule adapter.',
  npmPackage = null,
}) {
  const safeId = normalizeAdapterId(id);
  if (npmPackage && !/^(@[a-z0-9-]+\/)?[a-z0-9._-]+$/.test(npmPackage)) throw new Error(`Unsafe npm package identifier '${npmPackage}'.`);
  description = String(description).replaceAll('*/','').replace(/\r?\n/g, ' ');
  const importHint = npmPackage
    ? `// Optional external dependency (verify three@0.185.1 compatibility first):\n// import * as ExternalLib from '${npmPackage}';\n`
    : '';
  return `import * as THREE from 'three';
import { seededRandom, disposeHierarchy } from '../core/geometry.mjs';
${importHint}
/**
 * ${safeId}: ${description}
 * Contract: zero requestAnimationFrame, deterministic seek(seconds), full GPU dispose().
 */
export const paramsSchema = {
  type: 'object',
  properties: {
    seed: { type: 'integer', default: 1001, minimum: 0, maximum: 100000 },
    scale: { type: 'number', default: 1.0, minimum: 0.05, maximum: 50.0 },
  },
};

export default {
  async mount(ctx, params) {
    const rand = seededRandom(params.seed);
    const root = new THREE.Group();
    root.name = '${safeId}';

    // Replace with real procedural geometry, GLB loading, or library-backed objects.
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color().setHSL(rand(), 0.45, 0.52),
      roughness: 0.55,
      metalness: 0.08,
    });
    const hero = new THREE.Mesh(new THREE.IcosahedronGeometry(0.65, 2), mat);
    hero.position.y = 0.65;
    hero.castShadow = true;
    hero.receiveShadow = true;
    root.add(hero);

    root.scale.setScalar(params.scale);
    const normalized = ctx.addObject(root, params.id || '${safeId}', { centerXZ: true });

    function update(_dt, elapsed) {
      hero.rotation.y = elapsed * 0.6;
      hero.position.y = 0.65 + Math.sin(elapsed * 2.1) * 0.08;
    }

    update(0, 0);
    return {
      root: normalized,
      update,
      seek(seconds) { update(0, seconds); },
      dispose() {
        disposeHierarchy(normalized, { scene: ctx.scene });
        normalized.removeFromParent();
      },
    };
  },
};
`;
}
