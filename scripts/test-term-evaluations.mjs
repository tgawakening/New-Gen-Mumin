import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
import * as questions from '../src/lib/term-evaluations/questionnaire.ts';
import * as rosterNames from '../src/lib/students/roster-name.ts';
import { safeJoinReturn } from '../src/lib/auth/join-return.ts';

function load(file, dependencies = {}) {
  const exports = {};
  const names = [];
  const source = stripTypeScriptTypes(fs.readFileSync(file, 'utf8'), {mode:'transform'})
    .replace(/^import\s+["']([^"']+)["'];?$/gm, (_,path) => 'require(' + JSON.stringify(path) + ');')
    .replace(/^import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?$/gm, (_,bindings,path) => 'const {' + bindings + '} = require(' + JSON.stringify(path) + ');')
    .replace(/^export\s+((?:async\s+)?function|const|let|class)\s+(\w+)/gm, (_,kind,name) => {names.push(name);return kind + ' ' + name;})
    + '\n' + names.map(name => 'exports.' + name + ' = ' + name + ';').join('\n');
  vm.runInNewContext(source, { exports, Date, require: name => {
    if (!(name in dependencies)) throw Error('Unexpected dependency ' + name);
    return dependencies[name];
  } });
  return exports;
}

const full = { ...questions.emptyEvaluation, remarks: 'Encourages peers and can practise reading aloud.',
  ...Object.fromEntries(questions.evaluationQuestions.map(item => [item.key, item.options[0]])) };
const programA = { id: 'arabic', title: 'Arabic', slug: 'arabic' };
const programT = { id: 'tajweed', title: 'Tajweed', slug: 'tajweed' };
const programB = { id: 'seerah', title: 'Seerah', slug: 'seerah' };
const outside = { id: 'outside', title: 'Outside', slug: 'outside' };

