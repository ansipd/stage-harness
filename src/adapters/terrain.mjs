import * as THREE from 'three';
import { disposeHierarchy } from '../core/geometry.mjs';

function hash(x, z, seed) {
  const h = Math.sin(x * 127.1 + z * 311.7 + seed * 0.17) * 43758.5453123;
  return h - Math.floor(h);
}
function noise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, fx), THREE.MathUtils.lerp(c, d, fx), fz);
}

function soilTexture(seed) {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    const i = (z * size + x) * 4;
    const tone = Math.round(160 + noise(x / 14, z / 14, seed) * 47 + noise(x, z, seed + 9) * 32);
    data[i] = tone; data[i + 1] = tone; data[i + 2] = tone - 5; data[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(18, 18);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export const paramsSchema = {
  type: 'object', properties: {
    widthMeters: { type: 'number', default: 84, minimum: 2, maximum: 400 },
    depthMeters: { type: 'number', default: 76, minimum: 2, maximum: 400 },
    resolution: { type: 'integer', default: 72, minimum: 8, maximum: 160 },
    seed: { type: 'integer', default: 575, minimum: 0, maximum: 100000 },
  },
};

export default {
  mount(ctx, params) {
    const seed = params.seed;
    const width = params.widthMeters, depth = params.depthMeters;
    const resolution = Math.min(params.resolution, ctx.quality.simplifiedShaders ? 40 : 96);
    const rawHeight = (x, z) => {
      const broad = Math.sin(x * .086 + seed) * Math.cos(z * .072) * 0.72;
      const detail = (noise(x * .145, z * .145, seed) - .5) * 0.84;
      const valley = Math.exp(-((x + 9) ** 2 + (z + 3) ** 2) / 140) * 1.05;
      return broad + detail - valley;
    };
    const grid = [];
    let minimum = Infinity;
    for (let z = 0; z <= resolution; z++) {
      grid[z] = [];
      for (let x = 0; x <= resolution; x++) {
        const value = rawHeight((x / resolution - .5) * width, (z / resolution - .5) * depth);
        grid[z][x] = value;
        minimum = Math.min(minimum, value);
      }
    }
    const sampleHeight = (x, z) => {
      if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
      const fx = THREE.MathUtils.clamp((x / width + .5) * resolution, 0, resolution - 1e-7);
      const fz = THREE.MathUtils.clamp((z / depth + .5) * resolution, 0, resolution - 1e-7);
      const ix = Math.floor(fx), iz = Math.floor(fz), dx = fx - ix, dz = fz - iz;
      const elevation = (a, b) => THREE.MathUtils.lerp(a, b, dx);
      const near = elevation(grid[iz][ix], grid[iz][ix + 1]);
      const far = elevation(grid[iz + 1][ix], grid[iz + 1][ix + 1]);
      return THREE.MathUtils.lerp(near, far, dz) - minimum;
    };
    const vertices = [], colors = [], uvs = [], indices = [];
    const color = new THREE.Color();
    for (let z = 0; z <= resolution; z++) for (let x = 0; x <= resolution; x++) {
      const px = (x / resolution - .5) * width, pz = (z / resolution - .5) * depth;
      const elevation = sampleHeight(px, pz);
      vertices.push(px, elevation, pz);
      uvs.push(x / resolution, z / resolution);
      const variation = noise(x * .7, z * .7, seed);
      color.setHSL(.19 + variation * .055, .23, .15 + elevation * .027 + variation * .06);
      colors.push(color.r, color.g, color.b);
    }
    for (let z = 0; z < resolution; z++) for (let x = 0; x < resolution; x++) {
      const a = z * (resolution + 1) + x, b = a + 1, c = a + resolution + 1, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const texture = soilTexture(seed);
    const storm = ctx.environment.preset === 'realistic_storm';
    const material = ctx.quality.simplifiedShaders
      ? new THREE.MeshLambertMaterial({ vertexColors: true, map: texture })
      : new THREE.MeshStandardMaterial({ vertexColors: true, map: texture, roughness: storm ? .42 : .88, metalness: storm ? .14 : .02 });
    const ground = new THREE.Mesh(geometry, material);
    ground.receiveShadow = ctx.quality.shadowMap > 0;
    ground.name = 'Procedural measured terrain';
    const root = new THREE.Group();
    root.add(ground);
    const random = ctx.seededRandom(ctx.sceneSeed + seed);
    // Thin curved puddle patches are vertices on the existing terrain, not raised slabs.
    if (storm) {
      const puddleMaterial = ctx.quality.simplifiedShaders
        ? new THREE.MeshBasicMaterial({ color: 0x263e4c, transparent: true, opacity: .35, depthWrite: false })
        : new THREE.MeshPhysicalMaterial({ color: 0x233e50, metalness: .23, roughness: .07, clearcoat: .85, clearcoatRoughness: .08, transparent: true, opacity: .78, depthWrite: false });
      for (let puddle = 0; puddle < (ctx.quality.simplifiedShaders ? 3 : 7); puddle++) {
        const radius = 2 + random() * 1.15, cx = -13 + random() * 27, cz = -9 + random() * 18;
        const vertices = [cx, sampleHeight(cx, cz) + .018, cz], indices = [];
        const segments = 18;
        for (let i = 0; i <= segments; i++) {
          const theta = Math.PI * 2 * i / segments;
          const x = cx + Math.cos(theta) * radius, z = cz + Math.sin(theta) * radius * .48;
          vertices.push(x, sampleHeight(x, z) + .018, z);
          if (i < segments) indices.push(0, i + 2, i + 1);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        geo.setIndex(indices); geo.computeVertexNormals();
        const pool = new THREE.Mesh(geo, puddleMaterial);
        pool.name = 'Storm puddle'; pool.renderOrder = 2; root.add(pool);
      }
    }
    const normalized = ctx.addObject(root, params.id || 'terrain', { centerXZ: true });
    ctx.setTerrainHeight(sampleHeight);
    // A real wind-responsive detail layer makes the terrain's own clock observable.
    const grassCount = ctx.quality.simplifiedShaders ? 32 : 112;
    const grassGeometry = new THREE.PlaneGeometry(.045, .26);
    grassGeometry.translate(0, .13, 0);
    const grassMaterial = new THREE.MeshLambertMaterial({ color: 0x58725a, side: THREE.DoubleSide, fog: true });
    const grass = new THREE.InstancedMesh(grassGeometry, grassMaterial, grassCount);
    grass.frustumCulled = false;
    const grassData = [], grassTransform = new THREE.Object3D();
    for (let i = 0; i < grassCount; i++) grassData.push({ x: randomRange(-18,18), z: randomRange(-13,13), phase: random() * Math.PI * 2, scale: .6 + random() * .9 });
    function randomRange(a, b) { return a + random() * (b - a); }
    const swayGrass = elapsed => {
      grassData.forEach((blade, i) => {
        grassTransform.position.set(blade.x, sampleHeight(blade.x, blade.z) + .015, blade.z);
        grassTransform.rotation.set(0, blade.phase, Math.sin(elapsed * 1.35 + blade.phase) * .17);
        grassTransform.scale.set(1, blade.scale, 1);
        grassTransform.updateMatrix(); grass.setMatrixAt(i, grassTransform.matrix);
      });
      grass.instanceMatrix.needsUpdate = true;
    };
    swayGrass(0); normalized.add(grass);
    const baseRoughness = material.roughness;
    return {
      root: normalized,
      getHeight: sampleHeight,
      update(dt, elapsed) {
        if (material.roughness !== undefined) material.roughness = Math.max(.09, baseRoughness - ctx.environment.lightning * .08);
        swayGrass(elapsed);
      },
      seek() { swayGrass(0); },
      dispose() {
        disposeHierarchy(normalized);
        texture.dispose();
        ctx.setTerrainHeight(() => 0);
      },
    };
  },
};
