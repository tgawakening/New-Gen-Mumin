import assert from "node:assert/strict";
import test from "node:test";
import { recognitionDate, newestRecognitionFirst } from "../src/lib/community/recognition-date.ts";
const award = (id, featuredWeek, uploaded) => ({id, featuredWeek, awardedAt: new Date(uploaded)});
test("late uploads use their selected week across month and year boundaries", () => {
 const old = award('old', '2025-12-29', '2026-12-06T12:00:00Z');
 const recent = award('recent', '2026-11-30', '2026-12-01T12:00:00Z');
 assert.deepEqual([old, recent].sort(newestRecognitionFirst).map(a=>a.id), ['recent','old']);
 assert.equal(recognitionDate(old).toISOString(), '2025-12-28T19:00:00.000Z');
});
test("invalid or missing weeks fall back and same-week ordering is stable", () => {
 for (const week of [null, '', '2026-02-30', '2026-12-01', 'invalid']) {
  const a = award('a', week, '2026-12-06T12:00:00Z');
  assert.equal(recognitionDate(a), a.awardedAt);
 }
 const a=award('a','2026-11-30','2026-12-01T12:00:00Z');
 const b=award('b','2026-11-30','2026-12-02T12:00:00Z');
 assert.deepEqual([a,b].sort(newestRecognitionFirst).map(a=>a.id), ['b','a']);
});
