import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ensureStudentHouseMembership } from "@/lib/community/house-points";
import { attendanceDayKey, deduplicateAttendance, usesVerifiedAttendancePolicy } from "@/lib/live-classes/attendance-policy";
import { attendancePointKey, attendancePointState, lockAttendanceStudent, parentAttendancePointDelta, type AttendancePointSchedule } from "@/lib/live-classes/attendance-ledger";
import { cleanLiveClassTitle, isLiveClassVisibleToStudents, isParentalLiveClass, createReadOnlyRosterResolver } from "@/lib/live-classes/service";

export const ATTENDANCE_RECOVERY_START = new Date("2026-09-01T00:00:00+05:00");
export class AttendanceConfirmationError extends Error {}
type Slot = { scheduleId: string; enrollmentId: string; date: Date; schedule: AttendancePointSchedule; teacherId: string; programId: string; programTitle: string };
type RecoveryGroup = { key: string; day: string; title: string; teacherNames: string[]; slots: Slot[]; status: string; locked: boolean };

export async function loadRecoveryGroups(parentUserId: string, studentId: string, now = new Date(), options?: { admin: true; from: Date }) {
  const from = options?.from ?? ATTENDANCE_RECOVERY_START;
  if (options?.admin) {
    const actor = await db.user.findUnique({ where: { id: parentUserId }, select: { role: true } });
    if (actor?.role !== "ADMIN") throw new AttendanceConfirmationError("Administrator access required.");
  } else {
    const relation = await db.parentStudent.findFirst({ where: { studentId, parent: { userId: parentUserId } }, select: { id: true } });
    if (!relation) throw new AttendanceConfirmationError("You can only confirm attendance for your own child.");
  }
  const enrollments = await db.enrollment.findMany({
    where: { studentId, status: { in: ["ACTIVE", "CONFIRMED", "COMPLETED"] } },
    include: { program: { include: { schedules: {
      include: {
        teacher: { select: { user: { select: { firstName: true, lastName: true } } } },
        sessionOccurrences: { where: { startedAt: { gte: from, lte: now }, OR: [{ endedAt: { lte: now } }, { completedAt: { lte: now } }] }, orderBy: { startedAt: "asc" } },
        attendances: { where: { studentId, lessonDate: { gte: from, lte: now } }, orderBy: { lessonDate: "asc" } },
      },
    } } } },
  });
  const intervals = await db.zoomAttendanceInterval.findMany({ where: { studentId, joinedAt: { gte: from, lte: now } }, select: { scheduleId: true, joinedAt: true } });
  const joined = new Set(intervals.map((entry) => `${entry.scheduleId}:${attendanceDayKey(entry.joinedAt)}`));
  const groups = new Map<string, RecoveryGroup>();
  const resolveScheduleStudentIds = createReadOnlyRosterResolver();
  for (const enrollment of enrollments) {
    for (const schedule of enrollment.program.schedules) {
      if (!isLiveClassVisibleToStudents(schedule.title) || isParentalLiveClass(schedule.title)) continue;
      if (!schedule.attendances.length && !schedule.sessionOccurrences.length) continue;
      // Existing records already establish historical membership. Only resolve the
      // current roster when offering a completed date with no record for this child.
      const dates = new Map<string, Date>();
      for (const record of schedule.attendances) dates.set(attendanceDayKey(record.lessonDate), record.lessonDate);
      const missingOccurrences = schedule.sessionOccurrences.filter((occurrence) => !dates.has(attendanceDayKey(occurrence.startedAt)));
      if (missingOccurrences.length && (await resolveScheduleStudentIds(schedule.id)).includes(studentId)) {
        for (const occurrence of missingOccurrences) dates.set(attendanceDayKey(occurrence.startedAt), occurrence.startedAt);
      }
      for (const [day, date] of dates) {
        if (!options?.admin && enrollment.startedAt && date < enrollment.startedAt) continue;
        const pointSchedule = { id: schedule.id, title: schedule.title, program: { title: enrollment.program.title } };
        const key = attendancePointKey(studentId, pointSchedule, date);
        const records = schedule.attendances.filter((record) => attendanceDayKey(record.lessonDate) === day);
        const verified = joined.has(`${schedule.id}:${day}`) || records.some((record) =>
          record.source !== "parent-confirmed" && !record.source?.startsWith("admin-recovery") && (record.status === "PRESENT" || record.status === "LATE" || record.joinedAt || (record.durationMinutes ?? 0) > 0));
        const effective = deduplicateAttendance(records.map((record) => ({ ...record, schedule: pointSchedule, enrollment: { program: pointSchedule.program } })))[0];
        const status = verified ? "PRESENT" : effective?.status ?? "NEEDS_CONFIRMATION";
        const group = groups.get(key) ?? { key, day, title: cleanLiveClassTitle(schedule.title), teacherNames: [], slots: [], status, locked: false };
        const teacherName = [schedule.teacher?.user.firstName, schedule.teacher?.user.lastName].filter(Boolean).join(" ").trim();
        if (teacherName && !group.teacherNames.includes(teacherName)) group.teacherNames.push(teacherName);
        group.slots.push({ scheduleId: schedule.id, enrollmentId: enrollment.id, date, schedule: pointSchedule, teacherId: schedule.teacherId, programId: enrollment.programId, programTitle: enrollment.program.title });
        group.locked ||= Boolean(verified) || (!options?.admin && records.some(record => record.source?.startsWith("admin-recovery")));
        if (verified || status === "PRESENT") group.status = "PRESENT";
        else if (group.status !== "PRESENT" && status !== "NEEDS_CONFIRMATION") group.status = status;
        groups.set(key, group);
      }
    }
  }
  return [...groups.values()].sort((a, b) => b.day.localeCompare(a.day) || a.title.localeCompare(b.title));
}

