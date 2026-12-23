import "server-only";
import { db } from "@/lib/db";
import { createReadOnlyRosterResolver } from "@/lib/live-classes/service";
import { learnerRosterName } from "@/lib/students/roster-name";
import { adminEvaluationData } from "@/lib/term-evaluations/service";
import { departmentCoverage, departmentLabels, departments, historicalReviewTeacher, isTestLearner, reportDepartment, uniqueScore, type ReportDepartment, type ScoreRecord } from "./readiness";
import { submittedTeacherEvaluation, type StudentReportData } from "./model";
import { requiredReportPacks, reportPacks } from "./packs";
import { reportFontMetrics } from "./font-metrics";

const day = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const dateLabel = (date: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Karachi" }).format(date);

export async function loadReportWorkspace(campaignId?: string) {
  const campaign = campaignId
    ? await db.termEvaluationCampaign.findUnique({ where: { id: campaignId }, include: { term: true } })
    : (await db.termEvaluationCampaign.findFirst({ where: { status: "OPEN" }, orderBy: { term: { endDate: "desc" } }, include: { term: true } })) ?? await db.termEvaluationCampaign.findFirst({ orderBy: { term: { endDate: "desc" } }, include: { term: true } });
  if (!campaign) return null;
  const [evaluation, programmes, preparations, settings, historical, documents, teachers] = await Promise.all([
    adminEvaluationData(campaign.id),
    db.program.findMany({ where: { isBundle: false }, select: { id: true, slug: true, title: true } }),
    db.termReportPreparation.findMany({ where: { campaignId: campaign.id } }),
    db.termReportSettings.findUnique({ where: { campaignId: campaign.id } }),
    db.termEvaluationHistoricalAssignment.findMany({ where: { campaignId: campaign.id } }),
    db.termReportDocument.findMany({ where: { campaignId: campaign.id }, select: { packKey: true, fileName: true, pageCount: true, updatedAt: true } }),
    db.teacherProfile.findMany({ where: { isActive: true, user: { role: "TEACHER", status: "ACTIVE" } },
      select: { id: true, user: { select: { firstName: true, lastName: true } }, programAssignments: { select: { programId: true } } } }),
  ]);
  if (!evaluation) return null;
  const relevant = programmes.flatMap(program => {
    const department = reportDepartment(program.slug, program.title);
    return department ? [{ ...program, department }] : [];
  });
  const resolver = createReadOnlyRosterResolver();
  const roster = await Promise.all(relevant.map(async program => ({ ...program, students: await resolver.read.eligible(program.id) })));
  const map = new Map<string, { id: string; name: string; scopes: Set<ReportDepartment> }>();
  const excluded: string[] = [];
  for (const program of roster) for (const student of program.students) {
    const name = learnerRosterName(student);
    if (student.user.status !== "ACTIVE" || isTestLearner(name)) { excluded.push(name); continue; }
    const record = map.get(student.id) ?? { id: student.id, name, scopes: new Set<ReportDepartment>() };
    record.scopes.add(program.department);
    map.set(student.id, record);
  }
  // Current eligibility is not a frozen historical roster; surface former
  // candidates separately rather than reactivate access or infer historic classes.
  const former = await db.studentProfile.findMany({
    where: { id: { notIn: Array.from(map.keys()) }, OR: [{ user: { status: { not: "ACTIVE" } } }, { enrollments: { some: { programId: { in: relevant.map(program => program.id) }, status: "CANCELLED" } } }], enrollments: { some: {
      programId: { in: relevant.map(program => program.id) },
      status: { in: ["ACTIVE", "CONFIRMED", "COMPLETED", "CANCELLED"] },
      createdAt: { lte: campaign.term.endDate },
      OR: [{ completedAt: null }, { completedAt: { gte: campaign.term.startDate } }],
    } } },
    select: { id: true, displayName: true, user: { select: { firstName: true, lastName: true } }, enrollments: {
      where: { programId: { in: relevant.map(program => program.id) }, status: { in: ["ACTIVE", "CONFIRMED", "COMPLETED", "CANCELLED"] },
        createdAt: { lte: campaign.term.endDate }, OR: [{ completedAt: null }, { completedAt: { gte: campaign.term.startDate } }] },
      select: { programId: true, status: true, startedAt: true, completedAt: true },
    } },
  });
  const formerLearners = former.filter(student => !isTestLearner(learnerRosterName(student)) && student.enrollments.length).map(student => ({
    name: learnerRosterName(student), id: student.id,
    programmes: student.enrollments.map(enrollment => relevant.find(program => program.id === enrollment.programId)?.title + " (" + enrollment.status.toLowerCase() + ")"),
    scopes: departments.filter(department => student.enrollments.some(enrollment => relevant.some(program => program.id === enrollment.programId && program.department === department))),
    assignments: historical.filter(item => item.studentId === student.id),
    // Even a saved draft or withdrawn response must remain with its original author.
    lockedDepartments: historical.filter(item => item.studentId === student.id && evaluation.rows.some(row =>
      row.studentId === student.id && row.teacherId === item.teacherId && row.evaluation)).map(item => item.department),
    choices: departments.flatMap(department => {
      const programIds = student.enrollments.map(item => item.programId).filter(id => relevant.some(program => program.id === id && program.department === department));
      return teachers.flatMap(teacher => {
        const name = [teacher.user.firstName, teacher.user.lastName].filter(Boolean).join(" ");
        const programId = teacher.programAssignments.find(row => programIds.includes(row.programId))?.programId;
        return programId && historicalReviewTeacher(department, name) ? [{ department, teacherId: teacher.id, name, programId }] : [];
      });
    }),
  }));
  for (const student of formerLearners) {
    if (student.assignments.length) map.set(student.id, { id: student.id, name: student.name, scopes: new Set(student.scopes) });
  }
  const settingsLearners = Array.from(map.values()).map(learner => {
    const rows = evaluation.rows.filter(row => row.studentId === learner.id);
    const original = departments.filter(department => learner.scopes.has(department)).map(department => departmentCoverage(department, rows));
    const saved = preparations.find(item => item.studentId === learner.id);
    const scope = Array.isArray(saved?.scope) ? original.filter(c => (saved.scope as unknown[]).includes(c.department)) : original;
    const coverage = scope.map(c => c.department === "arabic" && saved?.arabicTeacherId && c.assigned.some(row => row.teacherId === saved.arabicTeacherId)
      ? departmentCoverage(c.department, rows.filter(row => row.teacherId === saved.arabicTeacherId)) : c);
    const submitted = coverage.reduce((sum, c) => sum + Number(c.submitted.length > 0), 0);
    return { id: learner.id, name: learner.name, coverage, original, saved, submitted, complete: coverage.length > 0 && coverage.every(c => c.complete), excluded: saved?.excluded ?? false };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const learners = settingsLearners.filter(student => !student.excluded);
  const quizKeys = Array.isArray(settings?.quizKeys) ? settings.quizKeys.filter((key): key is string => typeof key === "string") : [];
  return { campaign, learners, settingsLearners, relevant, quizKeys, documents, excluded: Array.from(new Set(excluded)), former: formerLearners };
}

type Workspace = NonNullable<Awaited<ReturnType<typeof loadReportWorkspace>>>;
type QuizCandidate = { key: string; quizId: string; title: string; programme: string; department: ReportDepartment; date: string; type: string; participants: number; eligible: number; classParticipants?: number; teacher?: string; classEligible?: number; scores: ScoreRecord[] };
export async function loadQuizCandidates(workspace: Workspace): Promise<QuizCandidate[]> {
  const term = workspace.campaign.term;
  const window = { gte: term.startDate, lte: term.endDate };
  const quizzes = await db.quiz.findMany({
    where: { programId: { in: workspace.relevant.map(program => program.id) }, isPublished: true },
    select: { id: true, title: true, programId: true, questions: { select: { id: true, points: true } },
      attempts: { where: { submittedAt: window }, select: { studentId: true, teacherUserId: true, submittedAt: true, autoScore: true, manualScore: true,
        answers: { select: { questionId: true, earnedPoints: true } } } } },
  });
  const sessions = await db.quizLiveSession.findMany({
    where: { quizId: { in: quizzes.map(quiz => quiz.id) }, status: "ENDED", endedAt: window },
    select: { id: true, quizId: true, teacherUserId: true, endedAt: true, responses: { select: { studentId: true, earnedPoints: true, questionId: true, isCorrect: true, answer: true } } },
  });
  const candidates: QuizCandidate[] = [];
  const teacherScope = (department: ReportDepartment, userId: string | null | undefined, participantIds: string[]) => {
    if (!userId) return {};
    const assigned = workspace.learners.filter(learner => learner.coverage.some(c => c.department === department && c.assigned.some(row => row.teacherUserId === userId)));
    const teacher = assigned.flatMap(learner => learner.coverage.flatMap(c => c.assigned)).find(row => row.teacherUserId === userId)?.teacherName;
    if (!teacher) return {};
    const ids = new Set(assigned.map(learner => learner.id));
    return { teacher, classEligible: ids.size, classParticipants: participantIds.filter(id => ids.has(id)).length };
  };
  for (const quiz of quizzes) {
    const program = workspace.relevant.find(item => item.id === quiz.programId)!;
    const roster = new Set(workspace.learners.filter(student => student.coverage.some(item => item.department === program.department)).map(student => student.id));
    const maximum = quiz.questions.reduce((total, question) => total + question.points, 0);
    const questionIds = new Set(quiz.questions.map(question => question.id));
    if (!maximum || !questionIds.size) continue;
    const complete = (answers: { questionId: string; earnedPoints: number | null }[]) =>
      answers.length === questionIds.size && new Set(answers.map(answer => answer.questionId)).size === questionIds.size &&
      answers.every(answer => answer.earnedPoints !== null && answer.earnedPoints >= 0 && questionIds.has(answer.questionId) &&
        answer.earnedPoints <= (quiz.questions.find(question => question.id === answer.questionId)?.points ?? -1));
    const base = { quizId: quiz.id, title: quiz.title, programme: program.title, department: program.department, eligible: roster.size };
    const attempts = quiz.attempts.filter(attempt => roster.has(attempt.studentId));
    if (attempts.length) {
      const scores = Array.from(new Set(attempts.map(attempt => attempt.studentId))).flatMap(studentId => {
        const records = attempts.filter(attempt => attempt.studentId === studentId);
        if (records.length !== 1 || !complete(records[0].answers)) return [];
        const earned = records[0].manualScore ?? records[0].autoScore;
        if (earned === null) return [];
        const score = uniqueScore([{ studentId, earned, maximum }]);
        return score ? [score] : [];
      });
      const dates = attempts.map(attempt => day(attempt.submittedAt!)).sort();
      const teachers = [...new Set(attempts.map(attempt => attempt.teacherUserId))];
      candidates.push({ ...base, ...(teachers.length === 1 ? teacherScope(program.department, teachers[0], [...new Set(attempts.map(attempt => attempt.studentId))]) : {}), key: "attempt:" + quiz.id, type: "Portal assessment", date: dates[0] === dates.at(-1) ? dates[0] : dates[0] + " to " + dates.at(-1), participants: new Set(attempts.map(attempt => attempt.studentId)).size, scores });
    }
    for (const session of sessions.filter(session => session.quizId === quiz.id)) {
      const responses = session.responses.filter(response => roster.has(response.studentId));
      const participants = Array.from(new Set(responses.map(response => response.studentId)));
      const scores = participants.flatMap(studentId => {
        const records = responses.filter(response => response.studentId === studentId);
        if (!complete(records) || records.some(record => {
          if (record.isCorrect === null) return true;
          const answer = record.answer;
          return !answer || typeof answer !== "object" || Array.isArray(answer) ||
            ("questionCount" in answer && answer.questionCount !== questionIds.size);
        })) return [];
        const score = uniqueScore([{ studentId, earned: records.reduce((sum, record) => sum + record.earnedPoints, 0), maximum }]);
        return score ? [score] : [];
      });
      if (!participants.length) continue;
      candidates.push({ ...base, ...teacherScope(program.department, session.teacherUserId, participants), key: "live:" + session.id, type: "Ended live session", date: day(session.endedAt!), participants: participants.length, scores });
    }
  }
  return candidates.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

function unsupportedText(value?: string) {
  return !!value && Array.from(value).some(char => !/\s/u.test(char) && reportFontMetrics.regular.widths[char.codePointAt(0)!] === undefined);
}

export async function buildStudentDraft(workspace: Workspace, studentId: string, selectedKeys: string[], requestedArabicLevel?: string) {
  selectedKeys = selectedKeys.length ? selectedKeys : workspace.quizKeys;
  const learner = workspace.learners.find(student => student.id === studentId);
  if (!learner || !learner.submitted) return null;
  const term = workspace.campaign.term;
  const window = { gte: term.startDate, lte: term.endDate };
  const days = { gte: day(term.startDate), lte: day(term.endDate) };
  const [student, candidates, ledger, prayers, sunnah, awards, familyAwards, homework] = await Promise.all([
    db.studentProfile.findUnique({ where: { id: studentId }, select: { houseMembership: { include: { house: true } } } }),
    selectedKeys.length ? loadQuizCandidates(workspace) : Promise.resolve([]),
    db.housePointLedger.findMany({ where: { studentId, awardedAt: window }, select: { sourceType: true, points: true } }),
    db.fardhPrayerDay.findMany({ where: { studentId, dayKey: days } }),
    db.missionAttempt.findMany({ where: { studentId, submittedAt: { not: null }, submissionDay: days, mission: { title: { contains: "Sunnah Tracker" } } }, select: { submissionDay: true } }),
    db.recognitionAward.findMany({ where: { isPublic: true, revokedAt: null, awardedAt: window, OR: [{ studentId }, { secondStudentId: studentId }, { additionalRecipients: { some: { studentId } } }] }, select: { id: true, title: true, badgeKey: true, awardedAt: true, featuredWeek: true, description: true, secondStudentId: true, additionalRecipients: { select: { studentId: true } } } }),
    db.parentRecognitionAward.findMany({ where: { pointsStudentId: studentId, parentId: { not: null }, isPublic: true, revokedAt: null, awardedAt: window, badgeKey: "MUM_OF_WEEK" }, select: { id: true, title: true, featuredWeek: true, description: true } }),
    db.assignmentSubmission.findMany({ where: { studentId, submittedAt: window, status: { in: ["SUBMITTED", "REVIEWED"] }, assignment: { programId: { in: workspace.relevant.filter(program => learner.coverage.some(c => c.department === program.department)).map(program => program.id) } } }, select: { assignmentId: true } }),
  ]);
  if (!student) return null;
  const warnings: string[] = [];
  const evaluations = learner.coverage.flatMap(c => {
    if (!c.complete) warnings.push(departmentLabels[c.department] + (c.conflict ? ": conflicting assignments require confirmation." : ": submitted review missing."));
    // Show every already submitted designated response in the private draft.
    return c.submitted.flatMap(row => {
      const result = submittedTeacherEvaluation({ status: row.status, department: c.department, departmentLabel: departmentLabels[c.department], teacherName: row.teacherName, id: row.evaluation?.id, answers: row.evaluation?.answers });
      if (unsupportedText(result?.remarks)) warnings.push(row.teacherName + ": original remarks contain characters outside the current embedded PDF font. Check the original response before release.");
      return result ? [result] : [];
    });
  });
  const selected = candidates.filter(candidate => selectedKeys.includes(candidate.key));
  const assessments = learner.coverage.map(c => {
    const records = selected.filter(candidate => candidate.department === c.department);
    // Selecting two runs of one quiz is ambiguous even if only one happens to contain a score.
    const distinct = new Set(records.map(record => record.quizId));
    const valid = records.flatMap(record => record.scores.filter(score => score.studentId === studentId));
    const consistent = records.length === distinct.size && valid.length > 0;
    const scored = records.filter(record => record.scores.some(score => score.studentId === studentId));
    return { department: c.department, label: departmentLabels[c.department], ...(consistent ? {
      obtainedMarks: valid.reduce((sum, score) => sum + score.earned, 0), maximumMarks: valid.reduce((sum, score) => sum + score.maximum, 0),
      evidence: scored.map(record => (unsupportedText(record.title) ? departmentLabels[c.department] + " assessment" : record.title) + " (" + record.date + ")").join("; ") + (valid.length < records.length ? "; other selected assessments lack a verified record for this learner and are excluded." : ""),
    } : { evidence: records.length ? "Selected quiz evidence incomplete or has overlapping runs; verify before inclusion." : "No assessment selected for review." }) };
  });
  const category = (source: string) => /SUNNAH/.test(source) ? "Sunnah tracker" : /FARDH|PRAYER/.test(source) ? "Fardh tracker" : /QUIZ/.test(source) ? "Quiz credits" : /ATTENDANCE|JOIN/.test(source) ? "Class joining credits" : /HOMEWORK|ASSIGNMENT/.test(source) ? "Homework credits" : /BADGE|RECOGNITION|CERTIFICATE/.test(source) ? "Recognition credits" : /QABILA|COMMUNITY/.test(source) ? "Community credits" : "Other recorded credits";
  const totals = new Map<string, number>();
  for (const row of ledger) { const key = category(row.sourceType); totals.set(key, (totals.get(key) ?? 0) + row.points); }
  const points = (key: string) => ledger.some(row => row.sourceType === key) ? ledger.filter(row => row.sourceType === key).reduce((sum, row) => sum + row.points, 0) : undefined;
  const prayerNames = ["fajr", "dhuhr", "asr", "maghrib", "isha"] as const;
  const prayerBreakdown = prayerNames.map(prayer => ({ prayer: prayer[0].toUpperCase() + prayer.slice(1), markedComplete: prayers.filter(record => record[prayer]).length, recorded: prayers.length }));
  const arabic = learner.coverage.find(c => c.department === "arabic");
  const classes = [...new Set(arabic?.assigned.flatMap(row => row.classes.map(item => item.title)) ?? [])];
  const arabicTeachers = [...new Set(arabic?.assigned.map(row => row.teacherName) ?? [])];
  const badeeGroup = arabicTeachers.length === 1 && arabicTeachers[0].toLowerCase() === "abdul badee";
  const savedLevel = learner.saved?.arabicLevel ?? requestedArabicLevel;
  const arabicLevel = badeeGroup && (savedLevel === "beginner" || savedLevel === "advanced") ? savedLevel : undefined;
  const safeClassNames = classes.filter(title => !unsupportedText(title));
  const classLabel = arabicLevel ? "Abdul Badee • " + (arabicLevel === "advanced" ? "Advanced Arabic" : "Beginner / Basic Arabic")
    : safeClassNames.length ? safeClassNames.join(", ")
      : arabicTeachers.length ? arabicTeachers.join(" / ") + " group" + (badeeGroup ? " (level pending)" : "")
      : undefined;
  if (badeeGroup && !arabicLevel) warnings.push("Confirm beginner or advanced Arabic placement for this preview.");
  if (selected.some(candidate => unsupportedText(candidate.title))) warnings.push("Arabic-script assessment titles are displayed using English department labels in the PDF. The original titles are retained in the assessment list.");
  if (unsupportedText(learner.name)) warnings.push("Learner name needs a PDF font check.");
  warnings.push("Departmental packs and class mapping must be approved before compilation. Marks use selected, unambiguous portal evidence and current quiz definitions; review class/score evidence before approval. Qabila credits are grouped by recorded award date.");
  const result: StudentReportData = {
    mode: "student", draft: true,
    draftWarnings: warnings,
    student: { id: studentId, name: learner.name, assignedArabicClass: classLabel },
    enrolledDepartments: learner.coverage.map(c => c.department),
    arabicLevelSelectionAllowed: badeeGroup, arabicLevel, arabicPack: badeeGroup ? "badee" : arabicTeachers.length === 1 && ["abubakar sadique","afira tahir"].includes(arabicTeachers[0].toLowerCase()) ? "shared" : undefined,
    term: { id: term.id, label: term.title, header: term.title, reportingPeriod: dateLabel(term.startDate) + " to " + dateLabel(term.endDate), startDate: day(term.startDate), endDate: day(term.endDate) },
    assessments, evaluations, homeworkSubmittedCount: homework.length ? new Set(homework.map(row => row.assignmentId)).size : undefined,
    community: {
      qabilaName: student.houseMembership?.qabilaGroup || undefined,
      role: student.houseMembership?.qabilaGroup ? student.houseMembership.role : undefined,
      netPoints: ledger.length ? ledger.reduce((sum, row) => sum + row.points, 0) : undefined,
      contributions: Array.from(totals, ([label, points]) => ({ category: label, label, points })),
      badges: awards.filter(award => award.badgeKey !== "MUMIN_OF_WEEK").map(award => ({ id: award.id, title: award.title, earnedAt: day(award.awardedAt) })),
      weeklyRecognition: awards.filter(award => award.badgeKey === "MUMIN_OF_WEEK").map(award => ({ id: award.id, title: award.title, week: award.featuredWeek || day(award.awardedAt), reason: !award.secondStudentId && !award.additionalRecipients.length && !unsupportedText(award.description) ? award.description : undefined })),
      linkedFamilyRecognition: familyAwards.map(award => ({ id: award.id, title: award.title, week: award.featuredWeek || undefined, reason: !unsupportedText(award.description) ? award.description : undefined })),
      sunnah: { recordedDays: sunnah.length ? new Set(sunnah.map(row => row.submissionDay)).size : undefined, submissionCredit: points("SUNNAH_DAILY"), taskCredit: points("SUNNAH_TASK"), recordedPoints: totals.get("Sunnah tracker") },
      participation: ledger.length ? { otherRecorded: "Recorded credits are summarized by category above; verified attendance and participation counts require separate record review." } : undefined,
      fardh: prayers.length ? { recordedDays: prayers.length, markedComplete: prayerBreakdown.reduce((sum, row) => sum + row.markedComplete, 0), recordedOpportunities: prayers.length * 5, prayers: prayerBreakdown, recordedPoints: totals.get("Fardh tracker") } : undefined,
    },
    roadmaps: learner.coverage.map(c => ({
      department: c.department, label: departmentLabels[c.department],
      assignedClass: c.department === "arabic" ? classLabel : undefined,
      termOverview: c.department === "seerah" ? "Study of the Prophetic Seerah and Tarbiyah, with reflection on character, decisions and lessons from the Prophet's life."
        : c.department === "life-skills" ? "Practical learning included first aid, navigation and cooking."
        : badeeGroup && arabicLevel === "advanced" ? "Arabic morphology, derivatives, selected Nawawi hadith and poetry."
        : badeeGroup && arabicLevel === "beginner" ? "Vocabulary, basic grammar, conversation, stories and Quran recitation with Tajweed."
        : badeeGroup ? "Arabic level awaiting confirmation." : "Arabic language learning, vocabulary, grammar and Tajweed from the shared curriculum.",
      nextTermOverview: c.department === "seerah" ? "Continue the January to June Seerah and Tarbiyah learning sequence and apply lessons in character and daily life."
        : c.department === "life-skills" ? "Develop time management, financial literacy and communication through practical activities."
        : badeeGroup && arabicLevel === "advanced" ? "Riyad as-Salihin, review and completion of Ajurrumiyyah, stories for listening and speaking."
        : badeeGroup && arabicLevel === "beginner" ? "Build vocabulary, grammar, reading comprehension and spoken Arabic through monthly themes, stories and conversation."
        : badeeGroup ? "Planner awaiting placement confirmation." : "Continue the shared Arabic curriculum with class-appropriate reading, grammar, vocabulary and practice.",
    })),
    communityPlanner: [
      { month: "Jan–Feb", topic: "Proposed focus: Qabila teamwork, responsibility and personal routines." },
      { month: "Mar–Apr", topic: "Proposed focus: cooperation, service and peer support." },
      { month: "May–Jun", topic: "Proposed focus: reflection, leadership and celebrating individual progress." },
    ],
    reportPackNote: "Private working draft. No departmental documents have been compiled or approved for distribution.",
  };
  const expected = requiredReportPacks(result);
  const missing = expected.filter(key => !workspace.documents.some(doc => doc.packKey === key));
  if (missing.length) warnings.push("Missing departmental PDFs: " + missing.map(key => reportPacks.find(pack => pack.key === key)?.label ?? key).join("; "));
  result.reportPackNote = "Private working draft. " + (expected.length && expected.every(key => workspace.documents.some(doc => doc.packKey === key)) ? "The matched departmental source PDFs follow as appendices." : "Available matched departmental PDFs follow; missing packs require review.");
  return result;
}