function fixture(single = false, universal = false, initialEvaluations = [], arabicMode = "default", displayNames = {}, historical = []) {
  const term = { id: 'term', startDate: new Date('2026-09-01'), endDate: new Date('2026-12-20') };
  const campaign = { id: 'campaign', status: 'OPEN', deadline: new Date('2099-12-20'), term };
  const teacher = {
    id: 'teacher', userId: 'user', user: universal ? { firstName: 'Mehran', lastName: 'Raziq', email: 'mehranraziq@gmail.com' } : { firstName: 'Teacher', lastName: 'One', email: 'teacher@example.com' },
    programAssignments: (arabicMode === "tajweed-only" ? [programT] : arabicMode === "both" ? [programA, programT, programB, outside] : single ? [programA] : [programA, programB, outside]).map(program => ({ program })),
    classSchedules: [
      { id: 'class-a', programId: programA.id, title: 'Arabic A' },
      { id: 'class-t', programId: programT.id, title: 'Tajweed A' },
      { id: 'unassigned-class', programId: 'not-permitted', title: 'Other class' },
      { id: 'class-b', programId: programB.id, title: 'Seerah B' },
      { id: 'hidden-class', programId: programA.id, title: 'Hidden' },
    ],
  };
  let stored;
  let onLock = () => {};
  const records = initialEvaluations.map(item => ({ campaignId: 'campaign', teacherId: 'teacher', version: 1, reopened: false, working: null, ...item }));
  const matches = (row, where) => Object.entries(where ?? {}).every(([key, value]) => row[key] === value);
  const revisions = [];
  const db = {
    termEvaluationHistoricalAssignment: { findMany: async ({where}) => historical.filter(row => row.campaignId === where.campaignId && where.teacherId.in.includes(row.teacherId)),findUnique:async({where})=>historical.find(row=>matches(row,where.campaignId_studentId_department)) },
    teacherProfile: { findMany: async ({ where }) => {
      if (where.id?.in) return where.id.in.includes(teacher.id) ? [teacher] : [];
      assert.equal(where.user.role, 'TEACHER'); assert.equal(where.user.status, 'ACTIVE');
      return !where.userId || where.userId === teacher.userId ? [teacher] : [];
    } },
    studentProfile: { findMany: async ({ where }) => where.id.in.filter(id => id !== 'suspended').map(id => ({ id, displayName: displayNames[id] ?? id })) },
    termEvaluationCampaign: { findUnique: async () => campaign, findUniqueOrThrow: async () => campaign, findMany: async () => [campaign],
      findFirst: async ({ where }) => campaign.status === where.status ? campaign : null },
    program: { findMany: async ({ where }) => [programA, programT, programB, outside].filter(program => where.id ? where.id.in.includes(program.id) : ['arabic', 'tajweed'].includes(program.slug)) },
    termEvaluation: {
      findUnique: async ({ where }) => records.find(row => matches(row, where.campaignId_teacherId_studentId_programId)),
      findMany: async ({ where }) => records.filter(row => matches(row, where)),
      update: async ({ where, data }) => {
        const index = records.findIndex(row => matches(row, where));
        if (index < 0) throw Error('Record not found');
        return records[index] = { ...records[index], ...data, updatedAt: new Date() };
      },
      upsert: async ({ where, create, update }) => {
        const index = records.findIndex(row => matches(row, where.campaignId_teacherId_studentId_programId));
        const previous = records[index];
        stored = previous ? { ...previous, ...update, version: previous.version + 1, updatedAt: new Date() } : { id: 'evaluation-' + records.length, version: 1, updatedAt: new Date(), ...create };
        if (stored.working === dbNull) stored.working = null;
        if (index < 0) records.push(stored); else records[index] = stored;
        return stored;
      },
    },
    termEvaluationRevision: { create: async ({ data }) => { revisions.push(data); } },
    $queryRaw: async () => { onLock(); return []; },
    $transaction: async fn => fn(db),
  };
  const dbNull = Symbol('database null');
  const group = { 'class-a': ['Learner A', 'suspended'], 'class-t': ['Learner A', 'Tajweed Only'], 'class-b': universal ? ['Learner A', 'Learner B', 'Arabic Only'] : ['Learner A', 'Learner B'], 'unassigned-class': ['Excluded'], 'hidden-class': ['Hidden'] };
  const resolver = Object.assign(async id => group[id], {
    preload: async () => {},
    read: {
      teacher: async (_teacher, programme) => programme === programA.id ? universal ? ['Learner A', 'Arabic Only'] : ['Learner A'] : programme === programT.id ? ['Learner A', 'Tajweed Only'] : [],
      eligible: async programme => (programme === programB.id ? ['Learner A', 'Learner B', 'Learner C', 'suspended'] : ['Learner A', 'Arabic Only']).map(id => ({ id })),
    },
  });
  const service = load('src/lib/term-evaluations/service.ts', {
    'server-only': {}, '@prisma/client': { Prisma: { DbNull: dbNull } }, '@/lib/db': { db },
    '@/lib/live-classes/service': { cleanLiveClassTitle: value => value, createReadOnlyRosterResolver: () => resolver, isLiveClassVisibleToStudents: title => title !== 'Hidden', isParentalLiveClass: () => false },
    '@/lib/teacher/programme-scope': { scopeTeacherAssignments: (_user, programmes) => programmes.filter(item => item.program !== outside) },
    './questionnaire': questions,
    '@/lib/students/roster-name': rosterNames,
  });
  return { service, term, campaign, revisions, records, stored: () => stored, reopen: () => { stored.reopened = true; }, beforeLock: fn => { onLock=fn; } };
}

