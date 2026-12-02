const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(path, deps = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: id => id in deps ? deps[id] : require(id), Date, Intl, URL, Set });
  return exports;
}
const months = load('src/lib/community/tracker-month.ts');
const attachments = load('src/lib/homework/attachments.ts');
test('tracker months end at Pakistan midnight, including leap years and December rollover', () => {
  assert.equal(months.trackerMonthWindow('2026-12').closesAt.toISOString(), '2026-12-31T18:59:59.999Z');
  assert.equal(months.trackerMonthWindow('2024-02').closesAt.toISOString(), '2024-02-29T18:59:59.999Z');
  assert.equal(months.currentTrackerMonth(new Date('2026-11-30T19:00:00Z')), '2026-12');
  for (const invalid of ['2026-00', '2026-13', '26-12', '0000-01']) assert.throws(() => months.trackerMonthWindow(invalid));
});
function trackerFixture({ current = false, previous = true } = {}) {
  const created = []; let locks = 0;
  const rows = previous ? [{ id: 'november', title: 'Approved checklist', description: '__SUNNAH_TRACKER__:{}', closesAt: new Date('2026-11-30T18:59:59.999Z'), basePoints: 5, questions: [{ prompt: 'Approved task', type: 'TRUE_FALSE', points: 10, sortOrder: 1, answerKey: { answer: 'true' }, meta: { sunnahTask: true } }] }] : [];
  if (current) rows.unshift({ closesAt: new Date('2026-12-31T18:59:59.999Z') });
  const tx = { $queryRaw: async () => { locks++; return [{ id: 'program' }]; }, mission: { findMany: async ({ where }) => { assert.equal(where.status, 'PUBLISHED'); assert.equal(where.kind, 'DAILY'); return rows; }, create: async ({ data }) => { created.push(data); rows.unshift(data); } } };
  const { ensureCurrentSunnahTrackers } = load('src/lib/community/tracker-rollover.ts', { 'server-only': {}, '@/lib/db': { db: { $transaction: async fn => fn(tx) } }, './tracker-month': months });
  return { run: () => ensureCurrentSunnahTrackers(['program', 'program'], new Date('2026-12-02T12:00:00Z')), created, locks: () => locks };
}
test('December reuses published questions once, without copying submissions or points', async () => {
  const f = trackerFixture(); await f.run(); await f.run(); assert.equal(f.created.length, 1); assert.equal(f.locks(), 2);
  assert.equal(f.created[0].opensAt.toISOString(), '2026-11-30T19:00:00.000Z'); assert.equal(f.created[0].questions.create[0].prompt, 'Approved task'); assert.equal(f.created[0].attempts, undefined);
});
test('current trackers and programmes without published templates are left alone', async () => {
  for (const setup of [{ current: true }, { previous: false }]) { const f = trackerFixture(setup); await f.run(); assert.equal(f.created.length, 0); }
});
function submissionFixture({ reviewed = false, legacy = false } = {}) {
  let row = { id: 'submission', submissionText: 'Answer', attachmentUrl: 'https://drive.test/one', attachmentFiles: legacy ? null : [{ name: 'One', url: 'https://drive.test/one' }, { name: 'Two', url: 'https://drive.test/two' }], status: reviewed ? 'REVIEWED' : 'SUBMITTED', score: null, grade: null, feedback: null, submittedAt: new Date('2026-11-20T12:00:00Z') };
  const tx = { $queryRaw: async () => [], assignmentSubmission: { findFirst: async () => row, update: async ({ data }) => (row = { ...row, ...data, updatedAt: new Date() }) }, billingEmailJob: { upsert: async () => {} } };
  const { saveHomeworkSubmission } = load('src/lib/homework/submission.ts', { 'server-only': {}, '@/lib/db': { db: { $transaction: async fn => fn(tx) } }, '@/lib/homework/attachments': attachments });
  return { run: (changes = {}) => saveHomeworkSubmission({ assignmentId: 'task', studentId: 'child', enrollmentId: 'enrollment', submissionText: 'Answer', removeAttachmentUrls: ['https://drive.test/one'], ...changes }), row: () => row };
}
test('removing a saved file retains other files and original submission time', async () => {
  const f = submissionFixture(); const saved = await f.run(); assert.equal(saved.attachmentUrl, 'https://drive.test/two'); assert.equal(saved.attachmentFiles.length, 1); assert.equal(saved.submittedAt.toISOString(), '2026-11-20T12:00:00.000Z');
});
test('legacy single file can be detached with an answer; empty and reviewed submissions are protected', async () => {
  const f = submissionFixture({ legacy: true }); assert.equal((await f.run()).attachmentUrl, null);
  await assert.rejects(submissionFixture({ legacy: true }).run({ submissionText: '' }), /answer or upload/);
  await assert.rejects(submissionFixture({ reviewed: true }).run(), /reviewed/);
  await assert.rejects(submissionFixture().run({ removeAttachmentUrls: ['https://other.test/file'] }), /changed/);
});
test('existing signed join GET links go to confirmation without awarding points', async () => {
  const api = load('src/app/api/live-classes/[scheduleId]/join/route.ts', { 'next/server': { NextResponse: { redirect: (url, status) => ({ url: String(url), status }) } }, '@/lib/auth/session': {}, '@/lib/db': {}, '@/lib/live-classes/shared-join': {}, '@/lib/live-classes/portal-join': {} });
  const result = await api.GET({ url: 'https://genmumin.com/api/live-classes/class/join?student=child&signature=old' }, { params: Promise.resolve({ scheduleId: 'class' }) });
  assert.equal(result.url, 'https://genmumin.com/join/class'); assert.equal(result.status, 303);
});
