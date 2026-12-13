import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { newestRecognitionFirst } from "../src/lib/community/recognition-date.ts";
import { PARENT_WEEKLY_BADGE_KEYS, parentCertificateStyle } from "../src/lib/community/parent-certificate-style.ts";

function load(path, dependencies = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, { exports, Date, console, require: name => {
    if (name === "react") return React;
    if (name === "react/jsx-runtime") return jsx;
    if (!(name in dependencies)) throw Error(`Unmocked dependency ${name}`);
    return dependencies[name];
  } });
  return exports;
}
const permission = load("src/lib/teacher/recognition-permissions.ts");
const policy = load("src/lib/teacher/programme-scope.ts");
for (const email of ["mehranraziq@gmail.com", "umm.abdissamee@gmail.com", " UMM.ABDISSAMEE@GMAIL.COM "]) test(`weekly certificates allowed for verified account ${email}`, () => {
  assert.equal(permission.canAwardWeeklyCertificates({ role: "TEACHER", email }), true);
});
test("display names and other account roles cannot grant certificate permission", () => {
  assert.equal(permission.canAwardWeeklyCertificates({ role: "TEACHER", email: "saba-imposter@example.test", firstName: "Sister Saba" }), false);
  assert.equal(permission.canAwardWeeklyCertificates({ role: "PARENT", email: "umm.abdissamee@gmail.com" }), false);
});
const { getTeacherNavItems } = load("src/lib/teacher/nav.ts");
test("Live Sessions follows Dashboard in teacher navigation", () => {
  assert.equal(getTeacherNavItems()[0].href, "/teacher");
  assert.equal(getTeacherNavItems()[1].href, "/teacher/live-sessions");
});
test("parent mobile navigation keeps both trackers and Curriculum outside More", () => {
  const { getParentNavItems } = load("src/lib/dashboard/family-nav.ts");
  const link = ({ children, href }) => React.createElement("a", { href }, children);
  const icon = () => null;
  const { MobileFamilyNavRailClient } = load("src/components/dashboard/family/MobileFamilyNavRailClient.tsx", {
    "./FamilyNavigation": { FamilyPortalLink: link },
    "next/navigation": { usePathname: () => "/parent" },
    "lucide-react": { Home: icon, CalendarDays: icon, CheckCircle2: icon, Sun: icon, Menu: icon, X: icon, BookOpen: icon, ClipboardList: icon },
    "@/components/dashboard/family/FamilyNavLinkClient": { FamilyNavLinkClient: ({ href, label }) => React.createElement("a", { href }, label) },
  });
  const html = renderToStaticMarkup(React.createElement(MobileFamilyNavRailClient, { navItems: getParentNavItems("child") }));
  const quick = html.match(/<nav aria-label="Quick access"[\s\S]*?<\/nav>/)?.[0] || "";
  for (const route of ["sunnah-tracker", "fardh-tracker", "curriculum", "homework"]) assert.ok(quick.includes(`/parent/${route}?child=child`));
});
const { MobileTeacherNavRailClient } = load("src/components/dashboard/teacher/MobileTeacherNavRailClient.tsx", {
  "lucide-react": { ChevronDown: () => null, ChevronUp: () => null, LayoutGrid: () => null },
  "@/components/dashboard/teacher/TeacherNavLinkClient": { TeacherNavLinkClient: ({ href, label }) => React.createElement("a", { href }, label) },
});
test("rewards, curriculum and homework are visible without expanding navigation", () => {
  const html = renderToStaticMarkup(React.createElement(MobileTeacherNavRailClient, { navItems: getTeacherNavItems() }));
  for (const href of ["/teacher/recognition", "/teacher/course-builder", "/teacher/homework"]) assert.ok(html.includes(`href="${href}"`));
});
function liveFixture(user = { id: "own-teacher", role: "TEACHER", firstName: "Teacher", email: "teacher@example.test" }) {
  let rows = [], query;
  const { GET } = load("src/app/api/teacher/live-rewards/route.ts", {
    "next/server": { NextResponse: { json: (data, options) => ({ data, ...options }) } },
    "@/lib/auth/session": { getCurrentSession: async () => user ? { user } : null },
    "@/lib/db": { db: { liveClassSessionOccurrence: { findMany: async input => { query = input; return rows; } } } },
    "@/lib/teacher/programme-scope": policy,
  });
  return { GET, setRows: value => { rows = value; }, query: () => query };
}
const liveRow = (slug = "seerah", endedAt = null) => ({ endedAt, schedule: { program: { slug } } });
test("live reminder requires a teacher session", async () => {
  assert.equal((await liveFixture(null).GET()).status, 401);
  assert.equal((await liveFixture({ role: "STUDENT" }).GET()).status, 403);
});
test("reminder query uses only the signed-in teacher's confirmed Zoom events", async () => {
  const f = liveFixture(); f.setRows([liveRow()]);
  assert.equal((await f.GET()).data.live, true);
  assert.equal(f.query().where.teacherUserId, "own-teacher");
  assert.equal(f.query().where.source, "zoom-webhook");
  assert.equal(Array.from(f.query().distinct).join(), "scheduleId");
});
test("reminder ends with class and returns on each new class", async () => {
  const f = liveFixture();
  f.setRows([liveRow()]); assert.equal((await f.GET()).data.live, true);
  f.setRows([liveRow("seerah", new Date())]); assert.equal((await f.GET()).data.live, false);
  f.setRows([liveRow()]); assert.equal((await f.GET()).data.live, true);
  f.setRows([]); assert.equal((await f.GET()).data.live, false);
});
test("Mehran's obsolete Arabic classes cannot trigger his reminder", async () => {
  const f = liveFixture({ id: "mehran", role: "TEACHER", firstName: "Mehran", email: "mehranraziq@gmail.com" });
  f.setRows([liveRow("arabic")]); assert.equal((await f.GET()).data.live, false);
  f.setRows([liveRow("seerah")]); assert.equal((await f.GET()).data.live, true);
});

