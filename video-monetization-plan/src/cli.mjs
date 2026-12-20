import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  validateEpisodePolicy,
  buildDualFormatBundle,
  buildTeleprompterSheet,
  estimateRevenueModel,
  evaluateValidationScorecard,
} from './policy-engine.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLAN_ROOT = path.resolve(HERE, '..');
const POLICY_PATH = path.join(PLAN_ROOT, 'config', 'channel-policy.json');
const SLATE_PATH = path.join(PLAN_ROOT, 'data', 'slate-10.json');
const EXP_PATH = path.join(PLAN_ROOT, 'data', 'experiments.json');

function parseFlags(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { flags, positional };
}

async function loadJson(p) { return JSON.parse(await fs.readFile(p, 'utf8')); }
async function saveJson(p, data) {
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}
function getEngineRoot(policy) { return path.resolve(PLAN_ROOT, policy.engineRoot || '..'); }

function probeAudioDurationSec(filePath) {
  const res = spawnSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1', filePath,
  ], { encoding: 'utf8' });
  if (res.status !== 0) return null;
  const val = Number.parseFloat((res.stdout || '').trim());
  return Number.isFinite(val) ? Number(val.toFixed(3)) : null;
}

async function cmdSlate(policy, slate) {
  const rows = slate.episodes.map(ep => {
    const res = validateEpisodePolicy(ep, slate.episodes, policy);
    return {
      no: ep.number,
      id: ep.id,
      niche: ep.niche,
      status: ep.status,
      longSec: ep.longForm?.targetDurationSec,
      shortTeaserSec: ep.companionShort?.targetDurationSec,
      bespokeMoments: res.bespokeMomentsCount,
      sources: res.sourcesCount,
      policyPassed: res.passed,
      blockers: res.blockers.length,
      title: ep.title,
    };
  });
  console.log(JSON.stringify({
    channel: policy.channelName,
    strategy: `${policy.primaryFormat} + ${policy.secondaryFormat}`,
    excludedCategories: policy.excludedCategories,
    niches: policy.niches.map(n => ({ id: n.id, name: n.name, cpm: n.estimatedCpmUsd })),
    episodes: rows,
  }, null, 2));
}

async function cmdPolicy(policy, slate, positional, flags) {
  const targets = positional[0]
    ? slate.episodes.filter(e => e.id === positional[0] || String(e.number) === positional[0])
    : slate.episodes;
  if (!targets.length) throw new Error(`Episode '${positional[0]}' not found.`);
  const results = targets.map(ep => validateEpisodePolicy(ep, slate.episodes, policy));
  const anyFail = results.some(r => !r.passed);
  console.log(JSON.stringify({
    allPassed: !anyFail,
    checked: results.length,
    blockersTotal: results.reduce((a, r) => a + r.blockers.length, 0),
    results,
  }, null, 2));
  if (anyFail && !flags['report-only']) process.exitCode = 1;
}

async function cmdBundle(slate, positional) {
  const id = positional[0] || slate.episodes[0]?.id;
  const ep = slate.episodes.find(e => e.id === id || String(e.number) === id);
  if (!ep) throw new Error(`Episode '${id}' not found.`);
  const bundle = buildDualFormatBundle(ep);
  const outDir = path.join(PLAN_ROOT, 'episodes', ep.id);
  await fs.mkdir(outDir, { recursive: true });
  await saveJson(path.join(outDir, 'dual-bundle.json'), bundle);
  await fs.writeFile(path.join(outDir, 'youtube-chapters.txt'), `${bundle.longForm.youtubeChaptersText}\n`, 'utf8');
  console.log(JSON.stringify({
    episodeId: ep.id,
    savedBundle: `episodes/${ep.id}/dual-bundle.json`,
    savedChapters: `episodes/${ep.id}/youtube-chapters.txt`,
    longForm: {
      resolution: bundle.longForm.resolution,
      duration: bundle.longForm.totalDurationFormatted,
      midRollEligible: bundle.longForm.midRollEligible,
      sponsorSlot: bundle.longForm.sponsorSlot,
    },
    companionShort: bundle.companionShort,
  }, null, 2));
}

