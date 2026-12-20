import * as THREE from 'three';
import { seededRandom } from './geometry.mjs';

/**
 * Shared deterministic procedural PBR texture & material library.
 * Generates paired color, bump, and roughness CanvasTextures with zero external
 * image requests and tracks created resources for clean `dispose()`.
 */
export function createMaterialKit(seed = 1337, { quality = null } = {}) {
  const rand = seededRandom(seed);
  const ownedTextures = [];
  const ownedMaterials = [];
  const res = quality?.simplifiedShaders ? 256 : 512;

  function makeCanvas(size = res) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    return canvas;
  }

  function finalizeTex(canvas, { color = false, repeat = [1, 1] } = {}) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
    if (color) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    ownedTextures.push(tex);
    return tex;
  }

  function trackMaterial(mat) {
    ownedMaterials.push(mat);
    return mat;
  }

  function noise2d(x, y, freq = 1) {
    const n = Math.sin(x * freq * 127.1 + y * freq * 311.7 + seed * 0.13) * 43758.5453;
    return n - Math.floor(n);
  }

  function brushedMetal({ color = 0xc9d0d6, metalness = 0.92, roughness = 0.24, repeat = [2, 1], bumpScale = 0.008 } = {}) {
    const cMap = makeCanvas();
    const rMap = makeCanvas();
    const ctxC = cMap.getContext('2d');
    const ctxR = rMap.getContext('2d');
    const base = new THREE.Color(color);
    ctxC.fillStyle = `#${base.getHexString()}`;
    ctxC.fillRect(0, 0, res, res);
    const rv = Math.round(roughness * 255);
    ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
    ctxR.fillRect(0, 0, res, res);

    for (let y = 0; y < res; y++) {
      const streak = (rand() - 0.5) * 24;
      const shade = Math.max(0, Math.min(255, Math.round(212 + streak)));
      ctxC.fillStyle = `rgba(${shade},${shade},${shade},0.18)`;
      ctxC.fillRect(0, y, res, 1);
      const roughLine = Math.max(25, Math.min(240, Math.round(rv + (rand() - 0.5) * 34)));
      ctxR.fillStyle = `rgb(${roughLine},${roughLine},${roughLine})`;
      ctxR.fillRect(0, y, res, 1);
    }
    const map = finalizeTex(cMap, { color: true, repeat });
    const roughnessMap = finalizeTex(rMap, { color: false, repeat });
    return trackMaterial(new THREE.MeshStandardMaterial({
      map, roughnessMap, bumpMap: roughnessMap, bumpScale,
      metalness, roughness: 1.0,
    }));
  }

  function darkSlateTile({ color = 0x2c3138, grout = 0x15181d, cols = 4, rows = 4, repeat = [2, 2], roughness = 0.72 } = {}) {
    const cMap = makeCanvas();
    const bMap = makeCanvas();
    const ctxC = cMap.getContext('2d');
    const ctxB = bMap.getContext('2d');
    ctxC.fillStyle = `#${new THREE.Color(grout).getHexString()}`;
    ctxC.fillRect(0, 0, res, res);
    ctxB.fillStyle = 'rgb(28,28,28)';
    ctxB.fillRect(0, 0, res, res);

    const base = new THREE.Color(color);
    const tileW = res / cols;
    const tileH = res / rows;
    const gap = Math.max(2, Math.round(res * 0.009));

    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (tileW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * tileW + offset + gap * 0.5;
        const y = r * tileH + gap * 0.5;
        const w = tileW - gap;
        const h = tileH - gap;
        const v = 0.88 + rand() * 0.24;
        const tc = base.clone().multiplyScalar(v);
        ctxC.fillStyle = `#${tc.getHexString()}`;
        ctxC.fillRect(x, y, w, h);
        const bv = Math.round(170 + rand() * 48);
        ctxB.fillStyle = `rgb(${bv},${bv},${bv})`;
        ctxB.fillRect(x, y, w, h);
        for (let s = 0; s < 14; s++) {
          const sx = x + rand() * w;
          const sy = y + rand() * h;
          ctxC.fillStyle = `rgba(255,255,255,${(rand() * 0.045).toFixed(3)})`;
          ctxC.fillRect(sx, sy, 4 + rand() * 14, 2 + rand() * 6);
        }
      }
    }
    const map = finalizeTex(cMap, { color: true, repeat });
    const bumpMap = finalizeTex(bMap, { color: false, repeat });
    return trackMaterial(new THREE.MeshStandardMaterial({
      map, bumpMap, bumpScale: 0.015, roughness, metalness: 0.06,
    }));
  }

  function warmWood({ color = 0x7b5234, grain = 0x432917, repeat = [2, 2], roughness = 0.62 } = {}) {
    const cMap = makeCanvas();
    const bMap = makeCanvas();
    const ctxC = cMap.getContext('2d');
    const ctxB = bMap.getContext('2d');
    ctxC.fillStyle = `#${new THREE.Color(color).getHexString()}`;
    ctxC.fillRect(0, 0, res, res);
    ctxB.fillStyle = 'rgb(140,140,140)';
    ctxB.fillRect(0, 0, res, res);
    const gc = new THREE.Color(grain);
    for (let y = 0; y < res; y += 2) {
      const wave = Math.sin(y * 0.045 + noise2d(1, y, 0.2) * 2.5);
      const a = Math.max(0.04, Math.min(0.45, 0.2 + wave * 0.16));
      ctxC.fillStyle = `rgba(${Math.round(gc.r * 255)},${Math.round(gc.g * 255)},${Math.round(gc.b * 255)},${a.toFixed(3)})`;
      ctxC.fillRect(0, y, res, 1 + Math.round(rand()));
      const bv = Math.round(125 + wave * 50);
      ctxB.fillStyle = `rgb(${bv},${bv},${bv})`;
      ctxB.fillRect(0, y, res, 2);
    }
    const map = finalizeTex(cMap, { color: true, repeat });
    const bumpMap = finalizeTex(bMap, { color: false, repeat });
    return trackMaterial(new THREE.MeshStandardMaterial({
      map, bumpMap, bumpScale: 0.012, roughness, metalness: 0.04,
    }));
  }

  function concrete({ color = 0x73787e, repeat = [2, 2], roughness = 0.88 } = {}) {
    const cMap = makeCanvas();
    const bMap = makeCanvas();
    const ctxC = cMap.getContext('2d');
    const ctxB = bMap.getContext('2d');
    const base = new THREE.Color(color);
    ctxC.fillStyle = `#${base.getHexString()}`;
    ctxC.fillRect(0, 0, res, res);
    ctxB.fillStyle = 'rgb(128,128,128)';
    ctxB.fillRect(0, 0, res, res);
    for (let i = 0; i < 650; i++) {
      const x = rand() * res;
      const y = rand() * res;
      const sz = 2 + rand() * 14;
      const lum = rand() > 0.5 ? 255 : 15;
      ctxC.fillStyle = `rgba(${lum},${lum},${lum},${(0.025 + rand() * 0.06).toFixed(3)})`;
      ctxC.beginPath();
      ctxC.arc(x, y, sz, 0, Math.PI * 2);
      ctxC.fill();
      const bv = Math.round(80 + rand() * 96);
      ctxB.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
      ctxB.beginPath();
      ctxB.arc(x, y, sz, 0, Math.PI * 2);
      ctxB.fill();
    }
    const map = finalizeTex(cMap, { color: true, repeat });
    const bumpMap = finalizeTex(bMap, { color: false, repeat });
    return trackMaterial(new THREE.MeshStandardMaterial({
      map, bumpMap, bumpScale: 0.018, roughness, metalness: 0.04,
    }));
  }

  function waterSurface({ color = 0x1e607b, opacity = 0.34, roughness = 0.08, repeat = [2, 2] } = {}) {
    const bMap = makeCanvas();
    const ctxB = bMap.getContext('2d');
    ctxB.fillStyle = 'rgb(128,128,128)';
    ctxB.fillRect(0, 0, res, res);
    for (let i = 0; i < 220; i++) {
      const x = rand() * res;
      const y = rand() * res;
      const r = 6 + rand() * 24;
      const grad = ctxB.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(220,220,220,0.22)');
      grad.addColorStop(1, 'rgba(128,128,128,0)');
      ctxB.fillStyle = grad;
      ctxB.beginPath();
      ctxB.arc(x, y, r, 0, Math.PI * 2);
      ctxB.fill();
    }
    const bumpMap = finalizeTex(bMap, { color: false, repeat });
    return trackMaterial(new THREE.MeshStandardMaterial({
      color, transparent: true, opacity, roughness, metalness: 0.06,
      bumpMap, bumpScale: 0.014, depthWrite: false,
    }));
  }

  function dispose() {
    for (const mat of ownedMaterials) mat.dispose();
    for (const tex of ownedTextures) tex.dispose();
    ownedMaterials.length = 0;
    ownedTextures.length = 0;
  }

  return {
    brushedMetal,
    darkSlateTile,
    warmWood,
    concrete,
    waterSurface,
    dispose,
    stats: () => ({ materials: ownedMaterials.length, textures: ownedTextures.length }),
  };
}
