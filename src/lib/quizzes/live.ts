import { openQuizLobby, refreshQuizRosterSeats } from "./runtime";
import { QUIZ_LEASE_MS } from "./protocol";
import "server-only";

import { db } from "@/lib/db";
import { getTeacherProgramRosterStudentIds } from "@/lib/live-classes/service";
import { QUIZ_AVATARS } from "@/lib/quizzes/avatars";
import {
  CANONICAL_HOUSES,
  QUIZ_CORRECT_MESSAGE,
  QUIZ_INCORRECT_MESSAGE,
  QUIZ_PARTICIPATION_MESSAGE,
  ensureStudentHouseMembership,
  getHouseLeaderboard,
  normalizeHouseDisplay,
} from "@/lib/community/house-points";

const ACTIVE_ENROLLMENT_STATUSES = ["ACTIVE", "CONFIRMED", "COMPLETED"] as const;
const LIVE_QUIZ_TEACHER_STALE_MS = QUIZ_LEASE_MS;
let lastLiveQuizCleanupAt = 0;


type QuizMeta = {
  responseWindowSeconds?: number;
  participationPoints?: number;
  streakBonusPoints?: number;
};

function quizSettings(meta: unknown) {
  const value = meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as QuizMeta) : {};
  return {
    responseWindowSeconds: Math.max(60, Number(value.responseWindowSeconds ?? 60)),
    participationPoints: Math.max(0, Number(value.participationPoints ?? 0)),
    streakBonusPoints: Math.max(0, Number(value.streakBonusPoints ?? 5)),
  };
}

