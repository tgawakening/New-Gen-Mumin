/**
 * Parent-facing report contract. No database imports and deliberately no
 * confidential faculty feedback, attendance estimates, or worship grades.
 * Private working previews use the same parent-facing field allowlist.
 */
export type DepartmentKey = "arabic" | "seerah" | "life-skills" | "community" | (string & {});
export type HomeworkBasis = "RECORDED_GRADES" | "TEACHER_RUBRIC";

export type ReportStudent = {
  id?: string;
  name: string;
  assignedArabicClass?: string;
  arabicClassId?: string;
  avatar?: "boy" | "girl";
};
/** Use only consistent, explicitly recorded registration data. */
export function reportStudentAvatar(genders: (string | null | undefined)[]): ReportStudent["avatar"] {
  const values = genders.filter(g => g?.trim()).map(g => {
    const value = g!.trim().toLowerCase();
    return ["boy", "male", "m"].includes(value) ? "boy" : ["girl", "female", "f"].includes(value) ? "girl" : undefined;
  });
  return values.length && values.every(value => value === values[0]) ? values[0] : undefined;
}
export type ReportTerm = {
  id?: string;
  label: string;
  header: string;
  reportingPeriod: string;
  startDate?: string;
  endDate?: string;
};
export type DepartmentAssessment = {
  department: DepartmentKey;
  label: string;
  obtainedMarks?: number;
  maximumMarks?: number;
  percentage?: number;
  assessmentLabel?: string;
  qualitativeResult?: string;
  evidence?: string;
};

export type TeacherEvaluation = {
  id?: string;
  department: DepartmentKey;
  departmentLabel: string;
  teacherName?: string;
  classId?: string;
  character?: string;
  development?: string;
  community?: string;
  homework?: string;
  homeworkPercentage?: number;
  homeworkBasis?: HomeworkBasis;
  remarks?: string;
};

export type RecordedHomework = { submitted: number; assigned: number };

export type Contribution = { category: string; label: string; points: number };
export type CharacterBadge = { id?: string; title: string; earnedAt?: string; reason?: string };
export type Recognition = {
  id?: string;
  title: string;
  reason?: string;
  week?: string;
  count?: number;
  certificateCode?: string;
  childPointsNote?: string;
};

export type RecordedTracker = {
  recordedDays?: number;
  markedComplete?: number;
  recordedOpportunities?: number;
  recordedPoints?: number;
};
export type SunnahTracker = RecordedTracker & { submissionCredit?: number; taskCredit?: number };
export type PrayerRecord = { prayer: string; markedComplete: number; recorded: number };
export type FardhTracker = RecordedTracker & { prayers?: PrayerRecord[] };
export type CommunityReport = {
  qabilaName?: string;
  role?: string;
  netPoints?: number;
  contributions?: Contribution[];
  badges?: CharacterBadge[];
  weeklyRecognition?: Recognition[];
  linkedFamilyRecognition?: Recognition[];
  sunnah?: SunnahTracker;
  fardh?: FardhTracker;
  participation?: { communityChatDays?: number; qabilaChatDays?: number; classEvents?: number; otherRecorded?: string };
};

/** Future compiler must retrieve approved originals from private storage,
 * validate class/term scope, and append full original pages in this order.
 * Only approved class-level attachments are compiled into private drafts. */
export type DepartmentAttachment = {
  id: string;
  programmeId: string;
  termId: string;
  classId?: string;
  documentType: "learning-report" | "planner";
  originalFilename: string;
  privateStorageKey: string;
  mimeType: "application/pdf";
  approved: boolean;
  order: number;
};
export type DepartmentRoadmap = {
  department: DepartmentKey;
  label: string;
  assignedClass?: string;
  termOverview?: string;
  nextTermOverview?: string;
  attachments?: DepartmentAttachment[];
};

export type StudentReportData = {
  mode: "demonstration" | "student";
  draft?: boolean;
  draftWarnings?: string[];
  enrolledDepartments?: DepartmentKey[];
  homeworkSubmittedCount?: number;
  arabicLevelSelectionAllowed?: boolean;
  arabicLevel?: "beginner" | "advanced";
  arabicPack?: "shared" | "badee";
  student: ReportStudent;
  term: ReportTerm;
  assessments: DepartmentAssessment[];
  evaluations: TeacherEvaluation[];
  homework?: RecordedHomework;
  community?: CommunityReport;
  roadmaps: DepartmentRoadmap[];
  plannerPeriod?: string;
  communityPlanner?: { month: string; topic: string }[];
  reportPackNote?: string;
  includedPackLabels?: string[];
  closingNote?: string;
};

export function validPercentage(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}
export function recordedRatio(numerator?: number, denominator?: number) {
  if (numerator === undefined || denominator === undefined || !Number.isFinite(numerator) || !Number.isFinite(denominator)
    || numerator < 0 || denominator < 0 || numerator > denominator) return undefined;
  return { numerator, denominator, percentage: denominator > 0 ? numerator / denominator * 100 : undefined };
}
export function supportedHomeworkPercentage(evaluation: TeacherEvaluation) {
  return validPercentage(evaluation.homeworkPercentage) &&
    (evaluation.homeworkBasis === "RECORDED_GRADES" || evaluation.homeworkBasis === "TEACHER_RUBRIC")
    ? evaluation.homeworkPercentage : undefined;
}

/** Future integration adapter: only submitted answers and explicitly selected
 * public fields qualify. Draft/withdrawn responses and facultyFeedback cannot leak. */
export function submittedTeacherEvaluation(input: {
  status: string;
  department: DepartmentKey;
  departmentLabel: string;
  teacherName?: string;
  id?: string;
  classId?: string;
  answers: unknown;
}): TeacherEvaluation | undefined {
  if (input.status !== "SUBMITTED" || !input.answers || typeof input.answers !== "object") return undefined;
  const answers = input.answers as Record<string, unknown>;
  const string = (key: string) => typeof answers[key] === "string" && answers[key].trim() ? answers[key].trim() : undefined;
  const basis = string("homeworkBasis");
  const rawPercentage = string("homeworkPercentage");
  const percentage = rawPercentage !== undefined && /^\d+(?:\.\d{1,2})?$/.test(rawPercentage) ? Number(rawPercentage) : undefined;
  return {
    id: input.id, department: input.department, departmentLabel: input.departmentLabel, teacherName: input.teacherName, classId: input.classId,
    character: string("character"), development: string("development"), community: string("community"), homework: string("homework"), remarks: string("remarks"),
    ...(validPercentage(percentage) && (basis === "RECORDED_GRADES" || basis === "TEACHER_RUBRIC") ? { homeworkPercentage: percentage, homeworkBasis: basis } : {}),
  };
}
