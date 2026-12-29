import {redirectWithinPortal} from "../src/lib/http/portal-redirect.ts";
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import * as crypto from 'node:crypto';
import ts from 'typescript';
function load(file,deps={}) { const exports={}; vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../src/'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>deps[id],Date,URL,console}); return exports; }
const familyAccess=load('lib/auth/family-learner-access.ts');
test('login destinations accept only local class pages',()=>{const {safeJoinReturn}=load('lib/auth/join-return.ts');assert.equal(safeJoinReturn('/join/abc-123'),'/join/abc-123');for(const url of ['https://evil.test','//evil.test','/join/a?next=evil','/admin',null])assert.equal(safeJoinReturn(url),null);});
function harness({ended=false,existing=null,balance=0,verifiedPolicy=false}={}) {
 const records=existing?[existing]:[],ledger=[],intents=[];
 const db={classSchedule:{findUnique:async()=>({id:'class',title:'Arabic',programId:'program',program:{title:'Arabic'},teacher:{userId:'teacher'},meetingUrl:'https://zoom.us/j/123'})},liveClassSessionOccurrence:{findFirst:async()=>({startedAt:new Date(),endedAt:ended?new Date():null})},enrollment:{findFirst:async()=>({id:'enrollment'})},attendanceRecord:{findFirst:async()=>records[0],create:async({data})=>records.push({id:'record',...data}),update:async({data})=>Object.assign(records[0],data)},housePointLedger:{create:async({data})=>ledger.push(data)},zoomJoinIntent:{create:async({data})=>intents.push(data)}};db.$transaction=async fn=>fn(db);
 const api=load('lib/live-classes/portal-join.ts',{'server-only':{},crypto,'@/lib/db':{db},'@/lib/community/house-points':{ensureStudentHouseMembership:async()=>({houseId:'house'})},'@/lib/live-classes/schedule-lifecycle':{hasScheduleEnded:()=>ended},'@/lib/live-classes/attendance-policy':{ATTENDANCE_POINTS:25,attendanceDayKey:()=> '2026-09-30',usesVerifiedAttendancePolicy:()=>verifiedPolicy},'@/lib/live-classes/attendance-ledger':{lockAttendanceStudent:async()=>{},attendancePointState:async()=>({key:'key',parentBalance:balance,verifiedBalance:ledger.reduce((n,r)=>n+r.points,0)})}});
 return {api,records,ledger,intents};
}
test('repeated joins mark present once and award only 25 points',async()=>{const h=harness();for(let i=0;i<2;i++)assert.equal(await h.api.recordPortalClassJoin('class','child','parent'),'https://zoom.us/j/123');assert.equal(h.records.length,1);assert.equal(h.records[0].status,'PRESENT');assert.equal(h.records[0].studentId,'child');assert.equal(h.records[0].durationMinutes,undefined);assert.equal(h.ledger.length,1);assert.equal(h.ledger[0].points,25);});
test('existing Zoom minutes and previous attendance points are preserved',async()=>{const h=harness({existing:{id:'record',status:'LATE',durationMinutes:37,source:'zoom'},balance:25});await h.api.recordPortalClassJoin('class','child','parent');assert.equal(h.records[0].durationMinutes,37);assert.equal(h.records[0].source,'zoom');assert.equal(h.records[0].status,'PRESENT');assert.equal(h.ledger.length,0);});
test('ended classes cannot create attendance or points',async()=>{const h=harness({ended:true});await assert.rejects(h.api.recordPortalClassJoin('class','child','parent'));assert.equal(h.records.length,0);assert.equal(h.ledger.length,0);});
test('shared links restrict learners to owner, roster and enrollment',async()=>{let query;const {sharedJoinStudents}=load('lib/live-classes/shared-join.ts',{'server-only':{},'@/lib/db':{db:{studentProfile:{findMany:async q=>{query=q;return[];}}}},'@/lib/live-classes/service':{createReadOnlyRosterResolver:()=>async()=>['child']},'@/lib/auth/family-learner-access':familyAccess});await sharedJoinStudents('class','program',{id:'parent',role:'PARENT'});assert.equal(query.where.OR[0].parents.some.parent.userId,'parent');assert.equal(query.where.id.in[0],'child');assert.equal(query.where.enrollments.some.programId,'program');query=null;await sharedJoinStudents('class','program',{id:'teacher',role:'TEACHER'});assert.equal(query,null);});

const redirectLocation = result => result.headers?.get("Location") ?? result.url;
function routeHarness({user={id:'parent',role:'PARENT'},eligible=true,fail=false,ended=false,meetingUrl="https://zoom.us/j/123"}={}) {
 const events=[],tasks=[];
 const api=load('app/api/live-classes/[scheduleId]/join/route.ts',{'@/lib/http/portal-redirect':{redirectWithinPortal},'@/lib/live-classes/schedule-lifecycle':{hasScheduleEnded:s=>!!s.endsOn},'next/server':{after:task=>tasks.push(task),NextResponse:{redirect:(url,status)=>({url:String(url),status}),json:(body,options)=>({...options,body})}},'@/lib/auth/session':{getCurrentSession:async()=>user?{user}:null},'@/lib/db':{db:{classSchedule:{findUnique:async()=>({programId:'program',meetingUrl,endsOn:ended?new Date():null})}}},'@/lib/live-classes/attendance':{},'@/lib/live-classes/service':{},'@/lib/live-classes/shared-join':{sharedJoinStudents:async()=>eligible?[{id:'child'}]:[]},'@/lib/live-classes/portal-join':{recordPortalClassJoin:async()=>{events.push('save');if(fail)throw Error('Save unavailable');return 'https://zoom.us/j/123';}}});
 const request={url:'https://localhost:8080/api/live-classes/class/join',nextUrl:new URL('https://localhost:8080/api/live-classes/class/join'),headers:new Headers({origin:'https://genmumin.com',host:'genmumin.com'}),formData:async()=>new Map([['student','child']])};
 return {events,tasks,drain:()=>Promise.all(tasks.map(task=>task())),request,get:()=>api.GET(request,{params:Promise.resolve({scheduleId:"class"})}),run:()=>api.POST(request,{params:Promise.resolve({scheduleId:'class'})})};
}
test('authorised join redirects immediately and records attendance after the response',async()=>{const h=routeHarness();const result=await h.run();assert.equal(result.status,303);assert.equal(redirectLocation(result),'https://zoom.us/j/123');assert.equal(h.events.length,0);assert.equal(h.tasks.length,1);await h.drain();assert.equal(h.events.length,1);});
test('unauthenticated join preserves class destination without recording',async()=>{const h=routeHarness({user:null});const result=await h.run();assert.match(redirectLocation(result),/auth\/login/);assert.equal(new URL(redirectLocation(result),"https://genmumin.com").searchParams.get('next'),'/join/class');assert.equal(h.events.length,0);});
test('wrong learner and cross-site form cannot record attendance',async()=>{const h=routeHarness({eligible:false});assert.equal((await h.run()).status,403);assert.equal(h.events.length,0);const cross=routeHarness();cross.request.headers.set('origin','https://evil.test');assert.equal((await cross.run()).status,403);assert.equal(cross.events.length,0);});
test('tracking failure cannot block an authorised live lesson or fake successful attendance',async()=>{const h=routeHarness({fail:true});const result=await h.run();assert.equal(redirectLocation(result),'https://zoom.us/j/123');await h.drain();assert.equal(h.events.length,1);});

test('stopped classes, missing URLs and unsafe destinations cannot redirect or earn points',async()=>{
 for(const config of [{ended:true},{meetingUrl:null},{meetingUrl:'javascript:alert(1)'}]){
  const h=routeHarness(config);const result=await h.run();assert.equal(new URL(redirectLocation(result),"https://genmumin.com").pathname,'/join/class');assert.equal(h.tasks.length,0);assert.equal(h.events.length,0);
 }
});
test('malformed origins are rejected instead of crashing the join route',async()=>{
 const h=routeHarness();h.request.headers.set('origin','invalid');assert.equal((await h.run()).status,403);assert.equal(h.tasks.length,0);
});

test('class GET uses a relative Location even when the upstream URL is localhost:8080',async()=>{
 const h=routeHarness();const result=await h.get();
 assert.equal(result.status,303);assert.equal(result.headers.get('Location'),'/join/class');
 assert.equal(result.headers.get('Cache-Control'),'private, no-store');
 assert.equal(h.events.length,0);assert.equal(h.tasks.length,0);
});

test("new-term portal joins record intent only, without points or verified attendance",async()=>{const h=harness({verifiedPolicy:true});assert.equal(await h.api.recordPortalClassJoin("class","child","parent"),"https://zoom.us/j/123");assert.equal(h.intents.length,1);assert.equal(h.records.length,0);assert.equal(h.ledger.length,0);});
