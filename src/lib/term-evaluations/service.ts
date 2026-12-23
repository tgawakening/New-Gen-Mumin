import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { cleanLiveClassTitle, createReadOnlyRosterResolver, isLiveClassVisibleToStudents, isParentalLiveClass } from "@/lib/live-classes/service";
import { scopeTeacherAssignments } from "@/lib/teacher/programme-scope";
import { learnerRosterName } from "@/lib/students/roster-name";
import { arabicTajweedEvaluationProgramId, arabicTajweedEvaluationProgramme, evaluationAnswers, isArabicTajweedProgramme, universalEvaluationProgramId, universalEvaluationProgramme, validateEvaluation } from "./questionnaire";

type TermWindow = { id: string; startDate: Date; endDate: Date };
type Assignment = { teacherId: string; teacherUserId: string; teacherName: string; studentId: string; programId: string; programme: string; legacyProgramIds?: string[]; historicalDepartment?: string; historicalProgramId?: string; classes: Array<{ id: string; title: string }> };

function isUniversalEvaluationTeacher(user: { firstName: string; lastName: string | null; email: string }) {
  return user.email?.trim().toLowerCase() === "mehranraziq@gmail.com"
    || [user.firstName, user.lastName].filter(Boolean).join(" ").trim().toLowerCase().replace(/\s+/g, " ") === "mehran raziq";
}
const termInclude = { term: true } as const;
const teacherWhere = { isActive: true, user: { role: "TEACHER", status: "ACTIVE" } } satisfies Prisma.TeacherProfileWhereInput;

