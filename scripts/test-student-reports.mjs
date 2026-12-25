import * as requireForReview from "node:crypto";
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

function load(path, dependencies = {}) {
  const exports = {};
  const names = [];
  const source = stripTypeScriptTypes(readFileSync(path, 'utf8'), { mode: 'transform' })
    .replace(/^import "server-only";$/gm, "")
    .replace(/^import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?$/gm, (_, bindings, name) => 'const {' + bindings + '} = require(' + JSON.stringify(name) + ');')
    .replace(/^export\s+(async function|function|const|class)\s+(\w+)/gm, (_, kind, name) => { names.push(name); return kind + ' ' + name; })
    + '\n' + names.map(name => 'exports.' + name + ' = ' + name + ';').join('\n');
  vm.runInNewContext(source, { exports, URLSearchParams, require: name => {
    if (!(name in dependencies)) throw Error('Unexpected dependency ' + name);
    return dependencies[name];
  } });
  return exports;
}

const model = load('src/lib/student-reports/model.ts');
const metrics = load('src/lib/student-reports/font-metrics.ts');
const unicodeMetrics = load('src/lib/student-reports/unicode-metrics.ts');
const reportText = load('src/lib/student-reports/report-text.ts', {'./font-metrics':metrics,'./unicode-metrics':unicodeMetrics});
const { demoStudentReport: demo } = load('src/lib/student-reports/demo.ts');
const { A4, layoutStudentReport, measureText } = load('src/lib/student-reports/layout.ts', { './model': model, './report-text': reportText });
const body = pages => pages.flatMap(page => page.commands.filter(x => x.type === 'text').map(x => x.text)).join('\n');

function checkGeometry(pages) {
  pages.forEach((page, index) => {
    assert.ok(page.commands.some(c => c.type === 'text' && c.text === `${index + 1} / ${pages.length}`));
    for (const c of page.commands) {
      assert.ok(c.x >= -0.01 && c.y >= 0, JSON.stringify(c));
      if (c.type === 'rect' || c.type === 'logo' || c.type === 'icon' || c.type === 'avatar') {
        assert.ok(c.x + c.width <= A4.width + 0.01 && c.y + c.height <= A4.height, JSON.stringify(c));
        assert.ok(c.y + c.height <= 785 || c.y === 0, JSON.stringify(c));
      } else if (c.type === 'text') {
        assert.ok(c.x + measureText(c.text, c.size, c.font) <= A4.width - 34.9, JSON.stringify(c));
        assert.ok(c.y < 786 || (c.y >= 814 && c.y <= 815), JSON.stringify(c));
      }
    }
  });
}

test('demo has exactly three A4 pages and full reference sections', () => {
  const pages = layoutStudentReport(demo);
  assert.equal(pages.length, 3);
  assert.equal(pages.map(p => p.section).join(','), 'academic,community,roadmap');
  assert.equal(A4.width, 595.276); assert.equal(A4.height, 841.89);
  const text = body(pages);
  for (const s of ['Sample Learner','Academic assessment','Character & Adab','Homework Assessment','Teacher remarks & next steps','Contribution breakdown','SUNNAH TRACKER','FARDH TRACKER','Mumina of the Week','Mum of the Week','Community Building planner','A note to our learner','DEMO • FICTIONAL LEARNER']) assert.ok(text.includes(s), s);
  checkGeometry(pages);
});

test('long teacher remarks, additional teachers and long departmental overviews paginate without losing text', () => {
  const data = structuredClone(demo);
  data.evaluations[0].remarks = 'Long response. '.repeat(260) + 'REMARK_END';
  data.evaluations.push({ ...data.evaluations[0], teacherName: 'Another Teacher', remarks: 'ADDITIONAL_REMARK' });
  data.roadmaps[0].nextTermOverview = 'Extended planner text. '.repeat(300) + 'PLANNER_END';
  const pages = layoutStudentReport(data);
  assert.ok(pages.length > 3);
  const text = body(pages);
  for (const s of ['REMARK_END','ADDITIONAL_REMARK','Another Teacher','PLANNER_END']) assert.ok(text.includes(s), s);
  checkGeometry(pages);
});

test('missing records are not interpreted as zero or missed worship', () => {
  const data = structuredClone(demo);
  data.assessments = []; data.evaluations = []; data.roadmaps = [];
  delete data.community; delete data.homework; delete data.communityPlanner;
  const pages = layoutStudentReport(data);
  const text = body(pages);
  assert.ok(text.includes('Not recorded'));
  assert.ok(text.includes('Missing entries do not mean a missed prayer') || text.includes('Missing entries do not mean'));
  assert.ok(!text.includes('0%'));
  checkGeometry(pages);
});