test('roster names remove legacy parent labels without changing meaningful names', () => {
  const examples = [
    ['Noor Parent', 'Noor'], ['Meerabparent', 'Meerab'], ['  Noor (PARENT) ', 'Noor'],
    ['Meerab - Parent', 'Meerab'], ["Noor’s parent", 'Noor'], ['Meerab Fatima', 'Meerab Fatima'],
    ['Noor ul Ain', 'Noor ul Ain'], ['نور', 'نور'], ['Parent', ''],
  ];
  for (const [label, expected] of examples) assert.equal(rosterNames.cleanLearnerRosterName(label), expected);
  assert.equal(rosterNames.learnerRosterName({ displayName: 'Noor Parent', user: { firstName: 'Different', lastName: 'Guardian' } }), 'Noor');
  assert.equal(rosterNames.learnerRosterName({ displayName: 'Parent', registrationStudents: [{ firstName: 'Meerab', lastName: 'Fatima' }] }), 'Meerab Fatima');
  assert.equal(rosterNames.learnerRosterName({ user: { firstName: 'Meerab', lastName: 'Parent' } }), 'Meerab');
  assert.equal(rosterNames.learnerRosterName({}), 'Learner');
});

test('teacher and admin evaluation rosters display clean learner names while preserving IDs and submissions', async () => {
  const original = { id: 'original-response', studentId: 'Learner A', programId: 'arabic', status: 'SUBMITTED', version: 3, answers: full, submittedAt: new Date('2026-12-19'), updatedAt: new Date('2026-12-19') };
  const history = { id: 'history', studentId: 'Former Learner', programId: 'arabic', status: 'SUBMITTED', answers: full, submittedAt: new Date('2026-12-19'), updatedAt: new Date('2026-12-19') };
  const f = fixture(false, false, [original, history], 'both', { 'Learner A': 'Noor Parent', 'Tajweed Only': 'Meerabparent', 'Former Learner': 'Former learner parent' });
  const rows = (await f.service.teacherEvaluationData('user')).rows;
  const noor = rows.find(row => row.studentId === 'Learner A' && row.programId === questions.arabicTajweedEvaluationProgramId);
  assert.equal(noor.studentName, 'Noor');
  assert.equal(noor.status, 'SUBMITTED');
  assert.equal(noor.key, JSON.stringify(['teacher', 'Learner A', questions.arabicTajweedEvaluationProgramId]));
  assert.equal(rows.find(row => row.studentId === 'Tajweed Only').studentName, 'Meerab');
  const report = await f.service.adminEvaluationData('campaign');
  assert.equal(report.rows.find(row => row.evaluation?.id === 'original-response').studentName, 'Noor');
  assert.equal(report.rows.find(row => row.evaluation?.id === 'history').studentName, 'Former learner');
  assert.equal(f.records.length, 2);
});

test('single and multiple programmes use authorised roster assignments and deduplicate parallel membership', async () => {
  const multi = fixture();
  const rows = await multi.service.evaluationRoster(multi.term, 'user');
  assert.equal(rows.length, 3);
  assert.equal(rows.filter(row => row.studentId === 'Learner A').length, 2);
  assert.equal(rows.find(row => row.programId === questions.arabicTajweedEvaluationProgramId).classes[0].id, 'class-a');
  assert.equal((await multi.service.evaluationRoster(multi.term, 'other')).length, 0);
  const single = fixture(true);
  assert.equal((await single.service.evaluationRoster(single.term, 'user')).length, 1);
});

