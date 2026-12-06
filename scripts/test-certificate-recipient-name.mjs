import * as groupDisplay from "../src/lib/community/certificate-group-display.ts";
import { recognitionDate } from "../src/lib/community/recognition-date.ts";
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import * as jsxRuntime from 'react/jsx-runtime';
const permission = {};
// Read approved identities from the existing permission module rather than duplicating personal data in fixtures.
const permissionSource = fs.readFileSync('src/lib/teacher/recognition-permissions.ts', 'utf8');
const teacherEmail = permissionSource.match(/new Set\(\["([^"]+)"/)[1];
const communicationsEmail = permissionSource.match(/const \w+_CERTIFICATE_EMAIL = "([^"]+)"/)[1];
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/teacher/recognition-permissions.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: permission });
function fixture(recipientName, displayName = 'Registered Name') {
  const award = { recipientName, student: { displayName, userId: 'student', user: { firstName: 'Account', lastName: 'Name' }, parents: [], registrationStudents: [], houseMembership: null }, isPublic: true, revokedAt: null, featuredWeek: '2026-10-19', awardedAt: new Date(), title: 'Mumin of the Week', evidence: 'Helping classmates', certificateCode: 'certificate' };
  const actor = { id: "student", role: "STUDENT", email: "student@example.com" };
  const author = { firstName: "Communications", lastName: "", email: communicationsEmail };
  const Certificate = () => null, Actions = () => null;
  const dependencies = {
    'react/jsx-runtime': jsxRuntime,
    '@/lib/community/recognition-date': { recognitionDate },
    '@/lib/community/certificate-group-display': groupDisplay,
    '@/lib/teacher/recognition-permissions': permission,
    '@/components/dashboard/RecognitionCertificate': { RecognitionCertificate: Certificate },
    '@/components/dashboard/CertificateActions': { CertificateActions: Actions },
    '@/lib/community/recognition-week': { recognitionWeekLabel: () => 'Week of 19 October' },
    'next/navigation': { notFound: () => { throw Error('not found'); }, redirect: () => { throw Error('login'); } },
    '@/lib/auth/session': { getCurrentSession: async () => ({ user: actor }) },
    '@/lib/community/qabilas': { qabilaProfile: () => award.student.houseMembership?.profile ?? null },
    '@/lib/db': { db: { recognitionAward: { findUnique: async () => award }, user: { findUnique: async () => author } } },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/app/certificates/[code]/page.tsx', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, { exports, require: name => { if (!(name in dependencies)) throw Error(name); return dependencies[name]; } });
  return { render: () => exports.default({ params: Promise.resolve({ code: 'certificate' }) }), Certificate, Actions, award, actor, author };
}
function find(tree, type) {
  if (!tree || typeof tree !== 'object') return null;
  if (tree.type === type) return tree;
  const children = tree.props?.children;
  for (const child of Array.isArray(children) ? children : [children]) { const result = find(child, type); if (result) return result; }
  return null;
}
for (const [label, recipientName, displayName, expected] of [
  ['saved certificate name overrides registered name', 'Corrected Name', 'Registered Name', 'Corrected Name'],
  ['registered name is used for older certificates', null, 'Registered Name', 'Registered Name'],
  ['blank certificate name uses registered name', '   ', 'Registered Name', 'Registered Name'],
  ['account name remains the final fallback', null, '', 'Account Name'],
]) test(label, async () => {
  const f = fixture(recipientName, displayName), tree = await f.render();
  assert.equal(find(tree, f.Certificate).props.name, expected);
  assert.equal(find(tree, f.Actions).props.filename, expected + ' Mumin of the Week');
});
test('revoked certificates remain inaccessible', async () => { const f = fixture('Corrected Name'); f.award.revokedAt = new Date(); await assert.rejects(f.render(), /not found/); });

for (const gender of ['Girl', 'Female', 'F', ' female ']) test('girl certificate title and filename: ' + gender, async () => {
  const f = fixture('Corrected Name'); f.award.student.registrationStudents = [{ gender }];
  const tree = await f.render(), certificate = find(tree, f.Certificate).props;
  assert.equal(certificate.title, 'Mumina of the Week');
  assert.equal(certificate.recognition, 'Mumina of the Week');
  assert.equal(certificate.kind, 'girl');
  assert.equal(find(tree, f.Actions).props.filename, 'Corrected Name Mumina of the Week');
});
for (const gender of ['Boy', 'Male', 'M']) test('boy certificate title: ' + gender, async () => {
  const f = fixture('Corrected Name'); f.award.student.registrationStudents = [{ gender }];
  const certificate = find(await f.render(), f.Certificate).props;
  assert.equal(certificate.title, 'Mumin of the Week'); assert.equal(certificate.kind, 'boy');
});
test('gender-specific Qabila provides fallback when registration gender is missing', async () => {
  const f = fixture('Corrected Name'); f.award.student.houseMembership = { profile: { gender: 'GIRLS' } };
  assert.equal(find(await f.render(), f.Certificate).props.title, 'Mumina of the Week');
  f.award.student.registrationStudents = [{ gender: 'Boy' }];
  assert.equal(find(await f.render(), f.Certificate).props.title, 'Mumin of the Week');
});
test('character awards retain their badge description', async () => {
  const f = fixture('Corrected Name'); f.award.student.registrationStudents = [{ gender: 'Girl' }];
  f.award.title = 'The Helper'; f.award.featuredWeek = null;
  const certificate = find(await f.render(), f.Certificate).props;
  assert.equal(certificate.title, 'Certificate of Character'); assert.equal(certificate.recognition, 'The Helper');
});

test("private certificates cannot be viewed by the learner or a parent, but authorized teachers can preview", async () => { const f = fixture("Draft Name"); f.award.isPublic = false; await assert.rejects(f.render(), /not found/); f.actor.role = "PARENT"; await assert.rejects(f.render(), /not found/); f.actor.role = "TEACHER"; f.actor.email = "other@example.com"; await assert.rejects(f.render(), /not found/); f.actor.email = teacherEmail; assert.ok(await f.render()); });

test('both joint recipients and their parents can open the same certificate, but outsiders cannot', async () => {
  const f = fixture(null);
  f.award.secondStudent = { displayName: 'Sibling Name', userId: 'sibling', user: { firstName: 'Sibling' }, parents: [{ parent: { userId: 'sibling-parent' } }] };
  f.award.certificateKind = 'girl';
  for (const id of ['student', 'sibling', 'sibling-parent']) {
    f.actor.id = id; f.actor.role = id.endsWith('parent') ? 'PARENT' : 'STUDENT';
    const tree = await f.render();
    assert.equal(find(tree, f.Certificate).props.name, 'Our weekly achievers');
    assert.equal(find(tree, f.Certificate).props.title, 'Mumins of the Week');
    assert.equal(find(tree, f.Certificate).props.recognition, 'Mumins of the Week');
    assert.equal(find(tree, f.Actions).props.filename, 'Our weekly achievers Mumins of the Week');
  }
  f.actor.id = 'outsider'; await assert.rejects(f.render(), /not found/);
  f.actor.id = 'sibling'; f.award.isPublic = false; await assert.rejects(f.render(), /not found/);
});
test('explicit boys artwork works for a shared certificate', async () => {
  const f = fixture('Learner One & Learner Two'); f.award.certificateKind = 'boy';
  const certificate = find(await f.render(), f.Certificate).props;
  assert.equal(certificate.kind, 'boy'); assert.equal(certificate.title, 'Mumin of the Week');
});

for (const [gender, title] of [['Girl', 'Mumins of the Week'], ['Boy', 'Mumins of the Week']]) {
  test(`two ${gender} recipients use the plural title and filename automatically`, async () => {
    const f = fixture('Sibling One & Sibling Two');
    f.award.student.registrationStudents = [{ gender }];
    f.award.secondStudent = { ...f.award.student, userId: 'second-child' };
    const tree = await f.render();
    assert.equal(find(tree, f.Certificate).props.title, title);
    assert.equal(find(tree, f.Certificate).props.recognition, title);
    assert.equal(find(tree, f.Actions).props.filename, 'Our weekly achievers ' + title);
  });
}

test('Communications staff can preview a private child certificate and the printed signatory is Sister Saba', async () => {
  const f = fixture('Learner Example'); f.award.badgeKey = 'MUMIN_OF_WEEK'; f.award.isPublic = false; f.award.awardedByUserId = 'communications';
  Object.assign(f.actor, { id: 'communications', role: 'COMMUNICATIONS', email: communicationsEmail, status: 'ACTIVE' });
  assert.equal(find(await f.render(), f.Certificate).props.teacher, 'Sister Saba');
  f.actor.status = 'SUSPENDED'; await assert.rejects(f.render(), /not found/);
  f.actor.status = 'ACTIVE'; f.actor.email = 'other@example.com'; await assert.rejects(f.render(), /not found/);
  f.actor.email = communicationsEmail; f.award.badgeKey = 'HELPER'; await assert.rejects(f.render(), /not found/);
});

test('backdated certificate prints its selected award week rather than the upload date', async () => {
 const f = fixture('Learner');
 f.award.awardedAt = new Date('2026-12-06T12:00:00Z');
 const tree = await f.render();
 assert.equal(find(tree, f.Certificate).props.date, '19 October 2026');
});

test('all group recipients and their parents can open the shared plural certificate, but outsiders cannot', async()=>{
 const f=fixture(null); f.award.badgeKey='MUMIN_OF_WEEK'; f.award.certificateKind='boy';
 f.award.secondStudent={...f.award.student,displayName:'Learner Two',userId:'second'};
 f.award.additionalRecipients=[{student:{...f.award.student,displayName:'Learner Three',userId:'third',parents:[{parent:{userId:'third-parent'}}]}}];
 for (const id of ['student','second','third','third-parent']) {
  f.actor.id=id; f.actor.role=id.endsWith('parent')?'PARENT':'STUDENT';
  const certificate=find(await f.render(),f.Certificate).props;
  assert.equal(certificate.title,'Mumins of the Week');
  assert.equal(certificate.name,'Our weekly achievers');
 }
 f.actor.id='outsider'; await assert.rejects(f.render(),/not found/);
 f.actor.id='third'; f.award.isPublic=false; await assert.rejects(f.render(),/not found/);
});

test('existing groups show an editable collective heading with an alphabetical compact roster', async()=>{
 const f=fixture('Learner Z & Learner A & Learner M');
 f.award.secondStudent={...f.award.student,userId:'second'};
 f.award.additionalRecipients=[{student:{...f.award.student,userId:'third'}}];
 f.award.certificateKind='girl'; f.award.groupName='Badr Class';
 const props=find(await f.render(),f.Certificate).props;
 assert.equal(props.title,'Mumins of the Week');
 assert.equal(props.recognition,'Mumins of the Week');
 assert.equal(props.name,'Badr Class');
 assert.deepEqual(Array.from(props.recipientNames),['Learner A','Learner M','Learner Z']);
 assert.equal(props.qabila,undefined);
});
