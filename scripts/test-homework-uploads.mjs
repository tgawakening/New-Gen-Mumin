import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
function load(file,deps={}) {
 const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Buffer,process,File,FormData,Response,URL,Date,console,require:id=>id==='server-only'?{}:id in deps?deps[id]:require(id)});return exports;
}
const policy=load('src/lib/homework/upload-policy.ts');
const receipt=load('src/lib/homework/upload-receipt.ts',{'./upload-policy':policy});
process.env.AUTH_SESSION_SECRET='fixture-only-signing-secret-not-production';
const scope={userId:'actor',kind:'student',programId:'arabic',studentId:'learner',assignmentId:'task'};
const file={id:'drive-file',name:'Recitation.mp3',url:'https://example.com/file',mimeType:'audio/mpeg',size:5};
const formFor=token=>{const form=new FormData();form.append('uploadReceipt',token);return form;};
test('signed uploads cannot cross users, children, programmes or tasks; tampering and expiry are rejected',()=>{
 const token=receipt.signHomeworkUpload(scope,file,1000);
 assert.equal(receipt.readHomeworkUploads(formFor(token),scope,2000)[0].id,file.id);
 for(const key of ['userId','studentId','programId','assignmentId'])assert.throws(()=>receipt.readHomeworkUploads(formFor(token),{...scope,[key]:'other'},2000));
 assert.throws(()=>receipt.readHomeworkUploads(formFor(token+'x'),scope,2000));
 assert.throws(()=>receipt.readHomeworkUploads(formFor(token),scope,13*3600000));
 assert.equal(receipt.readHomeworkUploads(formFor(token),scope,2000)[0].id,file.id,'valid receipt is reusable after a save failure');
});
test('teacher receipts are scoped to the draft and task; empty uploads need no signing secret',()=>{
 const teacher={userId:'teacher',kind:'teacher',programId:'arabic',draftId:'draft',taskId:'task'};
 const form=formFor(receipt.signHomeworkUpload(teacher,file));
 assert.throws(()=>receipt.readHomeworkUploads(form,{...teacher,draftId:'another'}));
 assert.throws(()=>receipt.readHomeworkUploads(form,{...teacher,taskId:'other'}));
 const saved=process.env.AUTH_SESSION_SECRET;delete process.env.AUTH_SESSION_SECRET;
 assert.equal(receipt.readHomeworkUploads(new FormData(),scope).length,0);process.env.AUTH_SESSION_SECRET=saved;
});
test('audio is supported and per-file, batch and count limits fail before storage calls',()=>{
 assert.match(policy.HOMEWORK_FILE_ACCEPT,/audio/);
 policy.validateHomeworkFiles([{name:'audio.mp3',size:20*1024*1024}]);
 for(const files of [[{name:'large',size:21*1024*1024}],Array.from({length:11},()=>({name:'small',size:1})),Array.from({length:3},()=>({name:'medium',size:15*1024*1024}))])assert.throws(()=>policy.validateHomeworkFiles(files));
});
function endpoint({role='STUDENT',authorized=true,failed=false,loggedIn=true}={}){
 const calls=[];
 const dashboard={child:{id:'learner',name:'Learner',accessLocked:!authorized,assignments:[{id:'task'}]}};
 const api=load('src/app/api/homework/uploads/route.ts',{
 'next/server':{NextResponse:{json:(body,init)=>Response.json(body,init)}},
 '@/lib/auth/session':{getCurrentSession:async()=>loggedIn?{user:{id:'actor',role}}:null},
 '@/lib/db':{db:{assignment:{findUnique:async()=>({id:'task',programId:'arabic',program:{title:'Arabic'}})},enrollment:{findFirst:async()=>authorized?{id:'enrolment'}:null},teacherProfile:{findUnique:async()=>({user:{role:'TEACHER'},programAssignments:authorized?[{programId:'arabic'}]:[]})},program:{findUnique:async()=>({id:'arabic'})}}},
 '@/lib/dashboard/family':{getStudentDashboardData:async()=>dashboard,getParentDashboardData:async()=>({children:[dashboard.child]})},
 '@/lib/homework/manage':{teacherHomeworkForManagement:async()=>({task:{programId:'arabic'}})},
 '@/lib/teacher/programme-scope':{canSeeTeacherProgramme:()=>authorized},
 '@/lib/google-drive/materials':Object.fromEntries(['uploadStudentSubmissionFile','uploadTeacherMaterial'].map(name=>[name,async input=>{calls.push(input);if(failed)throw Error('provider unavailable');return {id:'file',name:input.file.name,webViewLink:'https://example.com/file'};}])),
 '@/lib/homework/upload-receipt':receipt,'@/lib/homework/upload-policy':policy,
 });
 return {calls,post:async({origin='https://portal.example.com',size=5,childId='learner'}={})=>{const body=new FormData();body.set('file',new File([new Uint8Array(size)],'Recitation.mp3',{type:'audio/mpeg'}));body.set('assignmentId','task');body.set('childId',childId);body.set('programId','arabic');body.set('uploadDraftId','draft');return api.POST(new Request('https://portal.example.com/api/homework/uploads',{method:'POST',headers:{Origin:origin,Host:'portal.example.com'},body}));}};
}
test('upload endpoint enforces session, same-origin and learner ownership before contacting Drive',async()=>{
 for(const options of [{loggedIn:false},{authorized:false},{role:'ADMIN'}]){const f=endpoint(options);assert.ok((await f.post()).status>=400);assert.equal(f.calls.length,0);}
 const f=endpoint({role:'PARENT'});assert.equal((await f.post({childId:'other-child'})).status,403);assert.equal((await f.post({origin:'https://attacker.example.com'})).status,403);assert.equal(f.calls.length,0);
});
test('teacher, parent and student uploads return scoped signed receipts only after Drive confirms storage',async()=>{
 for(const role of ['TEACHER','PARENT','STUDENT']){const f=endpoint({role}),response=await f.post();assert.equal(response.status,200);const body=await response.json();const target=role==='TEACHER'?{userId:'actor',kind:'teacher',programId:'arabic',draftId:'draft'}:scope;assert.equal(receipt.readHomeworkUploads(formFor(body.receipt),target)[0].name,'Recitation.mp3');assert.equal(f.calls.length,1);}
 const failed=endpoint({failed:true});assert.equal((await failed.post()).status,503);
});
test('an oversized multipart body with no content-length is bounded before storage',async()=>{const f=endpoint();assert.equal((await f.post({size:22*1024*1024})).status,413);assert.equal(f.calls.length,0);});
