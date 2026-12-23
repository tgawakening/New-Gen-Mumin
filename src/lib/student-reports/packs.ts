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
