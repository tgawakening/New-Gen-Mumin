import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { File } from 'node:buffer';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
function load(file, deps) {
  if (file.endsWith('upload-receipt.ts')) deps = { ...deps, './upload-policy': load('src/lib/homework/upload-policy.ts', {}) };
  const extra = {
    './upload-policy': () => load('src/lib/homework/upload-policy.ts', {}),
    '@/lib/homework/upload-policy': () => load('src/lib/homework/upload-policy.ts', {}),
    './upload-receipt': () => load('src/lib/homework/upload-receipt.ts', {}),
    '@/components/dashboard/HomeworkWorkflowForm': () => load('src/components/dashboard/HomeworkWorkflowForm.tsx', {}),
  };
  const originalDeps = deps;
  deps = new Proxy(originalDeps, { has: (target, key) => key in target || key in extra, get: (target, key) => key in target ? target[key] : extra[key]?.() });
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, { exports, Date, Intl, URL, URLSearchParams, File, Buffer, process, console, require: name => name === 'server-only' ? {} : name in deps ? deps[name] : require(name) });
  return exports;
}
const attachments = load('src/lib/homework/attachments.ts', {});
const submissionFields = load('src/components/dashboard/family/HomeworkSubmissionFields.tsx', {});
const submittedFiles = load('src/components/dashboard/family/HomeworkSubmittedFiles.tsx', { '@/lib/homework/attachments': attachments });
const wrapper = ({ children }) => React.createElement('section', null, children);
const link = ({ children, href }) => React.createElement('a', { href }, children);
const task = (id, programTitle) => ({ id, title: `${id} homework`, programTitle, instructions: 'Read and answer clearly', teacherName: 'Teacher', dueDate: new Date('2026-12-01'), dueDateLabel: '1 December', weekLabel: 'Week 1', attachments: [{ id: 'file', name: 'Worksheet.pdf', url: 'https://example.com/work.pdf' }], resourceLinks: [], feedback: null, score: null, submissionTiming: 'Not submitted', familyNote: null });
function pageFixture(role = 'STUDENT', { locked = false, submissions = [] } = {}) {
  const child = { id: 'child', name: 'Learner', accessLocked: locked, assignments: [task('older', 'Arabic'), task('newest', 'Seerah')] };
  const reads = [];
  const deps = {
    'next/link': { default: link }, 'next/navigation': { redirect: url => { throw Object.assign(Error(url), {digest:'NEXT_REDIRECT;replace;'+url+';307;'}); } },
    '@/lib/auth/session': { getCurrentSession: async () => ({ user: { id: 'actor', role } }), getDashboardHome: () => '/wrong-role' },
    '@/lib/dashboard/family': { getStudentDashboardData: async () => ({ child }), getParentDashboardData: async () => ({ children: [child], pendingReason: null }) },
    '@/lib/dashboard/family-nav': { getStudentNavItems: () => [], getParentNavItems: () => [] },
    '@/components/dashboard/family/FamilyDashboardFrame': { FamilyDashboardFrame: wrapper, SectionCard: wrapper, ChildSelector: () => null },
    '@/components/dashboard/family/HomeworkSubmissionFields': submissionFields,
    '@/components/dashboard/HomeworkStatus': { HomeworkStatus: ({ status }) => React.createElement('span', null, status) },
    '@/components/dashboard/FormSubmitButton': { FormSubmitButton: ({ children }) => React.createElement('button', null, children) },
    '@/components/dashboard/ActionToast': { ActionToast: () => null },
    '@/lib/homework/student-action': { submitStudentHomework: async () => {}, submitParentHomework: async () => {} },
    '@/lib/homework/parent-review': { markHomeworkReviewed: async () => {} },
    '@/lib/homework/timing': { homeworkTiming: () => 'Not submitted' },
    '@/lib/homework/attachments': attachments,
    '@/components/dashboard/family/HomeworkSubmittedFiles': submittedFiles,
    '@/lib/db': { db: { assignment: { findMany: async () => { reads.push('assignments'); return [{ id: 'newest' }, { id: 'older' }]; } }, assignmentSubmission: { findMany: async () => submissions }, notification: { findMany: async () => [{ id: 'alert', href: '/parent/homework?child=child&task=newest' }] } } },
  };
  const file = role === 'PARENT' ? 'src/app/parent/homework/page.tsx' : 'src/app/student/homework/page.tsx';
  const Page = load(file, deps).default;
  return { child, reads, render: async params => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params || {}) })) };
}
test('student homework has a dedicated submission form, newest first and programme filters', async () => {
  const f = pageFixture(); const html = await f.render();
  assert.ok(html.indexOf('newest homework') < html.indexOf('older homework'));
  assert.match(html, /Homework programmes/); assert.match(html, /Submit homework/); assert.match(html, /Worksheet.pdf/); assert.match(html, /name="assignmentId"/);
  const linked = await f.render({ task: 'newest' }); assert.match(linked, /id="homework-newest" open/); assert.doesNotMatch(linked, /older homework/);
});
test('parents open the exact homework with linked-child submission and review controls', async () => {
  const html = await pageFixture('PARENT').render({ task: 'newest' });
  assert.match(html, /id="homework-newest" open/); assert.match(html, /Mark reviewed/); assert.match(html, /notificationIds/); assert.match(html, /Worksheet.pdf/); assert.match(html, /name="submissionText"/); assert.match(html, /name="childId" value="child"/); assert.match(html, /Submit homework/);
});
test('locked student portals do not expose assignment instructions, attachments or submission forms', async () => {
  const f = pageFixture('STUDENT', { locked: true }); const html = await f.render(); assert.doesNotMatch(html, /Worksheet.pdf|name="assignmentId"|Read and answer clearly/); assert.equal(f.reads.length, 0);
});
test('homework review updates only the signed-in parent own homework alerts', async () => {
  const updates = [];
  const service = load('src/lib/homework/parent-review.ts', { 'next/cache': { revalidatePath: () => {} }, '@/lib/auth/session': { getCurrentSession: async () => ({ user: { id: 'parent', role: 'PARENT' } }) }, '@/lib/db': { db: { notification: { updateMany: async query => updates.push(query) } } } });
  const form = new FormData(); form.set('notificationIds', '["alert"]'); await service.markHomeworkReviewed(form);
  assert.equal(updates[0].where.userId, 'parent'); assert.equal(updates[0].where.href.startsWith, '/parent/homework?'); assert.equal(updates[0].where.id.in[0], 'alert');
});
test('red homework navigation ignores deleted, future and hidden module tasks and stays persistent', async () => {
  const payload = load('src/lib/genm/published-content.ts', {}), timing = load('src/lib/homework/timing.ts', {});
  const rows = ['visible', 'future', 'hidden', 'deleted'].map(id => ({ id, title: 'Homework is live', body: 'Read', href: `/parent/homework?child=child&task=${id}` }));
  const queries = [];
  const service = load('src/lib/notifications/navigation.ts', { '@/lib/db': { db: { notification: { findMany: async query => { queries.push(query); return rows; } }, assignment: { findMany: async () => ['visible', 'future', 'hidden'].map(id => ({ id, programId: 'seerah', instructions: payload.buildTaskPayload({ title: 'Read', instructions: 'Read', launchAt: id === 'future' ? '2099-01-01T00:00:00Z' : null, termId: id }) })) } } }, '@/lib/genm/published-content': payload, '@/lib/homework/timing': timing, '@/lib/curriculum/handover': { loadModuleSharing: async () => ({}), moduleIsShared: (_sharing, _program, module) => module !== 'hidden' } });
  const [item] = await service.getNavigationActivity('parent', [{ label: 'Homework & Tasks', href: '/parent/homework?child=child' }]);
  assert.equal(item.activity.count, 1); assert.equal(item.activity.ids[0], 'visible'); assert.equal(item.activity.persistent, true); assert.equal(queries[1].where.href.startsWith, '/parent/homework?child=child&');
});
function actionFixture({ locked = false, allowed = true, role = "STUDENT", childId = "child", file = false, failUpload = false, fileCount = 0, failAt = 0 } = {}) {
  const saved = [], points = [], afters = [], uploads = [];
  const service = load('src/lib/homework/student-action.ts', { 'next/server': { after: fn => afters.push(fn) }, 'next/cache': { revalidatePath: () => {} }, 'next/navigation': { redirect: url => { throw Object.assign(Error(url), {digest:'NEXT_REDIRECT;replace;'+url+';307;'}); } }, '@/lib/auth/session': { getCurrentSession: async () => ({ user: { id: role === 'PARENT' ? 'parent' : 'student', role } }) }, '@/lib/dashboard/family': { getStudentDashboardData: async () => ({ child: { id: 'child', accessLocked: locked, assignments: allowed ? [{ id: 'task' }] : [] } }), getParentDashboardData: async () => ({ children: [{ id: 'child', accessLocked: locked, assignments: allowed ? [{ id: 'task' }] : [] }] }) }, '@/lib/db': { db: { notification: { updateMany: async () => ({ count: 1 }) }, assignment: { findUnique: async () => ({ id: 'task', title: 'Read', programId: 'program', program: { title: 'Seerah' } }) }, studentProfile: { findUnique: async () => ({ id: 'child', user: { firstName: 'Learner' } }) }, enrollment: { findFirst: async () => ({ id: 'enrollment' }) } } }, '@/lib/google-drive/materials': { uploadStudentSubmissionFile: async input => { uploads.push(input); if (failUpload || uploads.length === failAt) throw Error('Upload failed'); return { webViewLink: `https://example.com/submitted-work/${uploads.length}` }; } }, '@/lib/homework/submission': { saveHomeworkSubmission: async input => { saved.push(input); return { id: 'submission' }; } }, '@/lib/community/point-awards': { HOUSE_POINT_RULES: { HOMEWORK_SUBMITTED: { points: 10, label: 'Homework submitted' } }, awardHousePointsOnce: async input => points.push(input) }, '@/lib/homework/notifications': { deliverHomeworkNotifications: async () => {} } });
  const form = new FormData(); form.set('assignmentId', 'task'); form.set('submissionText', 'My completed work'); form.set('childId', childId); if (file) { form.set('submissionText', ''); form.set('submissionFile', new File(['My work'], 'homework.txt', { type: 'text/plain' })); }
  if (fileCount) form.set("submissionText", "");
  for (let i = 0; i < fileCount; i++) form.append("submissionFile", new File(["Part"], `part-${i + 1}.txt`, { type: "text/plain" }));
  return { form, saved, points, afters, uploads, submit: () => role === "PARENT" ? service.submitParentHomework(form) : service.submitStudentHomework(form) };
}
test('student submission saves their own answer, credits once and redirects to the exact homework', async () => {
  const f = actionFixture(); await assert.rejects(f.submit(), /\/student\/homework\?task=task&submitted=1/); assert.equal(f.saved[0].studentId, 'child'); assert.equal(f.saved[0].submissionText, 'My completed work'); await Promise.all(f.afters.map(fn => fn())); assert.equal(f.points[0].points, 10); assert.equal(f.points[0].sourceId, 'task'); assert.equal(f.afters.length, 1);
});
test('forged hidden assignments and locked accounts cannot submit or award points', async () => {
  for (const options of [{ locked: true }, { allowed: false }]) { const f = actionFixture(options); await assert.rejects(f.submit()); assert.equal(f.saved.length, 0); assert.equal(f.points.length, 0); }
});

