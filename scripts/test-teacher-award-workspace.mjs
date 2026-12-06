import * as groupDisplay from "../src/lib/community/certificate-group-display.ts";
import * as recognitionDates from "../src/lib/community/recognition-date.ts";
import * as recipientSelection from "../src/lib/community/weekly-certificate-recipients.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";

function load(path, dependencies) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInNewContext(code, { exports, require: name => {
    if (name === "react/jsx-runtime") return jsx;
    if (name === "react") return React;
    if (!(name in dependencies)) throw Error(`Unmocked dependency: ${name}`);
    return dependencies[name];
  } });
  return exports;
}
const icon = () => null;
const permissionSource = fs.readFileSync('src/lib/teacher/recognition-permissions.ts','utf8');
const teacherEmails = JSON.parse(permissionSource.match(/new Set\((\[[^;]+\])\)/)[1]);
const teacherEmail = teacherEmails[0];
const communicationsEmail = permissionSource.match(/const \w+_CERTIFICATE_EMAIL = "([^"]+)"/)[1];
const { WeeklyCertificateRecipients } = load('src/components/dashboard/teacher/WeeklyCertificateRecipients.tsx', {});
const { TeacherRewardWorkspaceTabs } = load("src/components/dashboard/teacher/TeacherRewardWorkspaceTabs.tsx", {
  "next/link": { default: ({ children, ...props }) => React.createElement("a", props, children) },
  "lucide-react": { Award: icon, HeartHandshake: icon, Sparkles: icon },
});
test("badges are first and weekly certificates have their own active tab", () => {
  const html = renderToStaticMarkup(React.createElement(TeacherRewardWorkspaceTabs, { active: "certificate", canAwardCertificates: true }));
  assert.ok(html.indexOf("Award badges") < html.indexOf("Mumin of the Week"));
  assert.match(html, /href="\/teacher\/recognition\?tab=certificate" aria-current="page"/);
  assert.equal((html.match(/aria-current="page"/g) || []).length, 1);
});
const { AwardBadgeForm } = load("src/components/dashboard/teacher/AwardBadgeForm.tsx", {
  "@/components/dashboard/FormSubmitButton": { FormSubmitButton: ({ children }) => React.createElement("button", { type: "submit" }, children) },
});
const students = [{ id: "one", name: "Learner One" }, { id: "two", name: "Learner Two" }];
const badges = [{ key: "HELPER", title: "The Helper", description: "Helps classmates patiently." }, { key: "HOUSE_BUILDER", title: "Qabila Builder", description: "Supports another Qabila." }];
function form(initialBadge, roster = students) {
  return renderToStaticMarkup(React.createElement(AwardBadgeForm, { action: "/test-award", students: roster, badges, bonuses: { HELPER: 10 }, initialBadge }));
}
test("badge links preselect the badge and explain it without unrelated fields", () => {
  const html = form("HELPER");
  assert.match(html, /value="HELPER" selected=""/);
  assert.match(html, /Helps classmates patiently/);
  assert.doesNotMatch(html, /name="beneficiaryStudentId"/);
  assert.match(html, /minLength="12" maxLength="500"/);
});
test("cross-Qabila badge asks for a required beneficiary", () => {
  assert.match(form("HOUSE_BUILDER"), /name="beneficiaryStudentId" required=""/);
});
test("unassigned teachers see an explanation instead of an unusable form", () => {
  const html = form("HELPER", []);
  assert.match(html, /No students are assigned/);
  assert.doesNotMatch(html, /<form/);
});

