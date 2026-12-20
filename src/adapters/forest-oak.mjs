import * as THREE from 'three';
import { seededRandom, disposeHierarchy } from '../core/geometry.mjs';

export const paramsSchema = {
  type: 'object',
  properties: {
    seed: { type: 'integer', default: 5221, minimum: 0, maximum: 100000 },
    heightMeters: { type: 'number', default: 8.5, minimum: 2.0, maximum: 24.0 },
    branchDepth: { type: 'integer', default: 4, minimum: 2, maximum: 5 },
    leafClusters: { type: 'integer', default: 360, minimum: 60, maximum: 900 },
    groveCount: { type: 'integer', default: 0, minimum: 0, maximum: 8 },
    gardenGrass: { type: 'integer', default: 280, minimum: 0, maximum: 1200 },
    wildflowers: { type: 'integer', default: 36, minimum: 0, maximum: 180 },
    windStrength: { type: 'number', default: 1.0, minimum: 0, maximum: 3.0 },
    showGround: { type: 'boolean', default: true },
  },
};

function makeBarkTextures(seed, res = 256) {
  const rand = seededRandom(seed + 91);
  const cCanvas = document.createElement('canvas');
  const bCanvas = document.createElement('canvas');
  cCanvas.width = bCanvas.width = res;
  cCanvas.height = bCanvas.height = res;
  const cc = cCanvas.getContext('2d');
  const bc = bCanvas.getContext('2d');
  cc.fillStyle = '#4c3e32';
  cc.fillRect(0, 0, res, res);
  bc.fillStyle = 'rgb(135,135,135)';
  bc.fillRect(0, 0, res, res);

  // Deep vertical English-oak bark fissures & mossy patches
  for (let i = 0; i < 160; i++) {
    const x = rand() * res;
    const w = 1.5 + rand() * 5.5;
    const y0 = rand() * res * 0.2;
    const len = res * (0.45 + rand() * 0.7);
    const dark = rand() > 0.35;
    cc.strokeStyle = dark ? `rgba(34,26,20,${(0.35 + rand() * 0.45).toFixed(2)})` : `rgba(110,94,76,${(0.22 + rand() * 0.32).toFixed(2)})`;
    cc.lineWidth = w;
    bc.strokeStyle = dark ? `rgba(40,40,40,0.65)` : `rgba(215,215,215,0.45)`;
    bc.lineWidth = w;
    cc.beginPath(); bc.beginPath();
    let cx = x;
    cc.moveTo(cx, y0); bc.moveTo(cx, y0);
    for (let y = y0; y < y0 + len; y += 16) {
      cx += (rand() - 0.5) * 6;
      cc.lineTo(cx, y); bc.lineTo(cx, y);
    }
    cc.stroke(); bc.stroke();
  }
  // Subtle green lichen flecks
  for (let m = 0; m < 45; m++) {
    const mx = rand() * res, my = rand() * res, mr = 3 + rand() * 11;
    cc.fillStyle = `rgba(98,118,74,${(0.08 + rand() * 0.14).toFixed(2)})`;
    cc.beginPath(); cc.arc(mx, my, mr, 0, Math.PI * 2); cc.fill();
  }
  const map = new THREE.CanvasTexture(cCanvas);
  const bumpMap = new THREE.CanvasTexture(bCanvas);
  map.wrapS = map.wrapT = bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 5); bumpMap.repeat.set(2, 5);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bumpMap };
}

