import { applyBurnerLesson } from './pot-realism.mjs';

function finiteCue(cues,name,fallback){
  const value=cues?.[name];
  if(value===undefined) return fallback;
  if(!Number.isFinite(value)||value<0) throw new Error(`Lesson cue '${name}' must be a finite nonnegative time.`);
  return value;
}
const smooth01=value=>{const t=Math.max(0,Math.min(1,value));return t*t*(3-2*t);};

/** Derive lesson motion, staining and burner shutdown from the actual narration cue anchors. */
export function resolveStainTimeline(state,elapsed,cues){
  if(!cues) return applyBurnerLesson(state,elapsed);
  const rich=finiteCue(cues,'richFlameStartSec',7.6);
  const stain=finiteCue(cues,'stainRevealSec',11.5);
  const different=finiteCue(cues,'stainDifferentSec',16);
  const cleaning=finiteCue(cues,'cleaningStartSec',18.2);
  const safety=finiteCue(cues,'safetyStartSec',21.4);
  const oxygenDeficit=smooth01((elapsed-rich)/1.9)*(1-smooth01((elapsed-safety)/1.5));
  return {
    ...state,
    soot:smooth01((elapsed-rich)/Math.max(.1,stain-rich)),
    oxygen:1-.82*oxygenDeficit,
    oxidation:.52*smooth01((elapsed-stain)/Math.max(.1,different-stain)),
    cleanWipe:smooth01((elapsed-cleaning)/Math.max(.1,safety-cleaning)),
    cutaway:smooth01((elapsed-stain)/.75)*(1-smooth01((elapsed-cleaning)/.8)),
    sulfurIntensity:0,impactStrength:0,
    burnerOn:elapsed<safety?1:0,
  };
}
