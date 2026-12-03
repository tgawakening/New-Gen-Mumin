export type ResultQuestion = { id: string; prompt: string; points: number };
export type SavedQuizResponse = {
  studentId: string;
  questionId: string;
  isCorrect: boolean | null;
  earnedPoints: number;
  answer: unknown;
};
export type QuizResultRow = {
  id: string;
  name: string;
  rank: number | null;
  participated: boolean;
  score: number;
  correct: number;
  wrong: number;
  pending: number;
  unanswered: number;
  answers: {
    questionId: string;
    prompt: string;
    answer: string;
    result: "Correct" | "Wrong" | "Awaiting review";
    points: number;
  }[];
};
export type QuizResults = {
  id: string;
  title: string;
  programme: string;
  date: string;
  status: string;
  maxScore: number;
  questions: number;
  historicalQuestions: boolean;
  rows: QuizResultRow[];
};
function savedAnswer(value: unknown) {
  if (typeof value === "string") return value;
  if (
    value &&
    typeof value === "object" &&
    "value" in value &&
    typeof value.value === "string"
  )
    return value.value;
  if (
    value &&
    typeof value === "object" &&
    "answer" in value &&
    typeof value.answer === "string"
  )
    return value.answer;
  return "Saved answer";
}
/** Marks come from persisted responses, never guessed from the current answer key. */
export function quizResultRows(
  students: { id: string; name: string; joined: boolean }[],
  questions: ResultQuestion[],
  responses: SavedQuizResponse[],
) {
  const byId = new Map(questions.map((question) => [question.id, question]));
  const rows: QuizResultRow[] = students.map((student) => {
    const answers = [
      ...new Map(
        responses
          .filter((response) => response.studentId === student.id)
          .map((response) => [response.questionId, response]),
      ).values(),
    ];
    return {
      id: student.id,
      name: student.name,
      rank: null,
      participated: student.joined || answers.length > 0,
      score: answers.reduce((sum, response) => sum + response.earnedPoints, 0),
      correct: answers.filter((response) => response.isCorrect === true).length,
      wrong: answers.filter((response) => response.isCorrect === false).length,
      pending: answers.filter((response) => response.isCorrect == null).length,
      unanswered: questions.filter(
        (question) =>
          !answers.some((answer) => answer.questionId === question.id),
      ).length,
      answers: answers.map((response) => ({
        questionId: response.questionId,
        prompt:
          byId.get(response.questionId)?.prompt ||
          "Earlier question (no longer in the quiz)",
        answer: savedAnswer(response.answer),
        result:
          response.isCorrect === true
            ? "Correct"
            : response.isCorrect === false
              ? "Wrong"
              : "Awaiting review",
        points: response.earnedPoints,
      })),
    };
  });
  rows.sort(
    (a, b) =>
      Number(b.participated) - Number(a.participated) ||
      b.score - a.score ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
  let rank = 0,
    previous: number | null = null;
  rows.forEach((row, index) => {
    if (!row.participated) return;
    if (row.score !== previous) rank = index + 1;
    row.rank = rank;
    previous = row.score;
  });
  return rows;
}

export const quizResultDate = (date: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Karachi",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(date));

export type QuizResultsSummary = Omit<QuizResults, "rows"> & {
  rows: Omit<QuizResultRow, "answers">[];
};
export function quizResultsSummary(result: QuizResults): QuizResultsSummary {
  return {
    ...result,
    rows: result.rows.map(
      ({
        id,
        name,
        rank,
        participated,
        score,
        correct,
        wrong,
        pending,
        unanswered,
      }) => ({
        id,
        name,
        rank,
        participated,
        score,
        correct,
        wrong,
        pending,
        unanswered,
      }),
    ),
  };
}
