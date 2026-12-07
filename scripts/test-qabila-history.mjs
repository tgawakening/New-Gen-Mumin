import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import ts from "typescript";
const require = createRequire(import.meta.url);
const { Prisma } = require("@prisma/client");
function load(path, deps) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, Date, URL, console, require: name => name === "server-only" ? {} : deps[name] });
  return exports;
}
const qabilas = load("src/lib/community/qabilas.ts", {});
const qabila = "Qabila Banu Hashim";
const asOf = new Date("2026-10-29T12:00:00Z");
function fixture() {
  const sql = new DatabaseSync(":memory:");
  sql.function("CONCAT", (...values) => values.join(""));
  sql.function("JSON_UNQUOTE", value => value);
  sql.function("DAYOFWEEK", value => { const d = new Date(`${value}T00:00:00Z`); return Number.isNaN(d.getTime()) ? null : d.getUTCDay() + 1; });
  sql.function("CONVERT_TZ", (value, _from, _to) => { const d = new Date(value.replace(" ", "T") + "+05:00"); return Number.isNaN(d.getTime()) ? null : d.toISOString(); });
  sql.exec(`CREATE TABLE HousePointLedger(id TEXT, studentId TEXT, points INTEGER, reason TEXT, sourceType TEXT, sourceId TEXT, awardedAt TEXT);
    CREATE TABLE RecognitionAward(id TEXT, featuredWeek TEXT);
    CREATE TABLE ParentRecognitionAward(id TEXT, featuredWeek TEXT);
    CREATE TABLE MissionAttempt(id TEXT, studentId TEXT, submissionDay TEXT, submittedAt TEXT);
    CREATE TABLE MissionAnswer(id TEXT, attemptId TEXT, createdAt TEXT);
    CREATE TABLE QuizLiveSession(id TEXT, quizId TEXT, status TEXT, endedAt TEXT);
    CREATE TABLE QuizLiveSeat(sessionId TEXT, studentId TEXT, joinedAt TEXT);
    CREATE TABLE QuizAttempt(id TEXT, quizId TEXT, studentId TEXT, submittedAt TEXT, autoScore INTEGER, manualScore INTEGER);
    CREATE TABLE QuizAnswer(id TEXT, attemptId TEXT, isCorrect INTEGER, answer TEXT);
    CREATE TABLE Quiz(id TEXT, title TEXT);
    CREATE TABLE QuizQuestion(id TEXT, quizId TEXT);
    CREATE TABLE QuizLiveResponse(id TEXT, sessionId TEXT, studentId TEXT, isCorrect INTEGER, earnedPoints INTEGER, answer TEXT, answeredAt TEXT);
    INSERT INTO Quiz VALUES('quiz','Seerah quiz');
    INSERT INTO QuizLiveSession VALUES('session','quiz','ENDED','2026-10-28T10:05:00.000Z');
    INSERT INTO QuizQuestion VALUES('q1','quiz'),('q2','quiz'),('q3','quiz'),('q4-added-later','quiz');`);
  const at = "2026-10-28T10:00:00.000Z";
  const insertResponse = sql.prepare("INSERT INTO QuizLiveResponse VALUES(?,?,?,?,?,?,?)");
  for (const [id, student, correct, points] of [["r1", "a", 1, 5], ["r2", "a", 0, 0], ["r3", "a", 1, 10], ["r4", "b", 0, 0]]) insertResponse.run(id, "session", student, correct, points, JSON.stringify({ value: "answer", questionCount: 3 }), at);
  const ledger = sql.prepare("INSERT INTO HousePointLedger(id,studentId,points,reason,sourceType,sourceId,awardedAt) VALUES(?,?,?,?,?,?,?)");
  const add = (id, points, source, sourceId = id, student = "a", date = at) => ledger.run(id, student, points, "Recorded activity", source, sourceId, date);
  add("l1", 5, "QUIZ_LIVE_ANSWER", "r1"); add("l3", 10, "QUIZ_LIVE_ANSWER", "r3");
  add("prayer1", 25, "FARDH_PRAYER", "2026-10-28:fajr"); add("prayer2", 15, "FARDH_PRAYER", "2026-10-28:dhuhr");
  add("attendance", 20, "ATTENDANCE_ON_TIME"); add("bonus", 10, "QUIZ_LIVE_COMPLETE", "quiz"); add("adjustment", -5, "TEACHER_MANUAL_REVERSAL");
  let membershipQuery;
  const familyLinks = [], mumAwards = [];
  const names = [{ studentId: "a", student: { displayName: "Learner A", user: { firstName: "A", lastName: "" } } }, { studentId: "b", student: { displayName: "Learner B", user: { firstName: "B", lastName: "" } } }];
  const db = {
    parentStudent: { findMany: async query => familyLinks.filter(link => query.where.studentId.in.includes(link.studentId)) },
    parentRecognitionAward: { findMany: async query => mumAwards.filter(award => query.where.id.in.includes(award.id) && award.isPublic && !award.revokedAt) },
    houseMembership: { findMany: async query => { membershipQuery = query; return names; } },
    housePointLedger: { findMany: async query => sql.prepare(`SELECT id, sourceId FROM HousePointLedger WHERE id IN (${query.where.id.in.map(() => '?').join(',')})`).all(...query.where.id.in), groupBy: async query => sql.prepare(`SELECT studentId, SUM(points) total FROM HousePointLedger WHERE studentId IN (${query.where.studentId.in.map(() => "?").join(",")}) AND awardedAt <= ? GROUP BY studentId`).all(...query.where.studentId.in, query.where.awardedAt.lte.toISOString()).map(row => ({ studentId: row.studentId, _sum: { points: row.total } })) },
    $queryRaw: async query => {
      // Exercise the real grouped query with SQLite fixtures. Adapt only MySQL's LEFT function.
      const text = query.sql.replace(/LEFT\(([^,]+),\s*(\d+)\)/g, "SUBSTR($1, 1, $2)");
      return sql.prepare(text).all(...query.values.map(value => value instanceof Date ? value.toISOString() : value));
    },
  };
  const service = load("src/lib/community/qabila-history.ts", { "@prisma/client": { Prisma }, "@/lib/db": { db }, "./qabilas": qabilas, "./weekly-ledger-date": load("src/lib/community/weekly-ledger-date.ts", { "@prisma/client": { Prisma } }) });
  const period = load("src/lib/community/point-period-totals.ts", {"@prisma/client":{Prisma},"@/lib/db":{db},"./weekly-ledger-date":load("src/lib/community/weekly-ledger-date.ts",{"@prisma/client":{Prisma}})});
  return { service, period, sql, add, familyLinks, mumAwards, membershipQuery: () => membershipQuery, close: () => sql.close() };
}
test("history totals reconcile with full quiz scores, prayers, attendance, bonuses and negative adjustments", async () => {
  const f = fixture(); try {
    const history = await f.service.getQabilaHistory({ qabila, page: 1, asOf });
    assert.equal(history.totalPoints, 80);
    assert.equal(history.events.reduce((sum, event) => sum + event.points, 0), 80);
    assert.equal(history.members.find(m => m.id === "b").points, 0);
    assert.equal(history.totalEvents, 6);
    assert.ok(f.membershipQuery().where.qabilaGroup.in.includes("Boys Qabila A"));
  } finally { f.close(); }
});
test("one quiz row shows earned points, 2/3 correct and the original denominator after a question is added", async () => {
  const f = fixture(); try {
    const history = await f.service.getQabilaHistory({ qabila, page: 1, asOf });
    const quiz = history.events.find(event => event.id === "quiz:session:a");
    assert.equal(quiz.points, 15); assert.equal(quiz.quizEarnedPoints, 15);
    assert.equal(quiz.score.correct, 2); assert.equal(quiz.score.total, 3);
    assert.equal(quiz.score.historicalTotal, false);
    assert.equal(history.events.find(event => event.id === "quiz:session:b").score.correct, 0);
  } finally { f.close(); }
});
test("pagination has no duplicate events and excludes activity newer than its snapshot", async () => {
  const f = fixture(); try {
    for (let i = 0; i < 25; i++) f.add(`task-${i}`, 1, "HOMEWORK_SUBMITTED");
    const first = await f.service.getQabilaHistory({ qabila, page: 1, asOf });
    f.add("newer", 99, "SUNNAH_DAILY", "newer", "a", "2026-10-30T10:00:00.000Z");
    const second = await f.service.getQabilaHistory({ qabila, page: 2, asOf });
    assert.equal(first.totalEvents, 31); assert.equal(second.totalEvents, 31);
    assert.equal(first.events.length, 10); assert.equal(second.events.length, 10);
    assert.equal(new Set([...first.events, ...second.events].map(event => event.id)).size, 20);
    assert.equal(second.totalPoints, 105);
  } finally { f.close(); }
});

