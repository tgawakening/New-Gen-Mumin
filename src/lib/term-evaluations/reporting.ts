import type { AdminEvaluationRow } from "./service";
import { evaluationAnswers, evaluationQuestions } from "./questionnaire";

export type EvaluationFilters = { programme?: string; teacher?: string; class?: string; student?: string; status?: string };

export function filterEvaluations(rows: AdminEvaluationRow[], filters: EvaluationFilters) {
  const student = filters.student?.trim().toLowerCase();
  return rows.filter(row => (!filters.programme || row.programId === filters.programme) &&
    (!filters.teacher || row.teacherId === filters.teacher) &&
    (!filters.class || row.classes.some(item => item.id === filters.class)) &&
    (!student || row.studentName.toLowerCase().includes(student)) &&
    (!filters.status || row.status === filters.status));
}

export function evaluationCounts(rows: Pick<AdminEvaluationRow, "eligible" | "status">[]) {
  const eligible = rows.filter(row => row.eligible);
  return {
    expected: eligible.length,
    submitted: eligible.filter(row => row.status === "SUBMITTED").length,
    draft: eligible.filter(row => row.status === "DRAFT").length,
    withdrawn: eligible.filter(row => row.status === "WITHDRAWN").length,
    pending: eligible.filter(row => row.status === "PENDING" || row.status === "WITHDRAWN").length,
  };
}

const responsePriority = (row: AdminEvaluationRow) => row.eligible
  ? row.status === "SUBMITTED" ? 0 : row.status === "DRAFT" ? 1 : 2
  : 3;

function orderedResponses(rows: AdminEvaluationRow[]) {
  return [...rows].sort((a, b) => responsePriority(a) - responsePriority(b)
    || a.studentName.localeCompare(b.studentName) || a.teacherName.localeCompare(b.teacherName)
    || a.programme.localeCompare(b.programme) || a.key.localeCompare(b.key));
}

/** Group on stable IDs, not names; each source programme remains distinct. */
export function groupEvaluationsByTeacher(rows: AdminEvaluationRow[]) {
  return [...Map.groupBy(rows, row => row.teacherId)].map(([id, teacherRows]) => ({
    id, name: teacherRows[0].teacherName, rows: teacherRows,
    programmes: [...Map.groupBy(teacherRows, row => row.programId)].map(([programId, programRows]) => ({
      id: programId, name: programRows[0].programme, rows: orderedResponses(programRows),
    })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
  })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function groupEvaluationsByStudent(rows: AdminEvaluationRow[]) {
  return [...Map.groupBy(rows, row => row.studentId)].map(([id, studentRows]) => ({
    id, name: studentRows[0].studentName,
    rows: [...studentRows].sort((a, b) => Number(b.eligible) - Number(a.eligible)
      || a.programme.localeCompare(b.programme) || a.teacherName.localeCompare(b.teacherName) || a.key.localeCompare(b.key)),
  })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function csvCell(value: string) {
  const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function evaluationCsv(rows: AdminEvaluationRow[], term: string) {
  const header = ["Term", "Student", "Programme", "Teacher", "Classes", "Assignment", "Status",
    ...evaluationQuestions.map(question => question.title), "Homework percentage", "Assessment basis", "Teacher remarks", "Submitted (UTC)", "Last updated (UTC)"];
  const records = rows.flatMap(row => {
    if (row.status !== "SUBMITTED" || !row.evaluation) return [];
    const answers = evaluationAnswers(row.evaluation.answers);
    return [[term, row.studentName, row.programme, row.teacherName, row.classes.map(item => item.title).join(" / "),
      row.eligible ? "Current" : (row.priorProgrammeResponse ? "Prior programme response (history)" : "Former") + (row.historicalProgramme ? " · Original course: " + row.historicalProgramme : ""), "Submitted", ...evaluationQuestions.map(question => answers[question.key]),
      answers.homeworkPercentage, answers.homeworkBasis, answers.remarks, row.evaluation.submittedAt?.toISOString() ?? "", row.evaluation.updatedAt.toISOString()]];
  });
  return [header, ...records].map(row => row.map(csvCell).join(",")).join("\r\n");
}

export function parseEvaluationDeadline(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const asUtc = new Date(value + ":00Z");
  if (!Number.isFinite(asUtc.getTime()) || asUtc.toISOString().slice(0, 16) !== value) return null;
  return new Date(value + ":00+05:00");
}