function mumFixture(email, role = "TEACHER", allLinks) {
  let actor = { id: "creator", role, email, status: "ACTIVE" };
  let dashboardReads = 0; const writes = [], recent = []; let eligibleStudents = [{ id: "amna", name: "Amna Ali" }];
  const links = allLinks ?? (role === "COMMUNICATIONS" ? [{ parentId: "mum", studentId: "amna", parent: { id: "mum", user: { firstName: "Mother", lastName: "Ali", email: "mum@example.test" } }, student: { displayName: "Amna Ali", user: { firstName: "Amna" }, houseMembership: { qabilaGroup: "Qabila Banu Makhzum" } } }] : []);
  const empty = () => null;
  const parentRecognition = load("src/lib/community/parent-recognition.ts", {
    "server-only": {},
    "@prisma/client": {},
    "@/lib/db": { db: { parentRecognitionAward: { create: async ({ data }) => { writes.push(data); return { id: "award", certificateCode: "code" }; } } } },
  });
  const { ParentCertificateTypePicker } = load("src/components/dashboard/teacher/ParentCertificateTypePicker.tsx", {
    "next/image": { default: empty },
    "@/lib/community/parent-certificate-style": { PARENT_WEEKLY_BADGE_KEYS, parentCertificateStyle },
  });
  const { default: Page } = load("src/app/teacher/parent-recognition/page.tsx", {
    "@/lib/community/recognition-date": { newestRecognitionFirst },
    "@/lib/community/parent-certificate-style": { PARENT_WEEKLY_BADGE_KEYS },
    "@/components/dashboard/teacher/ParentCertificateTypePicker": { ParentCertificateTypePicker },
    "@/components/dashboard/communications/CommunicationsCertificateFrame": { CommunicationsCertificateFrame: empty },
    "@/lib/teacher/weekly-certificate-parents": { getWeeklyCertificateParents: async () => {
      const parents = new Map();
      for (const link of links.filter(link => eligibleStudents.some(student => student.id === link.studentId))) {
        const parent = parents.get(link.parentId) ?? { id: link.parentId, name: link.parent.user.firstName, email: link.parent.user.email, children: [] };
        if (!parent.children.some(child => child.id === link.studentId)) parent.children.push({ id: link.studentId, name: link.student.displayName, qabilaGroup: link.student.houseMembership?.qabilaGroup ?? null });
        parents.set(parent.id, parent);
      }
      return [...parents.values()];
    } },
    "@/components/dashboard/teacher/CertificatePublication": { CertificatePublicField: empty, CertificatePublicationControl: empty, HideWeeklyCertificates: empty },
    "@/lib/community/certificate-publication": { setCertificatePublication: async () => {} },
    "@/app/teacher/certificate-actions": { refreshCertificatePortals: async () => {} },
    "@/lib/teacher/recognition-permissions": permission,
    "@/components/dashboard/teacher/RecognitionWeekSelector": { RecognitionWeekSelector: empty },
    "@/lib/community/recognition-week": { currentRecognitionWeek: () => "2026-10-26", validRecognitionWeek: () => true, recognitionWeekLabel: value => value },
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": { redirect: url => { throw Error(url); } },
    "lucide-react": { Download: empty, HeartHandshake: empty, Trash2: empty },
    "@/components/dashboard/ActionToast": { ActionToast: empty },
    "@/components/dashboard/FormSubmitButton": { FormSubmitButton: empty },
    "@/components/dashboard/teacher/TeacherDashboardFrame": { TeacherDashboardFrame: empty, TeacherMetricGrid: empty, TeacherSection: empty },
    "@/components/dashboard/teacher/TeacherRewardWorkspaceTabs": { TeacherRewardWorkspaceTabs: empty },
    "@/lib/auth/session": { getCurrentSession: async () => ({ user: actor }), getDashboardHome: () => "/" },
    "@/lib/community/parent-recognition": parentRecognition,
    "@/lib/community/point-awards": { pointDayKey: () => "2026-10-29" },
    "@/lib/db": { db: { teacherProfile: { findMany: async () => [{ id: "t1", user: { firstName: "Teacher", lastName: "One" } }], findFirst: async ({ where }) => where.id === "t1" ? { id: "t1", user: { firstName: "Teacher", lastName: "One" } } : null }, parentStudent: { findMany: async ({where}) => links.filter(link => where.studentId.in.includes(link.studentId)) }, parentRecognitionAward: {
      findMany: async () => recent,
      updateMany: async ({ where, data }) => {
        const award = recent.find(award => award.id === where.id && award.teacherId && !award.revokedAt);
        if (!award) return { count: 0 };
        Object.assign(award, data);
        return { count: 1 };
      },
    } } },
    "@/lib/teacher/dashboard": { getTeacherDashboardData: async () => { dashboardReads++; return { rosters: [] }; } },
    "@/lib/teacher/nav": { getTeacherNavItems: () => [] },
  });
  return { Page: () => Page({}), writes, recent, setEligibleStudents: value => { eligibleStudents = value; }, dashboardReads: () => dashboardReads, setActor: value => { actor = value; } };
}
function findForm(node, action) {
  if (!node || typeof node !== "object") return null;
  if (node.type === "form" && (!action || node.props.action.name === action)) return node;
  for (const child of [node.props?.children].flat(Infinity)) { const result = findForm(child, action); if (result) return result; }
  return null;
}
test("Mum certificate page rejects other teachers before loading private roster data", async () => {
  const fixture = mumFixture("other@example.test");
  await assert.rejects(fixture.Page(), /\/teacher\/recognition/);
  assert.equal(fixture.dashboardReads(), 0);
});
test("Mum award action rechecks identity when an old form is submitted", async () => {
  const fixture = mumFixture("umm.abdissamee@gmail.com");
  const tree = await fixture.Page();
  fixture.setActor({ id: "other", role: "TEACHER", email: "other@example.test" });
  const reads = fixture.dashboardReads();
  await assert.rejects(findForm(tree).props.action(new FormData()), /\/teacher\/recognition/);
  assert.equal(fixture.dashboardReads(), reads);
});

