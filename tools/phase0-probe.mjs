import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { serveHarness } from '../src/core/server.mjs';
import { launchBrowser, browserPage, isSoftwareRenderer, findFfmpeg, chromePath } from '../src/core/platform.mjs';
import { QUALITY_PROFILES } from '../src/core/quality.mjs';

const ROOT=fileURLToPath(new URL('..',import.meta.url));
const ARTIFACTS=path.join(ROOT,'artifacts','phase0');
const execute=promisify(execFile);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const mb=x=>Number((x/1024**2).toFixed(2));
const Mbps=x=>Number(x.toFixed(4));

async function gpuReport(){
  const report=[];
  for(const software of [false,true]){
    let browser,host,page;
    try{
      const started=performance.now();
      browser=await launchBrowser({software});
      page=await browserPage(browser,{width:720,height:1280});
      await page.addInitScript(()=>{
        window.__rafCalls=0;
        window.requestAnimationFrame=()=>{window.__rafCalls++;return 0;};
        window.cancelAnimationFrame=()=>{};
      });
      host=await serveHarness(ROOT);
      await page.goto(host.url+'/tools/probe.html',{waitUntil:'networkidle'});
      await page.waitForFunction(()=>!!window.bench);
      await host.close();
      const data=await page.evaluate(async()=>({webgl:window.bench.glInfo,webgpu:await window.benchReady,memory:window.bench.memory(),step:window.bench.step(1/24),blockedRafCalls:window.__rafCalls}));
      await page.screenshot({path:path.join(ARTIFACTS,software?'probe-software.png':'probe-hardware.png')});
      report.push({requested:software?'software':'hardware',launchMs:Mbps(performance.now()-started),...data,softwareActual:isSoftwareRenderer(data.webgl),consoleErrors:page.errors});
    }catch(error){
      report.push({requested:software?'software':'hardware',error:error.message,consoleErrors:page?.errors||[]});
    }finally{
      if(browser)await browser.close();
      if(host)await host.close();
    }
  }
  return report;
}

async function main(){
  await fs.mkdir(ARTIFACTS,{recursive:true});
  const machine={
    capturedAt:new Date().toISOString(),
    os:`${os.type()} ${os.release()}`,
    cpu:os.cpus()[0]?.model,logicalCores:os.cpus().length,
    totalRamBytes:os.totalmem(),availableRamBytes:os.freemem(),
    node:process.version,chrome:chromePath(),
    qualityProfiles:QUALITY_PROFILES,
    backends:await gpuReport(),
  };
  await fs.writeFile(path.join(ARTIFACTS,'machine-probe.json'),JSON.stringify(machine,null,2));
  console.log(JSON.stringify(machine,null,2));
}
await main();