test("Sunnah daily submission and completed tasks appear once with saved 7/8 count and total credit", async () => {
  const f = fixture(); try {
    f.sql.exec("INSERT INTO MissionAttempt VALUES('sunnah','a','2026-10-28','2026-10-28T10:00:00.000Z')");
    for (let i = 0; i < 8; i++) f.sql.prepare('INSERT INTO MissionAnswer VALUES(?,?,?)').run(`answer-${i}`,'sunnah','2026-10-28T10:00:00.000Z');
    f.sql.prepare('INSERT INTO MissionAnswer VALUES(?,?,?)').run('future-answer','sunnah','2026-10-30T10:00:00.000Z');
    f.add('daily',5,'SUNNAH_DAILY','2026-10-28');
    for (let i = 0; i < 7; i++) f.add(`sunnah-${i}`,10,'SUNNAH_TASK',`2026-10-28:task-${i}`);
    const history = await f.service.getQabilaHistory({ qabila, page: 1, asOf });
    const tracker = history.events.filter(event => event.label.startsWith('Daily Sunnah tracker:'));
    assert.equal(tracker.length,1);
    assert.equal(tracker[0].label,'Daily Sunnah tracker: 7/8 Sunnahs completed (2026-10-28)');
    assert.equal(tracker[0].points,75);
    assert.equal(history.totalPoints,155); assert.equal(history.totalEvents,7);
    assert.equal(history.events.reduce((sum,event) => sum + event.points,0),155);
  } finally { f.close(); }
});

