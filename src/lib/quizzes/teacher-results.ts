import "server-only";
import { db } from "@/lib/db";
import { homeworkDate } from "@/lib/homework/timing";
import { quizResultRows, type QuizResults } from "./results";

const sessionInclude = {
  responses: true,
  seats: { select: { studentId: true, joinedAt: true } },
} as const;
type Session = Awaited<ReturnType<typeof loadSessions>>[number];
async function loadSessions(
  teacherUserId: string,
  options: { id?: string; date?: string; take?: number } = {},
) {
  const range = options.date
    ? {
        gte: homeworkDate(options.date, "Asia/Karachi")!,
        lte: homeworkDate(options.date, "Asia/Karachi", true)!,
      }
    : undefined;
  return db.quizLiveSession.findMany({
    where: {
      teacherUserId,
      ...(options.id ? { id: options.id } : {}),
      ...(range ? { startedAt: range } : {}),
      OR: [{ startedAt: { not: null } }, { responses: { some: {} } }],
    },
    include: sessionInclude,
    orderBy: [{ startedAt: "desc" }, { createdAt: "desc" }],
    take: options.take || 6,
  });
}
async function present(sessions: Session[]): Promise<QuizResults[]> {
  const quizzes = await db.quiz.findMany({
    where: {
      id: { in: [...new Set(sessions.map((session) => session.quizId))] },
    },
    include: {
      questions: { orderBy: { sortOrder: "asc" } },
      program: { select: { title: true } },
    },
  });
  const studentIds = [
    ...new Set(
      sessions.flatMap((session) => [
        ...session.seats.map((seat) => seat.studentId),
        ...session.responses.map((response) => response.studentId),
      ]),
    ),
  ];
  const students = await db.studentProfile.findMany({
    where: { id: { in: studentIds } },
    select: {
      id: true,
      displayName: true,
      user: { select: { firstName: true, lastName: true } },
    },
  });
  return sessions.flatMap((session) => {
    const quiz = quizzes.find((quiz) => quiz.id === session.quizId);
    if (!quiz) return [];
    const ids = new Set([
      ...session.seats.map((seat) => seat.studentId),
      ...session.responses.map((response) => response.studentId),
    ]);
    return [
      {
        id: session.id,
        title: quiz.title,
        programme: quiz.program.title,
        date: (session.startedAt || session.createdAt).toISOString(),
        status: session.status,
        maxScore: quiz.questions.reduce(
          (sum, question) => sum + question.points,
          0,
        ),
        questions: quiz.questions.length,
        historicalQuestions: session.responses.some(
          (response) =>
            !quiz.questions.some(
              (question) => question.id === response.questionId &&
                (response.isCorrect !== true || question.points === response.earnedPoints),
            ),
        ),
        rows: quizResultRows(
          [...ids].map((id) => {
            const student = students.find((student) => student.id === id);
            return {
              id,
              name: student
                ? student.displayName ||
                  [student.user.firstName, student.user.lastName]
                    .filter(Boolean)
                    .join(" ")
                : "Former learner",
              joined: session.seats.some(
                (seat) => seat.studentId === id && !!seat.joinedAt,
              ),
            };
          }),
          quiz.questions,
          session.responses,
        ),
      },
    ];
  });
}
export async function recentTeacherQuizResults(
  teacherUserId: string,
  options: { date?: string; take?: number } = {},
) {
  return present(await loadSessions(teacherUserId, options));
}
export async function teacherQuizResults(teacherUserId: string, id: string) {
  if (!/^[A-Za-z0-9_-]{1,191}$/.test(id)) return null;
  return (
    (await present(await loadSessions(teacherUserId, { id, take: 1 })))[0] ||
    null
  );
}
