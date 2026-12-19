import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as questions from '../src/lib/term-evaluations/questionnaire.ts';
import { safeJoinReturn } from '../src/lib/auth/join-return.ts';

function load(file, dependencies = {}) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, { exports, Date, require: name => {
    if (!(name in dependencies)) throw Error('Unexpected dependency ' + name);
    return dependencies[name];
  } });
  return exports;
}

const full = { ...questions.emptyEvaluation, remarks: 'Encourages peers and can practise reading aloud.',
  ...Object.fromEntries(questions.evaluationQuestions.map(item => [item.key, item.options[0]])) };
const programA = { id: 'arabic', title: 'Arabic', slug: 'arabic' };
const programB = { id: 'seerah', title: 'Seerah', slug: 'seerah' };
const outside = { id: 'outside', title: 'Outside', slug: 'outside' };

function fixture(single = false) {
  const term = { id: 'term', startDate: new Date('2026-09-01'), endDate: new Date('2026-12-20') };
  const campaign = { id: 'campaign', status: 'OPEN', deadline: new Date('2099-12-20'), term };
  const teacher = {
    id: 'teacher', userId: 'user', user: { firstName: 'Teacher', lastName: 'One' },
    programAssignments: (single ? [programA] : [programA, programB, outside]).map(program => ({ program })),
    classSchedules: [
      { id: 'class-a', programId: programA.id, title: 'Arabic A' },
      { id: 'unassigned-class', programId: 'not-permitted', title: 'Other class' },
      { id: 'class-b', programId: programB.id, title: 'Seerah B' },
      { id: 'hidden-class', programId: programA.id, title: 'Hidden' },
    ],
  };
  let stored;
  const revisions = [];
  const db = {
    teacherProfile: { findMany: async ({ where }) => {
      assert.equal(where.user.role, 'TEACHER'); assert.equal(where.user.status, 'ACTIVE');
      return !where.userId || where.userId === teacher.userId ? [teacher] : [];
    } },
    studentProfile: { findMany: async ({ where }) => where.id.in.filter(id => id !== 'suspended').map(id => ({ id, displayName: id })) },
    termEvaluationCampaign: { findUnique: async () => campaign, findUniqueOrThrow: async () => campaign, findMany: async () => [campaign] },
    termEvaluation: {
      findUnique: async () => stored, findMany: async () => stored ? [stored] : [],
      upsert: async ({ create, update }) => {
        stored = stored ? { ...stored, ...update, version: stored.version + 1 } : { id: 'evaluation', version: 1, ...create };
        if (stored.working === dbNull) stored.working = null;
        return stored;
      },
    },
    termEvaluationRevision: { create: async ({ data }) => { revisions.push(data); } },
    $queryRaw: async () => [],
    $transaction: async fn => fn(db),
  };
  const dbNull = Symbol('database null');
  const group = { 'class-a': ['Learner A', 'suspended'], 'class-b': ['Learner A', 'Learner B'], 'unassigned-class': ['Excluded'], 'hidden-class': ['Hidden'] };
  const resolver = Object.assign(async id => group[id], {
    preload: async () => {},
    read: { teacher: async (_teacher, programme) => programme === programA.id ? ['Learner A'] : [] },
  });
  const service = load('src/lib/term-evaluations/service.ts', {
    'server-only': {}, '@prisma/client': { Prisma: { DbNull: dbNull } }, '@/lib/db': { db },
    '@/lib/live-classes/service': { cleanLiveClassTitle: value => value, createReadOnlyRosterResolver: () => resolver, isLiveClassVisibleToStudents: title => title !== 'Hidden', isParentalLiveClass: () => false },
    '@/lib/teacher/programme-scope': { scopeTeacherAssignments: (_user, programmes) => programmes.filter(item => item.program !== outside) },
    './questionnaire': questions,
  });
  return { service, term, campaign, revisions, stored: () => stored, reopen: () => { stored.reopened = true; } };
}

test('single and multiple programmes use authorised roster assignments and deduplicate parallel membership', async () => {
  const multi = fixture();
  const rows = await multi.service.evaluationRoster(multi.term, 'user');
  assert.equal(rows.length, 3);
  assert.equal(rows.filter(row => row.studentId === 'Learner A').length, 2);
  assert.equal(rows.find(row => row.programId === 'arabic').classes[0].id, 'class-a');
  assert.equal((await multi.service.evaluationRoster(multi.term, 'other')).length, 0);
  const single = fixture(true);
  assert.equal((await single.service.evaluationRoster(single.term, 'user')).length, 1);
});