test('only submitted public evaluation fields and supported homework percentages pass through', () => {
  const source = { status: 'SUBMITTED', department: 'arabic', departmentLabel: 'Arabic', answers: { character: 'Good', remarks: 'Public remark', facultyFeedback: 'SECRET', homeworkPercentage: '89', homeworkBasis: 'TEACHER_RUBRIC' } };
  const result = model.submittedTeacherEvaluation(source);
  assert.equal(result.homeworkPercentage, 89);
  assert.ok(!JSON.stringify(result).includes('SECRET'));
  assert.equal(model.submittedTeacherEvaluation({ ...source, status: 'DRAFT' }), undefined);
  assert.equal(model.submittedTeacherEvaluation({ ...source, status: 'WITHDRAWN' }), undefined);
  assert.equal(model.submittedTeacherEvaluation({ ...source, answers: { ...source.answers, homeworkBasis: 'UNKNOWN' } }).homeworkPercentage, undefined);
  assert.equal(model.submittedTeacherEvaluation({ ...source, answers: { ...source.answers, homeworkPercentage: '105' } }).homeworkPercentage, undefined);
});
test('recorded ratios require valid evidence and a positive denominator for a percentage', () => {
  assert.equal(model.recordedRatio(0, 0).percentage, undefined);
  assert.equal(model.recordedRatio(2, 1), undefined);
  assert.equal(model.recordedRatio(undefined, 3), undefined);
  assert.equal(model.recordedRatio(8, 10).percentage, 80);
});

const readiness = load('src/lib/student-reports/readiness.ts');
test('one unified Arabic programme, designated teacher scope, missing and conflicting reviews', () => {
  assert.equal(readiness.reportDepartment('arabic'), 'arabic');
  assert.equal(readiness.reportDepartment('tajweed'), 'arabic');
  assert.equal(readiness.reportDepartment('', "The Prophet's Seerah"), 'seerah');
  const row = { key: '1', programme: 'Arabic & Tajweed', teacherName: 'Abdul Badee', eligible: true, status: 'SUBMITTED' };
  assert.equal(readiness.departmentCoverage('arabic',[row]).complete, true);
  assert.equal(readiness.departmentCoverage('arabic',[{...row,status:'DRAFT'}]).complete, false);
  assert.equal(readiness.departmentCoverage('arabic',[row,{...row,key:'2',teacherName:'Afira Tahir',status:'PENDING'}]).conflict, true);
  assert.equal(readiness.departmentCoverage('arabic',[{...row,eligible:false}]).submitted.length,0);
  assert.equal(readiness.departmentCoverage('seerah',[{...row,programme:'Seerah',teacherName:'Other teacher'}]).submitted.length,0);
});
test('additional Seerah reviewer counts only for an explicit historical grant', () => {
  const row = { key: '1', programme: "The Prophet's Seerah", teacherName: 'Sabah Abdissamee', eligible: true, status: 'SUBMITTED' };
  assert.equal(readiness.historicalReviewTeacher('seerah', row.teacherName), true);
  assert.equal(readiness.historicalReviewTeacher('arabic', row.teacherName), false);
  assert.equal(readiness.departmentCoverage('seerah', [row]).complete, false);
  assert.equal(readiness.departmentCoverage('seerah', [{...row, historicalDepartment:'seerah'}]).complete, true);
  assert.equal(readiness.departmentCoverage('seerah', [{...row, historicalDepartment:'seerah', eligible:false}]).complete, false);
});

test('administrator may reassign an unanswered historical questionnaire but never one with saved work', async () => {
  const grant = {campaignId:'campaign', studentId:'former', department:'seerah', teacherId:'original', programId:'seerah'};
  let saved = false, writes = 0;
  const db = {
    $queryRaw:async()=>[],
    $transaction:async fn=>fn(db),
    termEvaluationCampaign:{findUnique:async()=>({status:'OPEN'})},
    termEvaluationHistoricalAssignment:{findUnique:async()=>grant,upsert:async({update})=>{writes++;Object.assign(grant,update)}},
    termEvaluation:{findFirst:async()=>saved?{id:'saved'}:null},
  };
  const workspace = {campaign:{status:'OPEN'}, former:[{id:'former',assignments:[grant],lockedDepartments:[],choices:[{department:'seerah',teacherId:'replacement',programId:'seerah'}]}]};
  const actions = load('src/app/admin/term-reporting/report-actions.ts', {
    'next/navigation':{redirect:url=>{throw new Error(url)}}, '@/lib/auth/session':{getCurrentSession:async()=>({user:{id:'admin',role:'ADMIN',status:'ACTIVE'}})},
    '@/lib/db':{db}, '@/lib/student-reports/live-data':{loadReportWorkspace:async()=>workspace}, '@/lib/student-reports/readiness':readiness,
  });
  const form = new FormData(); form.set('campaign','campaign'); form.set('student','former'); form.set('seerah','replacement'); form.set('previous:seerah','original');
  saved=true; await assert.rejects(actions.assignFormerLearner(form), /authorship\+is\+protected/); assert.equal(writes,0);
  saved=false; form.set('previous:seerah','different'); await assert.rejects(actions.assignFormerLearner(form),/assignment\+changed/); assert.equal(writes,0);
  form.set('previous:seerah','original'); await assert.rejects(actions.assignFormerLearner(form), /Historical\+questionnaires\+assigned/); assert.equal(writes,1); assert.equal(grant.teacherId,'replacement');
});
test('graded evidence excludes ambiguous and invalid attempts', () => {
  const score = { studentId: 'fictional', earned: 18, maximum: 20 };
  assert.equal(readiness.uniqueScore([score]).earned,18);
  assert.equal(readiness.uniqueScore([score,score]),undefined);
  assert.equal(readiness.uniqueScore([{...score,earned:21}]),undefined);
  assert.equal(readiness.uniqueScore([{...score,maximum:0}]),undefined);
});
test('private single-department draft fits pages, includes long comments and watermark', () => {
  const data = structuredClone(demo);
  data.mode = 'student'; data.draft = true;
  data.draftWarnings = ['Class confirmation pending.'];
  data.enrolledDepartments = ['seerah'];
  data.assessments = data.assessments.filter(a=>a.department==='seerah');
  data.evaluations = data.evaluations.filter(a=>a.department==='seerah');
  data.evaluations[0].remarks = 'Detailed feedback. '.repeat(120) + 'END_OF_FEEDBACK';
  data.roadmaps = data.roadmaps.filter(a=>a.department==='seerah');
  delete data.homework;
  data.homeworkSubmittedCount = 4;
  const pages=layoutStudentReport(data), content=body(pages);
  assert.ok(content.includes('PROGRAMMES'));
  assert.ok(!content.includes('ARABIC CLASS'));
  assert.ok(content.includes('END_OF_FEEDBACK'));
  assert.ok(!content.includes('Class confirmation pending.'));
  assert.ok(!content.includes('Preparation checks'));
  assert.ok(content.includes('4 distinct submitted assignments'));
  assert.ok(pages.every(page=>page.commands.some(c=>c.type==='text' && c.text.includes('ADMIN DRAFT'))));
  checkGeometry(pages);
});

