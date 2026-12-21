import * as THREE from 'three';
import { disposeHierarchy } from '../core/geometry.mjs';
import { smoothstep01 } from '../studio/materials.mjs';

export const paramsSchema = {
  type:'object', properties:{
    title:{type:'string',default:'STUDIO STUDY'},
    brand:{type:'string',default:'STUDIO'},
    subjectId:{type:'string',default:''},
    chapters:{type:'array',default:[]},
    disclaimer:{type:'string',default:'ILLUSTRATION / NOT TO SCALE'},
    backdrop:{type:'boolean',default:true},
    metrics:{type:'boolean',default:true},
  },
};

function chapterAt(chapters,elapsed){
  if(!chapters.length)return {label:'',startSec:0,endSec:1,index:0};
  let index=0;for(let i=0;i<chapters.length;i++)if(elapsed>=chapters[i].startSec)index=i;
  const chapter=chapters[index];
  return {...chapter,index,endSec:chapter.endSec ?? chapters[index+1]?.startSec ?? Infinity};
}

function fitted(brush,text,font,minimum,maxWidth,maximum){
  const match=font.match(/(\d+)px/);let size=Number(match?.[1]||maximum);
  for(let s=maximum;s>=minimum;s-=2){brush.font=font.replace(/\d+px/,`${s}px`);if(brush.measureText(text).width<=maxWidth)return s;}
  return minimum;
}

function wrap(brush,text,x,y,maxWidth,lineHeight,maxLines=3){
  const lines=[];let line='';
  for(const word of String(text).split(/\s+/)){
    const candidate=line?line+' '+word:word;
    if(brush.measureText(candidate).width>maxWidth&&line){lines.push(line);line=word;}else line=candidate;
  }
  if(line)lines.push(line);
  const selected=lines.slice(0,maxLines);
  selected.forEach((textLine,index)=>brush.fillText(textLine,x,y+index*lineHeight));
  return selected.length;
}

/** A normalized camera-facing composition. No renderer, second scene, or RAF.
 * Depth-tested background + transparent, native-resolution typography in one owned root.
 */
