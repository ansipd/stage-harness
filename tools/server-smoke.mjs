import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { serveHarness } from '../src/core/server.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const host=await serveHarness(root);
try{
  for(const path of ['/tools/probe.html','/vendor/three/build/three.module.js','/vendor/three/package.json']){
    const response=await fetch(host.url+path);
    assert.equal(response.status,200,`${path} must be served`);
    assert.ok((await response.arrayBuffer()).byteLength>1000,`${path} must be nonempty`);
  }
  const escape=await fetch(host.url+'/..%2fpackage.json');
  assert.ok(escape.status===403||escape.status===404,'The local server must not escape its root');
  console.log('Static asset serving + root confinement: PASS');
}finally{await host.close();}