test("parents submit only for their linked child, preserving child ownership, points and teacher alerts", async () => { const f = actionFixture({ role: "PARENT" }); await assert.rejects(f.submit(), /\/parent\/homework\?child=child&task=task&submitted=1/); assert.equal(f.saved[0].studentId, "child"); await Promise.all(f.afters.map(fn => fn())); assert.equal(f.points[0].studentId, "child"); assert.equal(f.afters.length, 1); });
test("parents cannot submit for another family, a locked child or an unavailable assignment", async () => { for (const options of [{ childId: "foreign-child" }, { locked: true }, { allowed: false }]) { const f = actionFixture({ role: "PARENT", ...options }); await assert.rejects(f.submit()); assert.equal(f.saved.length, 0); assert.equal(f.points.length, 0); } });

test("parents can upload completed work to the linked child student folder without a typed answer", async () => { const f = actionFixture({ role: "PARENT", file: true }); await assert.rejects(f.submit(), /submitted=1/); assert.equal(f.uploads[0].studentId, "child"); assert.equal(f.uploads[0].assignmentId, "task"); assert.equal(f.saved[0].attachmentFiles[0].url, "https://example.com/submitted-work/1"); assert.equal(f.saved[0].submissionText, ""); });
test("failed parent uploads return to that child task without changing submissions or points", async () => { const f = actionFixture({ role: "PARENT", file: true, failUpload: true }); await assert.rejects(f.submit(), /\/parent\/homework\?child=child&task=task&error=save/); assert.equal(f.saved.length, 0); assert.equal(f.points.length, 0); });

