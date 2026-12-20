import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeStem } from './session.mjs';

const PROJECT_ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const SFX_SAMPLE_RATE = 48000;

function seededRandom(seed = 7711) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smooth(edge0, edge1, x) {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function addSample(left, right, idx, lVal, rVal = lVal) {
  if (idx < 0 || idx >= left.length) return;
  left[idx] += lVal;
  right[idx] += rVal;
}

function mixCue(left, right, cue, rand) {
  const sr = SFX_SAMPLE_RATE;
  const startIdx = Math.max(0, Math.floor((cue.startSec || 0) * sr));
  const vol = cue.volume ?? 0.6;
  const pan = Math.max(-0.9, Math.min(0.9, cue.pan ?? 0));
  const gainL = vol * Math.cos((pan + 1) * Math.PI * 0.25);
  const gainR = vol * Math.sin((pan + 1) * Math.PI * 0.25);
  const dur = cue.durationSec;

  switch (cue.type) {
    case 'ambience-boil': {
      const len = Math.floor((dur ?? 10) * sr);
      let lpL = 0, lpR = 0, airL = 0, airR = 0;
      for (let k = 0; k < len && startIdx + k < left.length; k++) {
        const t = k / sr;
        const env = smooth(0, 0.35, t) * (1 - smooth(dur - 0.4, dur, t));
        const wL = rand() * 2 - 1, wR = rand() * 2 - 1;
        lpL += 0.032 * (wL - lpL); lpR += 0.032 * (wR - lpR);
        airL += 0.14 * (wL - airL); airR += 0.14 * (wR - airR);
        addSample(left, right, startIdx + k, env * (lpL * 0.18 + airL * 0.025) * gainL, env * (lpR * 0.18 + airR * 0.025) * gainR);
      }
      const bubbles = Math.max(8, Math.round((dur ?? 10) * 9));
      for (let b = 0; b < bubbles; b++) {
        const bStart = startIdx + Math.floor(rand() * Math.max(1, len - 4000));
        const bLen = Math.floor((0.026 + rand() * 0.055) * sr);
        const f0 = 260 + rand() * 520, f1 = f0 * (1.7 + rand() * 0.8);
        const amp = 0.06 + rand() * 0.08;
        let phase = 0;
        for (let k = 0; k < bLen && bStart + k < left.length; k++) {
          const u = k / bLen;
          phase += (2 * Math.PI * (f0 + (f1 - f0) * Math.pow(u, 0.72))) / sr;
          const s = Math.sin(phase) * Math.sin(Math.min(1, u * 6) * Math.PI * 0.5) * Math.exp(-u * 5.1) * amp;
          addSample(left, right, bStart + k, s * gainL, s * gainR);
        }
      }
      break;
    }
    case 'ambience-wind': {
      const d = dur ?? 10;
      const len = Math.floor(d * sr);
      let lpL = 0, lpR = 0;
      for (let k = 0; k < len && startIdx + k < left.length; k++) {
        const t = k / sr;
        const env = smooth(0, 0.5, t) * (1 - smooth(d - 0.5, d, t));
        const gust = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 0.85 + Math.sin(t * 0.31)));
        const rate = 0.012 + 0.03 * gust;
        lpL += rate * ((rand() * 2 - 1) - lpL);
        lpR += rate * ((rand() * 2 - 1) - lpR);
        addSample(left, right, startIdx + k, env * gust * lpL * 0.55 * gainL, env * gust * lpR * 0.55 * gainR);
      }
      break;
    }
    case 'ambience-rain': {
      const d = dur ?? 10;
      const len = Math.floor(d * sr);
      let bpL = 0, bpR = 0, prevL = 0, prevR = 0;
      for (let k = 0; k < len && startIdx + k < left.length; k++) {
        const t = k / sr;
        const env = smooth(0, 0.4, t) * (1 - smooth(d - 0.4, d, t));
        const wL = rand() * 2 - 1, wR = rand() * 2 - 1;
        const hpL = wL - prevL, hpR = wR - prevR;
        prevL = wL; prevR = wR;
        bpL = 0.78 * bpL + 0.22 * hpL;
        bpR = 0.78 * bpR + 0.22 * hpR;
        addSample(left, right, startIdx + k, env * bpL * 0.16 * gainL, env * bpR * 0.16 * gainR);
      }
      break;
    }
    case 'ambience-room': {
      const d = dur ?? 10;
      const len = Math.floor(d * sr);
      let lpL = 0, lpR = 0;
      for (let k = 0; k < len && startIdx + k < left.length; k++) {
        const t = k / sr;
        const env = smooth(0, 0.5, t) * (1 - smooth(d - 0.5, d, t));
        lpL += 0.008 * ((rand() * 2 - 1) - lpL);
        lpR += 0.008 * ((rand() * 2 - 1) - lpR);
        const pad = Math.sin(2 * Math.PI * 174.61 * t) * 0.012 + Math.sin(2 * Math.PI * 220 * t) * 0.009;
        addSample(left, right, startIdx + k, env * (lpL * 0.08 + pad) * gainL, env * (lpR * 0.08 + pad) * gainR);
      }
      break;
    }
    case 'whoosh': {
      const d = dur ?? 0.55;
      const len = Math.floor(d * sr);
      let lpL = 0, lpR = 0;
      for (let k = 0; k < len && startIdx + k < left.length; k++) {
        const u = k / len;
        const env = Math.sin(u * Math.PI) ** 1.4;
        const cutoff = 0.04 + 0.34 * Math.sin(u * Math.PI);
        lpL += cutoff * ((rand() * 2 - 1) - lpL);
        lpR += cutoff * ((rand() * 2 - 1) - lpR);
        const lrSweep = 0.65 + 0.35 * (1 - u);
        const rlSweep = 0.65 + 0.35 * u;
        addSample(left, right, startIdx + k, env * lpL * 0.42 * gainL * lrSweep, env * lpR * 0.42 * gainR * rlSweep);
      }
      break;
    }
    case 'pop': {
      const len = Math.floor((dur ?? 0.08) * sr);
      const f0 = cue.freq ?? 280;
      let phase = 0;
      for (let k = 0; k < len && startIdx + k < left.length; k++) {
        const u = k / len;
        phase += (2 * Math.PI * (f0 + f0 * 1.9 * Math.pow(u, 0.65))) / sr;
        const s = Math.sin(phase) * Math.min(1, u * 12) * Math.exp(-u * 6.0) * 0.45;
        addSample(left, right, startIdx + k, s * gainL, s * gainR);
      }
      break;
    }
    case 'splash': {
      const len = Math.floor((dur ?? 0.55) * sr);
      let spPhase = 0, spNoise = 0;
      for (let k = 0; k < len && startIdx + k < left.length; k++) {
        const dt = k / sr, u = k / len;
        spPhase += (2 * Math.PI * (140 + 420 * Math.pow(Math.min(1, dt * 6.5), 0.7))) / sr;
        const plop = Math.sin(spPhase) * Math.exp(-dt * 12) * 0.35;
        spNoise = 0.72 * spNoise + 0.28 * (rand() * 2 - 1);
        const noise = spNoise * Math.sin(Math.min(1, dt * 45) * Math.PI * 0.5) * Math.exp(-u * 5.2) * 0.40;
        addSample(left, right, startIdx + k, (plop + noise) * gainL, (plop + noise * 0.92) * gainR);
      }
      break;
    }
    case 'fizz': {
      const d = dur ?? 4.0;
      const len = Math.floor(d * sr);
      let hpL = 0, hpR = 0, prevL = 0, prevR = 0;
      for (let k = 0; k < len && startIdx + k < left.length; k++) {
        const dt = k / sr;
        const env = smooth(0, 0.14, dt) * Math.exp(-dt * (2.4 / Math.max(0.8, d)));
        const wL = rand() * 2 - 1, wR = rand() * 2 - 1;
        hpL = 0.68 * hpL + 0.32 * (wL - prevL);
        hpR = 0.68 * hpR + 0.32 * (wR - prevR);
        prevL = wL; prevR = wR;
        addSample(left, right, startIdx + k, env * hpL * 0.24 * gainL, env * hpR * 0.24 * gainR);
      }
      break;
    }
    case 'shimmer': {
      const d = dur ?? 2.2;
      const count = 18;
      for (let p = 0; p < count; p++) {
        const off = startIdx + Math.floor(rand() * Math.max(1, d * sr * 0.85));
        const len = Math.floor(0.22 * sr);
        const f = 920 + rand() * 1450;
        for (let k = 0; k < len && off + k < left.length; k++) {
          const u = k / len;
          const s = Math.sin(2 * Math.PI * f * (k / sr)) * Math.exp(-u * 8.5) * Math.min(1, u * 35) * 0.08;
          addSample(left, right, off + k, s * gainL, s * gainR);
        }
      }
      break;
    }
    case 'chime': {
      const notes = Array.isArray(cue.notes) && cue.notes.length ? cue.notes : [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const off = startIdx + Math.floor(idx * 0.08 * sr);
        const len = Math.floor((dur ?? 1.8) * sr);
        const amp = 0.14 - idx * 0.018;
        for (let k = 0; k < len && off + k < left.length; k++) {
          const dt = k / sr;
          const env = Math.min(1, dt * 90) * Math.exp(-dt * 2.4);
          const s = (Math.sin(2 * Math.PI * freq * dt) + 0.28 * Math.sin(2 * Math.PI * freq * 2 * dt)) * env * amp;
          addSample(left, right, off + k, s * gainL * (0.9 + 0.1 * (idx % 2)), s * gainR * (1.0 - 0.1 * (idx % 2)));
        }
      });
      break;
    }
    case 'impact': {
      const d = dur ?? 0.65;
      const len = Math.floor(d * sr);
      let phase = 0, n = 0;
      for (let k = 0; k < len && startIdx + k < left.length; k++) {
        const dt = k / sr;
        const f = 135 * Math.exp(-dt * 7.5) + 42;
        phase += (2 * Math.PI * f) / sr;
        const thump = Math.sin(phase) * Math.exp(-dt * 6.5) * 0.62;
        n = 0.85 * n + 0.15 * (rand() * 2 - 1);
        const grit = n * Math.exp(-dt * 18) * 0.25;
        addSample(left, right, startIdx + k, (thump + grit) * gainL, (thump + grit) * gainR);
      }
      break;
    }
    case 'click': {
      const len = Math.floor(0.028 * sr);
      for (let k = 0; k < len && startIdx + k < left.length; k++) {
        const dt = k / sr;
        const s = (Math.sin(2 * Math.PI * 1900 * dt) * 0.45 + (rand() * 2 - 1) * 0.25) * Math.exp(-dt * 220);
        addSample(left, right, startIdx + k, s * gainL, s * gainR);
      }
      break;
    }
    default:
      throw new Error(`Unsupported SFX type '${cue.type}'.`);
  }
}

