import * as THREE from 'three';
import { disposeHierarchy } from '../core/geometry.mjs';

export const paramsSchema = {
  type: 'object', properties: {
    segments: { type: 'array' },
    footer: { type: 'string', default: 'Illustrated combustion • soot particles exaggerated' },
  }, required: ['segments'],
};

function wrap(context, text, x, y, width, lineHeight) {
  const words=String(text).split(/\s+/);let line='',lines=[];
  for(const word of words){
    const candidate=line?`${line} ${word}`:word;
    if(context.measureText(candidate).width>width&&line){lines.push(line);line=word;}
    else line=candidate;
  }
  if(line)lines.push(line);
  for(const value of lines)context.fillText(value,x,y+=lineHeight);
  return y;
}

export default {
  mount(ctx, params) {
    if(params.segments.length===0)throw new Error('Captions require at least one segment.');
    const segments=[...params.segments].sort((a,b)=>a.from-b.from);
    segments.forEach((segment,index)=>{
      if(!Number.isFinite(segment.from)||!segment.title||!segment.body)throw new Error(`Invalid caption segment ${index}.`);
      if(index&&segment.from<=segments[index-1].from)throw new Error('Caption segment times must increase.');
    });
    const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=280;
    const brush=canvas.getContext('2d');
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
    const material=new THREE.MeshBasicMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false,fog:false,toneMapped:false,side:THREE.DoubleSide});
    const geometry=new THREE.PlaneGeometry(1,1);
    // Base at y=0: normalization must not add a half-metre screen-space offset.
    geometry.translate(0,.5,0);
    const card=new THREE.Mesh(geometry,material);
    card.frustumCulled=false;
    const group=new THREE.Group();group.add(card);
    const normalized=ctx.addObject(group,params.id||'captions',{centerXZ:true});
    const cameraForward=new THREE.Vector3(),cameraRight=new THREE.Vector3(),cameraUp=new THREE.Vector3();
    let current=-1;
    function redraw(index){
      const segment=segments[index];current=index;
      brush.clearRect(0,0,1024,280);
      brush.fillStyle='rgba(5,17,27,.84)';
      brush.beginPath();brush.roundRect(4,8,1016,254,22);brush.fill();
      brush.fillStyle=index===3?'#84b5ff':index===4?'#9ed2cb':'#ffbe74';
      brush.fillRect(16,30,6,192);
      brush.font='700 45px Segoe UI, Arial, sans-serif';
      brush.fillStyle='#f4f8ff';
      brush.textBaseline='top';
      brush.fillText(segment.title,44,27,960);
      brush.font='400 30px Segoe UI, Arial, sans-serif';brush.fillStyle='#f1f6ff';
      wrap(brush,segment.body,44,108,920,42);
      brush.font='400 18px Segoe UI, Arial, sans-serif';brush.fillStyle='#a7b7c5';
      brush.fillText(params.footer,44,232,921);
      texture.needsUpdate=true;
    }
    function update(dt,elapsed){
      let index=0;
      for(let i=0;i<segments.length;i++)if(elapsed>=segments[i].from)index=i;
      if(index!==current)redraw(index);
      const age=elapsed-segments[index].from;
      card.material.opacity = 1;
      const distance=.6;
      const halfHeight=Math.tan(THREE.MathUtils.degToRad(ctx.camera.fov*.5))*distance;
      const halfWidth=halfHeight*ctx.camera.aspect;
      ctx.camera.getWorldDirection(cameraForward);
      cameraRight.set(1,0,0).applyQuaternion(ctx.camera.quaternion);
      cameraUp.set(0,1,0).applyQuaternion(ctx.camera.quaternion);
      normalized.position.copy(ctx.camera.position)
        .addScaledVector(cameraForward,distance)
        .addScaledVector(cameraRight,-halfWidth*.97)
        .addScaledVector(cameraUp,halfHeight*.55);
      normalized.quaternion.copy(ctx.camera.quaternion);
      card.position.set(halfWidth*.94,0,0);
      card.scale.set(halfWidth*1.88,halfWidth*1.88*280/1024,1);
    }
    update(0,0);
    return {
      root: normalized,
      update,
      seek(){current=-1;update(0,0);},
      dispose(){normalized.removeFromParent();texture.dispose();},
    };
  },
};
