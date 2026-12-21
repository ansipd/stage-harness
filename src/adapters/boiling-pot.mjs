import * as THREE from 'three';
import { disposeHierarchy } from '../core/geometry.mjs';
import { createTessellatedWater, createPhysicalWaterMaterial, createPhysicalPotMaterial, enhanceAluminumShader, colorForBurnerGeometry } from '../studio/pot-realism.mjs';
import { resolveStainTimeline } from '../studio/lesson-clock.mjs';
import { computeTimelineState } from './boiling-pot-math.mjs';

export const paramsSchema = {
  type: 'object',
  properties: {
    seed: { type: 'integer', default: 1042, minimum: 0, maximum: 100000 },
    mode: { type: 'string', default: 'sulfur-reaction', enum: ['sulfur-reaction', 'burner-soot'] },
    modelScale: { type: 'number', default: 1, minimum: 0.1, maximum: 4 },
    physicalWater: { type: 'boolean', default: false },
    realisticLighting: { type: 'boolean', default: false },
    extendedEnvironment: { type: 'boolean', default: false },
    showDiagramParticles: { type: 'boolean', default: true },
    showLemon: { type: 'boolean', default: true },
    bubbleCount: { type: 'integer', default: 220, minimum: 40, maximum: 400 },
    sulfurCount: { type: 'integer', default: 140, minimum: 20, maximum: 300 },
    mineralCount: { type: 'integer', default: 90, minimum: 10, maximum: 200 },
    steamCount: { type: 'integer', default: 16, minimum: 0, maximum: 30 },
  },
};

// Shared scratch helpers (zero GC allocations inside update loop)
const _obj = new THREE.Object3D();
const _vec = new THREE.Vector3();

// Geometric constants (metres, Y-up, symmetric around X=0, Z=0)
const COUNTER_TOP_Y = 0.06;
const STOVE_TOP_Y = 0.092;
const POT_BASE_Y = 0.195;
const POT_HEIGHT = 0.42;
const POT_TOP_Y = POT_BASE_Y + POT_HEIGHT; // 0.615
const POT_INNER_BOTTOM_Y = POT_BASE_Y + 0.024; // 0.219
const R_IN = 0.455;
const R_OUT = 0.484;
const WATER_Y = POT_BASE_Y + 0.312; // 0.507
const CUT_HALF_ANGLE = Math.PI * 0.36; // front 130° slice opens cleanly toward +Z

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { canvas: c, ctx: c.getContext('2d') };
}

function makeBrushedMetalTextures(seeded) {
  const size = 512;
  const colorC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);
  const bumpC = makeCanvas(size, size);

  colorC.ctx.fillStyle = '#d3dae2';
  colorC.ctx.fillRect(0, 0, size, size);
  roughC.ctx.fillStyle = '#404040';
  roughC.ctx.fillRect(0, 0, size, size);
  bumpC.ctx.fillStyle = '#808080';
  bumpC.ctx.fillRect(0, 0, size, size);

  // Ultra-fine anisotropic horizontal lathe brush grain (no coarse zebra banding)
  for (let y = 0; y < size; y++) {
    const base = seeded();
    const shade = Math.round(186 + (base - 0.5) * 14 + Math.sin(y * 1.1) * 2.5);
    colorC.ctx.fillStyle = `rgb(${shade},${shade + 3},${shade + 7})`;
    colorC.ctx.fillRect(0, y, size, 1);

    const rVal = Math.round(58 + base * 22);
    roughC.ctx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
    roughC.ctx.fillRect(0, y, size, 1);

    const bVal = Math.round(122 + base * 16);
    bumpC.ctx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bumpC.ctx.fillRect(0, y, size, 1);
  }
  // Fine horizontal micro-streaks
  for (let i = 0; i < 1100; i++) {
    const y = seeded() * size;
    const x = seeded() * size;
    const len = 40 + seeded() * 160;
    const alpha = 0.025 + seeded() * 0.045;
    const bright = seeded() > 0.5 ? 245 : 140;
    colorC.ctx.fillStyle = `rgba(${bright},${bright},${bright},${alpha})`;
    colorC.ctx.fillRect(x, y, len, 1);
    bumpC.ctx.fillStyle = `rgba(${bright},${bright},${bright},${alpha * 1.1})`;
    bumpC.ctx.fillRect(x, y, len, 1);
  }

  const map = new THREE.CanvasTexture(colorC.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 1.5);

  const roughnessMap = new THREE.CanvasTexture(roughC.canvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 1.5);

  const bumpMap = new THREE.CanvasTexture(bumpC.canvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 1.5);

  return { map, roughnessMap, bumpMap };
}

