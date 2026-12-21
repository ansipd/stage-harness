import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { cliOptions } from '../node/args.mjs';
import { ROOT, scenePath } from '../node/session.mjs';
import { validateSceneSpec, snapToFrame } from '../core/scene-schema.mjs';
import { generateAdapterTemplate, buildRegistryEntry, normalizeAdapterId } from '../core/ecosystem.mjs';

const execute = promisify(execFile);
const clampN = (value, fallback = 3) => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback;
export const slugify = value => normalizeAdapterId(String(value || '').toLowerCase().replace(/\s+/g, '-'));

/** Convert content data into narration and camera beats. It never evaluates topic text as code. */
export function storyToBeats(source) {
  if (Array.isArray(source.shots)) {
    const beats = source.shots.map((shot, index) => {
      if (!Array.isArray(shot)) throw new Error('Timed source shots must be [id,narration,label,startSec,lengthSec].');
      const start = Number(shot[3]);
      if (shot[3]===null || shot[3]==='' || !Number.isFinite(start) || start < 0) throw new Error(`Timed shot ${index+1} needs a finite nonnegative startSec.`);
      return { id: slugify(shot[0] || `shot-${index+1}`), text: String(shot[1] || '').trim(), label: String(shot[2] || shot[1] || '').trim(), startSec: start, durationSec: clampN(shot[4]) };
    });
    if (beats.some(b => !b.text || b.startSec < 0)) throw new Error('Each timed shot needs narration and a nonnegative start.');
    return { beats, durationSec: Math.max(...beats.map(b => b.startSec + b.durationSec)) };
  }
  const text = String(source).replace(/\r/g, '').trim();
  if (!text) throw new Error('Empty story source.');
  const groups = text.split(/\n\s*\n/).flatMap(group => group.trim().split(/(?<=[.!?])\s+/)).filter(group => group.trim().length > 3);
  let elapsed = 0;
  const beats = groups.map((group, index) => {
    const durationSec = snapToFrame(Math.max(2.5, group.split(/\s+/).length / 3.0 + .9));
    const beat = { id:`line-${index+1}`,text:group.trim(),label:group.trim(),startSec:elapsed,durationSec };
    elapsed += durationSec;
    return beat;
  });
  if (!beats.length) throw new Error('Add at least one complete sentence for narration.');
  return { beats, durationSec: elapsed };
}