test('Arabic and Tajweed are a single teacher evaluation department with union of authorised rosters', async () => {
  const f = fixture(false, false, [], 'both');
  const rows = await f.service.evaluationRoster(f.term, 'user');
  const department = rows.filter(row => row.programId === questions.arabicTajweedEvaluationProgramId);
  assert.equal(department.length, 2);
  assert.ok(department.every(row => row.programme === 'Arabic & Tajweed'));
  const shared = department.find(row => row.studentId === 'Learner A');
  assert.equal(shared.classes.map(item => item.id).sort().join(','), 'class-a,class-t');
  assert.ok(department.some(row => row.studentId === 'Tajweed Only'));
  assert.ok(!department.some(row => row.studentId === 'Learner B'));
  const onlyArabic = fixture(true);
  assert.ok(!(await onlyArabic.service.evaluationRoster(onlyArabic.term, 'user')).some(row => row.studentId === 'Tajweed Only'));
  const onlyTajweed = fixture(false, false, [], 'tajweed-only');
  const tajweed = await onlyTajweed.service.evaluationRoster(onlyTajweed.term, 'user');
  assert.equal(tajweed.length, 2);
  assert.ok(tajweed.every(row => row.programId === questions.arabicTajweedEvaluationProgramId));
  assert.ok(tajweed.every(row => row.classes.every(item => item.id === 'class-t')));
  const input = { key: shared.key, campaignId: 'campaign', version: 0, action: 'submit', answers: full };
  await assert.rejects(f.service.saveTeacherEvaluation('other', input), /access/);
  await assert.rejects(onlyArabic.service.saveTeacherEvaluation('user', { ...input, key: department.find(row => row.studentId === 'Tajweed Only').key }), /access/);
  await f.service.saveTeacherEvaluation('user', input);
  assert.equal(f.stored().programId, questions.arabicTajweedEvaluationProgramId);
  assert.equal(f.records.length, 1);
});

test('combined Arabic and Tajweed preserve legacy submissions, drafts, revisions and separate Seerah', async () => {
  const legacy = [
    { id: 'old-arabic', studentId: 'Learner A', programId: 'arabic', status: 'SUBMITTED', version: 3, answers: { ...full, remarks: 'Arabic original' }, submittedAt: new Date('2026-12-18'), updatedAt: new Date('2026-12-18') },
    { id: 'old-tajweed', studentId: 'Learner A', programId: 'tajweed', status: 'DRAFT', version: 2, answers: { ...full, remarks: 'Tajweed original draft' }, updatedAt: new Date('2026-12-19') },
    { id: 'seerah-original', studentId: 'Learner A', programId: 'seerah', status: 'SUBMITTED', version: 2, answers: { ...full, remarks: 'Seerah original' }, submittedAt: new Date('2026-12-20'), updatedAt: new Date('2026-12-20') },
    { id: 'tajweed-only-original', studentId: 'Tajweed Only', programId: 'tajweed', status: 'SUBMITTED', version: 1, answers: full, submittedAt: new Date('2026-12-20'), updatedAt: new Date('2026-12-20') },
  ];
  const f = fixture(false, false, legacy, 'both');
  const row = (await f.service.teacherEvaluationData('user')).rows.find(item => item.studentId === 'Learner A' && item.programId === questions.arabicTajweedEvaluationProgramId);
  assert.equal(row.status, 'SUBMITTED');
  assert.equal(row.answers.remarks, 'Arabic original');
  assert.equal(row.version, 3);
  let report = await f.service.adminEvaluationData('campaign');
  const department = report.rows.filter(item => item.programId === questions.arabicTajweedEvaluationProgramId);
  assert.equal(department.filter(item => item.eligible).length, 2);
  assert.equal(department.filter(item => item.eligible && item.status === 'SUBMITTED').length, 2);
  const historical = department.find(item => item.priorProgrammeResponse);
  assert.equal(historical.evaluation.id, 'old-tajweed');
  assert.equal(historical.historicalProgramme, 'Tajweed');
  assert.equal(historical.evaluation.answers.remarks, 'Tajweed original draft');
  assert.equal(report.rows.find(item => item.programId === 'seerah' && item.studentId === 'Learner A').evaluation.id, 'seerah-original');
  const input = { key: row.key, campaignId: 'campaign', version: 3, action: 'withdraw', answers: full };
  await f.service.saveTeacherEvaluation('user', input);
  assert.equal(f.stored().id, 'old-arabic');
  assert.equal(f.stored().programId, questions.arabicTajweedEvaluationProgramId);
  assert.equal(f.revisions[0].snapshot.previousProgramId, 'arabic');
  assert.equal(f.revisions[0].snapshot.answers.remarks, 'Arabic original');
  assert.equal((await f.service.teacherEvaluationData('user')).rows.find(item => item.key === row.key).status, 'WITHDRAWN');
  await f.service.saveTeacherEvaluation('user', { ...input, version: 4, action: 'submit' });
  assert.equal(f.records.length, 4);
  report = await f.service.adminEvaluationData('campaign');
  assert.equal(report.rows.filter(item => item.eligible && item.programId === questions.arabicTajweedEvaluationProgramId && item.status === 'SUBMITTED').length, 2);
  assert.equal(report.rows.find(item => item.priorProgrammeResponse).evaluation.id, 'old-tajweed');
});

