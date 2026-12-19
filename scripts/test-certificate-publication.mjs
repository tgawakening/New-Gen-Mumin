import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createHash } from 'node:crypto';
const sharesModule = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/community/mum-certificate-points.ts','utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:sharesModule});

const qabilasModule = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/community/qabilas.ts','utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:qabilasModule});
const permission = {};
const permissionSource = fs.readFileSync('src/lib/teacher/recognition-permissions.ts', 'utf8');
const teacherEmail = permissionSource.match(/new Set\(\["([^"]+)"/)[1];
const communicationsEmail = permissionSource.match(/const \w+_CERTIFICATE_EMAIL = "([^"]+)"/)[1];
vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/lib/teacher/recognition-permissions.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: permission });

const extraModules = {};
for (const name of ['certificate-group-display', 'recognition-week', 'weekly-certificate-recipients']) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(`src/lib/community/${name}.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, Error, require: id => id === 'node:crypto' ? { createHash } : undefined });
  extraModules[`./${name}`] = exports;
}

function fixture({ parent = false, allowed = true, published = false, delegate = false } = {}) {
  const award = { id: 'award', badgeKey: parent ? 'MUM_OF_WEEK' : 'MUMIN_OF_WEEK', ...(parent ? { parentId: 'mum' } : { studentId: 'child', secondStudentId: null, additionalRecipients: [], certificateKind: null, groupName: null, sourceType: 'WEEKLY_NOMINATION' }), awardedByUserId: 'original-issuer', featuredWeek: '2026-01-05', sourceId: `original-issuer:${parent ? 'MUM_OF_WEEK' : 'MUMIN_OF_WEEK'}:2026-01-05`, recipientName: 'Original name', title: 'Weekly certificate', evidence: 'Kindness in class', description: 'Recognition', certificateCode: 'code', isPublic: published, revokedAt: null, awardedAt: new Date() };
  const ledger = new Map(published ? [['award', { points: 150 }]] : []), notices = [], emails = [], locks = [];
  const user = { id: 'teacher', role: delegate ? 'COMMUNICATIONS' : 'TEACHER', status: 'ACTIVE', email: allowed ? (delegate ? communicationsEmail : teacherEmail) : 'other@example.com' };
  let deleted = false;
  const awardModel = { findUnique: async () => deleted ? null : award, update: async ({ data }) => Object.assign(award, data), delete: async () => { deleted = true; }, findMany: async () => !deleted && award.isPublic ? [{ id: award.id }] : [] };
  const student = { id: 'child', userId: 'learner', displayName: 'Learner', user: { email: 'child@example.com', firstName: 'Learner' }, houseMembership: { houseId: 'house', qabilaGroup: 'Qabila Banu Asad' }, parents: [{ parent: { userId: 'mother', user: { email: 'mum@example.com', firstName: 'Mum' } } }] };
  const links = [{ studentId: 'child', student }];
  const db = {
    user: { findUnique: async () => user },
    $queryRaw: async (...args) => locks.push(args),
    recognitionAward: parent ? { ...awardModel, findMany: async () => [] } : awardModel,
    parentRecognitionAward: parent ? awardModel : { ...awardModel, findMany: async () => [] },
    studentProfile: { findMany: async ({ where }) => links.filter(link => where.id.in.includes(link.studentId)).map(link => ({ ...link.student, id: link.studentId })), findUnique: async ({ where }) => where.id === student.id ? student : links.find(link => link.studentId === where.id)?.student ?? null },
    parentProfile: { findUnique: async () => ({ id: 'mum', userId: 'mother', user: { email: 'mum@example.com', firstName: 'Mum' } }) },
    parentStudent: { findMany: async () => links },
    housePointLedger: { createMany: async ({ data }) => { for (const row of data) { const key = row.studentId === 'child' ? row.sourceId : `${row.sourceId}:${row.studentId}`; if (!ledger.has(key)) ledger.set(key, row); } }, deleteMany: async () => { for (const [key, row] of ledger) if (row.sourceId === award.id || key === award.id) ledger.delete(key); },
      updateMany: async ({ where, data }) => { assert.equal(where.sourceId, award.id); for (const [key, row] of ledger) if (row.sourceId === award.id || key === award.id) Object.assign(row, data); } },
    notification: { createMany: async ({ data }) => {
      for (const row of data) assert.ok(Array.from(row.body).length <= 191, 'Notification.body exceeds the database limit');
      return notices.push(...data);
    }, deleteMany: async ({ where }) => {
      const hrefs = where.OR.map(filter => filter.href).filter(href => typeof href === 'string');
      for(let i = notices.length - 1; i >= 0; i--) if (hrefs.includes(notices[i].href)) notices.splice(i, 1);
    }, updateMany: async ({ where, data }) => {
      const hrefs = typeof where.href === 'string' ? [where.href] : where.href.in;
      for (const notice of notices) if (hrefs.includes(notice.href)) Object.assign(notice, data);
    } },
  };
  db.$transaction = async fn => fn(db);
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/community/certificate-publication.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, Error, require: id => ({ ...extraModules, 'server-only': {}, './qabilas': qabilasModule, '@/lib/db': { db }, '@/lib/community/mum-certificate-points':sharesModule, '@/lib/teacher/weekly-certificate-parents': { getWeeklyCertificateParents: async () => [{ id: 'mum', children: links.map(link => ({ id: link.studentId })) }] }, '@/lib/teacher/recognition-permissions': permission, '@/lib/email/notifications': { sendParentRecognitionEmail: async x => emails.push(x), sendRecognitionEarnedEmail: async x => emails.push(x) } })[id] });
  return { ...exports, db, award, isDeleted: () => deleted, student, actor: user, links, ledger, notices, emails, locks, input: { userId: 'teacher', awardId: 'award', parent, isPublic: true } };
}

test('long Guardian certificate reason publishes successfully without truncating the certificate or email', async () => {
  const f = fixture({ parent: true });
  const reason = 'Outstanding encouragement, care and active support for Islamic learning. '.repeat(4).slice(0, 240);
  assert.ok(reason.length > 191);
  Object.assign(f.award, { badgeKey: 'GUARDIAN_OF_WEEK', title: 'Guardian of the Week', evidence: reason });
  await f.setCertificatePublication(f.input);
  assert.equal(f.award.isPublic, true);
  assert.equal(f.award.evidence, reason);
  assert.equal(f.notices.length, 1);
  assert.equal(f.notices[0].href, '/parent-certificates/code');
  assert.ok(f.notices[0].body.endsWith('…'));
  assert.ok(Array.from(f.notices[0].body).length <= 191);
  assert.equal(f.emails[0].evidence, reason);
  await f.setCertificatePublication(f.input);
  assert.equal(f.notices.length, 1);
  assert.equal(f.emails.length, 1);
});

test('long teacher Guardian certificate preserves the full reason and the assigned Qabila points', async () => {
  const f = fixture({ parent: true });
  const reason = 'Exceptional initiative and support. '.repeat(8).slice(0, 240);
  Object.assign(f.award, { parentId: null, teacherId: 'recipient', badgeKey: 'GUARDIAN_OF_WEEK', title: 'Guardian of the Week', evidence: reason });
  f.db.teacherProfile = { findUnique: async () => ({ userId: 'recipient-user', user: { firstName: 'Teacher', email: 'teacher@example.com' } }) };
  f.db.communityRoom = { findMany: async () => [{ title: 'Qabila Banu Asad' }] };
  f.db.houseMembership = { findMany: async () => [{ studentId: 'child', qabilaGroup: 'Qabila Banu Asad', houseId: 'house' }] };
  await f.setCertificatePublication(f.input);
  assert.equal(f.award.isPublic, true);
  assert.equal(f.award.evidence, reason);
  assert.equal(f.ledger.get('award').points, 150);
  assert.equal(f.notices[0].userId, 'recipient-user');
  assert.ok(Array.from(f.notices[0].body).length <= 191);
  assert.equal(f.emails[0].evidence, reason);
});

test('visibility failures return safe validation messages instead of raw database errors', () => {
  const f = fixture();
  assert.equal(f.certificatePublicationErrorMessage(new Error('Weekly certificate not found.')), 'Weekly certificate not found.');
  assert.equal(f.certificatePublicationErrorMessage(new Error('Prisma P2000: body too long')), 'Certificate visibility could not be saved. Please try again.');
});

test('notification previews handle exact length, Unicode and missing evidence', () => {
  const f = fixture();
  assert.equal(f.certificateNotificationBody('Short reason', 'Fallback'), 'Short reason');
  assert.equal(f.certificateNotificationBody('a'.repeat(191), 'Fallback'), 'a'.repeat(191));
  assert.equal(f.certificateNotificationBody('', 'Fallback'), 'Fallback');
  const unicode = '✨'.repeat(189) + '🌱'.repeat(8);
  const result = f.certificateNotificationBody(unicode, 'Fallback');
  assert.equal(Array.from(result).length, 191);
  assert.equal(result, '✨'.repeat(189) + '🌱…');
});

test('publishing a Guardian certificate notifies the family without applying Mum points', async () => {
  const f = fixture({ parent: true });
  Object.assign(f.award, { badgeKey: 'GUARDIAN_OF_WEEK', title: 'Guardian of the Week' });
  await f.setCertificatePublication(f.input);
  await f.setCertificatePublication(f.input);
  assert.equal(f.award.isPublic, true);
  assert.equal(f.ledger.size, 0);
  assert.equal(f.notices.length, 1);
  assert.match(f.notices[0].title, /Guardian of the Week/);
  assert.equal(f.emails.length, 1);
  await f.setCertificatePublication({ ...f.input, isPublic: false });
  assert.equal(f.award.isPublic, false);
  assert.equal(f.notices.length, 0);
});

for (const [rooms, expectedPoints] of [
  [["Qabila Banu Asad", "Boys Qabila B"], 150],
  [[], 0],
  [["Qabila Banu Asad", "Qabila Banu Hashim"], 0],
]) {
  test(`teacher certificates credit ${expectedPoints} points with assigned rooms ${rooms.join(", ") || "(none)"}`, async () => {
    const f = fixture({ parent: true });
    Object.assign(f.award, { parentId: null, teacherId: "recipient", badgeKey: "GUARDIAN_OF_WEEK", title: "Guardian of the Week", recipientName: "Teacher Display Name" });
    f.db.teacherProfile = { findUnique: async () => ({ userId: "recipient-user", user: { firstName: "Teacher", email: "teacher@example.com" } }) };
    f.db.communityRoom = { findMany: async ({ where }) => {
      assert.equal(where.supervisors.some.userId, "recipient-user");
      return rooms.map(title => ({ title }));
    } };
    f.db.houseMembership = { findMany: async ({ where }) => {
      assert.equal(where.qabilaGroup.in[0], "Qabila Banu Asad");
      return ["a", "b", "c", "d"].map(studentId => ({ studentId, qabilaGroup: "Qabila Banu Asad", houseId: "house" }));
    } };
    await f.setCertificatePublication(f.input);
    await f.setCertificatePublication(f.input);
    const points = [...f.ledger.values()];
    assert.equal(points.reduce((total, row) => total + row.points, 0), expectedPoints);
    if (expectedPoints) assert.deepEqual(points.map(row => row.points), [38, 38, 37, 37]);
    assert.equal(f.notices.length, 1);
    assert.equal(f.notices[0].userId, "recipient-user");
    assert.equal(f.emails[0].recipientName, "Teacher Display Name");
    await f.setCertificatePublication({ ...f.input, isPublic: false });
    assert.equal(f.ledger.size, 0);
  });
}

for (const parent of [false, true]) {
  test(`${parent ? 'Mum' : 'Mumin'} missing public credit is repaired without resending notices; long reasons fit the ledger`, async () => {
    const f = fixture({ parent, published: true }); f.ledger.clear(); f.award.evidence = 'Excellent effort '.repeat(15);
    await f.setCertificatePublication(f.input);
    assert.equal(f.ledger.get('award').points, 150);
    assert.ok(f.ledger.get('award').reason.length <= 191);
    assert.equal(f.notices.length, 0); assert.equal(f.emails.length, 0);
    if (parent) assert.equal(f.award.pointsStudentId, null);
  });
  test(`${parent ? 'Mum' : 'Mumin'} cannot silently publish without a Qabila credit`, async () => {
    const f = fixture({ parent }); f.student.houseMembership.qabilaGroup = null;
    await assert.rejects(f.setCertificatePublication(f.input), /Assign.*Qabila/);
    assert.equal(f.ledger.size, 0); assert.equal(f.emails.length, 0);
  });
  test(`${parent ? 'Mum' : 'Mumin'} publication is private until published; retries never duplicate points or notifications`, async () => {
    const f = fixture({ parent });
    assert.equal(f.ledger.size, 0); assert.equal(f.emails.length, 0);
    await f.setCertificatePublication(f.input);
    assert.equal(f.award.isPublic, true); assert.equal(f.ledger.size, 1); assert.equal(f.ledger.get('award').points, 150);
    const messages = f.notices.length, emails = f.emails.length;
    assert.ok(messages > 0); assert.ok(emails > 0);
    await f.setCertificatePublication(f.input);
    assert.equal(f.ledger.size, 1); assert.equal(f.notices.length, messages); assert.equal(f.emails.length, emails);
    await f.setCertificatePublication({ ...f.input, isPublic: false });
    assert.equal(f.award.isPublic, false); assert.equal(f.ledger.size, 0); assert.equal(f.notices.length, 0); assert.equal(f.emails.length, emails);
    await f.setCertificatePublication(f.input);
    assert.equal(f.ledger.size, 1); assert.equal(f.ledger.get('award').points, 150);
    assert.equal(f.locks.length, 4);
  });
  test(`${parent ? 'Mum' : 'Mumin'} existing public certificates can be hidden in bulk without deletion`, async () => {
    const f = fixture({ parent, published: true });
    await f.hideAllWeeklyCertificates('teacher');
    assert.equal(f.award.isPublic, false); assert.equal(f.ledger.size, 0); assert.equal(f.award.id, 'award');
  });
}
test('unauthorized teachers cannot publish, hide, or bulk hide certificates', async () => {
  const f = fixture({ allowed: false });
  await assert.rejects(f.setCertificatePublication(f.input), /cannot manage/);
  await assert.rejects(f.hideAllWeeklyCertificates('teacher'), /cannot manage/);
  assert.equal(f.locks.length, 0); assert.equal(f.ledger.size, 0);
});
test('revoked awards and separate student badges cannot be published as weekly certificates', async () => {
  const f = fixture(); f.award.badgeKey = 'HELPER';
  await assert.rejects(f.setCertificatePublication(f.input), /not found/);
  f.award.badgeKey = 'MUMIN_OF_WEEK'; f.award.revokedAt = new Date();
  await assert.rejects(f.setCertificatePublication(f.input), /not found/);
  assert.equal(f.ledger.size, 0);
});

test('existing Mum credit is rebalanced across daughter and son without another email or extra points', async () => {
  const f = fixture({parent:true,published:true});
  f.links.push({studentId:'son',student:{houseMembership:{houseId:'boys',qabilaGroup:'Qabila Banu Asad'}}});
  await f.setCertificatePublication(f.input);
  assert.equal(f.ledger.size,2);
  assert.equal(f.ledger.get('award').points,75); assert.equal(f.ledger.get('award:son').points,75);
  assert.equal(f.ledger.get('award:son').houseId,'boys');
  assert.equal(f.emails.length,0); assert.equal(f.notices.length,0);
  await f.setCertificatePublication(f.input);
  assert.equal([...f.ledger.values()].reduce((sum,row)=>sum+row.points,0),150);
  await f.setCertificatePublication({...f.input,isPublic:false}); assert.equal(f.ledger.size,0);
  await f.setCertificatePublication(f.input); assert.equal(f.ledger.size,2);
});

test('Mum shares retain 150 total with deterministic whole-point remainders and skip unassigned duplicate records', () => {
  const links = ['d','c','b','a'].map(studentId=>({studentId,student:{houseMembership:{houseId:'house',qabilaGroup:'Qabila Banu Asad'}}}));
  links.push({studentId:'unassigned',student:{houseMembership:null}},links[0]);
  const shares = sharesModule.mumCertificateShares(links);
  assert.deepEqual(Array.from(shares,row=>row.points),[38,38,37,37]);
  assert.equal(shares.reduce((sum,row)=>sum+row.points,0),150);
  assert.deepEqual(Array.from(shares,row=>row.studentId),['a','b','c','d']);
});

test('joint weekly certificate gives 75 points to each child and notifies a shared parent once', async () => {
  const f = fixture();
  f.award.secondStudentId = 'sibling';
  const sibling = { ...f.student, id: 'sibling', userId: 'sibling-user', displayName: 'Sibling', user: { email: 'sibling@example.com', firstName: 'Sibling' }, houseMembership: { houseId: 'other-house', qabilaGroup: 'Qabila Banu Hashim' } };
  f.links.push({ studentId: 'sibling', student: sibling });
  await f.setCertificatePublication(f.input);
  assert.equal(f.ledger.size, 2);
  assert.equal(f.ledger.get('award').points, 75);
  assert.equal(f.ledger.get('award:sibling').points, 75);
  assert.equal(f.ledger.get('award:sibling').houseId, 'other-house');
  assert.deepEqual(f.notices.map(n => n.userId).sort(), ['learner', 'mother', 'sibling-user']);
  assert.equal(f.emails.length, 3);
  assert.ok(f.emails.every(email => email.rewardsPath === '/certificates/code'));
  assert.equal(f.emails.find(email => email.toEmail === 'mum@example.com').pointsBonus, 150);
  assert.ok(f.emails.filter(email => email.toEmail !== 'mum@example.com').every(email => email.pointsBonus === 75));
  await f.setCertificatePublication(f.input);
  assert.equal(f.ledger.size, 2); assert.equal(f.emails.length, 3);
  await f.setCertificatePublication({ ...f.input, isPublic: false });
  assert.equal(f.ledger.size, 0); assert.equal(f.notices.length, 0);
});
test('joint publication requires both children and both Qabilas', async () => {
  const f = fixture(); f.award.secondStudentId = 'sibling';
  await assert.rejects(f.setCertificatePublication(f.input), /Assign.*Qabila/);
  f.links.push({ studentId: 'sibling', student: { ...f.student, id: 'sibling', houseMembership: null } });
  await assert.rejects(f.setCertificatePublication(f.input), /Assign.*Qabila/);
  assert.equal(f.ledger.size, 0); assert.equal(f.notices.length, 0);
});

for (const parent of [false, true]) test(`Communications staff can publish/hide ${parent ? 'Mum' : 'child'} certificates; suspension immediately blocks publication`, async () => {
  const f = fixture({ parent, delegate: true });
  await f.setCertificatePublication(f.input);
  assert.equal(f.award.isPublic, true); assert.equal(f.ledger.get('award').points, 150);
  await f.setCertificatePublication({ ...f.input, isPublic: false });
  assert.equal(f.ledger.size, 0);
  f.actor.status = 'SUSPENDED';
  await assert.rejects(f.setCertificatePublication(f.input), /cannot manage/);
});

test('Mum certificate publication credits an eligible enrolled child even without a direct ParentStudent row', async () => {
  const f = fixture({ parent: true });
  f.db.parentStudent.findMany = async () => { throw Error('The direct parent link is missing'); };
  await f.setCertificatePublication(f.input);
  assert.equal(f.award.isPublic, true);
  assert.equal(f.ledger.get('award').points, 150);
  assert.equal(f.ledger.get('award').studentId, 'child');
  assert.equal(f.notices[0].userId, 'mother');
});

for (const count of [3, 4, 7, 20]) test(`group of ${count} children shares exactly 150 integer points and all families receive access notifications`, async () => {
 const f = fixture();
 f.award.secondStudentId = 'child-1';
 f.award.additionalRecipients = [];
 for (let i = 1; i < count; i++) {
  const id = `child-${i}`;
  f.links.push({studentId:id, student:{...f.student, id, userId:`learner-${i}`, user:{email:`child-${i}@example.com`,firstName:`Learner ${i}`}}});
  if (i > 1) f.award.additionalRecipients.push({studentId:id});
 }
 await f.setCertificatePublication(f.input);
 assert.equal(f.ledger.size,count);
 assert.equal([...f.ledger.values()].reduce((sum,row)=>sum+row.points,0),150);
 assert.ok([...f.ledger.values()].every(row=>Number.isInteger(row.points)));
 assert.equal(f.notices.length,count+1);
 assert.equal(f.emails.filter(email=>email.toEmail==='mum@example.com').length,1);
 assert.equal(f.emails.find(email=>email.toEmail==='mum@example.com').pointsBonus,150);
 for (let i=1;i<count;i++) assert.ok(f.notices.some(notice=>notice.userId===`learner-${i}`));
 await f.setCertificatePublication(f.input);
 assert.equal(f.emails.length,count+1);
 assert.equal([...f.ledger.values()].reduce((sum,row)=>sum+row.points,0),150);
 await f.setCertificatePublication({...f.input,isPublic:false});
 assert.equal(f.ledger.size,0);
 assert.equal(f.notices.length,0);
});
test('missing or unassigned additional children prevent publication', async()=>{
 const f=fixture(); f.award.secondStudentId='child-1'; f.award.additionalRecipients=[{studentId:'child-2'}];
 f.links.push({studentId:'child-1',student:{...f.student,id:'child-1'}});
 await assert.rejects(f.setCertificatePublication(f.input),/Assign.*Qabila/);
 f.links.push({studentId:'child-2',student:{...f.student,id:'child-2',houseMembership:null}});
 await assert.rejects(f.setCertificatePublication(f.input),/Assign.*Qabila/);
 assert.equal(f.ledger.size,0); assert.equal(f.emails.length,0);
});

for (const parent of [false,true]) for (const mixed of [false,true]) test(`${parent?'Mum':'Mumin'} shares reach ${mixed?'mixed':'one'} Qabila and retain the original award date`,async()=>{
 const f=fixture({parent}); f.award.featuredWeek='2026-09-28'; f.award.awardedAt=new Date('2026-10-29T10:00:00Z');
 if(!parent){f.award.secondStudentId='child-1';f.award.additionalRecipients=[{studentId:'child-2'}];}
 for(let i=1;i<3;i++)f.links.push({studentId:`child-${i}`,student:{...f.student,id:`child-${i}`,userId:`learner-${i}`,houseMembership:{houseId:mixed&&i===2?'other-house':'house',qabilaGroup:mixed&&i===2?'Qabila Banu Hashim':'Qabila Banu Asad'}}});
 await f.setCertificatePublication(f.input);
 const rows=[...f.ledger.values()];assert.equal(rows.length,3);assert.ok(rows.every(row=>row.points===50));
 assert.ok(rows.every(row=>row.awardedAt.toISOString()==='2026-10-29T10:00:00.000Z'));
 assert.equal(f.award.featuredWeek,'2026-09-28');
 assert.equal(rows.filter(row=>row.houseId==='house').reduce((sum,row)=>sum+row.points,0),mixed?100:150);
 assert.equal(rows.filter(row=>row.houseId==='other-house').reduce((sum,row)=>sum+row.points,0),mixed?50:0);
});
for(const parent of [false,true])test(`${parent?'Mum':'Mumin'} cannot omit an unassigned child or use an unknown Qabila`,async()=>{
 for(const qabilaGroup of [null,'Not a Qabila']){
  const f=fixture({parent});if(!parent)f.award.secondStudentId='child-1';
  f.links.push({studentId:'child-1',student:{...f.student,id:'child-1',houseMembership:{houseId:'house',qabilaGroup}}});
  await assert.rejects(f.setCertificatePublication(f.input),/Assign.*Qabila/);
  assert.equal(f.ledger.size,0);assert.equal(f.emails.length,0);
 }
});


function editInput(f, changes = {}) {
  return { ...f.input, recipientName: "Corrected name", evidence: "Corrected award reason for the week", featuredWeek: f.award.featuredWeek || "", ...changes };
}

test("switching Mumin to Mumina and back updates the same public certificate, artwork key and notification without new email or extra points", async () => {
  const f = fixture({ delegate: true });
  Object.assign(f.award, { certificateKind: "boy", title: "Mumin of the Week" });
  await f.setCertificatePublication(f.input);
  const originalRow = f.ledger.get("award");
  const reason = "Excellent effort and kindness. ".repeat(8).slice(0, 240);
  await f.editWeeklyCertificate(editInput(f, { certificateKind: "girl", evidence: reason }));
  assert.equal(f.award.title, "Mumina of the Week");
  assert.equal(f.award.certificateKind, "girl");
  assert.equal(f.award.evidence, reason);
  assert.equal(f.award.recipientName, "Corrected name");
  assert.equal(f.award.certificateCode, "code");
  assert.equal(f.award.studentId, "child");
  assert.equal(f.award.awardedByUserId, "original-issuer");
  assert.equal(f.award.isPublic, true);
  assert.equal(f.ledger.get("award"), originalRow);
  assert.equal(originalRow.points, 150);
  assert.match(originalRow.reason, /^Mumina of the Week:/);
  assert.equal(f.notices.length, 2);
  assert.ok(f.notices.every(n => n.title.includes("Mumina") && Array.from(n.body).length <= 191));
  assert.equal(f.emails.length, 2);
  await f.editWeeklyCertificate(editInput(f, { certificateKind: "boy" }));
  assert.equal(f.award.title, "Mumin of the Week");
  assert.equal(f.award.certificateKind, "boy");
  assert.equal(f.emails.length, 2);
  assert.equal(f.ledger.size, 1);
});

test("editing a private group certificate preserves recipients, group title convention and visibility; moving week updates the retry key", async () => {
  const f = fixture();
  f.award.secondStudentId = "second";
  await f.editWeeklyCertificate(editInput(f, { recipientName: "One & Two", groupName: "Badr Class", certificateKind: "girl", featuredWeek: "2026-01-12" }));
  assert.equal(f.award.title, "Mumins of the Week");
  assert.equal(f.award.certificateKind, "girl");
  assert.equal(f.award.groupName, "Badr Class");
  assert.equal(f.award.featuredWeek, "2026-01-12");
  assert.equal(f.award.sourceId, "original-issuer:MUMIN_OF_WEEK:2026-01-12:pair:child:second");
  assert.equal(f.award.isPublic, false);
  assert.equal(f.award.secondStudentId, "second");
  assert.equal(f.ledger.size, 0);
  assert.equal(f.notices.length, 0);
  assert.equal(f.emails.length, 0);
  await assert.rejects(f.editWeeklyCertificate(editInput(f, { recipientName: "Only one" })), /one name per recipient/);
});

for (const published of [false, true]) test(`Guardian certificate editing retains the existing recipient and visibility (public=${published})`, async () => {
  const f = fixture({ parent: true });
  Object.assign(f.award, { badgeKey: "GUARDIAN_OF_WEEK", title: "Guardian of the Week", sourceId: "original-issuer:GUARDIAN_OF_WEEK:2026-01-05" });
  if (published) await f.setCertificatePublication(f.input);
  await f.editWeeklyCertificate(editInput(f, { featuredWeek: "2026-01-12" }));
  assert.equal(f.award.title, "Guardian of the Week");
  assert.equal(f.award.parentId, "mum");
  assert.equal(f.award.recipientName, "Corrected name");
  assert.equal(f.award.sourceId, "original-issuer:GUARDIAN_OF_WEEK:2026-01-12");
  assert.equal(f.award.isPublic, published);
  assert.equal(f.ledger.size, 0);
  assert.equal(f.notices.length, published ? 1 : 0);
  assert.equal(f.emails.length, published ? 1 : 0);
  if (published) assert.equal(f.notices[0].body, "Corrected award reason for the week");
});

for (const parent of [false, true]) for (const published of [false, true]) test(`manager deletes another issuer's ${parent ? "parent" : "student"} certificate (public=${published}) without deleting unrelated awards or notices`, async () => {
  const f = fixture({ parent, delegate: true });
  if (published) await f.setCertificatePublication(f.input);
  f.ledger.set("other-award", { sourceId: "other-award", points: 50 });
  f.notices.push({ href: "/certificates/other", body: "Unrelated" });
  const emailCount = f.emails.length;
  await f.deleteWeeklyCertificate(f.input);
  assert.ok(f.isDeleted());
  assert.equal(f.ledger.size, 1);
  assert.equal(f.ledger.get("other-award").points, 50);
  assert.equal(f.notices.length, 1);
  assert.equal(f.notices[0].href, "/certificates/other");
  assert.equal(f.emails.length, emailCount);
  await assert.rejects(f.deleteWeeklyCertificate(f.input), /not found/);
  await assert.rejects(f.setCertificatePublication(f.input), /not found/);
});