test('live draft adapter uses eligible scopes, only submitted responses, actual marked quiz records, and private activity', async () => {
  const date = new Date('2026-08-01T12:00:00Z');
  const campaign = { id:'campaign', term:{id:'term',title:'Term',startDate:new Date('2026-05-17T19:00:00Z'),endDate:new Date('2026-12-20T18:59:00Z')} };
  const programmes = [{id:'seerah',slug:'seerah',title:'Seerah'},{id:'arabic',slug:'arabic',title:'Arabic'}];
  const roster = { seerah:[{id:'fictional',displayName:'Example Learner',user:{status:'ACTIVE'}},{id:'other',displayName:'Test Student',user:{status:'ACTIVE'}}], arabic:[] };
  const row = { key:'r1',studentId:'fictional',teacherName:'Mehran Raziq',teacherUserId:'teacher',programme:'Seerah',eligible:true,status:'SUBMITTED',classes:[],evaluation:{id:'sub',answers:{character:'Observed',remarks:'Original public text',facultyFeedback:'CONFIDENTIAL'}} };
  const db = {
    termReportPreparation:{findMany:async()=>[]},termReportSettings:{findUnique:async()=>({quizKeys:["attempt:q"]})},
    termEvaluationHistoricalAssignment:{findMany:async()=>[]},termReportDocument:{findMany:async()=>[]},teacherProfile:{findMany:async()=>[]},
    termEvaluationCampaign:{ findUnique:async()=>campaign },
    program:{findMany:async()=>programmes},
    studentProfile:{findMany:async()=>[],findUnique:async()=>({registrationStudents:[{gender:'Girl'}],houseMembership:{qabilaGroup:'Example Qabila',role:'MEMBER'}})},
    quiz:{findMany:async()=>[{id:'q',title:'Real assessment',programId:'seerah',questions:[{id:'x',points:10}],attempts:[{studentId:'fictional',teacherUserId:'teacher',submittedAt:date,autoScore:8,manualScore:null,answers:[{questionId:'x',earnedPoints:8}]}]}]},
    quizLiveSession:{findMany:async()=>[]},
    housePointLedger:{findMany:async()=>[{sourceType:'SUNNAH_DAILY',points:5},{sourceType:'FARDH_PRAYER',points:3},{sourceType:'PARENT_RECOGNITION_MUM_OF_WEEK',sourceId:'award',points:75}]},
    fardhPrayerDay:{findMany:async()=>[{fajr:true,dhuhr:true,asr:false,maghrib:false,isha:true}]},
    missionAttempt:{findMany:async()=>[{submissionDay:'2026-08-01'}]},
    recognitionAward:{findMany:async()=>[]},parentRecognitionAward:{findMany:async(args)=>{assert.equal(args.where.OR[0].parent.students.some.studentId,"fictional");return [{id:"award",title:"Mum of the Week",awardedAt:date,evidence:"Verified family contribution",description:"Generic award"}];}},
    assignmentSubmission:{findMany:async()=>[{assignmentId:'a'},{assignmentId:'a'}]},
    attendanceRecord:{findMany:async()=>[{scheduleId:'class',attendanceDay:'2026-08-01',lessonDate:date},{scheduleId:'class',attendanceDay:'2026-08-01',lessonDate:date}]}, communityMessage:{findMany:async()=>[{createdAt:date},{createdAt:date}]},
  };
  const live = load('src/lib/student-reports/live-data.ts', {
    '@/lib/db':{db}, '@/lib/live-classes/service':{createReadOnlyRosterResolver:()=>({read:{eligible:async id=>roster[id]}})},
    '@/lib/students/roster-name':{learnerRosterName:student=>student.displayName},
    '@/lib/term-evaluations/service':{adminEvaluationData:async()=>({rows:[row]})},
    './readiness':readiness,'./model':model,'./report-text':reportText, './packs':load('src/lib/student-reports/packs.ts', {}),
  });
  const workspace = await live.loadReportWorkspace('campaign');
  assert.equal(workspace.learners.length,1);
  assert.equal(workspace.learners[0].coverage.length,1);
  assert.equal(workspace.learners[0].coverage[0].department,'seerah');
  assert.equal(workspace.excluded[0],'Test Student');
  const candidates = await live.loadQuizCandidates(workspace);
  assert.equal(candidates[0].scores[0].earned,8);
  assert.equal(candidates[0].classEligible,1);
  assert.equal(candidates[0].classParticipants,1);
  const report = await live.buildStudentDraft(workspace,'fictional',[]);
  assert.equal(report.student.avatar,'girl');
  assert.equal(report.assessments[0].obtainedMarks,8);
  assert.equal(report.assessments[0].maximumMarks,10);
  assert.equal(report.homeworkSubmittedCount,1);
  assert.equal(report.community.netPoints,83);
  assert.equal(report.community.linkedFamilyRecognition[0].reason,"Verified family contribution");
  assert.match(report.community.linkedFamilyRecognition[0].childPointsNote,/75 family recognition points/);
  assert.equal(report.community.fardh.markedComplete,3);
  assert.equal(report.community.participation.classEvents,1);
  assert.equal(report.community.participation.communityChatDays,1);
  assert.ok(!JSON.stringify(report).includes('CONFIDENTIAL'));
  assert.equal(await live.buildStudentDraft(workspace,'other',[]),null);
});


