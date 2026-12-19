import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { cleanLiveClassTitle, createReadOnlyRosterResolver, isLiveClassVisibleToStudents, isParentalLiveClass } from "@/lib/live-classes/service";
import { scopeTeacherAssignments } from "@/lib/teacher/programme-scope";
import { evaluationAnswers, validateEvaluation } from "./questionnaire";

type TermWindow = { id: string; startDate: Date; endDate: Date };
const termInclude = { term: true } as const;
const teacherWhere = { isActive: true, user: { role: "TEACHER", status: "ACTIVE" } } satisfies Prisma.TeacherProfileWhereInput;

export async function evaluationRoster(term: TermWindow, userId?: string) {
  const teachers = await db.teacherProfile.findMany({
    where: { ...teacherWhere, ...(userId ? { userId } : {}) },
    include: {
      user: { select: { firstName: true, lastName: true, email: true } },
      programAssignments: { include: { program: { select: { id: true, slug: true, title: true } } } },
      classSchedules: {
        where: { AND: [
          { OR: [{ termId: term.id }, { termId: null }] },
          { OR: [{ startsOn: null }, { startsOn: { lte: term.endDate } }] },
          { OR: [{ endsOn: null }, { endsOn: { gte: term.startDate } }] },
        ] },
        select: { id: true, title: true, programId: true },
      },
    },
  });
  const resolve = createReadOnlyRosterResolver();
  const assignments = teachers.flatMap(teacher => scopeTeacherAssignments(teacher.user, teacher.programAssignments).map(({ program }) => ({
    teacher, program, classes: teacher.classSchedules.filter(schedule => schedule.programId === program.id &&
      isLiveClassVisibleToStudents(schedule.title) && !isParentalLiveClass(schedule.title)),
  })));
  const schedules = assignments.flatMap(assignment => assignment.classes);
  if (schedules.length) await resolve.preload(schedules.map(schedule => schedule.id));
  const rows = [];
  for (const { teacher, program, classes } of assignments) {
    const rosterIds = await resolve.read.teacher(teacher.id, program.id);
    const studentClasses = new Map<string, Array<{ id: string; title: string }>>(rosterIds.map(id => [id, []]));
    for (const schedule of classes) {
      for (const id of await resolve(schedule.id)) {
        const current = studentClasses.get(id) ?? [];
        current.push({ id: schedule.id, title: cleanLiveClassTitle(schedule.title) });
        studentClasses.set(id, current);
      }
    }
    for (const [studentId, classList] of studentClasses) {
      rows.push({
        teacherId: teacher.id, teacherUserId: teacher.userId,
        teacherName: personName(teacher.user), studentId, programId: program.id,
        programme: program.title, classes: classList,
      });
    }
  }
  const students = rows.length ? await db.studentProfile.findMany({
    where: { id: { in: [...new Set(rows.map(row => row.studentId))] }, user: { status: "ACTIVE" } },
    select: { id: true, displayName: true, user: { select: { firstName: true, lastName: true } } },
  }) : [];
  const names = new Map(students.map(student => [student.id, student.displayName || personName(student.user)]));
  return rows.flatMap(row => {
    const studentName = names.get(row.studentId);
    return studentName ? [{ ...row, studentName, key: assignmentKey(row) }] : [];
  }).sort((a, b) => a.studentName.localeCompare(b.studentName) || a.programme.localeCompare(b.programme) || a.teacherName.localeCompare(b.teacherName));
}

function personName(user: { firstName: string; lastName: string | null }) {
  return [user.firstName, user.lastName].filter(Boolean).join(" ");
}

function assignmentKey(row: { teacherId: string; studentId: string; programId: string }) {
  return JSON.stringify([row.teacherId, row.studentId, row.programId]);
}

// The target date is advisory. Only campaign controls or individual reopening determine edit access.
export function canEditEvaluation(campaign: { status: string; deadline: Date }, reopened?: boolean) {
  return campaign.status !== "DRAFT" && (Boolean(reopened) || campaign.status === "OPEN");
}

export async function teacherEvaluationData(userId: string, campaignId?: string) {
  const campaigns = await db.termEvaluationCampaign.findMany({
    where: { status: { not: "DRAFT" } }, include: termInclude, orderBy: [{ term: { endDate: "desc" } }],
  });
  const campaign = campaigns.find(item => item.id === campaignId)
    ?? campaigns.find(item => item.status === "OPEN") ?? campaigns[0];
  if (!campaign) return { campaigns, campaign: null, rows: [] };
  const roster = await evaluationRoster(campaign.term, userId);
  const teacherId = roster[0]?.teacherId;
  const evaluations = teacherId ? await db.termEvaluation.findMany({ where: { campaignId: campaign.id, teacherId } }) : [];
  const byKey = new Map(evaluations.map(row => [assignmentKey(row), row]));
  return { campaigns, campaign, rows: roster.map(row => {
    const evaluation = byKey.get(row.key);
    return {
      ...row, status: evaluation?.status ?? "PENDING", version: evaluation?.version ?? 0,
      answers: evaluationAnswers(evaluation?.working ?? evaluation?.answers),
      editable: canEditEvaluation(campaign, evaluation?.reopened),
    };
  }) };
}

