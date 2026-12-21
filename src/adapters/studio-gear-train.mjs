import { createStudioMaterials, disposeStudioMaterials } from '../studio/materials.mjs';
import { buildGearTrain, animateGearTrain } from '../studio/gear-train.mjs';

export const paramsSchema = {
  type:'object',
  properties:{
    teethDriver:{type:'integer',default:12,minimum:8,maximum:160},
    teethOutput:{type:'integer',default:36,minimum:8,maximum:160},
    moduleMeters:{type:'number',default:.02,minimum:.002,maximum:.12},
    depthMeters:{type:'number',default:.028,minimum:.002,maximum:.18},
    targetHeightMeters:{type:'number',default:.86,minimum:.05,maximum:10},
    proofStartSec:{type:'number',default:8,minimum:0,maximum:15000},
    proofEndSec:{type:'number',default:11,minimum:0,maximum:15000},
  },
};

export default {
  mount(ctx,params) {
    if(params.proofEndSec<=params.proofStartSec)throw new RangeError('gear proof end must be after its start.');
    const palette=createStudioMaterials({low:ctx.quality.simplifiedShaders,clock:{value:0}});
    const model=buildGearTrain({ ...params, materials:palette, low:ctx.quality.simplifiedShaders });
    const root=ctx.addObject(model.root,params.id,{centerXZ:true,targetHeightMeters:params.targetHeightMeters});
    root.userData.studioState=model.state;
    let disposed=false;
    function update(_dt,elapsed) {
      if(!Number.isFinite(elapsed)||elapsed<0)throw new RangeError('Studio clock must be finite and nonnegative.');
      animateGearTrain(model,elapsed,params);
    }
    update(0,0);
    return {
      root,update,
      seek(seconds){update(0,seconds);},
      dispose() {
        if(disposed)return;disposed=true;
        root.removeFromParent();
        disposeStudioMaterials(palette);
      },
    };
  },
};
