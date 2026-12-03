const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  ts = require("typescript");
function load(file, deps = {}) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports,
      require: (id) => (id in deps ? deps[id] : require(id)),
      Date,
      Intl,
      URL,
      Map,
      Set,
      Response,
      Request,
    },
  );
  return exports;
}
const pure = load("src/lib/quizzes/results.ts");
const questions = [
  { id: "q1", prompt: "One", points: 3 },
  { id: "q2", prompt: "Two", points: 2 },
  { id: "q3", prompt: "Three", points: 1 },
];
const response = (studentId, questionId, isCorrect, earnedPoints) => ({
  studentId,
  questionId,
  isCorrect,
  earnedPoints,
  answer: { value: "Saved answer" },
});
test("rank by saved points descending; ties share rank and unjoined learners are last", () => {
  const rows = pure.quizResultRows(
    [
      { id: "a", name: "Ali", joined: true },
      { id: "b", name: "Bilal", joined: true },
      { id: "c", name: "Cedar", joined: true },
      { id: "d", name: "Absent", joined: false },
    ],
    questions,
    [
      response("a", "q1", true, 3),
      response("b", "q1", true, 3),
      response("b", "q2", true, 2),
      response("c", "q1", true, 3),
    ],
  );
  assert.deepEqual(
    Array.from(rows, (r) => r.id),
    ["b", "a", "c", "d"],
  );
  assert.deepEqual(
    Array.from(rows, (r) => r.rank),
    [1, 2, 2, null],
  );
  assert.equal(rows[0].score, 5);
  assert.equal(rows[3].participated, false);
});
test("correct, wrong, unanswered and pending are distinct and never regraded against edited keys", () => {
  const rows = pure.quizResultRows(
    [{ id: "a", name: "Ali", joined: true }],
    questions,
    [
      response("a", "q1", true, 3),
      response("a", "q2", false, 0),
      response("a", "old-question", null, 0),
    ],
  );
  const row = rows[0];
  assert.equal(row.correct, 1);
  assert.equal(row.wrong, 1);
  assert.equal(row.pending, 1);
  assert.equal(row.unanswered, 1);
  assert.equal(row.score, 3);
  assert.equal(row.answers[2].result, "Awaiting review");
  assert.match(row.answers[2].prompt, /Earlier question/);
  assert.equal(row.answers[0].answer, "Saved answer");
});
test("joined learner with no answers gets zero and unanswered, never fabricated wrong answers", () => {
  const [row] = pure.quizResultRows(
    [{ id: "a", name: "Ali", joined: true }],
    questions,
    [],
  );
  assert.equal(row.score, 0);
  assert.equal(row.wrong, 0);
  assert.equal(row.unanswered, 3);
  assert.equal(row.rank, 1);
});
function serviceFixture() {
  const reads = [];
  const session = {
    id: "session",
    quizId: "quiz",
    teacherUserId: "teacher",
    startedAt: new Date("2026-12-02T20:00:00Z"),
    createdAt: new Date("2026-12-02T20:00:00Z"),
    status: "ENDED",
    seats: [{ studentId: "a", joinedAt: new Date() }],
    responses: [response("a", "q1", true, 3)],
  };
  const db = {
    quizLiveSession: {
      findMany: async (query) => {
        reads.push(query);
        return query.where.teacherUserId === "teacher" &&
          (!query.where.id || query.where.id === "session")
          ? [session]
          : [];
      },
    },
    quiz: {
      findMany: async () => [
        {
          id: "quiz",
          title: "Seerah quiz",
          questions,
          program: { title: "Seerah" },
        },
      ],
    },
    studentProfile: {
      findMany: async () => [
        {
          id: "a",
          displayName: "Ali",
          user: { firstName: "Ali", lastName: "" },
        },
      ],
    },
  };
  const service = load("src/lib/quizzes/teacher-results.ts", {
    "server-only": {},
    "@/lib/db": { db },
    "@/lib/homework/timing": load("src/lib/homework/timing.ts"),
    "./results": pure,
  });
  return { service, reads };
}
test("service scopes every report to its owning teacher and a single session", async () => {
  const f = serviceFixture();
  assert.equal(
    (await f.service.teacherQuizResults("teacher", "session")).rows[0].score,
    3,
  );
  assert.equal(
    await f.service.teacherQuizResults("other-teacher", "session"),
    null,
  );
  assert.equal(await f.service.teacherQuizResults("teacher", "missing"), null);
  assert.equal(await f.service.teacherQuizResults("teacher", "bad/id"), null);
  assert.equal(f.reads[0].where.teacherUserId, "teacher");
  assert.equal(f.reads[0].where.id, "session");
});
test("date selection uses Pakistan day boundaries and rejects malformed dates", async () => {
  const f = serviceFixture();
  await f.service.recentTeacherQuizResults("teacher", { date: "2026-12-03" });
  assert.equal(
    f.reads[0].where.startedAt.gte.toISOString(),
    "2026-12-02T19:00:00.000Z",
  );
  assert.equal(
    f.reads[0].where.startedAt.lte.toISOString(),
    "2026-12-03T18:59:59.999Z",
  );
  await assert.rejects(
    f.service.recentTeacherQuizResults("teacher", { date: "2026-02-31" }),
    /valid/,
  );
});
test("API rejects students and anonymous requests, and never exposes another teacher results", async () => {
  for (const role of [null, "STUDENT", "PARENT", "TEACHER"]) {
    let called = false;
    const api = load("src/app/api/quizzes/results/[sessionId]/route.ts", {
      "@/lib/auth/session": {
        getCurrentSession: async () =>
          role ? { user: { id: "wrong-teacher", role } } : null,
      },
      "@/lib/quizzes/teacher-results": {
        teacherQuizResults: async (id) => {
          called = true;
          assert.equal(id, "wrong-teacher");
          return null;
        },
      },
    });
    const r = await api.GET(
      new Request("https://genmumin.test/api/quizzes/results/session"),
      { params: Promise.resolve({ sessionId: "session" }) },
    );
    assert.equal(r.status, role === "TEACHER" ? 404 : 403);
    assert.equal(called, role === "TEACHER");
    assert.equal(r.headers.get("cache-control"), "private, no-store");
  }
});
