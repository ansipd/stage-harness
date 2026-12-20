import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { launchBrowser, browserPage, chromePath } from '../core/platform.mjs';
import { serveHarness } from '../core/server.mjs';
import { resolveQuality } from '../core/quality.mjs';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));

export function scenePath(argument) {
  if (!argument) throw new Error('A scene.json path is required.');
  return path.resolve(process.cwd(), argument);
}

export function safeStem(name) {
  return (name || 'scene').replace(/[^A-Za-z0-9_.-]+/g, '-').slice(0, 80);
}

export class StageSession {
  static async open({ software = false, width = 720, height = 1280 } = {}) {
    const browser = await launchBrowser({ software });
    const host = await serveHarness(ROOT);
    let page;
    try {
      page = await browserPage(browser, { width, height });
      await page.goto(host.url + '/browser/index.html', { waitUntil: 'networkidle' });
      await Promise.race([
        page.waitForFunction(() => typeof window.startStage === 'function'),
        page.waitForEvent('pageerror').then(error => { throw new Error(error.stack || error.message); }),
      ]);
      const cdp = await browser.newBrowserCDPSession();
      const start = performance.now();
      return new StageSession({ browser, host, page, cdp, software, started: start });
    } catch (error) {
      await browser.close();
      await host.close();
      throw new Error(`${error.message}\nBrowser diagnostics: ${JSON.stringify(page?.errors || [])}`);
    }
  }

  constructor({ browser, host, page, cdp, software, started }) {
    Object.assign(this, { browser, host, page, cdp, software, started });
  }

  async loadScene(file, options = {}) {
    return this.loadSceneFromValue(JSON.parse(await fs.readFile(file, 'utf8')), options);
  }

  async loadSceneFromValue(spec, options = {}) {
    this.spec = spec;
    const requestedAspect = spec.aspect || '9:16';
    const quality = resolveQuality({ quality: options.quality || spec.quality || 'balanced', fast: options.fast, software: this.software });
    const width = requestedAspect === '16:9' ? quality.height : quality.width;
    const height = requestedAspect === '16:9' ? quality.width : quality.height;
    await this.page.setViewportSize({ width, height });
    this.data = await this.page.evaluate(async ({ spec, options }) => await window.startStage(spec, options), {
      spec, options: { ...options, software: this.software },
    });
    if (this.page.errors.length) {
      const errors = this.page.errors;
      if (errors.length) throw new Error(JSON.stringify(errors));
    }
    return this.data;
  }

  async seek(seconds) {
    await this.page.evaluate(async seconds => await window.stage.seek(seconds), seconds);
    return this.snapshot('png');
  }

  async snapshot(type = 'png') {
    return Buffer.from(await this.page.evaluate(async type => await window.stage.capture(type, .92), type), 'base64');
  }

  async step() { return this.page.evaluate(async () => await window.stage.step()); }

  async health() {
    return this.page.evaluate(() => ({
      device: window.stage.device, memory: window.stage.memory(),
      errors: window.stage.runner.contextErrors,
    }));
  }

  async dispose() {
    if (this.page && !this.page.isClosed()) {
      try { await this.page.evaluate(async () => await window.stage.dispose()); } catch { /* Already closed or lost context. */ }
    }
    await this.browser?.close();
    await this.host?.close();
  }
}
