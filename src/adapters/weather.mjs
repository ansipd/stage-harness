import * as THREE from 'three';
import { disposeHierarchy } from '../core/geometry.mjs';

export const paramsSchema = {
  type: 'object', properties: {
    count: { type: 'integer', default: 3500, minimum: 1, maximum: 12000 },
    areaMeters: { type: 'number', default: 46, minimum: 4, maximum: 200 },
    heightMeters: { type: 'number', default: 18, minimum: 2, maximum: 150 },
    fallSpeed: { type: 'number', default: 12.5, minimum: .2, maximum: 40 },
    wind: { type: 'number', default: 1.2, minimum: 0, maximum: 12 },
    mistCount: { type: 'integer', default: 22, minimum: 0, maximum: 80 },
    seed: { type: 'integer', default: 921, minimum: 0, maximum: 100000 },
    lightning: { type: 'boolean', default: true },
  },
};

function wrapPositive(value, period) { return ((value % period) + period) % period; }

function mistTexture() {
  const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 64;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(64, 32, 0, 64, 32, 63);
  gradient.addColorStop(0, 'rgba(220,233,241,.38)');
  gradient.addColorStop(.5, 'rgba(178,198,214,.14)');
  gradient.addColorStop(1, 'rgba(127,157,175,0)');
  context.fillStyle = gradient; context.fillRect(0, 0, 128, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export default {
  mount(ctx, params) {
    const count = Math.min(params.count, ctx.quality.particles);
    const random = ctx.seededRandom(ctx.sceneSeed + params.seed);
    const root = new THREE.Group();
    const dropGeometry = new THREE.BoxGeometry(.012, .22, .012);
    const dropMaterial = new THREE.MeshBasicMaterial({ color: 0xb6d5ed, transparent: true, opacity: .36, depthWrite: false, fog: true });
    const rain = new THREE.InstancedMesh(dropGeometry, dropMaterial, count);
    rain.name = 'Fixed-step instanced rain';
    rain.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    rain.frustumCulled = false;
    rain.renderOrder = 6;
    const drops = Array.from({ length: count }, () => ({
      x: (random() - .5) * params.areaMeters,
      y: random() * params.heightMeters,
      z: (random() - .5) * params.areaMeters,
      speed: params.fallSpeed * (.78 + random() * .42),
      length: .65 + random() * 1.35,
    }));
    root.add(rain);
    const transform = new THREE.Object3D();
    const texture = mistTexture();
    const mistMaterial = new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: .26, depthWrite: false, color: 0xb0c6d2, fog: true });
    const mists = [];
    for (let i = 0; i < Math.min(params.mistCount, ctx.quality.softwareFallback ? 10 : 40); i++) {
      const mist = new THREE.Sprite(mistMaterial);
      const data = {
        sprite: mist, x: (random() - .5) * params.areaMeters, z: (random() - .5) * params.areaMeters,
        phase: random() * Math.PI * 2, scale: 5.5 + random() * 5.5,
      };
      mist.renderOrder = 3;
      mists.push(data); root.add(mist);
    }
    let bolt;
    if (params.lightning) {
      const randomBolt = ctx.seededRandom(params.seed + ctx.sceneSeed);
      const xz = () => -14 + randomBolt() * 3;
      const vertices = [[-12, 28, -26],[-10,24,-24], [-10,24,-24],[-13,20,-21], [-13,20,-21],[-10,16,-18], [-10,16,-18],[-15,13,-16], [-10,16,-18],[-7,15,-18], [-13,20,-21],[-17,21,-22]];
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices.flat(), 3));
      const material = new THREE.LineBasicMaterial({ color: 0xd9e9ff, transparent: true, opacity: 0 });
      bolt = new THREE.LineSegments(geometry, material);
      bolt.visible = false; bolt.renderOrder = 8;
      root.add(bolt);
    }
    const update = (dt, elapsed) => {
      const width = params.areaMeters;
      for (let i = 0; i < drops.length; i++) {
        const drop = drops[i];
        const x = wrapPositive(drop.x + elapsed * params.wind + width / 2, width) - width / 2;
        const z = drop.z;
        const y = ctx.getTerrainHeight(x, z) + wrapPositive(drop.y - elapsed * drop.speed, params.heightMeters);
        transform.position.set(x, y, z);
        transform.rotation.set(0, 0, -.045 * params.wind);
        transform.scale.set(1, drop.length, 1);
        transform.updateMatrix(); rain.setMatrixAt(i, transform.matrix);
      }
      rain.instanceMatrix.needsUpdate = true;
      for (const mist of mists) {
        const x = mist.x + Math.sin(elapsed * .12 + mist.phase) * 1.4;
        const z = mist.z + Math.cos(elapsed * .10 + mist.phase) * .75;
        mist.sprite.position.set(x, ctx.getTerrainHeight(x, z) + .45 + Math.sin(elapsed * .2 + mist.phase) * .12, z);
        mist.sprite.scale.set(mist.scale, 1.1 + Math.sin(mist.phase) * .25, 1);
      }
      if (bolt) {
        bolt.visible = ctx.environment.lightning > .03;
        bolt.material.opacity = ctx.environment.lightning;
      }
    };
    update(0, 0);
    const normalized = ctx.addObject(root, params.id || 'weather', { centerXZ: true });
    return {
      root: normalized,
      update,
      seek() { update(0, 0); },
      dispose() {
        disposeHierarchy(normalized);
        texture.dispose();
        rain.dispose?.();
      },
    };
  },
};
