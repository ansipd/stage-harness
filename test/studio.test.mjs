import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildGearTrain, animateGearTrain } from '../src/studio/gear-train.mjs';
import { disposeHierarchy } from '../src/core/geometry.mjs';
import { CameraDirector, solveOrthographicFraming } from '../src/browser/camera-director.mjs';
import { storyToBeats } from '../src/cli/director.mjs';
import { generateAdapterTemplate } from '../src/core/ecosystem.mjs';
import { spawnSync } from 'node:child_process';

test('gear builder is finite, grounded-input, and exports integer-ratio motion throughout a proof',()=>{
  const materials=materialsProvider();
  const model=buildGearTrain({teethDriver:12,teethOutput:36,materials,low:true});
  const afterStart=animateGearTrain(model,6.791666666666666,{proofStartSec:6.791666666666666,proofEndSec:10.708333333333332});
  assert.equal(afterStart.driverTurns,1);
  assert.equal(afterStart.showRatio,true);
  assert.equal(afterStart.driverCount,0);
  animateGearTrain(model,10.5,{proofStartSec:6.791666666666666,proofEndSec:10.708333333333332});
  assert.equal(model.state.showRatio,true);
  assert.ok(model.state.driverCount>=0 && model.state.driverCount<=3);
  assert.ok(model.state.outputCount>=0 && model.state.outputCount<=1);
  assert.ok(Math.abs(model.state.driverTurns/model.state.outputTurns-3)<1e-9);
  assert.ok(Math.abs(model.driver.group.rotation.z / -model.output.group.rotation.z - 3) < 0.22);
  assert.equal(model.state.ratio,3);
  animateGearTrain(model,10.708333333333332,{proofStartSec:6.791666666666666,proofEndSec:10.708333333333332});
  assert.equal(model.state.driverCount,3);assert.equal(model.state.outputCount,1);
  assert.equal(model.state.driverTurns/model.state.outputTurns,3);
  assert.throws(()=>animateGearTrain(model,-1),/nonnegative/);
  model.root.updateMatrixWorld(true);
  assert.ok(new THREE.Box3().setFromObject(model.root).getSize(new THREE.Vector3()).y>.2);
  disposeHierarchy(model.root);
});

test('another integer gear ratio moves correctly, without a 3:1 hard-code',()=>{
  const model=buildGearTrain({teethDriver:8,teethOutput:16,materials:materialsProvider(),low:true});
  animateGearTrain(model,10,{proofStartSec:8,proofEndSec:10});
  assert.equal(model.state.driverCount,2);
  assert.equal(model.state.outputCount,1);
  assert.equal(model.state.ratio,2);
  disposeHierarchy(model.root);
});

test('orthographic framing honors bounds, aspect, interpolation and roll without changing perspective behavior',()=>{
  const bounds=new THREE.Box3(new THREE.Vector3(-1,-1,-1),new THREE.Vector3(1,1,1));
  assert.ok(solveOrthographicFraming(bounds,{aspect:16/9}).height>0);
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,.01,100);camera.aspect=16/9;
  const cameraDirector=new CameraDirector([{fromSec:0,toSec:1,from:{position:[0,0,4],target:[0,0.4,0],frustumHeightMeters:1,roll:0.2},to:{position:[1,0,4],target:[0,0.4,0],frustumHeightMeters:2,roll:0}}],new Map(),{projection:'orthographic',aspect:16/9,frustumHeight:1});
  cameraDirector.apply(camera,1);
  assert.equal(camera.top,1);assert.equal(camera.bottom,-1);assert.equal(camera.userData.viewHeightMeters,2);
  assert.ok(Math.abs(camera.left+16/9)<1e-9);
  assert.throws(()=>new CameraDirector([{from:{frustumHeightMeters:-1}}],new Map(),{projection:'orthographic'}),/orthographic/);
  const fovCamera=new THREE.PerspectiveCamera(40,16/9,.05,100);
  new CameraDirector([{from:{position:[0,1,2],target:[0,0,0],fov:40},toSec:1}],new Map()).apply(fovCamera,0);
  assert.equal(fovCamera.fov,40);
});

test('timed-story intake preserves exact source timings and plain text split beats on frame boundaries',()=>{
  const timed=storyToBeats({shots:[['a','First point.','First',0,2.5],['b','Second point.','Second',2.5,3]]});
  assert.equal(timed.durationSec,5.5);assert.equal(timed.beats[1].startSec,2.5);
  assert.throws(()=>storyToBeats({shots:[['bad','Text','Label',null,2]]}),/startSec/);
  const prose=storyToBeats('One clear sentence. A concise follow-up.');
  assert.equal(prose.beats.length,2);
  for(const beat of prose.beats)assert.equal(beat.durationSec*24,Math.round(beat.durationSec*24));
});

test('generated adapter scaffolding does not let story text or package names become code',()=>{
  const checked = spawnSync(process.execPath,['--check','--input-type=module'],{input:generateAdapterTemplate({id:'safe-model',description:'Narrative */ with unsafe comment close'}),encoding:'utf8'});
  assert.equal(checked.status,0,checked.stderr);
  assert.throws(()=>generateAdapterTemplate({id:'safe-model',npmPackage:'https://example.net/arbitrary.js'}),/npm package identifier/);
});

function materialsProvider(){
  const materials = {};
  for(const key of ['steel','edgeSteel','bronze','dark','cyan','amber']){materials[key]=new THREE.MeshPhysicalMaterial();}
  return materials;
}
