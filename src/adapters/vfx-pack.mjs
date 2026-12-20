import * as THREE from 'three';
import { seededRandom, disposeHierarchy } from '../core/geometry.mjs';

export const paramsSchema = {
  type: 'object',
  properties: {
    preset: { type: 'string', default: 'sunbeams_dust', enum: ['sunbeams_dust', 'fireflies', 'embers', 'smoke_plume', 'medical_pulse'] },
    seed: { type: 'integer', default: 3031, minimum: 0, maximum: 100000 },
    areaMeters: { type: 'number', default: 10, minimum: 1, maximum: 60 },
    heightMeters: { type: 'number', default: 6, minimum: 1, maximum: 30 },
    particleCount: { type: 'integer', default: 140, minimum: 12, maximum: 600 },
    shaftCount: { type: 'integer', default: 4, minimum: 0, maximum: 10 },
    intensity: { type: 'number', default: 1.0, minimum: 0.1, maximum: 3.0 },
  },
};

function makeSoftGlowTexture(res = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = res;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(res / 2, res / 2, 0, res / 2, res / 2, res / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.16)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, res, res);
  return new THREE.CanvasTexture(canvas);
}

function makeLightShaftTexture(res = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = res;
  canvas.height = res * 2;
  const ctx = canvas.getContext('2d');
  const vg = ctx.createLinearGradient(0, 0, 0, canvas.height);
  vg.addColorStop(0.0, 'rgba(255,255,255,0.0)');
  vg.addColorStop(0.18, 'rgba(255,255,255,0.65)');
  vg.addColorStop(0.65, 'rgba(255,255,255,0.22)');
  vg.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Soften left & right edges multiplicatively
  ctx.globalCompositeOperation = 'destination-in';
  const hg = ctx.createLinearGradient(0, 0, canvas.width, 0);
  hg.addColorStop(0.0, 'rgba(255,255,255,0.0)');
  hg.addColorStop(0.35, 'rgba(255,255,255,1.0)');
  hg.addColorStop(0.65, 'rgba(255,255,255,1.0)');
  hg.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = hg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return new THREE.CanvasTexture(canvas);
}

const PRESET_COLORS = {
  sunbeams_dust: { particle: 0xfff0c4, shaft: 0xffe4ad, rise: 0.14, size: 0.055, additive: true },
  fireflies: { particle: 0xc8ff68, shaft: 0x99d95e, rise: 0.08, size: 0.075, additive: true },
  embers: { particle: 0xff7b2e, shaft: 0xff9a52, rise: 1.15, size: 0.065, additive: true },
  smoke_plume: { particle: 0xc9cdd4, shaft: 0x8f98a6, rise: 0.55, size: 0.95, additive: false },
  medical_pulse: { particle: 0xff4d6d, shaft: 0xff758f, rise: 0.25, size: 0.08, additive: true },
};

