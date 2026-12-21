import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeStem } from './session.mjs';

const PROJECT_ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const MUSIC_SAMPLE_RATE = 48000;

/** Curated emotional chord progressions (frequencies in Hz) matching video moods. */
export const MUSIC_MOODS = Object.freeze({
  wonder: {
    bpm: 92,
    chords: [
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 392.0],  // G6
      [164.81, 196.0, 246.94, 329.63], // Em7
      [146.83, 174.61, 220.0, 261.63], // Dm7
    ],
    pulse: 0.14,
    shimmer: 0.18,
  },
  documentary: {
    bpm: 84,
    chords: [
      [130.81, 196.0, 246.94, 293.66], // Cmaj9
      [110.0, 164.81, 196.0, 246.94],  // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [146.83, 220.0, 261.63, 329.63], // Dm9
    ],
    pulse: 0.10,
    shimmer: 0.12,
  },
  tension: {
    bpm: 104,
    chords: [
      [110.0, 130.81, 164.81, 220.0],  // Am
      [116.54, 146.83, 174.61, 220.0], // Bbmaj7
      [110.0, 130.81, 164.81, 196.0],  // Am7
      [123.47, 155.56, 185.0, 246.94], // B
    ],
    pulse: 0.28,
    shimmer: 0.08,
  },
  emotional: {
    bpm: 72,
    chords: [
      [146.83, 174.61, 220.0, 261.63], // Dm7
      [116.54, 174.61, 220.0, 293.66], // Bbmaj7
      [174.61, 220.0, 261.63, 349.23], // F
      [130.81, 196.0, 246.94, 293.66], // Cmaj9
    ],
    pulse: 0.06,
    shimmer: 0.20,
  },
  upbeat: {
    bpm: 118,
    chords: [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [196.0, 246.94, 293.66, 392.0],  // G
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
    ],
    pulse: 0.24,
    shimmer: 0.22,
  },
});

function smooth(edge0, edge1, x) {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Synthesize a lush stereo 48 kHz background music bed matching scene mood & duration. */
export function renderMusicBuffers({ mood = 'documentary', durationSec = 10, volume = 0.22, bpm = null, gainAtTime = null } = {}) {
  const preset = MUSIC_MOODS[mood] || MUSIC_MOODS.documentary;
  const tempo = bpm || preset.bpm;
  const beatSec = 60 / tempo;
  const barSec = beatSec * 4;
  const numSamples = Math.max(1, Math.round(durationSec * MUSIC_SAMPLE_RATE));
  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);

  for (let i = 0; i < numSamples; i++) {
    const t = i / MUSIC_SAMPLE_RATE;
    const masterEnv = smooth(0, 0.9, t) * (1 - smooth(durationSec - 1.4, durationSec, t));
    const barIdx = Math.floor(t / barSec) % preset.chords.length;
    const barLocal = t % barSec;
    const chord = preset.chords[barIdx];
    const barEnv = smooth(0, 0.45, barLocal) * (1 - smooth(barSec - 0.55, barSec, barLocal));
    const sectionGain = gainAtTime ? gainAtTime(t) : 1;

    // Warm detuned pad voices spread across stereo image
    let padL = 0, padR = 0;
    for (let v = 0; v < chord.length; v++) {
      const f = chord[v];
      const wL = Math.sin(2 * Math.PI * (f * 0.9985) * t + v * 0.7);
      const wR = Math.sin(2 * Math.PI * (f * 1.0015) * t + v * 0.7 + 0.35);
      const soft = Math.sin(2 * Math.PI * (f * 2) * t) * 0.14;
      const pan = (v / Math.max(1, chord.length - 1)) * 0.6 - 0.3;
      padL += (wL + soft) * (1 - Math.max(0, pan)) * 0.16;
      padR += (wR + soft) * (1 + Math.min(0, pan)) * 0.16;
    }

    // Subtle heartbeat / sub bass pulse on beats
    const beatLocal = t % beatSec;
    const subF = chord[0] * 0.5;
    const pulseEnv = Math.exp(-beatLocal * 5.2);
    const pulse = Math.sin(2 * Math.PI * subF * t) * pulseEnv * preset.pulse;

    // Gentle arpeggiated bell shimmer on eighth notes
    const arpStep = Math.floor(t / (beatSec * 0.5));
    const arpLocal = t % (beatSec * 0.5);
    const arpFreq = chord[arpStep % chord.length] * 2;
    const arpEnv = Math.min(1, arpLocal * 45) * Math.exp(-arpLocal * 6.5);
    const arp = Math.sin(2 * Math.PI * arpFreq * t) * arpEnv * preset.shimmer * 0.12;
    const arpPan = arpStep % 2 === 0 ? 0.25 : -0.25;

    left[i] = masterEnv * sectionGain * volume * (padL * barEnv + pulse + arp * (1 - Math.max(0, arpPan)));
    right[i] = masterEnv * sectionGain * volume * (padR * barEnv + pulse + arp * (1 + Math.min(0, arpPan)));
  }
  return { left, right, sampleRate: MUSIC_SAMPLE_RATE, numSamples, mood };
}

function encodeWavStereo(left, right) {
  const dataBytes = left.length * 4;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(MUSIC_SAMPLE_RATE, 24);
  buffer.writeUInt32LE(MUSIC_SAMPLE_RATE * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);
  let off = 44;
  for (let i = 0; i < left.length; i++) {
    buffer.writeInt16LE(Math.round(Math.max(-0.98, Math.min(0.98, Math.tanh(left[i]))) * 32767), off);
    buffer.writeInt16LE(Math.round(Math.max(-0.98, Math.min(0.98, Math.tanh(right[i]))) * 32767), off + 2);
    off += 4;
  }
  return buffer;
}

export async function synthesizeMusicBed(name, options = {}) {
  const stem = safeStem(name || 'score');
  const target = path.resolve(PROJECT_ROOT, options.outPath || path.join('assets', 'audio', 'generated', stem, 'music-score.wav'));
  const { left, right, mood } = renderMusicBuffers(options);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, encodeWavStereo(left, right));
  return {
    path: target,
    relativePath: path.relative(PROJECT_ROOT, target).replace(/\\/g, '/'),
    mood,
    durationSec: options.durationSec ?? 10,
    sampleRate: MUSIC_SAMPLE_RATE,
  };
}
