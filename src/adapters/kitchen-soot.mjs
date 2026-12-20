import * as THREE from 'three';
import { disposeHierarchy } from '../core/geometry.mjs';

export const paramsSchema = {
  type: 'object', properties: {
    poorEndSec: { type:'number', default: 11, minimum: 0, maximum: 120 },
    goodStartSec: { type:'number', default: 22, minimum: 0, maximum: 120 },
    cleanStartSec: { type:'number', default: 31, minimum: 0, maximum: 180 },
    seed: { type:'integer', default: 317, minimum: 0, maximum: 90000 },
  },
};

function studioMaterial(color, roughness=.45, metalness=0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}
function physical(color, roughness=.28, metalness=0) {
  return new THREE.MeshPhysicalMaterial({ color, roughness, metalness, clearcoat:.3, clearcoatRoughness:.16 });
}
function smooth(a, b, t) { const x = THREE.MathUtils.clamp((t-a)/(b-a),0,1); return x*x*(3-2*x); }

function brushedTexture(random, dark=false) {
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;
  const g=canvas.getContext('2d');
  g.fillStyle=dark?'#15171a':'#a9b1b7';g.fillRect(0,0,256,256);
  if(dark){
    for(let i=0;i<1700;i++){
      const a=random()*.65+.15;g.fillStyle=`rgba(${random()>.8?130:6},${random()>.8?100:7},${random()>.8?68:8},${a})`;
      g.beginPath();g.ellipse(random()*256,random()*256,random()*5+.6,random()*2+.3,random()*Math.PI,0,Math.PI*2);g.fill();
    }
  }else{
    for(let i=0;i<1000;i++){
      const y=random()*256;
      g.strokeStyle=random()>.5?'rgba(225,235,240,.10)':'rgba(23,32,40,.08)';g.lineWidth=.3+random()*.65;
      g.beginPath();g.moveTo(0,y);g.lineTo(256,y+(random()-.5)*.8);g.stroke();
    }
    for(let i=0;i<80;i++){g.fillStyle='rgba(26,39,48,.10)';g.fillRect(random()*256,random()*256,random()*2+.3,.4);}
  }
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;return texture;
}