async function workspace(params = {}, email = teacherEmail, role = "TEACHER", status = "ACTIVE", history = []) {
  const AwardForm = () => null;
  let writes = 0; const inputs = []; const updates = []; let dashboardReads = 0;
  const actor = { id: "teacher", role, email, status };
  let certificateStudents = [...students.map(student => ({ ...student, gender: "Girl" })), { id: "extra", name: "Learner Extra", gender: "Girl" }];
  const definition = [{ key: "MUMIN_OF_WEEK", title: "Mumin of the Week" }, ...badges];
  const { default: Page } = load("src/app/teacher/recognition/page.tsx", {
    "@/components/dashboard/teacher/WeeklyCertificateRecipients": { WeeklyCertificateRecipients },
    "@/lib/community/weekly-certificate-recipients": recipientSelection,
    "@/lib/community/recognition-date": recognitionDates,
    "@/lib/community/certificate-group-display": groupDisplay,
    "@/components/dashboard/teacher/CertificatePublication": { CertificatePublicField: icon, CertificatePublicationControl: icon, HideWeeklyCertificates: icon },
    "@/lib/community/certificate-publication": { setCertificatePublication: async () => {} },
    "@/app/teacher/certificate-actions": { refreshCertificatePortals: async () => {} },
    "@/components/dashboard/communications/CommunicationsCertificateFrame": { CommunicationsCertificateFrame: icon },
    "@/lib/teacher/weekly-certificate-students": { getWeeklyCertificateStudents: async () => certificateStudents },
    "@/lib/community/qabilas": { qabilaProfile: () => null },
    "@/lib/teacher/recognition-permissions": load("src/lib/teacher/recognition-permissions.ts", {}),
    "@/components/dashboard/teacher/AwardBadgeForm": { AwardBadgeForm: AwardForm },
    "@/components/dashboard/teacher/RosterAwards": { RosterAwards: icon },
    "@/components/dashboard/teacher/TeacherBadgeOverview": { TeacherBadgeOverview: icon },
    "@/components/dashboard/teacher/RecognitionWeekSelector": { RecognitionWeekSelector: icon },
    "@/lib/community/recognition-week": { currentRecognitionWeek: () => "2026-10-19", validRecognitionWeek: () => true, recognitionWeekLabel: value => value },
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": { redirect: url => { throw Error(url); } },
    "lucide-react": { Award: icon, CalendarDays: icon, FileText: icon, Trash2: icon },
    "@/components/dashboard/ActionToast": { ActionToast: icon },
    "@/components/dashboard/FormSubmitButton": { FormSubmitButton: icon },
    "@/components/dashboard/teacher/TeacherDashboardFrame": { TeacherDashboardFrame: icon, TeacherMetricGrid: icon, TeacherSection: icon },
    "@/components/dashboard/teacher/TeacherRewardWorkspaceTabs": { TeacherRewardWorkspaceTabs: icon },
    "@/lib/auth/session": { getCurrentSession: async () => ({ user: actor }), getDashboardHome: () => "/" },
    "@/lib/community/recognition-points": { BADGE_POINT_BONUSES: { MUMIN_OF_WEEK: 150, HELPER: 10 } },
    "@/lib/community/recognition": { CHARACTER_BADGES: definition, awardRecognition: async input => { writes++; inputs.push(input); return { certificateCode: "code" }; } },
    "@/lib/community/point-awards": { pointDayKey: () => "2026-10-25" },
    "@/lib/teacher/dashboard": { getTeacherDashboardData: async () => { dashboardReads++; return { rosters: [{ students }] }; } },
    "@/lib/teacher/nav": { getTeacherNavItems: () => [] },
    "@/lib/db": { db: { recognitionAward: { findMany: async () => history, findUnique: async ({where}) => history.find(award=>award.id===where.id), update: async ({where,data}) => {updates.push({where,data}); return {...history.find(award=>award.id===where.id),...data};} } } },
  });
  const tree = await Page({ searchParams: Promise.resolve(params) });
  function find(node) {
    if (!node || typeof node !== "object") return null;
    if (node.type === AwardForm || node.type === "form" && (params.tab === "certificate" || role === "COMMUNICATIONS")) return node;
    for (const child of [node.props?.children].flat(Infinity)) { const result = find(child); if (result) return result; }
    return null;
  }
  return { form: find(tree), tree, inputs, updates, actor, setCertificateStudents: value => { certificateStudents = value; }, dashboardReads: () => dashboardReads, writes: () => writes };
}
function payload(patch) {
  const data = new FormData();
  for (const [key, value] of Object.entries({ studentId: "one", badgeKey: "HELPER", evidence: "Helped a classmate patiently.", ...patch })) data.set(key, value);
  return data;
}
test("badge form is the default and certificate tab hides it", async () => {
  assert.ok((await workspace()).form);
  assert.equal((await workspace({ tab: "certificate" })).form.type, "form");
});
test("award action rejects students outside the teacher roster before writing", async () => {
  const page = await workspace();
  await assert.rejects(page.form.props.action(payload({ studentId: "outsider" })), /error=/);
  assert.equal(page.writes(), 0);
});
test("weekly badge cannot be forged through the ordinary badge form", async () => {
  const page = await workspace();
  await assert.rejects(page.form.props.action(payload({ badgeKey: "MUMIN_OF_WEEK" })), /error=/);
  assert.equal(page.writes(), 0);
});
test("cross-Qabila awards reject missing beneficiaries before writing", async () => {
  const page = await workspace();
  await assert.rejects(page.form.props.action(payload({ badgeKey: "HOUSE_BUILDER" })), /error=/);
  assert.equal(page.writes(), 0);
});
test("ordinary teachers keep badge and point tabs without weekly certificate tabs", () => {
  const html = renderToStaticMarkup(React.createElement(TeacherRewardWorkspaceTabs, { active: "recognition" }));
  assert.match(html, /Award badges/);
  assert.match(html, /Live House Points/);
  assert.doesNotMatch(html, /Mumin of the Week|Mum of the Week/);
});
test("ordinary teachers cannot open the weekly certificate form", async () => {
  await assert.rejects(workspace({ tab: "certificate" }, "other@example.test"), /Weekly/);
});
test("forged weekly certificate submissions are blocked server-side", async () => {
  const page = await workspace({}, "other@example.test");
  await assert.rejects(page.form.props.action(payload({ awardKind: "certificate", badgeKey: "MUMIN_OF_WEEK", featuredWeek: "2026-10-19" })), /permission/);
  assert.equal(page.writes(), 0);
});