test("unauthorised, revoked and non-weekly certificates cannot be edited or deleted", async () => {
  const f = fixture({ allowed: false });
  await assert.rejects(f.editWeeklyCertificate(editInput(f)), /cannot manage/);
  await assert.rejects(f.deleteWeeklyCertificate(f.input), /cannot manage/);
  const g = fixture();
  g.award.badgeKey = "HELPER";
  await assert.rejects(g.editWeeklyCertificate(editInput(g)), /not found/);
  await assert.rejects(g.deleteWeeklyCertificate(g.input), /not found/);
  g.award.badgeKey = "MUMIN_OF_WEEK"; g.award.revokedAt = new Date();
  await assert.rejects(g.editWeeklyCertificate(editInput(g)), /not found/);
  assert.equal(g.isDeleted(), false);
});

test("invalid artwork, reason, name, or future/non-Monday week fails before any certificate mutation", async () => {
  const f = fixture();
  for (const [change, message] of [
    [{ certificateKind: "invalid" }, /Mumin or Mumina/],
    [{ evidence: "short" }, /12 to 240/],
    [{ recipientName: "" }, /1 to 80/],
    [{ featuredWeek: "2099-01-05" }, /valid current or past week/],
    [{ featuredWeek: "2026-01-13" }, /starting on Monday/],
  ]) await assert.rejects(f.editWeeklyCertificate(editInput(f, change)), message);
  assert.equal(f.award.recipientName, "Original name");
  assert.equal(f.award.evidence, "Kindness in class");
  assert.equal(f.certificateManagementErrorMessage({ code: "P2002" }), "A certificate already exists for this recipient and week.");
});