test("tracker grouping keeps children and days separate and does not invent a missing denominator", async () => {
  const f = fixture(); try {
    f.add('daily-a',5,'SUNNAH_DAILY','2026-10-28');
    f.add('task-a',10,'SUNNAH_TASK','2026-10-28:task');
    f.add('daily-b',5,'SUNNAH_DAILY','2026-10-28','b');
    f.add('yesterday',10,'SUNNAH_TASK','2026-10-27:task');
    const history = await f.service.getQabilaHistory({ qabila, page: 1, asOf });
    const tracker = history.events.filter(event => event.label.startsWith('Daily Sunnah tracker:'));
    assert.equal(tracker.length,3);
    assert.ok(tracker.some(event => event.studentId === 'b' && event.points === 5 && event.label.includes('0 Sunnahs completed')));
    assert.ok(tracker.some(event => event.studentId === 'a' && event.points === 15 && event.label.includes('2026-10-28')));
    assert.ok(tracker.some(event => event.points === 10 && event.label.includes('2026-10-27')));
    assert.ok(tracker.every(event => !event.label.includes('/')));
  } finally { f.close(); }
});

test("Fardh rows combine same-day prayers while certificates remain individual and date descending", async () => {
  const f = fixture(); try {
    f.add('mumin-award',150,'RECOGNITION_MUMIN_OF_WEEK','award-a','a','2026-10-28T12:00:00.000Z');
    f.add('mum-award',150,'PARENT_RECOGNITION_MUM_OF_WEEK','award-b','a','2026-10-28T13:00:00.000Z');
    const history = await f.service.getQabilaHistory({ qabila, page: 1, asOf });
    assert.equal(history.events[0].label,'Mum of the Week certificate');
    assert.equal(history.events[1].label,'Mumin of the Week certificate');
    assert.equal(history.events[0].points,150); assert.equal(history.events[1].points,150);
    const prayer = history.events.filter(event => event.label.startsWith('Fardh tracker:'));
    assert.equal(prayer.length,1); assert.equal(prayer[0].points,40);
    assert.equal(prayer[0].label,'Fardh tracker: 2/5 prayers completed (2026-10-28)');
    assert.ok(history.events.every((event,i,events) => !i || event.occurredAt <= events[i-1].occurredAt));
  } finally { f.close(); }
});

