import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolveLessonTopic,configureLessonScene} from '../src/core/curated-lessons.mjs';
import {createTessellatedWater,applyBurnerLesson} from '../src/studio/pot-realism.mjs';
import {validateMusicPlan} from '../src/core/audio-plan.mjs';
import {ROOT} from '../src/node/session.mjs';
const execute=promisify(execFile);

test('curated topic routing accepts its intended lesson and refuses unrelated silent substitution',async()=>{
  const selected=await resolveLessonTopic('Why does the bottom of the pot turn black while boiling eggs?');
  assert.equal(selected.recipe.id,'pot-black-bottom-v1');
  await assert.rejects(()=>resolveLessonTopic('Why do migrating geese fly in formation?'),/No reviewed lesson/);
  const scene=configureLessonScene(selected.scene,{aspect:'16:9',quality:'balanced',previewOnly:true});
  assert.equal(scene.aspect,'16:9');assert.equal(scene.production.stage,'visual-review');
  assert.throws(()=>configureLessonScene(selected.scene,{aspect:'1:1'}),/Lesson aspect/);
});

test('water now has real interior tessellation and valid cutting topology',()=>{
  const water=createTessellatedWater(.45);
  assert.equal(water.vertices,2305);
  assert.equal(water.triangles,(2*24-1)*96);
  assert.ok(water.cut.length/3<water.triangles && water.cut.length/3>0);
  assert.ok([...water.geometry.attributes.position.array].every(Number.isFinite));
  assert.ok(water.geometry.attributes.normal.array.every(Number.isFinite));
});

test('burner lesson distinguishes exterior soot from inner patina without opening the exterior shot',()=>{
  assert.equal(applyBurnerLesson({},0).oxygen,1);
  assert.equal(applyBurnerLesson({},4).soot,0);
  assert.equal(applyBurnerLesson({},10).cutaway,0);
  assert.equal(applyBurnerLesson({},11).soot,1);
  assert.ok(applyBurnerLesson({},9).oxygen < .4);
  assert.equal(applyBurnerLesson({},22).oxygen,1);
  assert.ok(Math.abs(applyBurnerLesson({},16).cutaway-1)<1e-8);
});

test('validated music has frame-aligned, deterministic section gains and safe levels',()=>{
  const plan=validateMusicPlan({enabled:true,mood:'documentary',sections:[
    {startSec:0,endSec:6,gain:.7},{startSec:6,endSec:14,gain:.9},
  ]},14);
  assert.equal(plan.bpm,84);
  assert.equal(plan.gainAtTime(0),.7);
  assert.equal(plan.gainAtTime(6),.9);
  assert.equal(plan.gainAtTime(12),.9);
  for(const t of [3,5.75,6.125,8,31/24]) assert.ok(plan.gainAtTime(t)>.7-.01);
  assert.equal(plan.gainAtTime(31/24),plan.gainAtTime(31/24));
  assert.throws(()=>validateMusicPlan({enabled:true,sections:[{startSec:1,endSec:.4}]},5),/within the scene/);
  assert.throws(()=>validateMusicPlan({enabled:true,bpm:0},5),/BPM/);
});

test('single-scene prepare synthesizes actual 48k stereo music without duplicate tracks',async()=>{
  const outputDir=path.join(ROOT,'artifacts/tmp/music-plan-test');
  await fs.mkdir(outputDir,{recursive:true});
  const file=path.join(outputDir,'music-plan.json');
  try{
    const scene={name:'music-plan-test',fps:24,durationSec:1,aspect:'16:9',quality:'cpu_safe',look:'studio_product',
      modules:[{id:'subject',adapter:'boiling-pot',params:{mode:'burner-soot'}}],shots:[{fromSec:0,toSec:1,from:{position:[.6,.4,1],target:[0,.1,0]}}],
      audio:[{id:'existing-effects',path:'assets/audio/boiling-eggs-sfx.wav',volume:.4}],
      music:{enabled:true,mood:'documentary',volume:.1,mixVolume:.4,sections:[{startSec:0,endSec:1,gain:.8}]}};
    await fs.writeFile(file,JSON.stringify(scene));
    const {stdout}=await execute(process.execPath,[path.join(ROOT,'src/cli/plan.mjs'),file,'--lock','--out',file,'--skip-tts'],{cwd:ROOT});
    const report=JSON.parse(stdout);
    assert.equal(report.music.provider,'local-original-synthesis');
    const bytes=await fs.readFile(path.join(ROOT,report.music.relativePath));
    assert.equal(bytes.toString('ascii',0,4),'RIFF');
    assert.equal(bytes.readUInt32LE(24),48000);assert.equal(bytes.readUInt16LE(22),2);
    const patched=JSON.parse(await fs.readFile(file,'utf8'));
    assert.equal(patched.audio.filter(track=>track.id==='music-score').length,1);
  }finally{await fs.rm(outputDir,{recursive:true,force:true});}
});
