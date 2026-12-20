import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright-core';

export function chromePath() {
  const candidates = [
    process.env.STAGE_CHROME,
    path.join(process.env.PROGRAMFILES || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:/Program Files (x86)', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(process.env.PROGRAMFILES || 'C:/Program Files', 'Microsoft/Edge/Application/msedge.exe'),
    process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : null,
    process.platform === 'linux' ? '/usr/bin/chromium' : null,
    process.platform === 'linux' ? '/usr/bin/google-chrome' : null,
  ].filter(Boolean);
  const found = candidates.find(candidate => fs.existsSync(candidate));
  if (!found) throw new Error(`Chromium not found. Set STAGE_CHROME or run 'npx playwright install chromium'.`);
  return found;
}

export async function launchBrowser({ software = false, browserPath } = {}) {
  const executablePath = browserPath || chromePath();
  const angle = software ? 'swiftshader' : 'd3d11';
  const browser = await chromium.launch({
    executablePath, headless: true,
    args: [
      `--use-angle=${angle}`, '--ignore-gpu-blocklist',
      '--enable-gpu-rasterization', '--enable-gpu-compositing',
      '--enable-unsafe-webgpu', '--enable-unsafe-swiftshader',
      '--disable-dev-shm-usage', '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    ],
  });
  return browser;
}

/** Return the same process snapshot for every capture method so RAM comparisons are fair. */
export function processSnapshot() {
  const mem = process.memoryUsage();
  return { rssBytes: mem.rss, heapUsedBytes: mem.heapUsed, pid: process.pid, cores: os.cpus().length };
}

export async function browserPage(browser, { width = 720, height = 1280, deviceScaleFactor = 1 } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor });
  const errors = [];
  page.on('pageerror', error => errors.push({ type: 'pageerror', message: error.stack || error.message }));
  page.on('console', message => {
    if (message.type() === 'error' || /Shader Error|WEBGL.*error/i.test(message.text())) {
      errors.push({ type: 'console', message: message.text() });
    }
  });
  page.on('requestfailed', request => errors.push({ type: 'requestfailed', message: `${request.url()}: ${request.failure()?.errorText}` }));
  page.on('response', response => { if(response.status() >= 400)errors.push({ type: 'http', message: `${response.status()} ${response.url()}` }); });
  page.errors = errors;
  return page;
}

export function isSoftwareRenderer(info) {
  return /swiftshader|llvmpipe|software|basic render|lavapipe/i.test(`${info.unmaskedRenderer} ${info.unmaskedVendor}`);
}

export function findFfmpeg(name = 'ffmpeg') {
  const nameWithExtension = process.platform === 'win32' ? `${name}.exe` : name;
  const candidates = [
    process.env[name === 'ffprobe' ? 'STAGE_FFPROBE' : 'STAGE_FFMPEG'],
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'RiverPilot/ffmpeg/ffmpeg-master-latest-win64-gpl/bin', nameWithExtension),
    nameWithExtension,
  ].filter(Boolean);
  const found = candidates.filter(candidate => candidate.includes(path.sep)).find(candidate => fs.existsSync(candidate));
  if (found) return found;
  return nameWithExtension;
}
