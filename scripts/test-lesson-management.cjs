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
      Map,
    },
  );
  return exports;
}
const payload = load("src/lib/genm/published-content.ts");
const edit = load("src/lib/teacher/lesson-edit.ts", {
  "@/lib/genm/published-content": payload,
}).editedLessonSummary;
const file = {
  id: "file-1",
  name: "Worksheet.pdf",
  url: "https://drive.test/one",
  mimeType: "application/pdf",
};
test("editing lesson text keeps files, curriculum placement and parent metadata", () => {
  const old = {
    summary: payload.buildLessonPayload({
      topic: "Original",
      summary: "Old summary",
      attachments: [file],
      weekLabel: "Week 2",
      termId: "term-1",
      parentPrompt: "Discuss at home",
      materials: "Notes",
    }),
    homework: null,
  };
  const saved = payload.parseLessonPayload(
    edit(old, {
      topic: "Updated",
      summary: "New summary",
      weekLabel: null,
      termId: null,
      attachments: [],
    }),
  );
  assert.equal(saved.topic, "Updated");
  assert.equal(saved.summary, "New summary");
  assert.equal(saved.attachments[0].id, "file-1");
  assert.equal(saved.weekLabel, "Week 2");
  assert.equal(saved.termId, "term-1");
  assert.equal(saved.parentPrompt, "Discuss at home");
  assert.equal(saved.materials, "Notes");
});
test("new lesson files append without duplicate IDs; link fields remain editable", () => {
  const old = {
    summary: payload.buildLessonPayload({
      topic: "One",
      summary: "Summary",
      attachments: [file],
      resourceLinks: ["https://old.test"],
    }),
    homework: null,
  };
  const saved = payload.parseLessonPayload(
    edit(old, {
      topic: "One",
      summary: "Summary",
      attachments: [file, { ...file, id: "file-2" }],
      resourceLinks: ["https://new.test"],
    }),
  );
  assert.equal(saved.attachments.length, 2);
  assert.equal(saved.resourceLinks[0], "https://new.test");
});
const workspace = fs.readFileSync(
  "src/app/teacher/course-builder/CourseBuilderWorkspace.tsx",
  "utf8",
);
const ast = ts.createSourceFile(
  "workspace.tsx",
  workspace,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
function extracted(name, globals) {
  let found;
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name)
      found = node;
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(found, name);
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(found.getText(ast) + "\nexports.run=" + name + ";", {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    { exports, Date, ...globals },
  );
  return exports.run;
}
function removal({
  role = "TEACHER",
  userId = "teacher",
  allowed = true,
  exists = true,
} = {}) {
  const deleted = [],
    refreshed = [];
  const run = extracted("deleteLessonAction", {
    teacherUserId: "teacher",
    selectedProgrammeSlug: "life-lessons",
    successRedirectPath: "/teacher/course-builder/life-lessons",
    getCurrentSession: async () => ({ user: { id: userId, role } }),
    db: {
      lessonLog: {
        findUnique: async () =>
          exists
            ? {
                id: "duplicate",
                schedule: { programId: "life", teacher: { userId: "teacher" } },
              }
            : null,
        delete: async ({ where }) => deleted.push(where.id),
      },
    },
    canManageBuilderProgram: async () => allowed,
    revalidatePath: (p) => refreshed.push(p),
    errorRedirect: (p, m) => p + "?error=" + m,
    redirect: (p) => {
      throw Error(p);
    },
  });
  return {
    run: () => run(new Map([["lessonLogId", "duplicate"]])),
    deleted,
    refreshed,
  };
}
test("removal targets exactly the chosen lesson and refreshes family and teacher views", async () => {
  const f = removal();
  await assert.rejects(f.run(), /success=lesson_deleted/);
  assert.deepEqual(f.deleted, ["duplicate"]);
  for (const path of [
    "/teacher/course-builder",
    "/teacher/course-builder/life-lessons",
    "/student",
    "/parent",
    "/student/courses",
    "/parent/courses",
  ])
    assert.ok(f.refreshed.includes(path), path);
});
test("another teacher, student and missing lessons never report successful removal", async () => {
  for (const setup of [
    { role: "STUDENT" },
    { userId: "another" },
    { allowed: false },
    { exists: false },
  ]) {
    const f = removal(setup);
    await assert.rejects(f.run(), /auth\/login|not available/);
    assert.equal(f.deleted.length, 0);
  }
});
test("existing ownership rules permit the schedule owner and assigned programme lead only", async () => {
  for (const [userId, email, assigned, expected] of [
    ["owner", "other@test", false, true],
    ["lead", "globalawakeningchannel@gmail.com", true, true],
    ["lead", "globalawakeningchannel@gmail.com", false, false],
    ["peer", "peer@test", true, false],
  ]) {
    const can = extracted("canManageBuilderProgram", {
      PROGRAMME_LEAD_EMAIL: "globalawakeningchannel@gmail.com",
      db: {
        teacherProfile: {
          findUnique: async () => ({
            user: { email },
            programAssignments: assigned ? [{ programId: "life" }] : [],
          }),
        },
      },
    });
    assert.equal(
      await can({
        teacherUserId: userId,
        programId: "life",
        ownerTeacherUserId: "owner",
      }),
      expected,
    );
  }
});
test("overview actions identify each lesson separately and use the shared confirmation control", () => {
  const overview = workspace.slice(
    workspace.indexOf('title="Latest lesson updates"'),
    workspace.indexOf('<TeacherSection eyebrow="Tasks"'),
  );
  assert.match(overview, /lessonId: entry.id/);
  assert.match(overview, /LessonRemoveForm id=\{entry.id\}/);
  assert.ok(!workspace.includes("<form action={deleteLessonAction}>"));
});
