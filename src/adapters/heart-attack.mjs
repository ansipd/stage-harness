import * as THREE from 'three';
import { seededRandom, disposeHierarchy } from '../core/geometry.mjs';

export const paramsSchema = {
  type: 'object',
  properties: {
    seed: { type: 'integer', default: 9012, minimum: 0, maximum: 100000 },
    blockageStartSec: { type: 'number', default: 3.0, minimum: 0, maximum: 60 },
    fullClotSec: { type: 'number', default: 9.0, minimum: 0.5, maximum: 120 },
    rbcCount: { type: 'integer', default: 96, minimum: 20, maximum: 240 },
    showRibcage: { type: 'boolean', default: true },
  },
};

function smooth(edge0, edge1, x) {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Pure deterministic cardiac cycle math:
 * Returns realistic "lub-dub" pulse amplitude, plaque buildup [0..1],
 * clot occlusion [0..1], ischemia tissue shift [0..1], and flow speed factor.
 */
export function computeCardiacState(elapsed, { blockageStartSec = 3.0, fullClotSec = 9.0 } = {}) {
  const plaque = smooth(Math.max(0, blockageStartSec - 2.0), blockageStartSec + (fullClotSec - blockageStartSec) * 0.55, elapsed);
  const clot = smooth(blockageStartSec, fullClotSec, elapsed);
  const ischemia = smooth(blockageStartSec + 1.0, fullClotSec + 3.0, elapsed);

  // Heart rate rises from calm 72 BPM -> stressed 118 BPM -> weak erratic beats.
  const bpm = 72 + plaque * 30 + clot * 16;
  const phase = (elapsed * bpm) / 60;
  const frac = phase - Math.floor(phase);
  // Dual systolic ("lub") + atrial/valvular ("dub") peaks
  const lub = Math.exp(-Math.pow((frac - 0.12) / 0.055, 2));
  const dub = Math.exp(-Math.pow((frac - 0.31) / 0.045, 2)) * 0.58;
  const flutter = ischemia * Math.sin(elapsed * 26.0) * 0.18;
  const strength = 1.0 - ischemia * 0.42;
  const beat = Math.max(0, (lub + dub) * strength + flutter);
  const flowSpeed = Math.max(0.06, 1.0 - clot * 0.92);

  return { bpm, beat, plaque, clot, ischemia, flowSpeed };
}

/** Organic visceral myocardium PBR textures (mottled muscle, fat streaks, branching vessels — no tiger stripes). */
function makeMyocardiumTextures(seed, res = 256) {
  const rand = seededRandom(seed + 11);
  const cCanvas = document.createElement('canvas');
  const bCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  cCanvas.width = bCanvas.width = rCanvas.width = res;
  cCanvas.height = bCanvas.height = rCanvas.height = res;
  const cc = cCanvas.getContext('2d');
  const bc = bCanvas.getContext('2d');
  const rc = rCanvas.getContext('2d');

  cc.fillStyle = '#6f1d28';
  cc.fillRect(0, 0, res, res);
  bc.fillStyle = 'rgb(128,128,128)';
  bc.fillRect(0, 0, res, res);
  rc.fillStyle = 'rgb(155,155,155)';
  rc.fillRect(0, 0, res, res);

  // Soft mottled visceral tissue variation (breaks up plastic uniformity)
  for (let i = 0; i < 420; i++) {
    const x = rand() * res;
    const y = rand() * res;
    const r = 6 + rand() * 24;
    const shade = rand();
    if (shade > 0.65) {
      cc.fillStyle = `rgba(128,38,48,${(0.10 + rand() * 0.12).toFixed(2)})`;
      rc.fillStyle = 'rgba(130,130,130,0.22)';
    } else if (shade > 0.25) {
      cc.fillStyle = `rgba(74,16,28,${(0.12 + rand() * 0.14).toFixed(2)})`;
      rc.fillStyle = 'rgba(182,182,182,0.22)';
    } else {
      cc.fillStyle = `rgba(176,128,74,${(0.05 + rand() * 0.08).toFixed(2)})`;
      rc.fillStyle = 'rgba(195,195,195,0.25)';
    }
    cc.beginPath(); cc.ellipse(x, y, r, r * (0.45 + rand() * 0.55), rand() * Math.PI, 0, Math.PI * 2); cc.fill();
    rc.beginPath(); rc.ellipse(x, y, r, r * (0.45 + rand() * 0.55), rand() * Math.PI, 0, Math.PI * 2); rc.fill();
  }

  // Fine oblique muscle fascicles (subtle bump relief, varied angles)
  for (let i = 0; i < 220; i++) {
    const x0 = rand() * res;
    const y0 = rand() * res;
    const ang = -0.55 + (rand() - 0.5) * 0.9;
    const len = 18 + rand() * 48;
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;
    const light = rand() > 0.5;
    cc.strokeStyle = light ? 'rgba(146,52,60,0.12)' : 'rgba(54,10,18,0.16)';
    bc.strokeStyle = light ? 'rgba(168,168,168,0.22)' : 'rgba(92,92,92,0.24)';
    cc.lineWidth = bc.lineWidth = 0.8 + rand() * 2.0;
    cc.beginPath(); bc.beginPath();
    cc.moveTo(x0, y0); bc.moveTo(x0, y0);
    cc.quadraticCurveTo((x0 + x1) * 0.5 + (rand() - 0.5) * 10, (y0 + y1) * 0.5 + (rand() - 0.5) * 10, x1, y1);
    bc.quadraticCurveTo((x0 + x1) * 0.5 + (rand() - 0.5) * 10, (y0 + y1) * 0.5 + (rand() - 0.5) * 10, x1, y1);
    cc.stroke(); bc.stroke();
  }

  // Fine branching sub-epicardial capillary network
  for (let v = 0; v < 26; v++) {
    let vx = rand() * res;
    let vy = rand() * res;
    let dir = rand() * Math.PI * 2;
    const dark = rand() > 0.45;
    cc.strokeStyle = dark ? 'rgba(42,10,22,0.34)' : 'rgba(148,30,44,0.26)';
    bc.strokeStyle = 'rgba(175,175,175,0.25)';
    cc.lineWidth = bc.lineWidth = 0.8 + rand() * 1.4;
    cc.beginPath(); bc.beginPath();
    cc.moveTo(vx, vy); bc.moveTo(vx, vy);
    for (let s = 0; s < 10; s++) {
      dir += (rand() - 0.5) * 0.9;
      vx += Math.cos(dir) * 9;
      vy += Math.sin(dir) * 9;
      cc.lineTo(vx, vy); bc.lineTo(vx, vy);
    }
    cc.stroke(); bc.stroke();
  }

  const map = new THREE.CanvasTexture(cCanvas);
  const bumpMap = new THREE.CanvasTexture(bCanvas);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  map.wrapS = map.wrapT = bumpMap.wrapS = bumpMap.wrapT = roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bumpMap, roughnessMap };
}

