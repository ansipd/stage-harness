import * as THREE from 'three';

/** A dense radial water mesh with enough interior vertices for real motion. */
export function createTessellatedWater(radius, { rings = 24, sectors = 96, cutHalfAngle = Math.PI * .36 } = {}) {
  const positions = [0, 0, 0];
  const uv = [.5, .5];
  for (let ring = 1; ring <= rings; ring++) {
    const r = radius * ring / rings;
    for (let j = 0; j < sectors; j++) {
      const a = j / sectors * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      positions.push(x, 0, z); uv.push(x / (2 * radius) + .5, z / (2 * radius) + .5);
    }
  }
  const all = [];
  for (let j = 0; j < sectors; j++) all.push(0, 1 + (j + 1) % sectors, 1 + j);
  for (let ring = 1; ring < rings; ring++) {
    const inner = 1 + (ring - 1) * sectors, outer = 1 + ring * sectors;
    for (let j = 0; j < sectors; j++) {
      const next = (j + 1) % sectors;
      all.push(inner + next, outer + next, inner + j, inner + j, outer + next, outer + j);
    }
  }
  const cut = [];
  for (let i = 0; i < all.length; i += 3) {
    if (all.slice(i, i + 3).every(index => Math.abs(Math.atan2(positions[index * 3 + 2], positions[index * 3])) > cutHalfAngle)) {
      cut.push(...all.slice(i, i + 3));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(all);
  geometry.computeVertexNormals();
  return { geometry, all, cut, vertices: positions.length / 3, triangles: all.length / 3 };
}

export function createPhysicalWaterMaterial(opts = {}) {
  return new THREE.MeshPhysicalMaterial({
    color: 0xd9eef6, transmission: .94, thickness: .10,
    attenuationColor: new THREE.Color(0x93cce1), attenuationDistance: 1.8,
    ior: 1.333, roughness: .055, metalness: 0, transparent: true,
    opacity: .99, depthWrite: false, side: THREE.DoubleSide, ...opts,
  });
}

export function enhanceAluminumShader(material, uniforms) {
  const saved = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    saved(shader);
    if (!shader.vertexShader.includes('varying vec3 vPotLocal;')) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPotLocal; varying vec3 vPotNormalLocal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPotLocal = position; vPotNormalLocal = normal;');
    }
    if (!shader.fragmentShader.includes('varying vec3 vPotLocal;')) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPotLocal; varying vec3 vPotNormalLocal;');
    }
    if (!shader.fragmentShader.includes('float oxFactor = finalPatina;') && !shader.fragmentShader.includes('float oxFactor = max(finalPatina, sootFactor);')) throw new Error('Pot deposit shader did not match the existing oxidation shader chunk.');
    shader.uniforms.uSoot = uniforms.uSoot;
    shader.uniforms.uSootEnabled = uniforms.uSootEnabled;
    shader.fragmentShader = shader.fragmentShader
      .replace('uniform float uImpact;', 'uniform float uImpact; uniform float uSoot; uniform float uSootEnabled;')
      .replace('roughnessFactor = mix(0.24, 0.88, oxFactor);', 'roughnessFactor = mix(roughnessFactor, 0.88, oxFactor);')
      .replace('float oxFactor = finalPatina;', `
        float underside = uSootEnabled * uSoot * (1.0-smoothstep(-0.08,0.5,vPotNormalLocal.y)) * (1.0-smoothstep(0.030,0.070,vPotLocal.y));
        float soot = underside * (0.90 + fine * 0.08);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.004,0.0045,0.006), soot);
        float oxFactor = max(finalPatina, soot);
      `)
      .replace('float oxFactor = max(finalPatina, sootFactor);', `
        float underside = uSootEnabled * uSoot * (1.0-smoothstep(-0.08,0.5,vPotNormalLocal.y)) * (1.0-smoothstep(0.030,0.070,vPotLocal.y));
        float soot = underside * (0.90 + fine * 0.08);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.004,0.0045,0.006), soot);
        float oxFactor = max(finalPatina, soot);
      `);
    if (!shader.fragmentShader.includes('float underside =')) throw new Error('Pot deposit shader injection failed.');
  };
  const inherited = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${inherited?.() || material.type}-stain-v2`;
  return material;
}

export function createPhysicalPotMaterial(textures, uniforms, baseMaterial) {
  if (!baseMaterial) throw new Error('Physical materials require the shared oxidation callback.');
  const material = new THREE.MeshPhysicalMaterial({
    color: baseMaterial.color.clone(), map: baseMaterial.map,
    roughnessMap: baseMaterial.roughnessMap, bumpMap: baseMaterial.bumpMap,
    metalness: baseMaterial.metalness, roughness: baseMaterial.roughness,
    side: baseMaterial.side,
  });
  material.onBeforeCompile = baseMaterial.onBeforeCompile;
  material.customProgramCacheKey = baseMaterial.customProgramCacheKey;
  material.anisotropy = .55;
  material.anisotropyRotation = Math.PI / 2;
  material.bumpScale = .00065;
  baseMaterial.dispose();
  return enhanceAluminumShader(material, uniforms);
}

export function colorForBurnerGeometry(material, oxygen) {
  const savedCompile = material.onBeforeCompile;
  material.uniforms.uOxygen = oxygen;
  if (material.fragmentShader.includes('vec3 col = mix')) {
    material.fragmentShader = 'uniform float uOxygen;\n' + material.fragmentShader;
    material.fragmentShader = material.fragmentShader.replace(
      'gl_FragColor = vec4(col, alpha);',
      'vec3 carbonRich = mix(vec3(1.0,0.55,0.06), vec3(1.0,0.18,0.015), 1.0-uOxygen);\n          gl_FragColor = vec4(mix(carbonRich,col,uOxygen), alpha);',
    );
  } else {
    material.fragmentShader = 'uniform float uOxygen;\n' + material.fragmentShader.replace(
      'gl_FragColor = vec4(0.55,0.96,1.0,alpha);',
      'gl_FragColor = vec4(mix(vec3(1.0,0.7,0.16),vec3(0.55,0.96,1.0),uOxygen),alpha);',
    );
  }
  material.onBeforeCompile = shader => { savedCompile(shader); shader.uniforms.uOxygen = oxygen; };
  return material;
}

function smooth01(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

/** Explicit lesson-only state, calibrated for explanation, not a combustion simulation. */
export function applyBurnerLesson(state, elapsed) {
  const issue = smooth01((elapsed - 3) / 4) - smooth01((elapsed - 14) / 7);
  return {
    ...state,
    soot: smooth01((elapsed - 4) / 7),
    oxygen: 1 - Math.max(0, Math.min(1, issue)) * 0.82,
    oxidation: 0.52 * smooth01((elapsed - 15) / 9),
    cleanWipe: smooth01((elapsed - 25) / 5),
    cutaway: smooth01((elapsed - 14) / 1.0) * (1 - smooth01((elapsed - 21.5) / 0.7)),
    sulfurIntensity: 0,
    impactStrength: 0,
  };
}