function makeCounterTextures(seeded) {
  const size = 256;
  const c = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  c.ctx.fillStyle = '#26292e';
  c.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#7e7e7e';
  b.ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 2400; i++) {
    const x = seeded() * size;
    const y = seeded() * size;
    const r = 0.8 + seeded() * 2.8;
    const v = Math.round(28 + seeded() * 38);
    c.ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},${0.25 + seeded() * 0.35})`;
    c.ctx.beginPath();
    c.ctx.arc(x, y, r, 0, Math.PI * 2);
    c.ctx.fill();
    const bv = Math.round(90 + seeded() * 75);
    b.ctx.fillStyle = `rgba(${bv},${bv},${bv},0.28)`;
    b.ctx.beginPath();
    b.ctx.arc(x, y, r * 0.8, 0, Math.PI * 2);
    b.ctx.fill();
  }
  const map = new THREE.CanvasTexture(c.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 3);
  const bumpMap = new THREE.CanvasTexture(b.canvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 3);
  return { map, bumpMap };
}

function makeTileTextures() {
  const size = 256;
  const c = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  c.ctx.fillStyle = '#1b1f25';
  c.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#404040';
  b.ctx.fillRect(0, 0, size, size);

  const rows = 4, cols = 2;
  const rh = size / rows, cw = size / cols;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x = col * cw + offset;
      const y = r * rh;
      const tone = 44 + ((r * 7 + col * 3) & 7);
      const grad = c.ctx.createLinearGradient(x, y, x, y + rh);
      grad.addColorStop(0, `rgb(${tone + 6},${tone + 8},${tone + 12})`);
      grad.addColorStop(1, `rgb(${tone - 4},${tone - 3},${tone})`);
      c.ctx.fillStyle = grad;
      c.ctx.fillRect(x + 3, y + 3, cw - 6, rh - 6);
      b.ctx.fillStyle = '#b8b8b8';
      b.ctx.fillRect(x + 3, y + 3, cw - 6, rh - 6);
    }
  }
  const map = new THREE.CanvasTexture(c.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 2.5);
  const bumpMap = new THREE.CanvasTexture(b.canvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(4, 2.5);
  return { map, bumpMap };
}

function makeEggTextures(seeded, tint = [245, 232, 214]) {
  const size = 256;
  const c = makeCanvas(size, size);
  const b = makeCanvas(size, size);
  const [tr, tg, tb] = tint;
  c.ctx.fillStyle = `rgb(${tr},${tg},${tb})`;
  c.ctx.fillRect(0, 0, size, size);
  b.ctx.fillStyle = '#808080';
  b.ctx.fillRect(0, 0, size, size);

  // Subtle matte pore mottling & tiny natural speckles
  for (let i = 0; i < 1200; i++) {
    const x = seeded() * size;
    const y = seeded() * size;
    const r = 0.6 + seeded() * 2.2;
    const delta = (seeded() - 0.5) * 20;
    c.ctx.fillStyle = `rgba(${Math.round(tr + delta)},${Math.round(tg + delta)},${Math.round(tb + delta)},0.35)`;
    c.ctx.beginPath();
    c.ctx.arc(x, y, r, 0, Math.PI * 2);
    c.ctx.fill();
    const bv = Math.round(115 + (seeded() - 0.5) * 50);
    b.ctx.fillStyle = `rgba(${bv},${bv},${bv},0.45)`;
    b.ctx.beginPath();
    b.ctx.arc(x, y, r * 0.7, 0, Math.PI * 2);
    b.ctx.fill();
  }
  for (let i = 0; i < 55; i++) {
    const x = seeded() * size;
    const y = seeded() * size;
    c.ctx.fillStyle = `rgba(178,142,108,${0.18 + seeded() * 0.25})`;
    c.ctx.beginPath();
    c.ctx.arc(x, y, 0.8 + seeded() * 1.4, 0, Math.PI * 2);
    c.ctx.fill();
  }
  const map = new THREE.CanvasTexture(c.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(b.canvas);
  return { map, bumpMap };
}

function makeLemonTextures(seeded) {
  const size = 512;
  const face = makeCanvas(size, size);
  const cx = size / 2, cy = size / 2;
  // White inner pith backing
  face.ctx.fillStyle = '#f4f0dc';
  face.ctx.fillRect(0, 0, size, size);

  // Outer rich yellow peel ring
  face.ctx.fillStyle = '#e5a800';
  face.ctx.beginPath();
  face.ctx.arc(cx, cy, size * 0.495, 0, Math.PI * 2);
  face.ctx.fill();

  // White pith ring
  face.ctx.fillStyle = '#efe9d1';
  face.ctx.beginPath();
  face.ctx.arc(cx, cy, size * 0.44, 0, Math.PI * 2);
  face.ctx.fill();

  // 10 crisp rich citrus segments with juicy vesicles
  const segments = 10;
  const segInner = size * 0.068;
  const segOuter = size * 0.392;
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2 + 0.05;
    const a1 = ((i + 1) / segments) * Math.PI * 2 - 0.05;
    const mid = (a0 + a1) * 0.5;
    const grad = face.ctx.createRadialGradient(
      cx + Math.cos(mid) * segInner, cy + Math.sin(mid) * segInner, 6,
      cx + Math.cos(mid) * (segOuter * 0.65), cy + Math.sin(mid) * (segOuter * 0.65), segOuter * 0.6,
    );
    grad.addColorStop(0, '#ffe354');
    grad.addColorStop(0.55, '#f2b800');
    grad.addColorStop(1, '#c98800');
    face.ctx.fillStyle = grad;
    face.ctx.beginPath();
    face.ctx.moveTo(cx + Math.cos(a0) * segInner, cy + Math.sin(a0) * segInner);
    face.ctx.arc(cx, cy, segOuter, a0, a1);
    face.ctx.arc(cx, cy, segInner, a1, a0, true);
    face.ctx.closePath();
    face.ctx.fill();

    // Subtle teardrop juice vesicles inside segment
    for (let v = 0; v < 30; v++) {
      const rr = segInner + 14 + seeded() * (segOuter - segInner - 26);
      const aa = a0 + 0.03 + seeded() * (a1 - a0 - 0.06);
      const px = cx + Math.cos(aa) * rr;
      const py = cy + Math.sin(aa) * rr;
      face.ctx.fillStyle = seeded() > 0.4 ? 'rgba(255,235,120,0.42)' : 'rgba(180,115,0,0.34)';
      face.ctx.beginPath();
      face.ctx.ellipse(px, py, 6 + seeded() * 7, 2.5 + seeded() * 2.5, aa, 0, Math.PI * 2);
      face.ctx.fill();
    }
  }

  // Soft white star center
  face.ctx.fillStyle = '#f8f5ea';
  face.ctx.beginPath();
  face.ctx.arc(cx, cy, size * 0.055, 0, Math.PI * 2);
  face.ctx.fill();

  // Two cute tiny teardrop seeds
  for (const angle of [0.85, 3.65]) {
    const sx = cx + Math.cos(angle) * size * 0.14;
    const sy = cy + Math.sin(angle) * size * 0.14;
    face.ctx.fillStyle = '#e7d5a8';
    face.ctx.beginPath();
    face.ctx.ellipse(sx, sy, 10, 5.5, angle, 0, Math.PI * 2);
    face.ctx.fill();
  }

  const faceMap = new THREE.CanvasTexture(face.canvas);
  faceMap.colorSpace = THREE.SRGBColorSpace;

  // Lemon rind dimple bump texture
  const rind = makeCanvas(256, 64);
  rind.ctx.fillStyle = '#808080';
  rind.ctx.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 650; i++) {
    const x = seeded() * 256;
    const y = seeded() * 64;
    const r = 1.2 + seeded() * 1.8;
    rind.ctx.fillStyle = 'rgba(55,55,55,0.55)';
    rind.ctx.beginPath();
    rind.ctx.arc(x, y, r, 0, Math.PI * 2);
    rind.ctx.fill();
  }
  const rindBump = new THREE.CanvasTexture(rind.canvas);
  rindBump.wrapS = rindBump.wrapT = THREE.RepeatWrapping;
  rindBump.repeat.set(3, 1);

  return { faceMap, rindBump };
}

function makeSteamTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, 'rgba(245,250,255,0.42)');
  grad.addColorStop(0.42, 'rgba(222,232,242,0.18)');
  grad.addColorStop(0.75, 'rgba(195,212,226,0.05)');
  grad.addColorStop(1, 'rgba(180,200,220,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGlowSpriteTexture(innerColor, midColor) {
  const { canvas, ctx } = makeCanvas(64, 64);
  const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.45, midColor);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPotLatheProfile() {
  // Thick-walled hollow aluminum pot cross-section (bottom at local y=0, top rim at y=POT_HEIGHT)
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(R_OUT - 0.04, 0.0),
    new THREE.Vector2(R_OUT - 0.015, 0.01),
    new THREE.Vector2(R_OUT, 0.04),
    new THREE.Vector2(R_OUT, POT_HEIGHT - 0.025),
    new THREE.Vector2(R_OUT + 0.032, POT_HEIGHT - 0.008),
    new THREE.Vector2(R_OUT + 0.03, POT_HEIGHT + 0.005),
    new THREE.Vector2(R_IN + 0.015, POT_HEIGHT + 0.002),
    new THREE.Vector2(R_IN, POT_HEIGHT - 0.018),
    new THREE.Vector2(R_IN, 0.055),
    new THREE.Vector2(R_IN - 0.02, 0.032),
    new THREE.Vector2(R_IN - 0.05, 0.024),
    new THREE.Vector2(0.0, 0.024),
  ];
  return pts;
}

function createPotCapGeometry() {
  // Solid cross-section face matching the exact lathe profile (lying in the XY plane, extruded? no, flat ShapeGeometry)
  const shape = new THREE.Shape();
  const pts = createPotLatheProfile();
  shape.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i].x, pts[i].y);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

function createEggLathePoints(scale = 1, arcOffset = 0) {
  const pts = [];
  const steps = 20;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; // 0 = bottom, 1 = top
    const angle = Math.PI * t;
    const y = -Math.cos(angle) * 0.088 * scale;
    // Slightly narrower toward the top pole, fuller toward bottom
    const asym = 1.0 - 0.16 * (t - 0.35);
    const r = Math.max(0, Math.sin(angle) * 0.064 * asym * scale + arcOffset);
    pts.push(new THREE.Vector2(r, y));
  }
  return pts;
}

function createOxidationAluminumMaterial(textures, shaderUniforms) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.map,
    roughnessMap: textures.roughnessMap,
    bumpMap: textures.bumpMap,
    bumpScale: 0.0022,
    metalness: 0.94,
    roughness: 0.25,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = shader => {
    shader.uniforms.uOxidation = shaderUniforms.uOxidation;
    shader.uniforms.uCleanWipe = shaderUniforms.uCleanWipe;
    shader.uniforms.uTime = shaderUniforms.uTime;
    shader.uniforms.uImpact = shaderUniforms.uImpact;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vPotLocal;
        varying vec3 vPotNormalLocal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPotLocal = position;
        vPotNormalLocal = normal;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uOxidation;
        uniform float uCleanWipe;
        uniform float uTime;
        uniform float uImpact;
        varying vec3 vPotLocal;
        varying vec3 vPotNormalLocal;

        float potHash(vec2 p) {
          return fract(sin(dot(p, vec2(12.9898, 78.233))) * 437.5453);
        }
        float potNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(potHash(i), potHash(i + vec2(1.0, 0.0)), u.x),
            mix(potHash(i + vec2(0.0, 1.0)), potHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float potFbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int k = 0; k < 3; k++) {
            v += a * potNoise(p);
            p *= 2.03;
            a *= 0.5;
          }
          return v;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float rLen = length(vPotLocal.xz);
        float isInner = smoothstep(0.470, 0.456, rLen) * step(0.015, vPotLocal.y) * smoothstep(0.418, 0.382, vPotLocal.y);
        float angle = atan(vPotLocal.z, vPotLocal.x);
        vec2 nCoord = vec2(angle * 4.2, vPotLocal.y * 12.0);
        float n = potFbm(nCoord);
        float fine = potNoise(nCoord * 3.6);

        // Darkening climbs organically from lower waterline upward across inner metal wall
        float heightBias = smoothstep(0.39, 0.04, vPotLocal.y) * 0.42;
        float spreadScore = uOxidation * 1.65 - (1.0 - n) * 0.90 - (1.0 - heightBias) * 0.14;
        float patina = isInner * smoothstep(-0.02, 0.24, spreadScore);

        // Active reaction sulfide edge shimmer during Shot 3
        float activeEdge = isInner * smoothstep(0.0, 0.08, spreadScore) * (1.0 - smoothstep(0.08, 0.20, spreadScore));
        float pulse = 0.5 + 0.5 * sin(uTime * 5.2 + n * 10.0);

        // Clean acid wipe expands radially outward & upward from the lemon splash zone
        float wipeDist = length(vec2(vPotLocal.x, vPotLocal.z)) * 0.92 + (1.0 - vPotLocal.y * 1.6) * 0.32;
        float wipeFront = uCleanWipe * 1.55 - 0.16;
        float wiped = smoothstep(wipeFront + 0.10, wipeFront - 0.04, wipeDist + (fine - 0.5) * 0.10);
        float wipeEdge = smoothstep(0.0, 0.07, wipeFront - wipeDist) * (1.0 - smoothstep(0.07, 0.16, wipeFront - wipeDist)) * step(0.01, uCleanWipe) * step(uCleanWipe, 0.99);

        float finalPatina = patina * (1.0 - wiped);
        vec3 oxideColor = mix(vec3(0.008, 0.010, 0.014), vec3(0.038, 0.042, 0.050), fine * 0.65);
        diffuseColor.rgb = mix(diffuseColor.rgb, oxideColor, finalPatina * 0.98);

        // Vivid amber-bronze sulfide glow right along the advancing reaction front
        vec3 rimTint = mix(vec3(0.55, 0.36, 0.05), vec3(0.98, 0.76, 0.12), uImpact);
        diffuseColor.rgb += rimTint * activeEdge * (0.42 + 0.48 * pulse) * uImpact * (1.0 - wiped);

        // Bright fizzing silver-citric edge during lemon acid cleaning reveal
        diffuseColor.rgb += vec3(0.88, 0.96, 0.72) * wipeEdge * isInner * 0.85;

        // Pass factor for roughness & metalness chunks below
        float oxFactor = finalPatina;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.24, 0.88, oxFactor);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        metalnessFactor = mix(0.95, 0.06, oxFactor);`,
      );
  };
  mat.customProgramCacheKey = () => 'aluminum-oxidation-v1';
  return mat;
}

