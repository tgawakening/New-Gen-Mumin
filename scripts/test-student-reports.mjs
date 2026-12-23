import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

function load(path, dependencies = {}) {
  const exports = {};
  const names = [];
  const source = stripTypeScriptTypes(readFileSync(path, 'utf8'), { mode: 'transform' })
    .replace(/^import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?$/gm, (_, bindings, name) => 'const {' + bindings + '} = require(' + JSON.stringify(name) + ');')
    .replace(/^export\s+(function|const|class)\s+(\w+)/gm, (_, kind, name) => { names.push(name); return kind + ' ' + name; })
    + '\n' + names.map(name => 'exports.' + name + ' = ' + name + ';').join('\n');
  vm.runInNewContext(source, { exports, require: name => {
    if (!(name in dependencies)) throw Error('Unexpected dependency ' + name);
    return dependencies[name];
  } });
  return exports;
}

const model = load('src/lib/student-reports/model.ts');
const metrics = load('src/lib/student-reports/font-metrics.ts');
const { demoStudentReport: demo } = load('src/lib/student-reports/demo.ts');
const { A4, layoutStudentReport, measureText } = load('src/lib/student-reports/layout.ts', { './model': model, './font-metrics': metrics });
const body = pages => pages.flatMap(page => page.commands.filter(x => x.type === 'text').map(x => x.text)).join('\n');

function checkGeometry(pages) {
  pages.forEach((page, index) => {
    assert.ok(page.commands.some(c => c.type === 'text' && c.text === `${index + 1} / ${pages.length}`));
    for (const c of page.commands) {
      assert.ok(c.x >= -0.01 && c.y >= 0, JSON.stringify(c));
      if (c.type === 'rect' || c.type === 'logo') {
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
  assert.ok(content.includes('4 distinct submitted assignments'));
  assert.ok(pages.every(page=>page.commands.some(c=>c.type==='text' && c.text.includes('ADMIN DRAFT'))));
  checkGeometry(pages);
});
