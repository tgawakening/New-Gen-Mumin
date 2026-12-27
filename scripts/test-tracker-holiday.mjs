import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

function load(path, dependencies = {}, DateImpl = Date) {
  const exports = {}, names = [];
  const js = stripTypeScriptTypes(readFileSync(path,'utf8'), { mode: 'transform' })
    .replace(/^import "server-only";$/gm, '')
    .replace(/^import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?$/gm, (_, bindings, id) => 'const {' + bindings + '}=require(' + JSON.stringify(id) + ');')
    .replace(/^export\s+(async function|function|const|class)\s+(\w+)/gm, (_, kind, name) => { names.push(name); return kind + ' ' + name; });
  vm.runInNewContext(js + '\n' + names.map(name => 'exports.' + name + '=' + name).join('\n'), {
    exports, Date: DateImpl, Intl, Set, Map, FormData,
    require: id => { if (!(id in dependencies)) throw new Error('Unexpected dependency: '+ id); return dependencies[id]; }
  });
  return exports;
}

const holiday = load('src/lib/community/tracker-holiday.ts');
const path = '@/lib/community/tracker-holiday';
const fixedDate = (iso) => class extends Date { constructor(...args) { super(...(args.length ? args : [iso])); } };
const sentinel = new Error('Reached normal workflow');

test('holiday is inclusive and automatically ends on January 5', () => {
  for (const day of ['2026-12-27','2026-12-31','2027-01-01','2027-01-04']) assert.equal(holiday.isTrackerHolidayDate(day), true);
  for (const day of ['2026-12-26','2027-01-05','2027-12-27']) assert.equal(holiday.isTrackerHolidayDate(day), false);
});

function fardhFixture(iso) {
  const reminders = [], emails = [];
  const services = load('src/lib/community/fardh-tracker.ts', {
    [path]: holiday,
    '@/lib/db': { db: { notification: { findFirst: async () => null, create: async ({data}) => reminders.push(data) }, emailLog: { findFirst: async () => { emails.push('checked'); return { id: 'sent' }; } } } },
    '@prisma/client': { Prisma: {} },
    '@/lib/community/house-points': { ensureStudentHouseMembership: async () => { throw sentinel; } },
  }, fixedDate(iso));
  return { services, reminders, emails };
}

test('Fardh blocks all saves during the break, without entering the points workflow', async () => {
  const {services} = fardhFixture('2026-12-28T12:00:00Z');
  for (const dayKey of ['2026-12-26', '2026-12-27', '2026-12-28']) {
    await assert.rejects(services.saveFardhDay({studentId:'student',dayKey,timezone:'Asia/Karachi',prayers:['fajr']}), holiday.TrackerHolidayError);
  }
});

test('Fardh reopens January 5 but holiday dates stay exempt from backfill', async () => {
  const {services} = fardhFixture('2027-01-05T01:00:00Z');
  await assert.rejects(services.saveFardhDay({studentId:'student',dayKey:'2027-01-04',timezone:'Asia/Karachi',prayers:['fajr']}), holiday.TrackerHolidayError);
  for (const dayKey of ['2026-12-26','2027-01-05']) {
    await assert.rejects(services.saveFardhDay({studentId:'student',dayKey,timezone:'Asia/Karachi',prayers:['fajr']}), e => e === sentinel);
  }
});

test('reminders and launch emails stay silent during the break, and skip holiday catch-up', async () => {
  const during = fardhFixture('2027-01-04T18:00:00Z');
  await during.services.ensureFardhReminder('user','/parent/fardh-tracker','Asia/Karachi');
  await during.services.ensureFardhLaunchEmail({toEmail:'test@example.test',recipientName:'Demo',trackerPath:'/parent/fardh-tracker',timezone:'Asia/Karachi'});
  assert.equal(during.reminders.length,0); assert.equal(during.emails.length,0);
  const morning = fardhFixture('2027-01-05T07:00:00Z');
  await morning.services.ensureFardhReminder('user','/parent/fardh-tracker','Asia/Karachi');
  assert.equal(morning.reminders.length,0);
  const evening = fardhFixture('2027-01-05T16:00:00Z');
  await evening.services.ensureFardhReminder('user','/parent/fardh-tracker','Asia/Karachi');
  assert.equal(evening.reminders.length,1); assert.match(evening.reminders[0].title,/2027-01-05/);
});

function sunnahFixture(day, description) {
  const services = load('src/lib/community/quest.ts', {
    [path]: holiday,
    '@/lib/community/tracker-rollover': {},
    '@/lib/community/point-display': {},
    '@prisma/client': { MissionKind:{DAILY:'DAILY',REFLECTION:'REFLECTION'}, MissionQuestionType:{MCQ:'MCQ',TRUE_FALSE:'TRUE_FALSE',SHORT_REFLECTION:'SHORT_REFLECTION'}, MissionStatus:{PUBLISHED:'PUBLISHED'}, Prisma:{} },
    '@/lib/db': {db:{mission:{findUnique:async()=>({id:'mission',description,status:'PUBLISHED'})},$transaction:async()=>{throw sentinel;}}},
    '@/lib/community/point-awards': {pointDayKey:()=>day,HOUSE_POINT_RULES:{}},
    '@/lib/google-drive/materials': {},
    '@/lib/community/house-points': {},
  });
  return () => services.submitMissionAttempt({missionId:'mission',studentId:'student',studentName:'Example',formData:new FormData()});
}

test('Sunnah blocks holiday submissions before membership, images, attempt or point writes', async()=>{
  for(const day of ['2026-12-27','2027-01-04']) await assert.rejects(sunnahFixture(day,'__SUNNAH_TRACKER__:{}')(), holiday.TrackerHolidayError);
  // The next normal day and unrelated missions still reach the original workflow.
  await assert.rejects(sunnahFixture('2027-01-05','__SUNNAH_TRACKER__:{}')(), e=>e===sentinel);
  await assert.rejects(sunnahFixture('2026-12-28','Regular mission')(), e=>e===sentinel);
});
