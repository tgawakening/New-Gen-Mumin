export const teacherEvaluationPath = "/teacher/term-evaluations";
export const adminEvaluationPath = "/admin/term-reporting";

// Stable scope for Sir Mehran’s single Seerah evaluation per learner.
// Keep this identifier unchanged to preserve previously saved evaluations.
export const universalEvaluationProgramId = "universal:mehran";
export const universalEvaluationProgramme = "Seerah";

// Arabic and Tajweed remain separate course enrolments, but are one department
// for term-end evaluations. Stable across terms and individual course changes.
export const arabicTajweedEvaluationProgramId = "department:arabic-tajweed";
export const arabicTajweedEvaluationProgramme = "Arabic & Tajweed";

export function isArabicTajweedProgramme(slug: string) {
  return /^(arabic|tajweed)(-|$)/i.test(slug.trim());
}


export const evaluationQuestions = [
  { key: "character", title: "Character & Adab", prompt: "How consistently does the student demonstrate respect, honesty, responsibility and the Islamic values taught during the term?", options: ["Consistently demonstrated", "Usually demonstrated", "Still developing", "Requires further guidance", "Insufficient observation"] },
  { key: "development", title: "Personal Development", prompt: "How well does the student demonstrate initiative, self-management, perseverance and willingness to learn from feedback?", options: ["Excellent progress", "Good progress", "Gradual progress", "Requires further support", "Insufficient observation"] },
  { key: "community", title: "Qabila & Community Contribution", prompt: "How actively does the student cooperate with others, support fellow students and contribute to group responsibilities?", options: ["Proactive and supportive", "Actively participates", "Participates occasionally", "Requires encouragement", "Insufficient observation / Not applicable"] },
  { key: "homework", title: "Homework Assessment", prompt: "How would you assess the student's overall homework quality, effort and improvement?", options: ["Excellent quality and effort", "Good quality and effort", "Satisfactory", "Requires improvement", "Insufficient records / Not applicable"] },
] as const;

export const remarksPrompt = "What are the student's key strengths, areas for improvement and recommendations for parents to support their development next term?";
export type EvaluationAnswers = Record<(typeof evaluationQuestions)[number]["key"], string> & {
  remarks: string;
  facultyFeedback: string;
  homeworkPercentage: string;
  homeworkBasis: string;
};

export const emptyEvaluation: EvaluationAnswers = {
  character: "", development: "", community: "", homework: "",
  remarks: "", facultyFeedback: "", homeworkPercentage: "", homeworkBasis: "",
};

export function validateEvaluation(answers: EvaluationAnswers, submitting: boolean) {
  if (evaluationQuestions.some(question => answers[question.key]
    ? !(question.options as readonly string[]).includes(answers[question.key]) : submitting)) {
    return "Choose a valid answer for each of the four assessment questions.";
  }
  if (submitting && !answers.remarks.trim()) return "Enter your personal remarks.";
  if (answers.remarks.length > 3000 || answers.facultyFeedback.length > 3000) return "Keep each remarks field within 3,000 characters.";
  if (!submitting) return null;
  if (answers.homeworkPercentage !== "") {
    const score = Number(answers.homeworkPercentage);
    if (!/^\d+(?:\.\d{1,2})?$/.test(answers.homeworkPercentage) || score > 100) return "Enter a homework percentage between 0 and 100.";
    if (!["RECORDED_GRADES", "TEACHER_RUBRIC"].includes(answers.homeworkBasis)) return "Choose the recorded grades or teacher rubric that supports the percentage.";
  }
  return null;
}

export function evaluationAnswers(value: unknown): EvaluationAnswers {
  const fields = { ...emptyEvaluation };
  if (!value || typeof value !== "object") return fields;
  for (const key of Object.keys(fields) as Array<keyof EvaluationAnswers>) {
    const entry = (value as Partial<EvaluationAnswers>)[key];
    if (typeof entry === "string") fields[key] = entry.trim();
  }
  return fields;
}

export function isPendingEvaluation(row: { status: string }) {
  return row.status === "PENDING" || row.status === "WITHDRAWN";
}

export function nextOutstandingEvaluation<T extends { key: string; status: string; editable: boolean }>(rows: T[], visible: T[], currentKey: string) {
  const position = visible.findIndex(row => row.key === currentKey);
  const order = [...visible.slice(position + 1), ...visible.slice(0, Math.max(0, position)), ...rows];
  const available = order.filter(row => row.editable && row.key !== currentKey);
  return available.find(isPendingEvaluation) ?? available.find(row => row.status === "DRAFT");
}