export default {
  async mount(ctx, params) {
    const rand = seededRandom(params.seed);
    const root = new THREE.Group();
    root.name = `vfx-pack-${params.preset}`;
    const style = PRESET_COLORS[params.preset] || PRESET_COLORS.sunbeams_dust;
    const isLow = Boolean(ctx.quality.simplifiedShaders);
    const count = isLow ? Math.min(params.particleCount, 120) : params.particleCount;
    const area = params.areaMeters;
    const height = params.heightMeters;

    // 1) Floating particles (dust motes, pollen, fireflies, embers, or smoke cards)
    const glowTex = makeSoftGlowTexture(isLow ? 64 : 128);
    const pGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const bx = (rand() - 0.5) * area;
      const by = rand() * height;
      const bz = (rand() - 0.5) * area;
      positions[i * 3] = bx;
      positions[i * 3 + 1] = by;
      positions[i * 3 + 2] = bz;
      seeds[i * 4] = bx;
      seeds[i * 4 + 1] = by;
      seeds[i * 4 + 2] = bz;
      seeds[i * 4 + 3] = rand() * Math.PI * 2;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      color: style.particle,
      map: glowTex,
      size: style.size * (isLow ? 1.25 : 1.0),
      transparent: true,
      opacity: (params.preset === 'smoke_plume' ? 0.24 : 0.78) * Math.min(1.25, params.intensity),
      depthWrite: false,
      blending: style.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      sizeAttenuation: true,
    });
    const points = new THREE.Points(pGeo, pMat);
    points.frustumCulled = false;
    root.add(points);

    // 2) Angled volumetric-style god-ray light shafts (sunbeams_dust / medical_pulse)
    const shafts = [];
    const shaftTex = params.shaftCount > 0 ? makeLightShaftTexture(isLow ? 64 : 128) : null;
    if (shaftTex && params.shaftCount > 0 && params.preset !== 'smoke_plume') {
      const sGeo = new THREE.PlaneGeometry(area * 0.24, height * 1.35);
      for (let s = 0; s < params.shaftCount; s++) {
        const sMat = new THREE.MeshBasicMaterial({
          color: style.shaft,
          map: shaftTex,
          transparent: true,
          opacity: (params.preset === 'sunbeams_dust' ? 0.14 : 0.09) * params.intensity,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        });
        const mesh = new THREE.Mesh(sGeo, sMat);
        mesh.position.set(
          (rand() - 0.5) * area * 0.65,
          height * 0.54,
          (rand() - 0.5) * area * 0.45
        );
        mesh.rotation.z = -0.34 + (rand() - 0.5) * 0.16;
        mesh.rotation.y = (rand() - 0.5) * 0.45;
        root.add(mesh);
        shafts.push({ mesh, baseOpacity: sMat.opacity, phase: rand() * Math.PI * 2 });
      }
    }

    // 3) Subtle pulse shockwave ring for medical_pulse / embers accents
    let ring = null;
    if (params.preset === 'medical_pulse') {
      const rGeo = new THREE.RingGeometry(0.45, 0.56, 48);
      rGeo.rotateX(-Math.PI / 2);
      const rMat = new THREE.MeshBasicMaterial({
        color: style.particle,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      ring = new THREE.Mesh(rGeo, rMat);
      ring.position.y = height * 0.28;
      root.add(ring);
    }

    // Grounded invisible anchor box so normalizeObject yields finite, stable bounds.
    const normalized = ctx.addObject(root, params.id || 'vfx-pack', { centerXZ: true });

    function update(_dt, elapsed) {
      const posAttr = pGeo.getAttribute('position');
      const arr = posAttr.array;
      for (let i = 0; i < count; i++) {
        const bx = seeds[i * 4];
        const by = seeds[i * 4 + 1];
        const bz = seeds[i * 4 + 2];
        const ph = seeds[i * 4 + 3];
        const driftX = Math.sin(elapsed * 0.65 + ph) * 0.38;
        const driftZ = Math.cos(elapsed * 0.52 + ph * 1.3) * 0.38;
        const y = (by + elapsed * style.rise + Math.sin(elapsed * 0.9 + ph) * 0.16) % height;
        arr[i * 3] = bx + driftX;
        arr[i * 3 + 1] = y < 0 ? y + height : y;
        arr[i * 3 + 2] = bz + driftZ;
      }
      posAttr.needsUpdate = true;

      if (params.preset === 'fireflies') {
        pMat.opacity = (0.45 + 0.45 * Math.sin(elapsed * 2.4)) * Math.min(1.2, params.intensity);
      }
      for (const s of shafts) {
        s.mesh.material.opacity = s.baseOpacity * (0.78 + 0.22 * Math.sin(elapsed * 0.7 + s.phase));
      }
      if (ring) {
        const u = (elapsed * 0.95) % 1;
        ring.scale.setScalar(0.5 + u * 2.8);
        ring.material.opacity = (1 - u) * 0.65 * Math.min(1.4, params.intensity);
      }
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