function makePlaqueTexture(seed, res = 128) {
  const rand = seededRandom(seed + 53);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = res;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#c89b3c';
  ctx.fillRect(0, 0, res, res);
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(232,198,104,0.36)' : 'rgba(142,96,28,0.38)';
    ctx.beginPath(); ctx.arc(rand() * res, rand() * res, 2 + rand() * 8, 0, Math.PI * 2); ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Sculpt a continuous organic human heart ventricular mass (tapered apex down-left, anterior sulcus). */
function buildSculptedVentricleGeometry(segs = 36) {
  const geo = new THREE.SphereGeometry(0.56, segs, segs);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const yn = v.y / 0.56; // [-1 bottom apex .. +1 top base]

    // Taper smoothly toward the lower apex & broaden across the upper ventricles
    const apexTaper = yn < 0 ? 1.0 + yn * 0.58 : 1.0 - Math.pow(yn, 2.2) * 0.14;
    let x = v.x * 0.94 * apexTaper;
    let y = v.y * 1.18;
    let z = v.z * 0.78 * (0.95 + (1 - Math.abs(yn)) * 0.12);

    // Classic leftward anatomical tilt of the ventricular apex
    if (yn < 0.25) {
      const k = Math.pow(Math.max(0, (0.25 - yn) / 1.25), 1.4);
      x += k * 0.22;
      z += k * 0.05;
    }

    // Slight flattening on the anterior face + subtle interventricular groove (sulcus)
    if (z > 0) {
      const sulcusX = 0.02 + (0.2 - yn) * 0.12;
      const dist = Math.abs(x - sulcusX);
      const groove = Math.exp(-Math.pow(dist / 0.075, 2)) * 0.048 * Math.max(0, 1 - Math.abs(yn + 0.08));
      z -= groove;
    }

    // Right ventricular bulge on viewer-left upper anterior side
    const rvBulge = Math.exp(-Math.pow((x + 0.22) / 0.26, 2) - Math.pow((yn - 0.15) / 0.55, 2));
    z += rvBulge * (z > 0 ? 0.07 : 0.02);

    // Gentle organic surface irregularity so it reads as sculpted tissue, not math sphere
    const organic =
      Math.sin(v.x * 7.2 + v.y * 5.4) * 0.011 +
      Math.cos(v.z * 8.1 - v.y * 4.3) * 0.009;
    pos.setXYZ(i, x + organic, y, z + organic * 0.8);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Build a biconcave red blood cell disc profile using LatheGeometry. */
function buildRbcGeometry(radius = 0.016, segs = 12) {
  const pts = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const r = Math.max(0.0005, t * radius);
    const rim = Math.sin(t * Math.PI);
    const halfThick = radius * (0.14 + 0.30 * Math.pow(rim, 1.3));
    pts.push(new THREE.Vector2(r, halfThick));
  }
  for (let i = 8; i >= 0; i--) {
    const t = i / 8;
    const r = Math.max(0.0005, t * radius);
    const rim = Math.sin(t * Math.PI);
    const halfThick = radius * (0.14 + 0.30 * Math.pow(rim, 1.3));
    pts.push(new THREE.Vector2(r, -halfThick));
  }
  return new THREE.LatheGeometry(pts, segs);
}

export default {
  async mount(ctx, params) {
    const root = new THREE.Group();
    root.name = 'heart-attack-anatomy';
    const isLow = Boolean(ctx.quality.simplifiedShaders);
    const segs = isLow ? 28 : 42;

    const myoTex = makeMyocardiumTextures(params.seed, isLow ? 192 : 256);
    const plaqueTex = makePlaqueTexture(params.seed, 128);

    // Moist visceral tissue: high-ish roughness map + soft subtle sheen (no harsh plastic spots)
    const muscleOpts = {
      map: myoTex.map,
      bumpMap: myoTex.bumpMap,
      bumpScale: 0.022,
      roughnessMap: myoTex.roughnessMap,
      roughness: 0.68,
      metalness: 0.03,
    };
    const healthyMuscleMat = new THREE.MeshStandardMaterial({ ...muscleOpts, color: 0xba4650 });
    const ischemicMat = new THREE.MeshStandardMaterial({
      ...muscleOpts,
      color: 0xba4650,
      emissive: 0x16050e,
      emissiveIntensity: 0.18,
    });
    // Anatomically accurate muted venous blue-violet & deep oxblood aorta
    const veinMat = new THREE.MeshStandardMaterial({ color: 0x354f72, roughness: 0.58, metalness: 0.04, bumpMap: myoTex.bumpMap, bumpScale: 0.008 });
    const aortaMat = new THREE.MeshStandardMaterial({ color: 0x9b303a, roughness: 0.52, metalness: 0.04, bumpMap: myoTex.bumpMap, bumpScale: 0.01 });
    const fatMat = new THREE.MeshStandardMaterial({ color: 0xc9a363, roughness: 0.78, metalness: 0.02 });
    const surfaceVesselMat = new THREE.MeshStandardMaterial({ color: 0x45121d, roughness: 0.5, metalness: 0.04 });

    // 1) Subtle curved posterior ribcage silhouette (NO vertical sternum bar blocking the cutaway!)
    if (params.showRibcage) {
      const cageGroup = new THREE.Group();
      const ribMat = new THREE.MeshStandardMaterial({
        color: 0xaab7c7, transparent: true, opacity: 0.13, roughness: 0.68, metalness: 0.05, depthWrite: false,
      });
      for (let r = 0; r < 6; r++) {
        const y = 0.62 + r * 0.25;
        const radX = 1.28 - Math.abs(r - 2.5) * 0.08;
        const radZ = 0.72 - Math.abs(r - 2.5) * 0.04;
        const pts = [];
        for (let k = 0; k <= 14; k++) {
          const ang = -Math.PI * 0.58 + (k / 14) * Math.PI * 1.16;
          pts.push(new THREE.Vector3(Math.sin(ang) * radX, y - Math.cos(ang) * 0.09, -Math.cos(ang) * radZ - 0.18));
        }
        const ribGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), isLow ? 16 : 24, 0.032, 6, false);
        cageGroup.add(new THREE.Mesh(ribGeo, ribMat));
      }
      root.add(cageGroup);
    }

    // 2) Sculpted Anatomical Heart Assembly
    const heartGroup = new THREE.Group();
    heartGroup.position.set(0.02, 1.22, 0.04);
    heartGroup.rotation.z = -0.14;
    heartGroup.rotation.y = -0.12;
    root.add(heartGroup);

    // Continuous sculpted ventricular mass (replaces twin balloon spheres)
    const ventricleGeo = buildSculptedVentricleGeometry(segs);
    const ventricleMesh = new THREE.Mesh(ventricleGeo, ischemicMat);
    ventricleMesh.castShadow = true;
    ventricleMesh.receiveShadow = true;
    heartGroup.add(ventricleMesh);

    // Right & Left Auricles / Atria tucked naturally at the superior base
    const raGeo = new THREE.SphereGeometry(0.24, Math.max(16, segs - 8), Math.max(14, segs - 10));
    raGeo.scale(1.05, 0.92, 0.85);
    const rightAtrium = new THREE.Mesh(raGeo, healthyMuscleMat);
    rightAtrium.position.set(-0.34, 0.36, -0.02);
    rightAtrium.rotation.z = 0.25;
    heartGroup.add(rightAtrium);

    const laGeo = new THREE.SphereGeometry(0.22, Math.max(16, segs - 8), Math.max(14, segs - 10));
    laGeo.scale(1.0, 0.86, 0.82);
    const leftAtrium = new THREE.Mesh(laGeo, healthyMuscleMat);
    leftAtrium.position.set(0.26, 0.38, -0.10);
    heartGroup.add(leftAtrium);

    // Epicardial yellow adipose (fat) cushions flanking the coronary sulcus & LAD
    const fatCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.36, 0.24, 0.26),
      new THREE.Vector3(-0.08, 0.27, 0.37),
      new THREE.Vector3(0.22, 0.25, 0.30),
    ]);
    heartGroup.add(new THREE.Mesh(new THREE.TubeGeometry(fatCurve, 18, 0.048, 8, false), fatMat));

    const fatLadCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.02, 0.24, 0.37),
      new THREE.Vector3(0.06, 0.04, 0.42),
      new THREE.Vector3(0.15, -0.22, 0.37),
      new THREE.Vector3(0.22, -0.44, 0.24),
    ]);
    heartGroup.add(new THREE.Mesh(new THREE.TubeGeometry(fatLadCurve, 20, 0.036, 7, false), fatMat));

    // Aortic Arch + 3 superior great vessels (brachiocephalic, left carotid, left subclavian)
    const aortaCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.01, 0.36, 0.04),
      new THREE.Vector3(0.02, 0.66, 0.00),
      new THREE.Vector3(0.14, 0.83, -0.10),
      new THREE.Vector3(0.26, 0.72, -0.24),
      new THREE.Vector3(0.22, 0.30, -0.32),
    ]);
    heartGroup.add(new THREE.Mesh(new THREE.TubeGeometry(aortaCurve, 28, 0.112, 12, false), aortaMat));

    const branchDefs = [
      [new THREE.Vector3(0.03, 0.72, -0.02), new THREE.Vector3(-0.02, 0.96, -0.02), 0.038],
      [new THREE.Vector3(0.11, 0.81, -0.07), new THREE.Vector3(0.10, 1.00, -0.07), 0.030],
      [new THREE.Vector3(0.19, 0.80, -0.15), new THREE.Vector3(0.21, 0.98, -0.16), 0.032],
    ];
    for (const [bStart, bEnd, rad] of branchDefs) {
      const mid = bStart.clone().lerp(bEnd, 0.5).add(new THREE.Vector3(0, 0.03, 0));
      heartGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([bStart, mid, bEnd]), 8, rad, 8, false), aortaMat));
    }

    // Superior Vena Cava
    const svcCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.36, 0.36, -0.05),
      new THREE.Vector3(-0.36, 0.84, -0.08),
    ]);
    heartGroup.add(new THREE.Mesh(new THREE.TubeGeometry(svcCurve, 12, 0.088, 10, false), veinMat));

    // Pulmonary Trunk splitting toward left lung
    const pulmCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.16, 0.30, 0.19),
      new THREE.Vector3(-0.05, 0.54, 0.15),
      new THREE.Vector3(0.16, 0.60, 0.04),
      new THREE.Vector3(0.38, 0.56, -0.07),
    ]);
    heartGroup.add(new THREE.Mesh(new THREE.TubeGeometry(pulmCurve, 18, 0.082, 10, false), veinMat));

    // Fine diagonal surface coronary branches wrapping around myocardium
    const diagCurves = [
      [new THREE.Vector3(0.06, 0.06, 0.44), new THREE.Vector3(0.26, -0.02, 0.37), new THREE.Vector3(0.38, -0.14, 0.22)],
      [new THREE.Vector3(0.12, -0.12, 0.42), new THREE.Vector3(0.30, -0.22, 0.30), new THREE.Vector3(0.36, -0.34, 0.14)],
      [new THREE.Vector3(-0.14, 0.22, 0.34), new THREE.Vector3(-0.32, 0.05, 0.31), new THREE.Vector3(-0.34, -0.18, 0.22)],
    ];
    for (const pts of diagCurves) {
      heartGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.015, 6, false), surfaceVesselMat));
    }

    // 3) Anterior Coronary Artery (LAD) cutaway showing flowing RBCs, lipid plaque & thrombus clot
    const arteryCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.03, 0.28, 0.41),
      new THREE.Vector3(0.03, 0.11, 0.46),
      new THREE.Vector3(0.09, -0.07, 0.47),
      new THREE.Vector3(0.16, -0.25, 0.42),
      new THREE.Vector3(0.22, -0.44, 0.30),
    ]);
    const arteryWallMat = new THREE.MeshStandardMaterial({
      color: 0xd96874, transparent: true, opacity: 0.36, roughness: 0.35, metalness: 0.04, depthWrite: false,
    });
    heartGroup.add(new THREE.Mesh(new THREE.TubeGeometry(arteryCurve, 32, 0.056, 12, false), arteryWallMat));

    // Smooth lipid plaque mounds narrowing the lumen (embedded inside wall, not floating almonds)
    const clotAnchor = arteryCurve.getPointAt(0.45);
    const plaqueMat = new THREE.MeshStandardMaterial({
      map: plaqueTex, color: 0xdfb24c, roughness: 0.72, metalness: 0.01,
      emissive: 0x422b04, emissiveIntensity: 0.16,
    });
    const plaqueA = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 12), plaqueMat);
    plaqueA.position.copy(clotAnchor).add(new THREE.Vector3(-0.025, 0.008, -0.004));
    const plaqueB = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 12), plaqueMat);
    plaqueB.position.copy(clotAnchor).add(new THREE.Vector3(0.025, -0.008, -0.004));
    heartGroup.add(plaqueA, plaqueB);

    // Dark crimson thrombus clot sealing the narrowed lumen
    const clotMat = new THREE.MeshStandardMaterial({
      color: 0x47060d, roughness: 0.42, metalness: 0.06, emissive: 0x2e0206, emissiveIntensity: 0.45,
    });
    const clotMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.044, 1), clotMat);
    clotMesh.position.copy(clotAnchor);
    clotMesh.scale.set(0.001, 0.001, 0.001);
    heartGroup.add(clotMesh);

    // Subtle ischemic distress halo over oxygen-starved apex
    const distressMat = new THREE.MeshBasicMaterial({
      color: 0xe63552, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const distressRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.34, 40), distressMat);
    distressRing.position.set(0.18, -0.26, 0.48);
    heartGroup.add(distressRing);

    // 4) Biconcave Red Blood Cells streaming through coronary artery
    const rbcCount = isLow ? Math.min(params.rbcCount, 64) : params.rbcCount;
    const rbcGeo = buildRbcGeometry(0.017, 10);
    const rbcMat = new THREE.MeshStandardMaterial({
      color: 0xcf192d, roughness: 0.38, metalness: 0.04, emissive: 0x4d060f, emissiveIntensity: 0.25,
    });
    const rbcMesh = new THREE.InstancedMesh(rbcGeo, rbcMat, rbcCount);
    const rand = seededRandom(params.seed + 303);
    const rbcSeeds = [];
    for (let i = 0; i < rbcCount; i++) {
      rbcSeeds.push({
        baseU: i / rbcCount,
        radial: (rand() - 0.5) * 0.024,
        angle: rand() * Math.PI * 2,
        spin: rand() * Math.PI * 2,
      });
    }
    heartGroup.add(rbcMesh);

    const normalized = ctx.addObject(root, params.id || 'heart-attack', { centerXZ: true });
    const dummy = new THREE.Object3D();
    const tmpPos = new THREE.Vector3();
    const tmpTan = new THREE.Vector3();
    const healthyColor = new THREE.Color(0xba4650);
    const ischemicColor = new THREE.Color(0x4b3556);

    function update(_dt, elapsed) {
      const state = computeCardiacState(elapsed, {
        blockageStartSec: params.blockageStartSec,
        fullClotSec: params.fullClotSec,
      });

      // Realistic lub-dub ventricular contraction
      const s = 1.0 + state.beat * 0.075;
      const sy = 1.0 + state.beat * 0.05;
      heartGroup.scale.set(s, sy, s);
      rightAtrium.scale.setScalar(1.0 + state.beat * 0.085);
      leftAtrium.scale.setScalar(1.0 + state.beat * 0.085);

      // Tissue shifts realistically from rich healthy crimson to dusky ischemic purple-slate
      ischemicMat.color.copy(healthyColor).lerp(ischemicColor, state.ischemia * 0.85);
      ischemicMat.emissive.setHex(state.ischemia > 0.2 ? 0x200824 : 0x16050e);

      // Swell lipid plaque cushions & crimson thrombus clot
      const pScale = 0.28 + state.plaque * 0.82;
      plaqueA.scale.set(0.68 * pScale, 1.45 * Math.max(0.55, pScale), 0.78 * pScale);
      plaqueB.scale.set(0.68 * pScale, 1.45 * Math.max(0.55, pScale), 0.78 * pScale);
      const cScale = Math.max(0.001, state.clot * 1.12);
      clotMesh.scale.set(cScale * 0.96, cScale * 1.25, cScale * 0.96);

      if (state.ischemia > 0.05) {
        const pulseU = (elapsed * 1.35) % 1;
        distressRing.scale.setScalar(0.65 + pulseU * 1.25);
        distressMat.opacity = (1 - pulseU) * 0.45 * state.ischemia;
      } else {
        distressMat.opacity = 0;
      }

      // Red blood cells slow down and jam behind clot at u = 0.42
      for (let i = 0; i < rbcSeeds.length; i++) {
        const cell = rbcSeeds[i];
        let u = (cell.baseU + elapsed * 0.34 * state.flowSpeed) % 1;
        if (state.clot > 0.35 && u > 0.38 && u < 0.55) {
          u = 0.29 + ((i % 9) / 9) * 0.11;
        }
        arteryCurve.getPointAt(u, tmpPos);
        arteryCurve.getTangentAt(u, tmpTan);
        const rad = cell.radial * (1 - state.plaque * 0.35);
        dummy.position.set(
          tmpPos.x + Math.cos(cell.angle + elapsed) * rad,
          tmpPos.y + Math.sin(cell.angle + elapsed) * rad * 0.4,
          tmpPos.z + Math.sin(cell.angle + elapsed) * rad
        );
        dummy.rotation.set(tmpTan.y + cell.spin + elapsed * 1.2, tmpTan.x, cell.angle);
        dummy.scale.setScalar(0.85 + 0.22 * Math.sin(cell.spin));
        dummy.updateMatrix();
        rbcMesh.setMatrixAt(i, dummy.matrix);
      }
      rbcMesh.instanceMatrix.needsUpdate = true;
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