export default {
  mount(ctx,params){
    for(const [i,c] of (params.chapters||[]).entries()){
      if(!Number.isFinite(c.startSec)||c.startSec<0||!String(c.label||'').trim())throw new Error(`Studio chapter ${i} requires nonnegative startSec and a label.`);
    }
    const root=new THREE.Group();
    const plane=()=>new THREE.PlaneGeometry(1,1).translate(0,.5,0);
    const size=()=>({w:ctx.quality.width,h:ctx.quality.height});
    const {w,h}=size();
    let backgroundTexture=null,backgroundMesh=null;
    if(params.backdrop){
      const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
      const b=canvas.getContext('2d');b.fillStyle='#0b1824';b.fillRect(0,0,w,h);
      const warm=b.createRadialGradient(w*.2,-h*.05,0,w*.2,-h*.05,w*.73);
      warm.addColorStop(0,'rgba(117,75,45,.70)');warm.addColorStop(1,'rgba(3,10,18,0)');b.fillStyle=warm;b.fillRect(0,0,w,h);
      const cyan=b.createRadialGradient(w*.98,h*.61,0,w*.98,h*.61,w*.52);
      cyan.addColorStop(0,'rgba(19,71,100,.68)');cyan.addColorStop(1,'rgba(4,10,16,0)');b.fillStyle=cyan;b.fillRect(0,0,w,h);
      backgroundTexture=new THREE.CanvasTexture(canvas);backgroundTexture.colorSpace=THREE.SRGBColorSpace;
      const material=new THREE.MeshBasicMaterial({map:backgroundTexture,depthWrite:false,fog:false});
      backgroundMesh=new THREE.Mesh(plane(),material);backgroundMesh.name='Studio background';backgroundMesh.renderOrder=1;
      root.add(backgroundMesh);
    }
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const brush=canvas.getContext('2d');
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
    const material=new THREE.MeshBasicMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false,fog:false});
    const textMesh=new THREE.Mesh(plane(),material);textMesh.name='Studio typography';textMesh.renderOrder=9000;textMesh.frustumCulled=false;root.add(textMesh);
    root.add(textMesh);
    const normalized=ctx.addObject(root,params.id,{centerXZ:true});
    if(!ctx.camera.parent)ctx.scene.add(ctx.camera);
    ctx.camera.add(normalized);
    const syncCameraLayout=()=>{
      layout(textMesh,.42);
      if(backgroundMesh)layout(backgroundMesh,22);
    };
    ctx.camera.userData.studioViewChanged=syncCameraLayout;
    let last=null;
    function layout(mesh,distance){
      const c=ctx.camera;
      const height=c.isOrthographicCamera?(c.userData.viewHeightMeters||3):(2*distance*Math.tan(THREE.MathUtils.degToRad(c.fov)/2));
      mesh.scale.set(height*c.aspect,height,1);
      mesh.position.set(0,-height/2,-distance);
    }
    function paint(elapsed){
      const c=chapterAt(params.chapters,elapsed);const accent=c.accent||'#63dff3';
      brush.clearRect(0,0,w,h);
      const margin=w*.045,fontSize=Math.min(h*.061,w*.032);
      // Header and disclaimer intentionally stay small; the mechanism is the hero.
      brush.textBaseline='alphabetic';brush.textAlign='left';brush.fillStyle=accent;
      fitted(brush,`${params.brand} / ${params.title}`,'600 28px ui-monospace,monospace',Math.max(11,w/200),w*.56,Math.max(14,Math.round(h*.021)));
      brush.fillText(`${params.brand} / ${params.title}`,margin,h*.062);
      brush.textAlign='right';brush.fillStyle='#a6bac9';
      fitted(brush,params.disclaimer,'500 23px ui-monospace,monospace',Math.max(10,w/215),w*.34,Math.max(13,Math.round(h*.018)));
      brush.fillText(params.disclaimer,w-margin,h*.062);brush.textAlign='left';
      const shade=brush.createLinearGradient(0,h*.61,0,h);
      shade.addColorStop(0,'rgba(3,9,15,0)');shade.addColorStop(.7,'rgba(3,9,15,.90)');shade.addColorStop(1,'rgba(3,9,15,.99)');
      brush.fillStyle=shade;brush.fillRect(0,h*.6,w,h*.4);
      const local=Math.max(0,elapsed-c.startSec);brush.globalAlpha=smoothstep01(local/.24);
      brush.fillStyle=accent;brush.fillRect(margin,h*.843,Math.max(3,w*.004),h*.059);
      brush.font=`700 ${Math.round(fontSize)}px Arial,sans-serif`;
      const lines=wrap(brush,c.label||params.title,margin+w*.021,h*.901,w-margin-margin-w*.021,fontSize*1.08,2);
      brush.font=`500 ${Math.round(fontSize*.24)}px ui-monospace,monospace`;brush.fillStyle='#afcbd7';
      if(params.chapters.length>1)brush.fillText(`${String(c.index+1).padStart(2,'0')} / ${String(params.chapters.length).padStart(2,'0')}`,margin+w*.021,h*(.901+lines*.045));
      brush.globalAlpha=1;
      const state=params.subjectId&&ctx.getObject(params.subjectId)?.userData.studioState;
      if(params.metrics&&state?.showRatio){
        const big=Math.max(18,Math.round(h*.026)),tiny=Math.round(big*.46);
        brush.font=`600 ${big}px ui-monospace,monospace`;
        brush.fillStyle='#ffbe71';brush.fillText(`${state.driverCount} / ${state.ratio}`,w*.25,h*.175);
        brush.fillStyle='#78edff';brush.fillText(`${state.outputCount} / 1`,w*.64,h*.145);
        brush.font=`500 ${tiny}px ui-monospace,monospace`;brush.fillStyle='#9eb3bf';
        brush.fillText('DRIVER',w*.25,h*.175+tiny*1.8);brush.fillText('OUTPUT',w*.64,h*.145+tiny*1.8);
      }
      const count=Math.max(1,params.chapters.length),gap=Math.max(3,w*.003),track=(w-2*margin-gap*(count-1))/count;
      for(let i=0;i<count;i++){
        brush.fillStyle='#283b47';brush.fillRect(margin+i*(track+gap),h*.966,track,Math.max(2,h*.003));
        const q=i<c.index?1:i===c.index?THREE.MathUtils.clamp(local/Math.max(.001,c.endSec-c.startSec),0,1):0;
        brush.fillStyle=accent;brush.fillRect(margin+i*(track+gap),h*.966,track*q,Math.max(2,h*.003));
      }
      texture.needsUpdate=true;
    }
    function update(_dt,elapsed){
      layout(textMesh,.42);
      if(backgroundMesh)layout(backgroundMesh,22);
      paint(elapsed);last=elapsed;
    }
    update(0,0);
    return {
      root:normalized,update,
      seek(seconds){update(0,seconds);},
      dispose(){normalized.removeFromParent();if(ctx.camera.userData.studioViewChanged===syncCameraLayout)delete ctx.camera.userData.studioViewChanged;disposeHierarchy(normalized);last=null;},
    };
  },
};