export async function evaluationRoster(term: TermWindow, userId?: string, campaignId?: string) {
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
  const assignments = teachers.flatMap(teacher => scopeTeacherAssignments(teacher.user, teacher.programAssignments)
    // This is an evaluation-only scope. Other teaching permissions stay intact.
    .filter(({ program }) => !isUniversalEvaluationTeacher(teacher.user) || /^seerah(?:-|$)/i.test(program.slug.trim()))
    .map(({ program }) => ({
      teacher, program, classes: teacher.classSchedules.filter(schedule => schedule.programId === program.id &&
        isLiveClassVisibleToStudents(schedule.title) && !isParentalLiveClass(schedule.title)),
    })));
  // Look up existing course IDs for historical response matching only. Roster
  // eligibility continues to come from each teacher's authorised assignments.
  const arabicTajweedIds = assignments.some(({ program }) => isArabicTajweedProgramme(program.slug))
    ? (await db.program.findMany({
      where: { OR: [{ slug: "arabic" }, { slug: { startsWith: "arabic-" } }, { slug: "tajweed" }, { slug: { startsWith: "tajweed-" } }] },
      select: { id: true, slug: true },
    })).filter(program => isArabicTajweedProgramme(program.slug)).map(program => program.id)
    : [];
  const schedules = assignments.flatMap(assignment => assignment.classes);
  if (schedules.length) await resolve.preload(schedules.map(schedule => schedule.id));
  const rows: Assignment[] = [];
  const unifiedRows = new Map<string, Assignment>();
  for (const { teacher, program, classes } of assignments) {
    const seerahReview = isUniversalEvaluationTeacher(teacher.user);
    // Sir Mehran reviews every eligible Seerah learner, including those not
    // assigned to his individual classes. Do not add learners from other programmes.
    const rosterIds = seerahReview
      ? (await resolve.read.eligible(program.id)).map(student => student.id)
      : await resolve.read.teacher(teacher.id, program.id);
    const studentClasses = new Map<string, Array<{ id: string; title: string }>>(rosterIds.map(id => [id, []]));
    for (const schedule of classes) {
      for (const id of await resolve(schedule.id)) {
        if (seerahReview && !studentClasses.has(id)) continue;
        const current = studentClasses.get(id) ?? [];
        current.push({ id: schedule.id, title: cleanLiveClassTitle(schedule.title) });
        studentClasses.set(id, current);
      }
    }
    for (const [studentId, classList] of studentClasses) {
      const row = {
        teacherId: teacher.id, teacherUserId: teacher.userId,
        teacherName: personName(teacher.user), studentId, programId: program.id,
        programme: program.title, classes: classList,
      };
      const arabicTajweed = isArabicTajweedProgramme(program.slug);
      if (!seerahReview && !arabicTajweed) {
        rows.push(row);
        continue;
      }
      // Deduplicate by teacher, learner and evaluation department, retaining
      // every authorised class. Separate teachers still submit their own work.
      const unified: Assignment = seerahReview
        ? { ...row, programId: universalEvaluationProgramId, programme: universalEvaluationProgramme }
        : { ...row, programId: arabicTajweedEvaluationProgramId, programme: arabicTajweedEvaluationProgramme,
          legacyProgramIds: [...new Set([...arabicTajweedIds, program.id])] };
      const key = assignmentKey(unified);
      const existing = unifiedRows.get(key);
      if (existing) {
        existing.classes = [...new Map([...existing.classes, ...classList].map(item => [item.id, item])).values()];
        if (unified.legacyProgramIds) existing.legacyProgramIds = [...new Set([...(existing.legacyProgramIds ?? []), ...unified.legacyProgramIds])];
      } else {
        unifiedRows.set(key, unified);
        rows.push(unified);
      }
    }
  }
  const students = rows.length ? await db.studentProfile.findMany({
    where: { id: { in: [...new Set(rows.map(row => row.studentId))] }, user: { status: "ACTIVE" } },
    select: { id: true, displayName: true, user: { select: { firstName: true, lastName: true } },
      registrationStudents: { orderBy: { createdAt: "desc" }, take: 1, select: { firstName: true, lastName: true, displayName: true } } },
  }) : [];
  const names = new Map(students.map(student => [student.id, learnerRosterName(student)]));
  const historicalRows: Array<Assignment & { studentName: string; key: string }> = [];
  // Explicit campaign-only grants for former learners. They do not affect
  // programme access, class rosters, enrolments or the learner's account.
  if (campaignId && teachers.length) {
    const historical = await db.termEvaluationHistoricalAssignment.findMany({
      where: { campaignId, teacherId: { in: teachers.map(teacher => teacher.id) } },
    });
    if (historical.length) {
      const former = await db.studentProfile.findMany({
        where: { id: { in: historical.map(item => item.studentId) } },
        select: { id: true, displayName: true, user: { select: { firstName: true, lastName: true } },
          registrationStudents: { orderBy: { createdAt: "desc" }, take: 1, select: { firstName: true, lastName: true, displayName: true } } },
      });
      const existing = new Set(rows.filter(row => names.has(row.studentId)).map(assignmentKey));
      for (const item of historical) {
        const assignment = assignments.find(row => row.teacher.id === item.teacherId && row.program.id === item.programId);
        if (!assignment) continue; // revoked teacher/programme access takes precedence
        const student = former.find(row => row.id === item.studentId);
        if (!student) continue;
        const { teacher, program } = assignment;
        const arabic = isArabicTajweedProgramme(program.slug);
        const universal = isUniversalEvaluationTeacher(teacher.user);
        const row: Assignment = {
          studentId: item.studentId, teacherId: teacher.id, teacherUserId: teacher.userId,
          teacherName: personName(teacher.user), programId: universal ? universalEvaluationProgramId : arabic ? arabicTajweedEvaluationProgramId : program.id,
          programme: universal ? universalEvaluationProgramme : arabic ? arabicTajweedEvaluationProgramme : program.title,
          legacyProgramIds: arabic ? arabicTajweedIds : undefined, classes: [], historicalDepartment: item.department, historicalProgramId: item.programId,
        };
        if (existing.has(assignmentKey(row))) continue;
        // Do not add the inactive learner to the names map used by current
        // roster rows: only the expressly authorised historical row is added.
        const studentName = learnerRosterName(student);
        historicalRows.push({ ...row, studentName, key: assignmentKey(row) });
        existing.add(assignmentKey(row));
      }
    }
  }
  return [...rows.flatMap(row => {
    const studentName = names.get(row.studentId);
    return studentName ? [{ ...row, studentName, key: assignmentKey(row) }] : [];
  }), ...historicalRows].sort((a, b) => a.studentName.localeCompare(b.studentName) || a.programme.localeCompare(b.programme) || a.teacherName.localeCompare(b.teacherName));
}

function personName(user: { firstName: string; lastName: string | null }) {
  return [user.firstName, user.lastName].filter(Boolean).join(" ");
}

function assignmentKey(row: { teacherId: string; studentId: string; programId: string }) {
  return JSON.stringify([row.teacherId, row.studentId, row.programId]);
}

