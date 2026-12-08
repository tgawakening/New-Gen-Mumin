import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
test('quiz requests retain deadlines without AbortSignal.timeout and cancel their timer on completion',()=>{
 const exports={};let callback,cleared=false;
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/quizzes/request-timeout.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,AbortController,setTimeout:fn=>{callback=fn;return 1;},clearTimeout:id=>{assert.equal(id,1);cleared=true;}});
 const request=exports.quizRequestTimeout(20);assert.equal(request.signal.aborted,false);callback();assert.equal(request.signal.aborted,true);request.cancel();assert.equal(cleared,true);
});