export async function initEpisode({ slug, topic, source, audio, adapterId, aspect = '16:9', provider = 'kokoro' }) {
  if(!source)throw new Error('Every episode needs a local narrative source: --source <story.txt|story.md|timed.json>.');
  slug = slugify(slug);
  topic = String(topic || slug.replace(/-/g, ' ')).trim();
  if (!topic || topic.length > 280) throw new Error('Provide a concise --topic (maximum 280 characters).');
  const subjectLabel = topic.replaceAll('*/','').replace(/\r?\n/g,' ');
  if (!['9:16','16:9'].includes(aspect)) throw new Error('Aspect is 9:16 or 16:9.');
  const episodeDir = path.join(ROOT,'episodes',slug);
  const sceneOut = path.join(ROOT,'scenes',`${slug}.json`);
  await fs.access(source).catch(() => { throw new Error(`Story source is missing: ${source}`); });
  try { await fs.access(sceneOut); throw new Error(`Refusing to overwrite scenes/${slug}.json`); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  await fs.mkdir(episodeDir,{recursive:true});
  const extension = path.extname(source).toLowerCase();
  const localSource = path.join(episodeDir,`source${extension}`);
  if(path.resolve(source)!==path.resolve(localSource))await fs.copyFile(source,localSource,fs.constants.COPYFILE_EXCL);
  const storedSource = path.relative(ROOT,localSource).replace(/\\/g,'/');
  let sourceType = extension, text, parsed;
  if (extension === '.json') {
    parsed = JSON.parse(await fs.readFile(source,'utf8'));
    if (!Array.isArray(parsed.shots) || parsed.shots.length===0) throw new Error('JSON init currently accepts the supplied [id,narration,label,start,length] shot array; a complete scene can be edited/validated directly.');
    sourceType = 'timed-shots';
  } else if (['.txt','.md','.srt'].includes(extension)) {
    text = await fs.readFile(source,'utf8');
    if (extension === '.srt') text = text.split(/\r?\n\s*\r?\n/).map(block => block.split(/\r?\n/).filter(line => !/^\s*\d+\s*$/.test(line) && !line.includes('-->')).join(' ')).join('\n\n');
  } else throw new Error('Use UTF-8 .txt, .md, .srt, or a supported timed JSON file as the initial content.');
  if (Buffer.byteLength(text || parsed.shots.map(s=>s[1]).join(' ')) > 4_000_000) throw new Error('Content exceeded the 4 MB narrative intake limit. Split the story into episodes.');
  const story = storyToBeats(text ?? parsed);
  const registryPath = path.join(ROOT,'registry.json');
  const registry = JSON.parse(await fs.readFile(registryPath,'utf8'));
  let createdAdapter = false;
  const id = normalizeAdapterId(adapterId || `${slug}-subject`);
  if (!registry.adapters[id]) {
    const adapterPath = path.join(ROOT,'src/adapters',`${id}.mjs`);
    await fs.writeFile(adapterPath,generateAdapterTemplate({id,description:`Draft subject-specific model for ${subjectLabel}. Replace the scaffold with correct geometry/materials.`}),{flag:'wx'});
    registry.adapters[id] = buildRegistryEntry({id,description:`Draft ${subjectLabel}; must replace scaffold geometry before production.`,tags:[slug,'custom','draft-scaffold']});
    await fs.writeFile(registryPath,JSON.stringify(registry,null,2)+'\n');
    createdAdapter = true;
  }
  await fs.mkdir(path.dirname(sceneOut),{recursive:true});
  let audioTrack = null;
  if (audio) {
    await fs.access(audio).catch(() => { throw new Error(`Audio source is missing: ${audio}`); });
    const audioDir = path.join(episodeDir,'audio');await fs.mkdir(audioDir,{recursive:true});
    const targetAudio = path.join(audioDir,path.basename(audio));
    try { await fs.access(targetAudio); throw new Error(`Audio destination already exists: ${targetAudio}`); } catch (error) { if(error.code!=='ENOENT') throw error; }
    await fs.copyFile(audio,targetAudio);
    audioTrack = {path:path.relative(ROOT,targetAudio).replace(/\\/g,'/'),volume:1};
  }
  const chapters = story.beats.map((beat,index)=>({label:beat.label,fromSec:beat.startSec,toSec:Math.min(story.durationSec,beat.startSec+beat.durationSec)}));
  const fullScene = {
    name:slug,fps:24,durationSec:story.durationSec,aspect,quality:'balanced',look:'studio_product',
    production:{topic,phase:createdAdapter?'draft-model-required':'directing',sourceFiles:[storedSource],sourceType,licenses:'Review source, models, narration, fonts and libraries; cite provenance in episode README.',source:storedSource},
    camera:{projection:'perspective'},
    modules:[
      {id:'subject',adapter:id,params:{}},
      {id:'presentation',adapter:'studio-frame',params:{title:topic.toUpperCase(),brand:'STUDIO',subjectId:'subject',chapters:chapters.map(c=>({label:c.label,startSec:c.fromSec,endSec:c.toSec}))}},
    ],
    shots:story.beats.map((beat,index)=>({id:beat.id,fromSec:beat.startSec,toSec:story.beats[index+1]?.startSec ?? story.durationSec,from:{position:[2.4,2.1,4.7],target:[0,.6,0],fov:36},to:{position:[2.1,2.2,4.5],target:[0,.65,0],fov:35},easing:'smoothstep'})),
    audio:audioTrack?[audioTrack]:[],
  };
  if (!audioTrack) fullScene.voiceover = {provider,voice:provider==='kokoro'?'am_michael':'en-US-AndrewNeural',rate:'+0%',segments:story.beats.map(b=>({id:b.id,text:b.text,startSec:b.startSec,maxDurationSec:Math.max(.5,b.durationSec-.18)}))};
  await fs.writeFile(sceneOut,JSON.stringify(fullScene,null,2)+'\n',{flag:'wx'});
  await fs.writeFile(path.join(episodeDir,'README.md'),`# ${topic}\n\nStatus: ${createdAdapter?'DRAFT — replace the scaffold model and review every frame':'Directing — inspect the model and shot choices'}.\n\n- Source: ${source}\n- Scene: scenes/${slug}.json\n- Audio: ${audioTrack?'Supplied narration/effects mix (verify rights)':'Generate narration with the selected provider before final rendering'}\n\nSubject text is data, never executable code. Verify factual statements, the appropriate model, physics, asset/library licenses, camera composition, accessibility, captions, and audio. Do not publish a draft because an exporter exits successfully.\n\nNext: npm run director -- check scenes/${slug}.json\nSee DIRECTOR.md for the full workflow.\n`);
  return {scene:path.relative(ROOT,sceneOut).replace(/\\/g,'/'),adapter:id,createdAdapter,phase:fullScene.production.phase,beats:story.beats.length,audio:audioTrack?.path||null};
}

export async function checkScene(file) {
  const scene = JSON.parse(await fs.readFile(file,'utf8'));
  const registry = JSON.parse(await fs.readFile(path.join(ROOT,'registry.json'),'utf8'));
  const report = validateSceneSpec(scene,{registry});
  if (scene.production?.phase==='draft-model-required') report.warnings.push('DRAFT: replace scaffold geometry and visually review it before treating this as a finished production.');
  for(const track of scene.audio||[]){
    const audioPath=path.resolve(ROOT,typeof track==='string'?track:track.path);
    try{await fs.access(audioPath);}catch{report.errors.push(`Missing audio asset: ${track.path||track}`);}
  }
  return {file,...report,production:scene.production||null};
}

async function run(script,args) {
  try {
    const result = await execute(process.execPath,[path.join(ROOT,'src/cli',script),...args],{cwd:ROOT,encoding:'utf8',maxBuffer:32*1024*1024});
    if(result.stderr)process.stderr.write(result.stderr);
    process.stdout.write(result.stdout);
  } catch(error) {
    const detail=String(error.stdout||error.stderr||error.message).trim();
    if(detail)process.stderr.write(detail.slice(-4000)+'\n');
    throw error;
  }
}

export async function main(argv=process.argv){
  const {values,positionals}=parseArgs(cliOptions({source:{type:'string'},audio:{type:'string'},adapter:{type:'string'},topic:{type:'string'},aspect:{type:'string'},provider:{type:'string'},variant:{type:'string'},'preview-only':{type:'boolean',default:false},'skip-captions':{type:'boolean',default:false},times:{type:'string'},'skip-tts':{type:'boolean',default:false},help:{type:'boolean',default:false}}));
  const [command,subjectRaw,...rest]=positionals;
  if(command==='help'||values.help){console.log('stage-harness director: init | check | prepare | preview | render | verify. Run without a command for full usage.');return;}
  if(command==='lesson'){ await run('lesson.mjs',process.argv.slice(3)); return; }
  if(command==='init'){
    if(!subjectRaw)throw new Error('Usage: director init <slug> --topic "..." --source <story.txt|story.md|timed.json> [--adapter existing-or-new-id] [--audio local-mix.wav] [--aspect 16:9]');
    console.log(JSON.stringify(await initEpisode({slug:subjectRaw,topic:values.topic || rest.join(' ') || subjectRaw,source:values.source && path.resolve(values.source),audio:values.audio && path.resolve(values.audio),adapterId:values.adapter,aspect:values.aspect||'16:9',provider:values.provider || 'kokoro'}),null,2));return;
  }
  if(command==='check'){
    const file=scenePath(subjectRaw);const report=await checkScene(file);console.log(JSON.stringify(report,null,2));if(!report.ok)process.exitCode=1;return;
  }
  if(command==='prepare'){
    const args=[subjectRaw,'--lock','--out',subjectRaw];
    if(values['skip-tts'])args.push('--skip-tts');if(values.provider)args.push('--provider',values.provider);
    await run('plan.mjs',args);return;
  }
  if(command==='preview'){
    const args=[subjectRaw];if(values.times)args.push('--times',values.times);if(values.out)args.push('--out',values.out);if(values.quality)args.push('--quality',values.quality);if(values.software)args.push('--software');await run('preview.mjs',args);return;
  }
  if(command==='render'){
    const args=[subjectRaw];if(values.out)args.push('--out',values.out);if(values.quality)args.push('--quality',values.quality);if(values.software)args.push('--software');await run('render.mjs',args);return;
  }
  if(command==='verify'){
    const args=[subjectRaw];if(values.software)args.push('--software');await run('verify.mjs',args);return;
  }
  console.log('Usage: director init <slug> --source <file> [--adapter id] | check <scene.json> | prepare <scene.json> | preview <scene.json> --times t1,t2 | render <scene.json> --out file.mp4 | verify <adapter-id>');
}

if(import.meta.url===pathToFileURL(process.argv[1]||'').href)main().catch(error=>{console.error(error.message);process.exitCode=1;});
