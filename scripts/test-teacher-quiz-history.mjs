import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
async function render(params={},total=17){
 const reads=[],counts=[];const quiz={id:'quiz-a',title:'Arabic assessment',type:'MCQ',isPublished:true,questions:[],attempts:[],program:{title:'Arabic'}};
 const section=({children})=>React.createElement('section',null,children);
 const deps={
  'next/link':{default:({children,...props})=>React.createElement('a',props,children)},
  'next/navigation':{redirect:url=>{throw Error(url)}},'next/cache':{revalidatePath:()=>{}},
  '@/components/quizzes/TeacherQuizResultsOverview':{TeacherQuizResultsOverview:()=>null},
  '@/lib/auth/session':{getCurrentSession:async()=>({user:{id:'teacher',role:'TEACHER'}}),getDashboardHome:()=>'/wrong-role'},
  '@/lib/db':{db:{quiz:{findMany:async()=>[quiz]},quizAttempt:{count:async query=>{counts.push(query);return total},findMany:async query=>{reads.push(query);return []}}}},
  '@/components/quizzes/LiveQuizBanner':{StartLiveQuizButton:()=>null},
  '@/lib/teacher/dashboard':{getTeacherDashboardData:async()=>({rosters:[{programId:'arabic'}],quizzes:[],quizReviewQueue:[],metrics:{quizzesToReview:0}})},
  '@/lib/teacher/nav':{getTeacherNavItems:()=>[]},
  '@/components/dashboard/ActionToast':{ActionToast:()=>null},
  '@/components/dashboard/teacher/TeacherDashboardFrame':{TeacherDashboardFrame:section,TeacherSection:section,TeacherMetricGrid:()=>null,formatDate:()=>''},
 };
 const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/app/teacher/quizzes/page.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,Date,URLSearchParams,console,require:id=>id in deps?deps[id]:require(id)});
 const html=renderToStaticMarkup(await exports.default({searchParams:Promise.resolve(params)}));return{html:html.replace(/<!--.*?-->/g,''),reads,counts};
}
test('ordinary quiz submissions remain accessible after the latest eight via scoped pagination',async()=>{
 const f=await render({quiz:'quiz-a',attemptPage:'2'});
 assert.equal(f.reads[0].take,8);assert.equal(f.reads[0].skip,8);assert.equal(f.reads[0].where.quizId,'quiz-a');assert.equal(f.reads[0].where.quiz.programId.in[0],'arabic');assert.equal(f.counts[0].where,f.reads[0].where);
 assert.match(f.html,/Student submissions/);assert.match(f.html,/Arabic assessment · 17 submitted attempts/);assert.match(f.html,/Page 2 of 3/);assert.match(f.html,/Previous submissions/);assert.match(f.html,/Next submissions/);assert.match(f.html,/quiz=quiz-a&amp;attemptPage=3#quiz-submissions/);
});
test('unknown quizzes cannot broaden teacher scope and invalid pages are bounded',async()=>{
 const f=await render({quiz:'another-teachers-quiz',attemptPage:'999999'});assert.equal(f.reads[0].where.quizId,undefined);assert.equal(f.reads[0].where.quiz.programId.in[0],'arabic');assert.equal(f.reads[0].skip,16);assert.doesNotMatch(f.html,/another-teachers-quiz/);
 for(const attemptPage of ['-20','invalid'])assert.equal((await render({attemptPage})).reads[0].skip,0);
 const empty=await render({},0);assert.equal(empty.reads[0].skip,0);assert.doesNotMatch(empty.html,/Next submissions/);
});
