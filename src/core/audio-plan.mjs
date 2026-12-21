export const ALLOWED_MUSIC_MOODS = new Set(['wonder','documentary','tension','emotional','upbeat']);
const DEFAULT_BPM = {wonder:92,documentary:84,tension:104,emotional:72,upbeat:118};

const boundedNumber = (value, fallback, min = 0, max = 2) => Number.isFinite(Number(value)) && Number(value) >= min && Number(value) <= max ? Number(value) : fallback;

export function createMusicIntensityCurve(sections, durationSec, fps = 24) {
  const sorted = (sections || []).map((entry,index) => {
    const startSec = Number(entry.startSec), endSec = Number(entry.endSec);
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || endSec <= startSec || endSec > durationSec) {
      throw new Error(`Music section ${index + 1} must lie within the scene and end after it starts.`);
    }
    for (const time of [startSec,endSec]) {
      if (Math.abs(time*fps - Math.round(time*fps)) > 1e-7) throw new Error('Music section boundaries must lie on exact frame boundary times.');
    }
    return {startSec,endSec,gain:boundedNumber(entry.gain,1)};
  }).sort((a,b)=>a.startSec-b.startSec);
  for(let i=1;i<sorted.length;i++) if(sorted[i].startSec<sorted[i-1].endSec) throw new Error('Music sections may not overlap; choose concordant transitions instead.');
  return (seconds) => {
    let gain=1;
    for(const section of sorted){
      if (seconds === section.startSec){ gain=section.gain;continue;}
      const fade=Math.min(.25, section.startSec/2);
      if (seconds < section.startSec-fade) return gain;
      if (seconds <= section.startSec+fade){
        const t=Math.max(0,Math.min(1,(seconds-(section.startSec-fade))/(fade*2||1)));
        return gain+(section.gain-gain)*(t*t*(3-2*t));
      }
      if(seconds < section.endSec){gain=section.gain;continue;}
      gain=section.gain;
    }
    return gain;
  };
}

export function validateMusicPlan(plan, durationSec, fps=24) {
  if(plan === undefined || plan === null) return null;
  if(typeof plan!=='object' || Array.isArray(plan)) throw new Error('music must be an object with enabled:false or composer settings.');
  if(plan.enabled === false) return null;
  if(plan.enabled !== true) throw new Error('music.enabled must be true for automatically prepared original music.');
  if(!Number.isFinite(durationSec)||durationSec<=0) throw new Error('Music requires a finite positive scene duration.');
  const mood=plan.mood ?? 'documentary';
  if(!ALLOWED_MUSIC_MOODS.has(mood)) throw new Error(`Unknown original music mood '${mood}'.`);
  const bpm=plan.bpm ?? DEFAULT_BPM[mood];
  if(!Number.isFinite(bpm)||bpm<30||bpm>240) throw new Error('Music BPM must be between 30 and 240.');
  const gainAtTime=createMusicIntensityCurve(plan.sections||[],durationSec,fps);
  return {
    enabled:true,mood,bpm,
    volume:boundedNumber(plan.volume,.22,.0,.75),
    mixVolume:boundedNumber(plan.mixVolume,.65,.0,1.5),
    sections:plan.sections||[],gainAtTime,
  };
}
