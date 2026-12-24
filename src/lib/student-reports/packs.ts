import type { StudentReportData } from "./model";

export const reportPacks = [
  { key: "arabic-basic", label: "Abdul Badee – Basic/Beginner report and planner" },
  { key: "arabic-advanced", label: "Abdul Badee – Advanced report and planner" },
  { key: "arabic-shared-report", label: "Afira / Abubakar – Shared curriculum report" },
  { key: "arabic-shared-planner", label: "Afira / Abubakar – Shared curriculum planner" },
  { key: "seerah-report", label: "Seerah – Department report" },
  { key: "seerah-planner", label: "Seerah – Planner" },
  { key: "life-skills", label: "Leadership & Life Skills – Report and planner" },
] as const;
export function requiredReportPacks(draft: StudentReportData) {
  const keys: string[] = [];
  if (draft.enrolledDepartments?.includes("arabic")) {
    if (draft.arabicLevelSelectionAllowed) {
      if (draft.arabicLevel) keys.push(draft.arabicLevel === "advanced" ? "arabic-advanced" : "arabic-basic");
    } else if (draft.arabicPack === "shared") {
      keys.push("arabic-shared-report","arabic-shared-planner");
    }
  }
  if (draft.enrolledDepartments?.includes("seerah")) keys.push("seerah-report","seerah-planner");
  if (draft.enrolledDepartments?.includes("life-skills")) keys.push("life-skills");
  return keys;
}

export type StoredReportPack = { packKey: string; fileName: string; pageCount: number; sha256: string };
export type DepartmentTheme = "arabic" | "seerah" | "life-skills";
export type ReportPrintFile = {
  key: string; packKey: string; label: string; theme: DepartmentTheme;
  kind: "report" | "planner" | "combined"; firstPage: number; lastPage: number; sha256: string;
};

/** These fingerprints identify the reviewed class-level originals for this term.
 * A replaced document must not inherit an old summary or page split. */
const approved: Record<string, { sha256: string; pages: number; report?: string; planner?: string; split?: number }> = {
  "arabic-basic": {
    sha256: "8fc51f55572a8e1a1376489e8601308a5417667d8070cf8ee947048cd561549e", pages: 5, split: 4,
    report: "Foundations of grammar, past and present tense, questions, conversation, stories and Qur'an reading with Tajweed.",
    planner: "Proposed monthly themes: home, street, school, food, nature and animals, and mosque and worship. Vocabulary, grammar, stories, speaking and Tajweed continue.",
  },
  "arabic-advanced": {
    sha256: "c99f505f50e3f8f43b773886e6af71064a3e4ef9b626629fe27b4c4d87189ac2", pages: 4, split: 3,
    report: "Morphology and word patterns, derivatives, Prophetic hadith, Imam an-Nawawi's Forty Hadith and Arabic poetry.",
    planner: "Proposed study of Riyad as-Salihin, completion and review of Ajurrumiyya grammar, and retelling and discussing stories for listening and speaking.",
  },
  "arabic-shared-report": {
    sha256: "a4273024fff21c93cfc9112a59d00a7a133fa8fa381facca266e882ce818c6a3", pages: 4,
    report: "Books 1 and 2 of Al-Arabiya Bayna Yaday Awladina: spoken Arabic, essential vocabulary, sentence structures, Islamic etiquette and Qur'anic memorisation.",
  },
  "arabic-shared-planner": {
    sha256: "8df9ab8ebe34a87065b5baf87cd7e02b7ab72b5fde513df3327c493a08c59043", pages: 1,
    planner: "Books 3 and 4, expanding vocabulary and sentence use, understanding, pronunciation and greater confidence in everyday Arabic.",
  },
  "seerah-report": {
    sha256: "3ae3761e2e2be1e3c46bad59d8f2037655e5e6d2baadd833034e5808918640f9", pages: 3,
    report: "17 weekly modules combining authentic Seerah, emotional intelligence, character development and practical student missions.",
  },
  "seerah-planner": {
    sha256: "79a0e0f7bba2d839a51bc095922e6679fbc76292abb9ec2e0d45e64601f4a4d3", pages: 3,
    planner: "24 planned sessions from January to June, covering early Seerah, the Prophetic household, revelation, migration, the Year of Sorrow, Ta'if and Al-Isra' wal-Mi'raj.",
  },
  "life-skills": {
    sha256: "6b8bc024f254ed9cc679f86574c56b909c2ef17256a7c492b48340ba2f2e030a", pages: 4, split: 1,
    report: "First aid and emergency response, navigation and situational awareness, cooking, nutrition and Sunnah-based living.",
    planner: "Time and money management, respectful communication, emotional awareness, practical independence, decision-making, leadership and ongoing digital and personal safety.",
  },
};
const confirmed = (doc: StoredReportPack) => {
  const source = approved[doc.packKey];
  return source && source.sha256 === doc.sha256 && source.pages === doc.pageCount ? source : undefined;
};
const themeFor = (key: string): DepartmentTheme => key.startsWith("arabic") ? "arabic" : key.startsWith("seerah") ? "seerah" : "life-skills";
export const printThemeLabels: Record<DepartmentTheme, string> = {arabic:"Arabic & Tajweed",seerah:"Seerah & Tarbiyah","life-skills":"Leadership & Life Skills"};

export function reportPrintFiles(draft: StudentReportData, documents: StoredReportPack[]): ReportPrintFile[] {
  return requiredReportPacks(draft).flatMap(packKey => {
    const doc = documents.find(item => item.packKey === packKey);
    if (!doc || doc.pageCount < 1) return [];
    const theme = themeFor(packKey), source = confirmed(doc);
    const level = packKey === "arabic-basic" ? " / Beginner" : packKey === "arabic-advanced" ? " / Advanced" : "";
    const prefix = printThemeLabels[theme] + level;
    const file = (kind: ReportPrintFile["kind"], firstPage: number, lastPage: number): ReportPrintFile => ({
      key: packKey + ":" + kind, packKey, theme, kind, firstPage, lastPage, sha256: doc.sha256,
      label: prefix + " / " + (kind === "report" ? "Learning report" : kind === "planner" ? "Next-term planner" : "Report and planner"),
    });
    if (source?.split) return [file("report",1,source.split),file("planner",source.split+1,doc.pageCount)];
    if (packKey.endsWith("-report")) return [file("report",1,doc.pageCount)];
    if (packKey.endsWith("-planner")) return [file("planner",1,doc.pageCount)];
    // For a newly replaced combined original with unreviewed page boundaries,
    // retain every page together instead of guessing where the planner begins.
    return [file("combined",1,doc.pageCount)];
  });
}

export function verifiedDepartmentOverviews(draft: StudentReportData, documents: StoredReportPack[]) {
  const keys = requiredReportPacks(draft);
  const sources = documents.filter(doc => keys.includes(doc.packKey) && confirmed(doc));
  return draft.roadmaps.map(item => {
    const matching = sources.filter(doc => themeFor(doc.packKey) === item.department);
    const reviews = matching.flatMap(doc => confirmed(doc)?.report ? [confirmed(doc)!.report!] : []);
    const plans = matching.flatMap(doc => confirmed(doc)?.planner ? [confirmed(doc)!.planner!] : []);
    return {...item, termOverview: reviews.join(" ") || undefined, nextTermOverview: plans.join(" ") || undefined};
  });
}
export function unreviewedReportDocuments(draft: StudentReportData, documents: StoredReportPack[]) {
  const keys = requiredReportPacks(draft);
  return documents.filter(doc => keys.includes(doc.packKey) && !confirmed(doc)).map(doc=>doc.fileName);
}