test("46 prayers entered together remain ten actual tracker days, never 46 prayers for one day", async () => {
  const f = fixture(); try {
    f.sql.exec('DELETE FROM HousePointLedger');
    const prayers = [['fajr',25],['dhuhr',15],['asr',15],['maghrib',15],['isha',25]];
    for (let i = 0; i < 46; i++) {
      const day = `2026-10-${18 + Math.floor(i / 5)}`;
      const [prayer,points] = prayers[i % 5];
      f.add(`backfill-${i}`,points,'FARDH_PRAYER',`${day}:${prayer}`);
    }
    const events = await f.service.readContributionEvents([{id:'a',name:'Learner A'}],asOf,100);
    const tracker = events.filter(event => event.label.startsWith('Fardh tracker:'));
    assert.equal(tracker.length,10);
    assert.equal(tracker.reduce((sum,event) => sum + event.points,0),880);
    assert.ok(tracker.every(event => /[1-5]\/5 prayers completed/.test(event.label)));
    assert.ok(tracker.some(event => event.label.includes('2026-10-18')));
    assert.ok(tracker.some(event => event.label.includes('2026-10-27')));
  } finally { f.close(); }
});
test("learner filtering returns only that member and rejects unrelated IDs", async () => {
  const f = fixture(); try {
    const history = await f.service.getQabilaHistory({ qabila, page: 1, studentId: "b", asOf });
    assert.equal(history.events.length, 1); assert.equal(history.events[0].studentId, "b");
    await assert.rejects(f.service.getQabilaHistory({ qabila, page: 1, studentId: "outsider", asOf }), /not in this Qabila/);
  } finally { f.close(); }
});

test("weekly certificate history shows both 150-point credits on the credited child's Qabila without unrelated activity", async () => {
  const f = fixture(); try {
    f.add('mumin-certificate', 150, 'RECOGNITION_MUMIN_OF_WEEK', 'mumin-award');
    f.add('mum-certificate', 150, 'PARENT_RECOGNITION_MUM_OF_WEEK', 'mum-award');
    for (let i = 0; i < 20; i++) f.add(`newer-homework-${i}`, 10, 'HOMEWORK_SUBMITTED');
    const history = await f.service.getQabilaHistory({ qabila: 'Qabila Banu Asad', page: 1, asOf, activity: 'certificates' });
    assert.equal(history.totalEvents, 2); assert.equal(history.totalPages, 1);
    assert.equal(history.events.reduce((sum, event) => sum + event.points, 0), 300);
    assert.equal(history.totalPoints, 580);
    assert.deepEqual(Array.from(history.events, event => event.label).sort(), ['Mum of the Week certificate', 'Mumin of the Week certificate']);
    assert.ok(history.events.every(event => event.studentId === 'a' && event.name === 'Learner A'));
    const empty = await f.service.getQabilaHistory({ qabila: 'Qabila Banu Asad', page: 1, asOf, activity: 'certificates', studentId: 'b' });
    assert.equal(empty.events.length, 0);
  } finally { f.close(); }
});

