import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFile } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { serveHarness } from '../src/core/server.mjs';
import { launchBrowser, browserPage, findFfmpeg, isSoftwareRenderer } from '../src/core/platform.mjs';

const ROOT=fileURLToPath(new URL('..',import.meta.url));
const TEST_ROOT=path.join(ROOT,'artifacts','phase0');
const exec=promisify(execFile);
const round=x=>Number(x.toFixed(2));
const mb=x=>round(x/1024**2);

function memoryMonitor(session,childPid){
  let busy=false,peak=0,samples=0,latest=null,error;
  async function sample(){
    if(busy)return;busy=true;
    try{
      const processInfo=(await session.send('SystemInfo.getProcessInfo')).processInfo;
      const ids=new Set([process.pid,childPid,...processInfo.map(item=>item.id)]);
      const {stdout}=await exec('tasklist',['/fo','csv','/nh'],{windowsHide:true,maxBuffer:8*1024**2});
      const rows=new Map();
      for(const line of stdout.split(/\r?\n/)){
        const match=line.match(/^"([^"]+)","(\d+)","[^"]*","[^"]*","([\d,.]+) K"/);
        if(match)rows.set(Number(match[2]),Number(match[3].replace(/[^\d.]/g,''))*1024);
      }
      const rss=[...ids].reduce((sum,pid)=>sum+(rows.get(pid)||0),process.memoryUsage().rss);
      const seen={rssBytes:rss,at:Date.now(),processes:[...ids].map(pid=>({pid,rssBytes:rows.get(pid)||0})).filter(p=>p.rssBytes)};
      if(rss>peak)peak=rss;
      latest=seen;samples++;
    }catch(e){error=e.message;}finally{busy=false;}
  }
  return {sample,stop:async()=>{await sample();return {peakRssBytes:peak,last: latest,samples,error};}};
}

async function encode({frames,quality='jpeg',raw=false}){
  const out=path.join(TEST_ROOT,`${raw?'raw':'cdp'}-${quality}.mp4`);
  const stderr=[];
  const child=spawn(findFfmpeg(),['-hide_banner','-loglevel','warning','-f','image2pipe','-framerate','24','-i','pipe:0','-frames:v',String(frames),'-an','-c:v','libx264','-preset','ultrafast','-crf','20','-pix_fmt','yuv420p','-threads','4','-movflags','+faststart','-y',out],{stdio:['pipe','ignore','pipe']});
  let errorBuffer='';child.stderr.on('data',d=>{errorBuffer+=d;errorBuffer=errorBuffer.slice(-8000);});
  const finished=new Promise((resolve,reject)=>{
    child.once('error',reject);child.once('close',code=>code===0?resolve():reject(new Error(`${errorBuffer}\nFFmpeg exit ${code}`)));
  });
  return {out,child,finished,
    async write(buffer){
      if(!child.stdin.write(buffer))await new Promise((resolve,reject)=>{
        const drain=()=>{cleanup();resolve();};
        const error=error=>{cleanup();reject(error);};
        const cleanup=()=>{child.stdin.off('drain',drain);child.stdin.off('error',error);};
        child.stdin.once('drain',drain);child.stdin.once('error',error);
      });
    },
    async close(){child.stdin.end();await finished;return out;},
  };
}

