import assert from 'node:assert/strict';import test from 'node:test';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';
function load(file,deps={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,console:{error:()=>{}},require:id=>id==='server-only'?{}:deps[id]});return exports;}
const optional=load('src/lib/dashboard/optional-section.ts');const {loadStudentHomeExtras}=load('src/lib/dashboard/student-home-extras.ts',{'./optional-section':optional});
test('one failed optional feature cannot remove the other home panels',async()=>{
 for(const key of ['reminders','notifications','quizzes','quest','community','recognition']){
  const loaders=Object.fromEntries(['reminders','notifications','quizzes','quest','community','recognition'].map(key=>[key,async()=>key]));loaders[key]=async()=>{throw Error('Temporarily unavailable')};
  const result=await loadStudentHomeExtras(loaders);assert.equal(result.unavailable,true);for(const other of ['notifications','quizzes','quest','community','recognition'])assert.equal(result[other],other===key?null:other);
 }
});
test('all optional panels may fail without rejecting or fabricating zero points',async()=>{
 const loaders=Object.fromEntries(['reminders','notifications','quizzes','quest','community','recognition'].map(key=>[key,async()=>{throw Error('Database timeout')} ]));
 const result=await loadStudentHomeExtras(loaders);assert.equal(result.quest,null);assert.equal(result.recognition,null);assert.equal(result.unavailable,true);
});