test('Maliha creates a Mum certificate in Communications without any teaching roster', async () => {
  const f = mumFixture('emancheman413@gmail.com', 'COMMUNICATIONS');
  const tree = await f.Page();
  assert.equal(f.dashboardReads(), 0);
  const form = new FormData();
  for (const [key,value] of Object.entries({ recipient: 'parent:mum', badgeKey: 'MUM_OF_WEEK', evidence: 'Supporting her children with kindness.', featuredWeek: '2026-10-26' })) form.set(key,value);
  await assert.rejects(findForm(tree).props.action(form), /communications\/parent-recognition\?awarded/);
  assert.equal(f.writes.length, 1); assert.equal(f.writes[0].awardedByUserId, 'creator');
  assert.equal(f.writes[0].recipientName, 'Mother');
  assert.equal(f.dashboardReads(), 0);
  f.setActor({ id: 'creator', role: 'COMMUNICATIONS', email: 'emancheman413@gmail.com', status: 'SUSPENDED' });
  await assert.rejects(findForm(tree).props.action(form), /auth\/login/);
  assert.equal(f.writes.length, 1);
});

test('the parent certificate picker offers Guardian of the Week and the form saves its own award type', async () => {
  const f = mumFixture('emancheman413@gmail.com', 'COMMUNICATIONS');
  const tree = await f.Page();
  const form = findForm(tree);
  const html = renderToStaticMarkup(React.createElement('div', null, form.props.children));
  assert.match(html, /value="GUARDIAN_OF_WEEK">Guardian of the Week/);
  const data = new FormData();
  for (const [key, value] of Object.entries({ recipient: 'parent:mum', badgeKey: 'GUARDIAN_OF_WEEK', recipientName: 'Guardian Ali', evidence: 'Guiding his family with kindness.', featuredWeek: '2026-10-26' })) data.set(key, value);
  await assert.rejects(form.props.action(data), /communications\/parent-recognition\?awarded/);
  assert.equal(f.writes[0].badgeKey, 'GUARDIAN_OF_WEEK');
  assert.equal(f.writes[0].title, 'Guardian of the Week');
  assert.equal(f.writes[0].recipientName, 'Guardian Ali');
  assert.equal(f.writes[0].pointsStudentId, undefined);
});

