import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('..',import.meta.url));
const scene=JSON.parse(await fs.readFile(path.join(root,'scenes','why-pot-bottom-black.json'),'utf8'));
const sampleRate=48000;
const frames=Math.round(scene.durationSec*sampleRate);
const pcm=Buffer.alloc(frames*4);
let seed=735417,low=0,noiseState=0;
function random(){seed=(seed+0x6D2B79F5)>>>0;let value=Math.imul(seed^(seed>>>15),1|seed);value=(value+Math.imul(value^(value>>>7),61|value))^value;return ((value^(value>>>14))>>>0)/4294967296;}
for(let frame=0;frame<frames;frame++){
  const t=frame/sampleRate;
  const envelope=Math.min(t/.45,1)*Math.min((scene.durationSec-t)/1.0,1);
  const noise=random()*2-1;
  low=.992*low+.008*noise;
  noiseState=.93*noiseState+.07*noise;
  const pulseInterval=.50;
  const local=t%pulseInterval;
  const bubble=Math.sin(2*Math.PI*(1160+Math.sin(t*11)*250)*local)*Math.exp(-local*58)*Math.sin(local*13)**2;
  const slow=Math.sin(t*2*Math.PI*82+Math.sin(t*.7)*.2)*.004;
  const boiler=(noiseState*.16+low*.4+bubble*.008+slow)*envelope*.4;
  const sample=Math.round(Math.tanh(boiler)*.60*32767*envelope);
  const right=Math.round(Math.tanh(boiler*.93+noise*.0015)*.60*32767*envelope);
  pcm.writeInt16LE(sample,frame*4);pcm.writeInt16LE(right,frame*4+2);
}
const header=Buffer.alloc(44);header.write('RIFF');header.writeUInt32LE(36+pcm.length,4);header.write('WAVEfmt ',8);header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(2,22);header.writeUInt32LE(sampleRate,24);header.writeUInt32LE(sampleRate*4,28);header.writeUInt16LE(4,32);header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(pcm.length,40);
await fs.writeFile(path.join(root,'assets','soot-narration','boil-ambience.wav'),Buffer.concat([header,pcm]));
await fs.writeFile(path.join(root,'assets','soot-narration','NOTE.txt'),`Original deterministic TTS and synthesized ambience for an illustrated cooking-safety explainer.\n\nNarration is generated offline using Microsoft voices available on this Windows installation, not a human recording.\n\nThe pot, stove, bubbles, flame and soot are an illustrative 3D simulation, not measured laboratory footage. Soot particles and glow are exaggerated for readability.\n\nReasoning scope: black marks under a pot are OFTEN soot from oxygen-poor gas combustion, not always soot. Heat oxide or other surface deposits can be unrelated. Follow the supplied burner, ventilation and cooling precautions.\n`,'utf8');
console.log(`Original boiling ambience generated: ${scene.durationSec}s stereo 48kHz, ${frames} frames/channel.`);
