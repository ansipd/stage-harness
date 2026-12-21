import * as THREE from 'three';

/** Shared, physically-based studio palette. These materials never own a renderer. */
export function createStudioMaterials({ low = false, clock = { value: 0 } } = {}) {
  const metal = (color, roughness = .25, metalness = .9) => new THREE.MeshPhysicalMaterial({
    color, roughness, metalness,
    clearcoat: low ? 0 : .28, clearcoatRoughness: .18,
    anisotropy: low ? 0 : .35, anisotropyRotation: .1,
  });
  const marker = (color, opacity = 1) => new THREE.MeshPhysicalMaterial({
    color, emissive: color, emissiveIntensity: .7, roughness: .24, metalness: .15,
    transparent: opacity < 1, opacity, depthWrite: opacity >= 1,
  });
  return {
    steel: metal(0x738695,.27),
    edgeSteel: metal(0xc1cdd6,.23,.94),
    bronze: metal(0xce7835,.27,.85),
    dark: metal(0x171e26,.44,.48),
    glass: new THREE.MeshPhysicalMaterial({ color:0x1a9bbe, emissive:0x0d6988, emissiveIntensity:.42, roughness:.16, metalness:.16, transmission:low?0:.15, transparent:true, opacity:.68, depthWrite:false }),
    cyan: marker(0x6eeaff),
    amber: marker(0xffba67),
    clock,
  };
}

export function disposeStudioMaterials(palette) {
  if (!palette) return;
  for (const [key, value] of Object.entries(palette)) {
    if (key === 'clock') continue;
    value?.dispose?.();
  }
}

export function smoothstep01(value) {
  const t = Math.max(0, Math.min(1, value));
  return t*t*(3-2*t);
}

export function cylinderZ(radius, depth, segments = 64) {
  return new THREE.CylinderGeometry(radius, radius, depth, segments).rotateX(Math.PI / 2);
}

export function extrudedGear({ teeth = 36, pitchRadiusMeters = .36, depthMeters = .028, low = false }) {
  if (!Number.isInteger(teeth) || teeth < 8 || teeth > 160) throw new RangeError('Gear teeth must be an integer between 8 and 160.');
  if (![pitchRadiusMeters,depthMeters].every(Number.isFinite) || pitchRadiusMeters <= 0 || depthMeters <= 0) throw new RangeError('Gear dimensions must be finite positive metres.');
  const shape = new THREE.Shape();
  // A readable schematic involute-like silhouette, not a manufacturing tooth profile.
  const scallop = [[-.49,-.072],[-.35,-.072],[-.22,0],[-.115,.056],[.115,.056],[.22,0],[.35,-.072],[.49,-.072]];
  for(let tooth=0;tooth<teeth;tooth++) {
    scallop.forEach(([offset,variation],index)=>{
      const angle=(tooth+offset)*Math.PI*2/teeth;
      const radius=pitchRadiusMeters*(1+variation);
      if(tooth===0 && index===0) shape.moveTo(Math.cos(angle)*radius,Math.sin(angle)*radius);
      else shape.lineTo(Math.cos(angle)*radius,Math.sin(angle)*radius);
    });
  }
  shape.closePath();
  const holes=teeth>=24?6:3;
  if(teeth>=24)for(let i=0;i<holes;i++){
    const angle=i/holes*Math.PI*2;
    const hole=new THREE.Path();
    hole.absarc(Math.cos(angle)*pitchRadiusMeters*.55,Math.sin(angle)*pitchRadiusMeters*.55,pitchRadiusMeters*.19,0,Math.PI*2,true);
    shape.holes.push(hole);
  }
  const geometry=new THREE.ExtrudeGeometry(shape,{
    depth:depthMeters, bevelEnabled:true, bevelSegments:low?1:3,
    bevelSize:pitchRadiusMeters*.009, bevelThickness:depthMeters*.08, curveSegments:low?16:32,
  });
  geometry.translate(0,0,-depthMeters/2);
  geometry.computeVertexNormals();
  return geometry;
}