for (const badgeKey of ["MUM_OF_WEEK", "GUARDIAN_OF_WEEK"]) test(`an active teacher can receive ${badgeKey} with an entered display name`, async () => {
  const f = mumFixture("emancheman413@gmail.com", "COMMUNICATIONS");
  const form = findForm(await f.Page());
  assert.match(renderToStaticMarkup(React.createElement("div", null, form.props.children)), /Teacher \(1\)/);
  const data = new FormData();
  for (const [key, value] of Object.entries({ recipient: "teacher:t1", badgeKey, recipientName: "Teacher Name for Print", evidence: "Encouraging learners every week.", featuredWeek: "2026-10-26" })) data.set(key, value);
  await assert.rejects(form.props.action(data), /communications\/parent-recognition\?awarded/);
  assert.equal(f.writes[0].teacherId, "t1");
  assert.equal(f.writes[0].parentId, undefined);
  assert.equal(f.writes[0].recipientName, "Teacher Name for Print");
});

test("the teacher name picker is available when there are no parent recipients", async () => {
  const f = mumFixture("emancheman413@gmail.com", "COMMUNICATIONS", []);
  const form = findForm(await f.Page());
  const html = renderToStaticMarkup(React.createElement("div", null, form.props.children));
  assert.match(html, /Teacher name/);
  assert.match(html, /value="teacher:t1">Teacher One/);
});

test("editing a teacher certificate name persists the normalized text without changing the teacher", async () => {
  const f = mumFixture("emancheman413@gmail.com", "COMMUNICATIONS");
  f.recent.push({ id: "award", teacherId: "t1", awardedAt: new Date(), recipientName: "Old Name", certificateCode: "code" });
  const edit = findForm(await f.Page(), "rename");
  assert.ok(edit);
  const data = new FormData();
  data.set("awardId", "award");
  data.set("recipientName", "  New   Display Name  ");
  await assert.rejects(edit.props.action(data), /renamed=1/);
  assert.equal(f.recent[0].recipientName, "New Display Name");
  assert.equal(f.recent[0].teacherId, "t1");
});

test('a stale Mum form rejects a family whose child is no longer eligible', async () => {
  const f = mumFixture('emancheman413@gmail.com', 'COMMUNICATIONS');
  const tree = await f.Page(); f.setEligibleStudents([]);
  const form = new FormData();
  for (const [key,value] of Object.entries({ recipient: 'parent:mum', badgeKey: 'MUM_OF_WEEK', evidence: 'Supporting her children with kindness.', featuredWeek: '2026-10-26' })) form.set(key,value);
  await assert.rejects(findForm(tree).props.action(form), /error=/);
  assert.equal(f.writes.length, 0);
});

for (const [email, role] of [['umm.abdissamee@gmail.com','TEACHER'], ['mehranraziq@gmail.com','TEACHER'], ['emancheman413@gmail.com','COMMUNICATIONS']]) test(`Mum roster lists every linked parent across classes for ${email}`, async () => {
  const row = (parentId,studentId,name) => ({ parentId,studentId,parent:{id:parentId,user:{firstName:name,lastName:'',email:parentId+'@example.test'}},student:{displayName:studentId,user:{firstName:studentId},houseMembership:null} });
  const f = mumFixture(email,role,[row('mother','amna','Mother Ali'),row('father','amna','Father Ali'),row('anum','laiba','Anum Sheikh'),row('mother','amna','Mother Ali'),row('pending-parent','pending-child','Pending Parent')]);
  f.setEligibleStudents([{id:'amna',name:'Amna Ali'},{id:'laiba',name:'Laiba'}]);
  const tree = await f.Page();
  const html = renderToStaticMarkup(findForm(tree));
  for (const id of ['mother','father','anum']) assert.match(html,new RegExp('value="parent:'+id+'"'));
  assert.equal((html.match(/value="parent:mother"/g)||[]).length,1);
  assert.doesNotMatch(html,/pending-parent/);
});