test('report packs match programme and confirmed Arabic class, not unrelated departments', () => {
  const { requiredReportPacks } = load('src/lib/student-reports/packs.ts');
  assert.deepEqual(Array.from(requiredReportPacks({enrolledDepartments:['arabic','seerah'],arabicLevelSelectionAllowed:true,arabicLevel:'advanced'})),['arabic-advanced','seerah-report','seerah-planner']);
  assert.deepEqual(Array.from(requiredReportPacks({enrolledDepartments:['arabic'],arabicPack:'shared'})),['arabic-shared-report','arabic-shared-planner']);
  assert.deepEqual(Array.from(requiredReportPacks({enrolledDepartments:['life-skills']})),['life-skills']);
  assert.equal(requiredReportPacks({enrolledDepartments:['arabic'],arabicLevelSelectionAllowed:true}).length,0);
});

test('departmental appendix preserves every source page in A4 draft PDF', async () => {
  const pdfLib = await import('pdf-lib');
  const { PDFDocument } = pdfLib;
  const { appendReportPacks } = await import('../src/lib/student-reports/append-packs.ts');
  const base = await PDFDocument.create(); base.addPage([595.28,841.89]);
  const source = await PDFDocument.create();
  source.addPage([595.28,841.89]).drawText('Full source page 1');
  source.addPage([500,600]).drawText('Full source page 2');
  source.addPage([841.89,595.28]).drawText('Landscape planner');
  const result = await PDFDocument.load(await appendReportPacks(await base.save(),[{contents:await source.save(),label:'example'}]));
  assert.equal(result.getPageCount(),4);
  assert.ok(result.getPages().slice(0,3).every(page=>Math.abs(page.getWidth()-595.28)<.01 && Math.abs(page.getHeight()-841.89)<.01));
  assert.ok(result.getPages()[3].getWidth()>result.getPages()[3].getHeight());
});

test('live student reports preserve missing evidence without internal preparation copy or fake scores',()=>{
  const data=structuredClone(demo);data.mode='student';data.draft=true;data.enrolledDepartments=['seerah','life-skills'];
  data.assessments=[{department:'seerah',label:'Seerah',evidence:'INTERNAL ISSUE'},{department:'life-skills',label:'Leadership'}];
  data.evaluations=data.evaluations.filter(e=>e.department==='seerah');
  data.roadmaps=data.roadmaps.filter(e=>e.department!=='arabic').map(e=>({department:e.department,label:e.label}));
  data.draftWarnings=['PRIVATE ADMIN CHECK'];data.reportPackNote='PRIVATE PACK WARNING';
  delete data.community;delete data.homework;delete data.communityPlanner;
  const pages=layoutStudentReport(data,3),text=body(pages);
  assert.ok(text.includes('No verified academic assessment recorded'));
  for(const value of ['No homework submission activity recorded','No community or tracker activity recorded','No activity recorded:','No record:'])assert.ok(!text.includes(value),value);
  for(const value of ['INTERNAL ISSUE','PRIVATE ADMIN CHECK','PRIVATE PACK WARNING','ARABIC CLASS','0%'])assert.ok(!text.includes(value),value);
  assert.ok(text.includes('1 / '+(pages.length+3)));
});
test('PDF font covers observed teacher remarks and original Arabic titles',()=>{
  for(const phrase of ['Well done! ❤️ 😂','كيف الحال؟','اللغة العربية','العربیہ بین یدی أولادنا','ﷺ']) {
    assert.equal(reportText.unsupportedReportText(phrase),false,phrase);
    assert.equal(reportText.fontFor(phrase,'regular'),'unicode');
  }
  assert.equal(reportText.printableText('❤️ 😂'),'❤ \uE000');
});
test('three-department student preview handles long and short teacher remarks and remains within print margins',()=>{
  const data=structuredClone(demo);data.mode='student';data.draft=true;data.enrolledDepartments=['arabic','seerah','life-skills'];
  data.evaluations.forEach((item,i)=>item.remarks=i===1?'A detailed reflection on progress. '.repeat(180)+'LONG_END':'Short teacher review '+i);
  data.includedPackLabels=['Class report','Planner'];data.draftWarnings=['INTERNAL'];
  const pages=layoutStudentReport(data),text=body(pages);assert.ok(text.includes('LONG_END'));assert.ok(text.includes('Short teacher review 0'));assert.ok(text.includes('Short teacher review 2'));assert.ok(!text.includes('INTERNAL'));checkGeometry(pages);
  const firstRemarks=pages.find(p=>p.commands.some(c=>c.type==='text'&&c.text==='Teacher remarks & next steps'));
  assert.ok(firstRemarks.commands.some(c=>c.type==='text'&&c.text.includes('Short teacher review')),'heading stays with its first cards');
});

