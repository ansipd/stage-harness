import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { ROOT } from '../node/session.mjs';
import { validateSceneSpec } from '../core/scene-schema.mjs';

const coverageFile = path.join(ROOT,'production/recipes/coverage.json');

export async function resolveLessonTopic(rawTopic, options = {}) {
  const topic = String(rawTopic || '').trim();
  if (!topic || topic.length > 280) throw new Error('Provide one concise lesson topic, up to 280 characters.');
  const tokens = new Set(topic.toLowerCase().match(/[a-z0-9]+/g) || []);
  const catalog = JSON.parse(await fs.readFile(coverageFile,'utf8'));
  const matches = (catalog.recipes || []).filter(recipe =>
    (recipe.requiredTokenSets || []).every(words => words.some(word => tokens.has(word)))
  );
  if (!matches.length) {
    throw new Error('No reviewed lesson matches this topic. An agent must research the content and provide a suitable model instead of substituting an unrelated scene.');
  }
  if (matches.length > 1) throw new Error('This topic matches more than one lesson. Specify a recipe explicitly and review its source and subject models.');
  const selected = matches[0];
  const filename = path.resolve(ROOT,'production/recipes',selected.scene);
  if (!filename.startsWith(path.join(ROOT,'production/recipes') + path.sep)) throw new Error('Invalid recipe location.');
  const scene = JSON.parse(await fs.readFile(filename,'utf8'));
  scene.name = options.outName || scene.name;
  scene.production = {
    ...scene.production,
    topic,
    recipeId:selected.id,
    coverage:'reviewed-curated-lesson',
    topicLexicalMatch:true,
  };
  return {recipe:selected,scene};
}

export function configureLessonScene(scene, {aspect = null, quality = null, previewOnly = false} = {}) {
  const configured = structuredClone(scene);
  if (aspect !== null) {
    if (!['9:16','16:9'].includes(aspect)) throw new Error('Lesson aspect must be 9:16 or 16:9.');
    configured.aspect = aspect;
  }
  if (quality !== null) {
    if (!['cpu_safe','low','balanced_fast','balanced'].includes(quality)) throw new Error(`Unsupported lesson quality '${quality}'.`);
    configured.quality = quality;
  }
  configured.production = {
    ...configured.production,
    offlineVoiceServices:true,
    stage: previewOnly ? 'visual-review' : 'complete-proposal',
  };
  const registry = JSON.parse(fsSync.readFileSync(path.join(ROOT,'registry.json'),'utf8'));
  const check = validateSceneSpec(configured,{registry});
  if (!check.ok) throw new Error(`Lesson is invalid: ${check.errors.join('; ')}`);
  return configured;
}

export async function prepareLessonFiles({topic,aspect,quality,previewOnly=false,outName=null}) {
  const resolved = await resolveLessonTopic(topic, {outName});
  const scene = configureLessonScene(resolved.scene,{aspect,quality,previewOnly});
  const episodeName = scene.name;
  const episodeDir = path.join(ROOT,'episodes',episodeName);
  const scenePath = path.join(ROOT,'scenes',`${episodeName}.json`);
  try { await fs.access(scenePath); throw new Error(`Scene already exists: ${scenePath}. Choose a different scene name or review it instead of overwriting.`); }
  catch(error) {if(error.code !== 'ENOENT') throw error;}
  await fs.mkdir(episodeDir,{recursive:true});
  await fs.writeFile(scenePath,JSON.stringify(scene,null,2)+'\n',{flag:'wx'});
  const manifest = {recipeId:resolved.recipe.id,userTopic:topic,scene:path.relative(ROOT,scenePath).replace(/\\/g,'/'),
    fps:scene.fps,frames:Math.round(scene.durationSec*scene.fps),aspect:scene.aspect,quality:scene.quality,
    actualVisualModel:'boiling-pot',intendedCoverage:'Pot-bottom discoloration and burner soot, with distinctions and safety limit notes',
    noGeneralTextToScenePromise:true,noOnlineVoiceServices:true};
  await fs.writeFile(path.join(episodeDir,'production-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  await fs.writeFile(path.join(episodeDir,'README.md'),
`# ${topic}\n\nThis is a supported curated production example, not a promise of automatic high realism from every short prompt.\n\n- Source model: boiling-pot procedural scene; not a photographically captured physical pot.\n- Narration: local Kokoro, not a live voice actor.\n- Music: original procedural synthesis, not a licensed stock recording.\n- Lighting: Studio Small 09 (CC0, Poly Haven).\n- Rendering: fixed 24 fps, native frame stepping, one Three.js runtime.\n\nReview its models, factual statements, suitability for the target audience, audio presentation, and the final video. A completed export is not itself proof of realism, scientifically correct claims, or good subjective listening quality.\n`,{flag:'wx'});
  return {scene,scenePath,manifest,resolvedRecipe:resolved.recipe};
}