export default {
  mount(ctx, params) {
    const random=ctx.seededRandom(ctx.sceneSeed+params.seed);
    const kitchen=new THREE.Group();
    const room=new THREE.Group();kitchen.add(room);
    const mat=(o)=>{
      const m=new THREE.Mesh(o.geometry,o.material);m.position.copy(o.position);
      m.castShadow=true;m.receiveShadow=true;(o.parent||room).add(m);return m;
    };
    const box=(dims,pos,material,parent)=>mat({geometry:new THREE.BoxGeometry(...dims),material,position:new THREE.Vector3(...pos),parent});
    const cylinder=(radius,height,pos,material,parent,segments=48)=>mat({geometry:new THREE.CylinderGeometry(radius,radius,height,segments),material,position:new THREE.Vector3(...pos),parent});
    const torus=(radius,tube,pos,material,parent=room)=>{
      const mesh=mat({geometry:new THREE.TorusGeometry(radius,tube,10,56),material,position:new THREE.Vector3(...pos),parent});mesh.rotation.x=Math.PI/2;return mesh;
    };
    const wallCanvas=document.createElement('canvas');wallCanvas.width=256;wallCanvas.height=256;
    const wg=wallCanvas.getContext('2d');wg.fillStyle='#a9adb0';wg.fillRect(0,0,256,256);wg.strokeStyle='#687077';wg.lineWidth=2;
    wg.beginPath();wg.moveTo(0,128);wg.lineTo(256,128);wg.moveTo(128,0);wg.lineTo(128,128);wg.moveTo(0,128);wg.lineTo(0,256);wg.moveTo(128,128);wg.lineTo(128,192);wg.moveTo(128,192);wg.lineTo(256,192);wg.stroke();
    const tile=new THREE.CanvasTexture(wallCanvas);tile.colorSpace=THREE.SRGBColorSpace;tile.wrapS=tile.wrapT=THREE.RepeatWrapping;tile.repeat.set(5,3);
    box([5,3,.04],[0,1.18,-.73],new THREE.MeshStandardMaterial({color:0xa4a9ae,map:tile,roughness:.72}));
    box([2.8,.86,1.34],[0,.43,0],studioMaterial(0x292e33,.61,.2));
    box([2.84,.055,1.39],[0,.885,0],studioMaterial(0xd6cfbf,.32,.1));
    box([.81,.039,.66],[0,.935,.015],studioMaterial(0x101719,.31,.75));
    for(const x of [-.29,.29]) cylinder(.026,.008,[x,.967,-.255],studioMaterial(0xadb0ae,.38,.65),room,12);
    const knob=cylinder(.022,.013,[.28,.963,.20],studioMaterial(0x111619,.32,.2),room,24);knob.rotation.x=Math.PI/2;
    cylinder(.205,.027,[0,.973,.02],studioMaterial(0x151a1d,.55,.65));
    torus(.152,.009,[0,.994,.02],studioMaterial(0x30404a,.34,.65));
    const grate=studioMaterial(0x222b30,.35,.72);
    for(const angle of [0,Math.PI/2,Math.PI/4,-Math.PI/4]){
      const rail=box([.53,.014,.016],[0,1.015,.02],grate);rail.rotation.y=angle;
    }
    const base=cylinder(.25,.035,[0,1.027,.02],physical(0x768087,.25,.88),room,64);
    const pot=new THREE.Group();pot.position.set(0,1.046,.02);room.add(pot);
    const metalTexture=brushedTexture(random);
    const metal=physical(0xaab1b8,.267,.89);metal.map=metalTexture;
    const profile=[[.236,0],[.247,.012],[.258,.16],[.257,.181],[.247,.196],[.238,.192],[.241,.178],[.241,.025],[.236,0]].map(p=>new THREE.Vector2(...p));
    const shell=mat({geometry:new THREE.LatheGeometry(profile,64),material:metal,position:new THREE.Vector3(),parent:pot});shell.material.side=THREE.DoubleSide;
    for(const sign of [-1,1]){
      box([.045,.036,.095],[sign*.262,.144,0],metal,pot);
      box([.080,.035,.06],[sign*.302,.146,0],physical(0x151a1b,.49,.03),pot);
    }
    const sootTexture=brushedTexture(random,true);
    const sootMaterial=new THREE.MeshStandardMaterial({color:0x17191b,map:sootTexture,roughness:.92,metalness:.08,transparent:true,opacity:.98,side:THREE.DoubleSide});
    const baseSoot=mat({geometry:new THREE.CircleGeometry(.245,64),material:sootMaterial,position:new THREE.Vector3(0,-.001,0),parent:pot});const sootSideMaterial=sootMaterial.clone();
    const sootSide=mat({geometry:new THREE.CylinderGeometry(.26,.247,.07,64,1,true),material:sootSideMaterial,position:new THREE.Vector3(0,.045,0),parent:pot}); sootSide.castShadow=false;baseSoot.rotation.x=Math.PI/2;
    const edgeSootMaterial=studioMaterial(0x131719,.92,.06);
    const edgeSoot=torus(.238,.0045,[0,.004,0],edgeSootMaterial,pot);edgeSoot.scale.set(1,1,.3);
    const waterMaterial=new THREE.MeshPhysicalMaterial({
      color:0x6b9ea8,roughness:.085,metalness:.10,clearcoat:1,clearcoatRoughness:.07,
      transparent:true,opacity:.82,ior:1.333,depthWrite:false,
    });
    const water=mat({geometry:new THREE.CircleGeometry(.234,64),material:waterMaterial,position:new THREE.Vector3(0,.154,0),parent:pot});water.rotation.x=-Math.PI/2;water.receiveShadow=false;
    const eggMaterial=physical(0xe8dfbf,.39,0);
    const eggs=[];
    for(const [i,[x,z]] of [[-.10,-.08],[.01,-.11],[.105,-.055],[-.105,.044],[.012,.066],[.095,.075]].entries()){
      const egg=mat({geometry:new THREE.SphereGeometry(1,24,16),material:eggMaterial,position:new THREE.Vector3(x,.110,z),parent:pot});
      egg.scale.set(.053,.07,.055);egg.rotation.set(.12,i*.6,(i-2)*.08);
      eggs.push({mesh:egg,x,z,phase:i*.91});
    }
    const bubbleCount=Math.min(32,Math.max(12,Math.floor(ctx.quality.particles/40)));
    const bubbles=[];
    for(let i=0;i<bubbleCount;i++){
      const material=new THREE.MeshPhysicalMaterial({color:0xb6dce5,roughness:.1,transparent:true,opacity:.65,clearcoat:1,depthWrite:false});
      const radius=random()*.168+.012,angle=random()*Math.PI*2;
      const size=.004+random()*.006;
      const bubble=mat({geometry:new THREE.SphereGeometry(1,10,6),material,position:new THREE.Vector3(),parent:pot});
      bubble.castShadow=false;
      bubbles.push({mesh:bubble,radius,angle,size,phase:random()*1.6,speed:.4+random()*.5});
    }
    const flameGroup=new THREE.Group();kitchen.add(flameGroup);
    const blueFlame=new THREE.Color(0x419fff),warmFlame=new THREE.Color(0xff931c),poorFlame=new THREE.Color(0xff6f08);
    const flames=[],soot=[];
    for(let i=0;i<32;i++){
      const material=new THREE.MeshBasicMaterial({color:blueFlame,transparent:true,opacity:.88,depthWrite:false});
      const angle=i/32*Math.PI*2;
      const mesh=mat({geometry:new THREE.ConeGeometry(.006,.067,7,1,true),material,position:new THREE.Vector3(Math.cos(angle)*.265,1.012,Math.sin(angle)*.265+.02),parent:flameGroup});
      mesh.castShadow=false;mesh.rotation.z=Math.sin(angle)*.2;
      flames.push({mesh,phase:random()*6.28,angle});
    }
    for(let i=0;i<25;i++){
      const material=new THREE.MeshStandardMaterial({color:0x15100b,roughness:1,transparent:true,opacity:.55});
      const mesh=mat({geometry:new THREE.SphereGeometry(.0024+random()*.002,6,4),material,position:new THREE.Vector3(),parent:flameGroup});
      mesh.castShadow=false;
      soot.push({mesh,phase:random()*4,angle:random()*Math.PI*2,radius:.269+random()*.074});
    }
    const normalized=ctx.addObject(kitchen,params.id||'pot-demo',{centerXZ:true});
    let sootAmount=0;
    function update(dt,elapsed){
      const poor=smooth(3.0,4.2,elapsed);
      const clean=smooth(params.cleanStartSec,params.cleanStartSec+1.8,elapsed);
      const rich=THREE.MathUtils.clamp((smooth(3.2,5.1,elapsed)-smooth(params.poorEndSec,params.poorEndSec+1.0,elapsed)),0,1);
      sootAmount=.97*smooth(3,14,elapsed);
      for(const flame of flames){
        const flutter=.76+.28*Math.sin(elapsed*8.4+flame.phase);
        flame.mesh.scale.set(.82+rich*.23,flutter*(1+rich*.35),.82+rich*.23);
        flame.mesh.material.color.copy(blueFlame).lerp(warmFlame,rich);
        flame.mesh.material.opacity=.85;
        flame.mesh.rotation.z=Math.sin(flame.angle)*.13+Math.sin(elapsed*4+flame.phase)*.042;
      }
      for(const egg of eggs){
        egg.mesh.position.y=.121+Math.sin(elapsed*3+egg.phase)*.006;
        egg.mesh.position.x=egg.x+Math.sin(elapsed*1.2+egg.phase)*.0035;
        egg.mesh.rotation.y=Math.sin(elapsed*.6+egg.phase)*.08;
      }
      for(const bubble of bubbles){
        const phase=(elapsed*bubble.speed+bubble.phase)%1.5;
        const progress=phase/1.5;
        const angle=bubble.angle+progress*1.4;
        bubble.mesh.position.set(Math.cos(angle)*bubble.radius,.026+progress*.142,Math.sin(angle)*bubble.radius);
        bubble.mesh.scale.setScalar(bubble.size*(.6+progress*1.35));
        bubble.mesh.material.opacity=.72*(1-progress*.3);
      }
      water.scale.setScalar(1+Math.sin(elapsed*3.4)*.003);
      edgeSoot.scale.y=.24+.95*sootAmount;
      edgeSootMaterial.opacity=sootAmount*(1-clean*.93);
      edgeSootMaterial.transparent=true;
      sootSideMaterial.opacity=sootAmount*(1-clean)*.83;
      sootMaterial.opacity=sootAmount*(1-clean*.93);
      for(const particle of soot){
        const p=(elapsed*.46+particle.phase)%1;
        const angle=particle.angle+p*1.6;
        particle.mesh.position.set(Math.cos(angle)*particle.radius,1.045+p*.2,Math.sin(angle)*particle.radius+.02);
        particle.mesh.visible=rich>.08 && p<.95;
        particle.mesh.material.opacity=.48*rich*(1-p*.68);
      }
    }
    update(0,0);
    return {
      root:normalized,
      update,
      seek(){update(0,0);},
      dispose(){disposeHierarchy(normalized);metalTexture.dispose();sootTexture.dispose();tile.dispose();},
    };
  },
};