test("weekly certificate filter paginates older credits without changing the Qabila total", async () => {
  const f = fixture(); try {
    for (let i = 0; i < 15; i++) f.add(`certificate-${i}`, 150, 'RECOGNITION_MUMIN_OF_WEEK');
    const first = await f.service.getQabilaHistory({ qabila, page: 1, asOf, activity: 'certificates' });
    const second = await f.service.getQabilaHistory({ qabila, page: 2, asOf, activity: 'certificates' });
    assert.equal(first.totalEvents, 15); assert.equal(second.totalPages, 2);
    assert.equal(first.events.length, 10); assert.equal(second.events.length, 5);
    assert.equal(new Set([...first.events,...second.events].map(event => event.id)).size,15);
    assert.equal(first.totalPoints, second.totalPoints);
  } finally { f.close(); }
});

test("certificate rows show the awarded mum's name and a recorded mother below the child's name", async () => {
  const f = fixture(); try {
    f.add('mum-share',75,'PARENT_RECOGNITION_MUM_OF_WEEK','mum-award');
    f.add('mumin-credit',150,'RECOGNITION_MUMIN_OF_WEEK');
    f.mumAwards.push({id:'mum-award',recipientName:'Javeria Khurram',isPublic:true,revokedAt:null,parent:{user:{firstName:'Account',lastName:'Name'}}});
    f.familyLinks.push({studentId:'a',relation:'Father',parent:{user:{firstName:'Father',lastName:'Name'}}},{studentId:'a',relation:'Mother',parent:{user:{firstName:'Recorded',lastName:'Mother'}}});
    const events = await f.service.readContributionEvents([{id:'a',name:'Child'}],asOf,20);
    const mum=events.find(event=>event.id==='mum-share'), mumin=events.find(event=>event.id==='mumin-credit');
    assert.equal(mum.name,'Child'); assert.equal(mum.familyName,'Javeria Khurram'); assert.equal(mum.familyLabel,'Mother'); assert.equal(mum.points,75);
    assert.equal(mumin.familyName,'Recorded Mother'); assert.equal(mumin.familyLabel,'Mother');
    assert.ok(events.filter(event=>!['mum-share','mumin-credit'].includes(event.id)).every(event=>!event.familyName));
  } finally { f.close(); }
});

test("an unspecified guardian is labelled Parent and private mum details are not disclosed", async () => {
  const f = fixture(); try {
    f.add('mumin-credit',150,'RECOGNITION_MUMIN_OF_WEEK');
    f.add('old-mum-credit',75,'PARENT_RECOGNITION_MUM_OF_WEEK','private-award');
    f.familyLinks.push({studentId:'a',relation:'Guardian',parent:{user:{firstName:'Linked',lastName:'Parent'}}});
    f.mumAwards.push({id:'private-award',recipientName:'Private Mum',isPublic:false,revokedAt:null,parent:{user:{firstName:'Private',lastName:'Mum'}}});
    const events=await f.service.readContributionEvents([{id:'a',name:'Child'}],asOf,20);
    assert.equal(events.find(event=>event.id==='mumin-credit').familyLabel,'Parent');
    assert.equal(events.find(event=>event.id==='mumin-credit').familyName,'Linked Parent');
    assert.equal(events.find(event=>event.id==='old-mum-credit').familyName,undefined);
  } finally { f.close(); }
});
test("history keeps orphaned old ledger credit rather than silently dropping points", async () => {
  const f = fixture(); try {
    f.add("orphan", 7, "QUIZ_LIVE_ANSWER", "removed-response");
    const history = await f.service.getQabilaHistory({ qabila, page: 1, asOf });
    assert.equal(history.totalPoints, 87);
    assert.equal(history.events.reduce((sum, event) => sum + event.points, 0), 87);
  } finally { f.close(); }
});