/** Paint a rich lobed English-oak leaf cluster onto a transparent canvas card. */
function makeOakLeafClusterTexture(seed, res = 256) {
  const rand = seededRandom(seed + 413);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = res;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, res, res);

  // Subtle dark twig stems connecting leaves
  ctx.strokeStyle = '#3f3023';
  ctx.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + (rand() - 0.5) * 0.4;
    ctx.beginPath();
    ctx.moveTo(res * 0.5, res * 0.52);
    ctx.lineTo(res * 0.5 + Math.cos(ang) * res * 0.28, res * 0.5 + Math.sin(ang) * res * 0.28);
    ctx.stroke();
  }

  function drawOakLeaf(cx, cy, len, width, angle, colorHex) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillStyle = colorHex;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    // Lobed oak contour (left side)
    const lobes = 4;
    for (let k = 1; k <= lobes; k++) {
      const t = k / (lobes + 0.5);
      const env = Math.sin(t * Math.PI) ** 0.72;
      const y = -len * t;
      ctx.quadraticCurveTo(-width * (0.45 + 0.65 * env), y + len * 0.08, -width * 0.28 * env, y);
    }
    ctx.lineTo(0, -len);
    // Right side mirrored
    for (let k = lobes; k >= 1; k--) {
      const t = k / (lobes + 0.5);
      const env = Math.sin(t * Math.PI) ** 0.72;
      const y = -len * t;
      ctx.quadraticCurveTo(width * 0.28 * env, y, width * (0.45 + 0.65 * env), y + len * 0.08);
    }
    ctx.closePath();
    ctx.fill();
    // Leaf central vein
    ctx.strokeStyle = 'rgba(182,208,110,0.42)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.lineTo(0, -len * 0.9);
    ctx.stroke();
    ctx.restore();
  }

  const palette = ['#2f5422', '#3a6627', '#4b7a2c', '#5b8a32', '#6a9638', '#426b25', '#2a4a1e'];
  for (let i = 0; i < 24; i++) {
    const r = res * (0.06 + Math.pow(rand(), 0.7) * 0.34);
    const a = rand() * Math.PI * 2;
    const cx = res * 0.5 + Math.cos(a) * r;
    const cy = res * 0.5 + Math.sin(a) * r;
    const len = res * (0.18 + rand() * 0.14);
    const w = len * (0.34 + rand() * 0.16);
    drawOakLeaf(cx, cy, len, w, a + Math.PI * 0.5 + (rand() - 0.5) * 0.85, palette[Math.floor(rand() * palette.length)]);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSoilGrassTexture(seed, res = 256) {
  const rand = seededRandom(seed + 717);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = res;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#3d4f28';
  ctx.fillRect(0, 0, res, res);
  for (let i = 0; i < 550; i++) {
    const x = rand() * res, y = rand() * res, r = 3 + rand() * 16;
    const palette = ['rgba(48,64,28,0.34)', 'rgba(72,92,38,0.28)', 'rgba(78,60,38,0.24)', 'rgba(95,112,48,0.22)'];
    ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Build a smooth tapered radial tube along a 3D curve and merge into attribute arrays. */
function appendTaperedTube(target, curve, rStart, rEnd, tubularSegs, radialSegs) {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const baseVertex = target.positions.length / 3;
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs;
    curve.getPointAt(u, p);
    const radius = THREE.MathUtils.lerp(rStart, rEnd, Math.pow(u, 0.85));
    const N = frames.normals[i];
    const B = frames.binormals[i];
    for (let j = 0; j <= radialSegs; j++) {
      const v = j / radialSegs;
      const theta = v * Math.PI * 2;
      const sin = Math.sin(theta), cos = -Math.cos(theta);
      n.set(
        cos * N.x + sin * B.x,
        cos * N.y + sin * B.y,
        cos * N.z + sin * B.z
      ).normalize();
      target.positions.push(p.x + radius * n.x, p.y + radius * n.y, p.z + radius * n.z);
      target.normals.push(n.x, n.y, n.z);
      target.uvs.push(v, u);
    }
  }

  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = baseVertex + (radialSegs + 1) * i + j;
      const b = baseVertex + (radialSegs + 1) * (i + 1) + j;
      const c = baseVertex + (radialSegs + 1) * (i + 1) + (j + 1);
      const d = baseVertex + (radialSegs + 1) * i + (j + 1);
      target.indices.push(a, b, d, b, c, d);
    }
  }
}

