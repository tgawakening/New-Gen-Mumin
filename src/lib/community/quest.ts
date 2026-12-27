import { isTrackerHolidayDate, TrackerHolidayError } from "@/lib/community/tracker-holiday";
import { ensureCurrentSunnahTrackers } from "@/lib/community/tracker-rollover";
import { pointActivityReason } from "@/lib/community/point-display";
import "server-only";

import { MissionKind, MissionQuestionType, MissionStatus, Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { awardHousePointsOnce, HOUSE_POINT_RULES, pointDayKey } from "@/lib/community/point-awards";
import { uploadSunnahTrackerEvidence } from "@/lib/google-drive/materials";
import { CANONICAL_HOUSES, ensureStudentHouseMembership, getCanonicalHouseIdsForHouseId, getHouseLeaderboard, getHouseTeamMembers } from "@/lib/community/house-points";

const STARTER_MISSIONS = [
  {
    title: "Seerah question of the day",
    description: "A quick check-in to keep the Prophet's life present in daily learning.",
    kind: MissionKind.DAILY,
    basePoints: 25,
    questions: [
      {
        prompt: "Which quality helps a house team grow?",
        type: MissionQuestionType.MCQ,
        points: 5,
        answer: "Teamwork",
        choices: ["Teamwork", "Carelessness", "Showing off", "Anger"],
      },
      {
        prompt: "The Prophet Muhammad was known as Al-Amin before prophethood.",
        type: MissionQuestionType.TRUE_FALSE,
        points: 5,
        answer: "true",
      },
    ],
  },
  {
    title: "Adab reflection challenge",
    description: "Write one practical way you can show better adab this week.",
    kind: MissionKind.REFLECTION,
    basePoints: 20,
    questions: [
      {
        prompt: "What is one adab goal you want to practice this week?",
        type: MissionQuestionType.SHORT_REFLECTION,
        points: 10,
        answer: "",
      },
    ],
  },
] as const;
export const SUNNAH_TRACKER_PREFIX = "__SUNNAH_TRACKER__:";
export class SunnahAlreadySubmittedError extends Error {}

export function buildSunnahTrackerDescription(
  description?: string | null,
  motivationText?: string | null,
  motivationSource?: string | null,
) {
  return `${SUNNAH_TRACKER_PREFIX}${JSON.stringify({
    description: description?.trim() || null,
    motivationText: motivationText?.trim() || null,
    motivationSource: motivationSource?.trim() || null,
  })}`;
}

export function parseSunnahTrackerDescription(description?: string | null) {
  if (!description?.startsWith(SUNNAH_TRACKER_PREFIX)) return null;
  try {
    const parsed = JSON.parse(description.slice(SUNNAH_TRACKER_PREFIX.length)) as {
      description?: unknown;
      motivationText?: unknown;
      motivationSource?: unknown;
    };
    return {
      description: typeof parsed.description === "string" ? parsed.description : null,
      motivationText: typeof parsed.motivationText === "string" ? parsed.motivationText : null,
      motivationSource: typeof parsed.motivationSource === "string" ? parsed.motivationSource : null,
    };
  } catch {
    return { description: null, motivationText: null, motivationSource: null };
  }
}

export function isSunnahTrackerMission(mission: { description?: string | null }) {
  return Boolean(parseSunnahTrackerDescription(mission.description));
}
export async function ensureQuestFoundation() {
  await db.$transaction(async (tx) => {
    for (const house of CANONICAL_HOUSES) {
      await tx.house.upsert({
        where: { slug: house.slug },
        update: {
          name: house.name,
          virtue: house.virtue,
          description: house.description,
          color: house.color,
          sortOrder: house.sortOrder,
        },
        create: house,
      });
    }

    const existingMissionCount = await tx.mission.count({
      where: { status: MissionStatus.PUBLISHED },
    });
    if (existingMissionCount > 0) return;

    for (const mission of STARTER_MISSIONS) {
      await tx.mission.create({
        data: {
          title: mission.title,
          description: mission.description,
          kind: mission.kind,
          status: MissionStatus.PUBLISHED,
          basePoints: mission.basePoints,
          questions: {
            create: mission.questions.map((question, index) => ({
              prompt: question.prompt,
              type: question.type,
              points: question.points,
              sortOrder: index + 1,
              answerKey: question.answer ? { answer: question.answer } : undefined,
              meta: "choices" in question ? { choices: question.choices } : undefined,
            })),
          },
        },
      });
    }
  });
}

export async function ensureStudentHouse(studentId: string) {
  await ensureQuestFoundation();
  return ensureStudentHouseMembership(studentId);
}

export async function getStudentQuestData(studentId: string, programIds: string[], options: { includeCommunity?: boolean } = {}) {
  const membership = await ensureStudentHouse(studentId);
  const now = new Date();
  await ensureCurrentSunnahTrackers(programIds, now);
  const missions = await db.mission.findMany({
    where: {
      status: MissionStatus.PUBLISHED,
      OR: [{ programId: null }, { programId: { in: programIds.length ? programIds : ["__none__"] } }],
      AND: [
        { OR: [{ opensAt: null }, { opensAt: { lte: now } }] },
        { OR: [{ closesAt: null }, { closesAt: { gte: now } }] },
      ],
    },
    orderBy: [{ kind: "asc" }, { createdAt: "desc" }],
    include: {
      questions: { orderBy: { sortOrder: "asc" } },
      attempts: {
        where: { studentId },
        orderBy: [{ submittedAt: "desc" }, { createdAt: "desc" }],
        take: 3,
      },
    },
  });
  const pointLedger = await db.housePointLedger.findMany({
    where: { studentId },
    orderBy: { awardedAt: "desc" },
    take: 12,
  });
  const pointBreakdownRows = await db.housePointLedger.groupBy({
    by: ["sourceType"],
    where: { studentId },
    _sum: { points: true },
    _count: { _all: true },
  });
  const pointsFor = (test: (sourceType: string) => boolean) =>
    pointBreakdownRows.reduce((sum, row) => sum + (test(row.sourceType) ? row._sum.points ?? 0 : 0), 0);
  const quizPoints = pointsFor((sourceType) => sourceType.startsWith("QUIZ"));
  const sunnahPoints = pointsFor((sourceType) => sourceType.startsWith("SUNNAH"));
  const canonicalHouseIds = await getCanonicalHouseIdsForHouseId(membership.houseId);
  const houseTotal = await db.housePointLedger.aggregate({
    where: { houseId: { in: canonicalHouseIds } },
    _sum: { points: true },
  });
  const studentTotal = await db.housePointLedger.aggregate({
    where: { studentId },
    _sum: { points: true },
  });
  const [leaderboard, teammates] = await Promise.all([
    options.includeCommunity === false ? Promise.resolve([]) : getHouseLeaderboard(),
    options.includeCommunity === false ? Promise.resolve([]) : getHouseTeamMembers(membership.houseId),
  ]);
  const leaderboardWithMine = leaderboard.map((entry) => ({
    ...entry,
    isMine: entry.houseIds.includes(membership.houseId) || canonicalHouseIds.some((id) => entry.houseIds.includes(id)),
  }));

  return {
    membership,
    missions,
    pointLedger: pointLedger.map((entry) => ({ ...entry, reason: pointActivityReason(entry.sourceType, entry.reason) })),
    leaderboard: leaderboardWithMine,
    teammates,
    houseTotal: houseTotal._sum.points ?? 0,
    studentTotal: studentTotal._sum.points ?? 0,
    pointBreakdown: {
      quiz: quizPoints,
      sunnah: sunnahPoints,
      other: Math.max(0, (studentTotal._sum.points ?? 0) - quizPoints - sunnahPoints),
      awards: pointBreakdownRows.reduce((sum, row) => sum + row._count._all, 0),
    },
  };
}

export async function submitMissionAttempt(input: {
  missionId: string;
  studentId: string;
  studentName: string;
  formData: FormData;
}) {
  const mission = await db.mission.findUnique({
    where: { id: input.missionId },
    include: { program: true, questions: { orderBy: { sortOrder: "asc" } } },
  });
  if (!mission || mission.status !== MissionStatus.PUBLISHED) {
    throw new Error("Mission is not available.");
  }

  const sunnahTracker = isSunnahTrackerMission(mission);
  const submissionDay = sunnahTracker ? pointDayKey() : null;
  if (submissionDay && isTrackerHolidayDate(submissionDay)) throw new TrackerHolidayError();
  await ensureStudentHouse(input.studentId);
  const generalReflection = String(input.formData.get("reflection") || "").trim();
  if (submissionDay) {
    const submittedToday = await db.missionAttempt.findFirst({
      where: { studentId: input.studentId, submissionDay },
      select: { id: true },
    });
    if (submittedToday) throw new SunnahAlreadySubmittedError("This student has already submitted a Sunnah tracker today.");
  }
  const attemptCount = await db.missionAttempt.count({
    where: { missionId: mission.id, studentId: input.studentId },
  });
  let score = 0;
  let reflection = "";
  const evidenceFiles = sunnahTracker
    ? input.formData.getAll("evidenceImages").filter((value): value is File => value instanceof File && value.size > 0)
    : [];
  if (evidenceFiles.length > 5) throw new Error("Upload up to 5 Sunnah evidence images per submission.");
  const evidence = mission.programId && mission.program
    ? await Promise.all(evidenceFiles.map((file) => uploadSunnahTrackerEvidence({
        studentId: input.studentId,
        studentName: input.studentName,
        programId: mission.programId!,
        programTitle: mission.program!.title,
        missionId: mission.id,
        missionTitle: mission.title,
        attemptNumber: attemptCount + 1,
        file,
      })))
    : [];

  let attempt;
  try {
    attempt = await db.missionAttempt.create({
      data: {
        missionId: mission.id,
        studentId: input.studentId,
        attemptNumber: attemptCount + 1,
        submittedAt: new Date(),
        submissionDay,
      },
    });
  } catch (error) {
    if (sunnahTracker && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new SunnahAlreadySubmittedError("This student has already submitted a Sunnah tracker today.");
    }
    throw error;
  }

  for (const [questionIndex, question] of mission.questions.entries()) {
    const rawAnswer = input.formData.get(`answer-${question.id}`);
    const answer = rawAnswer === null && sunnahTracker ? "false" : String(rawAnswer || "").trim();
    const answerKey = question.answerKey as { answer?: string } | null;
    const correctAnswer = answerKey?.answer?.trim().toLowerCase();
    const isObjective = ["MCQ", "TRUE_FALSE", "FILL_IN_BLANK"].includes(question.type);
    const isCorrect = Boolean(isObjective && correctAnswer && answer.toLowerCase() === correctAnswer);
    const earnedQuestionPoints = sunnahTracker ? HOUSE_POINT_RULES.SUNNAH_TASK_COMPLETED.points : question.points;
    if (isObjective && isCorrect) score += earnedQuestionPoints;
    if (question.type === MissionQuestionType.SHORT_REFLECTION && answer) {
      score += question.points;
      reflection = answer;
    }

    await db.missionAnswer.create({
      data: {
        attemptId: attempt.id,
        questionId: question.id,
        answer: questionIndex === 0 && evidence.length ? { value: answer, evidence } : { value: answer },
        isCorrect: isObjective ? isCorrect : null,
        earnedPoints: isObjective ? (isCorrect ? earnedQuestionPoints : 0) : question.type === MissionQuestionType.SHORT_REFLECTION && answer ? question.points : 0,
      },
    });
  }

  if (generalReflection) {
    reflection = generalReflection;
  }

  const pointsAwarded = (sunnahTracker ? HOUSE_POINT_RULES.SUNNAH_DAILY_SUBMISSION.points : mission.basePoints) + score;
  await db.missionAttempt.update({
    where: { id: attempt.id },
    data: { score, pointsAwarded, reflection: reflection || null },
  });
  if (sunnahTracker && submissionDay) {
    await awardHousePointsOnce({
      studentId: input.studentId,
      points: HOUSE_POINT_RULES.SUNNAH_DAILY_SUBMISSION.points,
      reason: HOUSE_POINT_RULES.SUNNAH_DAILY_SUBMISSION.label + ": " + mission.title,
      sourceType: "SUNNAH_DAILY",
      sourceId: submissionDay,
    });
    for (const question of mission.questions) {
      if (String(input.formData.get("answer-" + question.id) || "").toLowerCase() !== "true") continue;
      await awardHousePointsOnce({
        studentId: input.studentId,
        points: HOUSE_POINT_RULES.SUNNAH_TASK_COMPLETED.points,
        reason: "Sunnah completed: " + question.prompt,
        sourceType: "SUNNAH_TASK",
        sourceId: submissionDay + ":" + question.id,
      });
    }
  } else {
    await awardHousePointsOnce({
      studentId: input.studentId,
      points: pointsAwarded,
      reason: input.studentName + " completed " + mission.title,
      sourceType: "MISSION",
      sourceId: attempt.id,
    });
  }

  if (sunnahTracker && mission.programId) {
    const teachers = await db.teacherProfile.findMany({
      where: {
        OR: [
          { programAssignments: { some: { programId: mission.programId } } },
          { programRosters: { some: { programId: mission.programId, studentId: input.studentId } } },
        ],
      },
      select: { userId: true, user: { select: { firstName: true, lastName: true, email: true } } },
    });
    const teacherUserIds = Array.from(new Set(teachers.map((teacher) => teacher.userId)));
    if (teacherUserIds.length) {
      await db.notification.createMany({
        data: teacherUserIds.map((userId) => ({
          userId,
          title: "Sunnah tracker submitted",
          body: `${input.studentName} submitted ${mission.title}${evidence.length ? ` with ${evidence.length} evidence image${evidence.length === 1 ? "" : "s"}` : ""}. Review the checklist and award feedback if needed.`,
          href: `/teacher/missions?submission=${attempt.id}`,
        })),
      });
    }
  }

  return { score, pointsAwarded, evidenceCount: evidence.length };
}