test("ordinary quiz marks are shown once, including students with zero-score submissions", async () => {
  const f = fixture(); try {
    f.sql.exec(`INSERT INTO QuizAttempt VALUES('normal','quiz','b','2026-10-28T11:00:00.000Z',20,20),('zero','quiz','a','2026-10-28T11:05:00.000Z',0,0);
      INSERT INTO QuizAnswer VALUES('a1','normal',1,'{"questionCount":5}'),('a2','normal',1,'{"questionCount":5}'),('a3','normal',0,'{"questionCount":5}'),('a4','normal',0,'{"questionCount":5}'),('a5','normal',0,'{"questionCount":5}'),('zero1','zero',0,'{"questionCount":5}');`);
    f.add('normal-credit', 20, 'QUIZ', 'normal', 'b');
    const history = await f.service.getQabilaHistory({ qabila, page: 1, asOf });
    const normal = history.events.find(event => event.id === 'quiz-attempt:normal');
    assert.equal(normal.points, 20); assert.equal(normal.quizEarnedPoints, 20); assert.equal(normal.score.correct, 2); assert.equal(normal.score.total, 5); assert.equal(normal.score.historicalTotal, false);
    assert.equal(history.events.filter(event => event.id === 'normal-credit').length, 0);
    const zero = history.events.find(event => event.id === 'quiz-attempt:zero');
    assert.equal(zero.points, 0); assert.equal(zero.score.correct, 0);
    assert.equal(history.totalPoints, 100); assert.equal(history.events.reduce((sum, event) => sum + event.points, 0), 100);
  } finally { f.close(); }
});

test("joined learners without saved answers are visible without inventing quiz marks", async () => {
  const f = fixture(); try {
    f.sql.exec(`INSERT INTO QuizLiveSession VALUES('no-answers','quiz','ENDED','2026-10-28T11:00:00.000Z'),('ongoing','quiz','LIVE',NULL);
      INSERT INTO QuizLiveSeat VALUES('no-answers','b','2026-10-28T10:15:00.000Z'),('no-answers','a',NULL),('ongoing','a','2026-10-28T11:15:00.000Z'),('session','a','2026-10-28T09:00:00.000Z');`);
    const history = await f.service.getQabilaHistory({ qabila, page: 1, asOf });
    const joined = history.events.find(event => event.id === 'quiz-joined:no-answers:b');
    assert.match(joined.label, /joined, but no answers recorded/); assert.equal(joined.score, null); assert.equal(joined.quizEarnedPoints, null); assert.equal(joined.points, 0);
    assert.equal(history.events.filter(event => event.id.startsWith('quiz-joined:')).length, 1);
    assert.equal(history.totalPoints, 80);
  } finally { f.close(); }
});

test("manually graded answers retain their score without a fabricated zero-correct fraction", async () => {
  const f = fixture(); try {
    f.sql.exec(`INSERT INTO QuizAttempt VALUES('manual','quiz','b','2026-10-28T11:00:00.000Z',0,30);
      INSERT INTO QuizAnswer VALUES('reflection','manual',NULL,'{"questionCount":5}');`);
    f.add('manual-result', 30, 'QUIZ', 'manual', 'b');
    const history = await f.service.getQabilaHistory({ qabila, page: 1, asOf });
    const result = history.events.find(event => event.id === 'quiz-attempt:manual');
    assert.equal(result.quizEarnedPoints, 30); assert.equal(result.points, 30); assert.equal(result.score, null);
  } finally { f.close(); }
});
function endpoint(user) {
  let received;
  const route = load("src/app/api/community/qabila-contributions/route.ts", {
    "next/server": { NextResponse: { json: (body, options) => ({ body, ...options }) } },
    "@/lib/auth/session": { getCurrentSession: async () => user ? { user } : null },
    "@/lib/community/qabilas": qabilas,
    "@/lib/community/qabila-history": { getQabilaHistory: async query => { received = query; return { events: [] }; } },
  });
  return { run: query => route.GET({ url: `https://genmumin.com/api/community/qabila-contributions?${query}` }), received: () => received };
}
test("contribution endpoint requires a parent, teacher or admin session", async () => {
  assert.equal((await endpoint(null).run("qabila=Boys%20Qabila%20A")).status, 401);
  assert.equal((await endpoint({ role: "STUDENT" }).run("qabila=Boys%20Qabila%20A")).status, 403);
  const parent = endpoint({ role: "PARENT" });
  assert.ok((await parent.run("qabila=Girls%20Qabila%20B")).body.events);
  assert.equal(parent.received().qabila, "Qabila Banu Zuhra");
});
test("endpoint rejects invalid Qabila names, pages and future snapshots", async () => {
  const parent = endpoint({ role: "PARENT" });
  for (const query of ["qabila=unknown", "qabila=Boys%20Qabila%20A&page=-1", "qabila=Boys%20Qabila%20A&page=1.5", "qabila=Boys%20Qabila%20A&asOf=2999-01-01"]) assert.equal((await parent.run(query)).status, 400);
});