const packModule=load('src/lib/student-reports/packs.ts');
const reviewedFiles=[
  {packKey:'arabic-basic',fileName:'basic.pdf',pageCount:5,sha256:'8fc51f55572a8e1a1376489e8601308a5417667d8070cf8ee947048cd561549e'},
  {packKey:'arabic-advanced',fileName:'advanced.pdf',pageCount:4,sha256:'c99f505f50e3f8f43b773886e6af71064a3e4ef9b626629fe27b4c4d87189ac2'},
  {packKey:'arabic-shared-report',fileName:'shared-report.pdf',pageCount:4,sha256:'a4273024fff21c93cfc9112a59d00a7a133fa8fa381facca266e882ce818c6a3'},
  {packKey:'arabic-shared-planner',fileName:'shared-planner.pdf',pageCount:1,sha256:'8df9ab8ebe34a87065b5baf87cd7e02b7ab72b5fde513df3327c493a08c59043'},
  {packKey:'seerah-report',fileName:'seerah-report.pdf',pageCount:3,sha256:'3ae3761e2e2be1e3c46bad59d8f2037655e5e6d2baadd833034e5808918640f9'},
  {packKey:'seerah-planner',fileName:'seerah-planner.pdf',pageCount:3,sha256:'79a0e0f7bba2d839a51bc095922e6679fbc76292abb9ec2e0d45e64601f4a4d3'},
  {packKey:'life-skills',fileName:'life-skills.pdf',pageCount:4,sha256:'6b8bc024f254ed9cc679f86574c56b909c2ef17256a7c492b48340ba2f2e030a'},
];
test('separate files cover every reviewed page and never include unrelated classes',()=>{
  const shared={enrolledDepartments:['arabic','seerah','life-skills'],arabicPack:'shared'};
  const files=packModule.reportPrintFiles(shared,reviewedFiles);
  assert.equal(files.length,6);
  assert.equal(files.reduce((n,f)=>n+f.lastPage-f.firstPage+1,0),15);
  assert.ok(!files.some(f=>['arabic-basic','arabic-advanced'].includes(f.packKey)));
  assert.deepEqual(Array.from(files.filter(f=>f.packKey==='life-skills').map(f=>[f.kind,f.firstPage,f.lastPage])),[['report',1,1],['planner',2,4]]);
  const advanced=packModule.reportPrintFiles({enrolledDepartments:['arabic'],arabicLevelSelectionAllowed:true,arabicLevel:'advanced'},reviewedFiles);
  assert.deepEqual(Array.from(advanced.map(f=>[f.kind,f.firstPage,f.lastPage])),[['report',1,3],['planner',4,4]]);
  const beginner=packModule.reportPrintFiles({enrolledDepartments:['arabic'],arabicLevelSelectionAllowed:true,arabicLevel:'beginner'},reviewedFiles);
  assert.deepEqual(Array.from(beginner.map(f=>[f.kind,f.firstPage,f.lastPage])),[['report',1,4],['planner',5,5]]);
  const seerah=packModule.reportPrintFiles({enrolledDepartments:['seerah']},reviewedFiles);
  assert.equal(seerah.length,2);assert.ok(seerah.every(f=>f.theme==='seerah'));
  const replaced=packModule.reportPrintFiles({enrolledDepartments:['life-skills']},[{...reviewedFiles[6],sha256:'changed',pageCount:5}]);
  assert.equal(replaced[0].kind,'combined');assert.equal(replaced[0].lastPage,5);
});
test('curriculum overview only uses reviewed matching originals; replacements do not retain stale summaries',()=>{
  const draft={enrolledDepartments:['arabic','life-skills'],arabicPack:'shared',roadmaps:[{department:'arabic',label:'Arabic'},{department:'life-skills',label:'Life Skills'}]};
  const rows=packModule.verifiedDepartmentOverviews(draft,reviewedFiles);
  assert.match(rows[0].termOverview,/Books 1 and 2/);assert.match(rows[0].nextTermOverview,/Books 3 and 4/);
  assert.match(rows[1].termOverview,/First aid/);assert.match(rows[1].nextTermOverview,/Time and money/);
  const changed=reviewedFiles.map(f=>f.packKey==='arabic-shared-planner'?{...f,sha256:'new'}:f);
  assert.equal(packModule.verifiedDepartmentOverviews(draft,changed)[0].nextTermOverview,undefined);
  assert.deepEqual(Array.from(packModule.unreviewedReportDocuments(draft,changed)),['shared-planner.pdf']);
});
test('separate document renderer preserves source pages, uses file pagination and accommodates landscape',async()=>{
  const {PDFDocument}=await import('pdf-lib'), {createDepartmentPrintPdf}=await import('../src/lib/student-reports/append-packs.ts');
  const source=await PDFDocument.create();source.addPage([612,792]).drawText('Full report');source.addPage([792,612]).drawText('Complete planner page');
  const out=await PDFDocument.load(await createDepartmentPrintPdf(await source.save(),{key:'x:planner',packKey:'x',label:'Seerah / Planner',kind:'planner',theme:'seerah',firstPage:2,lastPage:2,sha256:'x'}));
  assert.equal(out.getPageCount(),1);assert.ok(Math.abs(out.getPage(0).getWidth()-841.89)<.01);assert.ok(Math.abs(out.getPage(0).getHeight()-595.28)<.01);
  await assert.rejects(createDepartmentPrintPdf(await source.save(),{key:'x',label:'x',theme:'arabic',firstPage:2,lastPage:3}),/Invalid document page range/);
});
test('three-programme report with extended feedback keeps real overviews and omits empty statistics',()=>{
  const d=structuredClone(demo);d.mode='student';d.draft=true;d.enrolledDepartments=['arabic','seerah','life-skills'];d.arabicPack='shared';
  d.assessments=[d.assessments[0],{department:'seerah',label:'Seerah'},{department:'life-skills',label:'Leadership'}];
  d.roadmaps=packModule.verifiedDepartmentOverviews(d,reviewedFiles);
  d.evaluations[1].remarks='Thoughtful, encouraging and actively involved in the classroom. Continue practising and reflect on feedback. '.repeat(5);
  d.includedPackLabels=packModule.reportPrintFiles(d,reviewedFiles).map(f=>f.label);
  d.communityPlanner=d.communityPlanner.slice(0,3);
  delete d.homework;delete d.community.linkedFamilyRecognition;
  const pages=layoutStudentReport(d),text=body(pages);checkGeometry(pages);
  assert.ok(pages.length>=3&&pages.length<=4,'allow a continuation rather than compressing extended comments');
  const short=structuredClone(d);short.evaluations[1].remarks='Thoughtful, encouraging and actively involved in class.';
  assert.equal(layoutStudentReport(short).length,3,'short remarks retain the three-page format');
  for(const phrase of ['Books 3 and 4','24 planned sessions','First aid and emergency response','separate programme documents']) assert.ok(text.includes(phrase),phrase);
  for(const phrase of ['No record:','No homework submission activity recorded','No assessment recorded','linked Mum of the Week']) assert.ok(!text.includes(phrase),phrase);
});
test('long paragraph reviews and dense community records keep readable flow without an isolated planner fragment',()=>{
  const d=structuredClone(demo);d.mode='student';d.draft=true;d.enrolledDepartments=['arabic','seerah','life-skills'];d.arabicPack='shared';
  d.assessments=[d.assessments[0]];d.roadmaps=packModule.verifiedDepartmentOverviews(d,reviewedFiles);
  d.evaluations[0].remarks='Strong reading and listening skills. Continue to practise speaking and understanding natural language.';
  d.evaluations[1].remarks=Array.from({length:7},(_,i)=>'The learner showed a thoughtful approach to group tasks and contributed to classroom discussions. Continued consistent participation and communication will support growth in the next term. '+(i===6?'FINISH REVIEW':'')).join('\n\n');
  d.evaluations[2].remarks='The learner displayed strong analytical skills and respectful behaviour. More consistent participation and sharing insights during practical sessions are encouraged.';
  d.community.contributions=[{category:'Sunnah',label:'Sunnah tracker',points:1000},{category:'Fardh',label:'Fardh tracker',points:1000},{category:'Quiz',label:'Quiz credits',points:100},{category:'Class',label:'Class credits',points:200},{category:'Award',label:'Recognition credits',points:200},{category:'Other',label:'Other recorded credits',points:300}];
  d.communityPlanner=d.communityPlanner.slice(0,3);d.includedPackLabels=['Arabic report','Seerah report','Leadership report'];delete d.homework;delete d.community.linkedFamilyRecognition;
  const pages=layoutStudentReport(d),text=body(pages);checkGeometry(pages);
  assert.ok(pages.length>=3&&pages.length<=4);assert.ok(text.includes('FINISH REVIEW'));assert.ok(text.includes('Community Building | planned focus'));
  const last=pages.at(-1).commands.filter(c=>c.type==='text'&&c.y>=160&&c.y<785);
  assert.ok(last.length>=12,'a continuation should not contain only a stranded planner fragment');
  assert.ok(last.some(c=>c.text==='Seerah & Tarbiyah'||c.text==='Leadership & Life Skills'));
});