// Prefer a stable department record, including withdrawn records. For legacy
// work, retain the latest submitted assessment (then latest draft) as active.
// Other responses remain available to administrators as history.
function evaluationForAssignment<T extends { id: string; teacherId: string; studentId: string; programId: string; status: string; updatedAt: Date }>(
  row: Pick<Assignment, "teacherId" | "studentId" | "programId" | "legacyProgramIds">, evaluations: T[],
) {
  const exact = evaluations.find(evaluation => assignmentKey(evaluation) === assignmentKey(row));
  if (exact || (row.programId !== universalEvaluationProgramId && row.programId !== arabicTajweedEvaluationProgramId)) return exact;
  const rank = (status: string) => status === "SUBMITTED" ? 2 : status === "DRAFT" ? 1 : 0;
  return evaluations.filter(evaluation => evaluation.teacherId === row.teacherId && evaluation.studentId === row.studentId
    && (row.programId === universalEvaluationProgramId || row.legacyProgramIds?.includes(evaluation.programId)))
    .sort((a, b) => rank(b.status) - rank(a.status) || (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0) || a.id.localeCompare(b.id))[0];
}

// The target date is advisory. Only campaign controls or individual reopening determine edit access.
export function canEditEvaluation(campaign: { status: string; deadline: Date }, reopened?: boolean) {
  return campaign.status !== "DRAFT" && (Boolean(reopened) || campaign.status === "OPEN");
}

/** A campaign reminder is a task state, not an unread notification. */
export async function teacherEvaluationNeedsAttention(userId: string) {
  const campaign = await db.termEvaluationCampaign.findFirst({
    where: { status: "OPEN" }, include: termInclude, orderBy: [{ term: { endDate: "desc" } }],
  });
  if (!campaign) return false;
  const roster = await evaluationRoster(campaign.term, userId, campaign.id);
  const teacherId = roster[0]?.teacherId;
  if (!teacherId) return false;
  const evaluations = await db.termEvaluation.findMany({
    where: { campaignId: campaign.id, teacherId },
    select: { id: true, teacherId: true, studentId: true, programId: true, status: true, updatedAt: true },
  });
  return !roster.some(row => evaluationForAssignment(row, evaluations)?.status === "SUBMITTED");
}

