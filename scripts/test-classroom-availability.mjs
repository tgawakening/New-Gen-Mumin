import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';import React from 'react';import * as jsx from 'react/jsx-runtime';import {renderToStaticMarkup} from 'react-dom/server';
function fixture(browser={}){const exports={};const listeners=new Map(),documentListeners=new Map();let timer,cleared=0,now=10000;const window={setInterval:fn=>{timer=fn;return 1},clearInterval:()=>{cleared++},addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};const document={hidden:false,addEventListener:(name,fn)=>documentListeners.set(name,fn),removeEventListener:name=>documentListeners.delete(name)};const navigator={onLine:true};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/dashboard/family/LiveClassCountdown.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,window,document,navigator,Date:class extends Date{static now(){return now}},Math,require:id=>({'react':React,'react/jsx-runtime':jsx,'next/navigation':{useRouter:()=>({refresh(){}})},'./FamilyNavigation':{useFamilyNavigationPending:()=>false}})[id],...browser});return{...exports,listeners,documentListeners,document,navigator,tick:()=>timer(),advance:()=>{now+=6000},cleared:()=>cleared};}
const props={startsAt:'2026-12-09T15:00:00Z',meetingUrl:'/api/live-classes/lesson/join',accessLocked:false,isLive:false};
test('classroom is available without a Zoom webhook, hydration or correct client clock',()=>{
 const f=fixture();const html=renderToStaticMarkup(React.createElement(f.LiveClassCountdown,props));
 assert.match(html,/href="\/api\/live-classes\/lesson\/join"/);assert.match(html,/Open classroom/);assert.match(html,/waiting room/);assert.doesNotMatch(html,/target="_blank"/);assert.doesNotMatch(html,/as soon as the teacher starts/);
 const live=renderToStaticMarkup(React.createElement(f.LiveClassCountdown,{...props,isLive:true}));assert.match(live,/Join now/);assert.match(live,/Class has started on Zoom/);
});
test('locked access and absent meeting links remain unavailable with accurate explanations',()=>{
 const f=fixture();const locked=renderToStaticMarkup(React.createElement(f.LiveClassCountdown,{...props,accessLocked:true}));assert.doesNotMatch(locked,/href=/);assert.match(locked,/access is currently locked/);
 const pending=renderToStaticMarkup(React.createElement(f.LiveClassCountdown,{...props,meetingUrl:null}));assert.doesNotMatch(pending,/href=/);assert.match(pending,/not added a classroom link/);
});
test('returning from Zoom or reconnecting refreshes once per page, including pending-link cards',()=>{
 const f=fixture();let a=0,b=0;const first=f.subscribeToPageRefresh(()=>a++),second=f.subscribeToPageRefresh(()=>b++);
 f.listeners.get('online')();assert.equal(a,1);assert.equal(b,0);
 f.listeners.get('focus')();assert.equal(a,1);
 f.advance();f.document.hidden=true;f.tick();assert.equal(a,1);
 f.document.hidden=false;f.navigator.onLine=false;f.tick();assert.equal(a,1);
 f.navigator.onLine=true;f.documentListeners.get('visibilitychange')();assert.equal(a,2);
 first();f.advance();f.listeners.get('pageshow')();assert.equal(b,1);
 second();assert.equal(f.cleared(),1);assert.equal(f.listeners.size,0);assert.equal(f.documentListeners.size,0);
});