test('live visual hierarchy uses evidence-only assessment bars and correct section bookmark anchors',()=>{
  const d=structuredClone(demo);d.mode='student';d.draft=true;d.enrolledDepartments=['arabic','seerah','life-skills'];d.arabicPack='shared';
  d.assessments=[{department:'arabic',label:'Arabic & Tajweed',obtainedMarks:20,maximumMarks:25,evidence:'Recorded Arabic results'},{department:'seerah',label:'Seerah',qualitativeResult:'Qualitative response',evidence:'Teacher observation'},{department:'life-skills',label:'Leadership'}];
  d.roadmaps=packModule.verifiedDepartmentOverviews(d,reviewedFiles);
  d.communityPlanner=d.communityPlanner.slice(0,3);d.includedPackLabels=['Arabic report','Seerah report','Leadership report'];
  const pages=layoutStudentReport(d),text=body(pages);checkGeometry(pages);
  assert.ok(text.includes('20 / 25 • 80%'));assert.ok(text.includes('Qualitative response'));
  assert.ok(!/(?:^|[^0-9])0%/.test(text)); // no synthetic missing-result percentage
  const scoreBars=pages.flatMap(p=>p.commands).filter(c=>c.type==='rect'&&c.height===4&&c.fill==='#a1782d');
  assert.equal(scoreBars.length,1);
  const anchors=[...new Set(pages.flatMap(p=>p.sectionStarts))];
  assert.deepEqual(Array.from(anchors),['academic','community','roadmap']);
  assert.ok(pages.flatMap(p=>p.commands).some(c=>c.type==='rect'&&c.fill==='#fcf7eb'));
  const sparse=structuredClone(d);delete sparse.community;sparse.assessments=[];sparse.roadmaps=[];delete sparse.communityPlanner;sparse.includedPackLabels=[];
  const sparsePages=layoutStudentReport(sparse);
  assert.deepEqual(Array.from(new Set(sparsePages.flatMap(p=>p.sectionStarts))),['academic']);
  assert.ok(!sparsePages.flatMap(p=>p.commands).some(c=>c.type==='rect'&&c.height===4&&c.fill==='#a1782d'));
  checkGeometry(sparsePages);
});