export async function getParentAttendanceRecovery(parentUserId: string, studentId: string) {
  const groups = await loadRecoveryGroups(parentUserId, studentId);
  const audit = await db.attendanceConfirmationAudit.findMany({ where: { studentId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 30 });
  const actors = await db.user.findMany({ where: { id: { in: [...new Set(audit.map((entry) => entry.parentUserId))] } }, select: { id: true, firstName: true, lastName: true } });
  return {
    rows: groups.filter((group) => !group.locked && group.status === "NEEDS_CONFIRMATION" && !usesVerifiedAttendancePolicy(group.slots[0].date)).map(({ key, day, title, teacherNames, status, locked, slots }) => ({ key, day, title, teacherNames, status, locked, alternatives: slots.length })),
    audit: audit.map((entry) => ({ id: entry.id, title: groups.find((group) => group.key === entry.requirementKey)?.title ?? "Class attendance", confirmedBy: actors.filter((actor) => actor.id === entry.parentUserId).map((actor) => `${actor.firstName} ${actor.lastName ?? ""}`.trim())[0] ?? "Parent", day: entry.attendanceDay, status: entry.status, pointsDelta: entry.pointsDelta, createdAt: entry.createdAt.toISOString() })),
  };
}

export async function confirmParentAttendance(parentUserId: string, studentId: string, changes: Array<{ key: string; status: "PRESENT" | "ABSENT" }>) {
  if (!changes.length || changes.length > 100 || new Set(changes.map((entry) => entry.key)).size !== changes.length
    || changes.some((entry) => !["PRESENT", "ABSENT"].includes(entry.status))) {
    throw new AttendanceConfirmationError("Choose between 1 and 100 different class dates to save.");
  }
  const groups = await loadRecoveryGroups(parentUserId, studentId);
  const selected = changes.map((change) => {
    const group = groups.find((entry) => entry.key === change.key);
    if (!group) throw new AttendanceConfirmationError("A selected class is not eligible for confirmation. Refresh the page.");
    if (group.locked) throw new AttendanceConfirmationError("Verified attendance cannot be changed by a parent.");
    if (usesVerifiedAttendancePolicy(group.slots[0].date)) throw new AttendanceConfirmationError("Please ask your teacher or administrator to verify attendance for the new term.");
    return { group, status: change.status };
  });
  const membership = await ensureStudentHouseMembership(studentId);
  // The same learner row is locked by Zoom, so a late report cannot race a correction.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        await lockAttendanceStudent(tx, studentId);
        const relation = await tx.parentStudent.findFirst({ where: { studentId, parent: { userId: parentUserId } }, select: { id: true } });
        if (!relation) throw new AttendanceConfirmationError("You can only confirm attendance for your own child.");
        // Read once after the learner lock; each selected date uses this consistent snapshot.
        const allScheduleIds = [...new Set(selected.flatMap(({ group }) => group.slots.map(slot => slot.scheduleId)))];
        const allRecords = await tx.attendanceRecord.findMany({ where: { studentId, scheduleId: { in: allScheduleIds } } });
        const allIntervals = await tx.zoomAttendanceInterval.findMany({ where: { studentId, scheduleId: { in: allScheduleIds } }, select: { scheduleId: true, joinedAt: true } });
        const pointSnapshot = {
          schedules: await tx.classSchedule.findMany({ select: { id: true, title: true, program: { select: { title: true } } } }),
          rows: await tx.housePointLedger.findMany({ where: { studentId, sourceType: { startsWith: "ATTENDANCE_" } }, select: { points: true, sourceType: true, sourceId: true } }),
        };
        let pointsDelta = 0;
        let saved = 0;
        for (const { group, status } of selected) {
          const scheduleIds = group.slots.map((slot) => slot.scheduleId);
          const start = new Date(`${group.day}T00:00:00+05:00`);
          const end = new Date(start.getTime() + 86400000);
          const records = allRecords.filter(record => record.scheduleId && scheduleIds.includes(record.scheduleId) && record.lessonDate >= start && record.lessonDate < end);
          const verifiedInterval = allIntervals.some(interval => scheduleIds.includes(interval.scheduleId) && interval.joinedAt >= start && interval.joinedAt < end);
          if (records.some(record => record.source?.startsWith("admin-recovery")) || verifiedInterval || records.some((record) => record.source !== "parent-confirmed" && (record.status === "PRESENT" || record.status === "LATE" || record.joinedAt || (record.durationMinutes ?? 0) > 0))) {
            throw new AttendanceConfirmationError("Zoom or a teacher has now verified this class. Refresh the page to see the update.");
          }
          const slot = group.slots[0];
          const state = await attendancePointState(tx, studentId, slot.schedule, slot.date, pointSnapshot);
          const delta = parentAttendancePointDelta(status, state);
          if (records.length && records.every((record) => record.source === "parent-confirmed" && record.status === status) && delta === 0) continue;
          const audit = await tx.attendanceConfirmationAudit.create({ data: {
            studentId, parentUserId, requirementKey: group.key, scheduleId: slot.scheduleId,
            attendanceDay: group.day, previousStatus: records.find((record) => record.source === "parent-confirmed")?.status ?? "NEEDS_CONFIRMATION", status, pointsDelta: delta,
          } });
          const data = { status, source: "parent-confirmed", markedByUserId: parentUserId, joinedAt: null, leftAt: null, durationMinutes: null,
            note: `Confirmed by parent on ${new Date().toISOString()}. Audit: ${audit.id}.` };
          // Update all alternate-slot records together so an old parent entry cannot win deduplication.
          if (records.length) await tx.attendanceRecord.updateMany({ where: { id: { in: records.map((record) => record.id) } }, data });
          else await tx.attendanceRecord.create({ data: { ...data, studentId, enrollmentId: slot.enrollmentId, scheduleId: slot.scheduleId, lessonDate: slot.date, attendanceDay: group.day } });
          if (delta) await tx.housePointLedger.create({ data: {
            studentId, houseId: membership.houseId, points: delta,
            sourceType: delta > 0 ? "ATTENDANCE_PARENT" : "ATTENDANCE_PARENT_REVERSAL",
            sourceId: `${state.key}:${audit.id}`,
            reason: `${delta > 0 ? "Parent-confirmed attendance" : "Parent attendance correction"}: ${group.title} (${group.day})`,
          } });
          pointsDelta += delta;
          saved++;
        }
        return { saved, pointsDelta };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 30000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034" && attempt < 2) continue;
      throw error;
    }
  }
  throw new AttendanceConfirmationError("Attendance could not be saved. Please try again.");
}
