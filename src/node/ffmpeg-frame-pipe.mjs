import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { findFfmpeg } from '../core/platform.mjs';

/** Raw canvas JPEG -> libx264/yuv420p, with actual stdin backpressure. */
export class FfmpegFramePipe {
  constructor({ output, width, height, frameCount, fps = 24, audio = [], budgetQuality = false }) {
    this.output = path.resolve(output);
    this.temporary = path.join(path.dirname(this.output), path.basename(this.output, '.mp4') + '.part.mp4');
    this.width = width; this.height = height; this.frameCount = frameCount;
    this.written = 0;
    const duration = frameCount / fps;
    const args = ['-hide_banner', '-loglevel', 'warning', '-y',
      '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', String(fps), '-i', 'pipe:0'];
    for (const item of audio) {
      if (item.loop) args.push('-stream_loop', '-1');
      args.push('-i', item.path);
    }
    args.push('-map', '0:v:0');
    if (audio.length) {
      const mixer = audio.map((item, i) => `[${i + 1}:a]adelay=${Math.round((item.startSec || 0) * 1000)}:all=1,volume=${item.volume ?? 1}[a${i}]`);
      mixer.push(`${audio.map((_, i) => `[a${i}]`).join('')}amix=inputs=${audio.length}:duration=longest:normalize=0,alimiter=limit=.94,aresample=48000[aout]`);
      args.push('-filter_complex', mixer.join(';'), '-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
    } else args.push('-an');
    args.push('-c:v', 'libx264', '-preset', budgetQuality ? 'veryfast' : 'slow',
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
      '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(fps), '-threads', budgetQuality ? '4' : '8',
      '-frames:v', String(frameCount), '-t', String(duration), '-movflags', '+faststart', this.temporary);
    this.args = args;
    this.process = spawn(findFfmpeg(), args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    this.errors = '';
    this.process.stderr.on('data', chunk => {
      this.errors = (this.errors + chunk.toString()).slice(-20000);
    });
    this.finished = new Promise((resolve, reject) => {
      this.process.once('error', reject);
      this.process.once('close', code => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg exit ${code}: ${this.errors}`));
      });
    });
  }

  async write(buffer) {
    if (this.written >= this.frameCount) throw new Error('Cannot write more frames than scene duration permits.');
    if (!Buffer.isBuffer(buffer)) throw new TypeError('FFDFramePipe.write expects a Buffer of image bytes.');
    this.written++;
    if (!this.process.stdin.write(buffer)) {
      await new Promise((resolve, reject) => {
        const drain = () => { cleanup(); resolve(); };
        const error = reason => { cleanup(); reject(reason); };
        const cleanup = () => {
          this.process.stdin.off('drain', drain);
          this.process.stdin.off('error', error);
        };
        this.process.stdin.once('drain', drain);
        this.process.stdin.once('error', error);
      });
    }
  }

  async close() {
    if (this.written !== this.frameCount) throw new Error(`Frame count mismatch: wrote ${this.written}, expected ${this.frameCount}.`);
    this.process.stdin.end();
    await this.finished;
    await fs.rename(this.temporary, this.output);
    return { path: this.output, bytes: (await fs.stat(this.output)).size, frames: this.written, ffmpegDiagnostics: this.errors.trim() };
  }

  async abort() {
    this.process.stdin.destroy();
    this.process.kill('SIGKILL');
    try { await this.finished; } catch { /* Deliberate cancellation preserves the original exception. */ }
  }
}