function encodeWavStereo(left, right, sampleRate = SFX_SAMPLE_RATE) {
  const dataBytes = left.length * 4;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);
  let offset = 44;
  for (let i = 0; i < left.length; i++) {
    const l = Math.max(-0.98, Math.min(0.98, Math.tanh(left[i])));
    const r = Math.max(-0.98, Math.min(0.98, Math.tanh(right[i])));
    buffer.writeInt16LE(Math.round(l * 32767), offset);
    buffer.writeInt16LE(Math.round(r * 32767), offset + 2);
    offset += 4;
  }
  return buffer;
}

/** Pure in-memory deterministic SFX buffer synthesizer (reused by unit tests and CLI). */
export function renderSfxBuffers(cues = [], { durationSec = 5, seed = 88421 } = {}) {
  const numSamples = Math.max(1, Math.round(durationSec * SFX_SAMPLE_RATE));
  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);
  const rand = seededRandom(seed);
  for (const cue of cues) mixCue(left, right, cue, rand);
  // Gentle master fade-in/out to prevent clicks at boundaries.
  const fade = Math.min(numSamples >> 2, Math.floor(0.08 * SFX_SAMPLE_RATE));
  for (let i = 0; i < fade; i++) {
    const a = i / fade;
    left[i] *= a; right[i] *= a;
    left[numSamples - 1 - i] *= a; right[numSamples - 1 - i] *= a;
  }
  return { left, right, sampleRate: SFX_SAMPLE_RATE, numSamples };
}

/** Synthesize a scene's declarative `sfx: [...]` cues to a 48 kHz stereo WAV track. */
export async function synthesizeSceneSfx(sceneFile, scene, { outPath = null } = {}) {
  if (!Array.isArray(scene.sfx) || scene.sfx.length === 0) return null;
  const stem = safeStem(scene.name || path.basename(sceneFile, '.json'));
  const durationSec = Number(scene.durationSec || 5);
  const { left, right } = renderSfxBuffers(scene.sfx, { durationSec, seed: (scene.seed ?? 42000) + 17 });
  const target = path.resolve(PROJECT_ROOT, outPath || path.join('assets', 'audio', 'generated', stem, 'sfx-cues.wav'));
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, encodeWavStereo(left, right));
  return {
    path: target,
    relativePath: path.relative(PROJECT_ROOT, target).replace(/\\/g, '/'),
    cues: scene.sfx.length,
    durationSec,
    sampleRate: SFX_SAMPLE_RATE,
    volume: 1.0,
    startSec: 0,
    loop: false,
  };
}
