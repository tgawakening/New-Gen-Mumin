import assert from 'node:assert/strict';import test from 'node:test';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import {createRequire} from 'node:module';
import {redirectWithinPortal} from '../src/lib/http/portal-redirect.ts';
const require=createRequire(import.meta.url);const {NextResponse}=require('next/server');
test('local redirect locations resolve against the visitor origin, never the upstream host',()=>{
 for(const path of ['/join/class','/auth/login?next=%2Fjoin%2Fclass','/join/class?error=retry','/recordings/video/watch']){
  const response=redirectWithinPortal(path);assert.equal(response.status,303);
  assert.equal(new URL(response.headers.get('Location'),'https://genmumin.com/schedule').origin,'https://genmumin.com');
  assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 }
 for(const invalid of ['https://localhost:8080','//evil.example','/\t/evil.example','/\\evil.example','/join/test\r\nX-Fake: value'])assert.throws(()=>redirectWithinPortal(invalid),/local path/);
});
function recordingRoute(user,access){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/app/api/recordings/[recordingId]/watch/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,encodeURIComponent,require:id=>({'@/lib/http/portal-redirect':{redirectWithinPortal},'next/server':{NextResponse},'@/lib/auth/session':{getCurrentSession:async()=>user?{user}:null},'@/lib/live-classes/recordings':{userCanAccessRecording:async()=>access}})[id]});return exports;}
test('recording login and authorised watch redirects stay public with a localhost upstream',async()=>{
 const request=new Request('https://localhost:8080/api/recordings/video/watch');const params=Promise.resolve({recordingId:'video'});
 const login=await recordingRoute(null,false).GET(request,{params});assert.equal(login.status,307);assert.equal(login.headers.get('Location'),'/auth/login');
 const watch=await recordingRoute({id:'parent',role:'PARENT'},true).GET(request,{params});assert.equal(watch.status,307);assert.equal(watch.headers.get('Location'),'/recordings/video/watch');
 const denied=await recordingRoute({id:'other',role:'PARENT'},false).GET(request,{params});assert.equal(denied.status,404);assert.equal(denied.headers.get('Location'),null);
});