export async function saveTeacherEvaluation(userId: string, input: {
  campaignId: string; key: string; version: number; action: "draft" | "submit" | "withdraw"; answers: unknown;
}) {
  const campaign = await db.termEvaluationCampaign.findUnique({ where: { id: input.campaignId }, include: termInclude });
  if (!campaign || campaign.status === "DRAFT") throw new Error("This campaign is unavailable.");
  const row = (await evaluationRoster(campaign.term, userId)).find(item => item.key === input.key);
  if (!row) throw new Error("You do not have access to this evaluation.");
  const answers = evaluationAnswers(input.answers);
  if (Object.values(answers).some(value => value.length > 3000)) throw new Error("An answer exceeds the allowed length.");
  const invalid = input.action === "withdraw" ? null : validateEvaluation(answers, input.action === "submit");
  if (invalid) throw new Error(invalid);
  const identity = { campaignId: campaign.id, teacherId: row.teacherId, studentId: row.studentId, programId: row.programId };
  const where = { campaignId_teacherId_studentId_programId: identity };

  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM TermEvaluationCampaign WHERE id = ${campaign.id} FOR UPDATE`;
    const [currentCampaign, previous] = await Promise.all([
      tx.termEvaluationCampaign.findUniqueOrThrow({ where: { id: campaign.id } }),
      tx.termEvaluation.findUnique({ where }),
    ]);
    if (!canEditEvaluation(currentCampaign, previous?.reopened)) throw new Error("The campaign is closed.");
    if ((previous?.version ?? 0) !== input.version) throw new Error("This evaluation changed in another tab. Your edits are still here. Copy them before reloading.");
    if (input.action === "withdraw" && (!previous || previous.status === "WITHDRAWN")) throw new Error("There is no active evaluation to withdraw.");
    const status = input.action === "submit" ? "SUBMITTED" : input.action === "withdraw" ? "WITHDRAWN"
      : previous?.status === "SUBMITTED" ? "SUBMITTED" : "DRAFT";
    const editingSubmission = input.action === "draft" && status === "SUBMITTED";
    const data = {
      status,
      answers: input.action === "withdraw" ? {} : editingSubmission ? previous!.answers as Prisma.InputJsonValue : answers,
      working: editingSubmission ? answers : Prisma.DbNull,
      submittedAt: input.action === "submit" ? new Date() : editingSubmission ? previous!.submittedAt : null,
      reopened: input.action !== "submit" && Boolean(previous?.reopened),
    } as const;
    const saved = await tx.termEvaluation.upsert({ where, create: { ...identity, ...data }, update: { ...data, version: { increment: 1 } } });
    if (input.action !== "draft") {
      await tx.termEvaluationRevision.create({ data: {
        evaluationId: saved.id, actorUserId: userId, action: input.action,
        snapshot: { status: previous?.status, submittedAt: previous?.submittedAt?.toISOString(), answers: previous?.answers ?? null, working: previous?.working ?? null, submittedAnswers: input.action === "submit" ? answers : null },
      } });
    }
    return { status: saved.status, version: saved.version, editable: canEditEvaluation(currentCampaign, saved.reopened) };
  });
}

export async function adminEvaluationData(campaignId: string) {
  const campaign = await db.termEvaluationCampaign.findUnique({ where: { id: campaignId }, include: termInclude });
  if (!campaign) return null;
  const [roster, evaluations] = await Promise.all([
    evaluationRoster(campaign.term),
    db.termEvaluation.findMany({ where: { campaignId } }),
  ]);
  const byKey = new Map(evaluations.map(row => [assignmentKey(row), row]));
  const eligibleKeys = new Set(roster.map(row => row.key));
  const former = evaluations.filter(row => !eligibleKeys.has(assignmentKey(row)));
  const [formerStudents, formerTeachers, formerProgrammes] = former.length ? await Promise.all([
    db.studentProfile.findMany({ where: { id: { in: former.map(row => row.studentId) } }, select: { id: true, displayName: true, user: { select: { firstName: true, lastName: true } } } }),
    db.teacherProfile.findMany({ where: { id: { in: former.map(row => row.teacherId) } }, select: { id: true, userId: true, user: { select: { firstName: true, lastName: true } } } }),
    db.program.findMany({ where: { id: { in: former.map(row => row.programId) } }, select: { id: true, title: true } }),
  ]) : [[], [], []];
  const rows = [
    ...roster.map(row => ({ ...row, eligible: true })),
    ...former.map(row => {
      const student = formerStudents.find(item => item.id === row.studentId);
      const teacher = formerTeachers.find(item => item.id === row.teacherId);
      return {
        key: assignmentKey(row), teacherId: row.teacherId, teacherUserId: teacher?.userId ?? "",
        teacherName: teacher ? personName(teacher.user) : "Former teacher",
        studentId: row.studentId, studentName: student ? student.displayName || personName(student.user) : "Former learner",
        programId: row.programId, programme: formerProgrammes.find(item => item.id === row.programId)?.title ?? "Former programme",
        classes: [] as Array<{ id: string; title: string }>, eligible: false,
      };
    }),
  ].map(row => {
    const evaluation = byKey.get(row.key);
    return { ...row, evaluation, status: evaluation?.status ?? "PENDING" };
  });
  return { campaign, rows };
}

export type TeacherEvaluationRow = Awaited<ReturnType<typeof teacherEvaluationData>>["rows"][number];
export type AdminEvaluationRow = NonNullable<Awaited<ReturnType<typeof adminEvaluationData>>>["rows"][number];
