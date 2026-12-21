import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { prepareLessonFiles, resolveLessonTopic } from '../core/curated-lessons.mjs';
import { parseArgsFor } from '../node/args.mjs';
import { ROOT } from '../node/session.mjs';
const execute = promisify(execFile);

async function run(script,args) {
  try {
    const result = await execute(process.execPath,[path.join(ROOT,'src/cli',script),...args],{cwd:ROOT,encoding:'utf8',maxBuffer:32*1024*1024});
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.stdout) process.stdout.write(result.stdout);
    const text=result.stdout.trim();
    if (!text) return null;
    try{return JSON.parse(text);}catch{return {raw:text};}
  } catch(error) {
    const detail=String(error.stdout||error.stderr||error.message).trim();
    if(detail)process.stderr.write(detail.slice(-4000)+'\n');
    throw error;
  }
}

async function present() {
  const {values,positionals}=parseArgsFor({
    topic:{type:'string'},aspect:{type:'string'},times:{type:'string'},
    'preview-only':{type:'boolean',default:false},
    variant:{type:'string'},'skip-tts':{type:'boolean',default:false},
    'skip-captions':{type:'boolean',default:false},
  });
  const topic=values.topic||positionals.join(' ');
  if(!topic) throw new Error('Usage: director lesson --topic "..." [--aspect 9:16|16:9] [--variant v2] [--preview-only] [--out artifacts/lesson/movie.mp4]');
  const variant=String(values.variant||'v1');
  if(!/^[a-z0-9][a-z0-9_-]{0,32}$/.test(variant)) throw new Error('--variant must use safe lowercase letters, digits, hyphens or underscores.');
  const initial=await resolveLessonTopic(topic,{outName:'pot-surface-stains-'+variant});
  // Name the episode explicitly so derived variants do not overwrite an earlier version.
  initial.scene.name='pot-surface-stains-'+variant;
  const prepared=await prepareLessonFiles({topic,outName:initial.scene.name,aspect:values.aspect,quality:values.quality,previewOnly:values['preview-only']});
  const options=[];
  if(values.software)options.push('--software');
  if(values['skip-tts'])options.push('--skip-tts');
  if(values.quality)options.push('--quality',values.quality);
  if(values['preview-only']){
    const times=values.times || prepared.scene.shots.flatMap(shot=>[shot.fromSec,Math.max(shot.fromSec,shot.toSec-1/24)]).join(',');
    const args=[prepared.scenePath,'--times',times,'--out',path.join(ROOT,'artifacts',prepared.scene.name),...options.filter(x=>x!=='--skip-tts')];
    const report=await run('preview.mjs',args);
    console.log(JSON.stringify({stage:'native visual proof',scene:prepared.scenePath,preview:report,requiresReview:true},null,2));
    return report;
  }
  await run('plan.mjs',[prepared.scenePath,'--lock','--out',prepared.scenePath,...options.filter(x=>x!=='--software')]);
  const output=path.resolve(values.out || path.join(ROOT,'artifacts',prepared.scene.name,`${prepared.scene.name}.mp4`));
  try{await fs.access(output);throw new Error(`Output already exists: ${output}. Use a new --variant or --out name.`);}catch(error){if(error.code!=='ENOENT')throw error;}
  const renderOptions=[prepared.scenePath,'--out',output,...options];
  if(!values['skip-captions'])renderOptions.push('--burn-captions');
  const report=await run('render.mjs',renderOptions);
  const published = JSON.parse(await fs.readFile(output + '.stats.json','utf8'));
  const finalPath=published.captionedOutput||output;
  const reportDirectory=path.dirname(finalPath);
  await fs.mkdir(reportDirectory,{recursive:true});
  prepared.productionReportPath=path.join(reportDirectory,'production-report.json');
  await fs.writeFile(prepared.productionReportPath,JSON.stringify({...prepared,media:published},null,2)+'\n','utf8');
  console.log(JSON.stringify({stage:'rendered',scene:prepared.scenePath,video:finalPath,media:published,caveats:['Curated illustrative scene, not pure photographic realism.','Requires visual and listening review of the actual delivery.']},null,2));
  return {...report,finalPath};
}

present().catch(error=>{console.error(error.message);process.exitCode=1;});