async function cmdExtractShort(flags) {
  const src = flags.master ? path.resolve(flags.master) : null;
  const startSec = Number(flags.start || 0);
  const durSec = Number(flags.duration || 42);
  const out = flags.out ? path.resolve(flags.out) : path.join(PLAN_ROOT, 'out', 'companion-short.mp4');
  if (!src) throw new Error('Usage: npm run extract-short -- --master <16x9-video.mp4> --start <sec> --duration <sec> --out <9x16-short.mp4>');
  await fs.access(src);
  await fs.mkdir(path.dirname(out), { recursive: true });
  const res = spawnSync('ffmpeg', [
    '-y', '-ss', String(startSec), '-t', String(durSec), '-i', src,
    '-vf', 'scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280',
    '-af', 'loudnorm=I=-14:TP=-1.0:LRA=11',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out,
  ], { encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`FFmpeg short extraction failed: ${res.stderr || res.stdout}`);
  console.log(JSON.stringify({ extractedShort: out, startSec, durSec }, null, 2));
}

async function cmdTeleprompter(slate, positional) {
  const id = positional[0] || slate.episodes[0]?.id;
  const ep = slate.episodes.find(e => e.id === id || String(e.number) === id);
  if (!ep) throw new Error(`Episode '${id}' not found.`);
  const sheet = buildTeleprompterSheet(ep);
  const outPath = path.join(PLAN_ROOT, 'episodes', ep.id, 'teleprompter.md');
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, sheet.markdown, 'utf8');
  console.log(JSON.stringify({
    episodeId: ep.id,
    saved: path.relative(PLAN_ROOT, outPath).replace(/\\/g, '/'),
    actsCount: sheet.actsCount,
    totalDurationSec: sheet.totalDurationSec,
  }, null, 2));
}

async function cmdVoice(policy, slate, positional, flags) {
  const id = positional[0];
  if (!id) throw new Error('Usage: npm run voice -- <episodeId> --file <voice.wav> | --tts');
  const ep = slate.episodes.find(e => e.id === id || String(e.number) === id);
  if (!ep) throw new Error(`Episode '${id}' not found.`);
  const epDir = path.join(PLAN_ROOT, 'episodes', ep.id);
  await fs.mkdir(epDir, { recursive: true });

  if (flags.file) {
    const srcPath = path.resolve(flags.file);
    await fs.access(srcPath);
    const outWav = path.join(epDir, 'human-voiceover.wav');
    const ff = spawnSync('ffmpeg', [
      '-y', '-i', srcPath,
      '-af', 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.1,loudnorm=I=-14:TP=-1.0:LRA=11',
      '-ar', '48000', '-ac', '1', outWav,
    ], { encoding: 'utf8' });
    if (ff.status !== 0) throw new Error(`FFmpeg voice processing failed: ${ff.stderr || ff.stdout}`);
    const dur = probeAudioDurationSec(outWav);
    ep.voiceover = { ...ep.voiceover, mode: 'human', humanAudio: path.relative(PLAN_ROOT, outWav).replace(/\\/g, '/'), measuredDurationSec: dur };
    await saveJson(SLATE_PATH, slate);
    console.log(JSON.stringify({ episodeId: ep.id, mode: 'human', saved: ep.voiceover.humanAudio, measuredDurationSec: dur }, null, 2));
    return;
  }

  if (flags.tts) {
    const engineRoot = getEngineRoot(policy);
    const draftSpec = path.join(epDir, 'draft-tts-scene.json');
    const provider = String(flags.provider || 'kokoro').toLowerCase();
    const voice = String(flags.voice || (provider === 'kokoro' ? 'am_michael' : 'en-US-AndrewNeural'));
    let t = 0;
    const segments = (ep.longForm?.acts || []).map(a => {
      const start = t;
      t += Number(a.targetSec || 60);
      return { id: a.id, startSec: start, maxDurationSec: Number(a.targetSec || 60), text: a.narration };
    });
    await saveJson(draftSpec, { name: ep.id, fps: 24, durationSec: t, voiceover: { provider, voice, segments } });
    const res = spawnSync('node', [path.join(engineRoot, 'src', 'cli', 'tts.mjs'), draftSpec], { cwd: engineRoot, stdio: 'inherit' });
    if (res.status !== 0) throw new Error('stage-harness TTS command exited non-zero.');
    ep.voiceover = { ...ep.voiceover, mode: 'tts', provider, voice };
    await saveJson(SLATE_PATH, slate);
    return;
  }

  throw new Error('Specify --file <path.wav|mp3> (human recording) or --tts [--provider kokoro|edge] [--voice am_michael].');
}