test("active admins manage existing weekly certificates without gaining award creation or publication permission", async () => {
  const f = fixture();
  f.actor.role = "ADMIN"; f.actor.email = "admin@example.com";
  assert.equal(permission.canManageWeeklyCertificates(f.actor), true);
  assert.equal(permission.canAwardWeeklyCertificates(f.actor), false);
  await assert.rejects(f.setCertificatePublication(f.input), /cannot manage/);
  await f.editWeeklyCertificate(editInput(f, { certificateKind: "girl" }));
  assert.equal(f.award.title, "Mumina of the Week");
  await f.editWeeklyCertificate(editInput(f, { certificateKind: "boy" }));
  assert.equal(f.award.title, "Mumin of the Week");
  assert.equal(f.award.certificateCode, "code");
  await f.deleteWeeklyCertificate(f.input);
  assert.ok(f.isDeleted());
});

test("inactive admins and family accounts cannot use weekly management actions", async () => {
  for (const [role, status] of [["ADMIN", "SUSPENDED"], ["PARENT", "ACTIVE"], ["STUDENT", "ACTIVE"], ["TEACHER", "SUSPENDED"]]) {
    const f = fixture();
    Object.assign(f.actor, { role, status });
    assert.equal(permission.canManageWeeklyCertificates(f.actor), false);
    await assert.rejects(f.editWeeklyCertificate(editInput(f)), /cannot manage/);
    await assert.rejects(f.deleteWeeklyCertificate(f.input), /cannot manage/);
    assert.equal(f.isDeleted(), false);
  }
});

test("admin weekly certificate management is exposed in history and on the actual certificate, not ordinary badge previews", () => {
  const history = fs.readFileSync("src/app/admin/rewards/history/page.tsx", "utf8");
  const preview = fs.readFileSync("src/app/certificates/[code]/page.tsx", "utf8");
  const actions = fs.readFileSync("src/app/teacher/certificate-actions.ts", "utf8");
  assert.match(history, /weekly && !a\.revokedAt && manageCertificates/);
  assert.match(history, /<CertificateManagement id=\{a\.id\}/);
  assert.match(preview, /award\.badgeKey === "MUMIN_OF_WEEK" && canManageWeeklyCertificates/);
  assert.match(preview, /<CertificateManagement id=\{award\.id\}/);
  assert.match(actions, /role === "ADMIN"\) return "\/admin\/rewards\/history\?tab=recognition&"/);
  assert.match(actions, /edited\.certificateCode/);
});
