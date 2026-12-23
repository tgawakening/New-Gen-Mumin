export const departmentLabels = {
  arabic: "Arabic & Tajweed",
  seerah: "Seerah & Tarbiyah",
  "life-skills": "Leadership & Life Skills",
} as const;
export type ReportDepartment = keyof typeof departmentLabels;
export const departments = Object.keys(departmentLabels) as ReportDepartment[];
const normal = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
const faculty: Record<ReportDepartment, readonly string[]> = {
  arabic: ["abdul badee", "abubakar sadique", "afira tahir"],
  seerah: ["mehran raziq"],
  "life-skills": ["javeria khuram"],
};
export function reportDepartment(slug: string, title = ""): ReportDepartment | undefined {
  if (/^(arabic|tajweed)(?:-|$)/i.test(slug) || /^arabic|^tajweed/i.test(title)) return "arabic";
  if (/^seerah(?:-|$)/i.test(slug) || /\bseerah\b/i.test(title)) return "seerah";
  if (/^(life-skills|life-lessons|leadership)(?:-|$)/i.test(slug) || /life (?:skills|lessons)|leadership/i.test(title)) return "life-skills";
}
export function designatedTeacher(department: ReportDepartment, name: string) {
  return faculty[department].includes(normal(name));
}
// Additional faculty may be expressly selected for historical learners only.
// Do not change the designated teachers for the active student population.
export function historicalReviewTeacher(department: ReportDepartment, name: string) {
  return designatedTeacher(department, name) || (department === "seerah" && normal(name) === "sabah abdissamee");
}
export type CoverageResponse = { key: string; teacherName: string; programme: string; eligible: boolean; status: string; historicalDepartment?: string };
export function departmentCoverage<T extends CoverageResponse>(department: ReportDepartment, rows: T[]) {
  const assigned = rows.filter(row => row.eligible && reportDepartment("", row.programme) === department &&
    (designatedTeacher(department, row.teacherName) || (row.historicalDepartment === department && historicalReviewTeacher(department, row.teacherName))));
  const submitted = assigned.filter(row => row.status === "SUBMITTED");
  const distinctTeachers = new Set(assigned.map(row => normal(row.teacherName)));
  const conflict = distinctTeachers.size > 1 || submitted.length > 1;
  return { department, assigned, submitted, conflict, complete: !conflict && submitted.length === 1 };
}
export type ScoreRecord = { studentId: string; earned: number; maximum: number };
export function uniqueScore(records: ScoreRecord[]) {
  // Multiple versions or attempts require manual verification, not a best score.
  if (records.length !== 1) return undefined;
  const record = records[0];
  return Number.isFinite(record.earned) && Number.isFinite(record.maximum) &&
    record.maximum > 0 && record.earned >= 0 && record.earned <= record.maximum ? record : undefined;
}
export function isTestLearner(name: string) {
  return /^test (?:student|learner)(?:\s|$)/i.test(name.trim());
}