test('teacher remark panels retain comfortable visible gaps in printable reports',()=>{
  const d=structuredClone(demo);d.mode='student';d.draft=true;
  d.evaluations=d.evaluations.slice(0,3).map(e=>({...e,remarks:'A distinct short teacher note.'}));
  const pages=layoutStudentReport(d);checkGeometry(pages);
  const fills=['#fcf7eb','#eff6f4','#f0f5ef'];
  let adjacent=0;
  for(const page of pages){
    const cards=page.commands.filter(c=>c.type==='rect'&&fills.includes(c.fill)&&c.width>500&&c.height>=30);
    for(let i=1;i<cards.length;i++){
      if(cards[i].y>cards[i-1].y){
        const gap=cards[i].y-cards[i-1].y-cards[i-1].height;
        assert.ok(gap>=12-0.01,'remark cards should not touch: '+gap);
        adjacent++;
      }
    }
  }
  assert.ok(adjacent>0);
});

test('live tracker panels remain side by side, with factual counts and vector icons in every density',()=>{
  const d=structuredClone(demo);d.mode='student';d.draft=true;
  d.evaluations[1].remarks='A long teacher remark. '.repeat(60);
  d.community.sunnah={recordedDays:5,recordedPoints:275,submissionCredit:25,taskCredit:250};
  d.community.fardh={recordedDays:2,recordedPoints:65,markedComplete:3,recordedOpportunities:10,prayers:['Fajr','Dhuhr','Asr','Maghrib','Isha'].map((prayer,i)=>({prayer,markedComplete:i===3?1:i===4?2:0,recorded:2}))};
  const pages=layoutStudentReport(d);checkGeometry(pages);
  const p=pages.find(p=>p.commands.some(c=>c.type==='text'&&c.text==='Habit tracker records'));
  assert.ok(p);
  const sun=p.commands.find(c=>c.type==='icon'&&c.name==='sun');
  const clock=p.commands.find(c=>c.type==='icon'&&c.name==='clock');
  assert.ok(sun&&clock&&sun.y===clock.y&&sun.x<clock.x,'the tracker cards share one row');
  for(const t of ['5','275','2','65','Daily log submissions','Logged Sunnah tasks','25','250','Prayers marked complete','3 of 10 recorded entries','Fajr','Maghrib','Isha','0/2','1/2','2/2'])assert.ok(p.commands.some(c=>c.type==='text'&&c.text.includes(t)),t);
  assert.ok(body(pages).includes('Missing entries do not mean a missed prayer or lack of effort.'));
  assert.ok(!p.commands.some(c=>c.type==='text'&&c.text.includes('30%')));
  assert.ok(pages.flatMap(p=>p.commands).some(c=>c.type==='icon'&&c.name==='book'));
  const sparse=structuredClone(d);delete sparse.community.sunnah;
  const sparsePages=layoutStudentReport(sparse);checkGeometry(sparsePages);
  assert.ok(!sparsePages.flatMap(p=>p.commands).some(c=>c.type==='icon'&&c.name==='sun'));
});

test('in-page major section transitions have generous minimum gaps and headings clear of content',()=>{
  let transitions=0;
  for(const repeat of [1,4,8,12]){
    const d=structuredClone(demo);d.mode='student';d.draft=true;
    d.evaluations[1].remarks='Thoughtful, encouraging and actively involved in the classroom. '.repeat(repeat);
    d.roadmaps=d.roadmaps.map(r=>({...r,termOverview:'Class learning overview.',nextTermOverview:'Next term learning overview.'}));
    const pages=layoutStudentReport(d);checkGeometry(pages);
    for(const page of pages){
      const cmds=page.commands;
      for(let i=0;i<cmds.length;i++){
        const c=cmds[i];
        if(c.type!=='text'||!['CHARACTER & COMMUNITY','DEPARTMENTAL ROADMAP'].includes(c.text)||c.y<155)continue;
        const divider=cmds[i-1];assert.equal(divider.type,'line');
        const bottom=Math.max(...cmds.slice(0,i-1).filter(c=>c.y>=130).map(c=>c.y+((c.type==='rect'||c.type==='icon'||c.type==='logo')?c.height:c.type==='text'?2:0)));
        assert.ok(divider.y-bottom>=25,'minimum major section spacing: '+(divider.y-bottom));
        const title=cmds[i+2];assert.equal(title.type,'text');
        const next=Math.min(...cmds.slice(i+3).filter(c=>c.y<785).map(c=>c.y));
        assert.ok(next-title.y>=22,'heading needs space before the next card');
        transitions++;
      }
    }
  }
  assert.ok(transitions>0);
});

