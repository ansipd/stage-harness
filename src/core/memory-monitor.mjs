import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

/** Maximum sampled working-set of Node, FFmpeg and browser workers reported by CDP. */
export class MemoryMonitor {
  constructor(session, encoderPid) {
    this.session = session;
    this.encoderPid = encoderPid;
    this.peakBytes = 0;
    this.samples = 0;
    this.errors = [];
    this.busy = null;
    this.timer = null;
  }

  async sample() {
    if (this.busy) return this.busy;
    this.busy = (async () => {
      try {
        const info = (await this.session.send('SystemInfo.getProcessInfo')).processInfo;
        const ids = new Set([process.pid, this.encoderPid, ...info.map(x => x.id)]);
        const usage = new Map();
        if (process.platform === 'win32') {
          const { stdout } = await exec('tasklist', ['/fo', 'csv', '/nh'], { windowsHide: true, maxBuffer: 8 * 1024 ** 2 });
          for (const line of stdout.split(/\r?\n/)) {
            const match = line.match(/^"([^"]+)","(\d+)","[^"]*","[^"]*","([\d,.]+) K"/);
            if (match) usage.set(Number(match[2]), Number(match[3].replace(/[^\d.]/g, '')) * 1024);
          }
        } else {
          const numericIds = [...ids].filter(id => Number.isFinite(id));
          const { stdout } = await exec('ps', ['-o', 'pid=,rss=', '-p', numericIds.join(',')]);
          for (const line of stdout.split(/\r?\n/)) {
            const [pid, rss] = line.trim().split(/\s+/).map(Number);
            if (Number.isFinite(pid)) usage.set(pid, rss * 1024);
          }
        }
        const total = [...ids].reduce((sum, pid) => sum + (usage.get(pid) || 0), process.memoryUsage().rss);
        this.peakBytes = Math.max(this.peakBytes, total, process.memoryUsage().rss);
        this.samples++;
      } catch (error) {
        this.errors.push(error.message);
      } finally { this.busy = null; }
    })();
    return this.busy;
  }

  start(intervalMs = 200) {
    this.timer = setInterval(() => { this.sample(); }, intervalMs);
    return this.sample();
  }

  async stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.sample();
    return {
      maxSampledRssBytes: this.peakBytes,
      maxSampledRssMiB: this.peakBytes / 1024 ** 2,
      samples: this.samples,
      errors: [...new Set(this.errors)],
      note: 'Maximum sampled working-set RSS for the harness Node process, FFmpeg and browser workers reported by CDP.',
    };
  }
}