test('draft reload, approved submission, private edits, withdrawal, replacement and stale-write protection', async () => {
  const f = fixture();
  const { key } = (await f.service.teacherEvaluationData('user')).rows[0];
  const input = { key, campaignId: 'campaign', version: 0, action: 'draft', answers: { ...full, remarks: 'Draft.' } };
  await assert.rejects(f.service.saveTeacherEvaluation('other', input), /access/);
  await f.service.saveTeacherEvaluation('user', input);
  assert.equal((await f.service.teacherEvaluationData('user')).rows[0].answers.remarks, 'Draft.');
  await f.service.saveTeacherEvaluation('user', { ...input, action: 'submit', version: 1, answers: full });
  await assert.rejects(f.service.saveTeacherEvaluation('user', { ...input, action: 'submit', version: 1 }), /another tab/);
  await f.service.saveTeacherEvaluation('user', { ...input, version: 2 });
  assert.equal(f.stored().status, 'SUBMITTED');
  assert.equal(f.stored().answers.remarks, full.remarks);
  assert.equal(f.stored().working.remarks, 'Draft.');
  await f.service.saveTeacherEvaluation('user', { ...input, action: 'withdraw', version: 3 });
  assert.equal(f.stored().status, 'WITHDRAWN');
  assert.equal(f.revisions[1].snapshot.answers.remarks, full.remarks);
  f.campaign.status = 'CLOSED';
  await assert.rejects(f.service.saveTeacherEvaluation('user', { ...input, version: 4 }), /closed/);
  f.reopen();
  await f.service.saveTeacherEvaluation('user', { ...input, action: 'submit', version: 4, answers: full });
  assert.equal(f.stored().status, 'SUBMITTED');
  assert.equal(f.stored().reopened, false);
  assert.equal(f.revisions.length, 3);
});

test('submission target is advisory; only campaign closure blocks editing', async () => {
  const f = fixture();
  f.campaign.deadline = new Date('2000-01-01');
  const row = (await f.service.teacherEvaluationData('user')).rows[0];
  assert.equal(row.editable, true);
  await f.service.saveTeacherEvaluation('user', { key: row.key, campaignId: 'campaign', version: 0, action: 'submit', answers: full });
  assert.equal(f.stored().status, 'SUBMITTED');
  f.campaign.status = 'CLOSED';
  assert.equal(f.service.canEditEvaluation(f.campaign), false);
  assert.equal(f.service.canEditEvaluation(f.campaign, true), true);
  f.campaign.status = 'DRAFT';
  assert.equal(f.service.canEditEvaluation(f.campaign, true), false);
});

test('questionnaire preserves blank drafts, validates submitted percentages and guards login destinations', () => {
  assert.equal(questions.validateEvaluation(questions.emptyEvaluation, false), null);
  assert.ok(questions.validateEvaluation(questions.emptyEvaluation, true));
  for (const homeworkPercentage of ['-1', '101', 'NaN', '1e1']) {
    assert.ok(questions.validateEvaluation({ ...full, homeworkPercentage, homeworkBasis: 'TEACHER_RUBRIC' }, true));
  }
  assert.ok(questions.validateEvaluation({ ...full, homeworkPercentage: '0' }, true));
  assert.equal(questions.validateEvaluation({ ...full, homeworkPercentage: '0', homeworkBasis: 'RECORDED_GRADES' }, true), null);
  assert.equal(safeJoinReturn('/teacher/term-evaluations?campaign=valid'), '/teacher/term-evaluations?campaign=valid');
  assert.equal(safeJoinReturn('/teacher/term-evaluations?next=//example.com'), null);
});

test('admin completion uses eligible relationships and CSV includes only submitted responses without faculty notes', () => {
  const report = load('src/lib/term-evaluations/reporting.ts', { './questionnaire': questions });
  const row = { eligible: true, status: 'SUBMITTED', programme: 'Arabic', programId: 'arabic', teacherId: 'teacher',
    teacherName: 'Teacher', studentName: '=External', classes: [{ id: 'class-a', title: 'Class A' }],
    evaluation: { answers: { ...full, facultyFeedback: 'Private faculty context' }, submittedAt: new Date(), updatedAt: new Date() } };
  const rows = [row, { ...row, status: 'WITHDRAWN' }, { ...row, status: 'DRAFT' }, { ...row, eligible: false }];
  assert.equal(report.evaluationCounts(rows).expected, 3);
  assert.equal(report.evaluationCounts(rows).pending, 1);
  assert.equal(report.filterEvaluations(rows, { programme: 'arabic', teacher: 'teacher', class: 'class-a', status: 'SUBMITTED' }).length, 2);
  const csv = report.evaluationCsv(rows, 'Term');
  assert.equal(csv.split('\r\n').length, 3);
  assert.match(csv, /'=External/);
  assert.doesNotMatch(csv, /Private faculty context/);
  assert.equal(report.parseEvaluationDeadline('2026-12-18T20:00').toISOString(), '2026-12-18T15:00:00.000Z');
  assert.equal(report.parseEvaluationDeadline('2026-02-30T20:00'), null);
});

test('submit and next advances to an editable pending student and falls back to outstanding drafts', () => {
  const rows = [
    { key: 'before', status: 'PENDING', editable: true },
    { key: 'current', status: 'SUBMITTED', editable: true },
    { key: 'closed', status: 'PENDING', editable: false },
    { key: 'next', status: 'WITHDRAWN', editable: true },
    { key: 'draft', status: 'DRAFT', editable: true },
  ];
  assert.equal(questions.nextOutstandingEvaluation(rows, rows, 'current').key, 'next');
  assert.equal(questions.nextOutstandingEvaluation(rows, rows.slice(1, 3), 'current').key, 'before');
  assert.equal(questions.nextOutstandingEvaluation(rows.slice(-1), [], 'current').key, 'draft');
});