test('faculty decisions require acknowledgement or a specific adjustment request, and are version-specific',()=>{
  const {reportRevision,reviewDecision}=load('src/lib/student-reports/review-version.ts',{'node:crypto':{createHash:requireForReview.createHash}});
  const draft=structuredClone(demo);
  const files=[{key:'one',packKey:'one',label:'Report',theme:'arabic',kind:'report',firstPage:1,lastPage:2,sha256:'abc'}];
  const revision=reportRevision(draft,files);
  assert.equal(revision.length,64);
  assert.equal(reportRevision(structuredClone(draft),structuredClone(files)),revision);
  assert.notEqual(reportRevision({...draft,student:{...draft.student,name:'Updated'}},files),revision);
  assert.notEqual(reportRevision(draft,[{...files[0],sha256:'def'}]),revision);
  assert.notEqual(reportRevision(draft,[{...files[0],lastPage:3}]),revision);
  assert.equal(reviewDecision('APPROVED','',false),false);
  assert.equal(reviewDecision('APPROVED','',true),true);
  assert.equal(reviewDecision('CHANGES_REQUESTED','  ',true),false);
  assert.equal(reviewDecision('CHANGES_REQUESTED','Confirm assessment title',false),true);
  assert.equal(reviewDecision('PUBLISHED','',true),false);
});

test('faculty access requires both explicit campaign grant and an active faculty account',async()=>{
  let profile={id:'profile'},grant={enabled:true},lookup;
  const faculty=load('src/lib/student-reports/faculty-review.ts',{
    '@/lib/db':{db:{teacherProfile:{findFirst:async({where})=>{assert.equal(where.user.role,'TEACHER');assert.equal(where.user.status,'ACTIVE');assert.equal(where.isActive,true);return profile;}},termReportReviewer:{findUnique:async({where})=>{lookup=where.campaignId_teacherUserId;return grant;}}}},
    './live-data':{},'./packs':{},'./review-version':{}
  });
  assert.equal(await faculty.facultyReviewAccess('teacher','term'),true);
  assert.equal(lookup.campaignId,'term');assert.equal(lookup.teacherUserId,'teacher');
  grant={enabled:false};assert.equal(await faculty.facultyReviewAccess('teacher','term'),false);
  grant=null;assert.equal(await faculty.facultyReviewAccess('teacher','term'),false);
  grant={enabled:true};profile=null;assert.equal(await faculty.facultyReviewAccess('teacher','term'),false);
});

test('identity banner uses only verified registration gender and enrolled programme icons',()=>{
  assert.equal(model.reportStudentAvatar(['Girl','female']),'girl');
  assert.equal(model.reportStudentAvatar(['Boy','m']),'boy');
  for(const values of [[],[null],['boy','girl'],['unknown'],['male','unknown']]) assert.equal(model.reportStudentAvatar(values),undefined);
  const d=structuredClone(demo);d.mode='student';d.draft=true;
  d.student={name:'A fictional learner with an extended family name',avatar:'girl',assignedArabicClass:'Long assigned Arabic class name'};
  d.term.reportingPeriod='18 May 2026 to 20 December 2026';
  d.enrolledDepartments=['arabic','seerah'];d.roadmaps=[];
  const pages=layoutStudentReport(d);checkGeometry(pages);
  const commands=pages[0].commands;
  assert.ok(commands.some(c=>c.type==='avatar'&&c.kind==='girl'));
  assert.ok(commands.some(c=>c.type==='icon'&&c.name==='history'));
  assert.ok(body(pages).includes('Arabic & Tajweed'));
  assert.ok(!commands.some(c=>c.type==='text'&&c.text==='Leadership & Life Skills'));
  delete d.student.avatar;
  assert.ok(!layoutStudentReport(d).flatMap(p=>p.commands).some(c=>c.type==='avatar'));
});
test('evaluation colours preserve exact qualitative labels and whole ordinary-length reviews',()=>{
  const d=structuredClone(demo);d.mode='student';d.draft=true;
  d.evaluations[0].character='Consistently demonstrated';
  d.evaluations[1].character='Requires further guidance';
  d.evaluations[2].character='Insufficient observation';
  d.evaluations[1].remarks='START_REVIEW '+('A detailed teacher observation in the classroom. '.repeat(32))+'END_REVIEW';
  const pages=layoutStudentReport(d);checkGeometry(pages);
  const page=pages.find(p=>p.commands.some(c=>c.type==='text'&&c.text.includes('START_REVIEW')));
  assert.ok(page.commands.some(c=>c.type==='text'&&c.text.includes('END_REVIEW')));
  const all=pages.flatMap(p=>p.commands);
  for(const colour of ['#e8f3ec','#f7e9e5','#f1f2f1'])assert.ok(all.some(c=>c.type==='rect'&&c.fill===colour));
  for(const phrase of ['Consistently demonstrated','Requires further guidance','Insufficient observation'])assert.ok(body(pages).replace(/\n/g,' ').includes(phrase));
});