async function getLiveSessionHouseLeaderboard(sessionId: string) {
  const responses = await db.quizLiveResponse.findMany({
    where: { sessionId, housePointsAwarded: { gt: 0 } },
    select: { studentId: true, housePointsAwarded: true },
  });
  const memberships = responses.length
    ? await db.houseMembership.findMany({
        where: { studentId: { in: [...new Set(responses.map((response) => response.studentId))] } },
        include: { house: true },
      })
    : [];
  const houseByStudent = new Map(memberships.map((membership) => [membership.studentId, normalizeHouseDisplay(membership.house)]));
  const leaderboard = CANONICAL_HOUSES.map((house) => ({ ...house, id: house.slug, points: 0, entries: 0, houseIds: [] as string[] }));
  const bySlug = new Map(leaderboard.map((house) => [house.slug, house]));
  for (const response of responses) {
    const house = houseByStudent.get(response.studentId);
    if (!house) continue;
    const row = bySlug.get(house.slug);
    if (!row) continue;
    row.points += response.housePointsAwarded;
    row.entries += 1;
  }
  return leaderboard.sort((left, right) => right.points - left.points || left.sortOrder - right.sortOrder);
}
function answerKeyValue(answerKey: unknown) {
  if (!answerKey || typeof answerKey !== "object" || Array.isArray(answerKey)) return "";
  const value = (answerKey as { answer?: unknown }).answer;
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function normalizeAnswer(value: string) {
  return value.trim().toLowerCase();
}

function isObjectiveQuestion(type: string) {
  return ["MCQ", "TRUE_FALSE", "FILL_IN_BLANK"].includes(type);
}

export async function createLiveQuizSession(input: {quizId:string;teacherUserId:string}) { return openQuizLobby(input.quizId, input.teacherUserId); }

export async function heartbeatLiveQuizSession(input: { sessionId: string; teacherUserId: string }) {
  const result = await db.quizLiveSession.updateMany({
    where: {
      id: input.sessionId,
      teacherUserId: input.teacherUserId,
      status: { in: ["WAITING", "LIVE"] },
    },
    data: { updatedAt: new Date() },
  });
  if(result.count) {
    const session = await db.quizLiveSession.findUnique({where:{id:input.sessionId}});
    const quiz = session ? await db.quiz.findUnique({where:{id:session.quizId},select:{programId:true}}) : null;
    if(quiz) await refreshQuizRosterSeats(input.sessionId,input.teacherUserId,quiz.programId);
  }
  return result.count > 0;
}

export async function closeExpiredLiveQuizSessions() {
  const cleanupStartedAt = Date.now();
  if (cleanupStartedAt - lastLiveQuizCleanupAt < 5_000) return;
  lastLiveQuizCleanupAt = cleanupStartedAt;
  const now = new Date(cleanupStartedAt);
  await db.quizLiveSession.updateMany({
    where: {
      status: { in: ["WAITING", "LIVE"] },
      updatedAt: { lt: new Date(now.getTime() - LIVE_QUIZ_TEACHER_STALE_MS) },
    },
    data: { status: "ENDED", endedAt: now, currentQuestionId: null, currentQuestionStartedAt: null },
  });

}
export async function getTeacherLiveQuizSession(sessionId: string, teacherUserId: string) {
  await closeExpiredLiveQuizSessions();
  const session = await db.quizLiveSession.findFirst({
    where: { id: sessionId, teacherUserId },
    include: {
      responses: true,
    },
  });
  if (!session) return null;

  const quiz = await db.quiz.findUnique({
    where: { id: session.quizId },
    include: {
      program: true,
      questions: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!quiz) return null;

  const teacher = await db.teacherProfile.findUnique({
    where: { userId: teacherUserId },
    select: { id: true },
  });
  if (!teacher) return null;
  const effectiveRosterStudentIds = await getTeacherProgramRosterStudentIds(teacher.id, quiz.programId);

  const rosterStudents = await db.studentProfile.findMany({
    where: {
      id: { in: effectiveRosterStudentIds },
    },
    include: {
      user: true,
      houseMembership: { include: { house: true } },
      registrationStudents: { select: { gender: true }, orderBy: { createdAt: "desc" }, take: 1 },
    },
    orderBy: [{ displayName: "asc" }, { createdAt: "asc" }],
  });
  const responseStudentIds = session.responses.map((response) => response.studentId);
  const missingResponseStudents = responseStudentIds.filter((studentId) => !rosterStudents.some((student) => student.id === studentId));
  const extraStudents = missingResponseStudents.length
    ? await db.studentProfile.findMany({
        where: { id: { in: missingResponseStudents } },
        include: {
          user: true,
          houseMembership: { include: { house: true } },
          registrationStudents: { select: { gender: true }, orderBy: { createdAt: "desc" }, take: 1 },
        },
      })
    : [];
  const students = [...rosterStudents, ...extraStudents];
  const studentById = new Map(students.map((student) => [student.id, student]));

  function displayHouse(student: (typeof students)[number] | undefined) {
    return student?.houseMembership?.house ? normalizeHouseDisplay(student.houseMembership.house) : null;
  }

  return {
    session,
    quiz,
    settings: quizSettings(quiz.meta),
    leaderboard: await getLiveSessionHouseLeaderboard(session.id),
    roster: students.map((student) => ({
      id: student.id,
      name: student.displayName || `${student.user.firstName} ${student.user.lastName}`.trim(),
      gender: student.registrationStudents[0]?.gender ?? null,
      houseName: displayHouse(student)?.name ?? "No house",
      houseColor: displayHouse(student)?.color ?? null,
      avatarId: student.user.avatarUrl,
    })),
    responses: session.responses.map((response) => {
      const student = studentById.get(response.studentId);
      return {
        ...response,
        studentName: student?.displayName || `${student?.user.firstName ?? "Student"} ${student?.user.lastName ?? ""}`.trim(),
        studentGender: student?.registrationStudents[0]?.gender ?? null,
        houseName: displayHouse(student)?.name ?? "No house",
        houseColor: displayHouse(student)?.color ?? null,
        avatarId: student?.user.avatarUrl ?? null,
      };
    }),
  };
}

export async function setLiveQuizQuestion(input: { sessionId: string; teacherUserId: string; questionId: string }) {
  const live = await getTeacherLiveQuizSession(input.sessionId, input.teacherUserId);
  if (!live) throw new Error("Live quiz session not found.");
  if (!live.quiz.questions.some((question) => question.id === input.questionId)) {
    throw new Error("Question is not part of this quiz.");
  }

  return db.quizLiveSession.update({
    where: { id: input.sessionId },
    data: {
      status: "LIVE",
      startedAt: live.session.startedAt ?? new Date(),
      currentQuestionId: input.questionId,
      currentQuestionStartedAt: new Date(),
    },
  });
}

export async function endLiveQuizSession(input: { sessionId: string; teacherUserId: string }) {
  const live = await getTeacherLiveQuizSession(input.sessionId, input.teacherUserId);
  if (!live) throw new Error("Live quiz session not found.");

  const questionIds = new Set(live.quiz.questions.map((question) => question.id));
  const correctByStudent = new Map<string, Set<string>>();
  for (const response of live.session.responses) {
    if (!response.isCorrect || !questionIds.has(response.questionId)) continue;
    const correct = correctByStudent.get(response.studentId) ?? new Set<string>();
    correct.add(response.questionId);
    correctByStudent.set(response.studentId, correct);
  }
  for (const [studentId, correctQuestions] of correctByStudent) {
    if (!questionIds.size || correctQuestions.size !== questionIds.size) continue;
    const membership = await ensureStudentHouseMembership(studentId);
    const existing = await db.housePointLedger.findFirst({
      where: { studentId, sourceType: "QUIZ_LIVE_COMPLETE", sourceId: live.quiz.id },
      select: { id: true },
    });
    if (!existing) await db.housePointLedger.create({
      data: { houseId: membership.houseId, studentId, points: 10, reason: `${live.quiz.title}: perfect quiz bonus`, sourceType: "QUIZ_LIVE_COMPLETE", sourceId: live.quiz.id },
    });
  }

  return db.quizLiveSession.update({
    where: { id: input.sessionId },
    data: {
      status: "ENDED",
      endedAt: new Date(),
      currentQuestionId: null,
      currentQuestionStartedAt: null,
    },
  });
}

export async function getStudentLiveQuizSessionByStudentId(sessionId: string, studentId: string) {
  await closeExpiredLiveQuizSessions();
  const student = await db.studentProfile.findUnique({
    where: { id: studentId },
    include: { user: true, registrationStudents: { select: { gender: true }, orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (!student) return null;

  const session = await db.quizLiveSession.findUnique({
    where: { id: sessionId },
    include: { responses: { where: { studentId: student.id } } },
  });
  if (!session) return null;

  const quiz = await db.quiz.findUnique({
    where: { id: session.quizId },
    include: {
      program: true,
      questions: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!quiz || !quiz.isPublished) return null;

  const teacher = await db.teacherProfile.findUnique({
    where: { userId: session.teacherUserId },
    select: { id: true },
  });
  if (!teacher) return null;
  const effectiveRosterStudentIds = await getTeacherProgramRosterStudentIds(teacher.id, quiz.programId);
  if (!effectiveRosterStudentIds.includes(student.id)) return null;

  const enrollment = await db.enrollment.findFirst({
    where: { studentId: student.id, status:{in:[...ACTIVE_ENROLLMENT_STATUSES]}, OR:[{programId:quiz.programId},{program:{slug:"full-bundle"}}] },
  });
  if (!enrollment || !ACTIVE_ENROLLMENT_STATUSES.includes(enrollment.status as (typeof ACTIVE_ENROLLMENT_STATUSES)[number])) {
    return null;
  }

  const houseMembership = await ensureStudentHouseMembership(student.id);
  return {
    student: { ...student, gender: student.registrationStudents[0]?.gender ?? null },
    houseMembership,
    session,
    quiz,
    settings: quizSettings(quiz.meta),
    leaderboard: await getLiveSessionHouseLeaderboard(session.id),
    currentQuestion: quiz.questions.find((question) => question.id === session.currentQuestionId) ?? null,
    currentResponse: session.responses.find((response) => response.questionId === session.currentQuestionId) ?? null,
  };
}

export async function getStudentLiveQuizSession(sessionId: string, studentUserId: string) {
  const student = await db.studentProfile.findUnique({
    where: { userId: studentUserId },
    select: { id: true },
  });
  if (!student) return null;

  return getStudentLiveQuizSessionByStudentId(sessionId, student.id);
}

export async function listStudentActiveLiveQuizzesByStudentId(studentId: string) {
 const seats = await db.quizLiveSeat.findMany({ where: { studentId, session: { status: { in: ['WAITING','LIVE'] }, updatedAt: { gte: new Date(Date.now()-QUIZ_LEASE_MS) } } }, include: { session: true }, orderBy: { session: { createdAt: 'desc' } } });
 if (!seats.length) return [];
 const enrollments = await db.enrollment.findMany({where:{studentId,status:{in:[...ACTIVE_ENROLLMENT_STATUSES]}},select:{programId:true,program:{select:{slug:true}}}});
 const bundle = enrollments.some(item=>item.program.slug==='full-bundle');
 const quizzes = await db.quiz.findMany({ where: { id: { in: seats.map(s => s.session.quizId) }, isPublished: true, ...(!bundle?{programId:{in:enrollments.map(item=>item.programId)}}:{}) }, include: { program: true } });
 return seats.flatMap(s => { const quiz = quizzes.find(q => q.id === s.session.quizId); return quiz ? [{...s.session, quiz}] : []; });
}
export async function listStudentActiveLiveQuizzes(studentUserId: string) {
  const student = await db.studentProfile.findUnique({
    where: { userId: studentUserId },
    select: { id: true },
  });
  if (!student) return [];

  return listStudentActiveLiveQuizzesByStudentId(student.id);
}

export async function submitLiveQuizAnswerByStudentId(input: { sessionId: string; studentId: string; answer: string }) {
  const live = await getStudentLiveQuizSessionByStudentId(input.sessionId, input.studentId);
  if (!live) throw new Error("Live quiz is not available.");
  if (live.session.status !== "LIVE" || !live.currentQuestion || !live.session.currentQuestionStartedAt) {
    throw new Error("No live question is open right now.");
  }
  if (live.currentResponse) {
    throw new Error("You have already submitted an answer for this question.");
  }

  const objective = isObjectiveQuestion(live.currentQuestion.type);
  const correctAnswer = answerKeyValue(live.currentQuestion.answerKey);
  const isCorrect = objective && correctAnswer ? normalizeAnswer(input.answer) === correctAnswer : null;
  const answeredAt = new Date();
  const secondsTaken = Math.max(0, Math.round((answeredAt.getTime() - live.session.currentQuestionStartedAt.getTime()) / 1000));
  const withinWindow = secondsTaken <= live.settings.responseWindowSeconds + 3;
  if (!withinWindow) throw new Error("This question has closed. Wait for the next round.");
  const earnedPoints = isCorrect ? live.currentQuestion.points : 0;
  const currentQuestionIndex = live.quiz.questions.findIndex((question) => question.id === live.currentQuestion?.id);
  const responseByQuestionId = new Map(live.session.responses.map((response) => [response.questionId, response]));
  let consecutiveCorrectBefore = 0;
  for (let index = currentQuestionIndex - 1; index >= 0; index -= 1) {
    const previousResponse = responseByQuestionId.get(live.quiz.questions[index]?.id);
    if (!previousResponse?.isCorrect) break;
    consecutiveCorrectBefore += 1;
  }
  const streakBonusPoints = isCorrect && withinWindow && consecutiveCorrectBefore > 0 ? live.settings.streakBonusPoints : 0;
  const participationPoints = live.settings.participationPoints;
  // The same earned score strengthens the learner's Qabila.
  const housePointsAwarded = Math.max(0, earnedPoints);

  try {
    return await db.$transaction(async (tx) => {
      const response = await tx.quizLiveResponse.create({
        data: {
          sessionId: live.session.id,
          questionId: live.currentQuestion!.id,
          studentId: live.student.id,
          answer: { value: input.answer, secondsTaken, withinWindow, streakBonusPoints, participationPoints, questionCount: live.quiz.questions.length },
          isCorrect,
          earnedPoints,
          housePointsAwarded,
          answeredAt,
        },
      });

      if (housePointsAwarded > 0) {
        await tx.housePointLedger.create({
          data: {
            houseId: live.houseMembership.houseId,
            studentId: live.student.id,
            points: housePointsAwarded,
            reason: `${live.quiz.title}: correct live answer (+${housePointsAwarded} Qabila points)`,
            sourceType: "QUIZ_LIVE_ANSWER",
            sourceId: response.id,
          },
        });
      }
      return response;
    });
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === "P2002") {
      const existing = await db.quizLiveResponse.findUnique({
        where: {
          sessionId_questionId_studentId: {
            sessionId: live.session.id,
            questionId: live.currentQuestion.id,
            studentId: live.student.id,
          },
        },
      });
      if (existing) return existing;
    }
    throw error;
  }
}

export async function submitLiveQuizAnswer(input: { sessionId: string; studentUserId: string; answer: string }) {
  const student = await db.studentProfile.findUnique({
    where: { userId: input.studentUserId },
    select: { id: true },
  });
  if (!student) throw new Error("Live quiz is not available.");

  return submitLiveQuizAnswerByStudentId({ sessionId: input.sessionId, studentId: student.id, answer: input.answer });
}

export async function selectStudentQuizAvatar(input: { studentId: string; avatarId: string }) {
  const avatar = QUIZ_AVATARS.find((item) => item.id === input.avatarId);
  if (!avatar) throw new Error("Choose a valid quiz animal.");

  const student = await db.studentProfile.findUnique({
    where: { id: input.studentId },
    select: { userId: true },
  });
  if (!student) throw new Error("Student profile not found.");

  await db.user.update({ where: { id: student.userId }, data: { avatarUrl: avatar.id } });
  return avatar;
}

export async function selectStudentQuizAvatarByUserId(input: { studentUserId: string; avatarId: string }) {
  const student = await db.studentProfile.findUnique({ where: { userId: input.studentUserId }, select: { id: true } });
  if (!student) throw new Error("Student profile not found.");
  return selectStudentQuizAvatar({ studentId: student.id, avatarId: input.avatarId });
}
export function liveQuizMessage(response: { isCorrect: boolean | null }) {
  if (response.isCorrect) return QUIZ_CORRECT_MESSAGE;
  if (response.isCorrect === false) return QUIZ_INCORRECT_MESSAGE;
  return QUIZ_PARTICIPATION_MESSAGE;
}