test('joint form rejects duplicate and non-roster second children', async () => {
  for (const secondStudentId of ['one', 'outsider']) {
    const page = await workspace({ tab: 'certificate' });
    await assert.rejects(page.form.props.action(payload({ awardKind: 'certificate', badgeKey: 'MUMIN_OF_WEEK', featuredWeek: '2026-10-19', secondStudentId })), /error=/);
    assert.equal(page.writes(), 0);
  }
});
test('joint selection saves one award, both names and a stable pair identity in either order', async () => {
  const submissions = [];
  for (const [studentId, secondStudentId] of [['one', 'two'], ['two', 'one']]) {
    const page = await workspace({ tab: 'certificate' });
    await assert.rejects(page.form.props.action(payload({ awardKind: 'certificate', badgeKey: 'MUMIN_OF_WEEK', featuredWeek: '2026-10-19', studentId, secondStudentId, certificateKind: 'girl' })), /certificate=code/);
    assert.equal(page.writes(), 1);
    submissions.push(page.inputs[0]);
  }
  assert.equal(submissions[0].sourceId, submissions[1].sourceId);
  assert.equal(submissions[0].studentId, 'one'); assert.equal(submissions[0].secondStudentId, 'two');
  assert.equal(submissions[0].recipientName, 'Learner One & Learner Two');
  assert.equal(submissions[0].certificateKind, 'girl');
});

for (const email of teacherEmails) {
  test(`weekly certificates include and accept Extra learner outside the class roster for ${email}`, async () => {
    const page = await workspace({ tab: 'certificate' }, email);
    const html = renderToStaticMarkup(page.form);
    assert.match(html, /value="extra">Learner Extra/);
    assert.match(html, /name="recipientStudentId"/);
    await assert.rejects(page.form.props.action(payload({ awardKind: 'certificate', badgeKey: 'MUMIN_OF_WEEK', featuredWeek: '2026-10-19', studentId: 'extra', secondStudentId: 'one' })), /certificate=code/);
    assert.equal(page.writes(), 1);
    assert.equal(page.inputs[0].recipientName, 'Learner Extra & Learner One');
    assert.equal(page.inputs[0].certificateKind, 'girl');
  });
}
test('ordinary badges continue to reject Extra learner when she is outside the class roster', async () => {
  const page = await workspace();
  await assert.rejects(page.form.props.action(payload({ studentId: 'extra' })), /error=/);
  assert.equal(page.writes(), 0);
});