test("both portals upload multiple parts to the same homework", async () => {
  for (const role of ["PARENT", "STUDENT"]) {
    const f = actionFixture({ role, fileCount: 2 });
    await assert.rejects(f.submit(), /submitted=1/);
    assert.equal(f.uploads.length, 2);
    assert.deepEqual(Array.from(f.saved[0].attachmentFiles, file => file.name), ["part-1.txt", "part-2.txt"]);
    assert.equal(f.saved[0].attachmentFiles[1].url, "https://example.com/submitted-work/2");
    await Promise.all(f.afters.map(fn => fn())); assert.equal(f.points.length, 1);
  }
});
test("a failed second upload does not save an incomplete file list or award points", async () => {
  const f = actionFixture({ role: "PARENT", fileCount: 2, failAt: 2 });
  await assert.rejects(f.submit(), /error=save/);
  assert.equal(f.uploads.length, 2); assert.equal(f.saved.length, 0); assert.equal(f.points.length, 0);
});
test("oversized file batches are rejected before uploading", async () => {
  const f = actionFixture({ fileCount: 11 });
  await assert.rejects(f.submit(), /error=save/);
  assert.equal(f.uploads.length, 0); assert.equal(f.saved.length, 0);
});
test("submitted files display together and unsafe links are excluded", () => {
  const html = renderToStaticMarkup(React.createElement(submittedFiles.HomeworkSubmittedFiles, { submission: {
    attachmentUrl: "https://example.com/old", attachmentFiles: [{ name: "Part two.pdf", url: "https://example.com/new" }, { name: "Unsafe", url: "javascript:alert(1)" }]
  } }));
  assert.match(html, /Submitted files \(2\)/); assert.match(html, /https:\/\/example.com\/old/); assert.match(html, /Part two.pdf/); assert.doesNotMatch(html, /javascript:|Unsafe/);
});

