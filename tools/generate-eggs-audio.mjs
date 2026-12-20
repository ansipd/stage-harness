/**
 * Synthesizes a 30-second stereo 48 kHz 16-bit WAV SFX track synced to the
 * 4-shot "Why does a pot turn black when boiling eggs?" timeline.
 *
 * Layers:
 * - Gas stove flame low rumble & hiss (0-30s)
 * - Simmering/boiling water bubble pops & gentle convection rumble (0-30s)
 * - Subtle crystalline oxidation sizzle shimmer (14-22s)
 * - Crisp water plop/splash when the lemon slice impacts (23.5s)
 * - Effervescent acid fizz burst (23.5-28.5s)
 * - Clean harmonic reveal chime as silver shines back (26.6s)
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SAMPLE_RATE = 48000;
const DURATION_SEC = 30;
const NUM_SAMPLES = SAMPLE_RATE * DURATION_SEC;
const CHANNELS = 2;

function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function writeWav(filePath, left, right) {
  const byteRate = SAMPLE_RATE * CHANNELS * 2;
  const blockAlign = CHANNELS * 2;
  const dataBytes = left.length * blockAlign;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(CHANNELS, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let i = 0; i < left.length; i++) {
    const l = Math.max(-0.98, Math.min(0.98, left[i]));
    const r = Math.max(-0.98, Math.min(0.98, right[i]));
    buffer.writeInt16LE(Math.round(l * 32767), offset);
    buffer.writeInt16LE(Math.round(r * 32767), offset + 2);
    offset += 4;
  }
  return fs.writeFile(filePath, buffer);
}

function smooth(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

async function main() {
  const rand = seededRandom(88421);
  const left = new Float32Array(NUM_SAMPLES);
  const right = new Float32Array(NUM_SAMPLES);

  // One-pole filter states
  let gasLowL = 0, gasLowR = 0;
  let gasAirL = 0, gasAirR = 0;
  let fizzHpL = 0, fizzHpR = 0;
  let prevWhiteL = 0, prevWhiteR = 0;
  let boilBedL = 0, boilBedR = 0;

  // 1) Continuous beds: gas stove flame + simmering water bed + oxidation shimmer + fizz
  for (let i = 0; i < NUM_SAMPLES; i++) {
    const t = i / SAMPLE_RATE;
    const whiteL = rand() * 2 - 1;
    const whiteR = rand() * 2 - 1;

    // Fade in/out neatly at video boundaries
    const masterEnv = smooth(0, 0.35, t) * (1 - smooth(29.3, 30.0, t));

    // Gas stove low rumble + faint hiss (stronger in Shot 1 & 4)
    gasLowL += 0.015 * (whiteL - gasLowL);
    gasLowR += 0.015 * (whiteR - gasLowR);
    gasAirL += 0.12 * (whiteL - gasAirL);
    gasAirR += 0.12 * (whiteR - gasAirR);
    const gasGain = (0.14 + 0.03 * Math.sin(t * 7.3)) * (1 - 0.35 * smooth(14, 15, t) * (1 - smooth(21.5, 22.5, t)));

    // Simmering water rumble
    boilBedL += 0.045 * (whiteL - boilBedL);
    boilBedR += 0.045 * (whiteR - boilBedR);
    const boilGain = 0.06 + 0.05 * smooth(0, 5, t);

    // High-pass noise for subtle fizz & oxidation crackle
    const hpL = whiteL - prevWhiteL;
    const hpR = whiteR - prevWhiteR;
    prevWhiteL = whiteL;
    prevWhiteR = whiteR;
    fizzHpL = 0.68 * fizzHpL + 0.32 * hpL;
    fizzHpR = 0.68 * fizzHpR + 0.32 * hpR;

    // Shot 3 oxidation shimmer (14.5-21.5s)
    const oxWindow = smooth(14.2, 15.2, t) * (1 - smooth(21.0, 22.2, t));
    const oxPulse = 0.55 + 0.45 * Math.sin(t * 3.1 + Math.sin(t * 1.4));
    const oxGain = oxWindow * oxPulse * 0.028;

    // Shot 4 effervescent citric fizz (23.5-28.5s)
    let fizzGain = 0;
    if (t >= 23.5 && t <= 28.8) {
      const dt = t - 23.5;
      fizzGain = smooth(0, 0.14, dt) * Math.exp(-dt * 0.58) * 0.22;
    }

    // Subtle soft cinematic ambient drone pad (warm F major7 undertone, ultra-quiet)
    const padEnv = smooth(0.5, 2.0, t) * (1 - smooth(28.0, 29.8, t));
    const pad =
      Math.sin(2 * Math.PI * 174.61 * t) * 0.009 +
      Math.sin(2 * Math.PI * 220.0 * t + 0.3) * 0.007 +
      Math.sin(2 * Math.PI * 261.63 * t + 0.8) * 0.005;

    left[i] = masterEnv * (gasLowL * gasGain + gasAirL * 0.015 + boilBedL * boilGain + fizzHpL * (oxGain + fizzGain) + pad * padEnv);
    right[i] = masterEnv * (gasLowR * gasGain + gasAirR * 0.015 + boilBedR * boilGain + fizzHpR * (oxGain + fizzGain) + pad * padEnv);
  }

  // 2) Discrete boiling water bubble pops across the entire 30s
  const bubbleCount = 290;
  for (let b = 0; b < bubbleCount; b++) {
    const startSec = rand() * (DURATION_SEC - 0.15);
    const startIdx = Math.floor(startSec * SAMPLE_RATE);
    const durSec = 0.028 + rand() * 0.065;
    const len = Math.floor(durSec * SAMPLE_RATE);
    const f0 = 260 + rand() * 520;
    const f1 = f0 * (1.75 + rand() * 0.9);
    const pan = (rand() * 2 - 1) * 0.45;
    const amp = (0.045 + rand() * 0.065) * (0.65 + 0.35 * smooth(0, 5, startSec));
    const gainL = amp * Math.cos((pan + 1) * Math.PI * 0.25);
    const gainR = amp * Math.sin((pan + 1) * Math.PI * 0.25);
    let phase = 0;
    for (let k = 0; k < len && startIdx + k < NUM_SAMPLES; k++) {
      const u = k / len;
      const freq = f0 + (f1 - f0) * Math.pow(u, 0.72);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const env = Math.sin(Math.min(1, u * 6) * Math.PI * 0.5) * Math.exp(-u * 5.2);
      const s = Math.sin(phase) * env;
      left[startIdx + k] += s * gainL;
      right[startIdx + k] += s * gainR;
    }
  }

  // 3) Subtle glowing sulfur reaction micro-chimes during Shot 3 (14.4 - 21.2s)
  for (let p = 0; p < 34; p++) {
    const startSec = 14.3 + rand() * 6.8;
    const startIdx = Math.floor(startSec * SAMPLE_RATE);
    const len = Math.floor(0.18 * SAMPLE_RATE);
    const freq = 980 + rand() * 1400;
    const pan = (rand() * 2 - 1) * 0.5;
    const amp = 0.016 + rand() * 0.018;
    for (let k = 0; k < len && startIdx + k < NUM_SAMPLES; k++) {
      const u = k / len;
      const env = Math.exp(-u * 9.5) * Math.min(1, u * 40);
      const s = Math.sin(2 * Math.PI * freq * (k / SAMPLE_RATE)) * env;
      left[startIdx + k] += s * amp * (1 - Math.max(0, pan));
      right[startIdx + k] += s * amp * (1 + Math.min(0, pan));
    }
  }

  // 4) Lemon slice water plop + splash at t = 23.5s
  const splashIdx = Math.floor(23.5 * SAMPLE_RATE);
  const splashLen = Math.floor(0.55 * SAMPLE_RATE);
  let spPhase = 0;
  let spNoise = 0;
  for (let k = 0; k < splashLen && splashIdx + k < NUM_SAMPLES; k++) {
    const dt = k / SAMPLE_RATE;
    const u = k / splashLen;
    // Resonant plop tone sweeping upward
    const f = 140 + 420 * Math.pow(Math.min(1, dt * 6.5), 0.7);
    spPhase += (2 * Math.PI * f) / SAMPLE_RATE;
    const plop = Math.sin(spPhase) * Math.exp(-dt * 12) * 0.32;
    // Soft filtered splash noise
    const w = rand() * 2 - 1;
    spNoise = 0.72 * spNoise + 0.28 * w;
    const splash = spNoise * Math.sin(Math.min(1, dt * 45) * Math.PI * 0.5) * Math.exp(-u * 5.4) * 0.36;
    left[splashIdx + k] += plop + splash;
    right[splashIdx + k] += plop + splash * 0.94;
  }

  // 5) Clean sparkling reveal chime at t = 26.6s (silver gleam payoff)
  const chimeStart = Math.floor(26.6 * SAMPLE_RATE);
  const chimeNotes = [523.25, 659.25, 783.99, 1046.5];
  chimeNotes.forEach((freq, idx) => {
    const offset = chimeStart + Math.floor(idx * 0.08 * SAMPLE_RATE);
    const len = Math.floor(1.8 * SAMPLE_RATE);
    const amp = 0.055 - idx * 0.008;
    for (let k = 0; k < len && offset + k < NUM_SAMPLES; k++) {
      const dt = k / SAMPLE_RATE;
      const env = Math.min(1, dt * 90) * Math.exp(-dt * 2.4);
      const s = (Math.sin(2 * Math.PI * freq * dt) + 0.3 * Math.sin(2 * Math.PI * freq * 2 * dt)) * env;
      left[offset + k] += s * amp * (0.9 + 0.1 * (idx % 2));
      right[offset + k] += s * amp * (1.0 - 0.1 * (idx % 2));
    }
  });

  // 6) Gentle soft-clip limiter & save
  const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'audio');
  await fs.mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, 'boiling-eggs-sfx.wav');
  await writeWav(outPath, left, right);
  console.log(`Generated ${outPath} (${NUM_SAMPLES} samples, ${DURATION_SEC}s @ ${SAMPLE_RATE}Hz stereo)`);
}

await main();
