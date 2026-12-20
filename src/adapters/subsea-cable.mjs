import * as THREE from 'three';
import { seededRandom, disposeHierarchy } from '../core/geometry.mjs';

export const paramsSchema = {
  type: 'object',
  properties: {
    seed: { type: 'integer', default: 7741, minimum: 0, maximum: 100000 },
    peelProgress: { type: 'number', default: 0.72, minimum: 0, maximum: 1 },
    pulseSpeed: { type: 'number', default: 1.0, minimum: 0.1, maximum: 4.0 },
    particleCount: { type: 'integer', default: 110, minimum: 0, maximum: 400 },
  },
};

function makeJacketTexture(seed, res = 256) {
  const rand = seededRandom(seed + 19);
  const c = document.createElement('canvas');
  const b = document.createElement('canvas');
  c.width = b.width = res;
  c.height = b.height = res;
  const cc = c.getContext('2d');
  const bc = b.getContext('2d');
  cc.fillStyle = '#18212b';
  cc.fillRect(0, 0, res, res);
  bc.fillStyle = 'rgb(128,128,128)';
  bc.fillRect(0, 0, res, res);

  // Subtle ribbed HDPE marine jacket micro-grain + subtle yellow telemetry stripe
  for (let i = 0; i < 180; i++) {
    const y = rand() * res;
    cc.fillStyle = rand() > 0.5 ? 'rgba(38,52,66,0.35)' : 'rgba(10,14,19,0.45)';
    cc.fillRect(0, y, res, 1 + rand() * 3);
    bc.fillStyle = rand() > 0.5 ? 'rgba(165,165,165,0.28)' : 'rgba(90,90,90,0.32)';
    bc.fillRect(0, y, res, 1 + rand() * 2);
  }
  cc.fillStyle = 'rgba(229,165,44,0.85)';
  cc.fillRect(0, res * 0.44, res, 14);

  const map = new THREE.CanvasTexture(c);
  const bumpMap = new THREE.CanvasTexture(b);
  map.wrapS = map.wrapT = bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bumpMap };
}

function makeBrushedCopperTexture(seed, res = 256) {
  const rand = seededRandom(seed + 53);
  const c = document.createElement('canvas');
  c.width = c.height = res;
  const cc = c.getContext('2d');
  cc.fillStyle = '#b8683a';
  cc.fillRect(0, 0, res, res);
  for (let i = 0; i < 240; i++) {
    const x = rand() * res;
    cc.fillStyle = rand() > 0.5 ? 'rgba(228,154,96,0.28)' : 'rgba(116,58,28,0.28)';
    cc.fillRect(x, 0, 1 + rand() * 2, res);
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** Build a helical strand wrapping around the cable axis (X). */
function buildHelixTube(radius, xStart, xEnd, angleOffset, turns, strandRadius, segs = 28) {
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const x = THREE.MathUtils.lerp(xStart, xEnd, u);
    const theta = angleOffset + u * Math.PI * 2 * turns;
    pts.push(new THREE.Vector3(x, Math.cos(theta) * radius, Math.sin(theta) * radius));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), segs, strandRadius, 7, false);
}

/**
 * Studio-grade concentric subsea fiber-optic cable cutaway:
 * 1) Outer HDPE marine jacket (textured + yellow stripe)
 * 2) Helical outer galvanized steel armor wire cage (18 strands)
 * 3) Bitumen/bedding dark elastomer sleeve
 * 4) Inner structural steel wire wrap (12 strands)
 * 5) Brushed copper power conductor tube (10 kV DC to repeaters)
 * 6) Translucent polycarbonate pressure insulation cylinder
 * 7) Stainless inner water-block tube + central petroleum-gel collar
 * 8) 8 hair-thin glowing optical silica fibers + animated infrared/cyan laser data packets
 * + Subtle deep-sea abyssal particle drift + studio pedestal grounding ring.
 */