async function capture(browser,method,software,hostUrl){
  const width=720,height=1280;
  const page=await browserPage(browser,{width,height});
  await page.addInitScript(()=>{
    window.__rafCalls=0;window.requestAnimationFrame=()=>{window.__rafCalls++;return 0;};window.cancelAnimationFrame=()=>{};
  });
  await page.goto(hostUrl+'/tools/probe.html',{waitUntil:'networkidle'});
  await page.waitForFunction(()=>!!window.bench);
  const methodKind=method==='cdp-png'?'png':method==='cdp-jpeg'?'jpeg':method==='raw-png'?'PNG':'JPEG';
  const outputName=method==='raw-png'||method==='raw-jpeg'?'raw':'cdp';
  const encoder=await encode({frames:48,quality:methodKind.toLowerCase(),raw:outputName==='raw'});
  const session=await browser.newBrowserCDPSession();
  const monitor=memoryMonitor(session,encoder.child.pid);
  const timer=setInterval(monitor.sample,200);
  const frameTimings=[];
  const started=performance.now();
  let firstFrame;
  try{
    const out=path.join(TEST_ROOT,`${method}.${methodKind.toLowerCase()==='jpeg'?'jpg':'png'}`);
    for(let frame=0;frame<48;frame++){
      const frameStart=performance.now();
      await page.evaluate(()=>window.bench.step(1/24));
      let buffer;
      if(outputName==='cdp'){
        buffer=await page.screenshot({type:methodKind.toLowerCase(),...(methodKind==='jpeg'?{quality:92}:{}),fullPage:false,animations:'disabled'});
      }else{
        const b64=await page.evaluate(async type=>window.bench.read(type.toLowerCase(),.92),methodKind);
        buffer=Buffer.from(b64,'base64');
      }
      if(frame===0){
        await fs.writeFile(out,buffer);
        // Read back using decoded FFmpeg, not just a nonempty buffer.
        const result=await exec(findFfmpeg(),['-v','error','-i',out,'-vf','scale=16:16,format=rgb24','-frames:v','1','-f','rawvideo','pipe:1'],{encoding:'buffer',maxBuffer:1024**2});
        if(result.stdout.length!==16*16*3)throw new Error(`Unexpected decoded frame ${method}`);
      }
      await encoder.write(buffer);
      frameTimings.push(performance.now()-frameStart);
    }
    const m=await monitor.sample();
    const video=await encoder.close();
    clearInterval(timer);
    const memory=await monitor.stop();
    const duration=performance.now()-started;
    const sorted=[...frameTimings].sort((a,b)=>a-b);
    return {method,frames:48,durationMs:round(duration),fps:round(48000/duration),meanMs:round(frameTimings.reduce((a,b)=>a+b,0)/frameTimings.length),p95Ms:round(sorted[Math.floor(sorted.length*.95)]),estimatedPeakHarnessRssBytes:memory.peakRssBytes,peakHarnessMiB:mb(memory.peakRssBytes),memorySamples:memory.samples,ramError:memory.error,video,bytes:(await fs.stat(video)).size};
  }catch(error){
    clearInterval(timer);
    encoder.child.stdin.destroy();
    encoder.child.kill('SIGKILL');
    try{await encoder.finished;}catch{/* Preserve the original capture failure, not its cancellation. */}
    throw error;
  }finally{await page.close();}
}

async function main(){
  await fs.mkdir(TEST_ROOT,{recursive:true});
  const machine=JSON.parse(await fs.readFile(path.join(TEST_ROOT,'machine-probe.json'),'utf8'));
  const device=machine.backends.find(x=>x.requested==='hardware'&&!x.error);
  const software=!device||device.softwareActual||process.argv.includes('--software');
  const browser=await launchBrowser({software});
  let host;
  const results=[];
  try{
    host=await serveHarness(ROOT);
    for(const method of ['cdp-png','cdp-jpeg','raw-png','raw-jpeg']){
      try{
        console.log(`START ${method}`);
        const result=await capture(browser,method,software,host.url);
        console.log('BENCH',method,result,'\n',results.push(result));
      }catch(error){results.push({method,error:error.stack||error.message});console.error('BENCH FAILED',method,error.message);}
    }
  }finally{
    await browser.close();
    if(host)await host.close();
  }
  const complete=results.filter(x=>!x.error).sort((a,b)=>a.durationMs-b.durationMs);
  const selection={
    runtime:'Node.js native ES modules; JavaScript, no application bundler or transpilation',
    browser:'Playwright Core driving installed Chrome/Chromium; ANGLE selects D3D11 or SwiftShader',
    chosenBackend:software?'SwiftShader (CPU)':'ANGLE D3D11 (hardware WebGL2)',
    fastestCapture:complete[0]?.method,
    captureReason:complete[0]?'Lowest measured total time for 48 deterministic native 720x1280 frames':'No successful candidate',
    renderer:'Three WebGLRenderer (WebGL2), shared ACES Filmic pipeline; WebGPU probed but not forced for library compatibility',
    imageBackpressure:'FFmpeg libx264/yuv420p via stdin; PNG for preview masters, selected capture format for production',
  };
  const report={machine,requestedSoftware:software,results,selection};
  await fs.writeFile(path.join(TEST_ROOT,'capture-benchmark.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(selection,null,2));
  if(!complete.length)process.exitCode=1;
}
await main();
