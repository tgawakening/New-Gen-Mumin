import type { StudentReportData } from "./model";

/** Fictional reference report. No production database reads or writes. */
export const demoStudentReport: StudentReportData = {
  mode: "demonstration",
  student: { name: "Sample Learner", assignedArabicClass: "Example • Afirah group" },
  term: { label: "Term 1", header: "TERM 01 / 2026", reportingPeriod: "Term 1 • Six months" },
  assessments: [
    { department: "arabic", label: "Arabic", obtainedMarks: 46, maximumMarks: 50, assessmentLabel: "Excellent", evidence: "Teacher-marked term assessment" },
    { department: "seerah", label: "Seerah", obtainedMarks: 42, maximumMarks: 50, evidence: "5 graded portal quizzes" },
    { department: "life-skills", label: "Leadership & Life Skills", qualitativeResult: "Qualitative review", evidence: "Practical skills and teacher feedback" },
  ],
  evaluations: [
    { department: "arabic", departmentLabel: "Arabic", character: "Consistently demonstrated", development: "Good progress", community: "Actively participates", homework: "Good quality and effort", homeworkPercentage: 86, homeworkBasis: "RECORDED_GRADES", remarks: "Strong vocabulary recall. Practise short spoken sentences daily." },
    { department: "seerah", departmentLabel: "Seerah", character: "Usually demonstrated", development: "Good progress", community: "Actively participates", homework: "Good quality and effort", homeworkPercentage: 82, homeworkBasis: "TEACHER_RUBRIC", remarks: "Connects lessons to everyday choices. Reflect on one practical Sunnah each week." },
    { department: "life-skills", departmentLabel: "Life Skills", character: "Usually demonstrated", development: "Excellent progress", community: "Proactive and supportive", homework: "Excellent quality and effort", remarks: "Shows initiative with practical tasks. Encourage one independent home responsibility." },
  ],
  homework: { submitted: 8, assigned: 10 },
  community: {
    qabilaName: "Qabila Banu Makhzum", role: "Member", netPoints: 2800,
    contributions: [
      { category: "sunnah", label: "Sunnah tracker", points: 1260 },
      { category: "fardh", label: "Fardh tracker", points: 1010 },
      { category: "learning", label: "Learning & class activities", points: 350 },
      { category: "recognition", label: "Badges / weekly recognition", points: 180 },
    ],
    badges: [{ title: "The Consistent One" }, { title: "The Reliable One" }, { title: "The Seeker" }],
    weeklyRecognition: [{ title: "Mumina of the Week", count: 1, reason: "Helped peers organise Qabila tasks and included quieter members." }],
    linkedFamilyRecognition: [{ title: "Mum of the Week", count: 1, reason: "Steady support for learning at home.", childPointsNote: "No child points recorded in this example." }],
    sunnah: { recordedDays: 28, markedComplete: 112, recordedOpportunities: 140, submissionCredit: 140, taskCredit: 1120, recordedPoints: 1260 },
    fardh: { recordedDays: 12, markedComplete: 54, recordedOpportunities: 60, recordedPoints: 1010, prayers: [
      { prayer: "Fajr", markedComplete: 10, recorded: 12 }, { prayer: "Dhuhr", markedComplete: 11, recorded: 12 }, { prayer: "Asr", markedComplete: 11, recorded: 12 },
      { prayer: "Maghrib", markedComplete: 12, recorded: 12 }, { prayer: "Isha", markedComplete: 10, recorded: 12 },
    ] },
    participation: { qabilaChatDays: 8, classEvents: 6 },
  },
  roadmaps: [
    { department: "arabic", label: "Arabic Language • Assigned Class", termOverview: "Language foundations, vocabulary, conversation and comprehension. Individual term marks and teacher feedback appear on page 1.", nextTermOverview: "The class-specific planner will outline next-term topics and goals. Final Arabic class mapping is pending approval." },
    { department: "seerah", label: "Seerah & Tarbiyah", termOverview: "17 weekly department modules: gentleness, patience, unity, mercy and early Seerah, with practical missions.", nextTermOverview: "24 planned sessions (Jan–Jun): Prophetic household, revelation, migrations, Year of Sorrow, Ta’if and Al-Isra’ wal-Mi’raj." },
    { department: "life-skills", label: "Leadership & Life Skills", termOverview: "First aid and safety, maps and navigation, cooking and Sunnah-based living.", nextTermOverview: "Time, money, communication, emotional regulation, independence and leadership; digital and personal safety throughout." },
  ],
  plannerPeriod: "January – June 2027",
  communityPlanner: [
    { month: "JAN", topic: "Getting to Know Our New Qabila" }, { month: "FEB", topic: "Qabila Spirit and Teamwork Competition" }, { month: "MAR", topic: "Outdoor and Family Challenges" },
    { month: "APR", topic: "Gen-M Culture and Student Council Introduction" }, { month: "MAY", topic: "Student Elections and Leadership Development" }, { month: "JUN", topic: "Student Council Launch" },
  ],
  reportPackNote: "Individual report + assigned Arabic report/planner + approved Seerah and Life Skills reports/planners. The Community Building roadmap is shown above. Demo only; documents will be attached later.",
  closingNote: "MashaAllah! Keep seeking beneficial knowledge, caring for your Qabila and putting your learning into practice. May Allah bless your next steps.",
};