export default {
  async mount(ctx, params) {
    const root = new THREE.Group();
    root.name = 'subsea-cable-cutaway';
    const isLow = Boolean(ctx.quality.simplifiedShaders);
    const segs = isLow ? 28 : 44;

    const jacketTex = makeJacketTexture(params.seed, isLow ? 192 : 256);
    const copperMap = makeBrushedCopperTexture(params.seed, isLow ? 192 : 256);

    const cable = new THREE.Group();
    cable.position.set(0, 0.85, 0);
    cable.rotation.z = 0.14;
    cable.rotation.y = -0.62;
    root.add(cable);

    // Helper: cylinder oriented along X axis
    const cylX = (r, len, s = segs) => {
      const g = new THREE.CylinderGeometry(r, r, len, s);
      g.rotateZ(Math.PI / 2);
      return g;
    };

    const jacketMat = new THREE.MeshStandardMaterial({
      map: jacketTex.map,
      bumpMap: jacketTex.bumpMap,
      bumpScale: 0.018,
      roughness: 0.68,
      metalness: 0.08,
    });
    const steelOuterMat = new THREE.MeshStandardMaterial({
      color: 0xaab4c0,
      roughness: 0.30,
      metalness: 0.88,
    });
    const bitumenMat = new THREE.MeshStandardMaterial({
      color: 0x161a1f,
      roughness: 0.86,
      metalness: 0.06,
    });
    const steelInnerMat = new THREE.MeshStandardMaterial({
      color: 0xc2cbd6,
      roughness: 0.24,
      metalness: 0.92,
    });
    const copperMat = new THREE.MeshStandardMaterial({
      map: copperMap,
      roughness: 0.26,
      metalness: 0.90,
    });
    const polyMat = new THREE.MeshStandardMaterial({
      color: 0x6ea8c9,
      transparent: true,
      opacity: 0.42,
      roughness: 0.18,
      metalness: 0.08,
      depthWrite: false,
    });
    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0xd0d8e0,
      roughness: 0.22,
      metalness: 0.92,
    });
    const fiberGlassMat = new THREE.MeshStandardMaterial({
      color: 0x35d6f2,
      emissive: 0x0c7f99,
      emissiveIntensity: 0.85,
      roughness: 0.18,
      metalness: 0.1,
    });

    // Stepped concentric architectural cutaway along X (left = armored exterior -> right = exposed laser cores)
    const jacket = new THREE.Mesh(cylX(0.46, 2.2), jacketMat);
    jacket.position.x = -1.65;
    jacket.castShadow = true;
    cable.add(jacket);

    // Outer steel armor ring collar (clean bevel endcap)
    const outerCollar = new THREE.Mesh(new THREE.TorusGeometry(0.455, 0.022, 10, segs), steelOuterMat);
    outerCollar.rotation.y = Math.PI / 2;
    outerCollar.position.x = -0.55;
    cable.add(outerCollar);

    // 18 helical galvanized steel outer armor strands
    const outerStrandsGroup = new THREE.Group();
    const outerCount = 18;
    for (let i = 0; i < outerCount; i++) {
      const ang = (i / outerCount) * Math.PI * 2;
      const geo = buildHelixTube(0.405, -0.62, 0.35, ang, 0.28, 0.036, isLow ? 16 : 24);
      const m = new THREE.Mesh(geo, steelOuterMat);
      m.castShadow = !isLow;
      outerStrandsGroup.add(m);
    }
    cable.add(outerStrandsGroup);

    // Bitumen water-sealing bedding layer
    const bedding = new THREE.Mesh(cylX(0.365, 1.35), bitumenMat);
    bedding.position.x = -0.05;
    cable.add(bedding);

    // 12 inner counter-wound armor strands
    const innerStrandsGroup = new THREE.Group();
    const innerCount = 12;
    for (let i = 0; i < innerCount; i++) {
      const ang = (i / innerCount) * Math.PI * 2;
      const geo = buildHelixTube(0.33, 0.15, 0.95, ang, -0.22, 0.028, isLow ? 14 : 20);
      innerStrandsGroup.add(new THREE.Mesh(geo, steelInnerMat));
    }
    cable.add(innerStrandsGroup);

    // Brushed copper power conductor tube (feeds repeaters at 10 kV DC)
    const copperTube = new THREE.Mesh(cylX(0.265, 1.15), copperMat);
    copperTube.position.x = 0.85;
    copperTube.castShadow = true;
    cable.add(copperTube);

    // Translucent polycarbonate pressure insulation
    const polyInsul = new THREE.Mesh(cylX(0.215, 1.05), polyMat);
    polyInsul.position.x = 1.48;
    cable.add(polyInsul);

    // Stainless steel inner water-block core tube
    const steelCore = new THREE.Mesh(cylX(0.145, 0.85), tubeMat);
    steelCore.position.x = 1.72;
    cable.add(steelCore);

    // Exposed optical silica fiber bundle (8 hairline cores fanning subtly at the cut face)
    const fiberCount = 8;
    const fiberCurves = [];
    for (let i = 0; i < fiberCount; i++) {
      const ang = (i / fiberCount) * Math.PI * 2;
      const r0 = 0.058;
      const r1 = 0.115;
      const c = new THREE.CatmullRomCurve3([
        new THREE.Vector3(1.95, Math.cos(ang) * r0, Math.sin(ang) * r0),
        new THREE.Vector3(2.38, Math.cos(ang) * (r0 * 1.18), Math.sin(ang) * (r0 * 1.18)),
        new THREE.Vector3(2.85, Math.cos(ang) * r1, Math.sin(ang) * r1),
      ]);
      fiberCurves.push(c);
      cable.add(new THREE.Mesh(new THREE.TubeGeometry(c, 16, 0.012, 8, false), fiberGlassMat));
    }

    // Animated optical laser data packets pulsing along the 8 fiber strands
    const packetCount = fiberCount * 3;
    const packetGeo = new THREE.SphereGeometry(0.025, 10, 10);
    const packetMat = new THREE.MeshBasicMaterial({ color: 0xbcf6ff });
    const packetMesh = new THREE.InstancedMesh(packetGeo, packetMat, packetCount);
    cable.add(packetMesh);

    // Glowing optical repeater ring accent around the copper-poly boundary
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38e2ff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const pulseRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.012, 8, 36), ringMat);
    pulseRing.rotation.y = Math.PI / 2;
    pulseRing.position.x = 1.42;
    cable.add(pulseRing);

    // Subtle deep-sea abyssal particle drift (marine snow)
    const pCount = isLow ? Math.min(params.particleCount, 75) : params.particleCount;
    let marineSnow = null;
    const rand = seededRandom(params.seed + 404);
    const pPos = new Float32Array(pCount * 3);
    const pSeeds = [];
    for (let i = 0; i < pCount; i++) {
      const x = (rand() - 0.5) * 8.5;
      const y = rand() * 3.0;
      const z = (rand() - 0.5) * 6.0;
      pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
      pSeeds.push({ x, y, z, phase: rand() * Math.PI * 2, speed: 0.14 + rand() * 0.2 });
    }
    if (pCount > 0) {
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
      const pMat = new THREE.PointsMaterial({
        color: 0x8ad8f0, size: 0.032, transparent: true, opacity: 0.48, depthWrite: false,
      });
      marineSnow = new THREE.Points(pGeo, pMat);
      root.add(marineSnow);
    }

    const normalized = ctx.addObject(root, params.id || 'subsea-cable', { centerXZ: true });
    const dummy = new THREE.Object3D();
    const tmp = new THREE.Vector3();

    function update(_dt, elapsed) {
      // Gentle living hero drift (never static)
      cable.rotation.y = -0.62 + Math.sin(elapsed * 0.42) * 0.10;
      cable.position.y = 0.85 + Math.sin(elapsed * 0.72) * 0.035;

      // Subtle optical repeater ring breathing pulse
      const pr = 1.0 + Math.sin(elapsed * 2.8) * 0.08;
      pulseRing.scale.setScalar(pr);
      ringMat.opacity = 0.45 + 0.35 * (0.5 + 0.5 * Math.sin(elapsed * 2.8));

      // Laser data packets zip smoothly along all 8 exposed silica fibers
      let idx = 0;
      for (let f = 0; f < fiberCurves.length; f++) {
        const curve = fiberCurves[f];
        for (let k = 0; k < 3; k++) {
          const u = ((k / 3) + elapsed * 0.65 * params.pulseSpeed + f * 0.11) % 1;
          curve.getPointAt(u, tmp);
          dummy.position.copy(tmp);
          dummy.scale.set(1.8, 0.85, 0.85);
          dummy.updateMatrix();
          packetMesh.setMatrixAt(idx++, dummy.matrix);
        }
      }
      packetMesh.instanceMatrix.needsUpdate = true;

      // Gentle marine snow drift
      if (marineSnow) {
        const arr = marineSnow.geometry.attributes.position.array;
        for (let i = 0; i < pSeeds.length; i++) {
          const s = pSeeds[i];
          arr[i * 3] = s.x + Math.sin(elapsed * 0.5 + s.phase) * 0.18;
          arr[i * 3 + 1] = ((s.y + elapsed * s.speed * 0.22) % 3.0);
        }
        marineSnow.geometry.attributes.position.needsUpdate = true;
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
