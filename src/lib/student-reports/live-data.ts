import "server-only";
import { db } from "@/lib/db";
import { createReadOnlyRosterResolver } from "@/lib/live-classes/service";
import { learnerRosterName } from "@/lib/students/roster-name";
import { adminEvaluationData } from "@/lib/term-evaluations/service";
import { departmentCoverage, departmentLabels, departments, historicalReviewTeacher, isTestLearner, reportDepartment, uniqueScore, type ReportDepartment, type ScoreRecord } from "./readiness";
import { submittedTeacherEvaluation, type StudentReportData } from "./model";
import { requiredReportPacks, reportPacks } from "./packs";
import { unsupportedReportText } from "./report-text";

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

export async function buildStudentDraft(workspace: Workspace, studentId: string, selectedKeys: string[], requestedArabicLevel?: string, preloadedCandidates?: QuizCandidate[]) {
  selectedKeys = selectedKeys.length ? selectedKeys : workspace.quizKeys;
  const learner = workspace.learners.find(student => student.id === studentId);
  if (!learner || !learner.coverage.length) return null;
  const term = workspace.campaign.term;
  const window = { gte: term.startDate, lte: term.endDate };
  const days = { gte: day(term.startDate), lte: day(term.endDate) };
  const [student, candidates, ledger, prayers, sunnah, awards, familyAwards, homework, attendance, messages] = await Promise.all([
    db.studentProfile.findUnique({ where: { id: studentId }, select: { userId: true, houseMembership: { include: { house: true } } } }),
    preloadedCandidates ?? (selectedKeys.length ? loadQuizCandidates(workspace) : Promise.resolve([])),
    db.housePointLedger.findMany({ where: { studentId, awardedAt: window }, select: { sourceType: true, sourceId: true, points: true } }),
    db.fardhPrayerDay.findMany({ where: { studentId, dayKey: days } }),
    db.missionAttempt.findMany({ where: { studentId, submittedAt: { not: null }, submissionDay: days, mission: { title: { contains: "Sunnah Tracker" } } }, select: { submissionDay: true } }),
    db.recognitionAward.findMany({ where: { isPublic: true, revokedAt: null, awardedAt: window, OR: [{ studentId }, { secondStudentId: studentId }, { additionalRecipients: { some: { studentId } } }] }, select: { id: true, title: true, badgeKey: true, awardedAt: true, featuredWeek: true, description: true, evidence: true, secondStudentId: true, additionalRecipients: { select: { studentId: true } } } }),
    db.parentRecognitionAward.findMany({ where: { parentId: { not: null }, OR:[{parent:{students:{some:{studentId}}}},{pointsStudentId:studentId}], isPublic: true, revokedAt: null, awardedAt: window, badgeKey: "MUM_OF_WEEK" }, select: { id: true, title: true, featuredWeek: true, awardedAt:true, description: true, evidence:true } }),
    db.assignmentSubmission.findMany({ where: { studentId, submittedAt: window, status: { in: ["SUBMITTED", "REVIEWED"] }, assignment: { programId: { in: workspace.relevant.filter(program => learner.coverage.some(c => c.department === program.department)).map(program => program.id) } } }, select: { assignmentId: true } }),
    db.attendanceRecord.findMany({where:{studentId, lessonDate:window, status:{in:["PRESENT","LATE"]}, scheduleId:{not:null}, enrollment:{programId:{in:workspace.relevant.filter(program=>learner.coverage.some(c=>c.department===program.department)).map(program=>program.id)}}},select:{scheduleId:true,attendanceDay:true,lessonDate:true}}),
    db.communityMessage.findMany({where:{createdAt:window,status:"VISIBLE",author:{studentProfile:{is:{id:studentId}}},room:{type:{in:["CLASS_ROOM","BOYS_CIRCLE","GIRLS_CIRCLE","PROJECT_TEAM","MENTOR_QA"]}}},select:{createdAt:true}}),

  ]);
  if (!student) return null;
  const warnings: string[] = [];
  const evaluations = learner.coverage.flatMap(c => {
    if (!c.complete) warnings.push(departmentLabels[c.department] + (c.conflict ? ": conflicting assignments require confirmation." : ": submitted review missing."));
    // Show every already submitted designated response in the private draft.
    return c.submitted.flatMap(row => {
      const result = submittedTeacherEvaluation({ status: row.status, department: c.department, departmentLabel: departmentLabels[c.department], teacherName: row.teacherName, id: row.evaluation?.id, answers: row.evaluation?.answers });
      if (unsupportedReportText(result?.remarks)) warnings.push(row.teacherName + ": original remarks contain characters outside the current embedded PDF font. Check the original response before release.");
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
    if (!consistent) warnings.push(departmentLabels[c.department]+": "+(records.length ? "Selected quiz evidence is incomplete, missing or has overlapping runs." : "No approved assessment selected."));
    else if(valid.length < records.length) warnings.push(departmentLabels[c.department]+": Some selected assessments lack a verified score for this learner; only recorded scores are included.");
    const scored = records.filter(record => record.scores.some(score => score.studentId === studentId));
    return { department: c.department, label: departmentLabels[c.department], ...(consistent ? {
      obtainedMarks: valid.reduce((sum, score) => sum + score.earned, 0), maximumMarks: valid.reduce((sum, score) => sum + score.maximum, 0),
      evidence: scored.map(record => (unsupportedReportText(record.title) ? departmentLabels[c.department] + " assessment" : record.title) + "\n" + record.date).join("\n"),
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
  const safeClassNames = classes.filter(title => !unsupportedReportText(title));
  const classLabel = arabicLevel ? "Abdul Badee • " + (arabicLevel === "advanced" ? "Advanced Arabic" : "Beginner / Basic Arabic")
    : arabicTeachers.length === 1 ? arabicTeachers[0] + " group"
      : arabicTeachers.length > 1 ? undefined
      : safeClassNames.length === 1 ? safeClassNames[0] : undefined;
  if (badeeGroup && !arabicLevel) warnings.push("Confirm beginner or advanced Arabic placement for this preview.");
  if (selected.some(candidate => unsupportedReportText(candidate.title))) warnings.push("Arabic-script assessment titles are displayed using English department labels in the PDF. The original titles are retained in the assessment list.");
  if (unsupportedReportText(learner.name)) warnings.push("Learner name needs a PDF font check.");
  if (awards.some(a=>unsupportedReportText(a.title)||(!a.secondStudentId&&!a.additionalRecipients.length&&unsupportedReportText(a.evidence||a.description)))||familyAwards.some(a=>unsupportedReportText(a.title)||unsupportedReportText(a.evidence||a.description))) warnings.push("Recognition text contains an unsupported print character. Review the original award before printing.");
  if (!homework.length) warnings.push("No verified portal homework submission records in the term.");
  if (!ledger.length) warnings.push("No Qabila point ledger entries in the term.");
  if (!student.houseMembership?.qabilaGroup) warnings.push("Qabila membership not recorded.");
  if (!sunnah.length && !ledger.some(row=>/SUNNAH/.test(row.sourceType))) warnings.push("No Sunnah tracker records in the term.");
  if (!prayers.length) warnings.push("No Fardh tracker records in the term.");
  if (!awards.some(award=>award.badgeKey!=="MUMIN_OF_WEEK")) warnings.push("No character badge records in the term.");
  if (!awards.some(award=>award.badgeKey==="MUMIN_OF_WEEK")) warnings.push("No Mumin/Mumina of the Week records in the term.");
  if (!familyAwards.length) warnings.push("No linked Mum of the Week records in the term.");
  if (!attendance.length) warnings.push("No confirmed present or late class participation records in the term.");
  if (!messages.length) warnings.push("No visible community chat activity recorded in the term.");
  warnings.push("Confirm optional omissions and assessment/class evidence before final printing.");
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
      weeklyRecognition: awards.filter(award => award.badgeKey === "MUMIN_OF_WEEK").map(award => ({ id: award.id, title: award.title, week: award.featuredWeek || day(award.awardedAt), reason: !award.secondStudentId && !award.additionalRecipients.length && !unsupportedReportText(award.evidence||award.description) ? (award.evidence||award.description) : undefined })),
      linkedFamilyRecognition: familyAwards.map(award => {
        const credits=ledger.filter(row=>row.sourceType==="PARENT_RECOGNITION_MUM_OF_WEEK"&&row.sourceId===award.id);
        const evidence=award.evidence||award.description;
        return {id:award.id,title:award.title,week:award.featuredWeek||day(award.awardedAt),reason:!unsupportedReportText(evidence)?evidence:undefined,childPointsNote:credits.length ? credits.reduce((sum,row)=>sum+row.points,0)+" family recognition points credited to this learner" : undefined};
      }),
      sunnah: { recordedDays: sunnah.length ? new Set(sunnah.map(row => row.submissionDay)).size : undefined, submissionCredit: points("SUNNAH_DAILY"), taskCredit: points("SUNNAH_TASK"), recordedPoints: totals.get("Sunnah tracker") },
  
      participation: {
        classEvents: attendance.length ? new Set(attendance.map(row=>row.scheduleId+":"+(row.attendanceDay||day(row.lessonDate)))).size : undefined,
        communityChatDays: messages.length ? new Set(messages.map(row=>day(row.createdAt))).size : undefined,
      },
      fardh: prayers.length ? { recordedDays: prayers.length, markedComplete: prayerBreakdown.reduce((sum, row) => sum + row.markedComplete, 0), recordedOpportunities: prayers.length * 5, prayers: prayerBreakdown, recordedPoints: totals.get("Fardh tracker") } : undefined,
    },
    // Full matched class documents carry the authoritative curriculum text.
    // No invented overview or unapproved planner appears in a student preview.
    roadmaps: learner.coverage.map(c => ({
      department: c.department, label: departmentLabels[c.department],
      assignedClass: c.department === "arabic" ? classLabel : undefined,
    })),
    plannerPeriod: "January–June",
    communityPlanner: [
      { month: "January–February", topic: "Qabila teamwork, responsibility and personal routines." },
      { month: "March–April", topic: "Cooperation, service and peer support." },
      { month: "May–June", topic: "Reflection, leadership and celebrating individual progress." },
    ],
    closingNote: "Keep seeking beneficial knowledge and putting your learning into practice.",
  };
  const expected = requiredReportPacks(result);
  const missing = expected.filter(key => !workspace.documents.some(doc => doc.packKey === key));
  if (missing.length) warnings.push("Missing departmental PDFs: " + missing.map(key => reportPacks.find(pack => pack.key === key)?.label ?? key).join("; "));
  const documentNames:Record<string,string>={"arabic-basic":"Arabic & Tajweed | Beginner report and planner","arabic-advanced":"Arabic & Tajweed | Advanced report and planner","arabic-shared-report":"Arabic & Tajweed | Learning report","arabic-shared-planner":"Arabic & Tajweed | Curriculum planner","seerah-report":"Seerah & Tarbiyah | Learning report","seerah-planner":"Seerah & Tarbiyah | Curriculum planner","life-skills":"Leadership & Life Skills | Report and planner"};
  result.includedPackLabels = expected.filter(key => workspace.documents.some(doc=>doc.packKey===key)).map(key=>documentNames[key]);
  if (arabic && !result.arabicPack) warnings.push("Confirm the Arabic teacher and class-level document mapping.");

  return result;
}
