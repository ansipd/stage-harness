import * as THREE from 'three';
import { extrudedGear } from './materials.mjs';

/** Build a detailed, normalized-input gear pair entirely from Three geometry.
 * Caller attaches root to the scene and owns its resources. Units are metres.
 * This is an explainer silhouette, not a CAD-validated involute gear assembly.
 */
export function buildGearTrain({
  teethDriver=12, teethOutput=36, moduleMeters=.02,
  depthMeters=.028, materials, low=false,
}) {
  if(teethDriver<8 || teethOutput<8 || teethDriver===teethOutput) throw new RangeError('Use two valid, different gear tooth counts.');
  if(teethOutput%teethDriver!==0) throw new RangeError('The measuring-count view requires an integer output/driver tooth ratio.');
  const ratio=teethOutput/teethDriver;
  const assembly=new THREE.Group();assembly.name='gear-train-builder-root';
  const meshes=[];
  const makeGear=(teeth,x,faceMaterial,markerMaterial)=>{
    const radius=teeth*moduleMeters/2;
    const group=new THREE.Group();group.position.x=x;assembly.add(group);
    const body=new THREE.Mesh(extrudedGear({teeth,pitchRadiusMeters:radius,depthMeters,low}),faceMaterial);
    body.castShadow=!low;body.receiveShadow=true;group.add(body);meshes.push(body);
    const add=(geo,mat,z=0)=>{
      const mesh=new THREE.Mesh(geo,mat);mesh.position.z=z;group.add(mesh);meshes.push(mesh);return mesh;
    };
    const thickness=depthMeters;
    const ring=new THREE.TorusGeometry(radius*.79,Math.max(.002,radius*.013),8,low?32:64);
    add(ring,materials.dark,thickness*.54);
    const hub=new THREE.CylinderGeometry(radius*.14,radius*.14,thickness*.72,low?24:64).rotateX(Math.PI/2);
    add(hub,materials.edgeSteel,thickness*.72);
    const bore=new THREE.CylinderGeometry(radius*.056,radius*.056,thickness*.75,24).rotateX(Math.PI/2);
    add(bore,materials.dark,thickness*.9);
    const axleRing=new THREE.TorusGeometry(radius*.084,radius*.011,6,low?24:48);
    add(axleRing,materials.edgeSteel,thickness*1.02);
    const markerGeo=new THREE.SphereGeometry(Math.max(.004,radius*.032),low?8:14,low?6:10);
    const markerMesh=add(markerGeo,markerMaterial,thickness*1.04);
    markerMesh.position.y=radius*.79;
    return { group, teeth, radius };
  };
  const driverRadius=teethDriver*moduleMeters/2;
  const outputRadius=teethOutput*moduleMeters/2;
  const driver=makeGear(teethDriver,-driverRadius,materials.bronze,materials.amber);
  const output=makeGear(teethOutput,outputRadius,materials.steel,materials.cyan);
  output.group.rotation.z=Math.PI/output.teeth;
  const state={ driverTurns:0,outputTurns:0,driverCount:0,outputCount:0,ratio,showRatio:false };
  assembly.userData.studioState=state;
  return {root:assembly,driver,output,state,ratio,meshes};
}

export function animateGearTrain(model, elapsed, {
  proofStartSec=Number.POSITIVE_INFINITY, proofEndSec=Number.POSITIVE_INFINITY,
  revolutionsPerSecond=.25,
}={}) {
  if(!Number.isFinite(elapsed)||elapsed<0) throw new RangeError('Gear animation requires finite nonnegative seconds.');
  const { driver,output,state,ratio }=model;
  let driverTurns=elapsed*revolutionsPerSecond;
  const inProof=elapsed>=proofStartSec&&elapsed<=proofEndSec;
  if(inProof){
    // Start and end both proof cycles on a whole reference turn, so the recognizable
    // counting sequence neither snaps the dots nor materially accelerates the driver.
    const progress=THREE.MathUtils.clamp((elapsed-proofStartSec)/Math.max(1/24,proofEndSec-proofStartSec),0,1);
    driverTurns=1+ratio*progress;
  }else if(elapsed>proofEndSec&&Number.isFinite(proofEndSec)){
    driverTurns=1+ratio+(elapsed-proofEndSec)*revolutionsPerSecond;
  }
  driver.group.rotation.z=-driverTurns*Math.PI*2;
  output.group.rotation.z=(driverTurns/ratio)*Math.PI*2 + Math.PI/output.teeth;
  const progress=THREE.MathUtils.clamp((elapsed-proofStartSec)/Math.max(1/24,proofEndSec-proofStartSec),0,1);
  state.driverTurns=driverTurns;state.outputTurns=driverTurns/ratio;
  state.driverCount=inProof?Math.min(ratio,Math.floor(ratio*progress+1e-7)):0;
  state.outputCount=inProof?Math.min(1,Math.floor(progress+1e-7)):0;
  state.showRatio=inProof;
  return state;
}
