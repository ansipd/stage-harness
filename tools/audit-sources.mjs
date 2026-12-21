import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkThreeCompat } from '../src/core/ecosystem.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const args=process.argv.slice(2);
const custom=args.indexOf('--repos');
const all=args.includes('--all');
const out=args.includes('--out')?path.resolve(args[args.indexOf('--out')+1]):path.join(root,'catalog','external-candidates.json');
const defaults=[
 ['pmndrs/drei-vanilla','objects'],['pmndrs/drei','objects'],['gkjohnson/three-gpu-pathtracer','rendering'],
 ['pradeepxkapoor/fibril-motion','effects'],['petergpt/cpp-3d-styles','cinematography'],
 ['maxliebscher/WateryJS','nature'],['maxliebscher/animaJS','nature'],['maxliebscher/WeedsJS','nature'],
 ['maxliebscher/KonstruktJS','nature'],['maxliebscher/GeoloJS','nature'],['greensock/GSAP','timelines'],
 ['yomotsu/camera-controls','cameras'],['Alchemist0823/three.quarks','vfx'],['protectwise/troika-three-text','typography'],
 ['gkjohnson/three-mesh-bvh','geometry'],['azakhary/humanoit','actors'],['pyviny/three-live','agent-tools'],
 ['SunneV/Eteru-ThreeJS-VFX','vfx'],['azakhary/nixie-fx','vfx'],['wass08/wawa-vfx','vfx'],
 ['takram-design-engineering/three-geospatial','worlds'],['Ameobea/three-good-godrays','lighting'],
 ['norio/three-stylized-water','water'],['LeanEntropy/cozywater','water'],['dgreenheck/ez-tree','nature'],
 ['remotion-dev/template-three','video-as-code'],['heygen-com/hyperframes','video-as-code'],
 ['gkjohnson/three-bvh-csg','geometry'],['farazzshaikh/THREE-CustomShaderMaterial','materials'],
 ['theatre-js/theatre','timelines'],['nytimes/three-story-controls','cameras'],
 ['CloudAI-X/threejs-skills','agent-tools'],['google/three-live','agent-tools'],['0xCodez/astra-3d-studio','agent-tools'],
 ['CK42BB/procedural-landscapes-threejs','nature'],['CK42BB/procedural-clouds-threejs','nature'],
 ['CK42BB/procedural-grass-threejs','nature'],['CK42BB/procedural-weather-threejs','nature'],
 ['directed-games/charbaby','actors'],['bakboem/ai-3d-character-pipeline','actors'],
 ['mochiya-labs/three-liltoon','anime'],['met4citizen/talkinghead','actors'],['majidmanzarpour/threejs-talking-avatar','actors'],
 ['Vane11ope/three-neatline','geometry'],
];
const sources=custom>=0?args[custom+1].split(',').map(v=>v.trim()).map(v=>[v,'user-requested']):(all?defaults:defaults.filter(([repo])=>['pradeepxkapoor/fibril-motion','petergpt/cpp-3d-styles','gkjohnson/three-gpu-pathtracer','yomotsu/camera-controls','maxliebscher/WateryJS','greensock/GSAP'].includes(repo)));
let metadataApiAvailable=true;

async function publicRepositoryDocs(fullName){
  let branch=null;
  const home=await obtain(`https://github.com/${fullName}`).catch(()=>null);
  const match=home?.match(/"defaultBranch":"([^"]+)"/);
  if(match?.[1])branch=match[1];
  if(!branch){
    for(const candidate of ['main','master']){
      const probe=await obtain(`https://raw.githubusercontent.com/${fullName}/${candidate}/README.md`).catch(()=>null);
      if(probe){branch=candidate;break;}
    }
  }
  if(!branch)throw new Error('Public default branch could not be resolved without the API.');
  return branch;
}

async function obtain(url,asJson=false,timeout=15000){
  const timer=new AbortController();const timeoutId=setTimeout(()=>timer.abort(),timeout);
  try{
    const response=await fetch(url,{headers:{'User-Agent':'stage-harness-public-source-audit'},signal:timer.signal});
    if(!response.ok)throw new Error(`HTTP ${response.status} on ${url}`);
    return asJson?await response.json():await response.text();
  }finally{clearTimeout(timeoutId);}
}