function buildOakTreeData(rand, height, maxDepth, origin = new THREE.Vector3(), scale = 1.0) {
  const geomData = { positions: [], normals: [], uvs: [], indices: [] };
  const foliageAnchors = [];
  const baseRadius = height * 0.056;

  // Flared root buttresses grounding the oak solidly into the soil.
  const rootCount = 7;
  for (let r = 0; r < rootCount; r++) {
    const ang = (r / rootCount) * Math.PI * 2 + (rand() - 0.5) * 0.38;
    const len = baseRadius * (2.4 + rand() * 1.25);
    const curve = new THREE.CatmullRomCurve3([
      origin.clone().add(new THREE.Vector3(Math.cos(ang) * baseRadius * 0.22, height * 0.14, Math.sin(ang) * baseRadius * 0.22)),
      origin.clone().add(new THREE.Vector3(Math.cos(ang) * len * 0.48, height * 0.045, Math.sin(ang) * len * 0.48)),
      origin.clone().add(new THREE.Vector3(Math.cos(ang) * len * 0.86, 0.01, Math.sin(ang) * len * 0.86)),
      origin.clone().add(new THREE.Vector3(Math.cos(ang) * len, -0.10, Math.sin(ang) * len)),
    ]);
    appendTaperedTube(geomData, curve, baseRadius * 0.46, baseRadius * 0.12, 6, 7);
  }

  function growBranch(start, dir, length, radius, depth) {
    const gnarl = 0.24 * (1 + (maxDepth - depth) * 0.18);
    const mid1 = start.clone()
      .addScaledVector(dir, length * 0.38)
      .add(new THREE.Vector3((rand() - 0.5) * length * gnarl, length * 0.05, (rand() - 0.5) * length * gnarl));
    const mid2 = start.clone()
      .addScaledVector(dir, length * 0.72)
      .add(new THREE.Vector3((rand() - 0.5) * length * gnarl, length * 0.07, (rand() - 0.5) * length * gnarl));
    const end = start.clone()
      .addScaledVector(dir, length)
      .add(new THREE.Vector3((rand() - 0.5) * length * gnarl * 0.7, length * 0.06, (rand() - 0.5) * length * gnarl * 0.7));

    const curve = new THREE.CatmullRomCurve3([start, mid1, mid2, end]);
    const endRadius = radius * (depth === maxDepth ? 0.62 : 0.54);
    const tSegs = depth === maxDepth ? 8 : Math.max(4, depth + 2);
    const rSegs = depth === maxDepth ? 8 : Math.max(4, depth + 3);
    appendTaperedTube(geomData, curve, radius, endRadius, tSegs, rSegs);

    if (depth <= 1) {
      foliageAnchors.push({ pos: end.clone(), spread: Math.max(0.45, length * 0.78) * scale });
      foliageAnchors.push({ pos: mid2.clone(), spread: Math.max(0.35, length * 0.58) * scale });
      return;
    }

    const childCount = depth === maxDepth ? 4 : (rand() > 0.38 ? 3 : 2);
    for (let i = 0; i < childCount; i++) {
      const attach = depth === maxDepth ? (0.58 + (i / childCount) * 0.38) : (0.72 + rand() * 0.28);
      const branchStart = curve.getPointAt(Math.min(1, attach));
      const az = (i / childCount) * Math.PI * 2 + rand() * 1.1;
      const spreadAngle = depth === maxDepth ? (0.62 + rand() * 0.34) : (0.48 + rand() * 0.42);
      const childDir = new THREE.Vector3(
        dir.x * 0.55 + Math.cos(az) * Math.sin(spreadAngle),
        Math.max(0.18, dir.y * 0.65 + Math.cos(spreadAngle) * 0.58),
        dir.z * 0.55 + Math.sin(az) * Math.sin(spreadAngle)
      ).normalize();
      growBranch(
        branchStart,
        childDir,
        length * (depth === maxDepth ? 0.66 + rand() * 0.14 : 0.68 + rand() * 0.16),
        radius * (depth === maxDepth ? 0.52 : 0.62),
        depth - 1
      );
    }
  }

  // English oak main trunk bends naturally upward before spreading wide.
  const trunkDir = new THREE.Vector3((rand() - 0.5) * 0.12, 1.0, (rand() - 0.5) * 0.12).normalize();
  growBranch(origin.clone().add(new THREE.Vector3(0, -0.02, 0)), trunkDir, height * 0.44, baseRadius, maxDepth);

  const woodGeom = new THREE.BufferGeometry();
  woodGeom.setAttribute('position', new THREE.Float32BufferAttribute(geomData.positions, 3));
  woodGeom.setAttribute('normal', new THREE.Float32BufferAttribute(geomData.normals, 3));
  woodGeom.setAttribute('uv', new THREE.Float32BufferAttribute(geomData.uvs, 2));
  woodGeom.setIndex(geomData.indices);
  woodGeom.computeBoundingSphere();

  return { woodGeom, foliageAnchors };
}