async function cmdNew(policy, slate, positional, flags) {
  const rawSlug = positional[0];
  if (!rawSlug) throw new Error('Usage: npm run new -- <slug> --niche <industrial-hidden-tech|civil-structural-physics> --title "..." --mechanism "..."');
  const slug = rawSlug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  const nextNum = slate.episodes.length + 1;
  const id = `ep${String(nextNum).padStart(2, '0')}-${slug}`;
  const niche = flags.niche || policy.niches[0].id;
  const title = flags.title || `Inside ${slug.replace(/-/g, ' ')}: How It Actually Works`;
  const mechanism = flags.mechanism || 'TODO: describe the exact engineering/physics mechanism.';

  const ep = {
    id, number: nextNum, niche, title, mechanism,
    hook: flags.hook || `TODO: write a high-curiosity hook for "${title}".`,
    status: 'draft',
    voiceover: { mode: 'human', draftAudio: null, humanAudio: null },
    disclosure: { alteredOrSynthetic: true, reason: 'Procedural 3D engineering cutaway.', reviewed: false },
    originality: { thesis: `Original 3D engineering cutaway explaining ${mechanism}`, humanReviewed: false, notCopiedTranslation: true },
    sources: [],
    longForm: {
      targetDurationSec: 540, aspectRatio: '16:9',
      acts: [
        { id: 'hook-scale', targetSec: 60, narration: 'TODO set scale & engineering stakes.' },
        { id: 'cutaway-core', targetSec: 150, narration: mechanism },
        { id: 'force-physics', targetSec: 140, narration: 'TODO visualize invisible forces/signals/heat.' },
        { id: 'failure-defense', targetSec: 120, narration: 'TODO show safety systems & extreme limits.' },
        { id: 'future-takeaway', targetSec: 70, narration: 'TODO crisp engineering synthesis.' },
      ],
      bespokeVisualMoments: [],
      sponsorSlot: { atSec: 230, durationSec: 60, fit: 'Cloud, CAD, hardware, or STEM education' },
    },
    companionShort: {
      extractFromAct: 'cutaway-core', targetDurationSec: 42, aspectRatio: '9:16',
      ctaToLongForm: 'Full 9-minute 3D breakdown linked below.',
    },
    visualSignature: {
      adapters: [flags.adapter || 'vfx-pack'],
      eteruPreset: flags.eteru || 'TBD — run npm run vfx -- "<keyword>"',
      cameraStyle: `custom-${slug}-cutaway`,
      palette: `custom-${slug}-palette`,
      heroObject: slug,
      look: 'studio_product',
    },
  };
  slate.episodes.push(ep);
  await saveJson(SLATE_PATH, slate);
  const sheet = buildTeleprompterSheet(ep);
  const tpPath = path.join(PLAN_ROOT, 'episodes', id, 'teleprompter.md');
  await fs.mkdir(path.dirname(tpPath), { recursive: true });
  await fs.writeFile(tpPath, sheet.markdown, 'utf8');
  console.log(JSON.stringify({ created: id, niche, teleprompter: `episodes/${id}/teleprompter.md` }, null, 2));
}

async function cmdScorecard(policy, flags) {
  const exp = await loadJson(EXP_PATH);
  if (flags.log) {
    const entry = {
      episodeId: String(flags.log),
      loggedAt: new Date().toISOString(),
      views: Number(flags.views || 0),
      ctrPct: Number(flags.ctr || 0),
      avgViewDurationPct: Number(flags.avd || 0),
      subsGained: Number(flags.subs || 0),
      usUkAudiencePct: Number(flags.usuk || 0),
    };
    const idx = exp.uploads.findIndex(u => u.episodeId === entry.episodeId);
    if (idx >= 0) exp.uploads[idx] = entry;
    else exp.uploads.push(entry);
    await saveJson(EXP_PATH, exp);
  }
  const scorecard = evaluateValidationScorecard(exp.uploads, policy);
  const revenueModel = estimateRevenueModel({
    longFormViews: Number(flags['lf-views'] || 50000),
    shortsViews: Number(flags['short-views'] || 100000),
    policy,
  });
  console.log(JSON.stringify({ scorecard, revenueModel }, null, 2));
}

async function cmdVfx(policy, positional) {
  const engineRoot = getEngineRoot(policy);
  const query = positional.join(' ').trim() || 'eteru vfx energy';
  const res = spawnSync('node', [path.join(engineRoot, 'src', 'cli', 'discover.mjs'), query], { cwd: engineRoot, stdio: 'inherit' });
  if (res.status !== 0) process.exitCode = res.status || 1;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { flags, positional } = parseFlags(rest);
  const policy = await loadJson(POLICY_PATH);
  const slate = await loadJson(SLATE_PATH);

  switch (command) {
    case 'slate': return cmdSlate(policy, slate);
    case 'policy': return cmdPolicy(policy, slate, positional, flags);
    case 'bundle': return cmdBundle(slate, positional);
    case 'extract-short': return cmdExtractShort(flags);
    case 'teleprompter': return cmdTeleprompter(slate, positional);
    case 'voice': return cmdVoice(policy, slate, positional, flags);
    case 'new': return cmdNew(policy, slate, positional, flags);
    case 'scorecard': return cmdScorecard(policy, flags);
    case 'vfx': return cmdVfx(policy, positional);
    default:
      console.log('Usage: node src/cli.mjs <slate|new|bundle|extract-short|teleprompter|voice|policy|scorecard|vfx>');
      process.exitCode = command ? 1 : 0;
  }
}

main().catch(err => { console.error(err.message); process.exit(1); });