test("certificate activity filter reaches the shared endpoint for every authorized portal", async () => {
  for (const role of ['PARENT', 'TEACHER', 'ADMIN']) {
    const route = endpoint({ role });
    assert.ok((await route.run('qabila=Qabila%20Banu%20Asad&activity=certificates')).body.events);
    assert.equal(route.received().activity, 'certificates');
    assert.equal((await route.run('qabila=Qabila%20Banu%20Asad&activity=unknown')).status,400);
  }
});

test("backdated Mum and Mumin certificates sort by award week before pagination without changing totals", async () => {
  const f = fixture(); try {
    for (let i = 0; i < 15; i++) {
      const mum = i % 2 === 0;
      f.sql.prepare(`INSERT INTO ${mum ? 'ParentRecognitionAward' : 'RecognitionAward'} VALUES(?,?)`).run(`award-${i}`, '2026-09-28');
      f.add(`backdated-${i}`, 150, mum ? 'PARENT_RECOGNITION_MUM_OF_WEEK' : 'RECOGNITION_MUMIN_OF_WEEK', `award-${i}`, 'a', '2026-10-29T11:00:00.000Z');
    }
    const first = await f.service.getQabilaHistory({ qabila, page: 1, asOf });
    const second = await f.service.getQabilaHistory({ qabila, page: 2, asOf });
    assert.equal(first.totalEvents, 21);
    assert.equal(first.totalPoints, 2330);
    assert.equal(first.events.slice(0, 6).some(e => e.id.startsWith('backdated-')), false);
    assert.ok(second.events.every(e => e.occurredAt === '2026-09-27T19:00:00.000Z'));
    assert.equal(new Set([...first.events, ...second.events].map(e => e.id)).size, 20);
    f.sql.prepare('INSERT INTO RecognitionAward VALUES(?,?)').run('future-upload', '2026-09-28');
    f.add('future-upload', 150, 'RECOGNITION_MUMIN_OF_WEEK', 'future-upload', 'a', '2026-10-30T10:00:00.000Z');
    assert.equal((await f.service.getQabilaHistory({ qabila, page: 1, asOf })).totalEvents, 21);
  } finally { f.close(); }
});
test("legacy certificates without a valid selected week retain their recorded date", async () => {
  const f = fixture(); try {
    f.sql.prepare('INSERT INTO RecognitionAward VALUES(?,?)').run('legacy', null);
    f.add('legacy', 150, 'RECOGNITION_MUMIN_OF_WEEK', 'legacy', 'a', '2026-10-29T11:00:00.000Z');
    const history = await f.service.getQabilaHistory({ qabila, page: 1, asOf });
    assert.equal(history.events[0].id, 'legacy');
    assert.equal(history.events[0].occurredAt, '2026-10-29T11:00:00.000Z');
  } finally { f.close(); }
});