export async function teacherEvaluationData(userId: string, campaignId?: string) {
  const campaigns = await db.termEvaluationCampaign.findMany({
    where: { status: { not: "DRAFT" } }, include: termInclude, orderBy: [{ term: { endDate: "desc" } }],
  });
  const campaign = campaigns.find(item => item.id === campaignId)
    ?? campaigns.find(item => item.status === "OPEN") ?? campaigns[0];
  if (!campaign) return { campaigns, campaign: null, rows: [] };
  const roster = await evaluationRoster(campaign.term, userId, campaign.id);
  const teacherId = roster[0]?.teacherId;
  const evaluations = teacherId ? await db.termEvaluation.findMany({ where: { campaignId: campaign.id, teacherId } }) : [];
  return { campaigns, campaign, rows: roster.map(row => {
    const evaluation = evaluationForAssignment(row, evaluations);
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
  const row = (await evaluationRoster(campaign.term, userId, campaign.id)).find(item => item.key === input.key);
  if (!row) throw new Error("You do not have access to this evaluation. If your roster changed, copy any unsaved answers and reload.");
  const answers = evaluationAnswers(input.answers);
  if (Object.values(answers).some(value => value.length > 3000)) throw new Error("An answer exceeds the allowed length.");
  const invalid = input.action === "withdraw" ? null : validateEvaluation(answers, input.action === "submit");
  if (invalid) throw new Error(invalid);
  const identity = { campaignId: campaign.id, teacherId: row.teacherId, studentId: row.studentId, programId: row.programId };
  const where = { campaignId_teacherId_studentId_programId: identity };

  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM TermEvaluationCampaign WHERE id = ${campaign.id} FOR UPDATE`;
    // A former learner may have been reassigned after the teacher loaded the
    // questionnaire. Check the campaign-only grant again under the same lock.
    if (row.historicalDepartment) {
      const grant = await tx.termEvaluationHistoricalAssignment.findUnique({ where: { campaignId_studentId_department: {
        campaignId: campaign.id, studentId: row.studentId, department: row.historicalDepartment,
      } } });
      if (!grant || grant.teacherId !== row.teacherId || grant.programId !== row.historicalProgramId) throw new Error("This historical questionnaire has been reassigned. Copy your unsaved answers before reloading.");
    }
    const [currentCampaign, previous] = await Promise.all([
      tx.termEvaluationCampaign.findUniqueOrThrow({ where: { id: campaign.id } }),
      (row.programId === universalEvaluationProgramId || row.programId === arabicTajweedEvaluationProgramId)
        ? tx.termEvaluation.findMany({ where: { campaignId: campaign.id, teacherId: row.teacherId, studentId: row.studentId } })
          .then(evaluations => evaluationForAssignment(row, evaluations))
        : tx.termEvaluation.findUnique({ where }),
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
    // Adopt legacy work inside the campaign lock without replacing its record
    // or revisions. Once adopted, withdrawal cannot resurrect an older response.
    if (previous && previous.programId !== identity.programId) {
      await tx.termEvaluation.update({ where: { id: previous.id }, data: { programId: identity.programId } });
      await tx.termEvaluationRevision.create({ data: {
        evaluationId: previous.id, actorUserId: userId, action: "unify",
        snapshot: { previousProgramId: previous.programId, status: previous.status, answers: previous.answers, working: previous.working },
      } });
    }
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
    evaluationRoster(campaign.term, undefined, campaign.id),
    db.termEvaluation.findMany({ where: { campaignId } }),
  ]);
  const byKey = new Map(evaluations.map(row => [assignmentKey(row), row]));
  const activeEvaluations = new Map(roster.map(row => [row.key, evaluationForAssignment(row, evaluations)]));
  const activeIds = new Set([...activeEvaluations.values()].flatMap(evaluation => evaluation ? [evaluation.id] : []));
  const former = evaluations.filter(row => !activeIds.has(row.id));
  const universalLearners = new Set(roster.filter(row => row.programId === universalEvaluationProgramId).map(row => row.key));
  const arabicTajweedLearners = new Set(roster.filter(row => row.programId === arabicTajweedEvaluationProgramId).map(row => row.key));
  const [formerStudents, formerTeachers, formerProgrammes] = former.length ? await Promise.all([
    db.studentProfile.findMany({ where: { id: { in: former.map(row => row.studentId) } }, select: { id: true, displayName: true, user: { select: { firstName: true, lastName: true } }, registrationStudents: { orderBy: { createdAt: "desc" }, take: 1, select: { firstName: true, lastName: true, displayName: true } } } }),
    db.teacherProfile.findMany({ where: { id: { in: former.map(row => row.teacherId) } }, select: { id: true, userId: true, user: { select: { firstName: true, lastName: true } } } }),
    db.program.findMany({ where: { id: { in: former.map(row => row.programId) } }, select: { id: true, title: true, slug: true } }),
  ]) : [[], [], []];
  const rows = [
    ...roster.map(row => ({ ...row, eligible: true, priorProgrammeResponse: false, historicalProgramme: undefined as string | undefined })),
    ...former.map(row => {
      const student = formerStudents.find(item => item.id === row.studentId);
      const teacher = formerTeachers.find(item => item.id === row.teacherId);
      const sourceProgramme = formerProgrammes.find(item => item.id === row.programId);
      const arabicTajweed = row.programId === arabicTajweedEvaluationProgramId || Boolean(sourceProgramme && isArabicTajweedProgramme(sourceProgramme.slug));
      return {
        key: assignmentKey(row), teacherId: row.teacherId, teacherUserId: teacher?.userId ?? "",
        teacherName: teacher ? personName(teacher.user) : "Former teacher",
        studentId: row.studentId, studentName: student ? learnerRosterName(student) : "Former learner",
        // Keep the original key for auditing, but group both courses under one
        // department in admin tabs, filters and exports.
        programId: arabicTajweed ? arabicTajweedEvaluationProgramId : row.programId,
        programme: row.programId === universalEvaluationProgramId ? universalEvaluationProgramme : arabicTajweed ? arabicTajweedEvaluationProgramme : sourceProgramme?.title ?? "Former programme",
        historicalProgramme: arabicTajweed && row.programId !== arabicTajweedEvaluationProgramId ? sourceProgramme?.title : undefined,
        classes: [] as Array<{ id: string; title: string }>, eligible: false,
        priorProgrammeResponse: (row.programId !== universalEvaluationProgramId && universalLearners.has(assignmentKey({ ...row, programId: universalEvaluationProgramId })))
          || (arabicTajweed && row.programId !== arabicTajweedEvaluationProgramId && arabicTajweedLearners.has(assignmentKey({ ...row, programId: arabicTajweedEvaluationProgramId }))),
      };
    }),
  ].map(row => {
    const evaluation = row.eligible ? activeEvaluations.get(row.key) : byKey.get(row.key);
    return { ...row, evaluation, status: evaluation?.status ?? "PENDING" };
  });
  return { campaign, rows };
}

export type TeacherEvaluationRow = Awaited<ReturnType<typeof teacherEvaluationData>>["rows"][number];
export type AdminEvaluationRow = NonNullable<Awaited<ReturnType<typeof adminEvaluationData>>>["rows"][number];