export default {
  async mount(ctx, params) {
    const rand = seededRandom(params.seed);
    const root = new THREE.Group();
    root.name = 'forest-oak-root';
    const isLow = Boolean(ctx.quality.simplifiedShaders);
    const texRes = isLow ? 192 : 256;
    const depth = isLow ? Math.min(3, params.branchDepth) : params.branchDepth;
    const clusterTarget = isLow ? Math.min(params.leafClusters, 240) : params.leafClusters;

    const bark = makeBarkTextures(params.seed, texRes);
    const leafTex = makeOakLeafClusterTexture(params.seed, texRes);
    const soilTex = params.showGround ? makeSoilGrassTexture(params.seed, texRes) : null;

    const barkMat = new THREE.MeshStandardMaterial({
      map: bark.map,
      bumpMap: bark.bumpMap,
      bumpScale: 0.045,
      roughness: 0.92,
      metalness: 0.02,
    });
    const leafMat = new THREE.MeshStandardMaterial({
      map: leafTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.72,
      metalness: 0.02,
    });

    // Optional garden/forest ground disc grounded neatly at y = 0.
    if (params.showGround) {
      const groundRadius = params.groveCount > 0 ? Math.max(12, params.heightMeters * 1.65) : Math.max(5.5, params.heightMeters * 0.78);
      const groundGeom = new THREE.CircleGeometry(groundRadius, isLow ? 28 : 48);
      groundGeom.rotateX(-Math.PI / 2);
      const groundMat = new THREE.MeshStandardMaterial({ map: soilTex, roughness: 0.96, metalness: 0.0 });
      const ground = new THREE.Mesh(groundGeom, groundMat);
      ground.receiveShadow = true;
      ground.position.y = 0.002;
      root.add(ground);
    }

    // Build hero English Oak + optional surrounding forest grove
    const allAnchors = [];
    const heroData = buildOakTreeData(rand, params.heightMeters, depth, new THREE.Vector3(0, 0, 0), 1.0);
    const heroWood = new THREE.Mesh(heroData.woodGeom, barkMat);
    heroWood.castShadow = true;
    heroWood.receiveShadow = true;
    root.add(heroWood);
    allAnchors.push(...heroData.foliageAnchors);

    for (let g = 0; g < params.groveCount; g++) {
      const ang = (g / Math.max(1, params.groveCount)) * Math.PI * 2 + (rand() - 0.5) * 0.55;
      const dist = params.heightMeters * (0.78 + rand() * 0.65);
      const ox = Math.cos(ang) * dist;
      const oz = Math.sin(ang) * dist;
      const oy = ctx.getTerrainHeight ? ctx.getTerrainHeight(ox, oz) : 0;
      const h = params.heightMeters * (0.58 + rand() * 0.34);
      const tree = buildOakTreeData(rand, h, Math.max(2, depth - 1), new THREE.Vector3(ox, oy, oz), h / params.heightMeters);
      const mesh = new THREE.Mesh(tree.woodGeom, barkMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      allAnchors.push(...tree.foliageAnchors);
    }

    // Crossed quad card geometry for lush 3D volume per leaf cluster
    const cardPlaneA = new THREE.PlaneGeometry(1.18, 1.18);
    const leafCount = Math.min(900, Math.max(60, clusterTarget + params.groveCount * 85));
    const leafMesh = new THREE.InstancedMesh(cardPlaneA, leafMat, leafCount);
    leafMesh.castShadow = !isLow;
    leafMesh.receiveShadow = true;
    const leafBases = [];
    const color = new THREE.Color();
    const dummy = new THREE.Object3D();

    for (let i = 0; i < leafCount; i++) {
      const anchor = allAnchors[i % allAnchors.length];
      const theta = rand() * Math.PI * 2;
      const phi = (rand() - 0.45) * Math.PI * 0.72;
      const r = rand() * anchor.spread * 0.85;
      const px = anchor.pos.x + Math.cos(theta) * Math.cos(phi) * r;
      const py = anchor.pos.y + Math.sin(phi) * r * 0.72;
      const pz = anchor.pos.z + Math.sin(theta) * Math.cos(phi) * r;
      const rotX = (rand() - 0.5) * 1.1;
      const rotY = rand() * Math.PI * 2;
      const rotZ = (rand() - 0.5) * 0.9;
      const sc = (0.72 + rand() * 0.78) * Math.min(1.55, params.heightMeters / 6.2);
      const phase = rand() * Math.PI * 2;
      leafBases.push({ px, py, pz, rotX, rotY, rotZ, sc, phase });
      dummy.position.set(px, py, pz);
      dummy.rotation.set(rotX, rotY, rotZ);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      leafMesh.setMatrixAt(i, dummy.matrix);
      // Natural sunlit top / shaded underside hue variation
      const sunTint = Math.max(0, Math.min(1, (py / params.heightMeters) * 0.8 + rand() * 0.28));
      color.setHSL(0.24 + (rand() - 0.5) * 0.045, 0.42 + sunTint * 0.16, 0.48 + sunTint * 0.36);
      leafMesh.setColorAt(i, color);
    }
    leafMesh.instanceMatrix.needsUpdate = true;
    if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
    root.add(leafMesh);

    // Instanced garden grass blades around base
    const grassCount = isLow ? Math.min(params.gardenGrass, 180) : params.gardenGrass;
    let grassMesh = null;
    const grassBases = [];
    if (grassCount > 0) {
      const bladeGeom = new THREE.ConeGeometry(0.032, 0.34, 3);
      bladeGeom.translate(0, 0.17, 0);
      const bladeMat = new THREE.MeshStandardMaterial({ color: 0x5c7d34, roughness: 0.82, metalness: 0.0 });
      grassMesh = new THREE.InstancedMesh(bladeGeom, bladeMat, grassCount);
      grassMesh.receiveShadow = true;
      for (let i = 0; i < grassCount; i++) {
        const a = rand() * Math.PI * 2;
        const r = 0.65 + Math.pow(rand(), 0.72) * (params.heightMeters * 0.65);
        const gx = Math.cos(a) * r;
        const gz = Math.sin(a) * r;
        const gy = ctx.getTerrainHeight ? ctx.getTerrainHeight(gx, gz) : 0;
        const sc = 0.65 + rand() * 1.15;
        const ry = rand() * Math.PI * 2;
        const phase = rand() * Math.PI * 2;
        grassBases.push({ gx, gy, gz, sc, ry, phase });
        dummy.position.set(gx, gy, gz);
        dummy.rotation.set(0, ry, 0);
        dummy.scale.set(sc * 0.8, sc, sc * 0.8);
        dummy.updateMatrix();
        grassMesh.setMatrixAt(i, dummy.matrix);
        color.setHSL(0.22 + (rand() - 0.5) * 0.05, 0.45, 0.32 + rand() * 0.18);
        grassMesh.setColorAt(i, color);
      }
      grassMesh.instanceMatrix.needsUpdate = true;
      if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
      root.add(grassMesh);
    }

    // Subtle wildflowers dotted in garden soil
    if (params.wildflowers > 0) {
      const fGeom = new THREE.DodecahedronGeometry(0.055, 0);
      const fMat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.0 });
      const flowerMesh = new THREE.InstancedMesh(fGeom, fMat, params.wildflowers);
      const fColors = [0xf7d458, 0xf2eef4, 0xd8a1e8, 0xff9b7a];
      for (let i = 0; i < params.wildflowers; i++) {
        const a = rand() * Math.PI * 2;
        const r = 1.0 + rand() * params.heightMeters * 0.58;
        const fx = Math.cos(a) * r, fz = Math.sin(a) * r;
        const fy = (ctx.getTerrainHeight ? ctx.getTerrainHeight(fx, fz) : 0) + 0.14 + rand() * 0.14;
        dummy.position.set(fx, fy, fz);
        dummy.scale.setScalar(0.7 + rand() * 0.7);
        dummy.rotation.set(rand(), rand(), rand());
        dummy.updateMatrix();
        flowerMesh.setMatrixAt(i, dummy.matrix);
        color.setHex(fColors[i % fColors.length]);
        flowerMesh.setColorAt(i, color);
      }
      flowerMesh.instanceMatrix.needsUpdate = true;
      if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true;
      root.add(flowerMesh);
    }

    const normalized = ctx.addObject(root, params.id || 'forest-oak', { centerXZ: true });

    function update(_dt, elapsed) {
      const w = params.windStrength;
      // Gentle deterministic canopy breeze
      for (let i = 0; i < leafBases.length; i++) {
        const b = leafBases[i];
        const gust = Math.sin(elapsed * 1.15 + b.phase + b.px * 0.35) * 0.055 * w;
        const flutter = Math.sin(elapsed * 3.1 + b.phase * 1.7) * 0.032 * w;
        dummy.position.set(b.px + gust * 1.1, b.py + flutter * 0.3, b.pz + gust * 0.65);
        dummy.rotation.set(b.rotX + flutter, b.rotY + gust * 0.6, b.rotZ + gust);
        dummy.scale.setScalar(b.sc);
        dummy.updateMatrix();
        leafMesh.setMatrixAt(i, dummy.matrix);
      }
      leafMesh.instanceMatrix.needsUpdate = true;

      if (grassMesh) {
        for (let i = 0; i < grassBases.length; i++) {
          const g = grassBases[i];
          const bend = Math.sin(elapsed * 1.9 + g.phase + g.gx * 0.5) * 0.18 * w;
          dummy.position.set(g.gx, g.gy, g.gz);
          dummy.rotation.set(bend * 0.6, g.ry, bend);
          dummy.scale.set(g.sc * 0.8, g.sc, g.sc * 0.8);
          dummy.updateMatrix();
          grassMesh.setMatrixAt(i, dummy.matrix);
        }
        grassMesh.instanceMatrix.needsUpdate = true;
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
