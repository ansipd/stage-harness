import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT=fileURLToPath(new URL('..',import.meta.url));
const outDir=path.join(ROOT,'assets','fixtures');
await fs.mkdir(outDir,{recursive:true});

const positions=[],normals=[],indices=[];
const faces=[
  {n:[0,0,1],v:[[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]]},
  {n:[0,0,-1],v:[[-.5,-.5,-.5],[-.5,.5,-.5],[.5,.5,-.5],[.5,-.5,-.5]]},
  {n:[-1,0,0],v:[[-.5,-.5,-.5],[-.5,-.5,.5],[-.5,.5,.5],[-.5,.5,-.5]]},
  {n:[1,0,0],v:[[.5,-.5,-.5],[.5,.5,-.5],[.5,.5,.5],[.5,-.5,.5]]},
  {n:[0,1,0],v:[[-.5,.5,-.5],[-.5,.5,.5],[.5,.5,.5],[.5,.5,-.5]]},
  {n:[0,-1,0],v:[[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5]]},
];
for(const face of faces){
  const start=positions.length/3;
  for(const vertex of face.v){positions.push(...vertex);normals.push(...face.n);}
  indices.push(start,start+1,start+2,start,start+2,start+3);
}

const chunks=[],views=[],accessors=[],buffer=(index)=>{return `b${index}`;};
function accessor(data,type,component,minmax=false,normalized=false){
  const source=component===5126?new Float32Array(data):component===5125?new Uint32Array(data):component===5123?new Uint16Array(data):new Uint8Array(data);
  let bytes=Buffer.from(source.buffer,source.byteOffset,source.byteLength);
  while(bytes.length%4)bytes=Buffer.concat([bytes,Buffer.alloc(1)]);
  const view={buffer:0,byteOffset:chunks.reduce((sum,x)=>sum+x.length,0),byteLength:bytes.length};
  if (type==='VEC3'||type==='VEC4')view.target=34962;
  views.push(view);chunks.push(bytes);
  const values={bufferView:views.length-1,componentType:component,count:data.length, type, normalized};
  const components={SCALAR:1,VEC3:3,VEC4:4,MAT4:16}[type];
  values.count=data.length/components;
  if(minmax){values.min=[...Array(components)].map((_,i)=>Math.min(...data.filter((_,index)=>index%components===i)));values.max=[...Array(components)].map((_,i)=>Math.max(...data.filter((_,index)=>index%components===i)));}
  accessors.push(values);return accessors.length-1;
}
const positionAccessor=accessor(positions,'VEC3',5126,true);
const normalAccessor=accessor(normals,'VEC3',5126);
const indexAccessor=accessor(indices,'SCALAR',5123);
const jointsAccessor=accessor(Array(24).fill([0,0,0,0]).flat(),'VEC4',5123);
const weightsAccessor=accessor(Array(24).fill([1,0,0,0]).flat(),'VEC4',5126);
const inverseAccessor=accessor([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],'MAT4',5126);
const timesAccessor=accessor([0,.5,1,1.5,2],'SCALAR',5126,true);
const motionAccessor=accessor([0,0,0, .35,0,0, .85,0,0, .35,0,0, 0,0,0],'VEC3',5126);
const gltf={
  asset:{version:'2.0',generator:'stage-harness original fixture',copyright:'CC0-1.0; original generated test mesh, not a downloaded character'},
  scene:0,scenes:[{nodes:[0,1],name:'Deterministic rig fixture'}],
  nodes:[{mesh:0,skin:0,name:'RiggedBody'}, {name:'RootBone'}],
  meshes:[{name:'One-cube character fixture',primitives:[{attributes:{POSITION:positionAccessor,NORMAL:normalAccessor,JOINTS_0:jointsAccessor,WEIGHTS_0:weightsAccessor},indices:indexAccessor,material:0}]}],
  skins:[{joints:[1],inverseBindMatrices:inverseAccessor,skeleton:1}],
  materials:[{name:'Petrol ceramic',pbrMetallicRoughness:{baseColorFactor:[.065,.31,.43,1],roughnessFactor:.42,metallicFactor:.18}}],
  animations:[{name:'windup',channels:[{sampler:0,target:{node:1,path:'translation'}}],samplers:[{input:timesAccessor,output:motionAccessor,interpolation:'LINEAR'}]}],
  buffers:[{byteLength:chunks.reduce((sum,x)=>sum+x.length,0)}],bufferViews:views,accessors,
};
const bin=Buffer.concat(chunks),json=Buffer.from(JSON.stringify(gltf));
const paddedJson=Buffer.from(JSON.stringify(gltf).padEnd(Math.ceil(JSON.stringify(gltf).length/4)*4,' '));
const header=Buffer.alloc(12);header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(20+paddedJson.length+8+bin.length,8);
const jsonHeader=Buffer.alloc(8);jsonHeader.writeUInt32LE(paddedJson.length,0);jsonHeader.writeUInt32LE(0x4e4f534a,4);
const binHeader=Buffer.alloc(8);binHeader.writeUInt32LE(bin.length,0);binHeader.writeUInt32LE(0x004e4942,4);
await fs.writeFile(path.join(outDir,'rigged-cube.glb'),Buffer.concat([header,jsonHeader,paddedJson,binHeader,bin]));

// Small deterministic original stereo audio fixture for audio-mixing tests.
const sampleRate=48000,seconds=3;
const pcm=Buffer.alloc(sampleRate*seconds*4);
for(let frame=0;frame<sampleRate*seconds;frame++){
  const t=frame/sampleRate;
  const envelope=Math.min(t*12,1)*Math.min((seconds-t)*3,1);
  const left=Math.sin(t*Math.PI*2*220)*envelope*.12;
  const right=(Math.sin(t*Math.PI*2*221.3)*.08+Math.sin(t*Math.PI*2*330)*.03)*envelope;
  pcm.writeInt16LE(Math.round(left*32767),frame*4);
  pcm.writeInt16LE(Math.round(right*32767),frame*4+2);
}
const wav=Buffer.alloc(44);wav.write('RIFF');wav.writeUInt32LE(36+pcm.length,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22);wav.writeUInt32LE(sampleRate,24);wav.writeUInt32LE(sampleRate*4,28);wav.writeUInt16LE(4,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(pcm.length,40);
await fs.writeFile(path.join(outDir,'test-tone.wav'),Buffer.concat([wav,pcm]));
console.log('Generated rigged-cube.glb and stereo test-tone.wav in assets/fixtures/.');