test('two previously submitted course responses remain available but count as one active assessment', async () => {
  const f = fixture(false, false, [
    { id: 'arabic-response', studentId: 'Learner A', programId: 'arabic', status: 'SUBMITTED', answers: { ...full, remarks: 'Arabic submitted' }, submittedAt: new Date('2026-12-18'), updatedAt: new Date('2026-12-18') },
    { id: 'tajweed-response', studentId: 'Learner A', programId: 'tajweed', status: 'SUBMITTED', answers: { ...full, remarks: 'Tajweed submitted' }, submittedAt: new Date('2026-12-19'), updatedAt: new Date('2026-12-19') },
  ], 'both');
  const data = await f.service.adminEvaluationData('campaign');
  const report = load('src/lib/term-evaluations/reporting.ts', { './questionnaire': questions });
  const groups = report.groupEvaluationsByTeacher(data.rows)[0].programmes;
  const combined = groups.find(group => group.id === questions.arabicTajweedEvaluationProgramId);
  assert.equal(combined.name, 'Arabic & Tajweed');
  assert.equal(groups.filter(group => ['Arabic', 'Tajweed'].includes(group.name)).length, 0);
  assert.equal(report.evaluationCounts(combined.rows).submitted, 1);
  assert.equal(combined.rows.find(row => row.eligible && row.studentId === 'Learner A').evaluation.id, 'tajweed-response');
  assert.equal(combined.rows.find(row => row.priorProgrammeResponse).evaluation.id, 'arabic-response');
  const csv = report.evaluationCsv(combined.rows, 'Term');
  assert.ok(csv.includes('Arabic submitted') && csv.includes('Tajweed submitted') && csv.includes('Original course: Arabic'));
});

test('Sir Mehran reviews all eligible Seerah learners only, including those not in his class roster', async () => {
  const f = fixture(false, true);
  const roster = await f.service.evaluationRoster(f.term, 'user');
  assert.equal(roster.length, 3);
  assert.ok(roster.every(row => row.programId === questions.universalEvaluationProgramId && row.programme === 'Seerah'));
  assert.equal(roster.filter(row => row.studentId === 'Learner A').length, 1);
  assert.equal(roster.find(row => row.studentId === 'Learner A').classes[0].id, 'class-b');
  assert.equal(roster.find(row => row.studentId === 'Learner A').classes.length, 1);
  assert.equal(roster.find(row => row.studentId === 'Learner C').classes.length, 0);
  assert.ok(!roster.some(row => ['Arabic Only', 'suspended', 'Excluded'].includes(row.studentId)));
  const noSeerahAssignment = fixture(true, true);
  assert.equal((await noSeerahAssignment.service.evaluationRoster(noSeerahAssignment.term, 'user')).length, 0);
  assert.equal((await f.service.evaluationRoster(f.term, 'other')).length, 0);
  const { key } = roster[0];
  const input = { key, campaignId: 'campaign', version: 0, action: 'submit', answers: full };
  await assert.rejects(f.service.saveTeacherEvaluation('other', input), /access/);
  await assert.rejects(f.service.saveTeacherEvaluation('user', { ...input, key: JSON.stringify(['teacher', 'Excluded', questions.universalEvaluationProgramId]) }), /access/);
  await assert.rejects(f.service.saveTeacherEvaluation('user', { ...input, key: JSON.stringify(['teacher', 'Arabic Only', questions.universalEvaluationProgramId]) }), /access/);
  await f.service.saveTeacherEvaluation('user', input);
  assert.equal(f.stored().programId, questions.universalEvaluationProgramId);
  assert.equal(f.records.length, 1);
  const report = await f.service.adminEvaluationData('campaign');
  assert.equal(report.rows.filter(row => row.eligible).length, 3);
  assert.equal(report.rows.filter(row => row.eligible && row.status === 'SUBMITTED').length, 1);
});