test("recent leaderboard selects by award week before its bounded window", async () => {
 const f = fixture(); try {
  f.sql.exec("ALTER TABLE HousePointLedger ADD COLUMN houseId TEXT DEFAULT 'house'; CREATE TABLE HouseMembership(studentId TEXT, qabilaGroup TEXT); INSERT INTO HouseMembership VALUES('a','group')");
  for (let i=0;i<110;i++) {
   f.sql.prepare('INSERT INTO RecognitionAward VALUES(?,?)').run(`old-${i}`, '2026-09-28');
   f.add(`late-${i}`, 150, 'RECOGNITION_MUMIN_OF_WEEK', `old-${i}`, 'a', '2026-10-29T11:00:00.000Z');
  }
  // Add a distinct learner with recent activity which backdated uploads must not bury.
  f.add('recent-learner', 20, 'ATTENDANCE_ON_TIME', 'recent-learner', 'c', '2026-10-28T11:00:00.000Z');
  f.sql.exec("INSERT INTO HouseMembership VALUES('c','group')");
  const db = {
   house: {findUnique: async () => null},
   $queryRaw: async query => f.sql.prepare(query.sql).all(...query.values),
   housePointLedger: {findMany: async query => f.sql.prepare(`SELECT * FROM HousePointLedger WHERE id IN (${query.where.id.in.map(()=>'?').join(',')})`).all(...query.where.id.in).map(row=>({...row, awardedAt:new Date(row.awardedAt), house:{slug:'red-house'},student:{displayName:row.studentId,user:{firstName:row.studentId,lastName:''}}}))}
  };
  const service = load('src/lib/community/house-points.ts', {'@prisma/client':{Prisma},'@/lib/db':{db},'@/lib/community/point-display':{pointActivityReason:(_source,reason)=>reason},'./weekly-ledger-date':load('src/lib/community/weekly-ledger-date.ts',{'@prisma/client':{Prisma}})});
  const events = await service.getRecentHousePointEvents('house', 2);
  assert.equal(events[0].studentId, 'c');
  assert.equal(events[0].awardedAt.toISOString(),'2026-10-28T11:00:00.000Z');
  assert.equal((await service.getRecentHousePointEvents('house',2,'group'))[0].studentId,'c');
 } finally { f.close(); }
});

test('period totals use award weeks, not upload dates, while preserving all-time credits and snapshot security',async()=>{
 const f=fixture();try{
  f.sql.prepare('INSERT INTO RecognitionAward VALUES(?,?)').run('old','2026-09-28');
  f.add('old-credit',150,'RECOGNITION_MUMIN_OF_WEEK','old','a','2026-10-29T10:00:00.000Z');
  f.sql.prepare('INSERT INTO ParentRecognitionAward VALUES(?,?)').run('mum-current','2026-10-26');
  f.add('mum-current',150,'PARENT_RECOGNITION_MUM_OF_WEEK','mum-current');
  f.sql.prepare('INSERT INTO RecognitionAward VALUES(?,?)').run('group-current','2026-10-26');
  for(const id of ['a','b','c'])f.add(`group-${id}`,50,'RECOGNITION_MUMIN_OF_WEEK','group-current',id);
  f.add('negative',-10,'TEACHER_MANUAL_REVERSAL');
  const sum=rows=>rows.reduce((total,row)=>total+row.points,0);
  const since=new Date('2026-10-22T12:00:00Z');
  assert.equal(sum(await f.period.readPointPeriodTotals(since,asOf)),370);
  assert.equal(f.sql.prepare('SELECT SUM(points) n FROM HousePointLedger').get().n,520);
  f.sql.prepare('INSERT INTO RecognitionAward VALUES(?,?)').run('future-post','2026-10-26');
  f.add('future-post',150,'RECOGNITION_MUMIN_OF_WEEK','future-post','a','2026-10-30T10:00:00.000Z');
  assert.equal(sum(await f.period.readPointPeriodTotals(since,asOf)),370);
  assert.equal(sum(await f.period.readPointPeriodTotals(new Date('2026-09-20T00:00:00Z'),new Date('2026-10-05T00:00:00Z'))),0);
 }finally{f.close();}
});