test('Communications staff can create a shared child certificate from Communications without a teaching roster', async () => {
  const page = await workspace({}, communicationsEmail, 'COMMUNICATIONS');
  assert.equal(page.form.type, 'form'); assert.equal(page.dashboardReads(), 0);
  await assert.rejects(page.form.props.action(payload({ awardKind: 'certificate', badgeKey: 'MUMIN_OF_WEEK', featuredWeek: '2026-10-19', studentId: 'extra', secondStudentId: 'one' })), /communications\/recognition\?awarded/);
  assert.equal(page.writes(), 1); assert.equal(page.dashboardReads(), 0);
  assert.equal(page.inputs[0].awardedByUserId, 'teacher');
});
test('Communications staff cannot use the certificate action for ordinary badges or after suspension', async () => {
  const page = await workspace({}, communicationsEmail, 'COMMUNICATIONS');
  await assert.rejects(page.form.props.action(payload({})), /communications\/recognition/);
  page.actor.status = 'SUSPENDED';
  await assert.rejects(page.form.props.action(payload({ awardKind: 'certificate', badgeKey: 'MUMIN_OF_WEEK' })), /auth\/login/);
  assert.equal(page.writes(), 0);
});

test('stale certificate forms reject a first or second child who is no longer approved/enrolled', async () => {
  for (const second of [false,true]) {
    const page = await workspace({ tab: 'certificate' });
    page.setCertificateStudents([{ id: 'one', name: 'Learner One' }]);
    await assert.rejects(page.form.props.action(payload({ awardKind: 'certificate', badgeKey: 'MUMIN_OF_WEEK', featuredWeek: '2026-10-19', studentId: second ? 'one' : 'extra', secondStudentId: second ? 'extra' : '' })), /error=/);
    assert.equal(page.writes(), 0);
  }
});

test('multi-child form accepts edited names without legacy single-child fields and rejects stale extras', async()=>{
 const page=await workspace({tab:'certificate'});
 const data=payload({awardKind:'certificate',badgeKey:'MUMIN_OF_WEEK',featuredWeek:'2026-10-19'});
 data.delete('studentId');
 for (const [id,name] of [['two','Second Edited'],['one','First Edited'],['extra','Third Edited']]) {data.append('recipientStudentId',id);data.append('recipientDisplayName',name);}
 await assert.rejects(page.form.props.action(data),/certificate=code/);
 assert.equal(page.writes(),1);
 assert.deepEqual(Array.from(page.inputs[0].additionalStudentIds),['two']);
 assert.equal(page.inputs[0].recipientName,'Third Edited & First Edited & Second Edited');
 assert.match(page.inputs[0].sourceId,/:group:/);
 const stale=await workspace({tab:'certificate'});
 stale.setCertificateStudents(students);
 await assert.rejects(stale.form.props.action(data),/eligible/);
 assert.equal(stale.writes(),0);
});

test('staff can label an existing shared certificate without changing membership, publication or points', async()=>{
 const child=(id,name)=>({id,displayName:name,user:{firstName:name,lastName:''}});
 const history=[{id:'existing',badgeKey:'MUMIN_OF_WEEK',title:'Muminas of the Week',student:child('a','Child A'),secondStudent:child('b','Child B'),additionalRecipients:[{student:child('c','Child C')}],recipientName:'Child C & Child A & Child B',groupName:null,isPublic:true,featuredWeek:'2026-11-16',awardedAt:new Date(),certificateCode:'existing-code',pointsBonus:150}];
 const page=await workspace({tab:'certificate'},teacherEmail,'TEACHER','ACTIVE',history);
 function find(node){
  if(!node||typeof node!=='object')return null;
  if(node.type==='form' && [node.props?.children].flat(Infinity).some(child=>child?.type==='button'&&child.props.children==='Save group name'))return node;
  for(const child of [node.props?.children].flat(Infinity)){const result=find(child);if(result)return result;}
  return null;
 }
 const form=find(page.tree); assert.ok(form);
 const data=new FormData(); data.set('awardId','existing'); data.set('groupName',' Badr   Class ');
 await assert.rejects(form.props.action(data),/updated=1/);
 assert.equal(page.updates.length,1);
 assert.equal(page.updates[0].data.groupName,'Badr Class');
 assert.equal(page.updates[0].data.title,'Mumins of the Week');
 assert.deepEqual(Object.keys(page.updates[0].data).sort(),['groupName','title']);
 page.actor.status='SUSPENDED'; page.actor.role='COMMUNICATIONS'; page.actor.email=communicationsEmail;
 await assert.rejects(form.props.action(data),/auth\/login/);
 assert.equal(page.updates.length,1);
});