test('universal evaluations retain legacy responses, adopt a submitted record with its audit history and do not resurrect duplicates', async () => {
  const legacy = [
    { id: 'old-arabic', studentId: 'Learner A', programId: 'arabic', status: 'SUBMITTED', version: 3,
      answers: { ...full, remarks: 'Arabic original' }, submittedAt: new Date('2026-12-18'), updatedAt: new Date('2026-12-18') },
    { id: 'old-seerah', studentId: 'Learner A', programId: 'seerah', status: 'DRAFT', version: 2,
      answers: { ...full, remarks: 'Seerah original draft' }, updatedAt: new Date('2026-12-19') },
  ];
  const f = fixture(false, true, legacy);
  const row = (await f.service.teacherEvaluationData('user')).rows.find(item => item.studentId === 'Learner A');
  assert.equal(row.status, 'SUBMITTED');
  assert.equal(row.answers.remarks, 'Arabic original');
  assert.equal(row.version, 3);
  let report = await f.service.adminEvaluationData('campaign');
  assert.equal(report.rows.filter(item => item.eligible).length, 3);
  assert.equal(report.rows.filter(item => item.priorProgrammeResponse).length, 1);
  assert.equal(report.rows.find(item => item.priorProgrammeResponse).evaluation.answers.remarks, 'Seerah original draft');
  const input = { key: row.key, campaignId: 'campaign', version: 3, action: 'withdraw', answers: full };
  await f.service.saveTeacherEvaluation('user', input);
  assert.equal(f.stored().id, 'old-arabic');
  assert.equal(f.stored().programId, questions.universalEvaluationProgramId);
  assert.equal(f.revisions[0].action, 'unify');
  assert.equal(f.revisions[0].snapshot.previousProgramId, 'arabic');
  assert.equal(f.revisions[0].snapshot.answers.remarks, 'Arabic original');
  assert.equal((await f.service.teacherEvaluationData('user')).rows[0].status, 'WITHDRAWN');
  assert.equal(f.records.length, 2);
  await f.service.saveTeacherEvaluation('user', { ...input, version: 4, action: 'submit', answers: full });
  assert.equal(f.stored().status, 'SUBMITTED');
  assert.equal(f.records.length, 2);
  report = await f.service.adminEvaluationData('campaign');
  assert.equal(report.rows.filter(item => item.eligible && item.status === 'SUBMITTED').length, 1);
  assert.equal(report.rows.find(item => item.priorProgrammeResponse).evaluation.id, 'old-seerah');
});

test('saved unified responses for Arabic-only learners stay accessible to admins as history, not active Seerah work', async () => {
  const f = fixture(false, true, [
    { id: 'prior-unified', studentId: 'Arabic Only', programId: questions.universalEvaluationProgramId, status: 'SUBMITTED',
      answers: { ...full, remarks: 'Previously saved response' }, submittedAt: new Date('2026-12-19'), updatedAt: new Date('2026-12-19') },
    { id: 'seerah-unified', studentId: 'Learner C', programId: questions.universalEvaluationProgramId, status: 'SUBMITTED',
      answers: { ...full, remarks: 'Seerah response' }, submittedAt: new Date('2026-12-19'), updatedAt: new Date('2026-12-19') },
  ]);
  const rows = (await f.service.teacherEvaluationData('user')).rows;
  assert.ok(!rows.some(row => row.studentId === 'Arabic Only'));
  assert.equal(rows.find(row => row.studentId === 'Learner C').answers.remarks, 'Seerah response');
  const report = await f.service.adminEvaluationData('campaign');
  assert.equal(report.rows.filter(row => row.eligible).length, 3);
  const historical = report.rows.find(row => row.studentId === 'Arabic Only');
  assert.equal(historical.eligible, false);
  assert.equal(historical.evaluation.answers.remarks, 'Previously saved response');
  assert.equal(report.rows.filter(row => row.eligible && row.status === 'SUBMITTED').length, 1);
});