export default {
  mount(ctx, params) {
    const seeded = ctx.seededRandom(ctx.sceneSeed + (params.seed ?? 1042));
    const root = new THREE.Group();
    root.name = 'Boiling eggs aluminum pot scene';

    // Shared uniforms for the dynamic PBR oxidation shader
    const potUniforms = {
      uOxidation: { value: 0 },
      uCleanWipe: { value: 0 },
      uTime: { value: 0 },
      uImpact: { value: 0 },
      uSoot: { value: 0 },
      uSootEnabled: { value: params.mode === 'burner-soot' ? 1 : 0 },
    };

    // Procedural texture sets
    const metalTex = makeBrushedMetalTextures(seeded);
    const counterTex = makeCounterTextures(seeded);
    const tileTex = makeTileTextures();
    const eggTex1 = makeEggTextures(seeded, [246, 232, 212]);
    const eggTex2 = makeEggTextures(seeded, [240, 224, 204]);
    const eggTex3 = makeEggTextures(seeded, [249, 236, 220]);
    const lemonTex = makeLemonTextures(seeded);
    const steamTex = makeSteamTexture();
    const yellowGlowTex = makeGlowSpriteTexture('rgba(255,214,32,0.95)', 'rgba(255,152,0,0.42)');
    const whiteGlowTex = makeGlowSpriteTexture('rgba(160,232,255,0.85)', 'rgba(60,175,255,0.28)');

    // ---------------------------------------------------------
    // 1. Kitchen Countertop, Gas Stovetop & Tile Backsplash
    // ---------------------------------------------------------
    const kitchenGroup = new THREE.Group();
    kitchenGroup.name = 'Kitchen stove environment';
    const counterGeo = new THREE.BoxGeometry(3.2, COUNTER_TOP_Y, 2.8);
    const counterMat = new THREE.MeshStandardMaterial({
      map: counterTex.map,
      bumpMap: counterTex.bumpMap,
      bumpScale: 0.004,
      roughness: 0.56,
      metalness: 0.12,
    });
    const counterMesh = new THREE.Mesh(counterGeo, counterMat);
    counterMesh.position.set(0, COUNTER_TOP_Y * 0.5, 0);
    counterMesh.receiveShadow = true;
    kitchenGroup.add(counterMesh);

    // Subtle dark satin gas stovetop deck
    const stoveMat = new THREE.MeshStandardMaterial({
      color: 0x1a1e24,
      roughness: 0.34,
      metalness: 0.72,
    });
    const stoveDeck = new THREE.Mesh(new THREE.BoxGeometry(1.9, STOVE_TOP_Y - COUNTER_TOP_Y, 1.7), stoveMat);
    stoveDeck.position.set(0, COUNTER_TOP_Y + (STOVE_TOP_Y - COUNTER_TOP_Y) * 0.5, 0);
    stoveDeck.receiveShadow = true;
    kitchenGroup.add(stoveDeck);

    // Brushed stainless trim bezel around stovetop front edge
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xbac3cd,
      roughness: 0.28,
      metalness: 0.9,
    });
    const frontTrim = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.016, 0.03), trimMat);
    frontTrim.position.set(0, STOVE_TOP_Y - 0.008, 0.85);
    kitchenGroup.add(frontTrim);

    // Control knob on stovetop front corner
    const knobBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.062, 0.025, 24), stoveMat);
    knobBase.position.set(0.68, STOVE_TOP_Y + 0.012, 0.68);
    kitchenGroup.add(knobBase);
    const knobHandle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.03, 0.088), trimMat);
    knobHandle.position.set(0.68, STOVE_TOP_Y + 0.03, 0.68);
    knobHandle.rotation.y = 0.75;
    kitchenGroup.add(knobHandle);

    // Back wall tile backsplash (kept within symmetric Z extent)
    const wallMat = new THREE.MeshStandardMaterial({
      map: tileTex.map,
      bumpMap: tileTex.bumpMap,
      bumpScale: 0.008,
      roughness: 0.48,
      metalness: 0.08,
    });
    const backsplash = new THREE.Mesh(new THREE.BoxGeometry(params.extendedEnvironment ? 8 : 3.2, params.extendedEnvironment ? 3.5 : 1.9, 0.06), wallMat);
    backsplash.position.set(0, COUNTER_TOP_Y + (params.extendedEnvironment ? 1.75 : 0.95), -1.36);
    backsplash.receiveShadow = true;
    tileTex.map.repeat.set(params.extendedEnvironment ? 10 : 4, params.extendedEnvironment ? 4.5 : 2.5);
    kitchenGroup.add(backsplash);

    // Cast-iron burner grate & central burner crown
    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x222529,
      roughness: 0.82,
      metalness: 0.45,
    });
    const dripPan = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.018, 36), stoveMat);
    dripPan.position.set(0, STOVE_TOP_Y + 0.009, 0);
    dripPan.receiveShadow = true;
    kitchenGroup.add(dripPan);

    const burnerCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.23, 0.048, 32), ironMat);
    burnerCrown.position.set(0, STOVE_TOP_Y + 0.034, 0);
    kitchenGroup.add(burnerCrown);

    const burnerCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.228, 0.222, 0.014, 32),
      new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.55, metalness: 0.65 }),
    );
    burnerCap.position.set(0, STOVE_TOP_Y + 0.062, 0);
    kitchenGroup.add(burnerCap);

    // Outer cast-iron grate ring + 6 curved support prongs touching pot bottom at POT_BASE_Y
    const grateRing = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.016, 10, 48), ironMat);
    grateRing.rotation.x = Math.PI * 0.5;
    grateRing.position.set(0, STOVE_TOP_Y + 0.072, 0);
    kitchenGroup.add(grateRing);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const prong = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.022, 0.024), ironMat);
      prong.position.set(Math.cos(a) * 0.37, POT_BASE_Y - 0.011, Math.sin(a) * 0.37);
      prong.rotation.y = -a;
      prong.castShadow = true;
      kitchenGroup.add(prong);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.026, POT_BASE_Y - STOVE_TOP_Y, 0.024), ironMat);
      leg.position.set(Math.cos(a) * 0.49, (STOVE_TOP_Y + POT_BASE_Y) * 0.5, Math.sin(a) * 0.49);
      leg.rotation.y = -a;
      kitchenGroup.add(leg);
    }

    root.add(kitchenGroup);

    // ---------------------------------------------------------
    // 2. Animated Blue Gas-Stove Flame Ring
    // ---------------------------------------------------------
    const flameGroup = new THREE.Group();
    flameGroup.name = 'Gas burner blue flame ring';
    const flameCount = 32;
    const outerFlameGeo = new THREE.ConeGeometry(0.022, 0.135, 10, 1);
    outerFlameGeo.translate(0, 0.067, 0);
    const outerFlameMat = new THREE.ShaderMaterial({
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv;
        void main(){
          float tipFade = 1.0-smoothstep(0.08,1.0,vUv.y);
          float baseFade = smoothstep(0.0, 0.14, vUv.y);
          vec3 col = mix(vec3(0.16, 0.90, 1.0), vec3(0.06, 0.30, 1.0), smoothstep(0.0, 0.72, vUv.y));
          float alpha = tipFade * baseFade * 0.58;
          gl_FragColor = vec4(col, alpha);
        }`,
    });
    const innerFlameGeo = new THREE.ConeGeometry(0.011, 0.082, 8, 1);
    innerFlameGeo.translate(0, 0.041, 0);
    const innerFlameMat = new THREE.ShaderMaterial({
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv;
        void main(){
          float alpha = (1.0-smoothstep(0.15,1.0,vUv.y)) * smoothstep(0.0,0.10,vUv.y) * 0.58;
          gl_FragColor = vec4(0.55, 0.96, 1.0, alpha);
        }`,
    });
    const oxygen = { value: 1 };
    colorForBurnerGeometry(outerFlameMat, oxygen);
    colorForBurnerGeometry(innerFlameMat, oxygen);
    const outerFlames = new THREE.InstancedMesh(outerFlameGeo, outerFlameMat, flameCount);
    const innerFlames = new THREE.InstancedMesh(innerFlameGeo, innerFlameMat, flameCount);
    outerFlames.frustumCulled = false;
    innerFlames.frustumCulled = false;
    flameGroup.add(outerFlames, innerFlames);

    // Keep blue burner light tightly scoped under the pot so it NEVER bleeds onto the inner water wall!
    const flameLight = new THREE.PointLight(0x2d9cff, 1.15, 0.56, params.realisticLighting ? 2 : 2.6);
    flameLight.castShadow = params.realisticLighting && !ctx.quality.simplifiedShaders && ctx.quality.shadowMap > 0;
    flameLight.shadow.mapSize.set(Math.min(ctx.quality.shadowMap, 1024), Math.min(ctx.quality.shadowMap, 1024));
    flameLight.shadow.camera.near = 0.001;
    flameLight.shadow.camera.far = 0.56 * params.modelScale;
    flameLight.shadow.normalBias = 0.002;
    flameLight.shadow.bias = -0.00012;
    flameLight.position.set(0, STOVE_TOP_Y + 0.032, 0.08);
    flameGroup.add(flameLight);
    root.add(flameGroup);

    // ---------------------------------------------------------
    // 3. Hero Brushed Aluminum Pot (Full + Cutaway Cross-Section)
    // ---------------------------------------------------------
    const potGroup = new THREE.Group();
    potGroup.name = 'Aluminum boiling pot';
    potGroup.position.set(0, POT_BASE_Y, 0);

    const potMat = params.physicalWater && !ctx.quality.simplifiedShaders
      ? createPhysicalPotMaterial(metalTex, potUniforms, createOxidationAluminumMaterial(metalTex, potUniforms))
      : enhanceAluminumShader(createOxidationAluminumMaterial(metalTex, potUniforms), potUniforms);
    const profilePts = createPotLatheProfile();

    // Back 230° permanent shell
    const backStart = CUT_HALF_ANGLE;
    const backArc = Math.PI * 2 - CUT_HALF_ANGLE * 2;
    const backGeo = new THREE.LatheGeometry(profilePts, 52, backStart, backArc);
    const backPot = new THREE.Mesh(backGeo, potMat);
    backPot.castShadow = true;
    backPot.receiveShadow = true;
    potGroup.add(backPot);

    // Front 130° removable cutaway slice
    const frontGeo = new THREE.LatheGeometry(profilePts, 28, -CUT_HALF_ANGLE, CUT_HALF_ANGLE * 2);
    const frontSliceGroup = new THREE.Group();
    const frontPot = new THREE.Mesh(frontGeo, potMat);
    frontPot.castShadow = true;
    frontPot.receiveShadow = true;
    frontSliceGroup.add(frontPot);
    potGroup.add(frontSliceGroup);

    // Solid metallic cross-section wall thickness caps (visible when cutaway opens!)
    const capGeo = createPotCapGeometry();
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xbac2cc,
      roughness: 0.34,
      metalness: 0.92,
      side: THREE.DoubleSide,
    });
    const capRight = new THREE.Mesh(capGeo, capMat);
    capRight.rotation.y = CUT_HALF_ANGLE - Math.PI * 0.5;
    const capLeft = new THREE.Mesh(capGeo, capMat);
    capLeft.rotation.y = -CUT_HALF_ANGLE - Math.PI * 0.5;
    capRight.visible = false;
    capLeft.visible = false;
    potGroup.add(capRight, capLeft);

    // Two riveted brushed stainless side loop handles (anchored on back shell at ±X)
    const handleMat = new THREE.MeshStandardMaterial({
      color: 0xc8d0d8,
      roughness: 0.28,
      metalness: 0.94,
    });
    for (const side of [-1, 1]) {
      const hGroup = new THREE.Group();
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.068, 0.14), handleMat);
      plate.position.set(side * (R_OUT + 0.004), 0.305, -0.02);
      hGroup.add(plate);

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * R_OUT, 0.305, -0.075),
        new THREE.Vector3(side * (R_OUT + 0.095), 0.335, -0.062),
        new THREE.Vector3(side * (R_OUT + 0.12), 0.345, -0.02),
        new THREE.Vector3(side * (R_OUT + 0.095), 0.335, 0.022),
        new THREE.Vector3(side * R_OUT, 0.305, 0.035),
      ]);
      const loop = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.014, 10, false), handleMat);
      loop.castShadow = true;
      hGroup.add(loop);

      for (const rz of [-0.056, 0.016]) {
        const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.01, 10, 8), handleMat);
        rivet.position.set(side * (R_OUT + 0.012), 0.305, rz);
        hGroup.add(rivet);
      }
      potGroup.add(hGroup);
    }

    root.add(potGroup);

    // ---------------------------------------------------------
    // 4. Shimmering Boiling Water Surface & Cutaway Cross-Section Volume
    // ---------------------------------------------------------
    const waterGroup = new THREE.Group();
    waterGroup.name = 'Boiling water volume';

    const waterSurface = createTessellatedWater(R_IN - 0.004);
    const waterDiscGeo = waterSurface.geometry;
    // Radial water geometry is already horizontal.
    // Keep base positions for animated wave displacement
    const wPosAttr = waterDiscGeo.attributes.position;
    const wBaseXZ = new Float32Array(wPosAttr.count * 2);
    for (let i = 0; i < wPosAttr.count; i++) {
      wBaseXZ[i * 2] = wPosAttr.getX(i);
      wBaseXZ[i * 2 + 1] = wPosAttr.getZ(i);
    }
    const waterTopMat = params.physicalWater && !ctx.quality.simplifiedShaders ? createPhysicalWaterMaterial() : new THREE.MeshStandardMaterial({
      color: 0x19536e,
      emissive: 0x031118,
      emissiveIntensity: 0.14,
      roughness: 0.06,
      metalness: 0.16,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const waterTopMesh = new THREE.Mesh(waterDiscGeo, waterTopMat);
    waterTopMesh.position.y = WATER_Y;
    waterTopMesh.renderOrder = 4;
    waterGroup.add(waterTopMesh);

    // Subtle simmering meniscus foam ring right along the pot waterline
    const foamRingGeo = new THREE.TorusGeometry(R_IN - 0.015, 0.0055, 8, 48);
    foamRingGeo.rotateX(Math.PI * 0.5);
    const foamMat = new THREE.MeshBasicMaterial({
      color: 0xcbe8f6,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const foamRing = new THREE.Mesh(foamRingGeo, foamMat);
    foamRing.position.y = WATER_Y + 0.003;
    foamRing.renderOrder = 5;
    waterGroup.add(foamRing);

    // Cutaway translucent water volume & cross-section planes (Shot 2)
    const waterH = WATER_Y - POT_INNER_BOTTOM_Y;
    const waterCutMat = new THREE.MeshStandardMaterial({
      color: 0x1e6b8c,
      emissive: 0x06202e,
      emissiveIntensity: 0.18,
      roughness: 0.12,
      metalness: 0.06,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const cutPlaneGeo = new THREE.PlaneGeometry(R_IN - 0.006, waterH);
    const cutWaterRight = new THREE.Mesh(cutPlaneGeo, waterCutMat);
    cutWaterRight.position.set(
      Math.sin(CUT_HALF_ANGLE) * (R_IN * 0.5),
      POT_INNER_BOTTOM_Y + waterH * 0.5,
      Math.cos(CUT_HALF_ANGLE) * (R_IN * 0.5),
    );
    cutWaterRight.rotation.y = CUT_HALF_ANGLE - Math.PI * 0.5;
    cutWaterRight.renderOrder = 3;

    const cutWaterLeft = new THREE.Mesh(cutPlaneGeo, waterCutMat);
    cutWaterLeft.position.set(
      Math.sin(-CUT_HALF_ANGLE) * (R_IN * 0.5),
      POT_INNER_BOTTOM_Y + waterH * 0.5,
      Math.cos(-CUT_HALF_ANGLE) * (R_IN * 0.5),
    );
    cutWaterLeft.rotation.y = -CUT_HALF_ANGLE - Math.PI * 0.5;
    cutWaterLeft.renderOrder = 3;
    cutWaterLeft.visible = false;
    cutWaterRight.visible = false;
    waterGroup.add(cutWaterLeft, cutWaterRight);

    // Expanding lemon splash ripple ring (Shot 4)
    const rippleGeo = new THREE.RingGeometry(0.06, 0.095, 42);
    rippleGeo.rotateX(-Math.PI * 0.5);
    const rippleMat = new THREE.MeshBasicMaterial({
      color: 0xf4fbff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const splashRipple = new THREE.Mesh(rippleGeo, rippleMat);
    splashRipple.position.y = WATER_Y + 0.008;
    splashRipple.renderOrder = 6;
    waterGroup.add(splashRipple);

    root.add(waterGroup);

    // ---------------------------------------------------------
    // 5. Three Realistic Eggs (Front Hero Egg has Cutaway Layers!)
    // ---------------------------------------------------------
    const eggsGroup = new THREE.Group();
    eggsGroup.name = 'Boiling eggs';

    const eggBackLeft = new THREE.Mesh(
      new THREE.LatheGeometry(createEggLathePoints(1.08), 24),
      new THREE.MeshStandardMaterial({ map: eggTex1.map, bumpMap: eggTex1.bumpMap, bumpScale: 0.0018, roughness: 0.62, metalness: 0.02 }),
    );
    eggBackLeft.position.set(-0.18, POT_INNER_BOTTOM_Y + 0.125, -0.10);
    eggBackLeft.rotation.set(0.32, 0.4, 1.15);
    eggBackLeft.castShadow = true;
    eggBackLeft.receiveShadow = true;

    const eggBackRight = new THREE.Mesh(
      new THREE.LatheGeometry(createEggLathePoints(1.04), 24),
      new THREE.MeshStandardMaterial({ map: eggTex2.map, bumpMap: eggTex2.bumpMap, bumpScale: 0.0018, roughness: 0.64, metalness: 0.02 }),
    );
    eggBackRight.position.set(0.18, POT_INNER_BOTTOM_Y + 0.122, -0.08);
    eggBackRight.rotation.set(-0.28, -0.5, -1.05);
    eggBackRight.castShadow = true;
    eggBackRight.receiveShadow = true;

    // Front Hero Egg (composite cutaway: shell -> egg white -> golden yolk)
    const heroEgg = new THREE.Group();
    heroEgg.position.set(0.0, POT_INNER_BOTTOM_Y + 0.145, 0.145);
    heroEgg.rotation.set(0.1, 0, Math.PI * 0.44);

    const shellMat = new THREE.MeshStandardMaterial({
      map: eggTex3.map,
      bumpMap: eggTex3.bumpMap,
      bumpScale: 0.002,
      roughness: 0.62,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const albumenMat = new THREE.MeshStandardMaterial({
      color: 0xf9f5eb,
      emissive: 0xffe066,
      emissiveIntensity: 0.0,
      roughness: 0.34,
      metalness: 0.0,
    });
    const yolkMat = new THREE.MeshStandardMaterial({
      color: 0xea9815,
      emissive: 0xd97706,
      emissiveIntensity: 0.12,
      roughness: 0.38,
      metalness: 0.0,
    });

    // Full egg shell (used in Shots 1, 3, 4)
    const heroShellFull = new THREE.Mesh(new THREE.LatheGeometry(createEggLathePoints(1.16), 28), shellMat);
    heroShellFull.castShadow = true;
    heroShellFull.receiveShadow = true;
    heroEgg.add(heroShellFull);

    // Cutaway egg interior (shown in Shot 2!)
    const heroCutawayGroup = new THREE.Group();
    const backEggShell = new THREE.Mesh(new THREE.LatheGeometry(createEggLathePoints(1.16), 24, Math.PI * 0.5, Math.PI), shellMat);
    const albumenBack = new THREE.Mesh(new THREE.LatheGeometry(createEggLathePoints(1.06), 22, Math.PI * 0.5, Math.PI), albumenMat);
    // Cross-section egg white flat face
    const eggFaceShape = new THREE.Shape();
    const facePts = createEggLathePoints(1.06);
    eggFaceShape.moveTo(facePts[0].x, facePts[0].y);
    for (let i = 1; i < facePts.length; i++) eggFaceShape.lineTo(facePts[i].x, facePts[i].y);
    for (let i = facePts.length - 1; i >= 0; i--) eggFaceShape.lineTo(-facePts[i].x, facePts[i].y);
    eggFaceShape.closePath();
    const albumenFace = new THREE.Mesh(new THREE.ShapeGeometry(eggFaceShape), albumenMat);
    albumenFace.position.z = 0.002;
    const yolkMesh = new THREE.Mesh(new THREE.SphereGeometry(0.044, 20, 16), yolkMat);
    yolkMesh.position.set(0, -0.012, 0.005);
    yolkMesh.scale.set(1, 0.94, 0.58);
    heroCutawayGroup.add(backEggShell, albumenBack, albumenFace, yolkMesh);
    heroCutawayGroup.rotation.y = Math.PI * 0.5; // face cutaway straight toward +Z camera!
    heroCutawayGroup.visible = false;
    heroEgg.add(heroCutawayGroup);

    eggsGroup.add(eggBackLeft, eggBackRight, heroEgg);
    root.add(eggsGroup);

    // ---------------------------------------------------------
    // 6. Instanced Boiling Bubbles & Lemon Fizz Burst (crisp translucent micro-bubbles)
    // ---------------------------------------------------------
    const bubbleCount = params.bubbleCount ?? 220;
    const bubbleGeo = new THREE.SphereGeometry(0.0052, 8, 6);
    const bubbleMat = new THREE.MeshStandardMaterial({
      color: 0xdff4ff,
      emissive: 0x1c4a5e,
      emissiveIntensity: 0.12,
      roughness: 0.05,
      metalness: 0.08,
      transparent: true,
      opacity: 0.42,
    });
    const bubblesMesh = new THREE.InstancedMesh(bubbleGeo, bubbleMat, bubbleCount);
    bubblesMesh.frustumCulled = false;
    bubblesMesh.renderOrder = 5;
    const bubbles = Array.from({ length: bubbleCount }, () => {
      const ang = seeded() * Math.PI * 2;
      const rad = Math.sqrt(seeded()) * (R_IN - 0.04);
      return {
        ang,
        rad,
        phase: seeded(),
        speed: 0.42 + seeded() * 0.65,
        scale: 0.55 + seeded() * 1.15,
        wobble: 2.2 + seeded() * 2.5,
      };
    });
    root.add(bubblesMesh);

    const fizzCount = 220;
    const fizzGeo = new THREE.SphereGeometry(0.0042, 6, 5);
    const fizzMat = new THREE.MeshBasicMaterial({
      color: 0xf0ffe4,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const fizzMesh = new THREE.InstancedMesh(fizzGeo, fizzMat, fizzCount);
    fizzMesh.frustumCulled = false;
    fizzMesh.renderOrder = 7;
    const fizzSeeds = Array.from({ length: fizzCount }, () => ({
      ang: seeded() * Math.PI * 2,
      rad: 0.04 + seeded() * 0.34,
      speed: 0.7 + seeded() * 1.2,
      phase: seeded(),
      scale: 0.55 + seeded() * 1.25,
    }));
    root.add(fizzMesh);

    // ---------------------------------------------------------
    // 7. Glowing Sulfur (H2S) & Mineral Reaction Particles (Shots 2 & 3)
    // ---------------------------------------------------------
    const sulfurCount = params.sulfurCount ?? 140;
    const sulfurGeo = new THREE.SphereGeometry(0.0056, 8, 7);
    const sulfurMat = new THREE.MeshStandardMaterial({
      color: 0xffc800,
      emissive: 0xff9d00,
      emissiveIntensity: 0.85,
      roughness: 0.25,
      metalness: 0.0,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const sulfurMesh = new THREE.InstancedMesh(sulfurGeo, sulfurMat, sulfurCount);
    sulfurMesh.frustumCulled = false;
    sulfurMesh.renderOrder = 8;
    const sulfurData = Array.from({ length: sulfurCount }, (_, i) => ({
      phase: seeded(),
      speed: 0.16 + seeded() * 0.22,
      angle: seeded() * Math.PI * 2,
      targetAngle: i % 3 === 0 ? Math.PI * (0.95 + seeded() * 0.65) : (Math.PI * 0.55 + seeded() * Math.PI * 0.95),
      targetY: POT_INNER_BOTTOM_Y + 0.08 + seeded() * (waterH - 0.07),
      swirl: 1.5 + seeded() * 2.4,
      scale: 0.65 + seeded() * 0.95,
    }));
    root.add(sulfurMesh);

    const mineralCount = params.mineralCount ?? 90;
    const mineralGeo = new THREE.SphereGeometry(0.0042, 10, 8);
    const mineralMat = new THREE.MeshStandardMaterial({
      color: 0x74dcff,
      emissive: 0x2ab8f5,
      emissiveIntensity: 0.6,
      roughness: 0.22,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    const mineralMesh = new THREE.InstancedMesh(mineralGeo, mineralMat, mineralCount);
    mineralMesh.frustumCulled = false;
    mineralMesh.renderOrder = 8;
    const mineralData = Array.from({ length: mineralCount }, () => ({
      phase: seeded(),
      speed: 0.14 + seeded() * 0.18,
      angle: seeded() * Math.PI * 2,
      targetY: POT_INNER_BOTTOM_Y + 0.05 + seeded() * (waterH - 0.05),
      scale: 0.55 + seeded() * 0.9,
    }));
    root.add(mineralMesh);

    // Subtle reaction glow sprites clinging to inner aluminum wall during Shot 3 macro
    const impactSprites = [];
    const impactMatY = new THREE.SpriteMaterial({
      map: yellowGlowTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const impactMatW = new THREE.SpriteMaterial({
      map: whiteGlowTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let i = 0; i < 20; i++) {
      const ang = Math.PI * (1.25 + (seeded() - 0.5) * 0.72); // centered along the back-right macro wall (-Z)
      const sp = new THREE.Sprite(i % 3 === 0 ? impactMatW.clone() : impactMatY.clone());
      sp.position.set(
        Math.cos(ang) * (R_IN - 0.016),
        POT_INNER_BOTTOM_Y + 0.14 + seeded() * 0.22,
        Math.sin(ang) * (R_IN - 0.016),
      );
      sp.userData.phase = seeded() * Math.PI * 2;
      sp.userData.baseScale = 0.045 + seeded() * 0.055;
      sp.renderOrder = 9;
      impactSprites.push(sp);
      root.add(sp);
    }

    // ---------------------------------------------------------
    // 8. Rising Translucent Steam Cards
    // ---------------------------------------------------------
    const steamCount = params.steamCount ?? 16;
    const steamSprites = [];
    for (let i = 0; i < steamCount; i++) {
      const mat = new THREE.SpriteMaterial({
        map: steamTex,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        color: 0xd8e1e7,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.userData = {
        phase: seeded(),
        speed: 0.18 + seeded() * 0.14,
        x0: (seeded() - 0.5) * 0.56,
        z0: (seeded() - 0.5) * 0.48,
        drift: 0.08 + seeded() * 0.1,
        baseScale: 0.28 + seeded() * 0.28,
      };
      sprite.renderOrder = 10;
      steamSprites.push(sprite);
      root.add(sprite);
    }

    // ---------------------------------------------------------
    // 9. Hero 3D Lemon Slice (Shot 4 Instant Fix!)
    // ---------------------------------------------------------
    const lemonGroup = new THREE.Group();
    lemonGroup.name = 'Lemon slice';
    const lemonRadius = 0.155;
    const lemonThickness = 0.028;

    const lemonRindMat = new THREE.MeshStandardMaterial({
      color: 0xe8b200,
      bumpMap: lemonTex.rindBump,
      bumpScale: 0.005,
      roughness: 0.46,
      metalness: 0.02,
    });
    const lemonFaceMat = new THREE.MeshStandardMaterial({
      map: lemonTex.faceMap,
      roughness: 0.26,
      metalness: 0.02,
    });
    const lemonBody = new THREE.Mesh(
      new THREE.CylinderGeometry(lemonRadius, lemonRadius * 0.99, lemonThickness, 36, 1),
      [lemonRindMat, lemonFaceMat, lemonFaceMat],
    );
    lemonBody.castShadow = true;
    lemonBody.receiveShadow = true;
    lemonGroup.add(lemonBody);
    lemonGroup.visible = false;
    root.add(lemonGroup);

    // Droplet pearls arcing out when lemon splashes at 23.5s
    const dropletCount = 16;
    const dropletGeo = new THREE.SphereGeometry(0.011, 6, 5);
    const dropletMat = new THREE.MeshBasicMaterial({ color: 0xeaf8ff, transparent: true, opacity: 0.85 });
    const droplets = new THREE.InstancedMesh(dropletGeo, dropletMat, dropletCount);
    droplets.frustumCulled = false;
    droplets.visible = false;
    const dropletSeeds = Array.from({ length: dropletCount }, (_, i) => ({
      ang: (i / dropletCount) * Math.PI * 2 + seeded() * 0.25,
      vHoriz: 0.24 + seeded() * 0.16,
      vUp: 0.42 + seeded() * 0.25,
    }));
    root.add(droplets);

    // ---------------------------------------------------------
    // Deterministic Animation Clock
    // ---------------------------------------------------------
    const update = (_dt, elapsed) => {
      const s = params.mode === 'burner-soot' ? resolveStainTimeline(computeTimelineState(elapsed), elapsed, params.cues) : computeTimelineState(elapsed);

      // Update PBR oxidation shader uniforms
      potUniforms.uOxidation.value = s.oxidation;
      potUniforms.uCleanWipe.value = s.cleanWipe;
      potUniforms.uTime.value = s.elapsed;
      potUniforms.uImpact.value = s.impactStrength;
      potUniforms.uSoot.value = s.soot ?? 0;

      // Cutaway transition (front pot slice slides cleanly forward & hides)
      const cutEase = s.cutaway;
      frontSliceGroup.visible = cutEase < 0.96;
      frontSliceGroup.position.set(0, -cutEase * 0.18, cutEase * 1.15);
      const showCutCaps = cutEase > 0.04;
      capLeft.visible = showCutCaps;
      capRight.visible = showCutCaps;
      cutWaterLeft.visible = showCutCaps;
      cutWaterRight.visible = showCutCaps;
      waterCutMat.opacity = 0.30 * cutEase;

      // Hero egg cutaway layers in Shot 2
      const eggCut = cutEase > 0.2;
      heroShellFull.visible = !eggCut;
      heroCutawayGroup.visible = eggCut;
      albumenMat.emissiveIntensity = s.sulfurIntensity * 0.22 * (0.75 + 0.25 * Math.sin(s.elapsed * 4.5));

      // Gentle boiling bob on eggs
      eggBackLeft.position.y = POT_INNER_BOTTOM_Y + 0.125 + Math.sin(s.elapsed * 3.1) * 0.004 * s.boilIntensity;
      eggBackLeft.rotation.z = 1.15 + Math.sin(s.elapsed * 2.3) * 0.035;
      eggBackRight.position.y = POT_INNER_BOTTOM_Y + 0.122 + Math.cos(s.elapsed * 2.8 + 0.9) * 0.004 * s.boilIntensity;
      eggBackRight.rotation.x = -0.28 + Math.sin(s.elapsed * 2.0 + 1.4) * 0.03;
      heroEgg.position.y = POT_INNER_BOTTOM_Y + 0.145 + Math.sin(s.elapsed * 3.5 + 0.5) * 0.005 * s.boilIntensity;

      // Dense interior geometry makes ripples real rather than a rim wobble.
      if ((s.cutaway > 0.01) !== waterDiscGeo.userData.isCut) {
        waterDiscGeo.userData.isCut = s.cutaway > 0.01;
        waterDiscGeo.setIndex(waterDiscGeo.userData.isCut ? waterSurface.cut : waterSurface.all);
      }
    // No test-only water-opacity modifications; keep production identical.
      for (let i = 0; i < wPosAttr.count; i++) {
        const bx = wBaseXZ[i * 2];
        const bz = wBaseXZ[i * 2 + 1];
        const dist = Math.hypot(bx, bz);
        let h = Math.sin(bx * 18 + s.elapsed * 4.2) * Math.cos(bz * 16 - s.elapsed * 3.4) * 0.006 * s.boilIntensity;
        h += Math.sin(dist * 24 - s.elapsed * 5.2) * 0.004 * s.boilIntensity;
        if (s.lemonSplashProgress > 0 && s.lemonSplashProgress < 1) {
          const ringR = s.lemonSplashProgress * 0.44;
          const ringWave = Math.exp(-((dist - ringR) ** 2) / 0.0045) * (1 - s.lemonSplashProgress);
          h += Math.sin((dist - ringR) * 60) * ringWave * 0.022;
        }
        wPosAttr.setY(i, h);
      }
      wPosAttr.needsUpdate = true;
      waterDiscGeo.computeVertexNormals();

      // Splash ring sprite
      if (s.lemonSplashProgress > 0 && s.lemonSplashProgress < 1) {
        const sc = 0.7 + s.lemonSplashProgress * 4.2;
        splashRipple.scale.set(sc, sc, 1);
        rippleMat.opacity = (1 - s.lemonSplashProgress) * 0.72;
      } else {
        rippleMat.opacity = 0;
      }

      // Gas burner flame ring flicker (licking radial blue flames curving around pot bottom edge)
      for (let i = 0; i < flameCount; i++) {
        const a = (i / flameCount) * Math.PI * 2;
        const r = 0.258;
        const fx = Math.cos(a) * r;
        const fz = Math.sin(a) * r;
        const flick = s.flameFlicker * (0.86 + 0.22 * Math.sin(s.elapsed * 26 + i * 1.9));
        _obj.position.set(fx, STOVE_TOP_Y + 0.056, fz);
        _obj.rotation.set(0, -a, -Math.PI * 0.44);
        _obj.scale.set(1, flick * (params.realisticLighting ? 0.32 : 1), 1);
        _obj.updateMatrix();
        outerFlames.setMatrixAt(i, _obj.matrix);
        _obj.scale.set(0.95, flick * (params.realisticLighting ? 0.30 : 0.90), 0.95);
        _obj.updateMatrix();
        innerFlames.setMatrixAt(i, _obj.matrix);
      }
      outerFlames.instanceMatrix.needsUpdate = true;
      innerFlames.instanceMatrix.needsUpdate = true;
      flameLight.intensity = 1.15 * s.flameFlicker * (params.realisticLighting ? params.modelScale ** 2 : 1);
      if (params.mode === 'burner-soot') {
        outerFlames.visible = s.burnerOn !== 0;
        innerFlames.visible = s.burnerOn !== 0;
        flameLight.visible = s.burnerOn !== 0;
      }
      oxygen.value = s.oxygen ?? 1;
      flameLight.color.setHSL(0.61 - (1 - oxygen.value) * 0.48, 0.72, 0.60);

      // Boiling bubbles rising from pot bottom (kept clear of Shot 3 macro lens)
      const macroFade = 1.0 - 0.72 * s.impactStrength;
      for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        const life = (b.phase + s.elapsed * b.speed * s.boilIntensity) % 1;
        const wobX = Math.sin(s.elapsed * b.wobble + i) * 0.015;
        const wobZ = Math.cos(s.elapsed * b.wobble * 0.9 + i) * 0.015;
        const x = Math.cos(b.ang) * b.rad + wobX;
        const z = Math.sin(b.ang) * b.rad + wobZ;
        const y = POT_INNER_BOTTOM_Y + 0.01 + life * (waterH - 0.008);
        const sc = b.scale * macroFade * (0.45 + 0.70 * life) * (life > 0.93 ? (1 - life) / 0.07 : 1);
        _obj.position.set(x, y, z);
        _obj.rotation.set(0, 0, 0);
        _obj.scale.setScalar(Math.max(0.01, sc));
        _obj.updateMatrix();
        bubblesMesh.setMatrixAt(i, _obj.matrix);
      }
      bubblesMesh.instanceMatrix.needsUpdate = true;

      // Lemon fizzing micro-bubbles (Shot 4 burst!)
      fizzMesh.visible = s.fizzIntensity > 0.01;
      if (fizzMesh.visible) {
        const dtImpact = Math.max(0, s.elapsed - s.lemonImpactTime);
        for (let i = 0; i < fizzCount; i++) {
          const f = fizzSeeds[i];
          const life = (f.phase + dtImpact * f.speed) % 1;
          const r = f.rad * (0.35 + 0.9 * Math.min(1, dtImpact * 0.65));
          const x = Math.cos(f.ang + dtImpact * 0.8) * r;
          const z = Math.sin(f.ang + dtImpact * 0.8) * r;
          const y = POT_INNER_BOTTOM_Y + 0.14 + life * (waterH - 0.09);
          const sc = f.scale * s.fizzIntensity * Math.sin(life * Math.PI);
          _obj.position.set(x, y, z);
          _obj.scale.setScalar(Math.max(0.01, sc));
          _obj.updateMatrix();
          fizzMesh.setMatrixAt(i, _obj.matrix);
        }
        fizzMesh.instanceMatrix.needsUpdate = true;
      }

      // Sulfur (yellow-gold) & mineral (ice-white) particles drifting from heated egg white to aluminum wall!
      sulfurMesh.visible = s.sulfurIntensity > 0.01 && params.showDiagramParticles;
      mineralMesh.visible = s.sulfurIntensity > 0.01 && params.showDiagramParticles;
      if (sulfurMesh.visible) {
        for (let i = 0; i < sulfurCount; i++) {
          const p = sulfurData[i];
          const life = (p.phase + s.elapsed * p.speed) % 1;
          // Start right inside/around the heated hero egg white, swirl out to the pot wall!
          const startX = Math.cos(p.angle) * 0.07;
          const startY = POT_INNER_BOTTOM_Y + 0.11 + (p.phase - 0.5) * 0.06;
          const startZ = 0.12 + Math.sin(p.angle) * 0.05;
          const endX = Math.cos(p.targetAngle) * (R_IN - 0.025);
          const endY = p.targetY;
          const endZ = Math.sin(p.targetAngle) * (R_IN - 0.025);
          const ease = life * life * (3 - 2 * life);
          const swirlX = Math.sin(life * Math.PI * p.swirl + p.angle) * 0.045 * (1 - life * 0.5);
          const swirlZ = Math.cos(life * Math.PI * p.swirl + p.angle) * 0.045 * (1 - life * 0.5);
          _obj.position.set(
            startX + (endX - startX) * ease + swirlX,
            startY + (endY - startY) * ease + Math.sin(life * Math.PI) * 0.06,
            startZ + (endZ - startZ) * ease + swirlZ,
          );
          const sc = p.scale * s.sulfurIntensity * Math.sin(Math.min(1, life * 1.1) * Math.PI);
          _obj.scale.setScalar(Math.max(0.01, sc));
          _obj.updateMatrix();
          sulfurMesh.setMatrixAt(i, _obj.matrix);
        }
        sulfurMesh.instanceMatrix.needsUpdate = true;

        for (let i = 0; i < mineralCount; i++) {
          const p = mineralData[i];
          const life = (p.phase + s.elapsed * p.speed) % 1;
          const rad = 0.11 + life * (R_IN - 0.14);
          const ang = p.angle + life * 1.8;
          _obj.position.set(
            Math.cos(ang) * rad,
            POT_INNER_BOTTOM_Y + 0.04 + life * (waterH - 0.04),
            Math.sin(ang) * rad,
          );
          const sc = p.scale * s.sulfurIntensity * Math.sin(life * Math.PI);
          _obj.scale.setScalar(Math.max(0.01, sc));
          _obj.updateMatrix();
          mineralMesh.setMatrixAt(i, _obj.matrix);
        }
        mineralMesh.instanceMatrix.needsUpdate = true;
      }

      // Shot 3 sulfur wall impact reaction flashes (delicate amber sparks)
      for (const sp of impactSprites) {
        const pulse = Math.max(0, Math.sin(s.elapsed * 5.8 + sp.userData.phase));
        const pow = pulse * pulse * pulse;
        sp.material.opacity = params.showDiagramParticles ? s.impactStrength * pow * 0.38 : 0;
        const sc = sp.userData.baseScale * 0.65 * (0.65 + 0.6 * pow);
        sp.scale.set(sc, sc, 1);
      }

      // Rising translucent steam wisps
      for (const sp of steamSprites) {
        const u = sp.userData;
        const life = (u.phase + s.elapsed * u.speed) % 1;
        const x = u.x0 + Math.sin(s.elapsed * 0.9 + u.phase * 6.28) * u.drift * life;
        const z = u.z0 + Math.cos(s.elapsed * 0.7 + u.phase * 6.28) * u.drift * 0.7 * life;
        const y = WATER_Y + 0.03 + life * 0.72;
        sp.position.set(x, y, z);
        const sc = u.baseScale * (0.65 + life * 1.45);
        sp.scale.set(sc, sc * 1.15, 1);
        // Softer in Shot 2/3 so cutaway & macro wall stay crystal sharp
        const shotFade = 1.0 - 0.55 * s.cutaway - 0.7 * s.impactStrength;
        sp.material.opacity = Math.sin(life * Math.PI) * (ctx.quality.simplifiedShaders ? 0.24 : 0.10) * shotFade;
      }

      // Hero 3D lemon slice drop & bobbing (Shot 4)
      lemonGroup.visible = s.lemonVisible && params.showLemon;
      if (s.lemonVisible) {
        lemonGroup.position.set(0.0, POT_BASE_Y + s.lemonY, 0.02);
        lemonGroup.rotation.set(s.lemonTiltX, s.elapsed * 0.25, s.lemonTiltZ);
      }

      // Splash droplet pearls arcing out on lemon impact
      const dtDrop = s.elapsed - s.lemonImpactTime;
      if (dtDrop > 0 && dtDrop < 0.75) {
        droplets.visible = true;
        for (let i = 0; i < dropletCount; i++) {
          const d = dropletSeeds[i];
          const x = Math.cos(d.ang) * d.vHoriz * dtDrop;
          const z = Math.sin(d.ang) * d.vHoriz * dtDrop + 0.02;
          const y = WATER_Y + 0.01 + d.vUp * dtDrop - 0.98 * dtDrop * dtDrop;
          _vec.set(x, Math.max(WATER_Y - 0.04, y), z);
          _obj.position.copy(_vec);
          _obj.scale.setScalar(Math.max(0.01, 1 - dtDrop / 0.75));
          _obj.updateMatrix();
          droplets.setMatrixAt(i, _obj.matrix);
        }
        droplets.instanceMatrix.needsUpdate = true;
      } else {
        droplets.visible = false;
      }
    };

    update(0, 0);
    root.scale.setScalar(params.modelScale);
    const normalized = ctx.addObject(root, params.id || 'boiling-pot', { centerXZ: true });

    return {
      root: normalized,
      update,
      seek(seconds) { update(0, seconds); },
      dispose() {
        disposeHierarchy(normalized);
        flameLight.shadow?.dispose();
        metalTex.map.dispose();
        metalTex.roughnessMap.dispose();
        metalTex.bumpMap.dispose();
        counterTex.map.dispose();
        counterTex.bumpMap.dispose();
        tileTex.map.dispose();
        tileTex.bumpMap.dispose();
        eggTex1.map.dispose();
        eggTex1.bumpMap.dispose();
        eggTex2.map.dispose();
        eggTex2.bumpMap.dispose();
        eggTex3.map.dispose();
        eggTex3.bumpMap.dispose();
        lemonTex.faceMap.dispose();
        lemonTex.rindBump.dispose();
        steamTex.dispose();
        yellowGlowTex.dispose();
        whiteGlowTex.dispose();
      },
    };
  },
};