async function inspect(fullName,role){
  if(!/^[\w.-]+\/[\w.-]+$/.test(fullName))throw new Error(`Invalid public GitHub owner/repo: ${fullName}`);
  let metadata=null;
  if(metadataApiAvailable){
    try{metadata=await obtain(`https://api.github.com/repos/${fullName}`,true);}
    catch(error){
      if(/HTTP (403|429)/.test(error.message)){metadataApiAvailable=false;console.log('GitHub API rate limit reached; using public raw documentation only.');}
      else throw error;
    }
  }
  const branch=metadata?.default_branch || await publicRepositoryDocs(fullName);
  const base=`https://raw.githubusercontent.com/${metadata?.full_name || fullName}/${branch}`;
  const [readme,packageContent,licenseHead]=await Promise.all([
    obtain(`${base}/README.md`).catch(()=>''),obtain(`${base}/package.json`).catch(()=>null),obtain(`${base}/LICENSE`).catch(()=>obtain(`${base}/LICENSE.md`).catch(()=>'')),
  ]);
  let pkg=null;try{pkg=packageContent?JSON.parse(packageContent):null;}catch{}
  const scopedLicense=pkg?.license || licenseHead.match(/(MIT License|Apache License|ISC License|GNU GENERAL PUBLIC LICENSE|BSD \d-Clause License)/)?.[0] || metadata?.license?.spdx_id || 'UNKNOWN';
  const peerThree=pkg?.peerDependencies?.three || null;
  const compatibility=checkThreeCompat({name:pkg?.name || fullName.split('/')[1],description:metadata?.description || (pkg?.description || ''),peerDependencies:pkg?.peerDependencies||{}},'0.185.1');
  const styles=/c\+\+|cstyle|cpp-3d-style/i.test(`${metadata?.language || (fullName==='petergpt/cpp-3d-styles'?'C++':'')} ${fullName}`);
  const pathTracer=/pathtracer|path tracer/.test(`${fullName} ${pkg?.name||''}`);
  const independentCanvas=/createfibril|own canvas|separate canvas|canvas2d fallback/i.test(readme)||fullName==='pradeepxkapoor/fibril-motion';
  let mode='adapter_candidate';
  let note='Only a candidate until a thin, normalized adapter and all four real clock/error/disposal gates pass.';
  if(styles){mode='style_reference';note='Not a Three.js runtime dependency. Useful cinematography and agent-review reference; separate C++ toolchain is not qualified here.';}
  else if(independentCanvas){mode='own_canvas_bridge_required';note='Owns a WebGL/2D canvas. Do not install directly as a StageModule; assess a true geometry/material bridge or preserve as isolated reference.';}
  else if(/remotion|hyperframes|react-three-fiber|template-three|three-live|astra|studio|sphere|theatre|gsap|R3F|react|story-controls/i.test(`${fullName} ${pkg?.name||''}`)){mode='workflow_or_bridge_review';note='Potential director/timeline/tooling role. Validate external Three scene ownership and its render scheduler before integration.';}
  if(pathTracer)note='Potential shared offline rendering upgrade, not an ordinary primitive adapter. Benchmark memory/frame time and test the pinned Three version before enabling a path-traced look.';
  if(compatibility.status==='incompatible')mode='incompatible';
  else if(compatibility.status==='caution')note+=' Compatibility metadata needs extra caution and source-level review.';
  return {
    repo:metadata?.full_name || fullName,url:metadata?.html_url || `https://github.com/${fullName}`,role,description:metadata?.description || pkg?.description || null,
    license:scopedLicense,spdx:metadata?.license?.spdx_id || null,language:metadata?.language || null,
    latestPush:metadata?.pushed_at || null,stars:metadata?.stargazers_count ?? null,
    sourceAccess:metadata?'GitHub API':'public raw documentation',
    package:pkg?.name||null,version:pkg?.version||null,peerThree,
    clockEvidence:[...new Set((readme.match(/requestAnimationFrame|fixed[- ]step|advance\(|seek\(|update\(dt|pause\(|autoplay: false|destroy\(|dispose\(/gi)||[]).map(x=>x.toLowerCase()))],
    integration:{mode,note},
    threeMetadata:compatibility,
    proven:'Public repository metadata/documentation only. No package installed, source executed, visual quality promised or runtime adapter approved.',
  };
}

const reports=[];const limit=6;
for(let i=0;i<sources.length;i+=limit){
  const batch=sources.slice(i,i+limit).map(async ([repo,role])=>{
    try{return await inspect(repo,role);}catch(error){return {repo,role,integration:{mode:'blocked',note:error.message},license:'UNVERIFIED',proven:'Public metadata lookup did not produce an approved dependency.'};}
  });
  reports.push(...await Promise.all(batch));
  console.log(`Public metadata: ${Math.min(i+limit,sources.length)}/${sources.length}`);
}
const byMode={};for(const row of reports)byMode[row.integration.mode]=(byMode[row.integration.mode]||0)+1;
await fs.mkdir(path.dirname(out),{recursive:true});
await fs.writeFile(out,JSON.stringify({schemaVersion:1,pinnedThree:'0.185.1',scope:'Bounded public metadata research. These are not claims of integration or visual quality. Each dependency needs an explicit license review, thin adapter, version check and full verification.',counts:byMode,candidates:reports},null,2)+'\n');
console.log(JSON.stringify({out,total:reports.length,modes:byMode},null,2));