test('navigation reminder stays until the first actual eligible submission, not an autosaved draft or opening the page', async () => {
  const f = fixture();
  assert.equal(await f.service.teacherEvaluationNeedsAttention('user'), true);
  assert.equal(await f.service.teacherEvaluationNeedsAttention('other'), false);
  const { key } = (await f.service.teacherEvaluationData('user')).rows[0];
  const input = { key, campaignId: 'campaign', version: 0, action: 'draft', answers: full };
  await f.service.saveTeacherEvaluation('user', input);
  assert.equal(await f.service.teacherEvaluationNeedsAttention('user'), true);
  await f.service.saveTeacherEvaluation('user', { ...input, version: 1, action: 'submit' });
  assert.equal(await f.service.teacherEvaluationNeedsAttention('user'), false);
  await f.service.saveTeacherEvaluation('user', { ...input, version: 2, action: 'withdraw' });
  assert.equal(await f.service.teacherEvaluationNeedsAttention('user'), true);
  f.campaign.status = 'CLOSED';
  assert.equal(await f.service.teacherEvaluationNeedsAttention('user'), false);
  f.campaign.status = 'DRAFT';
  assert.equal(await f.service.teacherEvaluationNeedsAttention('user'), false);
  const noRoster = fixture(true, true);
  assert.equal(await noRoster.service.teacherEvaluationNeedsAttention('user'), false);
});