test("each homework keeps its own submission section and files in both family portals", async () => {
  for (const role of ["PARENT", "STUDENT"]) {
    const html = await pageFixture(role, { submissions: [{
      id: "submission", assignmentId: "newest", attachmentUrl: "https://example.com/one", attachmentFiles: [{ name: "Part one.pdf", url: "https://example.com/one" }, { name: "Part two.pdf", url: "https://example.com/two" }], submittedAt: new Date(), submissionText: "", score: null, feedback: null
    }] }).render();
    assert.equal((html.match(/name="assignmentId"/g) || []).length, 2);
    assert.match(html, /Submitted files \(2\)/);
    const olderSection = html.split('id="homework-older"')[1];
    assert.doesNotMatch(olderSection, /Part one.pdf|Part two.pdf/);
  }
});
test("the file picker supports selecting several files and explains that earlier uploads are kept", () => {
  const fields = load('src/components/dashboard/family/HomeworkSubmissionFields.tsx', {}).HomeworkSubmissionFields;
  const html = renderToStaticMarkup(React.createElement(fields, { hasAttachment: true }));
  assert.match(html, /type="file" multiple/);
  assert.match(html, /New files are added to your existing submission/);
  assert.doesNotMatch(html, /required=""/);
});

test('enhanced validation errors return inline without saving or redirecting away from the form',async()=>{
 const f=actionFixture({allowed:false});f.form.set('_enhanced','1');
 const result=await f.submit();assert.match(result.error,/not available/);assert.equal(f.saved.length,0);assert.equal(f.form.get('submissionText'),'My completed work');
});
test('a valid staged upload saves without sending the binary through the server action again',async()=>{
 process.env.AUTH_SESSION_SECRET='fixture-only-secret-not-production';
 const receipts=load('src/lib/homework/upload-receipt.ts',{}),f=actionFixture();
 f.form.set('uploadReceipt',receipts.signHomeworkUpload({userId:'student',kind:'student',programId:'program',studentId:'child',assignmentId:'task'},{id:'stored',name:'Recitation.mp3',url:'https://example.com/stored',mimeType:'audio/mpeg',size:10}));
 await assert.rejects(f.submit(),/submitted=1/);assert.equal(f.uploads.length,0);assert.equal(f.saved[0].attachmentFiles[0].name,'Recitation.mp3');
});