test('prior Arabic-only submissions do not clear Sir Mehran’s Seerah navigation reminder', async () => {
  const f = fixture(false, true, [
    { id: 'prior-arabic', studentId: 'Arabic Only', programId: questions.universalEvaluationProgramId, status: 'SUBMITTED',
      answers: full, submittedAt: new Date('2026-12-19'), updatedAt: new Date('2026-12-19') },
  ]);
  assert.equal(await f.service.teacherEvaluationNeedsAttention('user'), true);
  const row = (await f.service.teacherEvaluationData('user')).rows[0];
  await f.service.saveTeacherEvaluation('user', { key: row.key, campaignId: 'campaign', version: 0, action: 'submit', answers: full });
  assert.equal(await f.service.teacherEvaluationNeedsAttention('user'), false);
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

test('admin reporting groups deterministically by teacher, programme and student while preserving history', () => {
  const report = load('src/lib/term-evaluations/reporting.ts', { './questionnaire': questions });
  const base = { eligible: true, status: 'PENDING', classes: [], priorProgrammeResponse: false };
  const rows = [
    { ...base, key: 'b-seerah-z', teacherId: 'b', teacherName: 'Teacher B', programId: 'seerah', programme: 'Seerah', studentId: 'z', studentName: 'Learner Z' },
    { ...base, key: 'a-arabic-z', teacherId: 'a', teacherName: 'Teacher A', programId: 'arabic', programme: 'Arabic', studentId: 'z', studentName: 'Learner Z' },
    { ...base, key: 'a-seerah-a', teacherId: 'a', teacherName: 'Teacher A', programId: 'seerah', programme: 'Seerah', studentId: 'a', studentName: 'Learner A', status: 'DRAFT' },
    { ...base, key: 'a-arabic-a', teacherId: 'a', teacherName: 'Teacher A', programId: 'arabic', programme: 'Arabic', studentId: 'a', studentName: 'Learner A', status: 'SUBMITTED' },
    { ...base, key: 'a-history', teacherId: 'a', teacherName: 'Teacher A', programId: 'arabic', programme: 'Arabic', studentId: 'old', studentName: 'A Former Learner', eligible: false, priorProgrammeResponse: true, status: 'SUBMITTED' },
  ];
  const teachers = report.groupEvaluationsByTeacher(rows);
  assert.equal(teachers.map(item => item.id).join(','), 'a,b');
  assert.equal(teachers[0].programmes.map(item => item.name).join(','), 'Arabic,Seerah');
  assert.equal(teachers[0].programmes[0].rows.map(item => item.key).join(','), 'a-arabic-a,a-arabic-z,a-history');
  assert.equal(report.evaluationCounts(teachers[0].rows).expected, 3);
  assert.equal(report.evaluationCounts(teachers[0].rows).submitted, 1);
  const selected = report.groupEvaluationsByTeacher(report.filterEvaluations(rows, { teacher: 'a', programme: 'seerah', status: 'DRAFT' }));
  assert.equal(selected.length, 1);
  assert.equal(selected[0].programmes.length, 1);
  assert.equal(selected[0].programmes[0].rows[0].key, 'a-seerah-a');
  const students = report.groupEvaluationsByStudent(rows);
  const learnerZ = students.find(item => item.id === 'z');
  assert.equal(learnerZ.rows.map(item => item.teacherName + ':' + item.programme).join(','), 'Teacher A:Arabic,Teacher B:Seerah');
  assert.equal(students.flatMap(item => item.rows).length, rows.length);
  assert.equal(teachers.flatMap(item => item.programmes.flatMap(programme => programme.rows)).length, rows.length);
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

test('historical grants only expose the chosen teacher and campaign; general roster unchanged', async () => {
  const { service, term } = fixture(false, false, [], "default", {}, [
    { campaignId: "campaign", teacherId: "teacher", studentId: "Former Learner", programId: "arabic", department:"arabic" },
    { campaignId: "other-campaign", teacherId: "teacher", studentId: "Not this term", programId: "arabic" },
    { campaignId: "campaign", teacherId: "other", studentId: "Another teacher", programId: "arabic" },
    { campaignId: "campaign", teacherId: "teacher", studentId: "Revoked scope", programId: "outside" },
  ]);
  const roster = await service.evaluationRoster(term, "user");
  assert.ok(!roster.some(row => row.studentId === "Former Learner"));
  const teacher = await service.teacherEvaluationData("user", "campaign");
  const row = teacher.rows.find(row => row.studentId === "Former Learner");
  assert.equal(row.status, "PENDING");
  assert.ok(!teacher.rows.some(row => ["Not this term", "Another teacher", "Revoked scope"].includes(row.studentId)));
  await assert.rejects(service.saveTeacherEvaluation("other", {campaignId:"campaign",key:row.key,version:0,action:"submit",answers:full}), /access/);
  await service.saveTeacherEvaluation("user", {campaignId:"campaign",key:row.key,version:0,action:"submit",answers:full});
  assert.equal((await service.teacherEvaluationData("user","campaign")).rows.find(row => row.studentId === "Former Learner").status,"SUBMITTED");
});

test('historical teacher loses edit access when reassigned while saving', async () => {
  const grant = {campaignId:'campaign',teacherId:'teacher',studentId:'Former Learner',programId:'seerah',department:'seerah'};
  const f = fixture(false,false,[],"default",{},[grant]);
  const row = (await f.service.teacherEvaluationData('user','campaign')).rows.find(row=>row.studentId==='Former Learner');
  assert.equal(row.historicalDepartment,'seerah');
  f.beforeLock(()=>{grant.teacherId='replacement'});
  await assert.rejects(f.service.saveTeacherEvaluation('user',{campaignId:'campaign',key:row.key,version:0,action:'submit',answers:full}),/reassigned/);
  assert.equal(f.records.length,0);
  assert.ok(!(await f.service.teacherEvaluationData('user','campaign')).rows.some(row=>row.studentId==='Former Learner'));
});
